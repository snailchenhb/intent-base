#Requires -Version 5.1
<#
.SYNOPSIS
  Stop profile-service started by start-profile-service.ps1 and clean browser locks.
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

. "$PSScriptRoot\_lib.ps1"

$RepoRoot = Get-IntentBaseRepoRoot
$DataDir = if ($env:INTENT_BASE_DATA_DIR) {
    $env:INTENT_BASE_DATA_DIR
} else {
    Join-Path $RepoRoot "runtime-ci"
}
$Port = if ($env:INTENT_BASE_PORT) { $env:INTENT_BASE_PORT } else { "17390" }
$ServiceUrl = "http://127.0.0.1:$Port"
$PidFile = Join-Path $DataDir "profile-service.pid"

if (Test-Path -LiteralPath $PidFile) {
    $pidText = (Get-Content -LiteralPath $PidFile -Raw).Trim()
    if ($pidText -match '^\d+$') {
        Stop-Process -Id ([int]$pidText) -Force -ErrorAction SilentlyContinue
    }
    Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
}

Get-ChildItem -Path (Join-Path $DataDir "profiles") -Directory -ErrorAction SilentlyContinue |
    ForEach-Object {
        $id = $_.Name
        try {
            Invoke-RestMethod -Method POST -Uri "$ServiceUrl/api/v1/profiles/$id/stop" -ErrorAction SilentlyContinue | Out-Null
        } catch {}
        Clear-ProfileUserDataLocks -UserDataRoot (Join-Path $_.FullName "user_data")
    }

Stop-IntentBaseChrome
Start-Sleep -Seconds 2

Write-Host "profile-service stopped; chrome processes cleaned" -ForegroundColor DarkGray
