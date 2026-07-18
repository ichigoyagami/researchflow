@echo off
setlocal
title Repair ResearchFlow for Word
echo Close every Microsoft Word window before continuing.
echo.
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install-WordTemplate.ps1"
if errorlevel 1 goto failed
echo.
echo ResearchFlow for Word was repaired successfully.
echo Start ResearchFlow, reopen Word, and use the ResearchFlow ribbon.
pause
exit /b 0

:failed
echo.
echo Word integration could not be repaired.
echo See %%LOCALAPPDATA%%\ResearchFlow\logs\word-template-install.log
pause
exit /b 1
