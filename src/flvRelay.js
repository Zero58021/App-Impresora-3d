const http = require('node:http');

const MAX_CLIENTS = 8;
const MAX_PARSE_BUF_BYTES = 4 * 1024 * 1024;
const MAX_TAG_DATA_BYTES = 2 * 1024 * 1024;
const CLIENT_SOFT_BUFFER_BYTES = 1024 * 1024;
const CLIENT_HARD_BUFFER_BYTES = 4 * 1024 * 1024;

class FlvRelay {
  /**
   * Multiplexes one upstream Anycubic HTTP-FLV camera stream to multiple web clients.
   * @param {import('./anycubicClient').AnycubicLanClient} anycubicClient
   */
  constructor(anycubicClient) {
    this.anycubicClient = anycubicClient;
    this.clients = new Set();
    this.upstreamReq = null;
    this.upstreamRes = null;
    this.connecting = false;
    this.idleTimer = null;
    this.retryTimer = null;
    this.keepAliveTimer = null;
    this.retryCount = 0;

    this.flvHeader = null;
    this.scriptTag = null;
    this.avcSeqHeaderTag = null;
    this.parseBuf = Buffer.alloc(0);
  }

  addClient(req, res) {
    if (this.clients.size >= MAX_CLIENTS) {
      res.writeHead(503, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end('Demasiados clientes de cámara conectados');
      return;
    }

    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }

    res.writeHead(200, {
      'Content-Type': 'video/x-flv',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
      'X-Accel-Buffering': 'no'
    });

    const client = {
      res,
      sentHeader: false,
      waitingForKeyframe: true
    };
    this.clients.add(client);

    if (this.flvHeader) {
      this.safeWrite(client, this.flvHeader);
      if (this.scriptTag) this.safeWrite(client, this.scriptTag);
      if (this.avcSeqHeaderTag) this.safeWrite(client, this.avcSeqHeaderTag);
      client.sentHeader = true;
    }

    const cleanup = () => {
      if (!this.clients.has(client)) return;
      this.clients.delete(client);
      if (this.clients.size === 0) {
        this.scheduleIdleShutdown();
      }
    };

    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);

