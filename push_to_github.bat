@echo off
cd /d "%~dp0"
set "PATH=C:\Users\melle\.local\git\cmd;C:\Users\melle\.local\gh\bin;%PATH%"

echo ========================================================
echo   ARCHETYPES GitHub Source Push (hydo32fam-afk/archetypes)
echo ========================================================

gh auth status >nul 2>&1
if errorlevel 1 goto DO_LOGIN
goto DO_PUSH

:DO_LOGIN
echo.
echo [1/2] First-time GitHub login required.
echo       Press Enter to open your browser and enter the 8-digit code shown below.
echo.
gh auth login -h github.com -p https -w
if errorlevel 1 (
  echo [ERROR] GitHub login failed.
  pause
  exit /b 1
)

:DO_PUSH
gh auth setup-git >nul 2>&1
echo.
echo [2/2] Pushing source code to GitHub (src/secrets.js is excluded)...
git add .
git diff --cached --quiet
if errorlevel 1 git commit -m "Update ARCHETYPES source"
git push -u origin main
if errorlevel 1 (
  echo.
  echo [INFO] Pulling remote changes and retrying push...
  git pull origin main --rebase
  git push -u origin main
)

echo.
echo [DONE] Source pushed to https://github.com/hydo32fam-afk/archetypes
pause
