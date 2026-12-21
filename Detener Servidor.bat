@echo off
chcp 65001 >nul
echo Deteniendo Kobra S1 Monitor (puerto 3456)...
powershell -NoProfile -Command "$conns = Get-NetTCPConnection -LocalPort 3456 -State Listen -ErrorAction SilentlyContinue; if ($conns) { $pids = $conns | Select-Object -ExpandProperty OwningProcess -Unique; foreach ($p in $pids) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue; Write-Host ('Proceso detenido: PID ' + $p) } } else { Write-Host 'No hay ningun servidor escuchando en el puerto 3456.' }"
pause
