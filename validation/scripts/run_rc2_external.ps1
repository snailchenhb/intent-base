<#
.SYNOPSIS
  RC2 L3/L4 external sign-off: geo gate + p1-external collection + automated gates.

.DESCRIPTION
  Requires geo-matched proxy for L4 BrowserScan (F-013). Archives HTML/screenshots
  and runs BrowserScan / CreepJS / sannysoft sign-off parsers.

.EXAMPLE
  validation/scripts/run_rc2_external.ps1 -ProfileId profile_4cd650c103ec46dd90debdb0866fb867

.EXAMPLE
  # Verify existing artifact only (no live collection)
  validation/scripts/run_rc2_external.ps1 -ProfileId profile_xxx -ArtifactDir validation/artifacts/rc2-external/2026-07-13T00-00-00 -SkipCollect
#>
param(
  [Parameter(Mandatory = $true)][string]$ProfileId,
  [string]$ServiceUrl = "http://127.0.0.1:17390",
  [string]$Output = "",
  [string]$ArtifactDir = "",
  [int]$MinAuthenticity = 90,
  [switch]$SkipCollect,
  [switch]$AllowNoGeo
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $RepoRoot

$Pnpm = (Get-Command pnpm -ErrorAction SilentlyContinue).Source
if (-not $Pnpm) {
  $Pnpm = Join-Path $RepoRoot ".tooling\pnpm.cmd"
  if (-not (Test-Path $Pnpm)) { throw "pnpm not found" }
}

function Invoke-Pnpm {
  param([string[]]$PnpmArgs)
  & $Pnpm @PnpmArgs
  if ($LASTEXITCODE -ne 0) { throw "pnpm $($PnpmArgs -join ' ') failed ($LASTEXITCODE)" }
}

$Timestamp = (Get-Date).ToString("yyyy-MM-ddTHH-mm-ss")
if ([string]::IsNullOrWhiteSpace($Output)) {
  $Output = Join-Path $RepoRoot "validation\artifacts\rc2-external\$Timestamp"
}
New-Item -ItemType Directory -Force -Path $Output | Out-Null

$GeoDir = Join-Path $Output "geo-timezone"
$ExternalDir = if ($ArtifactDir) { $ArtifactDir } else { Join-Path $Output "external-sites" }

Write-Host "RC2 L3/L4 external sign-off -> $Output" -ForegroundColor Green

Write-Host "== verify-geo-timezone (F-013 L1) ==" -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $GeoDir | Out-Null
& $Pnpm @("--filter", "@intent-base/validation", "run", "verify-geo-timezone", "--",
  "--profile", $ProfileId, "--output", $GeoDir)
$GeoOk = ($LASTEXITCODE -eq 0)
if (-not $GeoOk -and -not $AllowNoGeo) {
  throw "geo/timezone gate failed — use geo-matched proxy or -AllowNoGeo for archive-only"
}
if (-not $GeoOk) {
  Write-Host "  geo gate failed (continuing with -AllowNoGeo)" -ForegroundColor Yellow
}

if (-not $SkipCollect) {
  Write-Host "== collect-external (p1-external) ==" -ForegroundColor Cyan
  New-Item -ItemType Directory -Force -Path $ExternalDir | Out-Null
  Invoke-Pnpm @("--filter", "@intent-base/validation", "run", "build")
  & $Pnpm @("--filter", "@intent-base/validation", "run", "collect-external", "--",
    "--profile", $ProfileId, "--service-url", $ServiceUrl,
    "--preset", "p1-external", "--timeout-ms", "120000",
    "--output", $ExternalDir)
  if ($LASTEXITCODE -ne 0) {
    Write-Host "  collect-external had errors — continuing sign-off on archived HTML" -ForegroundColor Yellow
  }
} else {
  if (-not (Test-Path (Join-Path $ExternalDir "html\browserscan.html"))) {
    throw "SkipCollect: browserscan.html missing under $ExternalDir"
  }
  Write-Host "== collect-external SKIPPED (using $ExternalDir) ==" -ForegroundColor Yellow
}

$GeoReport = Join-Path $GeoDir "geo-timezone-report.json"
$SignoffArgs = @(
  "--dir", $ExternalDir,
  "--profile", $ProfileId,
  "--output", $Output,
  "--min-authenticity", "$MinAuthenticity"
)
if (Test-Path $GeoReport) {
  $SignoffArgs += @("--geo-report", $GeoReport)
}

Write-Host "== verify-external-signoff (L3/L4) ==" -ForegroundColor Cyan
$Node = (Get-Command node -ErrorAction Stop).Source
& $Node (Join-Path $PSScriptRoot "verify_external_signoff.mjs") @SignoffArgs
if ($LASTEXITCODE -ne 0) {
  throw "external sign-off failed ($LASTEXITCODE) — see signoff-report.json"
}

Write-Host ""
Write-Host "RC2 L3/L4 external sign-off passed: $Output" -ForegroundColor Green
Write-Host "  checklist: $(Join-Path $Output 'l4_signoff_checklist.md')"
