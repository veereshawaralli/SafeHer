@echo off
cd /d "%~dp0"
where npm.cmd >nul 2>&1 || (echo Install Node.js 24 LTS from https://nodejs.org and try again. & pause & exit /b 1)
if not exist node_modules\.package-lock.json call npm.cmd ci --no-audit --no-fund
if errorlevel 1 (pause & exit /b 1)
call npm.cmd start
pause
