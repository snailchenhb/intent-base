@echo off
setlocal

for %%I in ("%~dp0.") do set "TARGET_DIR=%%~fI"
echo Repairing Intent Chromium runtime permissions for:
echo   %TARGET_DIR%
echo.

set "FAILED=0"

rem ALL APPLICATION PACKAGES — broad grant for portable / zip deployments.
icacls "%TARGET_DIR%" /grant *S-1-15-2-2:(OI)(CI)(RX) /T /C
if errorlevel 1 set "FAILED=1"

rem Chrome App Container capability SIDs (same as official setup.exe /
rem ConfigureAppContainerSandbox in chrome/installer/setup).
for %%S in (
  S-1-15-3-1024-3424233489-972189580-2057154623-747635277-1604371224-316187997-3786583170-1043257646
  S-1-15-3-1024-2302894289-466761758-1166120688-1039016420-2430351297-4240214049-4028510897-3317428798
) do (
  icacls "%TARGET_DIR%" /grant *%%S:(OI)(CI)(RX) /T /C
  if errorlevel 1 set "FAILED=1"
)

if "%FAILED%"=="1" (
  echo.
  echo Failed to repair one or more ACL entries.
  exit /b 1
)

echo.
echo Permissions repaired successfully.
