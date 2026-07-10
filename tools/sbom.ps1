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

function Resolve-ToolPath {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Name
    )

    $cmd = Get-Command $Name -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $cmd) {
        throw "command not found: $Name"
    }

    if ($cmd.CommandType -eq "Application") {
        return $cmd.Source
    }

    $dir = Split-Path -Parent $cmd.Source
    foreach ($candidate in @("$Name.cmd", "$Name.exe", "$Name.bat")) {
        $path = Join-Path $dir $candidate
        if (Test-Path -LiteralPath $path) {
            return (Resolve-Path -LiteralPath $path).Path
        }
    }

    return $cmd.Source
}

function Invoke-External {
    param(
        [Parameter(Mandatory = $true)]
        [string]$FilePath,
        [string[]]$ArgumentList = @()
    )

    $resolvedPath = Resolve-ToolPath -Name $FilePath
    $proc = Start-Process `
        -FilePath $resolvedPath `
        -ArgumentList $ArgumentList `
        -WorkingDirectory (Get-Location).Path `
        -Wait `
        -PassThru `
        -NoNewWindow

    if ($proc.ExitCode -ne 0) {
        $cmd = "$FilePath $($ArgumentList -join ' ')"
        throw "command failed with exit code $($proc.ExitCode): $cmd"
    }
}

function Get-PnpmMajorVersion {
    $pnpm = Get-Command pnpm -ErrorAction SilentlyContinue
    if (-not $pnpm) { return $null }
    $raw = (& pnpm --version 2>$null).Trim()
    if ($raw -match '^(\d+)') { return [int]$Matches[1] }
    return $null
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

Write-Step "Node SBOM"
Push-Location $RepoRoot
try {
    $pnpmMajor = Get-PnpmMajorVersion
    if ($pnpmMajor -ge 11) {
        Write-Host "  using pnpm sbom (pnpm $pnpmMajor.x)" -ForegroundColor DarkGray
        Invoke-External -FilePath "pnpm" -ArgumentList @(
            "sbom", "--sbom-format", "cyclonedx", "--prod", "--lockfile-only", "--out", $nodeOut
        )
    } else {
        Write-Host "  using @cyclonedx/cdxgen (pnpm workspace)" -ForegroundColor DarkGray
        Invoke-External -FilePath "pnpm" -ArgumentList @(
            "dlx", "@cyclonedx/cdxgen", "-o", $nodeOut, "--spec-version", "1.5"
        )
    }
    if (-not (Test-Path -LiteralPath $nodeOut)) {
        throw "Node SBOM tool did not produce $nodeOut"
    }
} catch {
    $notes += "Node SBOM failed: $($_.Exception.Message)"
    Write-Host "  WARN: Node SBOM generation failed" -ForegroundColor Yellow
} finally {
    Pop-Location
}

Write-Step "Rust SBOM (cargo-cyclonedx)"
Push-Location $RepoRoot
$generatedRust = @()
try {
    $cyclonedx = Get-Command cargo-cyclonedx -ErrorAction SilentlyContinue
    if (-not $cyclonedx) {
        Write-Host "  installing cargo-cyclonedx..." -ForegroundColor DarkGray
        Invoke-External -FilePath "cargo" -ArgumentList @("install", "cargo-cyclonedx", "--locked")
        $cyclonedx = Get-Command cargo-cyclonedx -ErrorAction SilentlyContinue
    }
    if (-not $cyclonedx) {
        throw "cargo-cyclonedx unavailable after install"
    }

    $manifestPath = Join-Path $RepoRoot "services\profile-service\Cargo.toml"
    Invoke-External -FilePath "cargo" -ArgumentList @(
        "cyclonedx",
        "--manifest-path", $manifestPath,
        "--format", "json",
        "--all-features",
        "--spec-version", "1.5"
    )

    $rustSourceDirs = @(
        (Join-Path $RepoRoot "services\profile-service"),
        (Join-Path $RepoRoot "crates\intent-base-types"),
        (Join-Path $RepoRoot "apps\desktop\src-tauri")
    )
    $generatedRust = @(
        foreach ($dir in $rustSourceDirs) {
            if (-not (Test-Path -LiteralPath $dir)) { continue }
            Get-ChildItem -Path $dir -File -ErrorAction SilentlyContinue |
                Where-Object {
                    $_.LastWriteTime -gt (Get-Date).AddMinutes(-5) -and
                    ($_.Name -like "*.cdx.json" -or $_.Name -eq "sbom-rust.json")
                }
        }
    )
    $primary = Join-Path $RepoRoot "services\profile-service\profile-service.cdx.json"
    if (Test-Path -LiteralPath $primary) {
        Copy-Item -LiteralPath $primary -Destination $rustOut -Force
    } elseif ($generatedRust.Count -gt 0) {
        Copy-Item -LiteralPath $generatedRust[0].FullName -Destination $rustOut -Force
    }

    foreach ($artifact in $generatedRust) {
        Remove-Item -LiteralPath $artifact.FullName -Force -ErrorAction SilentlyContinue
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
if ($notes.Count -gt 0) {
    Write-Host "  warnings: $($notes.Count) (see sbom.spdx.json notes)" -ForegroundColor Yellow
}

exit 0
