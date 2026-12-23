; A running Explorer helper locks its own file, so pause it while installing.
Var ExplorerHelper
Var ExplorerTries
Var ExplorerFile

!macro NSIS_HOOK_PREINSTALL
  StrCpy $ExplorerHelper 0
  ${If} ${FileExists} "$INSTDIR\LupiaExplorer.exe"
    ExecWait '"$INSTDIR\LupiaExplorer.exe" status' $ExplorerHelper
    IntOp $ExplorerHelper $ExplorerHelper & 1
    ${If} $ExplorerHelper = 1
      ExecWait '"$INSTDIR\LupiaExplorer.exe" stop'
      ${For} $ExplorerTries 1 25
        Sleep 200
        ClearErrors
        FileOpen $ExplorerFile "$INSTDIR\LupiaExplorer.exe" a
        ${IfNot} ${Errors}
          FileClose $ExplorerFile
          ${ExitFor}
        ${EndIf}
      ${Next}
      ClearErrors
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${If} $ExplorerHelper = 1
    Exec '"$INSTDIR\LupiaExplorer.exe"'
  ${EndIf}
!macroend
