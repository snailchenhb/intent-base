#Requires -Version 5.1
<#
.SYNOPSIS
  Build (if needed) and start profile-service for CI / local regression.
#>
[CmdletBinding()]
param(
    [switch]$SkipBuild
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

. "$PSScriptRoot\_lib.ps1"

$RepoRoot = Get-IntentBaseRepoRoot
$DataDir = if ($env:INTENT_BASE_DATA_DIR) {
    $env:INTENT_BASE_DATA_DIR
} else {
    Join-Path $RepoRoot "runtime-ci"
}
$ChromeExe = if ($env:INTENT_BASE_CHROMIUM_PATH) {
    $env:INTENT_BASE_CHROMIUM_PATH
} else {
    Join-Path $RepoRoot "runtime\bin\chromium\chrome.exe"
}
$Port = if ($env:INTENT_BASE_PORT) { $env:INTENT_BASE_PORT } else { "17390" }
$ServiceUrl = "http://127.0.0.1:$Port"
$PidFile = Join-Path $DataDir "profile-service.pid"

New-Item -ItemType Directory -Path (Join-Path $DataDir "logs") -Force | Out-Null

if (-not (Test-Path -LiteralPath $ChromeExe)) {
    & (Join-Path $PSScriptRoot "ensure-chromium.ps1")
    $ChromeExe = Join-Path $RepoRoot "runtime\bin\chromium\chrome.exe"
}

$Exe = Join-Path $RepoRoot "target\release\profile-service.exe"
if (-not $SkipBuild -or -not (Test-Path -LiteralPath $Exe)) {
    Write-Host "Building profile-service (release)..."
    Push-Location $RepoRoot
    try {
        $cargo = Find-CommandPath @(
            (Get-Command cargo -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
            (Join-Path $env:USERPROFILE ".cargo\bin\cargo.exe")
        )
        if (-not $cargo) { throw "cargo not found" }
        & $cargo build --release -p profile-service
        if ($LASTEXITCODE -ne 0) { throw "cargo build failed: $LASTEXITCODE" }
    } finally {
        Pop-Location
    }
}

# Stop prior instance from pid file
if (Test-Path -LiteralPath $PidFile) {
    $oldPid = Get-Content -LiteralPath $PidFile -Raw
    if ($oldPid -match '\d+') {
        Stop-Process -Id ([int]$oldPid.Trim()) -Force -ErrorAction SilentlyContinue
    }
    Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
}

Stop-IntentBaseChrome
Start-Sleep -Seconds 1

$env:INTENT_BASE_DATA_DIR = $DataDir
$env:INTENT_BASE_CHROMIUM_PATH = $ChromeExe
$env:INTENT_BASE_PORT = $Port
$env:RUST_LOG = if ($env:RUST_LOG) { $env:RUST_LOG } else { "info" }

$logPath = Join-Path $DataDir "logs\profile-service.log"
Write-Host "Starting profile-service -> $logPath"

$proc = Start-Process -FilePath $Exe `
    -WorkingDirectory $RepoRoot `
    -PassThru -WindowStyle Hidden `
    -RedirectStandardOutput $logPath `
    -RedirectStandardError $logPath

Set-Content -LiteralPath $PidFile -Value $proc.Id -NoNewline

$deadline = (Get-Date).AddSeconds(60)
while ((Get-Date) -lt $deadline) {
    try {
        $resp = Invoke-WebRequest -Uri "$ServiceUrl/api/v1/health" -UseBasicParsing -TimeoutSec 5
        if ($resp.StatusCode -eq 200) {
            Write-Host "profile-service ready (pid $($proc.Id)) at $ServiceUrl" -ForegroundColor Green
            exit 0
        }
    } catch {
        if ($proc.HasExited) {
            Get-Content -LiteralPath $logPath -Tail 40 -ErrorAction SilentlyContinue
            throw "profile-service exited before becoming ready (code $($proc.ExitCode))"
        }
        Start-Sleep -Seconds 1
    }
}

throw "profile-service health check timed out after 60s"
