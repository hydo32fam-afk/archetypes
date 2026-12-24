@echo off
cd /d "%~dp0"
set "PATH=C:\Users\melle\.local\node\node-v26.15.1-win-x64;%PATH%"
echo [ARCHETYPES] Installing dependencies...
call npm install
if errorlevel 1 (
  echo.
  echo [ERROR] Node.js / npm is not installed. Please install Node.js LTS first!
  pause
  exit /b 1
)
echo [ARCHETYPES] Building Windows Setup (.exe) and Portable (.exe)...
call npm run build
echo.
echo [DONE] Output files are in d:\Archetypes\dist\desktop\
pause
