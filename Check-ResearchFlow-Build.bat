@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title ResearchFlow Build Requirements

set "RF_PREPARE=0"
if /I "%~1"=="/prepare" set "RF_PREPARE=1"

echo.
echo ResearchFlow build preflight
echo ----------------------------

call :require_file "package.json"
if errorlevel 1 exit /b 1
call :require_file "package-lock.json"
if errorlevel 1 exit /b 1
call :require_file "word-template\ResearchFlow.dotm"
if errorlevel 1 exit /b 1
call :require_file "build-resources\icon.ico"
if errorlevel 1 exit /b 1
call :require_file "installer\word-template.nsh"
if errorlevel 1 exit /b 1

where powershell.exe >nul 2>nul
if errorlevel 1 (
  echo [BLOCKED] Windows PowerShell was not found.
  echo           Install or restore Windows PowerShell and retry.
  exit /b 1
)
echo [OK] Windows PowerShell

where node.exe >nul 2>nul
if errorlevel 1 (
  if "%RF_PREPARE%"=="1" (
    call :install_node
    if errorlevel 1 exit /b 1
  ) else (
    echo [BLOCKED] Node.js was not found.
    echo           Run Build-ResearchFlow.bat to install it, or install
    echo           the current Node.js LTS release from https://nodejs.org
    exit /b 1
  )
)

set "RF_NODE_VERSION="
for /f "delims=" %%V in ('node.exe -p "process.versions.node" 2^>nul') do set "RF_NODE_VERSION=%%V"
if not defined RF_NODE_VERSION (
  echo [BLOCKED] Node.js was found but could not run.
  exit /b 1
)
node.exe -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit(major>22||(major===22&&minor>=3)?0:1)"
if errorlevel 1 (
  echo [BLOCKED] Node.js %RF_NODE_VERSION% is too old. ResearchFlow needs Node.js 22.3 or newer.
  echo           Install the current LTS release from https://nodejs.org
  exit /b 1
)
echo [OK] Node.js %RF_NODE_VERSION%

where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo [BLOCKED] npm was not found beside Node.js.
  echo           Repair or reinstall the current Node.js LTS release.
  exit /b 1
)
set "RF_NPM_VERSION="
for /f "delims=" %%V in ('npm.cmd --version 2^>nul') do set "RF_NPM_VERSION=%%V"
if not defined RF_NPM_VERSION (
  echo [BLOCKED] npm was found but could not run.
  exit /b 1
)
echo [OK] npm %RF_NPM_VERSION%

node.exe -e "const p=require('./package.json');process.exit(p.devDependencies?.['electron-builder']==='26.15.7'&&p.build?.toolsets?.winCodeSign==='1.1.0'?0:1)"
if errorlevel 1 (
  echo [BLOCKED] The corrected Windows installer toolset is not configured.
  echo           Extract the complete ResearchFlow 3.8.9 source and retry.
  exit /b 1
)
echo [OK] electron-builder 26.15.7 with Windows-only winCodeSign 1.1.0

set "RF_CODESIGN_CACHE=%LOCALAPPDATA%\electron-builder\Cache\winCodeSign"
if "%RF_PREPARE%"=="1" if exist "%RF_CODESIGN_CACHE%" (
  echo [REPAIR] Removing the failed legacy winCodeSign-2.6.0 cache...
  rmdir /s /q "%RF_CODESIGN_CACHE%" >nul 2>nul
  if exist "%RF_CODESIGN_CACHE%" (
    echo [BLOCKED] The legacy cache could not be removed:
    echo           %RF_CODESIGN_CACHE%
    echo           Close other build windows and retry.
    exit /b 1
  )
  echo [OK] Legacy winCodeSign cache cleared
)

echo [OK] Required source and installer files
echo [READY] This computer can build ResearchFlow.
exit /b 0

:require_file
if not exist "%~dp0%~1" (
  echo [BLOCKED] Missing required file: %~1
  echo           Extract the complete ResearchFlow source ZIP again.
  exit /b 1
)
exit /b 0

:install_node
where winget.exe >nul 2>nul
if errorlevel 1 (
  echo [BLOCKED] Node.js is missing and Windows Package Manager is unavailable.
  echo           Install the current Node.js LTS release from https://nodejs.org
  exit /b 1
)
echo [MISSING] Node.js is required to install the locked build dependencies.
choice /C YN /N /M "Install the current Node.js LTS release with winget? [Y/N]: "
if errorlevel 2 (
  echo [BLOCKED] Node.js installation was cancelled.
  exit /b 1
)
winget.exe install --id OpenJS.NodeJS.LTS --exact --accept-package-agreements --accept-source-agreements
if errorlevel 1 (
  echo [BLOCKED] Windows Package Manager could not install Node.js.
  echo           Install it manually from https://nodejs.org and retry.
  exit /b 1
)
if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo [BLOCKED] Node.js was installed, but this command window cannot see it yet.
  echo           Close this window and run Build-ResearchFlow.bat again.
  exit /b 1
)
echo [OK] Node.js LTS installed
exit /b 0
