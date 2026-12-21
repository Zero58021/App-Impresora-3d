@echo off
chcp 65001 >nul
cd /d "%~dp0"

powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 3456 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if %errorlevel% equ 0 (
    echo El servidor ya esta ejecutandose en el puerto 3456.
    start "" "http://localhost:3456"
    exit /b 0
)

echo Iniciando Kobra S1 Monitor en segundo plano...
wscript.exe "%~dp0Iniciar en Segundo Plano (Sin Ventana).vbs"
timeout /t 2 /nobreak >nul
start "" "http://localhost:3456"
