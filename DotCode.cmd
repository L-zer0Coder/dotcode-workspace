@echo off
where node.exe >nul 2>nul
if errorlevel 1 (
    echo DotCode requires Node.js 24.16 or newer.
    pause
    exit /b 1
)
node "%~dp0scripts\workspace\desktop.mts" %*
if errorlevel 1 pause
exit /b %errorlevel%