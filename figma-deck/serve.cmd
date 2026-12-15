@echo off
setlocal
cd /d "%~dp0"
title figma-deck : local server (http://localhost:8080)

echo.
echo   figma-deck local server
echo   URL: http://localhost:8080/index.html
echo.
echo   Keep this window open while importing into Figma.
echo   Press Ctrl+C to stop.
echo.

rem open the browser slightly later, when the server is already listening
start "" cmd /c "timeout /t 3 >nul && start http://localhost:8080/index.html"

where python >nul 2>nul
if %errorlevel%==0 (
  python -m http.server 8080
  goto :eof
)

where npx >nul 2>nul
if %errorlevel%==0 (
  npx --yes serve -l 8080 .
  goto :eof
)

echo Python and Node.js were not found.
echo Install Python from python.org or Node.js from nodejs.org, then run this file again.
pause
