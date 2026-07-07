#Requires -Version 5.1
<#
.SYNOPSIS
  Build the unified intent-base Windows installer from release artifacts.

.PARAMETER Version
  Release version, e.g. 1.0.0.

.PARAMETER ReleaseDir
  Directory containing profile-service zip, desktop setup exe, chromium zip.
  Defaults to dist/release/v<Version>.

.PARAMETER NsisPath
  Optional full path to makensis.exe. When omitted, searches PATH, NSISDIR,
  Tauri's bundled NSIS (%LOCALAPPDATA%\tauri\NSIS), and Program Files.

.EXAMPLE
  .\build.ps1 -Version 1.0.0 -ReleaseDir ..\..\dist\release\v1.0.0
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$Version,
    [string]$ReleaseDir = "",
    [string]$NsisPath = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Write-Step([string]$Message) {
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Find-CommandPath([string]$Name) {
    $cmd = Get-Command $Name -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    return $null
}

function Find-MakensisPath {
    param([string]$ExplicitPath = "")

    if ($ExplicitPath -and (Test-Path -LiteralPath $ExplicitPath)) {
        return (Resolve-Path -LiteralPath $ExplicitPath).Path
    }

    $fromPath = Find-CommandPath "makensis.exe"
    if ($fromPath) { return $fromPath }

    $candidates = @(
        if ($env:NSISDIR) { Join-Path $env:NSISDIR "makensis.exe" }
        if ($env:NSISDIR) { Join-Path $env:NSISDIR "Bin\makensis.exe" }
        if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA "tauri\NSIS\makensis.exe" }
        if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA "tauri\NSIS\Bin\makensis.exe" }
        "C:\Program Files (x86)\NSIS\makensis.exe"
        "C:\Program Files (x86)\NSIS\Bin\makensis.exe"
        "C:\Program Files\NSIS\makensis.exe"
        "C:\Program Files\NSIS\Bin\makensis.exe"
        "C:\ProgramData\chocolatey\bin\makensis.exe"
    ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) }

    if ($candidates.Count -gt 0) {
        return (Resolve-Path -LiteralPath $candidates[0]).Path
    }

    return $null
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
if (-not $ReleaseDir) {
    $ReleaseDir = Join-Path $RepoRoot "dist\release\v$Version"
}
$ReleaseDir = (Resolve-Path -LiteralPath $ReleaseDir).Path

$serviceZip = Join-Path $ReleaseDir "profile-service-v$Version-win64.zip"
$desktopSetup = Join-Path $ReleaseDir "intent-base-desktop-v$Version-win64-setup.exe"
$chromiumZip = Join-Path $ReleaseDir "chromium-intentbase-v$Version-win64.zip"

foreach ($path in @($serviceZip, $desktopSetup, $chromiumZip)) {
    if (-not (Test-Path -LiteralPath $path)) {
        throw "Missing release artifact: $path — run tools/release.ps1 first"
    }
}

$staging = Join-Path $ReleaseDir "installer-staging"
if (Test-Path -LiteralPath $staging) {
    Remove-Item -LiteralPath $staging -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $staging | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $staging "chromium") | Out-Null

Write-Step "Extract profile-service"
Expand-Archive -LiteralPath $serviceZip -DestinationPath $staging -Force

Write-Step "Stage desktop installer"
Copy-Item -LiteralPath $desktopSetup -Destination (Join-Path $staging "intent-base-desktop-setup.exe") -Force

Write-Step "Extract chromium"
Expand-Archive -LiteralPath $chromiumZip -DestinationPath (Join-Path $staging "chromium") -Force

Write-Step "Copy first-run.ps1"
Copy-Item -LiteralPath (Join-Path $PSScriptRoot "first-run.ps1") -Destination (Join-Path $staging "first-run.ps1") -Force

$NsisPath = Find-MakensisPath -ExplicitPath $NsisPath
if (-not $NsisPath) {
    throw @"
makensis.exe not found.
Install NSIS 3.x, run 'pnpm build:desktop' once (Tauri downloads NSIS), or pass -NsisPath.
Common locations:
  $env:LOCALAPPDATA\tauri\NSIS\makensis.exe
  C:\Program Files (x86)\NSIS\makensis.exe
"@
}

Write-Host "  makensis: $NsisPath" -ForegroundColor DarkGray

$outExe = Join-Path $ReleaseDir "intent-base-setup-v$Version-win64.exe"
Write-Step "Running makensis -> $outExe"
Push-Location $PSScriptRoot
try {
    & $NsisPath `
        "/DVERSION=$Version" `
        "/DSTAGING=$staging" `
        "/DOUTFILE=$outExe" `
        "intent-base.nsi"
    if ($LASTEXITCODE -ne 0) {
        throw "makensis failed with exit code $LASTEXITCODE"
    }
} finally {
    Pop-Location
}

if (-not (Test-Path -LiteralPath $outExe)) {
    throw "Expected installer missing after makensis: $outExe"
}

Write-Host ""
Write-Host "Installer ready: $outExe" -ForegroundColor Green
Write-Host "  Size: $([math]::Round((Get-Item -LiteralPath $outExe).Length / 1MB, 2)) MB"
