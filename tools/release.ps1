#Requires -Version 5.1
<#
.SYNOPSIS
  One-shot intent-base release build: profile-service, desktop, Chromium zip.

.DESCRIPTION
  Produces repeatable release artifacts under dist/release/v<version>/:
    - profile-service-v<version>-win64.zip
    - intent-base-desktop-v<version>-win64-setup.exe (when desktop build succeeds)
    - chromium-intentbase-v<version>-win64.zip (unless -SkipChromium)
    - release-manifest.json

  See docs/RELEASE.md for tagging and GitHub Release upload steps.

.PARAMETER Version
  Semantic release version without leading "v", e.g. 0.2.0.

.PARAMETER ChromiumOutDir
  Built Chromium output directory passed to pack-chromium.ps1.

.PARAMETER OutputDir
  Directory for collected artifacts. Defaults to dist/release/v<Version>.

.PARAMETER SkipChromium
  Skip pack-chromium.ps1 (use when the zip already exists or Chromium is not built).

.PARAMETER SkipDesktop
  Skip Tauri desktop installer build.

.PARAMETER SkipTests
  Skip cargo test / pnpm workspace tests before building.

.PARAMETER SkipPreflight
  Skip git hygiene checks (validation/, kernel/, .env).

.PARAMETER PackageOnly
  Skip builds; zip/copy existing target/release/profile-service.exe and optional chromium zip.

.PARAMETER SyncVersions
  Rewrite version fields in package.json, Cargo.toml, tauri.conf.json, and SDK packages to match -Version.

.PARAMETER PublishSdk
  After build, run tools/publish-sdk.ps1 (dry-run unless -PublishSdkLive).

.PARAMETER PublishSdkLive
  Pass -Publish to publish-sdk.ps1 (npm + PyPI upload; requires credentials).

.PARAMETER BuildInstaller
  After release artifacts are collected, run tools/installer/build.ps1 to produce
  intent-base-setup-v<Version>-win64.exe (requires NSIS).

.PARAMETER GenerateSbom
  Run tools/sbom.ps1 and attach SBOM artifacts to release-manifest.json.

.EXAMPLE
  .\release.ps1 -Version 0.2.0

.EXAMPLE
  .\release.ps1 -Version 0.4.0 -SyncVersions -PublishSdk
