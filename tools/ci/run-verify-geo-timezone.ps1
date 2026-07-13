#Requires -Version 5.1
<#
.SYNOPSIS
  Run verify_geo_timezone.mjs (F-013). Requires geo-matched proxy when strict.

  Set INTENT_BASE_CI_PROFILE to an existing pilot profile with proxy configured.
  Without it, runs in allow-fail mode (expected fail for no-proxy baseline).
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\_lib.ps1"

$RepoRoot = Get-IntentBaseRepoRoot
$ScriptPath = Join-Path $RepoRoot "validation\scripts\verify_geo_timezone.mjs"
if (-not (Test-Path -LiteralPath $ScriptPath)) {
    Write-Host "verify_geo_timezone.mjs not found — skipping" -ForegroundColor Yellow
    exit 0
}

$ServiceUrl = Get-IntentBaseServiceUrl
$runId = if ($env:GITHUB_RUN_ID) { $env:GITHUB_RUN_ID } else { "local" }
$OutDir = Join-Path $RepoRoot "validation\artifacts\geo-timezone\ci-$runId"
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$profileId = $env:INTENT_BASE_CI_PROFILE
$ephemeral = $false
if (-not $profileId) {
    $profileId = New-IntentBaseEphemeralProfile -ServiceUrl $ServiceUrl -Seed "ci-regression-a" -Name "ci-geo-tz"
    $ephemeral = $true
    Write-Host "No INTENT_BASE_CI_PROFILE — using ephemeral profile (expect timezone fail)" -ForegroundColor Yellow
}

try {
    $node = (Get-Command node -ErrorAction Stop).Source
    & $node $ScriptPath --profile $profileId --output $OutDir
    if ($LASTEXITCODE -ne 0) {
        if ($env:INTENT_BASE_CI_PROFILE) {
            throw "verify_geo_timezone failed with exit code $LASTEXITCODE"
        }
        Write-Host "verify_geo_timezone failed as expected without geo proxy (exit $LASTEXITCODE)" -ForegroundColor Yellow
    } else {
        Write-Host "verify_geo_timezone passed: $OutDir" -ForegroundColor Green
    }
} finally {
    if ($ephemeral) {
        Remove-IntentBaseEphemeralProfile -ServiceUrl $ServiceUrl -ProfileId $profileId
    }
}
