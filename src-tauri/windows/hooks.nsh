; Chessfuly NSIS hooks. After installing over an older version, Windows can keep showing
; the old icon from its cache; ask the shell to rebuild it.
!macro NSIS_HOOK_POSTINSTALL
  nsExec::Exec '"$SYSDIR\ie4uinit.exe" -show'
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
