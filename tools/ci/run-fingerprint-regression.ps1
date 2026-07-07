#Requires -Version 5.1
<#
.SYNOPSIS
  Run verify_fingerprint_regression harness (L2 gate 1–5).
#>
[CmdletBinding()]
param(
    [string]$OutputSuffix = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

. "$PSScriptRoot\_lib.ps1"

$RepoRoot = Get-IntentBaseRepoRoot
$ValidationDir = Join-Path $RepoRoot "validation\scripts"
$Harness = Join-Path $ValidationDir "verify_fingerprint_regression.ts"

if (-not (Test-Path -LiteralPath $Harness)) {
    throw "validation/scripts not found (monorepo checkout required): $Harness"
}

$ChromeExe = if ($env:INTENT_BASE_CHROMIUM_PATH) {
    $env:INTENT_BASE_CHROMIUM_PATH
} else {
    Join-Path $RepoRoot "runtime\bin\chromium\chrome.exe"
}
$ServiceUrl = Get-IntentBaseServiceUrl
$runId = if ($env:GITHUB_RUN_ID) { $env:GITHUB_RUN_ID } else { "local" }
$suffix = if ($OutputSuffix) { $OutputSuffix } else { $runId }
$OutDir = Join-Path $RepoRoot "validation\artifacts\regression\ci-$suffix"

$pnpm = Get-IntentBasePnpm -RepoRoot $RepoRoot
if (-not $pnpm) { throw "pnpm not found" }

Push-Location $RepoRoot
try {
    Write-Host "Running fingerprint regression -> $OutDir"
    & $pnpm --filter @intent-base/validation run verify-regression:ci -- `
        --stock-chromium $ChromeExe `
        --service-url $ServiceUrl `
        --output $OutDir
    if ($LASTEXITCODE -ne 0) {
        throw "verify-regression failed with exit code $LASTEXITCODE"
    }
} finally {
    Pop-Location
}

Write-Host "Regression passed: $OutDir\result.json" -ForegroundColor Green
