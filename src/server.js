const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const QRCode = require('qrcode');

const { AnycubicLanClient } = require('./anycubicClient');
const { FlvRelay } = require('./flvRelay');
const { FilamentStore } = require('./filamentStore');
const { FilamentPhotoImporter } = require('./filamentPhotoImporter');
const FilamentParser = require('../public/filamentParser');

const ROOT_DIR = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = process.env.KOBRA_DATA_DIR
  ? path.resolve(process.env.KOBRA_DATA_DIR)
  : ROOT_DIR;

function resolveDataFile(filename, seedFromRoot = false) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const target = path.join(DATA_DIR, filename);
  if (seedFromRoot && DATA_DIR !== ROOT_DIR && !fs.existsSync(target)) {
    const seed = path.join(ROOT_DIR, filename);
    if (fs.existsSync(seed)) {
      fs.copyFileSync(seed, target);
    }
  }
  return target;
}

const CONFIG_PATH = resolveDataFile('config.json', true);
const FILAMENTS_PATH = resolveDataFile('filaments.json', true);
const AI_SETTINGS_PATH = resolveDataFile('ai_settings.json', true);

function detectHostDevice() {
  const override = String(process.env.KOBRA_HOST_DEVICE || '').trim();
  if (override) return override;
  if (process.platform === 'linux') {
    try {
      const model = fs.readFileSync('/proc/device-tree/model', 'utf8');
      if (/raspberry\s*pi/i.test(model)) return 'raspberry-pi';
    } catch {
      // not available
    }
    return 'linux';
  }
  return 'pc';
}

function computeUiVersion() {
  const hash = crypto.createHash('sha256');
  const files = ['index.html', 'app.js', 'styles.css', 'filamentParser.js', 'sw.js'];
  for (const rel of files) {
    const full = path.join(PUBLIC_DIR, rel);
    try {
      if (fs.existsSync(full)) {
        hash.update(rel);
        hash.update(fs.readFileSync(full));
      }
    } catch {
      // ignore missing/unreadable files
    }
  }
  return hash.digest('hex').slice(0, 12);
}

const HOST_DEVICE = detectHostDevice();
const UI_VERSION = computeUiVersion();

function loadConfig() {
  const defaults = { printerIp: '192.168.10.66', port: 3456 };
  let raw = {};
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    }
  } catch {
    // fallback to defaults
  }
  return {
    printerIp: raw.printerIp || defaults.printerIp,
    port: Number(process.env.PORT) || Number(raw.port) || defaults.port
  };
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload demasiado grande'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

function isTailscaleIp(ip) {
  const parts = ip.split('.').map(Number);
  return parts.length === 4 && parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

function isPrivateLanIp(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4) return false;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 10) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return false;
}

function getNetworkInfo(port, printerIp) {
  const ifaces = os.networkInterfaces();
  const lanCandidates = [];
  let tailscaleUrl = null;

  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      const ip = entry.address;
      if (ip.startsWith('169.254.')) continue;

      if (isTailscaleIp(ip) || /tailscale/i.test(name)) {
        if (!tailscaleUrl && !ip.startsWith('169.254.')) {
          tailscaleUrl = `http://${ip}:${port}`;
        }
        continue;
      }

      if (isPrivateLanIp(ip)) {
        const isVirtual =
          ip.startsWith('192.168.56.') ||
          /virtualbox|vbox|vmware|hyper-v|vethernet|wsl|docker/i.test(name) ||
          /^veth|^br-|^virbr|^tun|^tap/i.test(name);
        if (isVirtual) continue;

        let priority = 10;
        const isWifi = /^wl|wi-?fi|wlan|wireless/i.test(name);
        const isEth = /^eth|^en[opxs]|ethernet/i.test(name);
        if (process.platform === 'linux') {
          if (isEth) priority = 1;
          else if (isWifi) priority = 2;
        } else {
          if (isWifi) priority = 1;
          else if (isEth) priority = 2;
        }

        lanCandidates.push({
          name,
          ip,
          url: `http://${ip}:${port}`,
          priority
        });
      }
    }
  }

  lanCandidates.sort((a, b) => a.priority - b.priority || a.ip.localeCompare(b.ip));
  const lanUrls = lanCandidates.map((c) => c.url);

  return {
    port,
    hostname: os.hostname(),
    printerIp,
    primaryLanUrl: lanUrls[0] || `http://localhost:${port}`,
    lanUrls,
    lanInterfaces: lanCandidates,
    tailscaleUrl
  };
}

