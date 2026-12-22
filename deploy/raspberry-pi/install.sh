#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
TARGET_USER="${SUDO_USER:-$(id -un)}"
TARGET_HOME="$(getent passwd "$TARGET_USER" | cut -d: -f6)"
DATA_DIR="${KOBRA_DATA_DIR:-$TARGET_HOME/.kobra-s1-data}"
PORT="${PORT:-3456}"

cd "$APP_DIR"

BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "main")"
if [[ "$BRANCH" == "HEAD" || -z "$BRANCH" ]]; then
  BRANCH="main"
fi

if [[ "$EUID" -eq 0 ]]; then
  SUDO=""
else
  SUDO="sudo"
fi

run_as_user() {
  if [[ "$EUID" -eq 0 && "$TARGET_USER" != "root" ]]; then
    sudo -u "$TARGET_USER" -H "$@"
  else
    "$@"
  fi
}

echo "=== Instalacion de Kobra S1 Monitor en Raspberry Pi ==="
echo "Usuario:     $TARGET_USER"
echo "App:         $APP_DIR"
echo "Datos:       $DATA_DIR"
echo "Rama Git:    $BRANCH"
echo "Puerto:      $PORT"
echo ""

if ! command -v git >/dev/null 2>&1; then
  echo "Instalando git..."
  $SUDO apt-get update -qq
  $SUDO apt-get install -y -qq git
fi

if ! command -v curl >/dev/null 2>&1; then
  $SUDO apt-get update -qq
  $SUDO apt-get install -y -qq curl
fi

node_major() {
  if ! command -v node >/dev/null 2>&1; then
    echo "0"
    return
  fi
  node -p "process.versions.node.split('.')[0]" 2>/dev/null || echo "0"
}

NODE_MAJ="$(node_major)"
if [[ "$NODE_MAJ" -lt 18 ]]; then
  echo "Node.js >= 18 no encontrado (detectado: v${NODE_MAJ}). Comprobando apt..."
  $SUDO apt-get update -qq
  CANDIDATE_MAJ="$(apt-cache policy nodejs 2>/dev/null | awk '/Candidate:/ {print $2}' | cut -d. -f1 | tr -cd '0-9' || true)"
  CANDIDATE_MAJ="${CANDIDATE_MAJ:-0}"

  if [[ "$CANDIDATE_MAJ" -ge 18 ]]; then
    echo "Instalando nodejs y npm desde apt (v${CANDIDATE_MAJ})..."
    $SUDO apt-get install -y nodejs npm
  else
    ARCH="$(uname -m)"
    if [[ "$ARCH" == "aarch64" || "$ARCH" == "arm64" ]]; then
      echo "Instalando Node.js 20 LTS desde NodeSource ($ARCH)..."
      if [[ -n "$SUDO" ]]; then
        curl -fsSL https://deb.nodesource.com/setup_20.x | $SUDO -E bash -
      else
        curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
      fi
      $SUDO apt-get install -y nodejs
    else
      echo "ERROR: Tu sistema ($ARCH) no ofrece Node.js >= 18 en apt (candidato: v${CANDIDATE_MAJ})."
      echo "Actualiza a Raspberry Pi OS Bookworm/Trixie o instala Node.js 18+ manualmente (por ejemplo con nvm o binario oficial linux-armv7l) y vuelve a ejecutar este script."
      exit 1
    fi
  fi
fi

NODE_BIN="$(command -v node)"
SYSTEMCTL_BIN="$(command -v systemctl)"
echo "Usando Node.js $($NODE_BIN -v) ($NODE_BIN)"

echo "Preparando carpeta de datos persistentes: $DATA_DIR"
mkdir -p "$DATA_DIR"
if [[ "$EUID" -eq 0 && "$TARGET_USER" != "root" ]]; then
  chown "$TARGET_USER":"$TARGET_USER" "$DATA_DIR"
fi

for f in config.json filaments.json ai_settings.json; do
  if [[ -f "$APP_DIR/$f" && ! -f "$DATA_DIR/$f" ]]; then
    cp "$APP_DIR/$f" "$DATA_DIR/$f"
    if [[ "$EUID" -eq 0 && "$TARGET_USER" != "root" ]]; then
      chown "$TARGET_USER":"$TARGET_USER" "$DATA_DIR/$f"
    fi
    echo "  -> Sembrado $f en $DATA_DIR"
  fi
done

echo "Instalando dependencias de produccion..."
if [[ -f "$APP_DIR/package-lock.json" ]]; then
  run_as_user env NODE_OPTIONS="--max-old-space-size=192" npm ci --omit=dev --no-audit --no-fund --maxsockets=2 \
    || run_as_user env NODE_OPTIONS="--max-old-space-size=192" npm install --omit=dev --no-audit --no-fund --maxsockets=2
else
  run_as_user env NODE_OPTIONS="--max-old-space-size=192" npm install --omit=dev --no-audit --no-fund --maxsockets=2
