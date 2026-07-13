<#
.SYNOPSIS
  F-010 audio verification bundle: local trap gates + regression + optional CreepJS HTML.

.EXAMPLE
  validation/scripts/run_f010_audio_verify.ps1 -ProfileId profile_4cd650c103ec46dd90debdb0866fb867
#>
param(
  [Parameter(Mandatory = $true)][string]$ProfileId,
  [string]$ServiceUrl = "http://127.0.0.1:17390",
  [string]$ChromePath = "E:\work\fingerprint\chromium\src\out\intentbase\chrome.exe",
  [string]$Output = "",
  [switch]$SkipRegression,
  [switch]$SkipCreepjs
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
  $Output = Join-Path $RepoRoot "validation\artifacts\f010-audio\$Timestamp"
}
New-Item -ItemType Directory -Force -Path $Output | Out-Null
$Output = (Resolve-Path $Output).Path

$Node = (Get-Command node -ErrorAction Stop).Source
$Summary = @{
  profileId = $ProfileId
  output = $Output
  chromePath = $ChromePath
  timestamp = (Get-Date).ToUniversalTime().ToString("o")
  local = $null
  regression = $null
  creepjs = $null
  pass = $false
}

Write-Host "F-010 audio verify -> $Output" -ForegroundColor Green

Write-Host "== [1/3] F-010 local trap gates ==" -ForegroundColor Cyan
& $Node (Join-Path $PSScriptRoot "verify_audio_f010.mjs") @(
  "--profile", $ProfileId,
  "--service-url", $ServiceUrl,
  "--output", $Output
)
$localExit = $LASTEXITCODE
$Summary.local = @{ exit = $localExit; pass = ($localExit -eq 0) }

if (-not $SkipRegression) {
  Write-Host "== [2/3] verify-regression (canvas-audio-webrtc) ==" -ForegroundColor Cyan
  $RegDir = Join-Path $Output "regression"
  New-Item -ItemType Directory -Force -Path $RegDir | Out-Null
  $regExit = Invoke-Pnpm @(
    "--filter", "@intent-base/validation", "run", "verify-regression", "--",
    "--profile-a", $ProfileId,
    "--service-url", $ServiceUrl,
    "--suite", "canvas-audio-webrtc",
    "--runs", "2",
    "--stock-chromium", $ChromePath,
    "--output", $RegDir
  ) -AllowFail
  $regJson = Join-Path $RegDir "result.json"
  $regPass = $false
  if (Test-Path $regJson) {
    $reg = Get-Content $regJson -Raw | ConvertFrom-Json
    $regPass = [bool]$reg.passed
    $Summary.regression = @{ exit = $regExit; pass = $regPass; gates = $reg.gates }
  } else {
    $Summary.regression = @{ exit = $regExit; pass = $false; error = "result.json missing" }
  }
} else {
  Write-Host "== [2/3] regression SKIPPED ==" -ForegroundColor Yellow
}

if (-not $SkipCreepjs) {
  Write-Host "== [3/3] CreepJS HTML (creepjs-external) ==" -ForegroundColor Cyan
  $ExternalDir = Join-Path $Output "creepjs-external"
  New-Item -ItemType Directory -Force -Path $ExternalDir | Out-Null
  Invoke-Pnpm @("--filter", "@intent-base/detection-runner", "run", "build") | Out-Null
  $collectExit = Invoke-Pnpm @(
    "--filter", "@intent-base/validation", "run", "collect-external", "--",
    "--profile", $ProfileId, "--service-url", $ServiceUrl,
    "--preset", "creepjs-external", "--timeout-ms", "180000",
    "--output", $ExternalDir
  ) -AllowFail

  & $Node (Join-Path $PSScriptRoot "verify_creepjs_external.mjs") @(
    "--dir", $ExternalDir,
    "--strict-html", "--skip-geo-gates",
    "--output", (Join-Path $Output "creepjs-parse")
  )
  $creepExit = $LASTEXITCODE
  $creepReport = Join-Path $Output "creepjs-parse\creepjs-external-report.json"
  $creepMeta = @{ collectExit = $collectExit; verifyExit = $creepExit }
  if (Test-Path $creepReport) {
    $parsed = (Get-Content $creepReport -Raw | ConvertFrom-Json).parsed
    $creepMeta.audioFlagged = [bool]$parsed.sections.Audio.flagged
    $creepMeta.audioTrapLie = [bool]$parsed.audioTrapLie
    $creepMeta.audioSumLie = [bool]$parsed.audioSumLie
    $creepMeta.htmlPath = (Join-Path $ExternalDir "html\creepjs.html").Replace("\", "/")
  }
  $Summary.creepjs = $creepMeta
} else {
  Write-Host "== [3/3] CreepJS SKIPPED ==" -ForegroundColor Yellow
}

$localPass = $Summary.local.pass
$regPass = if ($Summary.regression) { $Summary.regression.pass } else { $true }
$Summary.pass = $localPass -and $regPass

# Merge checklist with regression + creepjs sections
$checklistPath = Join-Path $Output "f010-audio-checklist.md"
if (Test-Path $checklistPath) {
  $extra = @()

  if ($Summary.regression) {
    $extra += ""
    $extra += "## Regression (F-002 + F-010)"
    $extra += ""
    foreach ($prop in $Summary.regression.gates.PSObject.Properties) {
      $mark = if ($prop.Value) { "x" } else { " " }
      $extra += "- [$mark] $($prop.Name)"
    }
  }

  if ($Summary.creepjs) {
    $extra += ""
    $extra += "## CreepJS HTML (informational — GA strict)"
    $extra += ""
    $extra += "- Audio section flagged: **$($Summary.creepjs.audioFlagged)**"
    $extra += "- trap lie: **$($Summary.creepjs.audioTrapLie)**"
    $extra += "- sum lie: **$($Summary.creepjs.audioSumLie)**"
    if ($Summary.creepjs.htmlPath) {
      $extra += "- artifact: ``$($Summary.creepjs.htmlPath)``"
    }
    $extra += ""
    $extra += "> CreepJS sum may still differ from stock fingerprints; trap round-trip is the F-010 P0 gate."
  }

  $extra += ""
  $extra += "**Bundle pass (local + regression): $($Summary.pass)**"
  Add-Content -Path $checklistPath -Value ($extra -join "`n")
}

$Summary | ConvertTo-Json -Depth 6 | Set-Content (Join-Path $Output "summary.json")

Write-Host ""
if ($Summary.pass) {
  Write-Host "F-010 bundle: PASS (local + regression)" -ForegroundColor Green
} else {
  Write-Host "F-010 bundle: FAIL — see $Output" -ForegroundColor Yellow
}
Write-Host "Artifacts: $Output"

exit $(if ($Summary.pass) { 0 } else { 2 })
