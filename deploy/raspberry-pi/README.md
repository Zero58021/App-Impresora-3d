# Despliegue en Raspberry Pi 3 B (24/7, máx. 200 MB RAM + Tailscale)

Esta configuración deja **Kobra S1 Monitor** corriendo permanentemente en una **Raspberry Pi 3 B (1 GB de RAM)** sin depender de GitHub Pages, con:

- **Límite de memoria**: Node.js con `--max-old-space-size=128`, buffers de cámara/SSE acotados y límite en systemd (`MemoryHigh=160M`, `MemoryMax=200M`).
- **Arranque automático 24/7**: servicio `kobra-s1.service` gestionado por `systemd`, con reinicio automático si se cae o tras reiniciar la Pi.
- **Actualizaciones automáticas sin perder datos**: un timer (`kobra-s1-updater.timer`) consulta GitHub cada 2 minutos. Si hay commits nuevos, descarga los cambios, reinstala dependencias solo si cambió `package.json`/`package-lock.json` y reinicia el servicio. Las pestañas abiertas detectan el cambio de `uiVersion` y se recargan solas.
- **Datos persistentes fuera de Git**: `config.json`, `filaments.json`, `ai_settings.json` y `active_alert.json` se guardan en `~/.kobra-s1-data`.

## 1. Requisitos previos en la Raspberry Pi

- Raspberry Pi OS (Bookworm o Trixie recomendado, 32 o 64 bits).
- Conexión a la misma red local que la impresora Anycubic Kobra S1.
- Tailscale instalado y conectado (`sudo tailscale up`) para acceso remoto.

## 2. Instalación inicial

En la Raspberry Pi por SSH:

```bash
git clone https://github.com/Zero58021/App-Impresora-3d.git ~/app-impresora-3d
cd ~/app-impresora-3d
bash deploy/raspberry-pi/install.sh
```

> Si el repositorio es privado, usa una deploy key SSH o autentica `git` antes de clonar para que el actualizador automático pueda hacer `git fetch` sin pedir contraseña.

El script instala Node.js >= 18 si hace falta, copia tus datos iniciales a `~/.kobra-s1-data`, instala solo dependencias de producción (`npm ci --omit=dev`), crea los servicios `systemd`, habilita el timer de actualizaciones y crea el comando `kobra-update`.

## 3. Cómo verificar la RAM (< 200 MB) y el estado

- Por HTTP (local o por Tailscale):
  ```bash
  curl http://127.0.0.1:3456/api/health
  ```
  Verás `memoryMB.rss`, `memoryMB.heapUsed`, `printerConnected`, `sseClients`, `cameraClients` y `uiVersion`.
- Por `systemd`:
  ```bash
  systemctl status kobra-s1
  journalctl -u kobra-s1 -f
  ```

### Activar límite estricto de kernel (`MemoryMax=200M`)

En algunas instalaciones de Raspberry Pi OS el controlador cgroup de memoria viene desactivado por defecto (el instalador te avisará si es el caso). Si quieres que el kernel además imponga `MemoryMax=200M`, añade al final de la **única línea** de `/boot/firmware/cmdline.txt` (o `/boot/cmdline.txt` en versiones antiguas):

```text
cgroup_memory=1 cgroup_enable=memory
```

y reinicia la Raspberry Pi (`sudo reboot`).

## 4. Cómo actualizar la app

Cada vez que hagas `git push` a tu repositorio de GitHub:

1. La Raspberry Pi lo detecta automáticamente en **como máximo 2 minutos**.
2. Aplica los cambios y reinicia `kobra-s1.service` (tus datos en `~/.kobra-s1-data` no se tocan).
3. El navegador/PWA/widget conectado detecta el nuevo `uiVersion` y se recarga automáticamente.

Si no quieres esperar 2 minutos:

```bash
kobra-update
# o desde tu PC por SSH sobre Tailscale:
ssh <usuario>@<ip-tailscale> kobra-update
```

Para ver los logs del actualizador:

```bash
journalctl -u kobra-s1-updater -n 50
```

## 5. Acceso por Tailscale (desde cualquier sitio)

- **Directo por HTTP**:
  `http://<ip-tailscale-de-la-pi>:3456`
  (También puedes usar el nombre MagicDNS, ej. `http://raspberrypi:3456`).
- **HTTPS gratis con certificado automático (opcional)**:
  ```bash
  sudo tailscale serve --bg 3456
  ```
  Esto publica la app únicamente dentro de tu red privada Tailscale en `https://<host>.<tailnet>.ts.net` (sin abrir puertos en el router).
- **Widget de Windows (`pc-widget`)**:
  Abre los ajustes del widget y cambia la URL del servidor a `http://<ip-tailscale-de-la-pi>:3456` (o la URL local `http://<ip-lan-de-la-pi>:3456`).
