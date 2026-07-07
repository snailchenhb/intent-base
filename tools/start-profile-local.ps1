#Requires -Version 5.1
<#
.SYNOPSIS
  Start profile-service for local dev (runtime/ + intentbase chrome).

.EXAMPLE
  .\tools\start-profile-local.ps1
  .\tools\start-profile-local.ps1 -SkipBuild
#>
[CmdletBinding()]
param(
    [switch]$SkipBuild
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$DataDir = Join-Path $RepoRoot "runtime"
$ChromeExe = if ($env:INTENT_BASE_CHROMIUM_PATH) {
    $env:INTENT_BASE_CHROMIUM_PATH
} elseif (Test-Path (Join-Path $RepoRoot "..\..\src\out\intentbase\chrome.exe")) {
    (Resolve-Path (Join-Path $RepoRoot "..\..\src\out\intentbase\chrome.exe")).Path
} else {
    Join-Path $RepoRoot "runtime\bin\chromium\chrome.exe"
}
$Port = if ($env:INTENT_BASE_PORT) { $env:INTENT_BASE_PORT } else { "17390" }
$ServiceUrl = "http://127.0.0.1:$Port"
$Exe = Join-Path $RepoRoot "target\release\profile-service.exe"

if (-not $SkipBuild -or -not (Test-Path -LiteralPath $Exe)) {
    Write-Host "Building profile-service (release)..." -ForegroundColor Cyan
    Push-Location $RepoRoot
    try {
        cargo build --release -p profile-service
        if ($LASTEXITCODE -ne 0) { throw "cargo build failed: $LASTEXITCODE" }
    } finally {
        Pop-Location
    }
}

Get-Process -Name "profile-service" -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 1

$env:INTENT_BASE_DATA_DIR = $DataDir
$env:INTENT_BASE_CHROMIUM_PATH = $ChromeExe
$env:INTENT_BASE_PORT = $Port
$env:RUST_LOG = if ($env:RUST_LOG) { $env:RUST_LOG } else { "info" }

Write-Host "Starting profile-service" -ForegroundColor Cyan
Write-Host "  data:     $DataDir"
Write-Host "  chromium: $ChromeExe"
Write-Host "  url:      $ServiceUrl"

$logDir = Join-Path $DataDir "logs"
New-Item -ItemType Directory -Path $logDir -Force | Out-Null
$logPath = Join-Path $logDir "profile-service.log"
$errPath = "${logPath}.err"

$proc = Start-Process -FilePath $Exe `
    -WorkingDirectory $RepoRoot `
    -PassThru -WindowStyle Hidden `
    -RedirectStandardOutput $logPath `
    -RedirectStandardError $errPath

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
            Get-Content -LiteralPath $logPath, $errPath -Tail 40 -ErrorAction SilentlyContinue
            throw "profile-service exited before becoming ready (code $($proc.ExitCode))"
        }
        Start-Sleep -Seconds 1
    }
}

Get-Content -LiteralPath $logPath, $errPath -Tail 40 -ErrorAction SilentlyContinue
throw "profile-service health check timed out after 60s (see $logPath)"
