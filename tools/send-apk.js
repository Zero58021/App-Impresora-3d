const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const QRCode = require('qrcode');

const ROOT_DIR = path.join(__dirname, '..');
const APK_PATH = path.join(ROOT_DIR, 'KobraS1-Tablet-Server.apk');
const PORT = 3456;

function getPrimaryLanIp() {
  const ifaces = os.networkInterfaces();
  const candidates = [];
  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      const ip = entry.address;
      if (ip.startsWith('169.254.') || ip.startsWith('192.168.56.')) continue;
      if (/virtualbox|vbox|vmware|hyper-v|vethernet|wsl|docker|tailscale/i.test(name)) continue;
      const parts = ip.split('.').map(Number);
      if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) continue;
      const prio = /wi-?fi|wlan|wireless/i.test(name) ? 1 : 2;
      candidates.push({ prio, ip });
    }
  }
  candidates.sort((a, b) => a.prio - b.prio);
  return candidates[0]?.ip || '127.0.0.1';
}

if (!fs.existsSync(APK_PATH)) {
  console.error('No se encuentra KobraS1-Tablet-Server.apk en:', APK_PATH);
  process.exit(1);
}

const lanIp = getPrimaryLanIp();
const pageUrl = `http://${lanIp}:${PORT}`;
const apkUrl = `${pageUrl}/KobraS1-Tablet-Server.apk`;

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/KobraS1-Tablet-Server.apk') {
    const stat = fs.statSync(APK_PATH);
    res.writeHead(200, {
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Disposition': 'attachment; filename="KobraS1-Tablet-Server.apk"',
      'Content-Length': stat.size,
      'Cache-Control': 'no-store'
    });
    fs.createReadStream(APK_PATH).pipe(res);
    console.log(`[DESCAGA] Tablet descargando APK (${stat.size} bytes)`);
    return;
  }

  const qrSvg = await QRCode.toString(apkUrl, { type: 'svg', margin: 1, width: 240 });
  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Instalar Kobra S1 Hub en la Tablet</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #0b0f17; color: #f1f5f9; display: flex; min-height: 100vh; align-items: center; justify-content: center; padding: 20px; }
    .card { max-width: 520px; width: 100%; background: #121826; border: 1px solid rgba(148,163,184,0.2); border-radius: 18px; padding: 24px; text-align: center; }
    h1 { font-size: 1.35rem; margin: 0 0 10px 0; }
    p { color: #94a3b8; line-height: 1.5; font-size: 0.95rem; }
    .qr { display: inline-block; background: #fff; padding: 12px; border-radius: 14px; margin: 14px 0; }
    .btn { display: inline-block; background: #0284c7; color: #fff; text-decoration: none; font-weight: 700; padding: 14px 22px; border-radius: 12px; margin-top: 10px; }
    code { background: #192235; padding: 5px 10px; border-radius: 8px; color: #bae6fd; display: inline-block; margin-top: 8px; word-break: break-all; }
    ol { text-align: left; color: #cbd5e1; font-size: 0.9rem; line-height: 1.6; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Instalar Kobra S1 Hub en Lenovo Tab M10</h1>
    <p>Escanea este QR con la cámara de la Tablet o abre el enlace en Chrome de la Tablet:</p>
    <div class="qr">${qrSvg}</div>
    <div><code>${apkUrl}</code></div>
    <div><a class="btn" href="/KobraS1-Tablet-Server.apk">Descargar KobraS1-Tablet-Server.apk</a></div>
    <ol>
      <li>Abre el archivo descargado en tu <strong>Lenovo Tab M10</strong> y acepta instalar desde orígenes desconocidos si Android lo pide.</li>
      <li>Abre la app <strong>Kobra S1 Hub</strong> en la Tablet.</li>
      <li>Cuando termine, cierra la ventana negra en este PC (ya no necesitarás el PC encendido).</li>
    </ol>
  </div>
</body>
</html>`;

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('======================================================');
  console.log(' Servidor temporal para enviar APK a la Lenovo Tab M10');
  console.log('======================================================');
  console.log('');
  console.log(' En la Tablet abre Chrome y ve a:');
  console.log(`   ${pageUrl}`);
  console.log('');
  console.log(' O descarga directa:');
  console.log(`   ${apkUrl}`);
  console.log('');
  console.log(' Cuando termines de instalarlo, CIERRA esta ventana.');
  console.log('======================================================');
});
