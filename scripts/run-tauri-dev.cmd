@echo off
setlocal

set "CARGOBIN=%USERPROFILE%\.cargo\bin"
if exist "%CARGOBIN%\cargo.exe" (
  set "PATH=%CARGOBIN%;%PATH%"
) else (
  echo cargo.exe not found at "%CARGOBIN%\cargo.exe"
  echo Install Rust (rustup) then try again.
  exit /b 1
)

if not exist "%~dp0..\node_modules\.bin\tauri.cmd" (
  echo Tauri CLI not found. Run npm install first.
  exit /b 1
)

cd /d "%~dp0.."
call "%CD%\node_modules\.bin\tauri.cmd" dev
exit /b %errorlevel%

