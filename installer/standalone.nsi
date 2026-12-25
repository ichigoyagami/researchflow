Unicode true

!define MUI_ICON "../build-resources/icon.ico"
!define MUI_UNICON "../build-resources/icon.ico"
!include "MUI2.nsh"
!include "LogicLib.nsh"

!ifndef APP_SOURCE
  !error "APP_SOURCE must point to the packaged win-unpacked directory"
!endif

!ifndef OUT_FILE
  !define OUT_FILE "ResearchFlow-Setup-3.8.9.exe"
!endif

Name "ResearchFlow"
OutFile "${OUT_FILE}"
InstallDir "$LOCALAPPDATA\Programs\ResearchFlow"
InstallDirRegKey HKCU "Software\ResearchFlow" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
ShowInstDetails show
ShowUninstDetails show

VIProductVersion "3.8.9.0"
VIAddVersionKey /LANG=1033 "ProductName" "ResearchFlow"
VIAddVersionKey /LANG=1033 "ProductVersion" "3.8.9"
VIAddVersionKey /LANG=1033 "FileDescription" "ResearchFlow Setup"
VIAddVersionKey /LANG=1033 "FileVersion" "3.8.9"
VIAddVersionKey /LANG=1033 "CompanyName" "ResearchFlow"
VIAddVersionKey /LANG=1033 "LegalCopyright" "Copyright 2026 ResearchFlow"

!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\ResearchFlow.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open ResearchFlow"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Function .onInit
  checkResearchFlowClosed:
  nsExec::ExecToStack /TIMEOUT=4000 'powershell.exe -NoLogo -NoProfile -NonInteractive -Command "if (Get-Process -Name ResearchFlow -ErrorAction SilentlyContinue) { exit 10 }"'
  Pop $0
  Pop $1
  ${If} $0 == 10
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION|MB_DEFBUTTON1 "ResearchFlow is open.$\r$\n$\r$\nClose ResearchFlow, then choose Retry to continue the update." IDRETRY checkResearchFlowClosed
    Abort
  ${EndIf}
FunctionEnd

Section "ResearchFlow" SEC_APP
  SetOutPath "$INSTDIR"
  File /r /x "electron.exe" /x ".ResearchFlow.exe.*" "${APP_SOURCE}\*"

  WriteRegStr HKCU "Software\ResearchFlow" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\ResearchFlow" "InstallPath" "$INSTDIR\ResearchFlow.exe"
  WriteRegStr HKCU "Software\Classes\researchflow" "" "URL:ResearchFlow Protocol"
  WriteRegStr HKCU "Software\Classes\researchflow" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\researchflow\DefaultIcon" "" "$INSTDIR\ResearchFlow.exe,0"
  WriteRegStr HKCU "Software\Classes\researchflow\shell\open\command" "" '$\"$INSTDIR\ResearchFlow.exe$\" $\"%1$\"'

  CreateDirectory "$SMPROGRAMS\ResearchFlow"
  CreateShortcut "$SMPROGRAMS\ResearchFlow\ResearchFlow.lnk" "$INSTDIR\ResearchFlow.exe"
  CreateShortcut "$DESKTOP\ResearchFlow.lnk" "$INSTDIR\ResearchFlow.exe"

  WriteUninstaller "$INSTDIR\Uninstall ResearchFlow.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ResearchFlow" "DisplayName" "ResearchFlow"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ResearchFlow" "DisplayVersion" "3.8.9"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ResearchFlow" "DisplayIcon" "$INSTDIR\ResearchFlow.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ResearchFlow" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ResearchFlow" "UninstallString" '$\"$INSTDIR\Uninstall ResearchFlow.exe$\"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ResearchFlow" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ResearchFlow" "NoRepair" 1

  DetailPrint "Your existing ResearchFlow profile and Library are preserved."

  installWordTemplate:
  DetailPrint "Installing ResearchFlow for Word..."
  nsExec::ExecToStack /TIMEOUT=10000 'powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\word-template\Install-WordTemplate.ps1"'
  Pop $0
  Pop $1
  ${If} $0 == "timeout"
    DetailPrint "Word template copy timed out. Run the Word installer from the installed resources folder later."
  ${ElseIf} $0 == 10
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION|MB_DEFBUTTON1 "Microsoft Word is open.$\r$\n$\r$\nSave your documents, close every Word window, then choose Retry so ResearchFlow can install the Word extension automatically." IDRETRY installWordTemplate
    DetailPrint "Word integration was skipped because Word remained open."
  ${ElseIf} $0 != 0
    DetailPrint "The desktop app was installed, but Word integration needs repair: $1"
  ${Else}
    DetailPrint "ResearchFlow for Word installed successfully."
  ${EndIf}
SectionEnd

Section "Uninstall"
  nsExec::ExecToLog /TIMEOUT=15000 'powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\word-template\Uninstall-WordTemplate.ps1"'

  Delete "$DESKTOP\ResearchFlow.lnk"
  Delete "$SMPROGRAMS\ResearchFlow\ResearchFlow.lnk"
  RMDir "$SMPROGRAMS\ResearchFlow"

  DeleteRegKey HKCU "Software\Classes\researchflow"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ResearchFlow"
  DeleteRegKey HKCU "Software\ResearchFlow"

  RMDir /r "$INSTDIR"

  MessageBox MB_OK|MB_ICONINFORMATION "ResearchFlow was removed. Your profile, Library, attached files, settings, and backups were preserved."
SectionEnd
