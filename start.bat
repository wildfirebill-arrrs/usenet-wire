@echo off
setlocal
pushd "%~dp0"

title Usenet Wire

set "NODE_EXE=C:\nvm4w\nodejs\node.exe"
set "NPM_CMD=C:\nvm4w\nodejs\npm.cmd"

if not exist "%NODE_EXE%" (
    echo Node.js was not found at %NODE_EXE%
    echo Install Node.js 22.12 or newer from https://nodejs.org
    goto :fail
)

if not "%NPM_CMD%"=="" if not exist "%NPM_CMD%" (
    echo npm.cmd was not found at %NPM_CMD%
    goto :fail
)

if not exist "node_modules\" (
    echo Installing dependencies...
    call "%NPM_CMD%" install --no-fund --no-audit
    if errorlevel 1 goto :fail
)

if not exist "dist\web\index.html" (
    echo Building the web UI...
    call "%NPM_CMD%" run build
    if errorlevel 1 goto :fail
)

set "_URL=http://127.0.0.1:8787"
if defined PORT set "_URL=http://127.0.0.1:%PORT%"

echo Starting Usenet Wire...
echo.
echo   Open %_URL% in your browser.
echo   Press Ctrl+C to stop the server.
echo.

call "%NPM_CMD%" start
set "_CODE=%ERRORLEVEL%"

popd
exit /b %_CODE%

:fail
echo.
echo Usenet Wire could not start. See the message above.
popd
pause
exit /b 1