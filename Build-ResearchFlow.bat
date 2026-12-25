@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title ResearchFlow Windows Installer Builder
set "RF_VERSION=3.8.9"

echo =====================================================
echo  ResearchFlow - Build Windows Installer
echo =====================================================
echo.

echo [1/5] Checking Windows and build requirements...
call "%~dp0Check-ResearchFlow-Build.bat" /prepare
if errorlevel 1 goto preflight_failed

echo.
echo [2/5] Installing the tested dependency versions...
call npm ci
if errorlevel 1 (
  echo.
  echo The first dependency installation failed. Verifying the npm cache
  echo and retrying once with the locked package versions...
  call npm cache verify
  call npm ci
  if errorlevel 1 goto dependency_failed
)

echo.
echo [3/5] Running automated tests...
call npm test
if errorlevel 1 goto tests_failed

echo.
echo [4/5] Building the ResearchFlow interface...
call npm run build
if errorlevel 1 goto interface_failed

echo.
echo [5/5] Creating the Windows installer...
set "CSC_IDENTITY_AUTO_DISCOVERY=false"
call npx electron-builder --win nsis --publish never
if errorlevel 1 goto installer_failed
call npm run verify:win-native
if errorlevel 1 goto native_modules_failed

echo.
echo =====================================================
echo  BUILD COMPLETED SUCCESSFULLY
echo  Installer: release\ResearchFlow-Setup-%RF_VERSION%.exe
echo  The prebuilt ResearchFlow.dotm template is included automatically.
echo =====================================================
start "" "%~dp0release"
pause
exit /b 0

:preflight_failed
echo.
echo =====================================================
echo  BUILD REQUIREMENT CHECK FAILED
echo  Correct the item marked BLOCKED above and run this file again.
echo  Your ResearchFlow database was not changed.
echo =====================================================
pause
exit /b 1

:dependency_failed
echo.
echo =====================================================
echo  DEPENDENCY INSTALLATION FAILED
echo  Node.js and npm were found, but npm ci could not install the
echo  exact versions in package-lock.json after an automatic retry.
echo  Check the error above and your internet/security software.
echo  Your ResearchFlow database was not changed.
echo =====================================================
pause
exit /b 1

:tests_failed
echo.
echo =====================================================
echo  AUTOMATED TESTS FAILED
echo  No installer was produced. Review the failed test above.
echo =====================================================
pause
exit /b 1

:interface_failed
echo.
echo =====================================================
echo  INTERFACE BUILD FAILED
echo  No installer was produced. Review the Vite error above.
echo =====================================================
pause
exit /b 1

:installer_failed
echo.
echo =====================================================
echo  WINDOWS INSTALLER BUILD FAILED
echo  Requirements passed and the Windows-only winCodeSign toolset was
echo  selected, so this is a different electron-builder error.
echo  Review the output above.
echo  Run Check-ResearchFlow-Build.bat to repeat the diagnostics.
echo  Your ResearchFlow database was not changed.
echo =====================================================
pause
exit /b 1

:native_modules_failed
echo.
echo =====================================================
echo  WINDOWS NATIVE MODULE CHECK FAILED
echo  The packaged SQLite or Canvas module is missing or is not a
echo  64-bit Windows PE binary. The unsafe installer must not be used.
echo  Delete the release folder, then build again on Windows x64.
echo  Your ResearchFlow database was not changed.
echo =====================================================
pause
exit /b 1
