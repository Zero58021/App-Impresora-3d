const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const https = require('node:https');
const { execFile } = require('node:child_process');
const FilamentParser = require('../public/filamentParser');

const PREFERRED_FLASH_MODELS = [
  'gemini-3.8-flash',
  'gemini-flash-latest',
  'gemini-2.5-flash'
];

const LITE_FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest'
];

const EXTRACTION_PROMPT = [
  'Analiza esta imagen (captura de pedido de tienda 3D como Winkle, Amazon, AliExpress, Sunlu, Bambu Lab, o foto de bobinas/cajas de filamento).',
  'Extrae TODAS las bobinas de filamento de impresora 3D que aparezcan.',
  'Devuelve ÚNICAMENTE un JSON válido con esta estructura exacta:',
  '{',
  '  "spools": [',
  '    {',
  '      "name": "Nombre limpio en español (sin códigos numéricos de tienda, sin peso, sin diámetro, sin × 1)",',
  '      "material": "PLA | PLA+ | PETG | TPU | ABS | ASA | Otro",',
  '      "colorName": "Nombre limpio del color en español (sin números iniciales de catálogo)",',
  '      "colorHex": "#rrggbb",',
  '      "gramsInitial": 1000,',
  '      "quantity": 1,',
  '      "notes": "Acabado o detalles si aplica (ej. Satinado, Glitter, Tricolor (Verde, Morado y Azul), Arcoiris Dark)"',
  '    }',
  '  ]',
  '}',
  '',
  'Reglas IMPORTANTES:',
  '1. IGNORA líneas de cabecera/totales (PRODUCTO, TOTAL, Envío) y líneas genéricas de regalo/paquete sin material ni color como "Bobina × 1000 g × 1 — 0,00 €" o "Bobina × 300 g × 1 — 0,00 €".',
  '2. SÍ INCLUYE bobinas de regalo que especifiquen material y color, por ejemplo "Bobina PLA+ Blanco 1000 g 1.75 mm × 1 — 0,00 €".',
  '3. Quita los códigos numéricos delante del color (ej. "14 AMARILLO FLÚOR" -> colorName: "Amarillo Flúor", "61 PIEL" -> "Piel", "07 GRIS" -> "Gris", "82 MARRÓN CHOCOLATE" -> "Marrón Chocolate").',
  '4. Respeta el peso exacto de cada bobina (800 g -> 800, 850 g -> 850, 1000 g / 1 kg -> 1000). Si no se indica, usa 1000.',
  '5. Respeta la cantidad exacta en "quantity" (ej. "PLA+ × 2" -> quantity: 2).'
].join('\n');

function httpsJsonRequest(urlStr, method, bodyObj, timeoutMs) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : null;
    const headers = {
      Accept: 'application/json'
    };
    if (bodyStr !== null) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(bodyStr, 'utf8');
    }

    const req = https.request(
      {
        hostname: url.hostname,
        port: url.port || 443,
        path: url.pathname + url.search,
        method,
        headers
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let parsed = null;
          try {
            parsed = raw ? JSON.parse(raw) : {};
          } catch {
            parsed = { rawText: raw };
          }
          resolve({ status: res.statusCode || 0, data: parsed, raw });
        });
      }
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error('Tiempo de espera agotado al conectar con Gemini'));
    });

    req.on('error', (err) => {
      reject(err);
    });

    if (bodyStr !== null) {
      req.write(bodyStr, 'utf8');
    }
    req.end();
  });
}

