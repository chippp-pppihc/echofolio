@echo off
cd /d "%~dp0"

if not exist "node_modules" (
  echo Installing dependencies for the first launch...
  call npm.cmd install
  if errorlevel 1 (
    echo Dependency installation failed.
    pause
    exit /b 1
  )
)

if not exist "dist\index.html" (
  echo Building EchoFolio...
  call npm.cmd run build
  if errorlevel 1 (
    echo Build failed.
    pause
    exit /b 1
  )
)

echo Starting EchoFolio...
echo Keep this window open while using the app.
echo Press Ctrl+C to stop.
echo.
node scripts\launch.mjs

if errorlevel 1 (
  echo.
  echo EchoFolio could not start. Keep this window open and check the error above.
  pause
)
