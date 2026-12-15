@echo off
setlocal
cd /d "%~dp0.."
echo.
echo   figma-site import harness
echo   --------------------------------
echo   Open:  http://localhost:8080/figma-site/
echo   Serve: repository root (so /public-site/ assets resolve)
echo.
echo   Keep this window open while importing in html.to.design.
echo   Press Ctrl+C to stop the server.
echo.
start "" "http://localhost:8080/figma-site/"
python -m http.server 8080
endlocal
