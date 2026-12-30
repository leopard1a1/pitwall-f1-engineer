@echo off
chcp 65001 >nul
setlocal
title PitWall · F1 工程师台
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo 未找到 Node.js。请安装 Node.js 22 或更高版本后重试。
  echo https://nodejs.org/
  echo.
  pause
  exit /b 1
)

node -e "if(parseInt(process.versions.node,10)<22)process.exit(1)"
if errorlevel 1 (
  echo.
  echo 当前 Node.js 版本过低，需要 22 或更高版本。
  node --version
  echo.
  pause
  exit /b 1
)

echo.
echo 正在启动 PitWall ...
echo 浏览器会自动打开 http://127.0.0.1:8710
echo 按 Ctrl+C 停止服务。
echo.
node server/index.js --port 8710 --open
if errorlevel 1 pause
endlocal