function serveStaticFile(res, filePath, cacheControl = 'no-cache') {
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Archivo no encontrado');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': cacheControl
    });
    res.end(content);
  });
}

const config = loadConfig();
const anycubicClient = new AnycubicLanClient({
  printerIp: config.printerIp,
  configPath: CONFIG_PATH
});
const flvRelay = new FlvRelay(anycubicClient);
const filamentStore = new FilamentStore(FILAMENTS_PATH);
const photoImporter = new FilamentPhotoImporter(AI_SETTINGS_PATH);
const sseClients = new Set();

const SSE_MAX_BUFFER_BYTES = 512 * 1024;

function buildFullState() {
  return {
    ...anycubicClient.getState(),
    filaments: filamentStore.list(),
    hasGeminiKey: photoImporter.getSettingsInfo().hasGeminiKey,
    hostDevice: HOST_DEVICE,
    uiVersion: UI_VERSION,
    serverTime: Date.now()
  };
}

function dropSseClient(res) {
  sseClients.delete(res);
  if (res && !res.destroyed) {
    try {
      res.destroy();
    } catch {
      // ignore
    }
  }
}

function broadcastState() {
  const payload = `data: ${JSON.stringify(buildFullState())}\n\n`;
  for (const res of Array.from(sseClients)) {
    if (res.destroyed || res.writableEnded || res.writableLength > SSE_MAX_BUFFER_BYTES) {
      dropSseClient(res);
      continue;
    }
    try {
      res.write(payload);
    } catch {
      dropSseClient(res);
    }
  }
}

anycubicClient.on('state', broadcastState);
filamentStore.on('change', broadcastState);

