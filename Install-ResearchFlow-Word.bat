@echo off
setlocal
cd /d "%~dp0"
title Install or Repair ResearchFlow for Word
echo Close Microsoft Word before continuing.
echo.
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0word-template\Install-WordTemplate.ps1"
if errorlevel 1 goto failed
echo.
echo ResearchFlow.dotm was installed in the Word Startup folder.
echo Open the ResearchFlow desktop app, then restart Word and use the ResearchFlow tab.
pause
exit /b 0
:failed
echo.
echo Installation failed. Review the message above.
pause
exit /b 1
