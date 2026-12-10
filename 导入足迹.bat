@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Fine - Footprints LAN Receiver
node scripts/receive-xjpack.mjs %*
echo.
pause
