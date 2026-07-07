#Requires -Version 5.1
<#
.SYNOPSIS
  Run verify_f008_media harness (L2 gate F-008c / media devices).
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
$Harness = Join-Path $ValidationDir "verify_f008_media.ts"

if (-not (Test-Path -LiteralPath $Harness)) {
    Write-Host "verify_f008_media.ts not found — skipping F-008 step" -ForegroundColor Yellow
    exit 0
}

$ServiceUrl = Get-IntentBaseServiceUrl
$runId = if ($env:GITHUB_RUN_ID) { $env:GITHUB_RUN_ID } else { "local" }
$suffix = if ($OutputSuffix) { $OutputSuffix } else { $runId }
$OutDir = Join-Path $RepoRoot "validation\artifacts\f008-media\ci-$suffix"

$pnpm = Get-IntentBasePnpm -RepoRoot $RepoRoot
if (-not $pnpm) { throw "pnpm not found" }

function New-EphemeralProfile {
    param([string]$Seed, [string]$Name)
    $body = @{ name = $Name; seed = $Seed } | ConvertTo-Json
    $res = Invoke-RestMethod -Method POST -Uri "$ServiceUrl/api/v1/profiles" `
        -ContentType "application/json" -Body $body
    if (-not $res.id) { throw "create profile failed for seed $Seed" }
    return $res.id
}

function Remove-EphemeralProfile {
    param([string]$Id)
    try {
        Invoke-RestMethod -Method POST -Uri "$ServiceUrl/api/v1/profiles/$Id/stop" -ErrorAction SilentlyContinue | Out-Null
        Invoke-RestMethod -Method DELETE -Uri "$ServiceUrl/api/v1/profiles/$Id" -ErrorAction SilentlyContinue | Out-Null
    } catch {}
}

$profileA = New-EphemeralProfile -Seed "ci-regression-a" -Name "ci-f008-a"
$profileB = New-EphemeralProfile -Seed "ci-regression-b" -Name "ci-f008-b"

Push-Location $RepoRoot
try {
    Write-Host "Running F-008 / media verify -> $OutDir"
    & $pnpm --filter @intent-base/validation run verify-f008-media:ci -- `
        --profile-a $profileA `
        --profile-b $profileB `
        --service-url $ServiceUrl `
        --output $OutDir
    if ($LASTEXITCODE -ne 0) {
        throw "verify-f008-media failed with exit code $LASTEXITCODE"
    }
} finally {
    Pop-Location
    Remove-EphemeralProfile -Id $profileA
    Remove-EphemeralProfile -Id $profileB
}

Write-Host "F-008 verify passed: $OutDir\result.json" -ForegroundColor Green
