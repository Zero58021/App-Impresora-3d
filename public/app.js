(() => {
  const $ = (id) => document.getElementById(id);

  if (new URLSearchParams(window.location.search).get('widget') === '1') {
    document.body.classList.add('widget-mode');
  }

  const PRESET_COLORS = [
    { hex: '#1e293b', name: 'Negro' },
    { hex: '#f8fafc', name: 'Blanco' },
    { hex: '#64748b', name: 'Gris' },
    { hex: '#cbd5e1', name: 'Plata' },
    { hex: '#ef4444', name: 'Rojo' },
    { hex: '#f97316', name: 'Naranja' },
    { hex: '#eab308', name: 'Amarillo' },
    { hex: '#22c55e', name: 'Verde' },
    { hex: '#14b8a6', name: 'Turquesa' },
    { hex: '#38bdf8', name: 'Azul Claro' },
    { hex: '#2563eb', name: 'Azul' },
    { hex: '#8b5cf6', name: 'Morado' },
    { hex: '#ec4899', name: 'Rosa' },
    { hex: '#b45309', name: 'Madera / Marrón' }
  ];

  const SLOT_LABELS = {
    main: 'Bobina Principal',
    '1': 'Ranura 1 (ACE)',
    '2': 'Ranura 2 (ACE)',
    '3': 'Ranura 3 (ACE)',
    '4': 'Ranura 4 (ACE)'
  };

  const els = {
    printerName: $('printerName'),
    fwBadge: $('fwBadge'),
    connDot: $('connDot'),
    connText: $('connText'),
    panelWallClock: $('panelWallClock'),
    btnSoundToggle: $('btnSoundToggle'),
    btnPanelMode: $('btnPanelMode'),
    btnConnectModal: $('btnConnectModal'),
    btnSettingsModal: $('btnSettingsModal'),

    btnTabMonitor: $('btnTabMonitor'),
    btnTabFilaments: $('btnTabFilaments'),
    filamentsCountBadge: $('filamentsCountBadge'),
    monitorView: $('monitorView'),
    filamentsView: $('filamentsView'),

    camStatusPill: $('camStatusPill'),
    btnToggleCamera: $('btnToggleCamera'),
    btnTogglePreview3d: $('btnTogglePreview3d'),
    btnLightToggle: $('btnLightToggle'),
    btnSnapshot: $('btnSnapshot'),
    btnFullscreenCam: $('btnFullscreenCam'),
    viewportWrap: $('viewportWrap'),
    cameraVideo: $('cameraVideo'),
    preview3dBox: $('preview3dBox'),
    preview3dImg: $('preview3dImg'),
    preview3dEmpty: $('preview3dEmpty'),
    camOverlay: $('camOverlay'),
    camOverlayText: $('camOverlayText'),
    btnRetryCam: $('btnRetryCam'),

    stripNozzle: $('stripNozzle'),
    stripBed: $('stripBed'),
    stripFans: $('stripFans'),

    printerAlertBanner: $('printerAlertBanner'),
    alertBannerIcon: $('alertBannerIcon'),
    alertCodeBadge: $('alertCodeBadge'),
    alertTitle: $('alertTitle'),
    alertTimeText: $('alertTimeText'),
    alertHint: $('alertHint'),
    alertRawMsg: $('alertRawMsg'),
    btnAlertResume: $('btnAlertResume'),
    btnAlertDismiss: $('btnAlertDismiss'),

    statusBadge: $('statusBadge'),
    btnTimeModeToggle: $('btnTimeModeToggle'),
    remainTimeBig: $('remainTimeBig'),
    etaText: $('etaText'),
    ringFill: $('ringFill'),
    progressPct: $('progressPct'),
    progressBarFill: $('progressBarFill'),
    layersText: $('layersText'),
    elapsedText: $('elapsedText'),
    filamentUsedText: $('filamentUsedText'),
    jobFilename: $('jobFilename'),
    sliceMeta: $('sliceMeta'),
    activeFilamentsPills: $('activeFilamentsPills'),
    btnDeductUsed: $('btnDeductUsed'),
    btnQuickAssignFilament: $('btnQuickAssignFilament'),
    btnPauseResume: $('btnPauseResume'),
    btnStopPrint: $('btnStopPrint'),
    btnRefresh: $('btnRefresh'),

    nozzleHeatingTag: $('nozzleHeatingTag'),
    nozzleCurr: $('nozzleCurr'),
    nozzleTarget: $('nozzleTarget'),
    nozzleBar: $('nozzleBar'),
    bedHeatingTag: $('bedHeatingTag'),
    bedCurr: $('bedCurr'),
    bedTarget: $('bedTarget'),
    bedBar: $('bedBar'),
    speedModeText: $('speedModeText'),
    fanPart: $('fanPart'),
    fanAux: $('fanAux'),
    fanBox: $('fanBox'),

    statTotalSpools: $('statTotalSpools'),
    statTotalGrams: $('statTotalGrams'),
    statInPrinter: $('statInPrinter'),
    activeSpoolsGrid: $('activeSpoolsGrid'),
    inventoryGrid: $('inventoryGrid'),
    btnNewFilamentTop: $('btnNewFilamentTop'),
    inputFilamentPhoto: $('inputFilamentPhoto'),
    btnImportPhoto: $('btnImportPhoto'),
    btnAiSettings: $('btnAiSettings'),
    aiStatusDot: $('aiStatusDot'),
    aiBtnLabel: $('aiBtnLabel'),
    photoDropZone: $('photoDropZone'),
    photoImportStatus: $('photoImportStatus'),
    photoImportLoading: $('photoImportLoading'),
    photoImportLoadingText: $('photoImportLoadingText'),
    photoImportResult: $('photoImportResult'),
    photoImportResultText: $('photoImportResultText'),
    photoImportChips: $('photoImportChips'),
    btnUndoPhotoImport: $('btnUndoPhotoImport'),
    btnCloseImportStatus: $('btnCloseImportStatus'),
    filamentFilters: $('filamentFilters'),

    modalAiSettings: $('modalAiSettings'),
    aiPendingPhotoNotice: $('aiPendingPhotoNotice'),
    aiKeyCurrentStatus: $('aiKeyCurrentStatus'),
    inputGeminiKey: $('inputGeminiKey'),
    btnToggleGeminiKeyVis: $('btnToggleGeminiKeyVis'),
    btnClearAiKey: $('btnClearAiKey'),
    btnSaveAiKey: $('btnSaveAiKey'),

    modalFilament: $('modalFilament'),
    modalFilamentTitle: $('modalFilamentTitle'),
    filamentForm: $('filamentForm'),
    filId: $('filId'),
    filName: $('filName'),
    filMaterial: $('filMaterial'),
    filColorName: $('filColorName'),
    filColorHex: $('filColorHex'),
    colorSwatches: $('colorSwatches'),
    filGramsRemaining: $('filGramsRemaining'),
    filGramsInitial: $('filGramsInitial'),
    filSlot: $('filSlot'),
    filNotes: $('filNotes'),

    modalSlotPicker: $('modalSlotPicker'),
    slotPickerLabel: $('slotPickerLabel'),

    toast: $('toast'),
    modalStopConfirm: $('modalStopConfirm'),
    stopConfirmFilename: $('stopConfirmFilename'),
    btnCancelStop: $('btnCancelStop'),
    btnConfirmStop: $('btnConfirmStop'),

    modalConnect: $('modalConnect'),
    connectModalTitle: $('connectModalTitle'),
    androidBatteryBox: $('androidBatteryBox'),
    btnRequestBatteryOpt: $('btnRequestBatteryOpt'),
    connectLanHint: $('connectLanHint'),
    qrLanTitle: $('qrLanTitle'),
    qrLanBox: $('qrLanBox'),
    lanUrlText: $('lanUrlText'),
    btnCopyLan: $('btnCopyLan'),
    qrPanelBox: $('qrPanelBox'),
    panelUrlText: $('panelUrlText'),
    btnCopyPanel: $('btnCopyPanel'),
    winFirewallTip: $('winFirewallTip'),
    tailscaleActiveBox: $('tailscaleActiveBox'),
    tailscaleSetupBox: $('tailscaleSetupBox'),
    tailscaleSetupHint: $('tailscaleSetupHint'),
    qrTsBox: $('qrTsBox'),
    tsUrlText: $('tsUrlText'),
    btnCopyTs: $('btnCopyTs'),

    modalSettings: $('modalSettings'),
    inputPrinterIp: $('inputPrinterIp'),
    btnSaveIp: $('btnSaveIp'),
    inputSubnet: $('inputSubnet'),
    btnScanSubnet: $('btnScanSubnet'),
    scanResults: $('scanResults')
  };

  let currentState = null;
  let filaments = [];
  let activeTab = 'monitor';
  let activeFilter = 'all';
  let slotTargetSpoolId = null;
  let lastDeductKey = '';
  let hasGeminiKey = false;
  let photoImportBusy = false;
  let pendingPhotoFiles = [];
  let lastImportedIds = [];
  let tesseractLoadPromise = null;

  let prevStatus = null;
  let prevProgress = 0;
  let lastAlertId = null;
  let initialUiVersion = null;
  let reloadScheduled = false;
  let timeMode = localStorage.getItem('kobra_time_mode') === 'gcode' ? 'gcode' : 'screen';

  let mpegtsPlayer = null;
  let cameraEnabled = true;
  let show3dPreview = false;
  let camRetryTimer = null;
  let camStartupTimer = null;
  let soundEnabled = false;
  let wakeLockSentinel = null;
  let toastTimer = null;
  let sse = null;

  const RING_CIRCUMFERENCE = 2 * Math.PI * 52;

  function showToast(msg, durationMs = 3000) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.hidden = true;
    }, durationMs);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatDuration(minutes) {
    const m = Math.max(0, Math.round(Number(minutes) || 0));
    const h = Math.floor(m / 60);
    const rem = m % 60;
    if (h > 0) return `${h}h ${String(rem).padStart(2, '0')}m`;
    return `${m} min`;
  }

  function formatEta(remainMinutes) {
    const m = Number(remainMinutes) || 0;
    if (m <= 0) return 'Menos de 1 minuto';
    const target = new Date(Date.now() + m * 60000);
    const hhmm = target.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    const today = new Date();
    const tomorrow = target.getDate() !== today.getDate();
    return tomorrow ? `Termina mañana a las ${hhmm}` : `Termina a las ${hhmm}`;
  }

  function mmToGrams(mm) {
    return Math.round(((Number(mm) || 0) / 1000) * 2.98);
  }

  function formatFilament(mm) {
    const val = Number(mm) || 0;
    if (val <= 0) return '0 m';
    const grams = mmToGrams(val);
    const len = val >= 1000 ? `${(val / 1000).toFixed(2)} m` : `${Math.round(val)} mm`;
    return grams > 0 ? `${len} (~${grams}g)` : len;
  }

  function cleanFilename(name) {
    if (!name) return 'Sin impresión activa';
    return name.replace(/^.*\//, '');
  }

  function statusMeta(status) {
    switch (status) {
      case 'printing': return { label: 'Imprimiendo', cls: 'status-printing', color: '#22c55e' };
      case 'paused': return { label: 'Pausada', cls: 'status-paused', color: '#f59e0b' };
      case 'heating': return { label: 'Calentando', cls: 'status-heating', color: '#f97316' };
      case 'leveling': return { label: 'Nivelando / Preparando', cls: 'status-heating', color: '#f97316' };
      case 'stopping': return { label: 'Deteniendo...', cls: 'status-paused', color: '#f59e0b' };
      case 'finished': return { label: 'Completada', cls: 'status-finished', color: '#38bdf8' };
      case 'idle': return { label: 'En espera', cls: 'status-idle', color: '#94a3b8' };
      case 'busy': return { label: 'Ocupada', cls: 'status-printing', color: '#38bdf8' };
      default: return { label: 'Desconectada', cls: 'status-offline', color: '#ef4444' };
    }
  }

  function speedModeLabel(mode) {
    const map = { 1: 'Modo Silencioso', 2: 'Modo Estándar', 3: 'Modo Sport' };
    return map[mode] || 'Modo Estándar';
  }

  function slotBadgeText(slot) {
    return SLOT_LABELS[slot] || 'En impresora';
  }

  function spoolSvg(colorHex) {
    const hex = /^#[0-9a-fA-F]{6}$/.test(colorHex || '') ? colorHex : '#38bdf8';
    return `
      <svg class="spool-svg" viewBox="0 0 64 64" fill="none">
        <circle cx="32" cy="32" r="27" fill="#0f172a" stroke="#475569" stroke-width="3"/>
        <circle cx="32" cy="32" r="20" fill="${hex}" stroke="rgba(255,255,255,0.22)" stroke-width="2"/>
        <circle cx="32" cy="32" r="14" fill="none" stroke="rgba(0,0,0,0.28)" stroke-width="2"/>
        <circle cx="32" cy="32" r="8" fill="#0b0f17" stroke="#64748b" stroke-width="2"/>
      </svg>
    `;
  }

  function playCompletionChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = [523.25, 659.25, 783.99];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const t = ctx.currentTime + idx * 0.16;
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.exponentialRampToValueAtTime(0.22, t + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.46);
      });
    } catch {
      // ignore audio errors
    }
  }

  function playAlertTone() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      [0, 0.22, 0.44].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = 880;
        const t = ctx.currentTime + offset;
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.exponentialRampToValueAtTime(0.26, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.17);
      });
    } catch {
      // ignore
    }
  }

  function renderPrinterAlert(s) {
    const alert = s.alert;
    if (!alert) {
      els.printerAlertBanner.hidden = true;
      lastAlertId = null;
      return;
    }

    const isWarning = alert.severity === 'warning';
    els.printerAlertBanner.hidden = false;
    els.printerAlertBanner.classList.toggle('warning', isWarning);
    els.alertBannerIcon.textContent = isWarning ? '⚠️' : '🚨';
    els.alertCodeBadge.textContent = alert.code ? `Código ${alert.code}` : 'ERROR';
    els.alertTitle.textContent = alert.title || 'Error en la impresora';
    els.alertHint.textContent = alert.hint || '';

    if (alert.timestamp) {
      els.alertTimeText.textContent = new Date(alert.timestamp).toLocaleTimeString('es-ES', {
        hour: '2-digit',
        minute: '2-digit'
      });
    } else {
      els.alertTimeText.textContent = '';
    }

    if (alert.rawMsg && alert.rawMsg !== alert.title && alert.rawMsg !== alert.hint) {
      els.alertRawMsg.textContent = `Detalle: ${alert.rawMsg}`;
      els.alertRawMsg.hidden = false;
    } else {
      els.alertRawMsg.hidden = true;
    }

    els.btnAlertResume.hidden = !(s.connected && s.status === 'paused');

    if (alert.id && alert.id !== lastAlertId) {
      lastAlertId = alert.id;
      playAlertTone();
      if ('Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification(`⚠️ ${alert.title}`, { body: alert.hint || '' });
        } catch {
          // ignore
        }
      }
    }
  }

  function switchTab(tab) {
    activeTab = tab;
    const isMonitor = tab === 'monitor';
    els.monitorView.hidden = !isMonitor;
    els.filamentsView.hidden = isMonitor;
    els.btnTabMonitor.classList.toggle('active', isMonitor);
    els.btnTabFilaments.classList.toggle('active', !isMonitor);
    if (!isMonitor && document.body.classList.contains('panel-mode')) {
      applyPanelMode(false, false);
    }
  }

  function renderActiveFilamentsStrip() {
    const active = filaments.filter((f) => f.inPrinter);
    els.filamentsCountBadge.textContent = String(filaments.length);

    if (active.length === 0) {
      els.activeFilamentsPills.innerHTML =
        '<span class="hint" style="margin:0;font-size:0.82rem;">Ninguna bobina asignada todavía.</span>';
    } else {
      els.activeFilamentsPills.innerHTML = active
        .map((f) => {
          const prefix = f.slot && f.slot !== 'main' ? `R${escapeHtml(f.slot)} · ` : '';
          return `
            <span class="filament-pill" title="${escapeHtml(slotBadgeText(f.slot))}">
              <span class="filament-dot" style="background:${escapeHtml(f.colorHex)}"></span>
              <span>${prefix}${escapeHtml(f.name)}</span>
              <span style="color:var(--muted)">${escapeHtml(f.material)} · ${f.gramsRemaining}g</span>
            </span>
          `;
        })
        .join('');
    }

    const usedGrams = mmToGrams(currentState?.job?.suppliesUsageMm || 0);
    if (active.length > 0 && usedGrams > 0) {
      els.btnDeductUsed.hidden = false;
      els.btnDeductUsed.textContent = `Restar ~${usedGrams}g`;
    } else {
      els.btnDeductUsed.hidden = true;
    }
  }

  function createSpoolCardHtml(f, isActiveSection) {
    const pct = f.gramsInitial > 0 ? Math.max(0, Math.min(100, Math.round((f.gramsRemaining / f.gramsInitial) * 100))) : 0;
    const barCls = f.gramsRemaining < 80 ? 'low' : f.gramsRemaining < 200 ? 'warn' : 'ok';
    const slotText = f.inPrinter ? slotBadgeText(f.slot) : 'Guardado';
    const colorSub = f.colorName ? `${escapeHtml(f.colorName)} · ` : '';
    const notesLine = f.notes ? `<div class="slice-meta">${escapeHtml(f.notes)}</div>` : '';

    return `
      <div class="spool-card ${f.inPrinter ? 'in-printer' : ''}" data-id="${escapeHtml(f.id)}">
        <div class="spool-top">
          ${spoolSvg(f.colorHex)}
          <div class="spool-info">
            <div class="spool-name" title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</div>
            <div class="spool-sub">
              <span>${colorSub}${escapeHtml(f.material)}</span>
              ${f.inPrinter ? `<span class="slot-tag">${escapeHtml(slotText)}</span>` : ''}
            </div>
          </div>
        </div>

        <div>
          <div class="spool-weight-row">
            <span><strong>${f.gramsRemaining} g</strong> restantes</span>
            <span style="color:var(--muted)">${pct}% de ${f.gramsInitial} g</span>
          </div>
          <div class="spool-bar" style="margin-top:6px;">
            <div class="spool-bar-fill ${barCls}" style="width:${pct}%"></div>
          </div>
          ${notesLine}
        </div>

        <div class="spool-actions">
          <button class="btn btn-xs btn-secondary act-delta" data-delta="-50">-50g</button>
          <button class="btn btn-xs btn-secondary act-delta" data-delta="-10">-10g</button>
          <button class="btn btn-xs btn-secondary act-delta" data-delta="10">+10g</button>
          ${
            f.inPrinter
              ? '<button class="btn btn-xs btn-amber act-unload">Sacar</button>'
              : '<button class="btn btn-xs btn-primary-soft act-load">Poner en impresora</button>'
          }
          <button class="btn btn-xs btn-ghost act-edit">Editar</button>
          ${!isActiveSection ? '<button class="btn btn-xs btn-danger act-delete">Borrar</button>' : ''}
        </div>
      </div>
    `;
  }

  function bindSpoolCardEvents(container) {
    container.querySelectorAll('.spool-card').forEach((card) => {
      const id = card.dataset.id;
      const spool = filaments.find((x) => x.id === id);
      if (!spool) return;

      card.querySelectorAll('.act-delta').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const deltaGrams = Number(btn.dataset.delta);
          try {
            const res = await postJson('/api/filaments/update', { id, deltaGrams });
            filaments = res.filaments || filaments;
            renderFilamentsView();
            renderActiveFilamentsStrip();
          } catch (err) {
            showToast(err.message);
          }
        });
      });

      const unloadBtn = card.querySelector('.act-unload');
      if (unloadBtn) {
        unloadBtn.addEventListener('click', async () => {
          try {
            const res = await postJson('/api/filaments/update', { id, inPrinter: false, slot: null });
            filaments = res.filaments || filaments;
            renderFilamentsView();
            renderActiveFilamentsStrip();
            showToast(`${spool.name} sacado de la impresora`);
          } catch (err) {
            showToast(err.message);
          }
        });
      }

      const loadBtn = card.querySelector('.act-load');
      if (loadBtn) {
        loadBtn.addEventListener('click', () => {
          slotTargetSpoolId = id;
          els.slotPickerLabel.textContent = `Elige dónde vas a colocar "${spool.name}":`;
          els.modalSlotPicker.hidden = false;
        });
      }

      const editBtn = card.querySelector('.act-edit');
      if (editBtn) {
        editBtn.addEventListener('click', () => openFilamentModal(spool));
      }

      const delBtn = card.querySelector('.act-delete');
      if (delBtn) {
        delBtn.addEventListener('click', async () => {
          if (!confirm(`¿Eliminar la bobina "${spool.name}"?`)) return;
          try {
            const res = await postJson('/api/filaments/delete', { id });
            filaments = res.filaments || filaments;
            renderFilamentsView();
            renderActiveFilamentsStrip();
            showToast('Bobina eliminada');
          } catch (err) {
            showToast(err.message);
          }
        });
      }
    });
  }

  function renderFilamentsView() {
    const totalGrams = filaments.reduce((acc, f) => acc + (Number(f.gramsRemaining) || 0), 0);
    const active = filaments.filter((f) => f.inPrinter);

    els.statTotalSpools.textContent = String(filaments.length);
    els.statTotalGrams.textContent =
      totalGrams >= 1000 ? `${(totalGrams / 1000).toFixed(2)} kg` : `${totalGrams} g`;
    els.statInPrinter.textContent = String(active.length);

    if (active.length === 0) {
      els.activeSpoolsGrid.innerHTML =
        '<div class="spool-empty">No hay ningún filamento marcado como puesto en la impresora. Pulsa <strong>+ Nuevo filamento</strong> o <strong>Poner en impresora</strong> en tu inventario.</div>';
    } else {
      els.activeSpoolsGrid.innerHTML = active.map((f) => createSpoolCardHtml(f, true)).join('');
      bindSpoolCardEvents(els.activeSpoolsGrid);
    }

    const filtered = filaments.filter((f) => {
      if (activeFilter === 'inPrinter') return f.inPrinter;
      if (activeFilter === 'stored') return !f.inPrinter;
      if (activeFilter === 'PLA') return f.material === 'PLA' || f.material === 'PLA+';
      if (activeFilter === 'PETG') return f.material === 'PETG';
      if (activeFilter === 'TPU') return f.material === 'TPU';
      if (activeFilter === 'low') return f.gramsRemaining < 200;
      return true;
    });

    if (filtered.length === 0) {
      els.inventoryGrid.innerHTML =
        '<div class="spool-empty">No hay bobinas que coincidan con este filtro.</div>';
    } else {
      els.inventoryGrid.innerHTML = filtered.map((f) => createSpoolCardHtml(f, false)).join('');
      bindSpoolCardEvents(els.inventoryGrid);
    }
  }

  function initColorSwatches() {
    els.colorSwatches.innerHTML = PRESET_COLORS.map(
      (c) =>
        `<button type="button" class="color-swatch" data-hex="${c.hex}" data-name="${escapeHtml(c.name)}" title="${escapeHtml(c.name)}" style="background:${c.hex}"></button>`
    ).join('');

    els.colorSwatches.querySelectorAll('.color-swatch').forEach((sw) => {
      sw.addEventListener('click', () => {
        els.filColorHex.value = sw.dataset.hex;
        if (!els.filColorName.value.trim() || PRESET_COLORS.some((c) => c.name === els.filColorName.value.trim())) {
          els.filColorName.value = sw.dataset.name;
        }
        syncSelectedSwatch();
      });
    });

    els.filColorHex.addEventListener('input', syncSelectedSwatch);
  }

  function syncSelectedSwatch() {
    const val = (els.filColorHex.value || '').toLowerCase();
    els.colorSwatches.querySelectorAll('.color-swatch').forEach((sw) => {
      sw.classList.toggle('selected', sw.dataset.hex.toLowerCase() === val);
    });
  }

  function openFilamentModal(spool = null) {
    if (spool) {
      els.modalFilamentTitle.textContent = 'Editar Filamento';
      els.filId.value = spool.id;
      els.filName.value = spool.name;
      els.filMaterial.value = spool.material || 'PLA';
      els.filColorName.value = spool.colorName || '';
      els.filColorHex.value = spool.colorHex || '#1e293b';
      els.filGramsRemaining.value = spool.gramsRemaining;
      els.filGramsInitial.value = spool.gramsInitial || 1000;
      els.filSlot.value = spool.inPrinter ? (spool.slot || 'main') : 'none';
      els.filNotes.value = spool.notes || '';
    } else {
      els.modalFilamentTitle.textContent = 'Nuevo Filamento';
      els.filId.value = '';
      els.filName.value = '';
      els.filMaterial.value = 'PLA';
      els.filColorName.value = 'Negro';
      els.filColorHex.value = '#1e293b';
      els.filGramsRemaining.value = 1000;
      els.filGramsInitial.value = 1000;
      els.filSlot.value = 'none';
      els.filNotes.value = '';
    }
    syncSelectedSwatch();
    els.modalFilament.hidden = false;
  }

  function renderState(s) {
    if (s && s.uiVersion) {
      if (!initialUiVersion) {
        initialUiVersion = s.uiVersion;
      } else if (s.uiVersion !== initialUiVersion && !reloadScheduled) {
        reloadScheduled = true;
        showToast('🔄 Nueva versión aplicada, recargando...', 4000);
        setTimeout(() => window.location.reload(), 1200);
      }
    }

    currentState = s;
    renderPrinterAlert(s);

    if (Array.isArray(s.filaments)) {
      filaments = s.filaments;
      renderActiveFilamentsStrip();
      if (!els.filamentsView.hidden) {
        renderFilamentsView();
      }
    }

    if (typeof s.hasGeminiKey === 'boolean') {
      hasGeminiKey = s.hasGeminiKey;
      updateAiStatusIndicator();
    }

    if (
      soundEnabled &&
      prevStatus === 'printing' &&
      (s.status === 'finished' || (s.status === 'idle' && prevProgress >= 95))
    ) {
      playCompletionChime();
      showToast('🎉 ¡Impresión terminada!', 6000);
    }
    prevStatus = s.status;
    prevProgress = s.job?.progress || 0;

    els.printerName.textContent = s.printerName || 'Anycubic Kobra S1';
    if (s.firmwareVersion) {
      els.fwBadge.textContent = `v${s.firmwareVersion}`;
      els.fwBadge.hidden = false;
    }

    if (s.connected) {
      els.connDot.className = 'conn-dot online';
      const hostLabel =
        s.hostDevice === 'android-tablet'
          ? 'Tablet Hub'
          : s.hostDevice === 'raspberry-pi'
            ? 'Raspberry Pi'
            : s.hostDevice === 'linux'
              ? 'Servidor Linux'
              : 'Modo LAN';
      els.connText.textContent = `Conectada · ${hostLabel} (${s.printerIp})`;
    } else {
      els.connDot.className = 'conn-dot offline';
      els.connText.textContent = s.errorMsg
        ? `Reconectando (${s.printerIp})...`
        : `Buscando impresora en ${s.printerIp}...`;
    }

    const meta = statusMeta(s.status);
    els.statusBadge.textContent = meta.label;
    els.statusBadge.className = `status-badge ${meta.cls}`;

    const job = s.job || {};
    const isActiveJob =
      s.status === 'printing' ||
      s.status === 'paused' ||
      s.status === 'heating' ||
      s.status === 'leveling' ||
      s.status === 'stopping';

    const pct = Math.max(0, Math.min(100, Number(job.progress) || 0));
    els.progressPct.textContent = `${pct}%`;
    els.progressBarFill.style.width = `${pct}%`;
    els.ringFill.style.stroke = meta.color;
    els.ringFill.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - pct / 100));

    const hasScreenTime = (job.slicerTotalMin || 0) > 0;
    const useScreenMode = timeMode === 'screen' && hasScreenTime;
    const displayRemain = useScreenMode
      ? Number(job.screenRemainMin ?? job.remainTimeMin ?? 0)
      : Number(job.remainTimeMin ?? 0);
    const displayElapsed = job.printTimeMin > 0
      ? Number(job.printTimeMin)
      : Number(job.prepElapsedMin || 0);
    const displayTotal = useScreenMode
      ? Number(job.screenTotalMin || (displayElapsed + displayRemain))
      : Number((job.printTimeMin || 0) + (job.remainTimeMin || 0));

    els.btnTimeModeToggle.hidden = !isActiveJob || !hasScreenTime;
    els.btnTimeModeToggle.textContent = useScreenMode ? 'Pantalla Total' : 'Motor G-code';
    els.btnTimeModeToggle.classList.toggle('gcode', !useScreenMode);

    if (isActiveJob) {
      if (displayRemain > 0) {
        els.remainTimeBig.textContent = formatDuration(displayRemain);
        if (s.status === 'paused') {
          els.etaText.textContent = `⏸ En pausa · faltan ${formatDuration(displayRemain)}`;
        } else {
          els.etaText.textContent = formatEta(displayRemain);
        }
      } else {
        els.remainTimeBig.textContent = pct >= 99 ? '< 1 min' : 'Calculando...';
        els.etaText.textContent = pct >= 99 ? 'Finalizando en instantes' : 'Esperando estimación de la impresora';
      }
    } else if (s.status === 'finished') {
      els.remainTimeBig.textContent = '0 min';
      els.etaText.textContent = '¡Impresión completada!';
    } else {
      els.remainTimeBig.textContent = s.connected ? 'Lista' : '--';
      els.etaText.textContent = s.connected
        ? 'No hay ningún trabajo en curso'
        : 'Sin conexión con la impresora';
    }

    els.layersText.textContent = `${job.currLayer || 0} / ${job.totalLayers || 0}`;
    els.elapsedText.textContent = displayTotal > 0
      ? `${formatDuration(displayElapsed)} / ${formatDuration(displayTotal)}`
      : (displayElapsed ? formatDuration(displayElapsed) : '0 min');
    els.filamentUsedText.textContent = formatFilament(job.suppliesUsageMm);

    const fname = cleanFilename(job.displayName || job.filename);
    els.jobFilename.textContent = fname;
    els.jobFilename.title = fname;

    const metaParts = [];
    if (job.filamentType) metaParts.push(job.filamentType.split(';')[0]);
    if (job.layerHeight) metaParts.push(`Capa ${job.layerHeight} mm`);
    if (job.modelSize) {
      metaParts.push(`${job.modelSize.x.toFixed(1)} × ${job.modelSize.y.toFixed(1)} × ${job.modelSize.z.toFixed(1)} mm`);
    }
    if (metaParts.length > 0) {
      els.sliceMeta.textContent = metaParts.join(' · ');
      els.sliceMeta.hidden = false;
    } else {
      els.sliceMeta.hidden = true;
    }

    if (job.thumbnailDataUrl) {
      els.preview3dImg.src = job.thumbnailDataUrl;
      els.preview3dImg.hidden = false;
      els.preview3dEmpty.hidden = true;
    } else {
      els.preview3dImg.hidden = true;
      els.preview3dEmpty.hidden = false;
    }

    const t = s.temps || {};
    els.nozzleCurr.textContent = `${Math.round(t.nozzleCurr || 0)}°C`;
    els.nozzleTarget.textContent = `/ ${Math.round(t.nozzleTarget || 0)}°C`;
    els.nozzleHeatingTag.hidden = !((t.nozzleTarget || 0) > 35 && (t.nozzleCurr || 0) < (t.nozzleTarget || 0) - 3);
    els.nozzleBar.style.width = `${Math.min(100, ((t.nozzleCurr || 0) / 300) * 100)}%`;

    els.bedCurr.textContent = `${Math.round(t.bedCurr || 0)}°C`;
    els.bedTarget.textContent = `/ ${Math.round(t.bedTarget || 0)}°C`;
    els.bedHeatingTag.hidden = !((t.bedTarget || 0) > 35 && (t.bedCurr || 0) < (t.bedTarget || 0) - 2);
    els.bedBar.style.width = `${Math.min(100, ((t.bedCurr || 0) / 120) * 100)}%`;

    const fans = s.fans || {};
    els.fanPart.textContent = `${fans.partFanPct || 0}%`;
    els.fanAux.textContent = `${fans.auxFanPct || 0}%`;
    els.fanBox.textContent = `${fans.boxFanPct || 0}%`;
    els.speedModeText.textContent = speedModeLabel(s.speedMode);

    els.stripNozzle.textContent = `${Math.round(t.nozzleCurr || 0)}/${Math.round(t.nozzleTarget || 0)}°C`;
    els.stripBed.textContent = `${Math.round(t.bedCurr || 0)}/${Math.round(t.bedTarget || 0)}°C`;
    els.stripFans.textContent = `${fans.partFanPct || 0}%`;

    if (s.lightOn === true) {
      els.btnLightToggle.classList.add('active');
      els.btnLightToggle.textContent = '💡 Luz ON';
    } else if (s.lightOn === false) {
      els.btnLightToggle.classList.remove('active');
      els.btnLightToggle.textContent = '💡 Luz OFF';
    } else {
      els.btnLightToggle.classList.remove('active');
      els.btnLightToggle.textContent = '💡 Luz';
    }

    if (s.connected && (s.status === 'printing' || s.status === 'heating' || s.status === 'leveling')) {
      els.btnPauseResume.disabled = false;
      els.btnPauseResume.dataset.action = 'pause';
      els.btnPauseResume.textContent = '⏸ Pausar';
      els.btnStopPrint.disabled = false;
    } else if (s.connected && s.status === 'paused') {
      els.btnPauseResume.disabled = false;
      els.btnPauseResume.dataset.action = 'resume';
      els.btnPauseResume.textContent = '▶ Reanudar';
      els.btnStopPrint.disabled = false;
    } else {
      els.btnPauseResume.disabled = true;
      els.btnPauseResume.textContent = '⏸ Pausar';
      els.btnStopPrint.disabled = true;
    }

    if (document.activeElement !== els.inputPrinterIp && s.printerIp && els.modalSettings.hidden) {
      els.inputPrinterIp.value = s.printerIp;
    }
  }

  // Live Camera (mpegts.js HTTP-FLV)
  function destroyPlayer() {
    if (camRetryTimer) {
      clearTimeout(camRetryTimer);
      camRetryTimer = null;
    }
    if (camStartupTimer) {
      clearTimeout(camStartupTimer);
      camStartupTimer = null;
    }
    if (mpegtsPlayer) {
      try {
        mpegtsPlayer.pause();
        mpegtsPlayer.unload();
        mpegtsPlayer.detachMediaElement();
        mpegtsPlayer.destroy();
      } catch {
        // ignore
      }
      mpegtsPlayer = null;
    }
  }

  function updateViewportMode() {
    if (show3dPreview || !cameraEnabled) {
      destroyPlayer();
      els.cameraVideo.hidden = true;
      els.camOverlay.hidden = true;
      els.preview3dBox.hidden = false;
      els.camStatusPill.textContent = show3dPreview ? 'Vista 3D' : 'Vídeo pausado';
      els.camStatusPill.className = 'pill';
    } else {
      els.preview3dBox.hidden = true;
      els.cameraVideo.hidden = false;
      startCameraStream();
    }
    els.btnToggleCamera.textContent = cameraEnabled ? 'Pausar vídeo' : 'Activar vídeo';
    els.btnTogglePreview3d.classList.toggle('active', show3dPreview);
  }

  function startCameraStream() {
    if (!cameraEnabled || show3dPreview) return;
    destroyPlayer();

    if (!window.mpegts || !window.mpegts.isSupported()) {
      els.camOverlay.hidden = false;
      els.camOverlayText.textContent = 'Tu navegador no soporta vídeo FLV en vivo. Usa la Vista 3D o abre en Chrome.';
      els.camStatusPill.textContent = 'No soportado';
      els.camStatusPill.className = 'pill';
      return;
    }

    els.camOverlay.hidden = false;
    els.camOverlayText.textContent = 'Conectando con la cámara...';
    els.camStatusPill.textContent = 'Conectando';
    els.camStatusPill.className = 'pill';

    const player = window.mpegts.createPlayer(
      {
        type: 'flv',
        isLive: true,
        url: `/api/camera.flv?t=${Date.now()}`
      },
      {
        enableWorker: false,
        enableStashBuffer: true,
        stashInitialSize: 128,
        liveBufferLatencyChasing: true,
        liveBufferLatencyMaxLatency: 3.5,
        liveBufferLatencyMinRemain: 1.0,
        autoCleanupSourceBuffer: true,
        autoCleanupMaxBackwardDuration: 15,
        autoCleanupMinBackwardDuration: 8
      }
    );

    mpegtsPlayer = player;
    player.attachMediaElement(els.cameraVideo);
    player.load();
    player.play().catch(() => {});

    camStartupTimer = setTimeout(() => {
      if (mpegtsPlayer === player && cameraEnabled && !show3dPreview && els.cameraVideo.readyState < 2) {
        fetch('/api/camera/wake', { method: 'POST' }).catch(() => {});
        startCameraStream();
      }
    }, 9000);

    player.on(window.mpegts.Events.ERROR, () => {
      if (mpegtsPlayer !== player) return;
      els.camOverlay.hidden = false;
      els.camOverlayText.textContent = 'Cámara sin señal. Reintentando en 4s...';
      els.camStatusPill.textContent = 'Reconectando';
      els.camStatusPill.className = 'pill';
      destroyPlayer();
      camRetryTimer = setTimeout(() => {
        if (cameraEnabled && !show3dPreview) {
          startCameraStream();
        }
      }, 4000);
    });
  }

  function markCameraPlaying() {
    if (camStartupTimer) {
      clearTimeout(camStartupTimer);
      camStartupTimer = null;
    }
    if (cameraEnabled && !show3dPreview) {
      els.camOverlay.hidden = true;
      els.camStatusPill.textContent = 'EN VIVO';
      els.camStatusPill.className = 'pill pill-live';
    }
  }

  els.cameraVideo.addEventListener('playing', markCameraPlaying);
  els.cameraVideo.addEventListener('loadeddata', markCameraPlaying);
  els.cameraVideo.addEventListener('canplay', () => {
    markCameraPlaying();
    els.cameraVideo.play().catch(() => {});
  });

  // Panel mode (Lenovo Tab M10)
  async function setWakeLock(enable) {
    if (!('wakeLock' in navigator)) return;
    try {
      if (enable && !wakeLockSentinel) {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => {
          wakeLockSentinel = null;
        });
      } else if (!enable && wakeLockSentinel) {
        await wakeLockSentinel.release();
        wakeLockSentinel = null;
      }
    } catch {
      // ignore
    }
  }

  function applyPanelMode(enabled, tryFullscreen = false) {
    if (enabled && activeTab !== 'monitor') {
      switchTab('monitor');
    }
    document.body.classList.toggle('panel-mode', enabled);
    els.panelWallClock.hidden = !enabled;
    els.btnPanelMode.classList.toggle('active', enabled);
    const span = els.btnPanelMode.querySelector('.hide-mobile');
    if (span) span.textContent = enabled ? 'Salir Panel' : 'Modo Tablet';

    const url = new URL(window.location.href);
    if (enabled) url.searchParams.set('mode', 'panel');
    else url.searchParams.delete('mode');
    window.history.replaceState({}, '', url.toString());

    setWakeLock(enabled);

    if (tryFullscreen) {
      if (enabled && !document.fullscreenElement && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      } else if (!enabled && document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && document.body.classList.contains('panel-mode')) {
      setWakeLock(true);
    }
  });

  setInterval(() => {
    if (document.body.classList.contains('panel-mode')) {
      els.panelWallClock.textContent = new Date().toLocaleTimeString('es-ES', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });
    }
  }, 1000);

  async function postJson(url, body) {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data.ok === false) {
      throw new Error(data.error || `Error HTTP ${resp.status}`);
    }
    return data;
  }

  function updateAiStatusIndicator() {
    if (els.aiStatusDot) {
      els.aiStatusDot.classList.toggle('ready', hasGeminiKey);
    }
    if (els.aiBtnLabel) {
      els.aiBtnLabel.textContent = hasGeminiKey ? 'IA Lista' : 'IA Foto';
    }
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada'));
      reader.readAsDataURL(file);
    });
  }

  function loadImageElement(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('El archivo no es una imagen válida'));
      img.src = src;
    });
  }

  async function prepareImageForImport(file) {
    const rawDataUrl = await readFileAsDataUrl(file);
    const img = await loadImageElement(rawDataUrl);
    const width = img.naturalWidth || img.width || 0;
    const height = img.naturalHeight || img.height || 0;
    const maxDim = Math.max(width, height);
    const isStandardType = /^image\/(png|jpeg|jpg|webp)$/i.test(file.type || '');

    // Keep small/crisp screenshots lossless so tiny text is never blurred
    if (file.size <= 1.8 * 1024 * 1024 && isStandardType && maxDim <= 2200) {
      return { dataUrl: rawDataUrl, width, height, img };
    }

    const scale = maxDim > 2200 ? 2200 / maxDim : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    return {
      dataUrl: canvas.toDataURL('image/jpeg', 0.88),
      width: canvas.width,
      height: canvas.height,
      img
    };
  }

  function ensureTesseractLoaded() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (tesseractLoadPromise) return tesseractLoadPromise;
    tesseractLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      script.async = true;
      script.onload = () => {
        if (window.Tesseract) resolve(window.Tesseract);
        else reject(new Error('No se pudo inicializar OCR local'));
      };
      script.onerror = () => {
        tesseractLoadPromise = null;
        reject(new Error('No se pudo descargar el motor OCR local'));
      };
      document.head.appendChild(script);
    });
    return tesseractLoadPromise;
  }

  async function runLocalBrowserOcr(prepared) {
    const Tesseract = await ensureTesseractLoaded();
    const img = prepared.img;
    const scale = prepared.width < 1000 ? 2.5 : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(prepared.width * scale));
    canvas.height = Math.max(1, Math.round(prepared.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.filter = 'grayscale(1) contrast(1.4)';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const result = await Tesseract.recognize(canvas, 'spa+eng');
    const text = result?.data?.text || '';
    return window.FilamentParser ? window.FilamentParser.parseFilamentOrderText(text) : [];
  }

  function showImportLoading(text) {
    els.photoImportStatus.hidden = false;
    els.photoImportLoading.hidden = false;
    els.photoImportResult.hidden = true;
    els.photoImportLoadingText.textContent = text;
  }

  function showImportSuccess(createdSpools, sourceLabel) {
    lastImportedIds = createdSpools.map((s) => s.id).filter(Boolean);
    els.photoImportStatus.hidden = false;
    els.photoImportLoading.hidden = true;
    els.photoImportResult.hidden = false;

    const count = createdSpools.length;
    els.photoImportResultText.textContent = count === 1
      ? `✅ 1 bobina añadida automáticamente${sourceLabel ? ` (${sourceLabel})` : ''}`
      : `✅ ${count} bobinas añadidas automáticamente${sourceLabel ? ` (${sourceLabel})` : ''}`;

    els.photoImportChips.innerHTML = createdSpools
      .map((f) => `
        <span class="filament-pill">
          <span class="filament-dot" style="background:${escapeHtml(f.colorHex)}"></span>
          <span>${escapeHtml(f.name)}</span>
          <span style="color:var(--muted)">${escapeHtml(f.material)} · ${f.gramsInitial}g</span>
        </span>
      `)
      .join('');
    els.btnUndoPhotoImport.hidden = lastImportedIds.length === 0;
  }

  async function openAiSettingsModal(hasPendingPhotos = false) {
    els.aiPendingPhotoNotice.hidden = !hasPendingPhotos;
    els.btnSaveAiKey.textContent = hasPendingPhotos ? 'Guardar e importar foto' : 'Guardar clave';
    els.inputGeminiKey.value = '';
    els.inputGeminiKey.type = 'password';
    els.modalAiSettings.hidden = false;

    try {
      const resp = await fetch('/api/ai-settings');
      const info = await resp.json();
      hasGeminiKey = Boolean(info.hasGeminiKey);
      updateAiStatusIndicator();
      if (info.hasGeminiKey) {
        els.aiKeyCurrentStatus.textContent = `Configurada (${info.maskedKey || 'activa'})`;
        els.aiKeyCurrentStatus.className = 'pill pill-live';
        els.btnClearAiKey.hidden = false;
      } else {
        els.aiKeyCurrentStatus.textContent = 'Sin configurar';
        els.aiKeyCurrentStatus.className = 'pill';
        els.btnClearAiKey.hidden = true;
      }
    } catch {
      els.aiKeyCurrentStatus.textContent = hasGeminiKey ? 'Configurada' : 'Sin configurar';
      els.btnClearAiKey.hidden = !hasGeminiKey;
    }
  }

  async function importFromPhotoFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f && /^image\//i.test(f.type || 'image/png'));
    if (files.length === 0) {
      showToast('Selecciona una imagen válida (PNG, JPG o WebP)');
      return;
    }
    if (photoImportBusy) {
      showToast('Ya se está analizando una foto, espera unos segundos...');
      return;
    }

    if (activeTab !== 'filaments') {
      switchTab('filaments');
      renderFilamentsView();
    }

    photoImportBusy = true;
    els.btnImportPhoto.disabled = true;
    const allCreated = [];
    let usedEngine = '';

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const prefix = files.length > 1 ? `(${i + 1}/${files.length}) ` : '';
        showImportLoading(`${prefix}✨ Analizando foto e importando bobinas...`);

        const prepared = await prepareImageForImport(file);

        const resp = await fetch('/api/filaments/import-photo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageDataUrl: prepared.dataUrl })
        });
        const data = await resp.json().catch(() => ({}));

        if (resp.ok && data.ok) {
          if (Array.isArray(data.created)) allCreated.push(...data.created);
          if (Array.isArray(data.filaments)) filaments = data.filaments;
          usedEngine = data.engine === 'gemini' ? 'Gemini Vision' : 'OCR local';
          continue;
        }

        if (data.code === 'NO_GEMINI_KEY') {
          let localSpools = [];
          if (prepared.width >= 400) {
            showImportLoading(`${prefix}🔍 Probando lectura OCR local...`);
            try {
              localSpools = await runLocalBrowserOcr(prepared);
            } catch {
              localSpools = [];
            }
          }

          if (localSpools.length > 0) {
            const bulkRes = await postJson('/api/filaments/bulk', { items: localSpools });
            if (Array.isArray(bulkRes.created)) allCreated.push(...bulkRes.created);
            if (Array.isArray(bulkRes.filaments)) filaments = bulkRes.filaments;
            usedEngine = 'OCR local';
            continue;
          }

          pendingPhotoFiles = files.slice(i);
          els.photoImportStatus.hidden = true;
          await openAiSettingsModal(true);
          return;
        }

        throw new Error(data.error || `Error HTTP ${resp.status}`);
      }

      if (allCreated.length > 0) {
        renderFilamentsView();
        renderActiveFilamentsStrip();
        showImportSuccess(allCreated, usedEngine);
        showToast(`✅ ${allCreated.length} ${allCreated.length === 1 ? 'bobina añadida' : 'bobinas añadidas'} automáticamente`);
      } else {
        els.photoImportStatus.hidden = true;
        showToast('No se detectó ninguna bobina en la imagen');
      }
    } catch (err) {
      els.photoImportStatus.hidden = true;
      showToast(err.message || 'No se pudo analizar la foto', 4500);
    } finally {
      photoImportBusy = false;
      els.btnImportPhoto.disabled = false;
      els.inputFilamentPhoto.value = '';
    }
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      showToast('Enlace copiado al portapapeles');
    } catch {
      showToast('No se pudo copiar automáticamente');
    }
  }

  function renderQrSvg(container, text) {
    if (window.QRCode && typeof window.QRCode.toString === 'function') {
      window.QRCode.toString(text, { type: 'svg', margin: 1, width: 200 }, (err, svg) => {
        if (!err && svg) {
          container.innerHTML = svg;
        }
      });
    } else {
      container.innerHTML = `<img src="/api/qr?text=${encodeURIComponent(text)}" alt="QR" />`;
    }
  }

  async function openConnectModal() {
    els.modalConnect.hidden = false;

    const isAndroidHost = currentState?.hostDevice === 'android-tablet';
    const isPiHost = currentState?.hostDevice === 'raspberry-pi' || currentState?.hostDevice === 'linux';
    els.winFirewallTip.hidden = isAndroidHost || isPiHost;
    if (isAndroidHost) {
      els.connectModalTitle.textContent = '📱 Servidor activo en Lenovo Tab M10';
      els.connectLanHint.innerHTML =
        'El servidor está corriendo <strong>directamente en la Tablet</strong> (sin necesitar el PC). Abre este enlace en tu <strong>Samsung Galaxy A35</strong> o en el ordenador:';
      els.qrLanTitle.textContent = 'Samsung A35 / PC (Wi-Fi casa)';
      els.tailscaleSetupHint.innerHTML =
        'Instala <strong>Tailscale</strong> desde Google Play en la <strong>Lenovo Tab M10</strong> y en tu <strong>Samsung Galaxy A35</strong> con la misma cuenta para conectarte por 5G sin tocar routers ni usar la nube de Anycubic.';
    } else if (isPiHost) {
      els.connectModalTitle.textContent = '🍓 Servidor activo en Raspberry Pi';
      els.connectLanHint.innerHTML =
        'El servidor está corriendo <strong>24/7 en la Raspberry Pi</strong> (sin necesitar el PC). Abre este enlace en tu móvil, tablet o PC:';
      els.qrLanTitle.textContent = 'Móvil / PC (Wi-Fi casa)';
      els.tailscaleSetupHint.innerHTML =
        'Ejecuta <code>sudo tailscale up</code> en la <strong>Raspberry Pi</strong> e inicia sesión en <strong>Tailscale</strong> en tu móvil o PC con la misma cuenta para conectarte desde cualquier lado sin abrir puertos.';
    } else {
      els.connectModalTitle.textContent = '📱 Conectar Dispositivos y 5G';
      els.connectLanHint.innerHTML =
        'Abre este enlace en el navegador de tu <strong>Samsung Galaxy A35</strong> o <strong>Lenovo Tab M10</strong>:';
      els.qrLanTitle.textContent = 'Móvil / General (Samsung A35)';
    }

    if (window.KobraAndroid && typeof window.KobraAndroid.isBatteryOptimized === 'function') {
      els.androidBatteryBox.hidden = !window.KobraAndroid.isBatteryOptimized();
    } else {
      els.androidBatteryBox.hidden = true;
    }

    try {
      const resp = await fetch('/api/network');
      const net = await resp.json();
      const lanUrl = net.primaryLanUrl;
      const panelUrl = `${lanUrl}/?mode=panel`;

      els.lanUrlText.textContent = lanUrl;
      els.panelUrlText.textContent = panelUrl;
      renderQrSvg(els.qrLanBox, lanUrl);
      renderQrSvg(els.qrPanelBox, panelUrl);

      if (net.tailscaleUrl) {
        els.tailscaleActiveBox.hidden = false;
        els.tailscaleSetupBox.hidden = true;
        els.tsUrlText.textContent = net.tailscaleUrl;
        renderQrSvg(els.qrTsBox, net.tailscaleUrl);
      } else {
        els.tailscaleActiveBox.hidden = true;
        els.tailscaleSetupBox.hidden = false;
      }
    } catch {
      showToast('Error al obtener direcciones de red');
    }
  }

  // Event bindings
  els.btnAlertDismiss.addEventListener('click', async () => {
    try {
      await postJson('/api/alert/dismiss', {});
      els.printerAlertBanner.hidden = true;
    } catch (err) {
      showToast(err.message);
    }
  });

  els.btnAlertResume.addEventListener('click', async () => {
    try {
      await postJson('/api/control', { action: 'resume' });
      showToast('Reanudando impresión...');
    } catch (err) {
      showToast(err.message);
    }
  });

  els.btnTimeModeToggle.addEventListener('click', () => {
    timeMode = timeMode === 'screen' ? 'gcode' : 'screen';
    localStorage.setItem('kobra_time_mode', timeMode);
    if (currentState) renderState(currentState);
    showToast(
      timeMode === 'screen'
        ? 'Mostrando tiempo total de pantalla de la impresora'
        : 'Mostrando tiempo restante del motor G-code'
    );
  });

  els.btnTabMonitor.addEventListener('click', () => switchTab('monitor'));
  els.btnTabFilaments.addEventListener('click', () => {
    switchTab('filaments');
    renderFilamentsView();
  });

  els.btnQuickAssignFilament.addEventListener('click', () => {
    switchTab('filaments');
    renderFilamentsView();
  });

  els.btnDeductUsed.addEventListener('click', async () => {
    const active = filaments.filter((f) => f.inPrinter);
    if (active.length === 0) return;
    const usedGrams = mmToGrams(currentState?.job?.suppliesUsageMm || 0);
    if (usedGrams <= 0) return;

    const target = active.find((f) => f.slot === 'main') || active[0];
    const key = `${currentState?.job?.filename || ''}:${usedGrams}:${target.id}`;
    if (lastDeductKey === key && !confirm(`¿Volver a restar ~${usedGrams}g de "${target.name}"?`)) {
      return;
    }
    if (!confirm(`¿Restar ~${usedGrams}g usados a "${target.name}" (quedarán ${Math.max(0, target.gramsRemaining - usedGrams)}g)?`)) {
      return;
    }
    try {
      const res = await postJson('/api/filaments/update', { id: target.id, deltaGrams: -usedGrams });
      filaments = res.filaments || filaments;
      lastDeductKey = key;
      renderActiveFilamentsStrip();
      if (!els.filamentsView.hidden) renderFilamentsView();
      showToast(`Restados ${usedGrams}g de ${target.name}`);
    } catch (err) {
      showToast(err.message);
    }
  });

  els.btnNewFilamentTop.addEventListener('click', () => openFilamentModal(null));

  els.btnImportPhoto.addEventListener('click', () => {
    els.inputFilamentPhoto.click();
  });

  els.inputFilamentPhoto.addEventListener('change', () => {
    if (els.inputFilamentPhoto.files && els.inputFilamentPhoto.files.length > 0) {
      importFromPhotoFiles(els.inputFilamentPhoto.files);
    }
  });

  els.btnAiSettings.addEventListener('click', () => openAiSettingsModal(false));

  els.btnToggleGeminiKeyVis.addEventListener('click', () => {
    els.inputGeminiKey.type = els.inputGeminiKey.type === 'password' ? 'text' : 'password';
  });

  els.btnSaveAiKey.addEventListener('click', async () => {
    const apiKey = els.inputGeminiKey.value.trim();
    if (!apiKey) {
      showToast('Pega primero tu clave de Gemini');
      return;
    }
    els.btnSaveAiKey.disabled = true;
    const prevLabel = els.btnSaveAiKey.textContent;
    els.btnSaveAiKey.textContent = 'Verificando...';
    try {
      const res = await postJson('/api/ai-settings', { geminiApiKey: apiKey, verify: true });
      hasGeminiKey = Boolean(res.hasGeminiKey);
      updateAiStatusIndicator();
      els.modalAiSettings.hidden = true;
      showToast('✨ Clave de Gemini guardada');

      if (pendingPhotoFiles.length > 0) {
        const queued = pendingPhotoFiles;
        pendingPhotoFiles = [];
        await importFromPhotoFiles(queued);
      }
    } catch (err) {
      showToast(err.message || 'No se pudo validar la clave', 4500);
    } finally {
      els.btnSaveAiKey.disabled = false;
      els.btnSaveAiKey.textContent = prevLabel;
    }
  });

  els.btnClearAiKey.addEventListener('click', async () => {
    if (!confirm('¿Borrar la clave de Gemini guardada en el servidor?')) return;
    try {
      await postJson('/api/ai-settings', { geminiApiKey: '', verify: false });
      hasGeminiKey = false;
      pendingPhotoFiles = [];
      updateAiStatusIndicator();
      els.modalAiSettings.hidden = true;
      showToast('Clave de Gemini eliminada');
    } catch (err) {
      showToast(err.message);
    }
  });

  els.btnUndoPhotoImport.addEventListener('click', async () => {
    if (lastImportedIds.length === 0) return;
    const ids = [...lastImportedIds];
    try {
      const res = await postJson('/api/filaments/delete-many', { ids });
      filaments = res.filaments || filaments;
      lastImportedIds = [];
      els.photoImportStatus.hidden = true;
      renderFilamentsView();
      renderActiveFilamentsStrip();
      showToast(`↩ Deshecho (${res.removed || ids.length} bobinas quitadas)`);
    } catch (err) {
      showToast(err.message);
    }
  });

  els.btnCloseImportStatus.addEventListener('click', () => {
    els.photoImportStatus.hidden = true;
  });

  els.photoDropZone.addEventListener('click', () => {
    els.inputFilamentPhoto.click();
  });

  els.photoDropZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      els.inputFilamentPhoto.click();
    }
  });

  ['dragenter', 'dragover'].forEach((evName) => {
    els.filamentsView.addEventListener(evName, (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
        e.preventDefault();
        els.filamentsView.classList.add('drag-over');
      }
    });
  });

  ['dragleave', 'drop'].forEach((evName) => {
    els.filamentsView.addEventListener(evName, (e) => {
      if (evName === 'drop') {
        e.preventDefault();
        els.filamentsView.classList.remove('drag-over');
        if (e.dataTransfer?.files?.length) {
          importFromPhotoFiles(e.dataTransfer.files);
        }
      } else if (!els.filamentsView.contains(e.relatedTarget)) {
        els.filamentsView.classList.remove('drag-over');
      }
    });
  });

  document.addEventListener('paste', async (e) => {
    const activeEl = document.activeElement;
    if (
      activeEl &&
      (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA') &&
      activeEl.closest('.modal-backdrop:not([hidden])')
    ) {
      return;
    }

    const items = Array.from(e.clipboardData?.items || []);
    const imgFiles = [];
    for (const item of items) {
      if (item.kind === 'file' && /^image\//i.test(item.type || '')) {
        const f = item.getAsFile();
        if (f) imgFiles.push(f);
      }
    }
    if (imgFiles.length === 0 && e.clipboardData?.files?.length) {
      for (const f of Array.from(e.clipboardData.files)) {
        if (/^image\//i.test(f.type || '')) imgFiles.push(f);
      }
    }

    if (imgFiles.length > 0) {
      e.preventDefault();
      importFromPhotoFiles(imgFiles);
      return;
    }

    if (activeTab === 'filaments' && window.FilamentParser) {
      const txt = e.clipboardData?.getData('text/plain') || '';
      if (txt.trim()) {
        const parsed = window.FilamentParser.parseFilamentOrderText(txt);
        if (parsed.length > 0) {
          e.preventDefault();
          showImportLoading('✨ Detectado texto de pedido, añadiendo bobinas...');
          try {
            const res = await postJson('/api/filaments/bulk', { items: parsed });
            filaments = res.filaments || filaments;
            renderFilamentsView();
            renderActiveFilamentsStrip();
            showImportSuccess(res.created || [], 'Texto pegado');
            showToast(`✅ ${res.count || parsed.length} bobinas añadidas`);
          } catch (err) {
            els.photoImportStatus.hidden = true;
            showToast(err.message);
          }
        }
      }
    }
  });

  els.filamentFilters.querySelectorAll('.filter-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      activeFilter = chip.dataset.filter;
      els.filamentFilters.querySelectorAll('.filter-chip').forEach((c) => {
        c.classList.toggle('active', c === chip);
      });
      renderFilamentsView();
    });
  });

  document.querySelectorAll('.preset-weight').forEach((btn) => {
    btn.addEventListener('click', () => {
      els.filGramsInitial.value = btn.dataset.weight;
      if (!els.filId.value) {
        els.filGramsRemaining.value = btn.dataset.weight;
      }
    });
  });

  els.filamentForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = els.filId.value.trim();
    const slotVal = els.filSlot.value;
    const payload = {
      name: els.filName.value.trim(),
      material: els.filMaterial.value,
      colorHex: els.filColorHex.value,
      colorName: els.filColorName.value.trim(),
      gramsRemaining: Number(els.filGramsRemaining.value),
      gramsInitial: Number(els.filGramsInitial.value),
      inPrinter: slotVal !== 'none',
      slot: slotVal === 'none' ? null : slotVal,
      notes: els.filNotes.value.trim()
    };

    try {
      let res;
      if (id) {
        res = await postJson('/api/filaments/update', { id, ...payload });
        showToast('Bobina actualizada');
      } else {
        res = await postJson('/api/filaments', payload);
        showToast('Bobina añadida');
      }
      filaments = res.filaments || filaments;
      els.modalFilament.hidden = true;
      renderFilamentsView();
      renderActiveFilamentsStrip();
    } catch (err) {
      showToast(err.message);
    }
  });

  document.querySelectorAll('.slot-pick-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!slotTargetSpoolId) return;
      const slot = btn.dataset.slot;
      try {
        const res = await postJson('/api/filaments/update', {
          id: slotTargetSpoolId,
          inPrinter: true,
          slot
        });
        filaments = res.filaments || filaments;
        els.modalSlotPicker.hidden = true;
        slotTargetSpoolId = null;
        renderFilamentsView();
        renderActiveFilamentsStrip();
        showToast(`Bobina puesta en ${slotBadgeText(slot)}`);
      } catch (err) {
        showToast(err.message);
      }
    });
  });

  if (els.btnRequestBatteryOpt) {
    els.btnRequestBatteryOpt.addEventListener('click', () => {
      if (window.KobraAndroid && typeof window.KobraAndroid.requestIgnoreBatteryOptimizations === 'function') {
        window.KobraAndroid.requestIgnoreBatteryOptimizations();
      }
    });
  }

  els.btnToggleCamera.addEventListener('click', () => {
    cameraEnabled = !cameraEnabled;
    if (cameraEnabled) show3dPreview = false;
    updateViewportMode();
  });

  els.btnTogglePreview3d.addEventListener('click', () => {
    show3dPreview = !show3dPreview;
    if (!show3dPreview && !cameraEnabled) cameraEnabled = true;
    updateViewportMode();
  });

  els.btnRetryCam.addEventListener('click', () => {
    cameraEnabled = true;
    show3dPreview = false;
    updateViewportMode();
  });

  els.btnLightToggle.addEventListener('click', async () => {
    const nextOn = currentState?.lightOn !== true;
    try {
      await postJson('/api/control', { action: 'light', on: nextOn });
      showToast(nextOn ? 'Luz LED encendida' : 'Luz LED apagada');
    } catch (err) {
      showToast(err.message);
    }
  });

  els.btnSnapshot.addEventListener('click', () => {
    if (els.cameraVideo.readyState < 2 || els.cameraVideo.videoWidth === 0) {
      showToast('Espera a que la cámara cargue para hacer una foto');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = els.cameraVideo.videoWidth;
    canvas.height = els.cameraVideo.videoHeight;
    canvas.getContext('2d').drawImage(els.cameraVideo, 0, 0);
    const link = document.createElement('a');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    link.download = `kobra-s1-${stamp}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('Foto guardada');
  });

  els.btnFullscreenCam.addEventListener('click', () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (els.viewportWrap.requestFullscreen) {
      els.viewportWrap.requestFullscreen().catch(() => {});
    }
  });

  els.btnPauseResume.addEventListener('click', async () => {
    const action = els.btnPauseResume.dataset.action || 'pause';
    try {
      await postJson('/api/control', { action });
      showToast(action === 'pause' ? 'Pausando impresión...' : 'Reanudando impresión...');
    } catch (err) {
      showToast(err.message);
    }
  });

  els.btnStopPrint.addEventListener('click', () => {
    els.stopConfirmFilename.textContent = cleanFilename(
      currentState?.job?.displayName || currentState?.job?.filename
    );
    els.modalStopConfirm.hidden = false;
  });

  els.btnCancelStop.addEventListener('click', () => {
    els.modalStopConfirm.hidden = true;
  });

  els.btnConfirmStop.addEventListener('click', async () => {
    els.modalStopConfirm.hidden = true;
    try {
      await postJson('/api/control', { action: 'stop' });
      showToast('Orden de cancelación enviada');
    } catch (err) {
      showToast(err.message);
    }
  });

  els.btnRefresh.addEventListener('click', async () => {
    try {
      await postJson('/api/control', { action: 'refresh' });
      showToast('Estado actualizado');
    } catch (err) {
      showToast(err.message);
    }
  });

  els.btnSoundToggle.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    els.btnSoundToggle.classList.toggle('active', soundEnabled);
    showToast(soundEnabled ? 'Aviso sonoro activado al terminar' : 'Aviso sonoro desactivado');
  });

  els.btnPanelMode.addEventListener('click', () => {
    const next = !document.body.classList.contains('panel-mode');
    applyPanelMode(next, true);
  });

  els.btnConnectModal.addEventListener('click', openConnectModal);
  els.btnCopyLan.addEventListener('click', () => copyText(els.lanUrlText.textContent));
  els.btnCopyPanel.addEventListener('click', () => copyText(els.panelUrlText.textContent));
  els.btnCopyTs.addEventListener('click', () => copyText(els.tsUrlText.textContent));

  els.btnSettingsModal.addEventListener('click', () => {
    if (currentState?.printerIp) {
      els.inputPrinterIp.value = currentState.printerIp;
    }
    els.modalSettings.hidden = false;
  });

  document.querySelectorAll('.close-modal').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = $(btn.dataset.close);
      if (target) target.hidden = true;
    });
  });

  [els.modalStopConfirm, els.modalConnect, els.modalSettings, els.modalFilament, els.modalSlotPicker, els.modalAiSettings].forEach(
    (backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) {
          backdrop.hidden = true;
          if (backdrop === els.modalAiSettings) pendingPhotoFiles = [];
        }
      });
    }
  );

  els.btnSaveIp.addEventListener('click', async () => {
    const ip = els.inputPrinterIp.value.trim();
    try {
      await postJson('/api/settings', { printerIp: ip });
      showToast(`IP guardada: ${ip}`);
      els.modalSettings.hidden = true;
      updateViewportMode();
    } catch (err) {
      showToast(err.message);
    }
  });

  els.btnScanSubnet.addEventListener('click', async () => {
    const prefix = els.inputSubnet.value.trim() || '192.168.10';
    els.btnScanSubnet.disabled = true;
    els.btnScanSubnet.textContent = 'Buscando...';
    els.scanResults.innerHTML = '<div class="hint">Escaneando subred, espera ~5 segundos...</div>';
    try {
      const res = await postJson('/api/scan', { subnetPrefix: prefix });
      if (!res.printers || res.printers.length === 0) {
        els.scanResults.innerHTML = '<div class="hint">No se encontró ninguna impresora Anycubic en esa subred.</div>';
      } else {
        els.scanResults.innerHTML = '';
        res.printers.forEach((p) => {
          const item = document.createElement('div');
          item.className = 'scan-item';
          item.innerHTML = `
            <div>
              <strong>${escapeHtml(p.modelName)}</strong><br/>
              <span class="hint">${escapeHtml(p.ip)} (${escapeHtml(p.ctrlType)})</span>
            </div>
            <button class="btn btn-sm btn-primary">Usar IP</button>
          `;
          item.querySelector('button').addEventListener('click', async () => {
            els.inputPrinterIp.value = p.ip;
            await postJson('/api/settings', { printerIp: p.ip });
            showToast(`Conectando a ${p.ip}`);
            els.modalSettings.hidden = true;
            updateViewportMode();
          });
          els.scanResults.appendChild(item);
        });
      }
    } catch (err) {
      els.scanResults.innerHTML = `<div class="hint">${escapeHtml(err.message)}</div>`;
    } finally {
      els.btnScanSubnet.disabled = false;
      els.btnScanSubnet.textContent = 'Buscar';
    }
  });

  function connectEvents() {
    if (sse) sse.close();
    sse = new EventSource('/api/events');
    sse.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        renderState(data);
      } catch {
        // ignore parse errors
      }
    };
  }

  initColorSwatches();

  fetch('/api/state')
    .then((r) => r.json())
    .then(renderState)
    .catch(() => {});

  fetch('/api/filaments')
    .then((r) => r.json())
    .then((res) => {
      if (Array.isArray(res.filaments)) {
        filaments = res.filaments;
        renderActiveFilamentsStrip();
        renderFilamentsView();
      }
    })
    .catch(() => {});

  connectEvents();

  if (new URLSearchParams(window.location.search).get('mode') === 'panel') {
    applyPanelMode(true, false);
  }

  updateViewportMode();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
})();