const sseKeepAlive = setInterval(() => {
  for (const res of Array.from(sseClients)) {
    if (res.destroyed || res.writableEnded || res.writableLength > SSE_MAX_BUFFER_BYTES) {
      dropSseClient(res);
      continue;
    }
    try {
      res.write(': keepalive\n\n');
    } catch {
      dropSseClient(res);
    }
  }
}, 15000);

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  try {
    if (req.method === 'GET' && pathname === '/api/health') {
      const mem = process.memoryUsage();
      const toMB = (bytes) => Math.round((bytes / (1024 * 1024)) * 10) / 10;
      sendJson(res, 200, {
        ok: true,
        hostDevice: HOST_DEVICE,
        uiVersion: UI_VERSION,
        uptimeSec: Math.floor(process.uptime()),
        printerConnected: Boolean(anycubicClient.state?.connected),
        sseClients: sseClients.size,
        cameraClients: flvRelay.clients.size,
        memoryMB: {
          rss: toMB(mem.rss),
          heapUsed: toMB(mem.heapUsed),
          heapTotal: toMB(mem.heapTotal)
        }
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/state') {
      sendJson(res, 200, buildFullState());
      return;
    }

    if (req.method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
      });
      sseClients.add(res);
      const initial = JSON.stringify(buildFullState());
      res.write(`data: ${initial}\n\n`);
      req.on('close', () => {
        sseClients.delete(res);
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/filaments') {
      sendJson(res, 200, { ok: true, filaments: filamentStore.list() });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/filaments') {
      const body = await readJsonBody(req);
      const filament = filamentStore.create(body);
      sendJson(res, 200, { ok: true, filament, filaments: filamentStore.list() });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/filaments/update') {
      const body = await readJsonBody(req);
      const filament = filamentStore.update(body.id, body);
      sendJson(res, 200, { ok: true, filament, filaments: filamentStore.list() });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/filaments/delete') {
      const body = await readJsonBody(req);
      filamentStore.remove(body.id);
      sendJson(res, 200, { ok: true, filaments: filamentStore.list() });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/ai-settings') {
      sendJson(res, 200, { ok: true, ...photoImporter.getSettingsInfo() });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/ai-settings') {
      const body = await readJsonBody(req);
      const apiKey = String(body.geminiApiKey || '').trim();
      let model = String(body.geminiModel || '').trim();
      if (apiKey && body.verify !== false) {
        const discoveredModel = await photoImporter.verifyGeminiKey(apiKey);
        if (!model) model = discoveredModel;
      }
      const info = photoImporter.saveSettings({ geminiApiKey: apiKey, geminiModel: model });
      broadcastState();
      sendJson(res, 200, { ok: true, ...info });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/filaments/import-photo') {
      const body = await readJsonBody(req, 12 * 1024 * 1024);
      try {
        const result = await photoImporter.extractSpoolsFromImage(body);
        const created = filamentStore.createMany(result.spools);
        sendJson(res, 200, {
          ok: true,
          engine: result.engine,
          model: result.model,
          count: created.length,
          created,
          filaments: filamentStore.list()
        });
      } catch (err) {
        if (err && err.code === 'NO_GEMINI_KEY') {
          sendJson(res, 200, { ok: false, code: 'NO_GEMINI_KEY', error: err.message });
          return;
        }
        throw err;
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/filaments/bulk') {
      const body = await readJsonBody(req, 512 * 1024);
      const normalized = FilamentParser.normalizeAndExpandSpools(body.items || []);
      if (normalized.length === 0) {
        sendJson(res, 400, { ok: false, error: 'No se encontró ninguna bobina válida para añadir' });
        return;
      }
      const created = filamentStore.createMany(normalized);
      sendJson(res, 200, {
        ok: true,
        count: created.length,
        created,
        filaments: filamentStore.list()
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/filaments/delete-many') {
      const body = await readJsonBody(req, 128 * 1024);
      const removed = filamentStore.removeMany(body.ids || []);
      sendJson(res, 200, { ok: true, removed, filaments: filamentStore.list() });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/alert/dismiss') {
      anycubicClient.dismissAlert();
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/camera.flv') {
      flvRelay.addClient(req, res);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/camera/wake') {
      anycubicClient.startVideoCapture();
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/control') {
      const body = await readJsonBody(req);
      const action = body.action;
      if (action === 'pause' || action === 'resume' || action === 'stop') {
        anycubicClient.controlPrint(action);
        sendJson(res, 200, { ok: true, action });
      } else if (action === 'light') {
        anycubicClient.setLight(body.on);
        sendJson(res, 200, { ok: true, lightOn: Boolean(body.on) });
      } else if (action === 'refresh') {
        anycubicClient.queryAll();
        sendJson(res, 200, { ok: true });
      } else {
        sendJson(res, 400, { ok: false, error: 'Acción no reconocida' });
      }
      return;
    }

    if (req.method === 'GET' && pathname === '/api/network') {
      sendJson(res, 200, getNetworkInfo(config.port, anycubicClient.printerIp));
      return;
    }

    if (req.method === 'GET' && pathname === '/api/qr') {
      const text = urlObj.searchParams.get('text') || '';
      if (!text || text.length > 512) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Parámetro text inválido');
        return;
      }
      const svg = await QRCode.toString(text, {
        type: 'svg',
        margin: 1,
        width: 220,
        color: {
          dark: '#0f172a',
          light: '#ffffff'
        }
      });
      res.writeHead(200, {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(svg);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/settings') {
      const body = await readJsonBody(req);
      await anycubicClient.setPrinterIp(body.printerIp);
      flvRelay.resetUpstream();
      sendJson(res, 200, { ok: true, printerIp: anycubicClient.printerIp });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/scan') {
      const body = await readJsonBody(req);
      const printers = await anycubicClient.scanSubnet(body.subnetPrefix || '192.168.10');
      sendJson(res, 200, { ok: true, printers });
      return;
    }

    if (req.method === 'GET') {
      const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const resolved = path.resolve(PUBLIC_DIR, relPath);
      if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== path.join(PUBLIC_DIR, 'index.html')) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Acceso denegado');
        return;
      }
      const cacheHdr =
        relPath === 'sw.js'
          ? 'no-store, no-cache, must-revalidate'
          : relPath.startsWith('vendor/')
            ? 'public, max-age=86400'
            : 'no-cache, must-revalidate';
      serveStaticFile(res, resolved, cacheHdr);
      return;
    }

    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Método no permitido');
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message || 'Error interno' });
  }
});

server.keepAliveTimeout = 15000;
server.headersTimeout = 20000;

server.listen(config.port, '0.0.0.0', () => {
  const netInfo = getNetworkInfo(config.port, anycubicClient.printerIp);
  console.log(`Kobra S1 Monitor (${HOST_DEVICE}) escuchando en http://localhost:${config.port}`);
  console.log(`Red local: ${netInfo.primaryLanUrl}`);
  if (netInfo.tailscaleUrl) {
    console.log(`Tailscale (5G fuera de casa): ${netInfo.tailscaleUrl}`);
  }
  if (DATA_DIR !== ROOT_DIR) {
    console.log(`Datos persistentes: ${DATA_DIR}`);
  }
  console.log(`Conectando a impresora en ${anycubicClient.printerIp}...`);
  anycubicClient.connect();
});

function shutdown() {
  clearInterval(sseKeepAlive);
  flvRelay.stopUpstream();
  anycubicClient.dispose();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
