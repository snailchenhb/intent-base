@echo off
setlocal

call "%~dp0repair_intent_permissions.bat"
if errorlevel 1 (
  exit /b 1
)

start "" "%~dp0chrome.exe" %*