fi

chmod +x "$APP_DIR/deploy/raspberry-pi/"*.sh
$SUDO ln -sfn "$APP_DIR/deploy/raspberry-pi/update.sh" /usr/local/bin/kobra-update

render_unit() {
  local tpl="$1"
  local dst="$2"
  sed \
    -e "s|__USER__|$TARGET_USER|g" \
    -e "s|__USER_HOME__|$TARGET_HOME|g" \
    -e "s|__APP_DIR__|$APP_DIR|g" \
    -e "s|__DATA_DIR__|$DATA_DIR|g" \
    -e "s|__NODE_BIN__|$NODE_BIN|g" \
    -e "s|__PORT__|$PORT|g" \
    -e "s|__BRANCH__|$BRANCH|g" \
    "$tpl" | $SUDO tee "$dst" >/dev/null
}

echo "Instalando servicios systemd..."
render_unit "$APP_DIR/deploy/raspberry-pi/kobra-s1.service.template" /etc/systemd/system/kobra-s1.service
render_unit "$APP_DIR/deploy/raspberry-pi/kobra-s1-updater.service.template" /etc/systemd/system/kobra-s1-updater.service
render_unit "$APP_DIR/deploy/raspberry-pi/kobra-s1-updater.timer.template" /etc/systemd/system/kobra-s1-updater.timer

echo "Configurando permiso sudo limitado para reiniciar kobra-s1.service..."
SUDOERS_TMP="$(mktemp)"
cat >"$SUDOERS_TMP" <<EOF
$TARGET_USER ALL=(root) NOPASSWD: $SYSTEMCTL_BIN restart kobra-s1.service, $SYSTEMCTL_BIN restart kobra-s1
EOF
$SUDO install -m 440 -o root -g root "$SUDOERS_TMP" /etc/sudoers.d/kobra-s1
rm -f "$SUDOERS_TMP"
$SUDO visudo -cf /etc/sudoers.d/kobra-s1

$SUDO systemctl daemon-reload
$SUDO systemctl enable --now kobra-s1.service kobra-s1-updater.timer

sleep 2
echo ""
echo "=== Estado del servicio ==="
if $SUDO systemctl is-active --quiet kobra-s1.service; then
  echo "kobra-s1.service: ACTIVO"
else
  echo "ADVERTENCIA: kobra-s1.service no esta activo. Revisa: journalctl -u kobra-s1 -n 40"
fi

if command -v curl >/dev/null 2>&1; then
  HEALTH="$(curl -fsS --max-time 3 "http://127.0.0.1:${PORT}/api/health" 2>/dev/null || true)"
  if [[ -n "$HEALTH" ]]; then
    echo "Health check: $HEALTH"
  fi
fi

LAN_IP="$(hostname -I 2>/dev/null | awk '{for (i=1;i<=NF;i++) if ($i !~ /^100\./ && $i !~ /^127\./) {print $i; exit}}' || true)"
TS_IP=""
if command -v tailscale >/dev/null 2>&1; then
  TS_IP="$(tailscale ip -4 2>/dev/null | head -n1 || true)"
fi

echo ""
echo "=== URLs de acceso ==="
if [[ -n "$LAN_IP" ]]; then
  echo "Red local: http://${LAN_IP}:${PORT}"
fi
if [[ -n "$TS_IP" ]]; then
  echo "Tailscale: http://${TS_IP}:${PORT}"
else
  echo "Tailscale: no detectado (ejecuta 'sudo tailscale up' cuando quieras acceso remoto)"
fi

if command -v ufw >/dev/null 2>&1 && $SUDO ufw status 2>/dev/null | grep -qi "Status: active"; then
  echo ""
  echo "NOTA: UFW esta activo. Si no puedes acceder desde tu red/Tailscale:"
  echo "  sudo ufw allow ${PORT}/tcp"
fi

if [[ -f /sys/fs/cgroup/cgroup.controllers ]]; then
  if ! grep -qw memory /sys/fs/cgroup/cgroup.controllers; then
    echo ""
    echo "NOTA OPCIONAL (limite estricto de kernel 200 MB):"
    echo "  El controlador cgroup 'memory' no esta activo en este kernel."
    echo "  Node ya limita su heap a 128 MB (--max-old-space-size=128)."
    echo "  Si quieres que systemd aplique MemoryMax=200M a nivel kernel, anade"
    echo "  'cgroup_memory=1 cgroup_enable=memory' al final de la linea de"
    echo "  /boot/firmware/cmdline.txt (o /boot/cmdline.txt) y reinicia."
  fi
fi

echo ""
echo "Instalacion completada."
echo "Comandos utiles:"
echo "  kobra-update                  # Forzar comprobacion de actualizacion ahora"
echo "  systemctl status kobra-s1     # Ver estado y RAM"
echo "  journalctl -u kobra-s1 -f     # Ver logs en directo"
