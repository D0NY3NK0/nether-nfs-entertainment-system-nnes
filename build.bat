@echo off
rem Builds the installer on this PC: dist\NNES-Setup-<version>.exe (one-click installer) and dist\NNES-<version>-portable.exe.
rem Needs Node.js and internet. For public releases that update themselves, push a version tag instead (see README: Releases).
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js was not found. Install it from https://nodejs.org and run this again. & pause & exit /b 1)
call npm install || (echo npm install failed & pause & exit /b 1)
call npm run dist || (echo Build failed & pause & exit /b 1)
echo.
echo Done. In the dist folder: NNES-Setup-*.exe (installer) and NNES-*-portable.exe
pause
