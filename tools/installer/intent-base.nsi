; intent-base unified Windows installer (NSIS)
; Bundles profile-service, desktop setup, and chromium zip extracted at install time.

!include "MUI2.nsh"
!include "FileFunc.nsh"

!define PRODUCT_NAME "intent-base"
!define PRODUCT_PUBLISHER "intent-base"
!define PRODUCT_WEB_SITE "https://github.com/intent-base/intent-base"
!define PRODUCT_DIR_REGKEY "Software\Microsoft\Windows\CurrentVersion\App Paths\intent-base-desktop.exe"
!define PRODUCT_UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_NAME}"

; Passed by build.ps1: /DVERSION=1.0.0 /DSTAGING=staging-path /DOUTFILE=full-path
!ifndef VERSION
  !define VERSION "1.0.0"
!endif
!ifndef STAGING
  !error "STAGING must be set via /DSTAGING=..."
!endif
!ifndef OUTFILE
  !define OUTFILE "intent-base-setup-v${VERSION}-win64.exe"
!endif

Name "${PRODUCT_NAME} ${VERSION}"
OutFile "${OUTFILE}"
InstallDir "$PROGRAMFILES64\intent-base"
InstallDirRegKey HKLM "${PRODUCT_DIR_REGKEY}" ""
RequestExecutionLevel admin
ShowInstDetails show

!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Section "MainSection" SEC01
  SetOutPath "$INSTDIR"
  File "${STAGING}\profile-service.exe"
  File "${STAGING}\first-run.ps1"

  SetOutPath "$INSTDIR\desktop"
  File "${STAGING}\intent-base-desktop-setup.exe"

  SetOutPath "$INSTDIR\chromium"
  File /r "${STAGING}\chromium\*.*"

  WriteRegStr HKLM "${PRODUCT_DIR_REGKEY}" "" "$INSTDIR\desktop\intent-base-desktop-setup.exe"
  WriteRegStr HKLM "${PRODUCT_UNINST_KEY}" "DisplayName" "${PRODUCT_NAME}"
  WriteRegStr HKLM "${PRODUCT_UNINST_KEY}" "UninstallString" "$INSTDIR\uninstall.exe"
  WriteRegStr HKLM "${PRODUCT_UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${PRODUCT_UNINST_KEY}" "Publisher" "${PRODUCT_PUBLISHER}"
  WriteRegStr HKLM "${PRODUCT_UNINST_KEY}" "URLInfoAbout" "${PRODUCT_WEB_SITE}"

  ; Install desktop app silently into $INSTDIR\desktop-app
  nsExec::ExecToLog '"$INSTDIR\desktop\intent-base-desktop-setup.exe" /S /D=$INSTDIR\desktop-app'
  Pop $0

  ; Run first-run setup (service + config)
  nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\first-run.ps1" -InstallDir "$INSTDIR"'
  Pop $0

  CreateDirectory "$SMPROGRAMS\intent-base"
  CreateShortCut "$SMPROGRAMS\intent-base\intent-base Desktop.lnk" "$INSTDIR\desktop-app\intent-base.exe"
  CreateShortCut "$DESKTOP\intent-base.lnk" "$INSTDIR\desktop-app\intent-base.exe"

  WriteUninstaller "$INSTDIR\uninstall.exe"
SectionEnd

Section "Uninstall"
  Delete "$INSTDIR\profile-service.exe"
  Delete "$INSTDIR\first-run.ps1"
  Delete "$INSTDIR\uninstall.exe"
  RMDir /r "$INSTDIR\desktop"
  RMDir /r "$INSTDIR\desktop-app"
  RMDir /r "$INSTDIR\chromium"
  RMDir "$INSTDIR"

  Delete "$SMPROGRAMS\intent-base\intent-base Desktop.lnk"
  RMDir "$SMPROGRAMS\intent-base"
  Delete "$DESKTOP\intent-base.lnk"

  DeleteRegKey HKLM "${PRODUCT_UNINST_KEY}"
  DeleteRegKey HKLM "${PRODUCT_DIR_REGKEY}"
SectionEnd
