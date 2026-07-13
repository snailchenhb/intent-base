#Requires -Version 5.1
<#
.SYNOPSIS
  Run verify_fonts.mjs (F-017) on an ephemeral CI profile.
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\_lib.ps1"
Invoke-IntentBaseMjsVerify -ScriptName "verify_fonts.mjs" -ArtifactsSubdir "fonts"
