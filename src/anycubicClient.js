const { EventEmitter } = require('node:events');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const mqtt = require('mqtt');
const { resolvePrinterError } = require('./errorCatalog');

const NONCE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function parseFilenameDurationMin(name) {
  if (!name) return 0;
  const regex = /_(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?(?=_plate|\.(?:gcode|3mf)|$)/gi;
  let foundMin = 0;
  let m;
  while ((m = regex.exec(name)) !== null) {
    const hStr = m[1] || '';
    const mStr = m[2] || '';
    const sStr = m[3] || '';
    if (!hStr && !mStr && !sStr) continue;
    const totalSec = (Number(hStr) || 0) * 3600 + (Number(mStr) || 0) * 60 + (Number(sStr) || 0);
    if (totalSec > 0) {
      foundMin = Math.floor(totalSec / 60);
    }
  }
  return foundMin;
}

function makeNonce(length = 6) {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += NONCE_CHARS[crypto.randomInt(0, NONCE_CHARS.length)];
  }
  return out;
}

function md5Hex(input) {
  return crypto.createHash('md5').update(input, 'utf8').digest('hex');
}

function createInitialState(printerIp) {
  return {
    connected: false,
    lastUpdated: null,
    printerIp,
    printerName: 'Anycubic Kobra S1',
    model: 'Anycubic Kobra S1',
    firmwareVersion: '',
    status: 'offline',
    rawState: '',
    job: {
      filename: '',
      displayName: '',
      progress: 0,
      remainTimeMin: 0,
      printTimeMin: 0,
      currLayer: 0,
      totalLayers: 0,
      suppliesUsageMm: 0,
      taskId: '-1',
      paused: false,
      layerHeight: null,
      filamentType: '',
      modelSize: null,
      thumbnailDataUrl: null
    },
    temps: {
      nozzleCurr: 0,
      nozzleTarget: 0,
      bedCurr: 0,
      bedTarget: 0,
      chamberCurr: 0,
      chamberTarget: 0
    },
    fans: {
      partFanPct: 0,
      auxFanPct: 0,
      boxFanPct: 0
    },
    speedMode: 2,
    lightOn: null,
    videoReady: false,
    errorMsg: null,
    alert: null,
    acePro: null
  };
}

class AnycubicLanClient extends EventEmitter {
  /**
   * Connects to an Anycubic printer in LAN Mode via HTTP handshake + mTLS MQTT.
   * @param {object} options
   * @param {string} options.printerIp
   * @param {string} [options.configPath]
   */
  constructor({ printerIp, configPath }) {
    super();
    this.printerIp = printerIp;
    this.configPath = configPath || path.join(__dirname, '..', 'config.json');
    this.alertPath = path.join(path.dirname(this.configPath), 'active_alert.json');
    this.state = createInitialState(printerIp);
    this.state.alert = this.loadAlert();
    this.lastUserPauseStopMs = 0;
    this.jobPrepStartMs = 0;

    this.client = null;
    this.modelId = '20025';
    this.deviceId = null;
    this.heartbeatTimer = null;
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.disposed = false;
    this.connecting = false;
    this.pendingAcks = new Map();
  }

  loadAlert() {
    try {
      if (fs.existsSync(this.alertPath)) {
        const obj = JSON.parse(fs.readFileSync(this.alertPath, 'utf8'));
        if (obj && obj.title) return obj;
      }
    } catch {
      // ignore
    }
    return null;
  }

  saveAlert(alert) {
    try {
      if (!alert) {
        if (fs.existsSync(this.alertPath)) fs.unlinkSync(this.alertPath);
      } else {
        fs.writeFileSync(this.alertPath, JSON.stringify(alert, null, 2) + '\n', 'utf8');
      }
    } catch {
      // ignore
    }
  }

  dismissAlert() {
    this.state.alert = null;
    this.saveAlert(null);
    this.emitState();
  }

  setAlert(code, severity, title, hint, rawMsg = '') {
    const cur = this.state.alert;
    if (
      cur &&
      cur.code === code &&
      cur.title === title &&
      (cur.severity === severity || cur.severity === 'error')
    ) {
      return false;
    }
    const alert = {
      id: crypto.randomUUID(),
      code,
      severity,
      title,
      hint,
      rawMsg,
      timestamp: Date.now()
    };
    this.state.alert = alert;
    this.saveAlert(alert);
    return true;
  }

