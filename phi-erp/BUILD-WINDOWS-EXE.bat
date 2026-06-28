@echo off
title PHI Group ERP — Build Desktop App
cd /d "%~dp0"
color 0B

echo.
echo  ============================================================
echo   PHI GROUP ERP  ^|  Build Windows Desktop App
echo   (No admin rights required)
echo  ============================================================
echo.

:: Check Node.js
where node >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    color 0C
    echo  [ERROR] Node.js not found. Install from https://nodejs.org
    pause & exit /b 1
)

echo  Checking internet...
ping -n 1 registry.npmjs.org >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    color 0E & echo  [WARNING] No internet connection required for first run.
    pause & exit /b 1
)

echo.
echo  Step 1 of 3: Installing Electron...
echo  (Downloads ~160MB first time -- please wait)
echo.
call npm install
if %ERRORLEVEL% NEQ 0 (
    color 0C & echo  [ERROR] npm install failed.
    pause & exit /b 1
)

echo.
echo  Step 2 of 3: Generating app icons...
node electron\make-icons.js 2>nul || echo  (Skipped)

echo.
echo  Step 3 of 3: Packaging app (no admin needed)...
echo.

:: Build directly with electron -- NO electron-builder, NO winCodeSign
node build-app.js
if %ERRORLEVEL% NEQ 0 (
    color 0C
    echo  [ERROR] Build failed.
    pause & exit /b 1
)

echo.
color 0A
echo  ============================================================
echo   BUILD COMPLETE!
echo  ============================================================
echo.
echo  Your app is in:  dist-app\win-unpacked\
echo  Run it: double-click  dist-app\win-unpacked\PHI Group ERP.exe
echo.
echo  To share: copy the whole "win-unpacked" folder to any PC.
echo  No installation needed -- just double-click the .exe
echo.
explorer dist-app\win-unpacked
pause
