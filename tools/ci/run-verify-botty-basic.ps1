#Requires -Version 5.1
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\_lib.ps1"
Invoke-IntentBaseMjsVerify -ScriptName "verify_botty_basic.mjs" -ArtifactsSubdir "botty-basic" -ExtraArgs @("--skip-perf")