  emitState() {
    this.state.lastUpdated = Date.now();
    this.emit('state', this.getState());
  }

  getState() {
    const now = Date.now();
    const job = this.state.job;
    const nameForDur = job.displayName || job.filename || '';
    const slicerTotalMin = parseFilenameDurationMin(nameForDur);
    const prepElapsedMin =
      job.currLayer === 0 &&
      job.printTimeMin === 0 &&
      ['heating', 'leveling'].includes(this.state.status) &&
      this.jobPrepStartMs > 0
        ? Math.max(0, Math.floor((now - this.jobPrepStartMs) / 60000))
        : 0;
    const screenTotalMin =
      slicerTotalMin > 0
        ? Math.max(slicerTotalMin, job.printTimeMin + job.remainTimeMin)
        : job.printTimeMin + job.remainTimeMin;
    const screenRemainMin =
      slicerTotalMin > 0
        ? job.currLayer === 0 && job.printTimeMin === 0
          ? Math.max(job.remainTimeMin, Math.max(0, slicerTotalMin - prepElapsedMin))
          : Math.max(job.remainTimeMin, Math.max(0, slicerTotalMin - job.printTimeMin))
        : job.remainTimeMin;

    return {
      ...this.state,
      job: {
        ...job,
        slicerTotalMin,
        screenTotalMin,
        screenRemainMin,
        prepElapsedMin,
        modelSize: job.modelSize ? { ...job.modelSize } : null
      },
      temps: { ...this.state.temps },
      fans: { ...this.state.fans },
      alert: this.state.alert ? { ...this.state.alert } : null,
      acePro: this.state.acePro ? { ...this.state.acePro } : null
    };
  }

