!include "LogicLib.nsh"

!macro customInstall
  StrCpy $0 "0"
  ${If} ${FileExists} "$APPDATA\ResearchFlow\data\researchflow.db"
    StrCpy $0 "1"
  ${ElseIf} ${FileExists} "$APPDATA\researchflow\data\researchflow.db"
    StrCpy $0 "1"
  ${EndIf}

  ${If} $0 == "1"
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON1 "ResearchFlow found an existing saved library.$\r$\n$\r$\nKeep your profile, sources, attached files, journals, projects, notes, settings, and backups?$\r$\n$\r$\nChoose Yes to keep everything (recommended). Choose No only for a clean empty profile." /SD IDYES IDYES keepResearchFlowProfile
    MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "Permanently delete the complete ResearchFlow profile and every locally saved source, attached file, journal, project, note, setting, and backup?$\r$\n$\r$\nThis cannot be undone." /SD IDNO IDYES deleteResearchFlowProfile
    Goto keepResearchFlowProfile

    deleteResearchFlowProfile:
      DetailPrint "Removing the previous ResearchFlow profile by user request..."
      RMDir /r "$APPDATA\ResearchFlow"
      RMDir /r "$APPDATA\researchflow"
      RMDir /r "$LOCALAPPDATA\ResearchFlow"
      Goto profileChoiceComplete

    keepResearchFlowProfile:
      DetailPrint "The saved ResearchFlow profile was preserved."

    profileChoiceComplete:
  ${EndIf}

  WriteRegStr HKCU "Software\ResearchFlow" "InstallPath" "$INSTDIR\ResearchFlow.exe"

  DetailPrint "Installing the ResearchFlow Word template..."
  installResearchFlowWordTemplate:
  nsExec::ExecToStack /TIMEOUT=10000 'powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\word-template\Install-WordTemplate.ps1"'
  Pop $0
  Pop $1
  ${If} $0 == "timeout"
    DetailPrint "Word template copy timed out. The desktop installation will continue."
  ${ElseIf} $0 == 10
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION|MB_DEFBUTTON1 "Microsoft Word is open.$\r$\n$\r$\nSave your documents, close every Word window, then choose Retry so ResearchFlow can install the Word extension automatically." /SD IDCANCEL IDRETRY installResearchFlowWordTemplate
    DetailPrint "Word integration was not copied because Microsoft Word remained open."
  ${ElseIf} $0 != 0
    DetailPrint "The desktop app was installed, but Word integration needs repair."
    DetailPrint "$1"
  ${Else}
    DetailPrint "ResearchFlow for Word installed successfully."
  ${EndIf}
!macroend

!macro customUnInstall
  nsExec::ExecToLog /TIMEOUT=15000 'powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\word-template\Uninstall-WordTemplate.ps1"'
  DeleteRegValue HKCU "Software\ResearchFlow" "InstallPath"
  DeleteRegKey /ifempty HKCU "Software\ResearchFlow"
!macroend
