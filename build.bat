@echo off
rem One-click build: makes dist\NNES-<version>.exe (portable, MediaInfo included). Needs Node.js and internet.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js was not found. Install it from https://nodejs.org and run this again. & pause & exit /b 1)
call npm install || (echo npm install failed & pause & exit /b 1)
call npm run dist || (echo Build failed & pause & exit /b 1)
echo.
echo Done. Your program is in the dist folder: NNES-*.exe
pause
