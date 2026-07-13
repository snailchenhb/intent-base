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

function New-IntentBaseEphemeralProfile {
    param(
        [string]$ServiceUrl,
        [string]$Seed = "ci-regression-a",
        [string]$Name = "ci-verify"
    )
    $body = @{ name = $Name; seed = $Seed } | ConvertTo-Json
    $res = Invoke-RestMethod -Method POST -Uri "$ServiceUrl/api/v1/profiles" `
        -ContentType "application/json" -Body $body
    if (-not $res.id) { throw "create profile failed for seed $Seed" }
    return $res.id
}

function Remove-IntentBaseEphemeralProfile {
    param(
        [string]$ServiceUrl,
        [string]$ProfileId
    )
    try {
        Invoke-RestMethod -Method POST -Uri "$ServiceUrl/api/v1/profiles/$ProfileId/stop" -ErrorAction SilentlyContinue | Out-Null
        Invoke-RestMethod -Method DELETE -Uri "$ServiceUrl/api/v1/profiles/$ProfileId" -ErrorAction SilentlyContinue | Out-Null
    } catch {}
}

function Invoke-IntentBaseMjsVerify {
    param(
        [Parameter(Mandatory)][string]$ScriptName,
        [Parameter(Mandatory)][string]$ArtifactsSubdir,
        [string]$ProfileSeed = "ci-regression-a",
        [string]$ProfileName = "ci-verify",
        [string[]]$ExtraArgs = @(),
        [switch]$AllowFail
    )
    $RepoRoot = Get-IntentBaseRepoRoot
    $ScriptPath = Join-Path $RepoRoot "validation\scripts\$ScriptName"
    if (-not (Test-Path -LiteralPath $ScriptPath)) {
        Write-Host "  skip $ScriptName (not found)" -ForegroundColor Yellow
        return
    }
    $ServiceUrl = Get-IntentBaseServiceUrl
    $runId = if ($env:GITHUB_RUN_ID) { $env:GITHUB_RUN_ID } else { "local" }
    $OutDir = Join-Path $RepoRoot "validation\artifacts\$ArtifactsSubdir\ci-$runId"
    New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

    $profileId = New-IntentBaseEphemeralProfile -ServiceUrl $ServiceUrl -Seed $ProfileSeed -Name $ProfileName
    try {
        Write-Host "Running $ScriptName -> $OutDir" -ForegroundColor Cyan
        $node = (Get-Command node -ErrorAction Stop).Source
        $prevProfile = $env:INTENT_BASE_PROFILE_ID
        $prevService = $env:INTENT_BASE_SERVICE_URL
        $env:INTENT_BASE_PROFILE_ID = $profileId
        $env:INTENT_BASE_SERVICE_URL = $ServiceUrl
        try {
            & $node $ScriptPath --profile $profileId --output $OutDir @ExtraArgs
        } finally {
            if ($null -eq $prevProfile) { Remove-Item Env:INTENT_BASE_PROFILE_ID -ErrorAction SilentlyContinue }
            else { $env:INTENT_BASE_PROFILE_ID = $prevProfile }
            if ($null -eq $prevService) { Remove-Item Env:INTENT_BASE_SERVICE_URL -ErrorAction SilentlyContinue }
            else { $env:INTENT_BASE_SERVICE_URL = $prevService }
        }
        if ($LASTEXITCODE -ne 0) {
            if ($AllowFail) {
                Write-Host "  $ScriptName failed (allowed) exit=$LASTEXITCODE" -ForegroundColor Yellow
            } else {
                throw "$ScriptName failed with exit code $LASTEXITCODE"
            }
        } else {
            Write-Host "  $ScriptName passed" -ForegroundColor Green
        }
    } finally {
        Remove-IntentBaseEphemeralProfile -ServiceUrl $ServiceUrl -ProfileId $profileId
    }
}
