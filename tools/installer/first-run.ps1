#Requires -Version 5.1
<#
.SYNOPSIS
  Post-install first-run setup for intent-base on Windows.

.DESCRIPTION
  Writes default config under %ProgramData%\intent-base\config.json,
  sets user-level INTENT_BASE_* environment variables, starts profile-service,
  and waits for the HTTP health endpoint.

.PARAMETER InstallDir
  Root install directory (contains profile-service.exe, chromium\, desktop\).

.PARAMETER DataDir
  Profile data root. Defaults to %ProgramData%\intent-base\data.

.EXAMPLE
  .\first-run.ps1 -InstallDir "C:\Program Files\intent-base"
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$InstallDir,
    [string]$DataDir = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Write-Step([string]$Message) {
    Write-Host "==> $Message" -ForegroundColor Cyan
}

$programData = [Environment]::GetFolderPath("CommonApplicationData")
if (-not $DataDir) {
    $DataDir = Join-Path $programData "intent-base\data"
}

$serviceExe = Join-Path $InstallDir "profile-service.exe"
$chromiumExe = Join-Path $InstallDir "chromium\chrome.exe"
$configDir = Join-Path $programData "intent-base"
$configPath = Join-Path $configDir "config.json"

if (-not (Test-Path -LiteralPath $serviceExe)) {
    throw "profile-service.exe not found: $serviceExe"
}

New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
New-Item -ItemType Directory -Force -Path $configDir | Out-Null

$config = [ordered]@{
    schemaVersion = 1
    installDir    = $InstallDir
    dataDir       = $DataDir
    chromiumPath  = $(if (Test-Path -LiteralPath $chromiumExe) { $chromiumExe } else { $null })
    serviceUrl    = "http://127.0.0.1:17390"
    createdAt     = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
}

$config | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $configPath -Encoding utf8
Write-Step "Wrote $configPath"

[Environment]::SetEnvironmentVariable("INTENT_BASE_DATA_DIR", $DataDir, "User")
[Environment]::SetEnvironmentVariable("INTENT_BASE_CHROMIUM_PATH", $config.chromiumPath, "User")
[Environment]::SetEnvironmentVariable("INTENT_BASE_SERVICE_URL", $config.serviceUrl, "User")

Write-Step "Starting profile-service"
$logDir = Join-Path $configDir "logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$stdout = Join-Path $logDir "profile-service.stdout.log"
$stderr = Join-Path $logDir "profile-service.stderr.log"

$existing = Get-Process -Name "profile-service" -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host "  profile-service already running (pid $($existing.Id))" -ForegroundColor DarkGray
} else {
    Start-Process -FilePath $serviceExe `
        -WorkingDirectory $InstallDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput $stdout `
        -RedirectStandardError $stderr | Out-Null
}

Write-Step "Waiting for health endpoint"
$healthUrl = "$($config.serviceUrl)/api/v1/health"
$deadline = (Get-Date).AddSeconds(30)
$ok = $false
while ((Get-Date) -lt $deadline) {
    try {
        $resp = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 3
        if ($resp.ok) {
            $ok = $true
            break
        }
    } catch {
        Start-Sleep -Milliseconds 500
    }
}

if ($ok) {
    Write-Host "Profile Service is online." -ForegroundColor Green
    exit 0
}

Write-Host "WARN: health check timed out — service may still be starting." -ForegroundColor Yellow
Write-Host "  Logs: $stdout"
exit 1
