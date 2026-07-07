#Requires -Version 5.1
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Get-IntentBaseRepoRoot {
    if ($env:INTENT_BASE_REPO_ROOT) {
        return (Resolve-Path $env:INTENT_BASE_REPO_ROOT).Path
    }
    return (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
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

function Get-IntentBasePnpm {
    param([string]$RepoRoot)
    return Find-CommandPath @(
        (Get-Command pnpm -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
        (Join-Path $RepoRoot ".tooling\pnpm.cmd")
    )
}

function Get-IntentBaseServiceUrl {
    $port = if ($env:INTENT_BASE_PORT) { $env:INTENT_BASE_PORT } else { "17390" }
    return "http://127.0.0.1:$port"
}

function Stop-IntentBaseChrome {
    Get-Process chrome, chrome-bin -ErrorAction SilentlyContinue |
        Where-Object {
            $_.Path -and (
                $_.Path -match "runtime\\bin\\chromium" -or
                $_.Path -match "runtime-ci" -or
                $_.Path -match "out\\intentbase"
            )
        } |
        ForEach-Object { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }
}

function Clear-ProfileUserDataLocks {
    param([string]$UserDataRoot)
    if (-not (Test-Path -LiteralPath $UserDataRoot)) { return }
    foreach ($name in @("lockfile", "DevToolsActivePort", "SingletonLock", "SingletonCookie", "SingletonSocket")) {
        Remove-Item (Join-Path $UserDataRoot $name) -Force -ErrorAction SilentlyContinue
        Remove-Item (Join-Path $UserDataRoot "Default\$name") -Force -ErrorAction SilentlyContinue
    }
}
