Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"

Name "Natta"
OutFile "Natta-x64.exe"
InstallDir "$LOCALAPPDATA\Programs\Natta"
RequestExecutionLevel user
SetCompressor /SOLID zlib
ShowInstDetails show
ShowUninstDetails show

!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Natta"
!define RUN "Software\Microsoft\Windows\CurrentVersion\Run"
!define APPROVED "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Natta.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Arabic"
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "SimpChinese"

VIProductVersion "${VERSION}.0"
VIFileVersion "${VERSION}.0"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductName" "Natta"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileDescription" "Natta Installer"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=${LANG_ENGLISH} "CompanyName" "Natta"
VIAddVersionKey /LANG=${LANG_ENGLISH} "LegalCopyright" "Apache-2.0"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Natta needs 64-bit Windows."
    Abort
  ${EndIf}
FunctionEnd

; Files of a running copy cannot be replaced. Settings are saved as they change, so nothing is lost.
!macro CloseNatta
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM Natta.exe'
  Pop $0
  ${If} $0 == 0
    Sleep 1200
  ${EndIf}
!macroend

Section "Natta"
  SetShellVarContext current
  SetRegView 64
  !insertmacro CloseNatta
  ; Take the files of the previous version away first. Keys and settings live elsewhere and stay.
  ${If} ${FileExists} "$INSTDIR\Uninstall.exe"
    ExecWait '"$INSTDIR\Uninstall.exe" /S /UPGRADE _?=$INSTDIR'
  ${EndIf}
  ; A virus scanner or a program that is just ending can hold a file for some seconds. Left to
  ; itself, a silent installer skips that file and says that everything went well.
  StrCpy $8 0
  SetOverwrite try
  ${Do}
    ClearErrors
    SetOutPath "$INSTDIR"
    File /r "payload\*"
    WriteUninstaller "$INSTDIR\Uninstall.exe"
    ; Looking at the flag clears it, so look once.
    ${IfNot} ${Errors}
      ${ExitDo}
    ${EndIf}
    IntOp $8 $8 + 1
    ${If} $8 > 8
      MessageBox MB_RETRYCANCEL|MB_ICONSTOP "فيه ملف من نطّة مفتوح في برنامج تاني. اقفله وجرّب تاني.$\r$\n$\r$\nA file of Natta is open in another program." /SD IDCANCEL IDRETRY again
      SetErrorLevel 3
      Abort
      again:
    ${EndIf}
    Sleep 2000
    !insertmacro CloseNatta
  ${Loop}
  CreateDirectory "$SMPROGRAMS\Natta"
  ; Both spellings, so typing either one in the Start menu finds it.
  CreateShortCut "$SMPROGRAMS\Natta\Natta نطة.lnk" "$INSTDIR\Natta.exe" "" "$INSTDIR\icon.ico"
  CreateShortCut "$SMPROGRAMS\Natta\Uninstall.lnk" "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "Natta"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  !insertmacro CloseNatta
  Delete "$SMPROGRAMS\Natta\Natta نطة.lnk"
  Delete "$SMPROGRAMS\Natta\Natta.lnk"
  Delete "$SMPROGRAMS\Natta\Install Arabic speech.lnk"
  Delete "$SMPROGRAMS\Natta\Uninstall.lnk"
  RMDir "$SMPROGRAMS\Natta"
  DeleteRegKey HKCU "${UNKEY}"
  ; An upgrade keeps starting with the computer, or not, exactly as it was.
  ${GetParameters} $1
  ClearErrors
  ${GetOptions} $1 "/UPGRADE" $2
  ${If} ${Errors}
    DeleteRegValue HKCU "${RUN}" "app.natta.desktop"
    DeleteRegValue HKCU "${APPROVED}" "app.natta.desktop"
    ; Version 1 shared its name with other programs. Remove it only when it starts this copy.
    StrCpy $3 '"$INSTDIR\Natta.exe"'
    StrLen $4 $3
    ReadRegStr $5 HKCU "${RUN}" "electron.app.Electron"
    StrCpy $5 $5 $4
    ${If} $5 == $3
      DeleteRegValue HKCU "${RUN}" "electron.app.Electron"
      DeleteRegValue HKCU "${APPROVED}" "electron.app.Electron"
    ${EndIf}
  ${EndIf}
  !include "uninstall-files.nsh"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