  async fetchLanCredentials() {
    const infoUrl = `http://${this.printerIp}:18910/info`;
    const infoResp = await fetch(infoUrl, { signal: AbortSignal.timeout(5000) });
    if (!infoResp.ok) {
      throw new Error(`HTTP ${infoResp.status} al consultar /info`);
    }
    const info = await infoResp.json();
    if (info.ctrlType !== 'lan') {
      throw new Error(`La impresora no está en Modo LAN (ctrlType=${info.ctrlType || 'desconocido'})`);
    }
    if (!info.token || info.token.length < 32 || !info.ctrlInfoUrl) {
      throw new Error('Respuesta /info incompleta de la impresora');
    }

    const ts = Date.now();
    const nonce = makeNonce(6);
    const keyed = md5Hex(info.token.slice(0, 16));
    const sign = md5Hex(`${keyed}${ts}${nonce}`);
    const did = encodeURIComponent(info.usn || '');
    const ctrlUrl = `${info.ctrlInfoUrl}?ts=${ts}&nonce=${nonce}&sign=${sign}&did=${did}`;

    const ctrlResp = await fetch(ctrlUrl, {
      method: 'POST',
      signal: AbortSignal.timeout(5000)
    });
    if (!ctrlResp.ok) {
      throw new Error(`HTTP ${ctrlResp.status} en handshake /ctrl`);
    }
    const ctrlJson = await ctrlResp.json();
    if (ctrlJson.code !== 200 || !ctrlJson.data?.info || !ctrlJson.data?.token) {
      throw new Error(`Handshake /ctrl rechazado: ${ctrlJson.msg || ctrlJson.code}`);
    }

    const key = Buffer.from(info.token.slice(16, 32), 'utf8');
    const iv = Buffer.from(ctrlJson.data.token.slice(0, 16), 'utf8');
    const decipher = crypto.createDecipheriv('aes-128-cbc', key, iv);
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(ctrlJson.data.info, 'base64')),
      decipher.final()
    ]).toString('utf8');

    const creds = JSON.parse(decrypted);
    return { info, creds };
  }

  async connect() {
    if (this.disposed || this.connecting) return;
    this.connecting = true;
    this.clearTimers();

    try {
      const { info, creds } = await this.fetchLanCredentials();
      if (this.disposed) return;

      this.modelId = String(info.modelId || creds.modeId || '20025');
      this.deviceId = creds.deviceId;
      this.state.printerIp = this.printerIp;
      this.state.printerName = info.deviceName || creds.modelName || 'Anycubic Kobra S1';
      this.state.model = info.modelName || creds.modelName || 'Anycubic Kobra S1';
      this.state.errorMsg = null;

      let mqttHost = this.printerIp;
      let mqttPort = 9883;
      if (creds.broker) {
        try {
          const parsedUrl = new URL(creds.broker);
          mqttHost = parsedUrl.hostname || this.printerIp;
          mqttPort = Number(parsedUrl.port) || 9883;
        } catch {
          // Fallback to printerIp:9883
        }
      }

      const client = mqtt.connect({
        protocol: 'mqtts',
        host: mqttHost,
        port: mqttPort,
        clientId: `kobra_mon_${crypto.randomBytes(4).toString('hex')}`,
        username: creds.username,
        password: creds.password,
        cert: creds.devicecrt,
        key: creds.devicepk,
        rejectUnauthorized: false,
        keepalive: 30,
        reconnectPeriod: 0,
        connectTimeout: 8000
      });

      this.client = client;

      client.on('connect', () => {
        if (this.client !== client || this.disposed) return;
        this.reconnectAttempts = 0;
        this.state.connected = true;
        this.state.errorMsg = null;
        if (this.state.status === 'offline') {
          this.state.status = 'idle';
        }
        this.emitState();

        const reportWildcard = `anycubic/anycubicCloud/v1/printer/#`;
        client.subscribe(reportWildcard, { qos: 0 }, (err) => {
          if (err) {
            this.state.errorMsg = `Error suscripción MQTT: ${err.message}`;
            this.emitState();
            return;
          }
          this.queryAll();
          this.startVideoCapture();
        });

        this.heartbeatTimer = setInterval(() => {
          if (this.state.connected) {
            this.publishWeb('info', 'query', null);
            this.publishWeb('tempature', 'query', null);
            this.publishSlicer('multiColorBox', 'getInfo', null);
          }
        }, 10000);
      });

      client.on('message', (topic, payload) => {
        if (this.client !== client || this.disposed) return;
        this.handleMqttMessage(topic, payload);
      });

      client.on('error', (err) => {
        if (this.client !== client || this.disposed) return;
        this.state.errorMsg = err.message;
        this.emitState();
      });

      client.on('close', () => {
        if (this.client !== client || this.disposed) return;
        this.handleDisconnect();
      });
    } catch (err) {
      this.state.connected = false;
      this.state.status = 'offline';
      this.state.errorMsg = err.message || 'No se pudo conectar con la impresora';
      this.emitState();
      this.scheduleReconnect();
    } finally {
      this.connecting = false;
    }
  }

  handleDisconnect() {
    this.clearTimers();
    if (this.client) {
      const old = this.client;
      this.client = null;
      try {
        old.end(true);
      } catch {
        // ignore
      }
    }
    this.state.connected = false;
    this.state.status = 'offline';
    this.state.videoReady = false;
    this.emitState();
    this.scheduleReconnect();
  }

  scheduleReconnect() {
    if (this.disposed || this.reconnectTimer) return;
    const delays = [3000, 6000, 12000];
    const delay = delays[Math.min(this.reconnectAttempts, delays.length - 1)];
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  clearTimers() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    for (const entry of this.pendingAcks.values()) {
      clearTimeout(entry.timer);
    }
    this.pendingAcks.clear();
  }

  queryAll() {
    for (const type of ['info', 'tempature', 'status', 'print', 'light']) {
      this.publishWeb(type, 'query', null);
    }
    this.publishSlicer('multiColorBox', 'getInfo', null);
  }

  publishWeb(type, action, data = null, customMsgId = null) {
    if (!this.client || !this.state.connected || !this.deviceId) return null;
    const msgid = customMsgId || crypto.randomUUID();
    const topic = `anycubic/anycubicCloud/v1/web/printer/${this.modelId}/${this.deviceId}/${type}`;
    const payload = JSON.stringify({
      type,
      action,
      timestamp: Date.now(),
      msgid,
      data
    });
    this.client.publish(topic, payload);
    return msgid;
  }

  publishSlicer(type, action, data = null, customMsgId = null) {
    if (!this.client || !this.state.connected || !this.deviceId) return null;
    const msgid = customMsgId || crypto.randomUUID();
    const topic = `anycubic/anycubicCloud/v1/slicer/printer/${this.modelId}/${this.deviceId}/${type}`;
    const payload = JSON.stringify({
      type,
      action,
      timestamp: Date.now(),
      msgid,
      data
    });
    this.client.publish(topic, payload);
    return msgid;
  }

  startVideoCapture() {
    return this.publishSlicer('video', 'startCapture', null);
  }

  controlPrint(action) {
    if (!['pause', 'resume', 'stop'].includes(action)) {
      throw new Error(`Acción de impresión no válida: ${action}`);
    }
    if (!this.state.connected) {
      throw new Error('La impresora no está conectada');
    }
    if (action === 'pause' || action === 'stop') {
      this.lastUserPauseStopMs = Date.now();
    }

    const msgid = crypto.randomUUID();
    const data = { taskid: String(this.state.job.taskId || '-1') };
    this.publishSlicer('print', action, data, msgid);

    const fallbackTimer = setTimeout(() => {
      if (this.pendingAcks.has(msgid)) {
        this.pendingAcks.delete(msgid);
        this.publishWeb('print', action, data, msgid);
      }
    }, 1200);

    this.pendingAcks.set(msgid, { timer: fallbackTimer });

    setTimeout(() => {
      if (this.state.connected) {
        this.publishWeb('info', 'query', null);
      }
    }, 1000);

    return msgid;
  }

  setLight(on) {
    if (!this.state.connected) {
      throw new Error('La impresora no está conectada');
    }
    if (action === 'pause' || action === 'stop') {
      this.lastUserPauseStopMs = Date.now();
    }
    const enable = Boolean(on);
    this.publishWeb('light', 'control', {
      type: 2,
      status: enable ? 1 : 0,
      brightness: enable ? 100 : 0
    });
    this.state.lightOn = enable;
    this.emitState();
  }

  async setPrinterIp(newIp) {
    const cleaned = String(newIp || '').trim();
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(cleaned)) {
      throw new Error('Dirección IP no válida');
    }
    this.printerIp = cleaned;
    this.state.printerIp = cleaned;
    this.persistConfig({ printerIp: cleaned });

    this.reconnectAttempts = 0;
    this.clearTimers();
    if (this.client) {
      const old = this.client;
      this.client = null;
      try {
        old.end(true);
      } catch {
        // ignore
      }
    }
    this.state.connected = false;
    this.state.status = 'offline';
    this.state.errorMsg = null;
    this.emitState();
    this.connect();
  }

  persistConfig(patch) {
    try {
      let current = {};
      if (fs.existsSync(this.configPath)) {
        current = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
      }
      const next = { ...current, ...patch };
      fs.writeFileSync(this.configPath, JSON.stringify(next, null, 2) + '\n', 'utf8');
    } catch {
      // Non-fatal if config file cannot be written
    }
  }

  async scanSubnet(subnetPrefix = '192.168.10') {
    const cleanedPrefix = String(subnetPrefix || '192.168.10')
      .trim()
      .replace(/\.$/, '');
    if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(cleanedPrefix)) {
      throw new Error('Prefijo de subred no válido (ejemplo: 192.168.10)');
    }

    const found = [];
    const batchSize = 32;
    for (let start = 1; start <= 254; start += batchSize) {
      const probes = [];
      for (let host = start; host < start + batchSize && host <= 254; host++) {
        const ip = `${cleanedPrefix}.${host}`;
        probes.push(
          fetch(`http://${ip}:18910/info`, { signal: AbortSignal.timeout(1200) })
            .then(async (res) => {
              if (!res.ok) return null;
              const data = await res.json();
              if (data && (data.modelName || data.deviceType === 'fdm')) {
                found.push({
                  ip,
                  modelName: data.modelName || 'Anycubic',
                  deviceName: data.deviceName || data.modelName || 'Anycubic',
                  ctrlType: data.ctrlType || 'unknown',
                  modelId: data.modelId
                });
              }
              return null;
            })
            .catch(() => null)
        );
      }
      await Promise.all(probes);
    }
    return found;
  }

  handleMqttMessage(topic, payloadBuf) {
    let msg;
    try {
      msg = JSON.parse(payloadBuf.toString('utf8'));
    } catch {
      return;
    }

    if (topic.endsWith('/response')) {
      if (msg.msgid && this.pendingAcks.has(msg.msgid)) {
        const entry = this.pendingAcks.get(msg.msgid);
        clearTimeout(entry.timer);
        this.pendingAcks.delete(msg.msgid);
      }
      return;
    }

    let changed = false;
    let triggerFaultPoll = false;
    const prevStatus = this.state.status;
    const prevProgress = this.state.job.progress;
    const prevFilename = this.state.job.filename;

    if (topic.endsWith('/info/report')) {
      this.applyInfoReport(msg, prevStatus, prevProgress);
      changed = true;
    } else if (topic.endsWith('/print/report')) {
      this.applyPrintReport(msg);
      changed = true;
    } else if (topic.endsWith('/tempature/report')) {
      this.applyTempReport(msg.data);
      changed = true;
    } else if (topic.endsWith('/status/report')) {
      this.applyStatusReport(msg);
      changed = true;
    } else if (topic.endsWith('/file/report')) {
      this.applyFileReport(msg);
      changed = true;
    } else if (topic.endsWith('/light/report')) {
      this.applyLightReport(msg);
      changed = true;
    } else if (topic.endsWith('/video/report')) {
      this.state.videoReady = msg.state === 'initSuccess' || msg.code === 200;
      changed = true;
    } else if (topic.endsWith('/multiColorBox/report')) {
      this.applyMultiColorBoxReport(msg);
      changed = true;
    } else if (topic.endsWith('/report')) {
      changed = true;
    }

    if (!topic.endsWith('/file/report')) {
      if (this.extractFaultFromReport(topic, msg)) {
        changed = true;
      }
    }

    if (['printing', 'heating', 'leveling'].includes(prevStatus) && this.state.status === 'paused') {
      if (Date.now() - this.lastUserPauseStopMs > 15000) {
        triggerFaultPoll = true;
        if (!this.state.alert) {
          this.setAlert(
            'PAUSA',
            'warning',
            'Impresión pausada por la impresora',
            'La máquina detuvo el avance automáticamente (posible aviso en pantalla táctil, filamento o ACE Pro). Revisa la pantalla de la impresora.',
            ''
          );
          changed = true;
        }
      }
    }

    const resumedPrinting = this.state.status === 'printing' && !this.state.job.paused && prevStatus !== 'printing';
    const startedNewJob =
      Boolean(this.state.job.filename) &&
      this.state.job.filename !== prevFilename &&
      ['heating', 'leveling', 'printing'].includes(this.state.status);
    if ((resumedPrinting || startedNewJob) && this.state.alert) {
      this.state.alert = null;
      this.saveAlert(null);
      changed = true;
    }

    if (triggerFaultPoll) {
      this.publishSlicer('multiColorBox', 'getInfo', null);
      this.publishWeb('print', 'query', null);
    }

    if (changed) {
      this.emitState();
    }
  }

  extractFaultFromReport(topic, msg) {
    if (topic.endsWith('/print/report') && msg.action === 'getSliceParam') {
      return false;
    }

    const topState = String(msg.state || '').toLowerCase();
    const topCodeStr = msg.code !== undefined && msg.code !== null ? String(msg.code).trim() : '';
    const topMsg = String(msg.msg || '').trim();
    const data = msg.data && typeof msg.data === 'object' ? msg.data : null;

    let foundCode = '';
    let foundMsg = '';
    let slotIdx = null;

    const badTopCode = topCodeStr && !['200', '0', 'null'].includes(topCodeStr);
    const badTopState = ['error', 'fault', 'failed', 'abnormal', 'exception'].includes(topState);

    if (badTopCode) {
      foundCode = topCodeStr;
      foundMsg = topMsg;
    } else if (badTopState) {
      foundMsg = topMsg;
    }

    if (data) {
      const dCodeRaw = data.error_code ?? data.err_code ?? data.reason_code ?? data.code;
      const dCode = dCodeRaw !== undefined && dCodeRaw !== null ? String(dCodeRaw).trim() : '';
      if (dCode && !['200', '0', 'null'].includes(dCode)) {
        foundCode = dCode;
      }

      if (data.fault && typeof data.fault === 'object') {
        const fc = data.fault.code !== undefined ? String(data.fault.code).trim() : '';
        if (fc && !['200', '0', 'null'].includes(fc)) foundCode = fc;
        const fm = String(data.fault.msg || data.fault.reason || '').trim();
        if (fm) foundMsg = fm;
      } else if (typeof data.fault === 'number' && data.fault > 0 && !foundCode) {
        foundCode = String(data.fault);
      }

      const errText = [data.err_msg, data.error, data.reason, data.msg]
        .map((x) => (typeof x === 'string' ? x.trim() : ''))
        .find((x) => x && !['done', 'ok', 'success'].includes(x.toLowerCase()));
      if (errText && !foundMsg) {
        foundMsg = errText;
      }
      if (typeof data.slot_index === 'number' && data.slot_index >= 0) {
        slotIdx = data.slot_index;
      }
    }

    const isFaultTopic =
      topic.endsWith('/fault/report') || topic.endsWith('/error/report') || topic.endsWith('/exception/report');
    if (!foundCode && !badTopState && !(isFaultTopic && foundMsg)) {
      return false;
    }

    const resolved = resolvePrinterError(foundCode, foundMsg, slotIdx);
    if (resolved.isUserAction) {
      this.lastUserPauseStopMs = Date.now();
      return false;
    }

    return this.setAlert(resolved.code, resolved.severity, resolved.title, resolved.hint, resolved.rawMsg);
  }

  applyMultiColorBoxReport(msg) {
    const boxes = msg?.data?.multi_color_box;
    if (!Array.isArray(boxes) || boxes.length === 0) return;

    const box = boxes[0];
    const feedStatus = box.feed_status || {};
    const feedCode = Number(feedStatus.code ?? 200);
    const feedSlot = Number(feedStatus.slot_index ?? -1);

    this.state.acePro = {
      connected: true,
      temp: Number(box.temp) || 0,
      loadedSlot: Number(box.loaded_slot ?? -1),
      feedCode,
      slots: Array.isArray(box.slots)
        ? box.slots.map((s, idx) => ({
            index: Number(s.index ?? idx),
            type: s.type || '',
            status: Number(s.status ?? 0),
            color: Array.isArray(s.color) ? s.color : []
          }))
        : []
    };

    if (feedCode !== 200 && feedCode !== 0) {
      const resolved = resolvePrinterError(String(feedCode), msg.msg || '', feedSlot >= 0 ? feedSlot : null);
      if (!resolved.isUserAction) {
        this.setAlert(resolved.code, resolved.severity, resolved.title, resolved.hint, resolved.rawMsg);
      }
    } else if (Number(box.fault) > 0) {
      const resolved = resolvePrinterError(String(box.fault), msg.msg || '', feedSlot >= 0 ? feedSlot : null);
      if (!resolved.isUserAction) {
        this.setAlert(resolved.code, resolved.severity, resolved.title, resolved.hint, resolved.rawMsg);
      }
    }
  }

  applyInfoReport(msg, prevStatus, prevProgress) {
    const data = msg?.data;
    if (!data) return;

    if (data.printerName) this.state.printerName = data.printerName;
    if (data.model) this.state.model = data.model;
    if (data.version) this.state.firmwareVersion = data.version;
    if (data.print_speed_mode !== undefined) this.state.speedMode = data.print_speed_mode;

    if (data.fan_speed_pct !== undefined) this.state.fans.partFanPct = Number(data.fan_speed_pct) || 0;
    if (data.aux_fan_speed_pct !== undefined) this.state.fans.auxFanPct = Number(data.aux_fan_speed_pct) || 0;
    if (data.box_fan_level !== undefined) this.state.fans.boxFanPct = Number(data.box_fan_level) || 0;

    if (data.temp) {
      this.applyTempReport(data.temp);
    }

    if (data.project) {
      const p = data.project;
      if (p.remain_time !== undefined) this.state.job.remainTimeMin = Number(p.remain_time) || 0;
      if (p.print_time !== undefined) this.state.job.printTimeMin = Number(p.print_time) || 0;
      if (p.progress !== undefined) this.state.job.progress = Number(p.progress) || 0;
      if (p.curr_layer !== undefined) this.state.job.currLayer = Number(p.curr_layer) || 0;
      if (p.total_layers !== undefined) this.state.job.totalLayers = Number(p.total_layers) || 0;
      if (p.supplies_usage !== undefined) this.state.job.suppliesUsageMm = Number(p.supplies_usage) || 0;
      if (p.filename && p.filename !== this.state.job.filename) {
        this.state.job.filename = p.filename;
        this.state.job.displayName = p.filename;
        this.state.job.thumbnailDataUrl = null;
        this.state.job.layerHeight = null;
        this.state.job.filamentType = '';
        this.state.job.modelSize = null;
        this.jobPrepStartMs = Date.now();
      } else if (p.filename && !this.state.job.displayName) {
        this.state.job.displayName = p.filename;
      }
      if (p.task_id !== undefined) this.state.job.taskId = String(p.task_id ?? '-1');
      if (p.pause !== undefined) this.state.job.paused = Boolean(p.pause);

      this.state.rawState = p.state || data.state || '';
      const pst = String(p.state || '').toLowerCase();
      if (p.pause === 1 || pst === 'paused' || pst === 'pause') {
        this.state.status = 'paused';
      } else if (pst === 'printing' || p.print_status === 1) {
        this.state.status = 'printing';
      } else if (pst === 'preheating' || pst === 'heating') {
        this.state.status = 'heating';
      } else if (pst === 'auto_leveling' || pst === 'leveling' || pst === 'vibration_compensation' || pst === 'flow_calibration') {
        this.state.status = 'leveling';
      } else if (pst === 'stopping') {
        this.state.status = 'stopping';
      } else if (pst === 'finish' || pst === 'finished') {
        this.state.status = 'finished';
      } else if (pst === 'stoped' || pst === 'stopped' || pst === 'free' || pst === 'idle') {
        this.state.status = 'idle';
      } else if (data.state === 'busy' || p.print_status > 0) {
        this.state.status = 'printing';
      }
    } else if (data.state === 'free' || data.state === 'idle') {
      this.state.rawState = data.state;
      this.state.status = 'idle';
      this.state.job.paused = false;
      const lp = data.last_project;
      if (
        lp &&
        ['printing', 'heating', 'leveling'].includes(prevStatus) &&
        prevProgress < 99 &&
        Number(lp.pause) === 4 &&
        Date.now() - this.lastUserPauseStopMs > 15000 &&
        !this.state.alert
      ) {
        this.setAlert(
          'DETENIDA',
          'warning',
          'Impresión detenida por la impresora',
          'El trabajo se interrumpió antes de terminar (posible fallo en pantalla o corte). Revisa la pantalla de la impresora.',
          ''
        );
      }
    } else if (data.state) {
      this.state.rawState = data.state;
    }
  }

  applyPrintReport(msg) {
    const data = msg?.data;

    // CRITICAL: getSliceParam reports state:"done" and remain_time:0 even mid-print!
    if (msg.action === 'getSliceParam') {
      const sp = data?.slice_param;
      if (sp) {
        if (sp.layer_height !== undefined) this.state.job.layerHeight = Number(sp.layer_height);
        if (sp.filament_type) this.state.job.filamentType = sp.filament_type;
        if (sp.size_x !== undefined && sp.size_y !== undefined && sp.size_z !== undefined) {
          this.state.job.modelSize = {
            x: Number(sp.size_x),
            y: Number(sp.size_y),
            z: Number(sp.size_z)
          };
        }
      }
      return;
    }

    if (data) {
      if (data.progress !== undefined) this.state.job.progress = Number(data.progress) || 0;
      if (data.remain_time !== undefined) this.state.job.remainTimeMin = Number(data.remain_time) || 0;
      if (data.print_time !== undefined) this.state.job.printTimeMin = Number(data.print_time) || 0;
      if (data.curr_layer !== undefined) this.state.job.currLayer = Number(data.curr_layer) || 0;
      if (data.total_layers !== undefined) this.state.job.totalLayers = Number(data.total_layers) || 0;
      if (data.filename && data.filename !== this.state.job.filename) {
        this.state.job.filename = data.filename;
        this.state.job.displayName = data.display_filename || data.filename;
        this.state.job.thumbnailDataUrl = null;
        this.state.job.layerHeight = null;
        this.state.job.filamentType = '';
        this.state.job.modelSize = null;
        this.jobPrepStartMs = Date.now();
      }
      if (data.display_filename) this.state.job.displayName = data.display_filename;
      else if (data.filename && !this.state.job.displayName) this.state.job.displayName = data.filename;
      if (data.supplies_usage !== undefined) this.state.job.suppliesUsageMm = Number(data.supplies_usage) || 0;
      if (data.taskid !== undefined) this.state.job.taskId = String(data.taskid ?? '-1');
    }

    const st = String(msg.state || '').toLowerCase();
    if (st) {
      this.state.rawState = st;
      if (st === 'printing') {
        this.state.status = 'printing';
        this.state.job.paused = false;
      } else if (st === 'paused' || st === 'pause') {
        this.state.status = 'paused';
        this.state.job.paused = true;
      } else if (st === 'stopping') {
        this.state.status = 'stopping';
      } else if (st === 'stoped' || st === 'stopped') {
        this.state.status = 'idle';
        this.state.job.paused = false;
      } else if (st === 'finish' || st === 'finished' || st === 'done') {
        this.state.status = 'finished';
        this.state.job.paused = false;
      } else if (st === 'preheating' || st === 'heating') {
        this.state.status = 'heating';
      } else if (st === 'auto_leveling' || st === 'leveling') {
        this.state.status = 'leveling';
      }
    }
  }

  applyTempReport(t) {
    if (!t) return;
    if (t.curr_nozzle_temp !== undefined) this.state.temps.nozzleCurr = Number(t.curr_nozzle_temp) || 0;
    if (t.target_nozzle_temp !== undefined) this.state.temps.nozzleTarget = Number(t.target_nozzle_temp) || 0;
    if (t.curr_hotbed_temp !== undefined) this.state.temps.bedCurr = Number(t.curr_hotbed_temp) || 0;
    if (t.target_hotbed_temp !== undefined) this.state.temps.bedTarget = Number(t.target_hotbed_temp) || 0;
    if (t.curr_chamber_temp !== undefined) this.state.temps.chamberCurr = Number(t.curr_chamber_temp) || 0;
    if (t.target_chamber_temp !== undefined) this.state.temps.chamberTarget = Number(t.target_chamber_temp) || 0;
  }

  applyStatusReport(msg) {
    const st = String(msg.state || '').toLowerCase();
    if (!st) return;
    this.state.rawState = st;
    if (st === 'free' || st === 'idle') {
      this.state.status = 'idle';
      this.state.job.paused = false;
    } else if (st === 'busy' && this.state.status === 'offline') {
      this.state.status = 'busy';
    }
  }

  applyFileReport(msg) {
    const thumb = msg?.data?.file_details?.thumbnail;
    if (thumb && typeof thumb === 'string') {
      this.state.job.thumbnailDataUrl = thumb.startsWith('data:')
        ? thumb
        : `data:image/png;base64,${thumb}`;
    }
  }

  applyLightReport(msg) {
    const d = msg?.data;
    if (!d) return;
    const list = Array.isArray(d.lights) ? d.lights : (Array.isArray(d) ? d : [d]);
    const item = list.find((x) => x && x.type === 2) || list[0];
    if (item && item.status !== undefined) {
      this.state.lightOn = Number(item.status) === 1;
    }
  }

  dispose() {
    this.disposed = true;
    this.clearTimers();
    if (this.client) {
      try {
        this.client.end(true);
      } catch {
        // ignore
      }
      this.client = null;
    }
  }
}

module.exports = { AnycubicLanClient };
