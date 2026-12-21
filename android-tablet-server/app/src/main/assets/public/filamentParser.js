(function (globalScope) {
  'use strict';

  function stripAccents(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  // Ordered longest-phrase-first when matching, so "marron chocolate" beats "marron"
  const COLOR_CATALOG = [
    { keys: ['marron chocolate', 'chocolate'], hex: '#5c3a21' },
    { keys: ['amarillo fluor', 'amarillo neon', 'fluor amarillo'], hex: '#d9f900' },
    { keys: ['verde fluor', 'verde lima', 'verde neon', 'lima'], hex: '#84cc16' },
    { keys: ['verde oliva', 'verde militar', 'oliva', 'olive'], hex: '#4d7c0f' },
    { keys: ['verde menta', 'menta', 'mint'], hex: '#2dd4bf' },
    { keys: ['azul marino', 'navy'], hex: '#1e3a8a' },
    { keys: ['azul claro', 'azul cielo', 'celeste', 'sky blue', 'sky'], hex: '#38bdf8' },
    { keys: ['tricolor oceano', 'oceano', 'ocean', 'cian', 'cyan'], hex: '#0ea5e9' },
    { keys: ['arcoiris', 'arco iris', 'rainbow', 'multicolor', 'tricolor', 'bicolor'], hex: '#6366f1' },
    { keys: ['amarillo', 'yellow'], hex: '#eab308' },
    { keys: ['naranja', 'mandarina', 'orange'], hex: '#f97316' },
    { keys: ['carmesi', 'crimson', 'burdeos', 'granate', 'rojo', 'red'], hex: '#ef4444' },
    { keys: ['fucsia', 'fuchsia', 'magenta'], hex: '#d946ef' },
    { keys: ['rosa', 'pink', 'sakura'], hex: '#ec4899' },
    { keys: ['piel', 'carne', 'beige', 'arena', 'crema', 'skin', 'peach', 'sand'], hex: '#f2c6a0' },
    { keys: ['dorado', 'oro', 'gold'], hex: '#d4af37' },
    { keys: ['bronce', 'cobre', 'bronze', 'copper'], hex: '#c2410c' },
    { keys: ['marron', 'madera', 'cafe', 'roble', 'nogal', 'brown', 'wood', 'coffee'], hex: '#92400e' },
    { keys: ['blanco', 'marfil', 'hueso', 'white', 'ivory', 'bone'], hex: '#f8fafc' },
    { keys: ['negro', 'carbon', 'antracita', 'black', 'charcoal'], hex: '#1e293b' },
    { keys: ['plata', 'plateado', 'silver'], hex: '#cbd5e1' },
    { keys: ['gris', 'ceniza', 'gray', 'grey', 'ash'], hex: '#64748b' },
    { keys: ['verde', 'green'], hex: '#22c55e' },
    { keys: ['turquesa', 'aguamarina', 'turquoise', 'teal'], hex: '#14b8a6' },
    { keys: ['azul', 'blue'], hex: '#2563eb' },
    { keys: ['morado', 'violeta', 'purpura', 'lila', 'lavanda', 'purple', 'violet'], hex: '#8b5cf6' },
    { keys: ['transparente', 'translucido', 'cristal', 'natural', 'clear'], hex: '#e2e8f0' }
  ];

  const BLUE_KEYS = ['azul', 'blue', 'oceano', 'ocean', 'cian', 'cyan', 'celeste', 'turquesa', 'teal', 'navy'];
  const LOWER_WORDS = new Set(['de', 'del', 'la', 'el', 'y', 'con', 'en']);

  function toTitleCaseEs(str) {
    const words = String(str || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    return words
      .map((word, idx) => {
        if (/^(PLA\+?$|PETG|TPU|TPE|ABS|ASA|PA|PC|PVA|CF|UV|RGB|DARK)$/i.test(word)) {
          if (/^dark$/i.test(word)) return 'Dark';
          return word.toUpperCase();
        }
        const lower = word.toLowerCase();
        if (idx > 0 && LOWER_WORDS.has(lower)) {
          return lower;
        }
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      })
      .join(' ');
  }

  function cleanColorName(raw) {
    let s = String(raw || '').trim();
    if (!s) return '';
    s = s.replace(/^color\s*:\s*/i, '').trim();
    // Strip leading store catalog code e.g. "14 AMARILLO FLÚOR", "07 - GRIS", "#12 Rojo"
    s = s.replace(/^#?\d{1,4}\s*[-–:.]?\s*/i, '').trim();
    // Strip trailing weight/diameter/qty artifacts if they slipped in
    s = s.replace(/[,\s]+\d+(?:[.,]\d+)?\s*(?:g|gr|gramos|kg|mm)\b.*$/i, '').trim();
    s = s.replace(/\s*[×x]\s*\d+\s*$/i, '').trim();
    if (!s) return '';

    const hasLower = /[a-záéíóúüñ]/.test(s);
    const hasUpper = /[A-ZÁÉÍÓÚÜÑ]/.test(s);
    if (!hasLower && hasUpper) {
      return toTitleCaseEs(s);
    }
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function findCatalogColor(text) {
    const norm = stripAccents(text).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!norm) return null;
    for (const entry of COLOR_CATALOG) {
      for (const key of entry.keys) {
        const re = new RegExp(`(^|\\s)${key.replace(/\s+/g, '\\s+')}(\\s|$)`, 'i');
        if (re.test(norm)) {
          return { hex: entry.hex, matchedKey: key };
        }
      }
    }
    return null;
  }

  function isValidHex(hex) {
    return /^#?[0-9a-fA-F]{6}$/.test(String(hex || '').trim());
  }

  function normalizeHex(hex) {
    const s = String(hex || '').trim();
    if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
    if (/^[0-9a-fA-F]{6}$/.test(s)) return `#${s.toLowerCase()}`;
    return '#38bdf8';
  }

  function resolveColorHex(colorName, suggestedHex, fallbackText) {
    const hasSuggested = isValidHex(suggestedHex);
    const cleanSuggested = hasSuggested ? normalizeHex(suggestedHex) : null;
    const match = findCatalogColor(`${colorName || ''} ${fallbackText || ''}`);

    if (match) {
      const normColor = stripAccents(`${colorName || ''} ${fallbackText || ''}`).toLowerCase();
      const isBlueName = BLUE_KEYS.some((k) => normColor.includes(k));
      if (!cleanSuggested || (cleanSuggested === '#38bdf8' && !isBlueName)) {
        return match.hex;
      }
      // Prefer exact catalog color for named standard filament colors unless model gave a plausible custom shade
      if (cleanSuggested === '#000000' && match.hex !== '#1e293b') {
        return match.hex;
      }
      return cleanSuggested;
    }

    return cleanSuggested || '#38bdf8';
  }

  function normalizeMaterial(rawMaterial, contextText) {
    const combined = `${rawMaterial || ''} ${contextText || ''}`.trim();
    if (/(?:\bpla\s*\+(?!\w)|\bpla\s*plus\b|\bpla\s*pro\b|\bhyper\s*pla\b|\bpla\s*hs\+?(?!\w)|\bpla\s*high\s*speed\+?(?!\w))/i.test(combined)) {
      return 'PLA+';
    }
    if (/\bpetg\b/i.test(combined)) return 'PETG';
    if (/\b(tpu|tpe)\b/i.test(combined)) return 'TPU';
    if (/\babs\b/i.test(combined)) return 'ABS';
    if (/\basa\b/i.test(combined)) return 'ASA';
    if (/\bpla\b/i.test(combined)) return 'PLA';
    if (/\b(pa|nylon|pc|pva|hips|pet-cf|pa-cf)\b/i.test(combined)) return 'Otro';

    const raw = String(rawMaterial || '').trim().toUpperCase();
    if (['PLA', 'PLA+', 'PETG', 'TPU', 'ABS', 'ASA', 'OTRO'].includes(raw)) {
      return raw === 'OTRO' ? 'Otro' : raw;
    }
    return 'PLA';
  }

  function hasExplicitMaterial(text) {
    return /\b(pla\+?|pla\s*plus|pla\s*pro|petg|tpu|tpe|abs|asa|nylon|pa-cf|pva|hips)\b/i.test(String(text || ''));
  }

  function isGenericPlaceholderSpool(rawItem) {
    if (!rawItem || typeof rawItem !== 'object') return true;
    if (rawItem.isFilament === false) return true;

    const name = String(rawItem.name || '').trim();
    const colorName = String(rawItem.colorName || '').trim();
    const materialRaw = String(rawItem.material || '').trim();
    const notes = String(rawItem.notes || '').trim();
    const combined = `${name} ${colorName} ${materialRaw} ${notes}`.trim();
    const norm = stripAccents(combined).toLowerCase();

    if (!norm) return true;

    // Order table headers, totals, shipping
    if (/^(producto|total|subtotal|envio|gastos de envio|iva|impuestos|descuento|resumen|pedido)$/i.test(norm)) {
      return true;
    }

    // Non-filament hardware/accessories unless explicitly labeled as filament
    if (
      !hasExplicitMaterial(combined) &&
      /\b(boquilla|nozzle|cama|build\s*plate|pei|impresora|secador|dryer|caja|kit\s+herramienta|lubricante|grasa|cortador|espátula|espatula)\b/i.test(norm)
    ) {
      return true;
    }

    // Generic empty/bundle spool lines like "Bobina × 1000 g × 1", "Bobina × 300 g × 1", "Empty Spool"
    const cleanNameNoWeights = stripAccents(name)
      .toLowerCase()
      .replace(/\b\d+(?:[.,]\d+)?\s*(?:g|gr|gramos|kg|mm)\b/gi, ' ')
      .replace(/[×x]\s*\d+/gi, ' ')
      .replace(/\d+[.,]\d+\s*€/g, ' ')
      .replace(/(?:^|\s)[×x](?=\s|$)/gi, ' ')
      .replace(/[^a-z\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (
      /^(bobina|bobinas|spool|spools|empty spool|reusable spool|carrete|carrete vacio|regalo|muestra)$/i.test(cleanNameNoWeights) &&
      !hasExplicitMaterial(`${name} ${notes}`) &&
      !cleanColorName(colorName)
    ) {
      return true;
    }

    return false;
  }

  function parseGrams(val, fallback) {
    if (typeof val === 'number' && Number.isFinite(val)) {
      if (val > 0 && val <= 10) return Math.round(val * 1000);
      if (val >= 50 && val <= 10000) return Math.round(val);
    }
    const str = String(val || '').trim();
    if (str) {
      const kgMatch = str.match(/(\d+(?:[.,]\d+)?)\s*kg\b/i);
      if (kgMatch) {
        const g = Math.round(parseFloat(kgMatch[1].replace(',', '.')) * 1000);
        if (g >= 50 && g <= 10000) return g;
      }
      const gMatch = str.match(/(\d+(?:[.,]\d+)?)\s*(?:g|gr|gramos)\b/i);
      if (gMatch) {
        const g = Math.round(parseFloat(gMatch[1].replace(',', '.')));
        if (g >= 50 && g <= 10000) return g;
      }
      const numOnly = Number(str.replace(',', '.'));
      if (Number.isFinite(numOnly) && numOnly >= 50 && numOnly <= 10000) {
        return Math.round(numOnly);
      }
    }
    return fallback;
  }

  function extractFinishLabel(text) {
    const finishes = [];
    if (/\bsatinado\b/i.test(text)) finishes.push('Satinado');
    if (/\bglitter\b/i.test(text)) finishes.push('Glitter');
    if (/\b(silk|seda)\b/i.test(text)) finishes.push('Silk');
    if (/\b(mate|matte)\b/i.test(text)) finishes.push('Mate');
    if (/\btricolor\b/i.test(text)) finishes.push('Tricolor');
    if (/\b(arcoiris|arco\s*iris|rainbow)\b/i.test(text)) finishes.push('Arcoiris');
    if (/\b(high\s*speed|rapido|rapid|hyper)\b/i.test(text)) finishes.push('High Speed');
    if (/\b(madera|wood)\b/i.test(text)) finishes.push('Madera');
    if (/\b(cf|carbon\s*fiber|fibra\s*de\s*carbono)\b/i.test(text)) finishes.push('CF');
    return finishes.join(' ');
  }

  function buildDisplayName(rawName, material, colorName, finish) {
    let name = String(rawName || '').trim();
    // Clean order table clutter
    name = name
      .replace(/^filamento\s+/i, '')
      .replace(/^bobina\s+/i, '')
      .replace(/\s*[×x]\s*\d+\s*$/i, '')
      .replace(/\b\d+(?:[.,]\d+)?\s*(?:g|gr|gramos|kg)\b/gi, '')
      .replace(/\b1[.,]75\s*mm\b/gi, '')
      .replace(/\b2[.,]85\s*mm\b/gi, '')
      .replace(/\b\d{1,4}\s*[-–:.]?\s*(?=[A-ZÁÉÍÓÚÜÑ])/g, '')
      .replace(/\([^)]*\)/g, '')
      .replace(/\s*[-–,]+\s*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (name) {
      // Title-case any ALL-CAPS words >= 2 chars (except material/short acronyms)
      name = name
        .split(/\s+/)
        .map((w, idx) => {
          if (/^(PLA\+?$|PETG|TPU|TPE|ABS|ASA|PA|PC|PVA|CF|UV|RGB)$/i.test(w)) {
            return w.toUpperCase();
          }
          if (!/[a-záéíóúüñ]/.test(w) && /[A-ZÁÉÍÓÚÜÑ]{2,}/.test(w)) {
            return toTitleCaseEs(w);
          }
          return idx === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w;
        })
        .join(' ');
      // Deduplicate consecutive identical words (e.g. "PLA Tricolor Tricolor Océano" -> "PLA Tricolor Océano")
      name = name.replace(/\b([A-Za-zÁÉÍÓÚÜÑáéíóúüñ+]+)\s+\1\b/gi, '$1').trim();
    }

    if (!name || /^(PLA\+?$|PETG|TPU|ABS|ASA)$/i.test(name)) {
      const parts = [material];
      if (finish && !name.toLowerCase().includes(finish.toLowerCase())) {
        parts.push(finish);
      }
      if (colorName) {
        parts.push(colorName);
      }
      return parts.filter(Boolean).join(' ').trim();
    }

    if (colorName && !stripAccents(name).toLowerCase().includes(stripAccents(colorName).toLowerCase())) {
      name = `${name} ${colorName}`;
    }

    return name.replace(/\s+/g, ' ').trim();
  }

  function normalizeAndExpandSpools(rawItems) {
    if (!Array.isArray(rawItems)) return [];
    const result = [];

    for (const raw of rawItems) {
      if (isGenericPlaceholderSpool(raw)) continue;

      const rawName = String(raw.name || '').trim();
      const rawNotes = String(raw.notes || '').trim();
      const context = `${rawName} ${raw.material || ''} ${raw.colorName || ''} ${rawNotes}`;

      const material = normalizeMaterial(raw.material, context);
      let colorName = cleanColorName(raw.colorName);
      if (!colorName) {
        const catalogHit = findCatalogColor(`${rawName} ${rawNotes}`);
        if (catalogHit) {
          colorName = toTitleCaseEs(catalogHit.matchedKey);
        }
      }

      const colorHex = resolveColorHex(colorName, raw.colorHex, `${rawName} ${rawNotes}`);
      const gramsInitial = parseGrams(raw.gramsInitial ?? raw.grams ?? raw.weight, 1000);
      const gramsRemaining = raw.gramsRemaining !== undefined && raw.gramsRemaining !== null
        ? Math.max(0, Math.min(10000, parseGrams(raw.gramsRemaining, gramsInitial)))
        : gramsInitial;

      const finish = extractFinishLabel(`${rawName} ${rawNotes}`);
      const name = buildDisplayName(rawName, material, colorName, finish);
      if (!name) continue;

      let notes = rawNotes;
      if (!notes && finish) {
        notes = finish;
      }

      const qtyRaw = Number(raw.quantity ?? 1);
      const quantity = Number.isFinite(qtyRaw) ? Math.max(1, Math.min(25, Math.round(qtyRaw))) : 1;

      for (let i = 0; i < quantity; i++) {
        result.push({
          name,
          material,
          colorHex,
          colorName,
          gramsInitial,
          gramsRemaining,
          inPrinter: false,
          slot: null,
          notes
        });
      }
    }

    return result;
  }

  function extractQuantityFromLine(line) {
    const m = String(line || '').match(/(?:[×x]\s*(\d+)|(\d+)\s*[×x]|qty\s*[:=]?\s*(\d+)|cantidad\s*[:=]?\s*(\d+)\s*(?:uds?|unidades)?)\s*$/i);
    if (!m) return 1;
    const n = Number(m[1] || m[2] || m[3] || m[4] || 1);
    return Number.isFinite(n) && n >= 1 && n <= 25 ? n : 1;
  }

  function parseFilamentOrderText(text) {
    const lines = String(text || '')
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    if (lines.length === 0) return [];

    const candidates = [];
    let current = null;

    function flushCurrent() {
      if (current) {
        candidates.push(current);
        current = null;
      }
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // Skip standalone price/header lines
      if (/^(producto|total|subtotal|env[ií]o|precio|cantidad)$/i.test(line)) continue;
      if (/^\d+[.,]\d{2}\s*[€$£]?$/.test(line)) continue;

      // Attribute lines inside a multi-line product block (Winkle / WooCommerce style)
      const colorAttr = line.match(/^color\s*:\s*(.+)$/i);
      if (colorAttr && current) {
        current.colorName = cleanColorName(colorAttr[1]);
        continue;
      }

      const qtyAttr = line.match(/^(?:cantidad|peso|weight)\s*:\s*(.+)$/i);
      if (qtyAttr && current) {
        const g = parseGrams(qtyAttr[1], 0);
        if (g > 0) current.gramsInitial = g;
        continue;
      }

      if (/^(?:di[aá]metro|diameter)\s*:/i.test(line)) {
        continue;
      }

      // Standalone quantity line like "× 1" or "x 2" right after a wrapped product title
      const standAloneQty = line.match(/^[×x]\s*(\d+)\s*$/i);
      if (standAloneQty && current) {
        current.quantity = Math.max(1, Math.min(25, Number(standAloneQty[1]) || 1));
        continue;
      }

      // Check if line looks like a product/spool line
      const looksLikeSpool =
        hasExplicitMaterial(line) ||
        /\b(filamento|bobina|spool)\b/i.test(line);

      if (looksLikeSpool) {
        flushCurrent();

        const cleanedLine = line.replace(/\s+\d+[.,]\d{2}\s*[€$£]?\s*$/, '').trim();
        const qty = extractQuantityFromLine(cleanedLine);
        const grams = parseGrams(cleanedLine, 1000);
        const material = normalizeMaterial('', cleanedLine);

        // Extract parenthetical note e.g. "(VERDE, MORADO Y AZUL)"
        const parenMatch = cleanedLine.match(/\(([^)]+)\)/);
        const finish = extractFinishLabel(cleanedLine);
        let notes = '';
        if (finish && parenMatch) {
          notes = `${finish} (${toTitleCaseEs(parenMatch[1])})`;
        } else if (finish) {
          notes = finish;
        } else if (parenMatch) {
          notes = toTitleCaseEs(parenMatch[1]);
        }

        // Try extracting color from "- <COLOR>" or catalog code
        let colorName = '';
        const dashMatch = cleanedLine.match(/[-–]\s*([^,×x()]+?)(?:,|\s*\(|\s+\d+\s*(?:g|kg)|[×x]\s*\d+|$)/i);
        if (dashMatch) {
          colorName = cleanColorName(dashMatch[1]);
        }
        if (!colorName) {
          const hit = findCatalogColor(cleanedLine);
          if (hit) colorName = toTitleCaseEs(hit.matchedKey);
        }

        current = {
          name: cleanedLine,
          material,
          colorName,
          gramsInitial: grams,
          quantity: qty,
          notes
        };
        continue;
      }

      // Continuation of previous product title (e.g. "(VERDE, MORADO Y AZUL)")
      if (current && /^\([^)]+\)$/.test(line)) {
        const inner = toTitleCaseEs(line.slice(1, -1));
        current.notes = current.notes ? `${current.notes} (${inner})` : inner;
      }
    }

    flushCurrent();
    return normalizeAndExpandSpools(candidates);
  }

  const FilamentParser = {
    COLOR_CATALOG,
    cleanColorName,
    resolveColorHex,
    normalizeMaterial,
    isGenericPlaceholderSpool,
    normalizeAndExpandSpools,
    parseFilamentOrderText
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = FilamentParser;
  } else {
    globalScope.FilamentParser = FilamentParser;
  }
})(typeof window !== 'undefined' ? window : globalThis);