#>
[CmdletBinding()]
param(
    [string]$Version = "0.2.0",
    [string]$ChromiumOutDir = "E:\work\fingerprint\chromium\src\out\intentbase",
    [string]$OutputDir = "",
    [switch]$SkipChromium,
    [switch]$SkipDesktop,
    [switch]$SkipTests,
    [switch]$SkipPreflight,
    [switch]$PackageOnly,
    [switch]$SyncVersions,
    [switch]$PublishSdk,
    [switch]$PublishSdkLive,
    [switch]$BuildInstaller,
    [switch]$GenerateSbom
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Write-Step([string]$Message) {
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Get-RepoRoot {
    return (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
}

function Find-CommandPath {
    param([string[]]$Candidates)
    foreach ($candidate in $Candidates) {
        if (-not $candidate) { continue }
        if (Test-Path -LiteralPath $candidate) { return $candidate }
        $cmd = Get-Command $candidate -ErrorAction SilentlyContinue
        if ($cmd) { return $cmd.Source }
    }
    return $null
}

function Invoke-Cargo {
    param([string[]]$Arguments, [string]$WorkingDirectory)
    $cargo = Find-CommandPath @(
        (Get-Command cargo -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
        (Join-Path $env:USERPROFILE ".cargo\bin\cargo.exe")
    )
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

function Invoke-Pnpm {
    param([string[]]$Arguments, [string]$WorkingDirectory)
    $repoRoot = Get-RepoRoot
    $pnpm = Find-CommandPath @(
        (Get-Command pnpm -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
        (Join-Path $repoRoot ".tooling\pnpm.cmd")
    )
    if (-not $pnpm) {
        throw "pnpm not found. Run: corepack enable && corepack prepare pnpm@9.0.0 --activate"
    }
    Push-Location $WorkingDirectory
    try {
        & $pnpm @Arguments
        if ($LASTEXITCODE -ne 0) {
            throw "pnpm failed with exit code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }
}

function New-ZipFromPath {
    param(
        [string]$SourcePath,
        [string]$ZipPath,
        [string]$EntryName
    )
    if (Test-Path -LiteralPath $ZipPath) {
        Remove-Item -LiteralPath $ZipPath -Force
    }
    $sevenZip = Find-CommandPath @(
        "${env:ProgramFiles}\7-Zip\7z.exe",
        "${env:ProgramFiles(x86)}\7-Zip\7z.exe"
    )
    if ($sevenZip) {
        & $sevenZip a -tzip -mx=5 $ZipPath $SourcePath | Out-Null
        if ($LASTEXITCODE -ne 0) {
            throw "7-Zip failed with exit code $LASTEXITCODE"
        }
        return
    }
    $staging = Join-Path $env:TEMP ("intent-base-release-" + [guid]::NewGuid().ToString("n"))
    New-Item -ItemType Directory -Path $staging | Out-Null
    try {
        Copy-Item -LiteralPath $SourcePath -Destination (Join-Path $staging $EntryName) -Force
        Compress-Archive -Path (Join-Path $staging "*") -DestinationPath $ZipPath -CompressionLevel Optimal
    } finally {
        Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction SilentlyContinue
    }
}

function Stop-RunningProfileService {
    $procs = @(Get-Process -Name "profile-service" -ErrorAction SilentlyContinue)
    if ($procs.Count -eq 0) { return }
    Write-Host "  stopping $($procs.Count) running profile-service instance(s)" -ForegroundColor Yellow
    $procs | Stop-Process -Force
    Start-Sleep -Milliseconds 500
}

function Test-ReleasePreflight {
    param([string]$RepoRoot)
    Write-Step "Preflight checks"
    if (-not (Test-Path -LiteralPath (Join-Path $RepoRoot "Cargo.lock"))) {
        throw "Cargo.lock missing — commit the lockfile before release."
    }
    if (-not (Test-Path -LiteralPath (Join-Path $RepoRoot "LICENSE"))) {
        throw "LICENSE missing."
    }
    $git = Get-Command git -ErrorAction SilentlyContinue
    if (-not $git) {
        Write-Host "  git not found — skipping staged-path checks" -ForegroundColor Yellow
        return
    }
    Push-Location $RepoRoot
    try {
        $inside = git rev-parse --is-inside-work-tree 2>$null
        if ($inside -ne "true") { return }

        $staged = git diff --cached --name-only 2>$null
        if ($staged) {
            foreach ($pattern in @("^validation/", "^kernel/", "\.env$", "runtime/profiles/")) {
                $bad = $staged | Where-Object { $_ -match $pattern }
                if ($bad) {
                    throw "Preflight failed: staged paths must not include internal data:`n  $($bad -join "`n  ")"
                }
            }
        }
        Write-Host "  git repo OK (no validation/kernel/.env staged)" -ForegroundColor DarkGray
    } finally {
        Pop-Location
    }
}

function Set-ReleaseVersions {
    param([string]$RepoRoot, [string]$Version)
    Write-Step "Syncing version strings to $Version"
    $files = @(
        @{ Path = "package.json"; Pattern = '"version"\s*:\s*"[^"]+"'; Replace = "`"version`": `"$Version`"" },
        @{ Path = "apps/desktop/package.json"; Pattern = '"version"\s*:\s*"[^"]+"'; Replace = "`"version`": `"$Version`"" },
        @{ Path = "apps/desktop/src-tauri/tauri.conf.json"; Pattern = '"version"\s*:\s*"[^"]+"'; Replace = "`"version`": `"$Version`"" },
        @{ Path = "Cargo.toml"; Pattern = '(\[workspace\.package\]\r?\nversion = ")[^"]+(")'; Replace = "`${1}$Version`${2}" },
        @{ Path = "services/profile-service/Cargo.toml"; Pattern = '(?m)^version = "[^"]+"'; Replace = "version = `"$Version`"" },
        @{ Path = "apps/desktop/src-tauri/Cargo.toml"; Pattern = '(?m)^version = "[^"]+"'; Replace = "version = `"$Version`"" },
        @{ Path = "sdks/node/package.json"; Pattern = '"version"\s*:\s*"[^"]+"'; Replace = "`"version`": `"$Version`"" },
        @{ Path = "sdks/python/pyproject.toml"; Pattern = '(?m)^version = "[^"]+"'; Replace = "version = `"$Version`"" },
        @{ Path = "sdks/python/intent_base/__init__.py"; Pattern = '__version__ = "[^"]+"'; Replace = "__version__ = `"$Version`"" }
    )
    foreach ($file in $files) {
        $path = Join-Path $RepoRoot $file.Path
        if (-not (Test-Path -LiteralPath $path)) { continue }
        $text = Get-Content -LiteralPath $path -Raw
        $updated = [regex]::Replace($text, $file.Pattern, $file.Replace)
        if ($updated -ne $text) {
            Set-Content -LiteralPath $path -Value $updated -NoNewline
            Write-Host "  updated $($file.Path)" -ForegroundColor DarkGray
        }
    }
}

function Find-DesktopInstaller {
    param([string]$RepoRoot)
    $roots = @(
        (Join-Path $RepoRoot "apps\desktop\src-tauri\target\release\bundle\nsis"),
        (Join-Path $RepoRoot "target\release\bundle\nsis")
    )
    foreach ($root in $roots) {
        if (-not (Test-Path -LiteralPath $root)) { continue }
        $setup = Get-ChildItem -Path $root -Filter "*setup*.exe" -File -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTime -Descending |
            Select-Object -First 1
        if ($setup) { return $setup.FullName }
    }
    return $null
}

function Get-ChromeBuildVersion {
    param([string]$BuildDir)
    if (-not (Test-Path -LiteralPath $BuildDir)) { return $null }
    $manifest = Get-ChildItem -Path $BuildDir -Filter "*.manifest" -File -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match '^\d+\.\d+\.\d+\.\d+\.manifest$' } |
        Select-Object -First 1
    if ($manifest) { return $manifest.BaseName }
    return $null
}

$RepoRoot = Get-RepoRoot
if (-not $OutputDir) {
    $OutputDir = Join-Path $RepoRoot "dist\release\v$Version"
}
$OutputDir = [System.IO.Path]::GetFullPath($OutputDir)
$ChromiumOutDir = [System.IO.Path]::GetFullPath($ChromiumOutDir)
$startedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$manifestNotesPre = @()

Write-Host ""
Write-Host "intent-base release build v$Version" -ForegroundColor Green
Write-Host "  repo   : $RepoRoot"
Write-Host "  output : $OutputDir"
Write-Host ""

if (-not $SkipPreflight) {
    Test-ReleasePreflight -RepoRoot $RepoRoot
}

if ($SyncVersions) {
    Set-ReleaseVersions -RepoRoot $RepoRoot -Version $Version
}

New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null

if (-not $PackageOnly) {
    Write-Step "pnpm install"
    Invoke-Pnpm -Arguments @("install") -WorkingDirectory $RepoRoot

    Stop-RunningProfileService

    if (-not $SkipTests) {
        Write-Step "cargo test -p profile-service"
        Invoke-Cargo -Arguments @("test", "-p", "profile-service", "--quiet") -WorkingDirectory $RepoRoot

        Write-Step "pnpm test (workspace)"
        Invoke-Pnpm -Arguments @("test", "--if-present", "--recursive", "--filter", "!@intent-base/desktop") `
            -WorkingDirectory $RepoRoot
    }

    Write-Step "cargo build --release -p profile-service"
    Invoke-Cargo -Arguments @("build", "--release", "-p", "profile-service") -WorkingDirectory $RepoRoot

    if (-not $SkipDesktop) {
        Write-Step "pnpm build:desktop (Tauri)"
        Invoke-Pnpm -Arguments @("build:desktop") -WorkingDirectory $RepoRoot
    }
} else {
    Write-Step "Package-only mode (-PackageOnly): skipping builds"
    $SkipDesktop = $true
    if (-not $SkipChromium) {
        $SkipChromium = $true
        $manifestNotesPre = @("Package-only: chromium zip must already exist in output dir or repo root")
    }
}

$serviceExe = Join-Path $RepoRoot "target\release\profile-service.exe"
if (-not (Test-Path -LiteralPath $serviceExe)) {
    throw "profile-service.exe not found: $serviceExe"
}

$serviceZip = Join-Path $OutputDir "profile-service-v$Version-win64.zip"
Write-Step "Packaging $([System.IO.Path]::GetFileName($serviceZip))"
New-ZipFromPath -SourcePath $serviceExe -ZipPath $serviceZip -EntryName "profile-service.exe"

$manifest = [ordered]@{
    schemaVersion = 1
    version       = $Version
    startedAt     = $startedAt
    finishedAt    = $null
    platform      = "win64"
    artifacts     = @(
        @{
            name   = "profile-service-v$Version-win64.zip"
            path   = $serviceZip
            sha256 = $null
            bytes  = (Get-Item -LiteralPath $serviceZip).Length
        }
    )
    chromiumBuildVersion = $null
    notes                = @()
}
if ($manifestNotesPre) {
    $manifest.notes += $manifestNotesPre
}

$desktopArtifactName = "intent-base-desktop-v$Version-win64-setup.exe"
if (-not $SkipDesktop -and -not $PackageOnly) {
    $installer = Find-DesktopInstaller -RepoRoot $RepoRoot
    if ($installer) {
        $desktopOut = Join-Path $OutputDir $desktopArtifactName
        Copy-Item -LiteralPath $installer -Destination $desktopOut -Force
        $manifest.artifacts += @{
            name   = $desktopArtifactName
            path   = $desktopOut
            sha256 = $null
            bytes  = (Get-Item -LiteralPath $desktopOut).Length
        }
        Write-Host "  desktop installer: $desktopOut" -ForegroundColor DarkGray
    } else {
        $manifest.notes += "Desktop build ran but NSIS setup.exe was not found under src-tauri/target/release/bundle/nsis"
        Write-Host "  WARN: desktop setup.exe not found — skip or inspect Tauri bundle output" -ForegroundColor Yellow
    }
} else {
    $manifest.notes += "Desktop build skipped (-SkipDesktop)"
}

$chromiumZipName = "chromium-intentbase-v$Version-win64.zip"
$chromiumZip = Join-Path $OutputDir $chromiumZipName
if (-not $SkipChromium) {
    if (-not (Test-Path -LiteralPath (Join-Path $ChromiumOutDir "chrome.exe"))) {
        throw "Chromium not built at $ChromiumOutDir — run autoninja first or pass -SkipChromium"
    }
    Write-Step "pack-chromium.ps1"
    $packScript = Join-Path $PSScriptRoot "pack-chromium.ps1"
    & $packScript -OutDir $ChromiumOutDir -Version $Version -OutputDir $OutputDir
    if ($LASTEXITCODE -ne 0) {
        throw "pack-chromium.ps1 failed with exit code $LASTEXITCODE"
    }
    if (-not (Test-Path -LiteralPath $chromiumZip)) {
        throw "Expected chromium zip missing: $chromiumZip"
    }
    $manifest.chromiumBuildVersion = Get-ChromeBuildVersion -BuildDir $ChromiumOutDir
    $manifest.artifacts += @{
        name   = $chromiumZipName
        path   = $chromiumZip
        sha256 = $null
        bytes  = (Get-Item -LiteralPath $chromiumZip).Length
    }
} else {
    $manifest.notes += "Chromium pack skipped (-SkipChromium)"
    $existing = @(
        Get-ChildItem -Path $OutputDir -Filter $chromiumZipName -File -ErrorAction SilentlyContinue | Select-Object -First 1
        Get-ChildItem -Path $RepoRoot -Filter $chromiumZipName -File -ErrorAction SilentlyContinue | Select-Object -First 1
    ) | Where-Object { $_ } | Select-Object -First 1
    if ($existing) {
        if ($existing.DirectoryName -ne $OutputDir) {
            Copy-Item -LiteralPath $existing.FullName -Destination $chromiumZip -Force
            $existing = Get-Item -LiteralPath $chromiumZip
        }
        $manifest.chromiumBuildVersion = Get-ChromeBuildVersion -BuildDir $ChromiumOutDir
        $manifest.artifacts += @{
            name   = $chromiumZipName
            path   = $existing.FullName
            sha256 = $null
            bytes  = $existing.Length
        }
    }
}

foreach ($i in 0..($manifest.artifacts.Count - 1)) {
    $path = $manifest.artifacts[$i].path
    if ($path -and (Test-Path -LiteralPath $path)) {
        $hash = Get-FileHash -LiteralPath $path -Algorithm SHA256
        $manifest.artifacts[$i].sha256 = $hash.Hash.ToLowerInvariant()
    }
}

if ($GenerateSbom) {
    Write-Step "Generating SBOM (-GenerateSbom)"
    $sbomScript = Join-Path $PSScriptRoot "sbom.ps1"
    & $sbomScript -Version $Version -OutputDir $OutputDir
    if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {
        throw "sbom.ps1 failed with exit code $LASTEXITCODE"
    }
    $spdxPath = Join-Path $OutputDir "sbom.spdx.json"
    if (-not (Test-Path -LiteralPath $spdxPath)) {
        throw "sbom.ps1 did not produce sbom.spdx.json"
    }
    foreach ($sbomName in @("sbom-node.cdx.json", "sbom-rust.cdx.json", "sbom.spdx.json")) {
        $sbomPath = Join-Path $OutputDir $sbomName
        if (Test-Path -LiteralPath $sbomPath) {
            $manifest.artifacts += @{
                name   = $sbomName
                path   = $sbomPath
                sha256 = $null
                bytes  = (Get-Item -LiteralPath $sbomPath).Length
            }
        }
    }
    foreach ($i in 0..($manifest.artifacts.Count - 1)) {
        $path = $manifest.artifacts[$i].path
        if ($path -and (Test-Path -LiteralPath $path) -and -not $manifest.artifacts[$i].sha256) {
            $hash = Get-FileHash -LiteralPath $path -Algorithm SHA256
            $manifest.artifacts[$i].sha256 = $hash.Hash.ToLowerInvariant()
        }
    }
}

$manifest.finishedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$manifestPath = Join-Path $OutputDir "release-manifest.json"
$manifest | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $manifestPath -Encoding utf8

Write-Host ""
Write-Host "Release build complete." -ForegroundColor Green
Write-Host "  Output directory: $OutputDir"
Write-Host ""
Write-Host "Artifacts:"
foreach ($artifact in $manifest.artifacts) {
    $sizeMb = [math]::Round($artifact.bytes / 1MB, 2)
    Write-Host ("  {0,-48} {1,8} MB" -f $artifact.name, $sizeMb)
}
Write-Host ""
Write-Host "Next steps (see docs/RELEASE.md):"
Write-Host "  1. Review release-manifest.json and CHANGELOG.md"
Write-Host "  2. git tag -a v$Version -m `"intent-base v$Version`""
Write-Host "  3. gh release create v$Version --title `"v$Version`" --notes-file CHANGELOG.md dist/release/v$Version/*.zip dist/release/v$Version/*.exe"
if ($BuildInstaller) {
    Write-Host ""
    Write-Step "Building unified installer (-BuildInstaller)"
    $installerScript = Join-Path $PSScriptRoot "installer\build.ps1"
    & $installerScript -Version $Version -ReleaseDir $OutputDir
    if ($LASTEXITCODE -ne 0) {
        throw "installer/build.ps1 failed with exit code $LASTEXITCODE"
    }
    $unified = Join-Path $OutputDir "intent-base-setup-v$Version-win64.exe"
    if (Test-Path -LiteralPath $unified) {
        $manifest.artifacts += @{
            name   = "intent-base-setup-v$Version-win64.exe"
            path   = $unified
            sha256 = $null
            bytes  = (Get-Item -LiteralPath $unified).Length
        }
        $manifest | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $manifestPath -Encoding utf8
        Write-Host "  unified installer: $unified" -ForegroundColor DarkGray
    }
}
if ($PublishSdk -or $PublishSdkLive) {
    Write-Host ""
    Write-Host "SDK publish requested — running tools/publish-sdk.ps1 ..."
    $publishArgs = @("-Version", $Version)
    if ($PublishSdkLive) { $publishArgs += "-Publish" } else { $publishArgs += "-DryRun" }
    & (Join-Path $PSScriptRoot "publish-sdk.ps1") @publishArgs
    if ($LASTEXITCODE -ne 0) { throw "publish-sdk.ps1 failed with exit code $LASTEXITCODE" }
}
Write-Host ""
