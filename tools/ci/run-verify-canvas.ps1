#Requires -Version 5.1
<#
.SYNOPSIS
  Run verify_canvas_tampering.mjs (F-009) on an ephemeral CI profile.
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\_lib.ps1"
Invoke-IntentBaseMjsVerify -ScriptName "verify_canvas_tampering.mjs" -ArtifactsSubdir "canvas-tampering"
