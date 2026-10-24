@echo off
powershell.exe -NoProfile -File "%~dp0install.ps1" %*
if errorlevel 1 (
 echo Installation failed.
 pause
 exit /b 1
)
pause
