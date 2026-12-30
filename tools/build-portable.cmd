@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0.."

powershell -NoProfile -ExecutionPolicy Bypass -File "tools\build-portable.ps1" %*
if errorlevel 1 (
  echo.
  echo Portable build failed.
  pause
  exit /b 1
)

echo.
echo Done.
pause
endlocal
