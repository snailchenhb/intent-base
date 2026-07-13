#Requires -Version 5.1
<#
.SYNOPSIS
  Run verify_webgl.mjs (F-014) on an ephemeral CI profile.
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\_lib.ps1"
Invoke-IntentBaseMjsVerify -ScriptName "verify_webgl.mjs" -ArtifactsSubdir "webgl"
