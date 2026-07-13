<#
.SYNOPSIS
  RC2 cross-seed regression (F-002 strongest guard).

.DESCRIPTION
  Creates ephemeral profile B (seed ci-regression-b), runs verify-regression with
  profile-a + profile-b, writes to validation/artifacts/rc2-cross-seed/<ts>/.

.EXAMPLE
  validation/scripts/run_rc2_cross_seed.ps1 -ProfileId profile_4cd650c103ec46dd90debdb0866fb867
#>
param(
  [Parameter(Mandatory = $true)][string]$ProfileId,
  [string]$SeedB = "ci-regression-b",
  [string]$ServiceUrl = "http://127.0.0.1:17390",
  [string]$StockChromium = "",
  [string]$Output = ""
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $RepoRoot

. (Join-Path $RepoRoot "tools\ci\_lib.ps1")

$Pnpm = Get-IntentBasePnpm -RepoRoot $RepoRoot
if (-not $Pnpm) { throw "pnpm not found" }

$Timestamp = (Get-Date).ToString("yyyy-MM-ddTHH-mm-ss")
if ([string]::IsNullOrWhiteSpace($Output)) {
  $Output = Join-Path $RepoRoot "validation\artifacts\rc2-cross-seed\$Timestamp"
}
New-Item -ItemType Directory -Force -Path $Output | Out-Null

$ProfileIdB = New-IntentBaseEphemeralProfile -ServiceUrl $ServiceUrl -Seed $SeedB -Name "rc2-cross-seed-b"
try {
  Write-Host "Profile A: $ProfileId" -ForegroundColor Cyan
  Write-Host "Profile B: $ProfileIdB (seed $SeedB)" -ForegroundColor Cyan

  $RegArgs = @("--filter", "@intent-base/validation", "run", "verify-regression", "--",
    "--profile-a", $ProfileId, "--profile-b", $ProfileIdB,
    "--service-url", $ServiceUrl, "--suite", "canvas-audio-webrtc",
    "--runs", "2", "--output", $Output)
  if (-not [string]::IsNullOrWhiteSpace($StockChromium)) {
    $RegArgs += @("--stock-chromium", $StockChromium)
  } else {
    $Chrome = Join-Path $RepoRoot "..\..\src\out\intentbase\chrome.exe"
    if (Test-Path -LiteralPath $Chrome) {
      $RegArgs += @("--stock-chromium", (Resolve-Path $Chrome).Path)
    }
  }

  & $Pnpm @RegArgs
  if ($LASTEXITCODE -ne 0) { throw "verify-regression cross-seed failed ($LASTEXITCODE)" }

  Write-Host ""
  Write-Host "RC2 cross-seed passed: $Output\result.json" -ForegroundColor Green
} finally {
  Remove-IntentBaseEphemeralProfile -ServiceUrl $ServiceUrl -ProfileId $ProfileIdB
}
