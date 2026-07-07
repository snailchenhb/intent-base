#Requires -Version 5.1
<#
.SYNOPSIS
  Stop a profile, kill its Chromium, and clear user_data lock files before detect.

.EXAMPLE
  .\tools\preflight-profile.ps1 -ProfileId profile_9f9fc974ce2b4237b4992dd8fb620a4b
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$ProfileId
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Port = if ($env:INTENT_BASE_PORT) { $env:INTENT_BASE_PORT } else { "17390" }
$DataDir = if ($env:INTENT_BASE_DATA_DIR) {
    $env:INTENT_BASE_DATA_DIR
} else {
    Join-Path $RepoRoot "runtime"
}
$ServiceUrl = "http://127.0.0.1:$Port"
$UserData = Join-Path $DataDir "profiles\$ProfileId\user_data"

Write-Host "preflight profile $ProfileId" -ForegroundColor Cyan

try {
    Invoke-RestMethod -Method POST -Uri "$ServiceUrl/api/v1/profiles/$ProfileId/stop" `
        -ErrorAction SilentlyContinue | Out-Null
} catch {}

Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine -match [regex]::Escape($ProfileId) } |
    ForEach-Object {
        Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
    }

Start-Sleep -Seconds 2

if (Test-Path -LiteralPath $UserData) {
    @("DevToolsActivePort", "lockfile", "SingletonLock", "SingletonCookie", "SingletonSocket") |
        ForEach-Object {
            Remove-Item (Join-Path $UserData $_) -Force -ErrorAction SilentlyContinue
            Remove-Item (Join-Path $UserData "Default\$_") -Force -ErrorAction SilentlyContinue
        }
}

Write-Host "  stopped + locks cleared: $UserData" -ForegroundColor DarkGray
Write-Host "  ready for: pnpm detect run --profile $ProfileId --suite p1-local" -ForegroundColor Green
