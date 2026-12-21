const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const VALID_SLOTS = new Set(['main', '1', '2', '3', '4']);
const SLOT_ORDER = { main: 0, '1': 1, '2': 2, '3': 3, '4': 4 };

function normalizeHex(hex) {
  const s = String(hex || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^[0-9a-fA-F]{6}$/.test(s)) return `#${s.toLowerCase()}`;
  return '#38bdf8';
}

function normalizeSlot(inPrinter, slot) {
  if (!inPrinter) return null;
  const s = String(slot || 'main').trim();
  return VALID_SLOTS.has(s) ? s : 'main';
}

class FilamentStore extends EventEmitter {
  /**
   * Persistent JSON store for 3D printer filament spools.
   * @param {string} [filePath]
   */
  constructor(filePath) {
    super();
    this.filePath = filePath || path.join(__dirname, '..', 'filaments.json');
    this.items = this.load();
  }

  load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (Array.isArray(parsed)) {
          return parsed;
        }
      }
    } catch {
      // ignore corrupted file and start empty
    }
    return [];
  }

  save() {
    fs.writeFileSync(this.filePath, JSON.stringify(this.items, null, 2) + '\n', 'utf8');
  }

  list() {
    return [...this.items]
      .sort((a, b) => {
        if (a.inPrinter !== b.inPrinter) return a.inPrinter ? -1 : 1;
        if (a.inPrinter && b.inPrinter) {
          const sa = SLOT_ORDER[a.slot] ?? 99;
          const sb = SLOT_ORDER[b.slot] ?? 99;
          if (sa !== sb) return sa - sb;
        }
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      })
      .map((item) => ({ ...item }));
  }

  clearSlotOccupant(slot, exceptId = null) {
    if (!slot) return;
    for (const item of this.items) {
      if (item.id !== exceptId && item.inPrinter && item.slot === slot) {
        item.inPrinter = false;
        item.slot = null;
        item.updatedAt = Date.now();
      }
    }
  }

  create(data = {}) {
    const name = String(data.name || '').trim();
    if (!name) {
      throw new Error('El nombre del filamento es obligatorio');
    }

    const gramsInitial = Math.max(1, Math.round(Number(data.gramsInitial ?? 1000) || 1000));
    const gramsRemainingRaw = data.gramsRemaining !== undefined ? Number(data.gramsRemaining) : gramsInitial;
    const gramsRemaining = Math.max(0, Math.round(Number.isFinite(gramsRemainingRaw) ? gramsRemainingRaw : gramsInitial));
    const inPrinter = Boolean(data.inPrinter);
    const slot = normalizeSlot(inPrinter, data.slot);

    const item = {
      id: crypto.randomUUID(),
      name,
      material: String(data.material || 'PLA').trim() || 'PLA',
      colorHex: normalizeHex(data.colorHex),
      colorName: String(data.colorName || '').trim(),
      gramsRemaining,
      gramsInitial,
      inPrinter,
      slot,
      notes: String(data.notes || '').trim(),
      updatedAt: Date.now()
    };

    if (item.inPrinter && item.slot) {
      this.clearSlotOccupant(item.slot, item.id);
    }

    this.items.push(item);
    this.save();
    this.emit('change', this.list());
    return { ...item };
  }

  createMany(itemsList = []) {
    if (!Array.isArray(itemsList) || itemsList.length === 0) {
      return [];
    }

    const baseNow = Date.now();
    const validInputs = itemsList.filter((d) => d && String(d.name || '').trim());
    const created = [];

    validInputs.forEach((data, idx) => {
      const name = String(data.name || '').trim();
      const gramsInitial = Math.max(1, Math.round(Number(data.gramsInitial ?? 1000) || 1000));
      const gramsRemainingRaw = data.gramsRemaining !== undefined ? Number(data.gramsRemaining) : gramsInitial;
      const gramsRemaining = Math.max(0, Math.round(Number.isFinite(gramsRemainingRaw) ? gramsRemainingRaw : gramsInitial));
      const inPrinter = Boolean(data.inPrinter);
      const slot = normalizeSlot(inPrinter, data.slot);

      const item = {
        id: crypto.randomUUID(),
        name,
        material: String(data.material || 'PLA').trim() || 'PLA',
        colorHex: normalizeHex(data.colorHex),
        colorName: String(data.colorName || '').trim(),
        gramsRemaining,
        gramsInitial,
        inPrinter,
        slot,
        notes: String(data.notes || '').trim(),
        updatedAt: baseNow + (validInputs.length - idx)
      };

      if (item.inPrinter && item.slot) {
        this.clearSlotOccupant(item.slot, item.id);
      }

      this.items.push(item);
      created.push({ ...item });
    });

    if (created.length > 0) {
      this.save();
      this.emit('change', this.list());
    }

    return created;
  }

  removeMany(ids = []) {
    if (!Array.isArray(ids) || ids.length === 0) {
      return 0;
    }
    const idSet = new Set(ids.map((x) => String(x || '').trim()).filter(Boolean));
    if (idSet.size === 0) return 0;

    const before = this.items.length;
    this.items = this.items.filter((x) => !idSet.has(x.id));
    const removed = before - this.items.length;

    if (removed > 0) {
      this.save();
      this.emit('change', this.list());
    }
    return removed;
  }

  update(id, patch = {}) {
    const idx = this.items.findIndex((x) => x.id === id);
    if (idx === -1) {
      throw new Error('Bobina no encontrada');
    }
    const item = this.items[idx];

    if (patch.name !== undefined) {
      const name = String(patch.name).trim();
      if (!name) throw new Error('El nombre del filamento es obligatorio');
      item.name = name;
    }
    if (patch.material !== undefined) {
      item.material = String(patch.material || 'PLA').trim() || 'PLA';
    }
    if (patch.colorHex !== undefined) {
      item.colorHex = normalizeHex(patch.colorHex);
    }
    if (patch.colorName !== undefined) {
      item.colorName = String(patch.colorName).trim();
    }
    if (patch.gramsInitial !== undefined) {
      const gi = Number(patch.gramsInitial);
      if (Number.isFinite(gi) && gi >= 1) {
        item.gramsInitial = Math.round(gi);
      }
    }
    if (patch.gramsRemaining !== undefined) {
      const gr = Number(patch.gramsRemaining);
      if (Number.isFinite(gr)) {
        item.gramsRemaining = Math.max(0, Math.round(gr));
      }
    }
    if (patch.deltaGrams !== undefined) {
      const delta = Number(patch.deltaGrams);
      if (Number.isFinite(delta)) {
        item.gramsRemaining = Math.max(0, Math.round(item.gramsRemaining + delta));
      }
    }
    if (patch.notes !== undefined) {
      item.notes = String(patch.notes).trim();
    }

    if (patch.inPrinter !== undefined || patch.slot !== undefined) {
      const nextInPrinter = patch.inPrinter !== undefined ? Boolean(patch.inPrinter) : item.inPrinter;
      const nextSlot = normalizeSlot(nextInPrinter, patch.slot !== undefined ? patch.slot : item.slot);
      item.inPrinter = nextInPrinter;
      item.slot = nextSlot;
      if (item.inPrinter && item.slot) {
        this.clearSlotOccupant(item.slot, item.id);
      }
    }

    item.updatedAt = Date.now();
    this.save();
    this.emit('change', this.list());
    return { ...item };
  }

  remove(id) {
    const idx = this.items.findIndex((x) => x.id === id);
    if (idx === -1) {
      throw new Error('Bobina no encontrada');
    }
    this.items.splice(idx, 1);
    this.save();
    this.emit('change', this.list());
  }
}

module.exports = { FilamentStore };
