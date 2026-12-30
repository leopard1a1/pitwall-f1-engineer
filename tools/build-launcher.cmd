@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0.."

set "CSC=%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" (
  echo.
  echo .NET Framework 4.x C# compiler not found:
  echo %CSC%
  echo Install .NET Framework 4.8 or use Windows 10/11.
  pause
  exit /b 1
)
if not exist "launcher\PitWallLauncher.cs" (
  echo launcher\PitWallLauncher.cs not found.
  pause
  exit /b 1
)
if not exist "web\assets\pitwall.ico" (
  echo web\assets\pitwall.ico not found. Run tools\make-icon.py first.
  pause
  exit /b 1
)

echo Building PitWall.exe ...
"%CSC%" /nologo /target:winexe /optimize+ /out:PitWall.exe ^
  /win32icon:web\assets\pitwall.ico ^
  /win32manifest:launcher\app.manifest ^
  /r:System.dll /r:System.Core.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll ^
  launcher\PitWallLauncher.cs launcher\AssemblyInfo.cs

if errorlevel 1 (
  echo.
  echo Build failed.
  pause
  exit /b 1
)

echo.
echo Built: %CD%\PitWall.exe
echo Use PitWall.exe --smoke-test to verify the server path.
pause
endlocal
