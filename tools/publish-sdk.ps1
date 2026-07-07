#Requires -Version 5.1
<#
.SYNOPSIS
  Build and optionally publish @intent-base/sdk (npm) and intent-base-sdk (PyPI).

.PARAMETER Version
  Expected SDK version (validates package.json / pyproject.toml). Default: read from sdks/node.

.PARAMETER DryRun
  Build, test, npm pack, python -m build, twine check — no upload.

.PARAMETER Publish
  Actually run npm publish and twine upload (requires credentials).

.PARAMETER SkipNode
  Skip npm steps.

.PARAMETER SkipPython
  Skip PyPI steps.

.PARAMETER SkipTests
  Skip pnpm test / pytest before pack.

.EXAMPLE
  .\publish-sdk.ps1 -DryRun

.EXAMPLE
  .\publish-sdk.ps1 -Publish -SkipPython
#>
[CmdletBinding()]
param(
    [string]$Version = "",
    [switch]$DryRun,
    [switch]$Publish,
    [switch]$SkipNode,
    [switch]$SkipPython,
    [switch]$SkipTests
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

function Invoke-Pnpm {
    param([string[]]$Arguments, [string]$WorkingDirectory)
    $repoRoot = Get-RepoRoot
    $pnpm = Find-CommandPath @(
        (Get-Command pnpm -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
        (Join-Path $repoRoot ".tooling\pnpm.cmd")
    )
    if (-not $pnpm) { throw "pnpm not found" }
    Push-Location $WorkingDirectory
    try {
        & $pnpm @Arguments
        if ($LASTEXITCODE -ne 0) { throw "pnpm failed: $Arguments" }
    } finally {
        Pop-Location
    }
}

function Get-Python {
    $candidates = @()
    $localAppData = $env:LOCALAPPDATA
    if ($localAppData) {
        $candidates += Get-ChildItem -Path (Join-Path $localAppData "Programs\Python") -Recurse -Filter python.exe -ErrorAction SilentlyContinue |
            Sort-Object FullName -Descending |
            ForEach-Object { $_.FullName }
    }
    $candidates += @(
        (Join-Path ${env:ProgramFiles} "Python312\python.exe"),
        (Join-Path ${env:ProgramFiles} "Python311\python.exe"),
        (Join-Path ${env:ProgramFiles} "Python310\python.exe"),
        (Get-Command py -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
        (Get-Command python -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)
    )
    foreach ($candidate in $candidates) {
        if (-not $candidate) { continue }
        if ($candidate -match "\\WindowsApps\\") { continue }
        if (-not (Test-Path -LiteralPath $candidate)) { continue }
        return $candidate
    }
    throw "python not found (install Python 3.9+ or add to PATH)"
}

function Invoke-Python {
    param([string[]]$Arguments, [string]$WorkingDirectory)
    $python = Get-Python
    Push-Location $WorkingDirectory
    try {
        & $python @Arguments
        if ($LASTEXITCODE -ne 0) { throw "python failed: $Arguments" }
    } finally {
        Pop-Location
    }
}
function Get-Npm {
    $node = Find-CommandPath @(
        (Get-Command node -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
        (Join-Path ${env:ProgramFiles} "nodejs\node.exe")
    )
    $candidates = @(
        (Get-Command npm -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
        (Join-Path ${env:ProgramFiles} "nodejs\npm.cmd")
    )
    if ($node) {
        $candidates += (Join-Path (Split-Path -Parent $node) "npm.cmd")
    }
    $npm = Find-CommandPath $candidates
    if (-not $npm) { throw "npm not found (install Node.js or add npm to PATH)" }
    return $npm
}

function Invoke-Npm {
    param([string[]]$Arguments, [string]$WorkingDirectory)
    $npm = Get-Npm
    Push-Location $WorkingDirectory
    try {
        & $npm @Arguments
        if ($LASTEXITCODE -ne 0) { throw "npm failed: $($Arguments -join ' ')" }
    } finally {
        Pop-Location
    }
}

function Test-NpmVersionPublished {
    param([string]$Package, [string]$Version)
    $npm = Get-Npm
    & $npm view "${Package}@${Version}" version 2>$null | Out-Null
    return $LASTEXITCODE -eq 0
}

function Test-PypiVersionPublished {
    param([string]$Package, [string]$Version)
    try {
        $resp = Invoke-RestMethod -Uri "https://pypi.org/pypi/$Package/json" -TimeoutSec 15
        return $null -ne $resp.releases.$Version
    } catch {
        return $false
    }
}

function Invoke-NpmPublishStep {
    param(
        [string]$NodeDir,
        [string]$Version,
        [switch]$Publish
    )
    $package = "@intent-base/sdk"
    if (Test-NpmVersionPublished -Package $package -Version $Version) {
        Write-Host "  npm: $package@$Version already published — skipping" -ForegroundColor Yellow
        return
    }

    try {
        Invoke-Npm -Arguments @("publish", "--access", "public", "--dry-run") -WorkingDirectory $NodeDir
    } catch {
        Write-Host "  npm dry-run skipped ($($_.Exception.Message))" -ForegroundColor DarkGray
    }

    if ($Publish) {
        Write-Step "npm publish (live)"
        Invoke-Npm -Arguments @("publish", "--access", "public") -WorkingDirectory $NodeDir
    }
}

function Read-NodeSdkVersion {
    param([string]$RepoRoot)
    $pkg = Get-Content (Join-Path $RepoRoot "sdks\node\package.json") -Raw | ConvertFrom-Json
    return [string]$pkg.version
}

function Assert-SdkVersion {
    param([string]$RepoRoot, [string]$Expected)
    $nodeVer = Read-NodeSdkVersion -RepoRoot $RepoRoot
    if ($nodeVer -ne $Expected) {
        throw "sdks/node/package.json version is $nodeVer, expected $Expected"
    }
    $pyProject = Get-Content (Join-Path $RepoRoot "sdks\python\pyproject.toml") -Raw
    if ($pyProject -notmatch "version = `"$([regex]::Escape($Expected))`"") {
        throw "sdks/python/pyproject.toml version mismatch (expected $Expected)"
    }
    $init = Get-Content (Join-Path $RepoRoot "sdks\python\intent_base\__init__.py") -Raw
    if ($init -notmatch "__version__ = `"$([regex]::Escape($Expected))`"") {
        throw "intent_base.__version__ mismatch (expected $Expected)"
    }
    Write-Host "  SDK version $Expected OK" -ForegroundColor DarkGray
}

$RepoRoot = Get-RepoRoot
if (-not $Version) {
    $Version = Read-NodeSdkVersion -RepoRoot $RepoRoot
}

if (-not $DryRun -and -not $Publish) {
    $DryRun = $true
    Write-Host "Defaulting to -DryRun (pass -Publish to upload)" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "intent-base SDK publish v$Version" -ForegroundColor Green
Write-Host "  mode: $(if ($Publish) { 'PUBLISH' } else { 'dry-run' })"
Write-Host ""

Assert-SdkVersion -RepoRoot $RepoRoot -Expected $Version

if (-not $SkipTests) {
    Write-Step "pnpm test (SDK + detection-runner)"
    Invoke-Pnpm -Arguments @("test") -WorkingDirectory $RepoRoot
}

if (-not $SkipNode) {
    Write-Step "npm: build + pack"
    Invoke-Pnpm -Arguments @("--filter", "@intent-base/sdk", "build") -WorkingDirectory $RepoRoot
    Invoke-Pnpm -Arguments @("--filter", "@intent-base/sdk", "test") -WorkingDirectory $RepoRoot

    $nodeDir = Join-Path $RepoRoot "sdks\node"
    Get-ChildItem -Path $nodeDir -Filter "*.tgz" -ErrorAction SilentlyContinue | Remove-Item -Force
    Invoke-Npm -Arguments @("pack") -WorkingDirectory $nodeDir
    Invoke-NpmPublishStep -NodeDir $nodeDir -Version $Version -Publish:$Publish
}

if (-not $SkipPython) {
    Write-Step "PyPI: build + twine check"
    $pyDir = Join-Path $RepoRoot "sdks\python"
    Invoke-Python -Arguments @("-m", "pip", "install", "-q", "build", "twine") -WorkingDirectory $pyDir
    if (Test-Path -LiteralPath (Join-Path $pyDir "dist")) {
        Remove-Item -LiteralPath (Join-Path $pyDir "dist") -Recurse -Force
    }
    Invoke-Python -Arguments @("-m", "build") -WorkingDirectory $pyDir
    Invoke-Python -Arguments @("-m", "twine", "check", "dist/*") -WorkingDirectory $pyDir
    $pypiPackage = "intent-base-sdk"
    if (Test-PypiVersionPublished -Package $pypiPackage -Version $Version) {
        Write-Host "  PyPI: $pypiPackage@$Version already published — skipping" -ForegroundColor Yellow
    } elseif ($Publish) {
        Write-Step "twine upload (live)"
        Invoke-Python -Arguments @("-m", "twine", "upload", "dist/*") -WorkingDirectory $pyDir
    }
}

Write-Host ""
Write-Host "SDK publish complete ($Version)." -ForegroundColor Green
if ($DryRun -and -not $Publish) {
    Write-Host "  Dry-run only. To publish: .\tools\publish-sdk.ps1 -Publish -Version $Version"
}
Write-Host ""
