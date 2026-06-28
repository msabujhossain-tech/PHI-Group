@echo off
title PHI Group ERP
cd /d "%~dp0"
color 0F

echo.
echo  ============================================================
echo   PHI GROUP ERP  ^|  Finance Management System
echo  ============================================================
echo.

:: Check Node.js
where node >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    color 0C
    echo  [ERROR] Node.js is not installed.
    echo.
    echo  Please install Node.js 22 or later from:
    echo  https://nodejs.org
    echo.
    echo  After installing, restart your computer then run START.bat again.
    echo.
    pause
    exit /b 1
)

:: Show Node version
for /f "tokens=*" %%v in ('node -v 2^>nul') do set NODE_VER=%%v
echo  Node.js %NODE_VER% detected.

:: Check if Electron is installed (desktop app mode)
if exist "node_modules\.bin\electron.cmd" (
    echo  Electron detected — launching as desktop app...
    echo.
    start "" "node_modules\.bin\electron.cmd" .
    exit /b 0
)

:: Browser mode — start server and open browser
echo  Launching in browser mode...
echo.
echo  ============================================================
echo   Open your browser and go to:  http://localhost:4173
echo  ============================================================
echo.
echo  Login accounts:
echo    CFO          : admin / admin123
echo    Super Admin  : super / super123
echo    Finance Mgr  : fmgr  / fmgr123
echo    Accountant   : acct  / acct123
echo    Sales Mgr    : sales / sales123
echo    Viewer       : viewer / view123
echo.
echo  Keep this window OPEN while using the app.
echo  Press Ctrl+C to stop the server.
echo.

:: Open browser after 1.5 second delay
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:4173"

:: Start server
node server\index.js
pause
