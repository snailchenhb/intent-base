#Requires -Version 5.1
<#
.SYNOPSIS
  Generate Node + Rust SBOM artifacts for a release.

.PARAMETER Version
  Release version label embedded in SPDX metadata.

.PARAMETER OutputDir
  Directory for SBOM files. Defaults to dist/release/v<Version>.

.EXAMPLE
  .\tools\sbom.ps1 -Version 1.0.0
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$Version,
    [string]$OutputDir = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Write-Step([string]$Message) {
    Write-Host "==> $Message" -ForegroundColor Cyan
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
if (-not $OutputDir) {
    $OutputDir = Join-Path $RepoRoot "dist\release\v$Version"
}
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
$OutputDir = (Resolve-Path -LiteralPath $OutputDir).Path

$nodeOut = Join-Path $OutputDir "sbom-node.cdx.json"
$rustOut = Join-Path $OutputDir "sbom-rust.cdx.json"
$spdxOut = Join-Path $OutputDir "sbom.spdx.json"
$notes = @()

Write-Step "Node SBOM (cyclonedx-npm)"
Push-Location $RepoRoot
try {
    pnpm dlx --yes @cyclonedx/cyclonedx-npm `
        --output-file $nodeOut `
        --omit dev `
        --spec-version 1.5 `
        --package-lock-only `
        --ignore-npm-errors 2>&1 | Out-Host
    if (-not (Test-Path -LiteralPath $nodeOut)) {
        throw "cyclonedx-npm did not produce $nodeOut"
    }
} catch {
    $notes += "Node SBOM failed: $($_.Exception.Message)"
    Write-Host "  WARN: Node SBOM generation failed" -ForegroundColor Yellow
} finally {
    Pop-Location
}

Write-Step "Rust SBOM (cargo-cyclonedx)"
Push-Location $RepoRoot
try {
    $cyclonedx = Get-Command cargo-cyclonedx -ErrorAction SilentlyContinue
    if (-not $cyclonedx) {
        cargo install cargo-cyclonedx --locked 2>&1 | Out-Host
        $cyclonedx = Get-Command cargo-cyclonedx -ErrorAction SilentlyContinue
    }
    if ($cyclonedx) {
        cargo cyclonedx --format json --output $rustOut --all-features --workspace 2>&1 | Out-Host
    } else {
        throw "cargo-cyclonedx unavailable"
    }
    if (-not (Test-Path -LiteralPath $rustOut)) {
        throw "cargo cyclonedx did not produce $rustOut"
    }
} catch {
    $notes += "Rust SBOM failed: $($_.Exception.Message)"
    Write-Host "  WARN: Rust SBOM generation failed" -ForegroundColor Yellow
} finally {
    Pop-Location
}

Write-Step "SPDX aggregate manifest"
$nodeHash = if (Test-Path -LiteralPath $nodeOut) {
    (Get-FileHash -LiteralPath $nodeOut -Algorithm SHA256).Hash.ToLowerInvariant()
} else { $null }
$rustHash = if (Test-Path -LiteralPath $rustOut) {
    (Get-FileHash -LiteralPath $rustOut -Algorithm SHA256).Hash.ToLowerInvariant()
} else { $null }

$spdx = [ordered]@{
    spdxVersion       = "SPDX-2.3"
    dataLicense       = "CC0-1.0"
    SPDXID            = "SPDXRef-DOCUMENT"
    name              = "intent-base-v$Version"
    documentNamespace = "https://intent-base.dev/spdx/v$Version"
    creationInfo      = [ordered]@{
        created  = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
        creators = @("Tool: intent-base-sbom.ps1")
    }
    packages          = @(
        [ordered]@{
            name             = "intent-base-node"
            SPDXID           = "SPDXRef-Package-node"
            versionInfo      = $Version
            downloadLocation = "NOASSERTION"
            filesAnalyzed    = $false
            externalRefs     = @(
                [ordered]@{
                    referenceCategory = "OTHER"
                    referenceType     = "cyclonedx"
                    referenceLocator  = "sbom-node.cdx.json"
                }
            )
        },
        [ordered]@{
            name             = "intent-base-rust"
            SPDXID           = "SPDXRef-Package-rust"
            versionInfo      = $Version
            downloadLocation = "NOASSERTION"
            filesAnalyzed    = $false
            externalRefs     = @(
                [ordered]@{
                    referenceCategory = "OTHER"
                    referenceType     = "cyclonedx"
                    referenceLocator  = "sbom-rust.cdx.json"
                }
            )
        }
    )
    notes             = $notes
    artifacts         = @(
        if ($nodeHash) {
            [ordered]@{
                name   = "sbom-node.cdx.json"
                path   = $nodeOut
                sha256 = $nodeHash
            }
        }
        if ($rustHash) {
            [ordered]@{
                name   = "sbom-rust.cdx.json"
                path   = $rustOut
                sha256 = $rustHash
            }
        }
    )
}

$spdx | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $spdxOut -Encoding utf8

Write-Host ""
Write-Host "SBOM generation complete." -ForegroundColor Green
Write-Host "  Output: $OutputDir"
if (Test-Path -LiteralPath $nodeOut) { Write-Host "  - sbom-node.cdx.json" }
if (Test-Path -LiteralPath $rustOut) { Write-Host "  - sbom-rust.cdx.json" }
Write-Host "  - sbom.spdx.json"
