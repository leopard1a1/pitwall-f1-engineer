@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo.
echo Creating PitWall shortcut...
echo Target: PitWall.exe (or start.cmd)
echo Icon  : "%~dp0web\assets\pitwall.ico"
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "tools\make-shortcut.ps1" -UpdateRoot %*
if errorlevel 1 (
  echo.
  echo Failed to create the shortcut. Check web\assets\pitwall.ico.
  pause
  exit /b 1
)

echo.
echo Done. Desktop PitWall.lnk and project F1Engineer.lnk are ready.
echo If Explorer still shows the old icon, press F5 or sign out/in.
pause
endlocal
