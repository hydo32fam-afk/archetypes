@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "PATH=C:\Users\melle\.local\node\node-v26.15.1-win-x64;%PATH%"

echo ========================================================
echo   ARCHETYPES 1-Click Auto-Update Release Builder
echo ========================================================
set /p NEWVER="새 버전 입력 (그냥 Enter 누르면 자동으로 +0.0.1 증가): "
node bump-version.js %NEWVER%
if errorlevel 1 ( pause & exit /b 1 )

echo.
echo [1/2] 최신 게임 파일 동기화 및 .exe + latest.yml 빌드 중...
call npm.cmd run build
if errorlevel 1 ( pause & exit /b 1 )

echo.
echo [2/2] 빌드 완료! 배포 폴더와 GitHub Release 페이지를 엽니다.
echo   아래 3개 파일을 GitHub Release에 드래그해서 올리고 Publish release를 누르세요:
echo     1. ARCHETYPES-Setup-버전.exe
echo     2. ARCHETYPES-Setup-버전.exe.blockmap
echo     3. latest.yml
echo.
start "" "D:\Archetypes\dist\desktop"
start "" "https://github.com/hydo32fam-afk/archetypes/releases/new"
pause