function pickBestFlashModel(modelsList) {
  if (!Array.isArray(modelsList)) return null;
  const usable = modelsList
    .filter((m) => {
      const name = String(m?.name || '').replace(/^models\//, '');
      const methods = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
      if (!methods.includes('generateContent')) return false;
      if (!/flash/i.test(name)) return false;
      if (/(tts|image|audio|embedding|thinking-exp)/i.test(name)) return false;
      return true;
    })
    .map((m) => String(m.name || '').replace(/^models\//, ''));

  if (usable.length === 0) return null;

  for (const preferred of PREFERRED_FLASH_MODELS) {
    if (usable.includes(preferred)) return preferred;
  }
  const nonLite = usable.find((n) => !/lite/i.test(n));
  return nonLite || usable[0];
}

function parseGeminiResponseJson(respData) {
  const candidates = respData?.candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) {
    throw new Error('Gemini no devolvió resultados para esta imagen');
  }
  const parts = candidates[0]?.content?.parts || [];
  const text = parts.map((p) => p?.text || '').join('\n').trim();
  if (!text) {
    throw new Error('Respuesta vacía de Gemini');
  }

  let cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const objMatch = cleaned.match(/\{[\s\S]*\}/);
    const arrMatch = cleaned.match(/\[[\s\S]*\]/);
    if (objMatch) {
      parsed = JSON.parse(objMatch[0]);
    } else if (arrMatch) {
      parsed = JSON.parse(arrMatch[0]);
    } else {
      throw new Error('No se pudo interpretar el JSON devuelto por Gemini');
    }
  }

  if (Array.isArray(parsed)) return parsed;
  if (parsed && Array.isArray(parsed.spools)) return parsed.spools;
  if (parsed && Array.isArray(parsed.filaments)) return parsed.filaments;
  return [];
}

class FilamentPhotoImporter {
  /**
   * Extracts 3D filament spools from order screenshots or photos via Gemini Vision or Windows OCR.
   * @param {string} settingsPath
   */
  constructor(settingsPath) {
    this.settingsPath = settingsPath;
    this.cachedDiscoveredModel = null;
  }

  loadRawSettings() {
    try {
      if (fs.existsSync(this.settingsPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.settingsPath, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          return {
            geminiApiKey: String(parsed.geminiApiKey || '').trim(),
            geminiModel: String(parsed.geminiModel || '').trim()
          };
        }
      }
    } catch {
      // ignore corrupted settings
    }
    return { geminiApiKey: '', geminiModel: '' };
  }

  getActiveKeyAndModel() {
    const saved = this.loadRawSettings();
    const envKey = String(process.env.GEMINI_API_KEY || '').trim();
    return {
      apiKey: saved.geminiApiKey || envKey,
      geminiModel: saved.geminiModel
    };
  }

  getSettingsInfo() {
    const { apiKey, geminiModel } = this.getActiveKeyAndModel();
    const maskedKey = apiKey
      ? (apiKey.length > 8 ? `${apiKey.slice(0, 4)}...${apiKey.slice(-4)}` : '****')
      : '';
    return {
      hasGeminiKey: Boolean(apiKey),
      maskedKey,
      geminiModel
    };
  }

  saveSettings({ geminiApiKey = '', geminiModel = '' } = {}) {
    const cleanKey = String(geminiApiKey || '').trim();
    const cleanModel = String(geminiModel || '').trim();
    const data = {
      geminiApiKey: cleanKey,
      geminiModel: cleanModel
    };
    fs.writeFileSync(this.settingsPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
    this.cachedDiscoveredModel = null;
    return this.getSettingsInfo();
  }

  async verifyGeminiKey(apiKey) {
    const cleanKey = String(apiKey || '').trim();
    if (!cleanKey) {
      throw new Error('Introduce una clave de API de Gemini');
    }
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}`;
    const res = await httpsJsonRequest(url, 'GET', null, 12000);
    if (res.status !== 200) {
      const apiMsg = res.data?.error?.message || `HTTP ${res.status}`;
      throw new Error(`Clave de API de Gemini no válida (${apiMsg})`);
    }
    const best = pickBestFlashModel(res.data?.models);
    if (best) {
      this.cachedDiscoveredModel = best;
    }
    return best || PREFERRED_FLASH_MODELS[0];
  }

  async runGeminiVision(apiKey, savedModel, mimeType, base64Data) {
    const candidates = [];
    const pushUnique = (m) => {
      if (m && !candidates.includes(m)) candidates.push(m);
    };
    pushUnique(savedModel);
    pushUnique(this.cachedDiscoveredModel);
    for (const m of PREFERRED_FLASH_MODELS) pushUnique(m);

    const requestBody = {
      contents: [
        {
          parts: [
            { text: EXTRACTION_PROMPT },
            {
              inline_data: {
                mime_type: mimeType,
                data: base64Data
              }
            }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json'
      }
    };

    let lastError = null;
    let discoveredTried = false;

    for (let i = 0; i < candidates.length; i++) {
      const model = candidates[i];
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await httpsJsonRequest(url, 'POST', requestBody, 45000);

      if (res.status === 200) {
        this.cachedDiscoveredModel = model;
        const rawSpools = parseGeminiResponseJson(res.data);
        const spools = FilamentParser.normalizeAndExpandSpools(rawSpools);
        return { spools, engine: 'gemini', model };
      }

      const apiMsg = res.data?.error?.message || `HTTP ${res.status}`;
      lastError = new Error(`Error Gemini (${model}): ${apiMsg}`);

      if (res.status === 401 || res.status === 403) {
        throw new Error(`Clave de API de Gemini rechazada (${apiMsg})`);
      }

      if ((res.status === 404 || res.status === 400) && !discoveredTried) {
        discoveredTried = true;
        try {
          const discovered = await this.verifyGeminiKey(apiKey);
          pushUnique(discovered);
        } catch {
          // ignore discovery error and keep trying remaining candidates
        }
      }

      if (res.status === 429) {
        for (const lite of LITE_FALLBACK_MODELS) pushUnique(lite);
      }
    }

    throw lastError || new Error('No se pudo analizar la imagen con Gemini');
  }

  runWindowsOcr(buffer, ext = '.png') {
    return new Promise((resolve) => {
      if (process.platform !== 'win32') {
        resolve('');
        return;
      }

      const tempFile = path.join(os.tmpdir(), `kobra-ocr-${crypto.randomUUID()}${ext}`);
      try {
        fs.writeFileSync(tempFile, buffer);
      } catch {
        resolve('');
        return;
      }

      const escapedPath = tempFile.replace(/'/g, "''");
      const psScript = [
        '$ErrorActionPreference = "Stop"',
        'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
        'Add-Type -AssemblyName System.Drawing',
        '$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]',
        '$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]',
        '$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq "AsTask" -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq "IAsyncOperation`1" })[0]',
        'function Await($WinRtTask, $ResultType) {',
        '  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)',
        '  $netTask = $asTask.Invoke($null, @($WinRtTask))',
        '  $netTask.Wait(-1) | Out-Null',
        '  $netTask.Result',
        '}',
        `$src = [System.Drawing.Bitmap]::FromFile('${escapedPath}')`,
        '$scale = if ($src.Width -lt 1000) { 2 } else { 1 }',
        '$up = New-Object System.Drawing.Bitmap(($src.Width * $scale), ($src.Height * $scale), [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)',
        '$g = [System.Drawing.Graphics]::FromImage($up)',
        '$g.Clear([System.Drawing.Color]::White)',
        '$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic',
        '$g.DrawImage($src, 0, 0, $up.Width, $up.Height)',
        '$g.Dispose()',
        '$ms = New-Object System.IO.MemoryStream',
        '$up.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)',
        '$ms.Position = 0',
        '$ras = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($ms)',
        '$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])',
        '$bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])',
        '$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()',
        'if ($engine) {',
        '  $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])',
        '  foreach ($line in $result.Lines) { Write-Output $line.Text }',
        '}',
        '$ms.Dispose(); $up.Dispose(); $src.Dispose()'
      ].join('\n');

      const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
        { timeout: 15000, maxBuffer: 1024 * 1024 },
        (err, stdout) => {
          try {
            if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
          } catch {
            // ignore cleanup error
          }
          if (err) {
            resolve('');
            return;
          }
          resolve(String(stdout || ''));
        }
      );
    });
  }

  async extractSpoolsFromImage({ imageDataUrl } = {}) {
    const raw = String(imageDataUrl || '').trim();
    const match = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]+)$/);
    if (!match) {
      throw new Error('Imagen no válida. Sube un archivo PNG, JPG o WebP.');
    }

    const mimeType = match[1].toLowerCase();
    const base64Data = match[2].replace(/\s+/g, '');
    if (!base64Data) {
      throw new Error('La imagen está vacía.');
    }

    const { apiKey, geminiModel } = this.getActiveKeyAndModel();

    if (apiKey) {
      try {
        const res = await this.runGeminiVision(apiKey, geminiModel, mimeType, base64Data);
        if (res.spools.length === 0) {
          throw new Error('No se detectó ninguna bobina de filamento en esta imagen');
        }
        return res;
      } catch (err) {
        // Only fall back to local Windows OCR on network/transport error, not auth or empty detection
        const msg = String(err.message || '');
        const isAuthOrEmpty = /rechazada|no válida|ninguna bobina/i.test(msg);
        if (isAuthOrEmpty) {
          throw err;
        }
        const buf = Buffer.from(base64Data, 'base64');
        const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? '.jpg' : '.png';
        const ocrText = await this.runWindowsOcr(buf, ext);
        const ocrSpools = FilamentParser.parseFilamentOrderText(ocrText);
        if (ocrSpools.length > 0) {
          return { spools: ocrSpools, engine: 'windows-ocr', model: null };
        }
        throw err;
      }
    }

    // No Gemini API key configured -> try Windows native OCR fallback
    const buf = Buffer.from(base64Data, 'base64');
    const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? '.jpg' : '.png';
    const ocrText = await this.runWindowsOcr(buf, ext);
    const spools = FilamentParser.parseFilamentOrderText(ocrText);
    if (spools.length > 0) {
      return { spools, engine: 'windows-ocr', model: null };
    }

    const err = new Error('Configura tu clave gratuita de Gemini Vision para leer capturas de pedidos automáticamente.');
    err.code = 'NO_GEMINI_KEY';
    throw err;
  }
}

module.exports = { FilamentPhotoImporter };
