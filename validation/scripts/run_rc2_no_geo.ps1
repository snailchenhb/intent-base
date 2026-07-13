<#
.SYNOPSIS
  RC2 steps without geo: external archive + sign-off report (non-blocking) + Win11 fonts.

.EXAMPLE
  validation/scripts/run_rc2_no_geo.ps1 -ProfileId profile_4cd650c103ec46dd90debdb0866fb867
#>
param(
  [Parameter(Mandatory = $true)][string]$ProfileId,
  [string]$ServiceUrl = "http://127.0.0.1:17390",
  [string]$Output = "",
  [string]$Win11Seed = "f017-win11-2",
  [switch]$SkipWin11,
  [switch]$SkipExternal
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
  $Output = Join-Path $RepoRoot "validation\artifacts\rc2-no-geo\$Timestamp"
}
New-Item -ItemType Directory -Force -Path $Output | Out-Null
$Summary = @{
  profileId = $ProfileId
  output = $Output
  geoExcluded = $true
  external = $null
  win11 = $null
  timestamp = (Get-Date).ToUniversalTime().ToString("o")
}

Write-Host "RC2 no-geo batch -> $Output" -ForegroundColor Green

if (-not $SkipExternal) {
  Write-Host "== [A4/B] collect-external (p1-external) ==" -ForegroundColor Cyan
  $ExternalDir = Join-Path $Output "external-sites"
  New-Item -ItemType Directory -Force -Path $ExternalDir | Out-Null
  Invoke-Pnpm @("--filter", "@intent-base/validation", "run", "build")
  $collectExit = Invoke-Pnpm @(
    "--filter", "@intent-base/validation", "run", "collect-external", "--",
    "--profile", $ProfileId, "--service-url", $ServiceUrl,
    "--preset", "p1-external", "--timeout-ms", "120000",
    "--output", $ExternalDir
  ) -AllowFail

  Write-Host "== [A4/B] verify-external-signoff (informational) ==" -ForegroundColor Cyan
  $Node = (Get-Command node -ErrorAction Stop).Source
  & $Node (Join-Path $PSScriptRoot "verify_external_signoff.mjs") @(
    "--dir", $ExternalDir,
    "--profile", $ProfileId,
    "--output", $Output,
    "--min-authenticity", "90",
    "--skip-geo-gates"
  )
  $signoffExit = $LASTEXITCODE
  $Summary.external = @{
    collectExit = $collectExit
    signoffExit = $signoffExit
    signoffPass = ($signoffExit -eq 0)
    dir = $ExternalDir
  }
  if ($signoffExit -ne 0) {
    Write-Host "  sign-off FAIL (expected without geo / full L4) — HTML archived" -ForegroundColor Yellow
  }
} else {
  Write-Host "== external archive SKIPPED ==" -ForegroundColor Yellow
}

if (-not $SkipWin11) {
  Write-Host "== [A5] Win11 profile smoke ==" -ForegroundColor Cyan
  $Win11Dir = Join-Path $Output "win11-fonts"
  New-Item -ItemType Directory -Force -Path $Win11Dir | Out-Null
  $Win11Result = @{ seed = $Win11Seed; verifyFontsOk = $false }

  try {
    $body = @{ name = "rc2-win11"; seed = $Win11Seed } | ConvertTo-Json -Compress
    $created = Invoke-RestMethod -Method POST -Uri "$ServiceUrl/api/v1/profiles" `
      -ContentType "application/json" -Body $body
    $Win11Id = $created.id
    Write-Host "  created: $Win11Id"
    $Win11Result.profileId = $Win11Id

    $fontsExit = Invoke-Pnpm @(
      "--filter", "@intent-base/validation", "run", "verify-fonts", "--",
      "--profile", $Win11Id, "--service-url", $ServiceUrl, "--output", $Win11Dir
    ) -AllowFail
    $Win11Result.verifyFontsOk = ($fontsExit -eq 0)
    $Win11Result.verifyFontsExit = $fontsExit

    try { Invoke-RestMethod -Method POST -Uri "$ServiceUrl/api/v1/profiles/$Win11Id/stop" | Out-Null } catch {}
  } catch {
    $Win11Result.error = $_.Exception.Message
    Write-Host "  Win11 smoke error: $($_.Exception.Message)" -ForegroundColor Yellow
  }

  $Win11Result | ConvertTo-Json | Set-Content (Join-Path $Win11Dir "win11-smoke.json")
  $Summary.win11 = $Win11Result
}

$Summary | ConvertTo-Json -Depth 5 | Set-Content (Join-Path $Output "summary.json")

Write-Host ""
Write-Host "RC2 no-geo batch done: $Output" -ForegroundColor Green
Write-Host "  F-013/geo excluded — BrowserScan timezone penalty expected."
