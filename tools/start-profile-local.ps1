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

Start-Process -FilePath $Exe -WorkingDirectory $RepoRoot -WindowStyle Hidden
Start-Sleep -Seconds 3

try {
    Invoke-RestMethod -Uri "$ServiceUrl/api/v1/health" -TimeoutSec 15 | Out-Null
    Write-Host "profile-service ready at $ServiceUrl" -ForegroundColor Green
} catch {
    throw "profile-service health check failed: $_"
}
