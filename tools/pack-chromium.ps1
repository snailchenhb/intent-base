#Requires -Version 5.1
<#
.SYNOPSIS
  Pack a built intent-base Chromium output directory into a portable release zip.

.DESCRIPTION
  Copies only runtime files from out/intentbase into a staging folder, then
  produces chromium-intentbase-v<version>-win64.zip for GitHub Releases or
  runtime/bin/chromium/ deployment.

.PARAMETER OutDir
  Chromium build output directory (default: E:\work\fingerprint\chromium\src\out\intentbase).

.PARAMETER Version
  Release version tag, e.g. 0.1.0. Defaults to 0.1.0.

.PARAMETER OutputDir
  Directory for the final zip. Defaults to the current directory.

.PARAMETER StagingDir
  Temporary staging directory. Defaults to $env:TEMP\chromium-intentbase-pack.

.EXAMPLE
  .\pack-chromium.ps1

.EXAMPLE
  .\pack-chromium.ps1 -OutDir "E:\work\fingerprint\chromium\src\out\intentbase" -Version "0.1.0"
#>
[CmdletBinding()]
param(
    [string]$OutDir = "E:\work\fingerprint\chromium\src\out\intentbase",
    [string]$Version = "0.1.0",
    [string]$OutputDir = (Get-Location).Path,
    [string]$StagingDir = "$env:TEMP\chromium-intentbase-pack"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Write-Step([string]$Message) {
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Get-ChromeBuildVersion([string]$BuildDir) {
    $manifest = Get-ChildItem -Path $BuildDir -Filter "*.manifest" -File |
        Where-Object { $_.Name -match '^\d+\.\d+\.\d+\.\d+\.manifest$' } |
        Select-Object -First 1
    if ($manifest) {
        return $manifest.BaseName
    }
    return $null
}

function Copy-IfExists([string]$Source, [string]$Destination, [switch]$Recurse) {
    if (-not (Test-Path -LiteralPath $Source)) {
        return $false
    }
    if ($Recurse) {
        Copy-Item -LiteralPath $Source -Destination $Destination -Recurse -Force
    } else {
        Copy-Item -LiteralPath $Source -Destination $Destination -Force
    }
    return $true
}

function Invoke-Cargo {
    param([string[]]$Arguments, [string]$WorkingDirectory)
    $cargo = @(
        (Get-Command cargo -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
        (Join-Path $env:USERPROFILE ".cargo\bin\cargo.exe")
    ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1

    if (-not $cargo) {
        throw "cargo not found. Install Rust from https://rustup.rs/"
    }

    Push-Location $WorkingDirectory
    try {
        & $cargo @Arguments
        if ($LASTEXITCODE -ne 0) {
            throw "cargo failed with exit code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }
}

function Get-ChromiumLauncherExe {
    $launcherDir = Join-Path $PSScriptRoot "chromium-launcher"
    $targetDir = Join-Path $launcherDir "target"
    $release = Join-Path $targetDir "release\chrome.exe"

    Write-Step "Building intent-chromium-launcher (release)"
    Invoke-Cargo -Arguments @(
        "build", "--release",
        "--target-dir", $targetDir
    ) -WorkingDirectory $launcherDir

    if (-not (Test-Path -LiteralPath $release)) {
        throw "Launcher build succeeded but chrome.exe was not found: $release"
    }
    return $release
}

$OutDir = [System.IO.Path]::GetFullPath($OutDir)
$OutputDir = [System.IO.Path]::GetFullPath($OutputDir)
$StagingDir = [System.IO.Path]::GetFullPath($StagingDir)

if (-not (Test-Path -LiteralPath (Join-Path $OutDir "chrome.exe"))) {
    throw "chrome.exe not found under: $OutDir`nBuild Chromium first: autoninja -C out/intentbase chrome"
}

$chromeBuildVersion = Get-ChromeBuildVersion -BuildDir $OutDir
$zipName = "chromium-intentbase-v$Version-win64.zip"
$zipPath = Join-Path $OutputDir $zipName

Write-Step "Build dir : $OutDir"
if ($chromeBuildVersion) {
    Write-Step "Chromium  : $chromeBuildVersion"
}
Write-Step "Output    : $zipPath"

if (Test-Path -LiteralPath $StagingDir) {
    Remove-Item -LiteralPath $StagingDir -Recurse -Force
}
New-Item -ItemType Directory -Path $StagingDir | Out-Null

# Core executables shipped with official Chrome Windows builds.
# chrome.exe from the build output becomes chrome-bin.exe; the launcher stub
# is installed as chrome.exe so portable deployments self-repair ACLs on first run.
$executables = @(
    "chrome_proxy.exe",
    "chrome_pwa_launcher.exe",
    "notification_helper.exe",
    "elevation_service.exe"
)

# Runtime DLLs (exclude test / debug / mock artifacts).
$runtimeDlls = @(
    "chrome.dll",
    "chrome_elf.dll",
    "chrome_wer.dll",
    "d3dcompiler_47.dll",
    "dxcompiler.dll",
    "dxil.dll",
    "libEGL.dll",
    "libGLESv2.dll",
    "vk_swiftshader.dll",
    "vulkan-1.dll",
    "msvcp140.dll",
    "msvcp140_atomic_wait.dll",
    "vccorlib140.dll",
    "vcruntime140.dll",
    "vcruntime140_1.dll",
    "eventlog_provider.dll",
    "ffmpeg.dll"
)

$dataFiles = @(
    "icudtl.dat",
    "v8_context_snapshot.bin",
    "vk_swiftshader_icd.json"
)

$pakFiles = @(
    "chrome_100_percent.pak",
    "chrome_200_percent.pak",
    "resources.pak"
)

$resourceDirs = @(
    "locales",
    "MEIPreload",
    "PrivacySandboxAttestationsPreloaded",
    "Dictionaries",
    "IwaKeyDistribution",
    "hyphen-data",
    "angledata"
)

$copied = 0
$missing = New-Object System.Collections.Generic.List[string]

$chromeBinSrc = Join-Path $OutDir "chrome.exe"
if (-not (Test-Path -LiteralPath $chromeBinSrc)) {
    throw "chrome.exe not found under: $OutDir"
}
Copy-Item -LiteralPath $chromeBinSrc -Destination (Join-Path $StagingDir "chrome-bin.exe") -Force
$copied++

foreach ($name in $executables) {
    $src = Join-Path $OutDir $name
    if (Copy-IfExists -Source $src -Destination $StagingDir) { $copied++ } else { $missing.Add($name) }
}

$launcherExe = Get-ChromiumLauncherExe
Copy-Item -LiteralPath $launcherExe -Destination (Join-Path $StagingDir "chrome.exe") -Force
$copied++

foreach ($name in $runtimeDlls) {
    $src = Join-Path $OutDir $name
    if (Copy-IfExists -Source $src -Destination $StagingDir) { $copied++ } else { $missing.Add($name) }
}

foreach ($name in $dataFiles) {
    $src = Join-Path $OutDir $name
    if (Copy-IfExists -Source $src -Destination $StagingDir) { $copied++ } else { $missing.Add($name) }
}

foreach ($name in $pakFiles) {
    $src = Join-Path $OutDir $name
    if (Copy-IfExists -Source $src -Destination $StagingDir) { $copied++ } else { $missing.Add($name) }
}

Get-ChildItem -Path $OutDir -Filter "*.manifest" -File |
    Where-Object { $_.Name -match '^\d+\.\d+\.\d+\.\d+\.manifest$' } |
    ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $StagingDir -Force
        $copied++
    }

foreach ($dir in $resourceDirs) {
    $src = Join-Path $OutDir $dir
    if (Copy-IfExists -Source $src -Destination (Join-Path $StagingDir $dir) -Recurse) {
        $copied++
    } else {
        $missing.Add("$dir\")
    }
}

# Optional Widevine CDM (present in some official builds).
$widevine = Join-Path $OutDir "WidevineCdm"
if (Test-Path -LiteralPath $widevine) {
    Copy-Item -LiteralPath $widevine -Destination (Join-Path $StagingDir "WidevineCdm") -Recurse -Force
    $copied++
}

if (-not (Test-Path -LiteralPath (Join-Path $StagingDir "chrome.exe"))) {
    throw "Staging failed: launcher chrome.exe was not copied."
}
if (-not (Test-Path -LiteralPath (Join-Path $StagingDir "chrome-bin.exe"))) {
    throw "Staging failed: chrome-bin.exe was not copied."
}
if (-not (Test-Path -LiteralPath (Join-Path $StagingDir "chrome.dll"))) {
    throw "Staging failed: chrome.dll was not copied."
}

Write-Step "Copied $copied item groups"
if ($missing.Count -gt 0) {
    Write-Host "Optional/missing (skipped):" -ForegroundColor Yellow
    $missing | ForEach-Object { Write-Host "  - $_" }
}

if (Test-Path -LiteralPath $zipPath) {
    Remove-Item -LiteralPath $zipPath -Force
}

$sevenZip = @(
    "${env:ProgramFiles}\7-Zip\7z.exe",
    "${env:ProgramFiles(x86)}\7-Zip\7z.exe"
) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1

if ($sevenZip) {
    Write-Step "Creating zip with 7-Zip"
    & $sevenZip a -tzip -mx=5 $zipPath "$StagingDir\*" | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "7-Zip failed with exit code $LASTEXITCODE"
    }
} else {
    Write-Step "Creating zip with Compress-Archive (install 7-Zip for faster/smaller archives)"
    Compress-Archive -Path "$StagingDir\*" -DestinationPath $zipPath -CompressionLevel Optimal
}

$zipSizeMb = [math]::Round((Get-Item -LiteralPath $zipPath).Length / 1MB, 2)
Write-Host ""
Write-Host "Done." -ForegroundColor Green
Write-Host "  Archive : $zipPath"
Write-Host "  Size    : $zipSizeMb MB"
Write-Host ""
Write-Host "Deploy: unzip to runtime/bin/chromium/ and run chrome.exe directly."
Write-Host "         First launch auto-repairs App Container ACLs (see chrome-bin.exe + launcher stub)."
