@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Enviar APK a Lenovo Tab M10 por Wi-Fi
start "" "http://localhost:3456"
node tools\send-apk.js
pause
