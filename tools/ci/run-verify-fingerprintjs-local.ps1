#Requires -Version 5.1
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\_lib.ps1"
Invoke-IntentBaseMjsVerify -ScriptName "verify_fingerprintjs_local.mjs" -ArtifactsSubdir "fingerprintjs-local"
