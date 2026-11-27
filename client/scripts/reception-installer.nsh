!macro customInstall
  nsExec::Exec '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "$INSTDIR\resources\setup\bootstrap-reception.ps1" -InstallRoot "$INSTDIR"'
  Pop $0
  ${If} $0 != 0
    Abort "Falha na configuracao inicial do GymFlow. Consulte %ProgramData%\GymFlow\logs\installer-error.txt e contacte o suporte."
  ${EndIf}
!macroend
