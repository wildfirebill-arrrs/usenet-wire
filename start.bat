@echo off
setlocal
pushd "%~dp0"

title Usenet Wire

where node >nul 2>nul
if errorlevel 1 (
    echo Node.js was not found. Install Node.js 22.12 or newer from https://nodejs.org
    goto :fail
)

if not exist "node_modules\" (
    echo Installing dependencies...
    call npm install --no-fund --no-audit
    if errorlevel 1 goto :fail
)

if not exist "dist\web\index.html" (
    echo Building the web UI...
    call npm run build
    if errorlevel 1 goto :fail
)

set "_URL=http://127.0.0.1:8787"
if defined PORT set "_URL=http://127.0.0.1:%PORT%"

echo Starting Usenet Wire...
echo.
echo   Open %_URL% in your browser.
echo   Press Ctrl+C to stop the server.
echo.

call npm start
set "_CODE=%ERRORLEVEL%"

popd
exit /b %_CODE%

:fail
echo.
echo Usenet Wire could not start. See the message above.
popd
pause
exit /b 1
