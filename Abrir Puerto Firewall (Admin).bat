@echo off
chcp 65001 >nul
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Solicitando permisos de Administrador para abrir el puerto 3456 en el Firewall de Windows...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

netsh advfirewall firewall delete rule name="Kobra S1 Monitor (TCP 3456)" >nul 2>&1
netsh advfirewall firewall add rule name="Kobra S1 Monitor (TCP 3456)" dir=in action=allow protocol=TCP localport=3456 profile=any
if %errorlevel% equ 0 (
    echo.
    echo [OK] Puerto TCP 3456 abierto correctamente para Samsung Galaxy A35 y Lenovo Tab M10.
) else (
    echo.
    echo [ERROR] No se pudo agregar la regla del Firewall.
)
pause
