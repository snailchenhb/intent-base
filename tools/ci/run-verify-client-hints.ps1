#Requires -Version 5.1
<#
.SYNOPSIS
  Run verify_client_hints.mjs (F-011) on an ephemeral CI profile.
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\_lib.ps1"
Invoke-IntentBaseMjsVerify -ScriptName "verify_client_hints.mjs" -ArtifactsSubdir "client-hints"
