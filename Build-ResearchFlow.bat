@echo off
setlocal
cd /d "%~dp0"
title ResearchFlow Windows Installer Builder

echo =====================================================
echo  ResearchFlow - Build Windows Installer
echo =====================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found.
  echo Install the current Node.js LTS release from https://nodejs.org
  pause
  exit /b 1
)

if not exist "%~dp0word-template\ResearchFlow.dotm" (
  echo The prebuilt Word template is missing.
  echo Extract the complete ResearchFlow source again and retry.
  pause
  exit /b 1
)

echo [1/4] Installing the tested dependency versions...
call npm ci
if errorlevel 1 goto failed

echo [2/4] Running automated tests...
call npm test
if errorlevel 1 goto failed

echo [3/4] Building the ResearchFlow interface...
call npm run build
if errorlevel 1 goto failed

echo [4/4] Creating the Windows installer...
call npx electron-builder --win nsis --publish never
if errorlevel 1 goto failed

echo.
echo =====================================================
echo  BUILD COMPLETED SUCCESSFULLY
echo  Installer: release\ResearchFlow-Setup-3.5.3.exe
echo  The prebuilt ResearchFlow.dotm template is included automatically.
echo =====================================================
start "" "%~dp0release"
pause
exit /b 0

:failed
echo.
echo =====================================================
echo  BUILD FAILED
echo  Review the complete electron-builder error above.
echo  Your database was not changed.
echo =====================================================
pause
exit /b 1
