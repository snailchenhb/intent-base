#Requires -Version 5.1
<#
.SYNOPSIS
  Ensure patched Chromium exists under runtime/bin/chromium or extract from zip.

.PARAMETER ZipPath
  Optional path to chromium-intentbase-v*-win64.zip (repo root or dist/release).
#>
[CmdletBinding()]
param(
    [string]$ZipPath = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

. "$PSScriptRoot\_lib.ps1"

$RepoRoot = Get-IntentBaseRepoRoot
$ChromeExe = Join-Path $RepoRoot "runtime\bin\chromium\chrome.exe"

if (Test-Path -LiteralPath $ChromeExe) {
    Write-Host "Chromium OK: $ChromeExe" -ForegroundColor Green
    exit 0
}

Write-Host "Chromium not found at $ChromeExe" -ForegroundColor Yellow

$candidates = @()
if ($ZipPath) { $candidates += $ZipPath }
$candidates += @(
    (Join-Path $RepoRoot "chromium-intentbase-v0.2.0-win64.zip"),
    (Join-Path $RepoRoot "dist\release\v0.2.0\chromium-intentbase-v0.2.0-win64.zip")
)
$candidates += Get-ChildItem -Path $RepoRoot -Filter "chromium-intentbase-v*-win64.zip" -File -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending |
    Select-Object -ExpandProperty FullName

$zip = $candidates | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
if (-not $zip) {
    throw @"
patched Chromium missing. Either:
  1. Expand-Archive chromium-intentbase-v*.zip -> runtime/bin/chromium/
  2. Pass -ZipPath <path-to-zip>
  3. Set INTENT_BASE_CHROMIUM_PATH to an existing chrome.exe
"@
}

$dest = Join-Path $RepoRoot "runtime\bin\chromium"
New-Item -ItemType Directory -Path $dest -Force | Out-Null
Write-Host "Extracting $zip -> $dest"
Expand-Archive -LiteralPath $zip -DestinationPath $dest -Force

if (-not (Test-Path -LiteralPath $ChromeExe)) {
    throw "Extract completed but chrome.exe still missing: $ChromeExe"
}
Write-Host "Chromium ready: $ChromeExe" -ForegroundColor Green
