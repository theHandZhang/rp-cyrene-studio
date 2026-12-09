@echo off
setlocal
pushd "%~dp0"
where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo Node.js and npm.cmd are required. Tested with Node 24.15.0.
  popd
  pause
  exit /b 1
)
if not exist "node_modules\vite\bin\vite.js" (
  call npm.cmd ci --ignore-scripts
  if errorlevel 1 (
    popd
    pause
    exit /b 1
  )
)
node scripts\assets.mjs check-startup
if errorlevel 1 (
  echo Default character resources are missing or invalid. See README.md for asset setup.
  popd
  pause
  exit /b 1
)
echo RP Cyrene Studio: http://127.0.0.1:4175/
echo This does not change the existing DSH GUI on port 3080.
echo Press Ctrl+C in this window to stop the Studio server.
call npm.cmd run dev
set "result=%errorlevel%"
popd
exit /b %result%
