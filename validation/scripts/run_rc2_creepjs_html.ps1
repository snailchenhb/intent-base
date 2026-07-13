<#
.SYNOPSIS
  Collect live CreepJS HTML and run strict L3 HTML sign-off.

.EXAMPLE
  validation/scripts/run_rc2_creepjs_html.ps1 -ProfileId profile_4cd650c103ec46dd90debdb0866fb867

.EXAMPLE
  validation/scripts/run_rc2_creepjs_html.ps1 -ProfileId <id> -SkipCollect `
    -ArtifactDir validation/artifacts/rc2-no-geo/2026-07-13T00-42-45/external-sites
#>
param(
  [Parameter(Mandatory = $true)][string]$ProfileId,
  [string]$ServiceUrl = "http://127.0.0.1:17390",
  [string]$Output = "",
  [string]$ArtifactDir = "",
  [switch]$SkipCollect,
  [switch]$SkipGeoGates,
  [switch]$AllowConsoleFallback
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
  param([string[]]$PnpmArgs, [switch]$AllowFail)
  & $Pnpm @PnpmArgs
  $code = $LASTEXITCODE
  if (-not $AllowFail -and $code -ne 0) {
    throw "pnpm $($PnpmArgs -join ' ') failed ($code)"
  }
  return $code
}

$Timestamp = (Get-Date).ToString("yyyy-MM-ddTHH-mm-ss")
if ([string]::IsNullOrWhiteSpace($Output)) {
  $Output = Join-Path $RepoRoot "validation\artifacts\rc2-creepjs-html\$Timestamp"
}
New-Item -ItemType Directory -Force -Path $Output | Out-Null

$ExternalDir = if ($ArtifactDir) { $ArtifactDir } else { Join-Path $Output "external-sites" }
$Summary = @{
  profileId = $ProfileId
  output = $Output
  externalDir = $ExternalDir
  strictHtml = -not $AllowConsoleFallback
  skipGeoGates = [bool]$SkipGeoGates
  timestamp = (Get-Date).ToUniversalTime().ToString("o")
}

Write-Host "CreepJS online HTML -> $Output" -ForegroundColor Green

if (-not $SkipCollect) {
  Write-Host "== build detection-runner + collect creepjs-external ==" -ForegroundColor Cyan
  Invoke-Pnpm @("--filter", "@intent-base/detection-runner", "run", "build")
  New-Item -ItemType Directory -Force -Path $ExternalDir | Out-Null
  $collectExit = Invoke-Pnpm @(
    "--filter", "@intent-base/validation", "run", "collect-external", "--",
    "--profile", $ProfileId, "--service-url", $ServiceUrl,
    "--preset", "creepjs-external", "--timeout-ms", "180000",
    "--output", $ExternalDir
  ) -AllowFail
  $Summary.collectExit = $collectExit
} else {
  Write-Host "== collect SKIPPED (using $ExternalDir) ==" -ForegroundColor Yellow
}

Write-Host "== verify CreepJS HTML ==" -ForegroundColor Cyan
$Node = (Get-Command node -ErrorAction Stop).Source
$VerifyArgs = @(
  (Join-Path $PSScriptRoot "verify_creepjs_external.mjs"),
  "--dir", $ExternalDir,
  "--output", $Output
)
if (-not $AllowConsoleFallback) {
  $VerifyArgs += "--strict-html"
}
if ($SkipGeoGates) {
  $VerifyArgs += "--skip-geo-gates"
}
& $Node @VerifyArgs
$verifyExit = $LASTEXITCODE
$Summary.verifyExit = $verifyExit
$Summary.pass = ($verifyExit -eq 0)

$Summary | ConvertTo-Json -Depth 5 | Set-Content (Join-Path $Output "summary.json")

Write-Host ""
if ($verifyExit -eq 0) {
  Write-Host "CreepJS strict HTML: PASS" -ForegroundColor Green
} else {
  Write-Host "CreepJS strict HTML: FAIL — see creepjs-html-checklist.md" -ForegroundColor Yellow
  $reportPath = Join-Path $Output "creepjs-external-report.json"
  if (Test-Path $reportPath) {
    $failed = (Get-Content $reportPath -Raw | ConvertFrom-Json).gates |
      Where-Object { -not $_.ok -and -not $_.warnOnly -and $_.backlog } |
      ForEach-Object { $_.backlog } | Select-Object -Unique
    if ($failed) {
      Write-Host ("  Open backlog: " + ($failed -join ", ")) -ForegroundColor Yellow
    }
  }
}
Write-Host "Artifacts: $Output"

exit $verifyExit
