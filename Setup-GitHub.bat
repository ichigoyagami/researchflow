@echo off
setlocal
cd /d "%~dp0"
title ResearchFlow GitHub Setup

where git >nul 2>nul
if errorlevel 1 (
  echo Git was not found.
  echo Install Git for Windows from https://git-scm.com/download/win and retry.
  pause
  exit /b 1
)

git config user.name >nul 2>nul
if errorlevel 1 (
  echo Git does not yet know your name and email.
  echo Run these commands once, using the email connected to your GitHub account:
  echo.
  echo git config --global user.name "Rifat Zaman Echo"
  echo git config --global user.email "YOUR_GITHUB_EMAIL"
  echo.
  pause
  exit /b 1
)
git config user.email >nul 2>nul
if errorlevel 1 (
  echo Configure your Git email before continuing:
  echo git config --global user.email "YOUR_GITHUB_EMAIL"
  pause
  exit /b 1
)

if not exist ".git" git init
git branch -M main
git add .

echo.
echo Files prepared for the first commit:
git status --short
echo.

git diff --cached --quiet
if errorlevel 1 (
  git commit -m "Initial ResearchFlow 3.8.9 source"
  if errorlevel 1 goto failed
) else (
  echo There are no new files to commit.
)

if "%~1"=="" (
  echo.
  echo Local Git setup is complete.
  echo Create an empty private GitHub repository, then run:
  echo Setup-GitHub.bat https://github.com/YOUR-NAME/researchflow.git
  pause
  exit /b 0
)

git remote get-url origin >nul 2>nul
if errorlevel 1 (
  git remote add origin "%~1"
) else (
  git remote set-url origin "%~1"
)

git push -u origin main
if errorlevel 1 goto failed

echo.
echo ResearchFlow was uploaded successfully.
pause
exit /b 0

:failed
echo.
echo GitHub setup failed. Review the error above; no ResearchFlow profile data was deleted.
pause
exit /b 1
