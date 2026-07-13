<#
.SYNOPSIS
  RC2 supplementary L1 gate sweep (PR1–PR5 verifies not duplicated in run_p0).

.DESCRIPTION
  Runs fonts / canvas / hardware / screen / client-hints verify scripts into
  validation/artifacts/rc2-l1/<timestamp>/.

.EXAMPLE
  validation/scripts/run_rc2_l1_sweep.ps1 -ProfileId profile_4cd650c103ec46dd90debdb0866fb867
#>
param(
  [Parameter(Mandatory = $true)][string]$ProfileId,
  [string]$ServiceUrl = "http://127.0.0.1:17390",
  [string]$Output = ""
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $RepoRoot

$Pnpm = (Get-Command pnpm -ErrorAction SilentlyContinue).Source
if (-not $Pnpm) {
  $Pnpm = Join-Path $RepoRoot ".tooling\pnpm.cmd"
  if (-not (Test-Path $Pnpm)) { throw "pnpm not found" }
}

$Timestamp = (Get-Date).ToString("yyyy-MM-ddTHH-mm-ss")
if ([string]::IsNullOrWhiteSpace($Output)) {
  $Output = Join-Path $RepoRoot "validation\artifacts\rc2-l1\$Timestamp"
}
New-Item -ItemType Directory -Force -Path $Output | Out-Null

function Invoke-Verify {
  param([string]$Script, [string]$Subdir, [string[]]$Extra = @())
  $OutDir = Join-Path $Output $Subdir
  New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
  Write-Host "== $Script -> $OutDir ==" -ForegroundColor Cyan
  $args = @("--filter", "@intent-base/validation", "run", $Script, "--",
    "--profile", $ProfileId, "--service-url", $ServiceUrl, "--output", $OutDir) + $Extra
  & $Pnpm @args
  if ($LASTEXITCODE -ne 0) { throw "$Script failed ($LASTEXITCODE)" }
}

Write-Host "RC2 L1 sweep -> $Output" -ForegroundColor Green
Invoke-Verify -Script "verify-fonts" -Subdir "fonts"
Invoke-Verify -Script "verify-canvas-tampering" -Subdir "canvas-tampering"
Invoke-Verify -Script "verify-hardware-deep" -Subdir "hardware-deep"
Invoke-Verify -Script "verify-screen-media" -Subdir "screen-media"
Invoke-Verify -Script "verify-client-hints" -Subdir "client-hints"

Write-Host ""
Write-Host "RC2 L1 sweep passed: $Output" -ForegroundColor Green
