@echo off
title PHI Group ERP — Desktop App Setup
cd /d "%~dp0"
color 0B

echo.
echo  ============================================================
echo   PHI GROUP ERP  ^|  One-Time Desktop Setup
echo  ============================================================
echo.
echo  This installs Electron so PHI Group ERP runs as a real
echo  desktop app -- no browser window needed.
echo.
echo  Requires: internet connection (downloads ~160MB once)
echo.
pause

where node >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    color 0C
    echo  [ERROR] Node.js not found. Install from https://nodejs.org first.
    pause & exit /b 1
)

echo.
echo  Downloading Electron (~160MB)...
echo.
call npm install
if %ERRORLEVEL% NEQ 0 (
    color 0C & echo  [ERROR] Setup failed. Check internet and try again.
    pause & exit /b 1
)

echo.
echo  Generating app icons...
node electron\make-icons.js 2>nul || echo  (Skipped)

echo.
color 0A
echo  ============================================================
echo   SETUP COMPLETE!
echo  ============================================================
echo.
echo  Double-click START.bat to launch PHI Group ERP as a desktop app.
echo.
pause