    if (!this.upstreamReq && !this.connecting) {
      this.retryCount = 0;
      this.startUpstream();
    }
  }

  dropClient(client) {
    if (!this.clients.has(client)) return;
    this.clients.delete(client);
    if (client.res && !client.res.destroyed) {
      try {
        client.res.destroy();
      } catch {
        // ignore
      }
    }
    if (this.clients.size === 0) {
      this.scheduleIdleShutdown();
    }
  }

  safeWrite(client, buf) {
    if (
      !client.res ||
      client.res.destroyed ||
      client.res.writableEnded ||
      client.res.writableLength > CLIENT_HARD_BUFFER_BYTES
    ) {
      this.dropClient(client);
      return false;
    }
    try {
      return client.res.write(buf);
    } catch {
      this.dropClient(client);
      return false;
    }
  }

  scheduleIdleShutdown() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.clients.size === 0) {
        this.stopUpstream();
      }
    }, 15000);
  }

  resetUpstream() {
    this.stopUpstream();
    if (this.clients.size > 0) {
      this.retryCount = 0;
      this.startUpstream();
    }
  }

  stopUpstream() {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.keepAliveTimer) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
    this.connecting = false;
    if (this.upstreamReq) {
      try {
        this.upstreamReq.destroy();
      } catch {
        // ignore
      }
      this.upstreamReq = null;
    }
    if (this.upstreamRes) {
      try {
        this.upstreamRes.destroy();
      } catch {
        // ignore
      }
      this.upstreamRes = null;
    }
    this.flvHeader = null;
    this.scriptTag = null;
    this.avcSeqHeaderTag = null;
    this.parseBuf = Buffer.alloc(0);
  }

  startUpstream() {
    if (this.connecting || this.upstreamReq || this.clients.size === 0) return;
    this.connecting = true;

    try {
      this.anycubicClient.startVideoCapture();
    } catch {
      // ignore if MQTT isn't ready yet
    }

    setTimeout(() => {
      if (this.clients.size === 0) {
        this.connecting = false;
        return;
      }

      const url = `http://${this.anycubicClient.printerIp}:18088/flv`;
      const req = http.get(url, { timeout: 2500 }, (res) => {
        this.connecting = false;
        if (res.statusCode !== 200) {
          res.resume();
          this.handleUpstreamFailure();
          return;
        }

        req.setTimeout(12000);
        this.upstreamRes = res;
        this.retryCount = 0;
        if (this.keepAliveTimer) clearInterval(this.keepAliveTimer);
        this.keepAliveTimer = setInterval(() => {
          try {
            this.anycubicClient.startVideoCapture();
          } catch {
            // ignore
          }
        }, 45000);

        res.on('data', (chunk) => {
          this.handleUpstreamData(chunk);
        });

        res.on('end', () => {
          this.handleUpstreamClosed();
        });

        res.on('error', () => {
          this.handleUpstreamFailure();
        });
      });

      this.upstreamReq = req;

      req.on('timeout', () => {
        req.destroy(new Error('Camera stream timeout'));
      });

      req.on('error', () => {
        this.connecting = false;
        this.handleUpstreamFailure();
      });
    }, 250);
  }

  handleUpstreamClosed() {
    if (this.keepAliveTimer) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
    this.upstreamReq = null;
    this.upstreamRes = null;
    this.flvHeader = null;
    this.scriptTag = null;
    this.avcSeqHeaderTag = null;
    this.parseBuf = Buffer.alloc(0);

    if (this.clients.size > 0) {
      this.scheduleRetry();
    }
  }

  handleUpstreamFailure() {
    this.stopUpstream();
    if (this.clients.size > 0) {
      if (this.retryCount < 6) {
        this.retryCount += 1;
        this.scheduleRetry();
      } else {
        for (const client of Array.from(this.clients)) {
          try {
            client.res.end();
          } catch {
            // ignore
          }
        }
        this.clients.clear();
      }
    }
  }

  scheduleRetry() {
    if (this.retryTimer || this.clients.size === 0) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.startUpstream();
    }, 600);
  }

  handleUpstreamData(chunk) {
    this.parseBuf = Buffer.concat([this.parseBuf, chunk]);
    if (this.parseBuf.length > MAX_PARSE_BUF_BYTES) {
      this.handleUpstreamFailure();
      return;
    }

    if (!this.flvHeader) {
      if (this.parseBuf.length < 13) return;
      if (this.parseBuf.subarray(0, 3).toString('ascii') !== 'FLV') {
        this.handleUpstreamFailure();
        return;
      }
      this.flvHeader = Buffer.from(this.parseBuf.subarray(0, 13));
      this.parseBuf = this.parseBuf.subarray(13);

      for (const client of Array.from(this.clients)) {
        if (!client.sentHeader) {
          this.safeWrite(client, this.flvHeader);
          client.sentHeader = true;
        }
      }
    }

    while (this.parseBuf.length >= 15) {
      const tagType = this.parseBuf[0];
      const dataSize =
        (this.parseBuf[1] << 16) | (this.parseBuf[2] << 8) | this.parseBuf[3];
      if (dataSize > MAX_TAG_DATA_BYTES) {
        this.handleUpstreamFailure();
        return;
      }
      const totalTagLen = 11 + dataSize + 4;

      if (this.parseBuf.length < totalTagLen) {
        break;
      }

      const tag = Buffer.from(this.parseBuf.subarray(0, totalTagLen));
      this.parseBuf =
        this.parseBuf.length === totalTagLen
          ? Buffer.alloc(0)
          : this.parseBuf.subarray(totalTagLen);

      if (tagType === 18) {
        this.scriptTag = tag;
      }

      const isVideo = tagType === 9;
      const frameType = isVideo ? (tag[11] >> 4) & 0x0f : 0;
      const codecId = isVideo ? tag[11] & 0x0f : 0;
      const avcPacketType = isVideo && codecId === 7 ? tag[12] : -1;

      if (isVideo && avcPacketType === 0) {
        this.avcSeqHeaderTag = tag;
      }

      const isConfigTag = tagType === 18 || (isVideo && avcPacketType === 0);

      for (const client of Array.from(this.clients)) {
        if (
          !client.res ||
          client.res.destroyed ||
          client.res.writableEnded ||
          client.res.writableLength > CLIENT_HARD_BUFFER_BYTES
        ) {
          this.dropClient(client);
          continue;
        }

        if (!isConfigTag && client.res.writableLength > CLIENT_SOFT_BUFFER_BYTES) {
          client.waitingForKeyframe = true;
          continue;
        }

        if (!client.sentHeader && this.flvHeader) {
          this.safeWrite(client, this.flvHeader);
          if (this.scriptTag && tagType !== 18) this.safeWrite(client, this.scriptTag);
          if (this.avcSeqHeaderTag && !(isVideo && avcPacketType === 0)) {
            this.safeWrite(client, this.avcSeqHeaderTag);
          }
          client.sentHeader = true;
        }

        if (client.waitingForKeyframe) {
          if (tagType === 18 || (isVideo && (frameType === 1 || avcPacketType === 0))) {
            if (isVideo && frameType === 1 && avcPacketType !== 0) {
              client.waitingForKeyframe = false;
            }
            this.safeWrite(client, tag);
          }
        } else {
          this.safeWrite(client, tag);
        }
      }
    }
  }
}

module.exports = { FlvRelay };
