@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ===================================================
echo   images:optimize - sync photos and markdown
echo ===================================================
echo.
call npm run images:optimize
echo.
if ERRORLEVEL 1 (
  echo FAILED. Check the messages above.
) else (
  echo Done.
)
echo.
echo Press any key to close.
pause >nul
