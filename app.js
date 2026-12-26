'use strict';

(() => {
  const E = window.OneStrokeEngine;
  const STORAGE_KEY = 'one-stroke:state:v1';
  const LANG_KEY = 'one-stroke:lang';
  const SCHEMA_VERSION = 1;
  const SITE_URL = 'https://peterkuo.github.io/one-stroke/';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880.00, 1046.50, 1174.66, 1318.51, 1567.98, 1760.00];

  // Global error escape hatch: never trap the user on a dead screen.
  let crashShown = false;
  function showCrashBar() {
    if (crashShown) return;
    crashShown = true;
    const bar = document.getElementById('crashBar');
    if (bar) bar.hidden = false;
  }
  window.addEventListener('error', showCrashBar);
  window.addEventListener('unhandledrejection', showCrashBar);

  function safeStorageGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function safeStorageSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }

  function safeStorageRemove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Restricted storage mode.
    }
  }

  function defaultStore() {
    const initialSeed = E.randomSeedCode();
    return {
      schemaVersion: SCHEMA_VERSION,
      sound: true,
      mode: 'daily',
      dailyIndex: 0,
      endlessSize: 4,
      endlessSeed: initialSeed,
      endlessSeeds: { 4: initialSeed },
      endlessCleared: 0,
      daily: {},
      runs: {},
      activeRun: null
    };
  }

  function loadStore() {
    const raw = safeStorageGet(STORAGE_KEY);
    if (!raw) return defaultStore();
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaultStore();
      const base = defaultStore();
      base.sound = typeof parsed.sound === 'boolean' ? parsed.sound : true;
      base.mode = parsed.mode === 'endless' ? 'endless' : 'daily';
      base.dailyIndex = [0, 1, 2].includes(parsed.dailyIndex) ? parsed.dailyIndex : 0;
      base.endlessSize = E.normalizeSize(parsed.endlessSize);
      base.endlessSeed = parsed.endlessSeed ? E.normalizeSeed(parsed.endlessSeed) : base.endlessSeed;
      base.endlessSeeds = { [base.endlessSize]: base.endlessSeed };
      if (parsed.endlessSeeds && typeof parsed.endlessSeeds === 'object' && !Array.isArray(parsed.endlessSeeds)) {
        for (const sz of E.DAILY_SIZES) {
          if (parsed.endlessSeeds[sz]) base.endlessSeeds[sz] = E.normalizeSeed(parsed.endlessSeeds[sz]);
        }
      }
      base.endlessCleared = Number.isFinite(parsed.endlessCleared) && parsed.endlessCleared >= 0
        ? Math.floor(parsed.endlessCleared) : 0;
      if (parsed.daily && typeof parsed.daily === 'object' && !Array.isArray(parsed.daily)) {
        const cleanDaily = {};
        for (const [k, v] of Object.entries(parsed.daily)) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !v || typeof v !== 'object') continue;
          const cleared = Array.isArray(v.cleared)
            ? [Boolean(v.cleared[0]), Boolean(v.cleared[1]), Boolean(v.cleared[2])]
            : [false, false, false];
          const stats = Array.isArray(v.stats)
            ? v.stats.slice(0, 3).map(s => s && typeof s === 'object'
              ? { seconds: Math.max(0, Math.floor(Number(s.seconds) || 0)), backtracks: Math.max(0, Math.floor(Number(s.backtracks) || 0)) }
              : null)
            : [null, null, null];
          while (stats.length < 3) stats.push(null);
          cleanDaily[k] = { cleared, stats };
        }
        base.daily = cleanDaily;
      }
      if (parsed.activeRun && typeof parsed.activeRun === 'object' && Array.isArray(parsed.activeRun.path)) {
        base.activeRun = {
          key: String(parsed.activeRun.key || ''),
          path: parsed.activeRun.path.filter(n => Number.isInteger(n) && n >= 0 && n < 36),
          backtracks: Math.max(0, Math.floor(Number(parsed.activeRun.backtracks) || 0)),
          elapsedSec: Math.max(0, Math.floor(Number(parsed.activeRun.elapsedSec) || 0)),
          replaying: Boolean(parsed.activeRun.replaying)
        };
      }
      if (parsed.runs && typeof parsed.runs === 'object' && !Array.isArray(parsed.runs)) {
        const cleanRuns = {};
        for (const [k, r] of Object.entries(parsed.runs).slice(-6)) {
          if (!r || typeof r !== 'object' || !Array.isArray(r.path)) continue;
          cleanRuns[k] = {
            path: r.path.filter(n => Number.isInteger(n) && n >= 0 && n < 36),
            backtracks: Math.max(0, Math.floor(Number(r.backtracks) || 0)),
            elapsedSec: Math.max(0, Math.floor(Number(r.elapsedSec) || 0)),
            replaying: Boolean(r.replaying)
          };
        }
        base.runs = cleanRuns;
      }
      return base;
    } catch {
      return defaultStore();
    }
  }

  function saveStore() {
    store.schemaVersion = SCHEMA_VERSION;
    safeStorageSet(STORAGE_KEY, JSON.stringify(store));
  }

  // Synthesized pentatonic chimes (strictly on user interaction; zero silent keepalive audio).
  let audioCtx = null;
  function ensureAudio() {
    if (!store.sound) return null;
    try {
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        audioCtx = new Ctx();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    } catch {
      return null;
    }
  }

  function playStepNote(stepIndex, totalSteps) {
    const ctx = ensureAudio();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const ratio = totalSteps > 2 ? (stepIndex - 1) / (totalSteps - 1) : 0;
      const noteIdx = Math.min(PENTATONIC.length - 1, Math.max(0, Math.floor(ratio * PENTATONIC.length)));
      const freq = PENTATONIC[noteIdx];

      const osc = ctx.createOscillator();
      const harm = ctx.createOscillator();
      const gain = ctx.createGain();
      const harmGain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      harm.type = 'triangle';
      harm.frequency.setValueAtTime(freq * 2, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.11, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

      harmGain.gain.setValueAtTime(0.0001, now);
      harmGain.gain.exponentialRampToValueAtTime(0.018, now + 0.005);
      harmGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);

      osc.connect(gain);
      harm.connect(harmGain);
      harmGain.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      harm.start(now);
      osc.stop(now + 0.18);
      harm.stop(now + 0.1);
    } catch {
      // Ignore audio failures on restricted contexts.
    }
  }

  function playBackNote() {
    const ctx = ensureAudio();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(360, now);
      osc.frequency.exponentialRampToValueAtTime(290, now + 0.07);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.045, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.095);
    } catch {
      // Ignore.
    }
  }

  function playClearChord() {
    const ctx = ensureAudio();
    if (!ctx) return;
    try {
      const notes = [523.25, 659.25, 783.99, 880.0, 1046.5];
      notes.forEach((freq, i) => {
        const start = ctx.currentTime + i * 0.075;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.085, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.45);
      });
    } catch {
      // Ignore.
    }
  }

  // Localization helpers.
  let currentLang = 'en';
  function getWords() {
    return messages[currentLang] || messages.en;
  }

  function resolveInitialLang() {
    const params = new URLSearchParams(location.search);
    const paramLang = matchLanguage(params.get('lang'));
    if (paramLang) return paramLang;
    const saved = matchLanguage(safeStorageGet(LANG_KEY));
    if (saved) return saved;
    return detectLanguage(navigator.languages, navigator.language);
  }

  function setRichText(el, raw) {
    el.replaceChildren();
    const parts = String(raw || '').split(/(\*\*[^*]+\*\*)/g);
    for (const part of parts) {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        const strong = document.createElement('strong');
        strong.textContent = part.slice(2, -2);
        el.append(strong);
      } else if (part) {
        el.append(document.createTextNode(part));
      }
    }
  }

  function applyLanguage(lang) {
    currentLang = Object.hasOwn(messages, lang) ? lang : 'en';
    const t = getWords();
    document.documentElement.lang = currentLang;
    document.documentElement.dir = currentLang === 'ar' ? 'rtl' : 'ltr';
    document.title = t.appTitle;

    for (const el of document.querySelectorAll('[data-text]')) {
      const key = el.dataset.text;
      if (t[key]) el.textContent = t[key];
    }
    for (const el of document.querySelectorAll('[data-rich]')) {
      const key = el.dataset.rich;
      if (t[key]) setRichText(el, t[key]);
    }

    const langSel = document.getElementById('language');
    if (langSel) {
      langSel.setAttribute('aria-label', t.language);
      const autoOpt = langSel.querySelector('option[value="auto"]');
      if (autoOpt) autoOpt.textContent = t.auto;
      const savedPref = matchLanguage(safeStorageGet(LANG_KEY));
      const urlPref = matchLanguage(new URLSearchParams(location.search).get('lang'));
      langSel.value = urlPref ? urlPref : (savedPref || 'auto');
    }

    document.getElementById('help')?.setAttribute('aria-label', t.help);
    document.getElementById('close')?.setAttribute('aria-label', t.close);
    document.getElementById('shareClose')?.setAttribute('aria-label', t.close);
    document.getElementById('seedClose')?.setAttribute('aria-label', t.close);
    document.getElementById('seedTag')?.setAttribute('aria-label', t.seedCopyAria);
    document.getElementById('seedInputBtn')?.setAttribute('aria-label', t.seedEnterAria);
    const seedInput = document.getElementById('seedInput');
    if (seedInput) {
      seedInput.placeholder = t.seedPlaceholder;
      seedInput.setAttribute('aria-label', t.seedDialogTitle);
    }
    document.getElementById('modeTabs')?.setAttribute('aria-label', t.modeAria);
    document.getElementById('boardSvg')?.setAttribute('aria-label', t.boardAria);
    document.querySelector('.controls')?.setAttribute('aria-label', t.controlsAria);
    const otherApps = document.getElementById('otherApps');
    if (otherApps) otherApps.setAttribute('aria-label', t.otherAppsAria);

    const soundLabel = document.getElementById('soundLabel');
    if (soundLabel) soundLabel.textContent = store.sound ? t.soundOn : t.soundOff;

    updateStatusText();
    updateClearBanner();
    updateHeaderIndicators();
  }

  function buildLanguageSelect() {
    const sel = document.getElementById('language');
    if (!sel) return;
    sel.replaceChildren();
    const autoOpt = document.createElement('option');
    autoOpt.value = 'auto';
    autoOpt.textContent = getWords().auto;
    sel.append(autoOpt);
    for (const [code, data] of Object.entries(messages)) {
      const opt = document.createElement('option');
      opt.value = code;
      opt.textContent = data.name;
      sel.append(opt);
    }
    sel.addEventListener('change', () => {
      if (sel.value === 'auto') {
        safeStorageRemove(LANG_KEY);
        applyLanguage(detectLanguage(navigator.languages, navigator.language));
      } else {
        safeStorageSet(LANG_KEY, sel.value);
        applyLanguage(sel.value);
      }
    });
  }

  // Toast helper (R098 Top Layer popover with fixed fallback, never shifts layout).
  let toastTimer = null;
  let toastActionHandler = null;
  function hideToast() {
    const el = document.getElementById('toast');
    const act = document.getElementById('toastAction');
    if (!el) return;
    clearTimeout(toastTimer);
    el.classList.remove('is-visible', 'has-action');
    if (act) {
      act.hidden = true;
      act.textContent = '';
    }
    toastActionHandler = null;
    if (typeof el.hidePopover === 'function') {
      try { el.hidePopover(); } catch { /* not open */ }
    }
  }

  function showToast(text, options = {}) {
    const el = document.getElementById('toast');
    const txt = document.getElementById('toastText');
    const act = document.getElementById('toastAction');
    if (!el || !txt) return;
    clearTimeout(toastTimer);
    txt.textContent = text;
    if (options.actionText && typeof options.onAction === 'function' && act) {
      act.textContent = options.actionText;
      act.hidden = false;
      el.classList.add('has-action');
      toastActionHandler = options.onAction;
    } else if (act) {
      act.hidden = true;
      act.textContent = '';
      el.classList.remove('has-action');
      toastActionHandler = null;
    }
    if (typeof el.showPopover === 'function') {
      try { el.showPopover(); } catch { /* already open */ }
    }
    el.classList.add('is-visible');
    toastTimer = setTimeout(hideToast, options.duration || 1900);
  }

  // DOM references.
  const dom = {
    versionNum: document.getElementById('versionNum'),
    modeDaily: document.getElementById('modeDaily'),
    modeEndless: document.getElementById('modeEndless'),
    streakVal: document.getElementById('streakVal'),
    dailyBar: document.getElementById('dailyBar'),
    dailyBtns: [
      document.getElementById('daily0'),
      document.getElementById('daily1'),
      document.getElementById('daily2')
    ],
    endlessBar: document.getElementById('endlessBar'),
    sizeBtns: [
      document.getElementById('size4'),
      document.getElementById('size5'),
      document.getElementById('size6')
    ],
    seedTag: document.getElementById('seedTag'),
    seedInputBtn: document.getElementById('seedInputBtn'),
    nextEndless: document.getElementById('nextEndless'),
    progressText: document.getElementById('progressText'),
    timerText: document.getElementById('timerText'),
    hintStatus: document.getElementById('hintStatus'),
    boardFrame: document.getElementById('boardFrame'),
    boardSvg: document.getElementById('boardSvg'),
    clearBanner: document.getElementById('clearBanner'),
    clearTitle: document.getElementById('clearTitle'),
    clearStats: document.getElementById('clearStats'),
    clearShareBtn: document.getElementById('clearShareBtn'),
    clearNextBtn: document.getElementById('clearNextBtn'),
    soundBtn: document.getElementById('soundBtn'),
    soundIconOn: document.getElementById('soundIconOn'),
    soundIconOff: document.getElementById('soundIconOff'),
    soundLabel: document.getElementById('soundLabel'),
    hintBtn: document.getElementById('hintBtn'),
    resetBtn: document.getElementById('resetBtn'),
    shareBtn: document.getElementById('shareBtn'),
    helpBtn: document.getElementById('help'),
    helpDialog: document.getElementById('helpDialog'),
    seedDialog: document.getElementById('seedDialog'),
    seedForm: document.getElementById('seedForm'),
    seedInput: document.getElementById('seedInput'),
    shareDialog: document.getElementById('shareDialog'),
    shareCanvas: document.getElementById('shareCanvas'),
    shareText: document.getElementById('shareText'),
    copyShareBtn: document.getElementById('copyShareBtn'),
    saveShareImgBtn: document.getElementById('saveShareImgBtn'),
    toastAction: document.getElementById('toastAction'),
    crashReset: document.getElementById('crashReset'),
    crashReload: document.getElementById('crashReload')
  };

  // Runtime state.
  let store = loadStore();
  let todayKey = E.getLocalDateKey();
  let puzzle = null;
  let path = [];
  let backtracks = 0;
  let elapsedSec = 0;
  let timerId = null;
  let cleared = false;
  let replayingDaily = false;
  let resetSnapshot = null;
  let dragging = false;
  let activePointerId = null;
  let hintCells = [];
  let backtrackHighlight = -1;
  let hintMessageState = null; // { kind: 'ok'|'warn'|'muted', key, n }

  // Cached SVG element references for silky incremental rendering.
  const tileRects = new Map();
  let wallSet = new Set();
  let pathEl = null;
  let hintEl = null;
  let headEl = null;
  let startGroupEl = null;
  let backtrackRingEl = null;
  let boardGeom = { size: 4, pad: 12, gap: 8, cell: 78, view: 360 };

  function currentPuzzleKey() {
    if (puzzle.mode === 'daily') return `daily:${puzzle.dateKey}:${puzzle.dailyIndex}`;
    return `endless:${puzzle.size}:${puzzle.seedCode}`;
  }

  function ensureDailyRecord(dateKey) {
    if (!store.daily[dateKey]) {
      store.daily[dateKey] = {
        cleared: [false, false, false],
        stats: [null, null, null]
      };
    }
    return store.daily[dateKey];
  }

  function syncActiveRun() {
    if (!puzzle) return;
    const key = currentPuzzleKey();
    if (!store.runs || typeof store.runs !== 'object') store.runs = {};
    if (cleared) {
      store.activeRun = null;
      delete store.runs[key];
    } else {
      const entry = {
        path: path.slice(),
        backtracks,
        elapsedSec,
        replaying: replayingDaily
      };
      store.activeRun = { key, ...entry };
      if (path.length > 1 || replayingDaily) {
        delete store.runs[key];
        store.runs[key] = entry;
        const keys = Object.keys(store.runs);
        while (keys.length > 6) delete store.runs[keys.shift()];
      } else {
        delete store.runs[key];
      }
    }
    saveStore();
  }

  function stopTimer() {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function startTimerIfNeeded() {
    if (cleared || timerId !== null || path.length <= 1) return;
    timerId = setInterval(() => {
      if (document.visibilityState === 'hidden' || cleared) return;
      elapsedSec++;
      updateTelemetry();
      if (elapsedSec % 5 === 0) syncActiveRun();
    }, 1000);
  }

  function clearHint() {
    hintCells = [];
    backtrackHighlight = -1;
    hintMessageState = null;
    updateHintOverlay();
    updateStatusText();
  }

  function updateStatusText() {
    const el = dom.hintStatus;
    if (!el) return;
    el.className = 'hint-status';
    if (!hintMessageState) {
      el.textContent = '';
      return;
    }
    const t = getWords();
    if (hintMessageState.kind === 'ok') el.classList.add('is-ok');
    if (hintMessageState.kind === 'warn') el.classList.add('is-warn');
    let text = t[hintMessageState.key] || '';
    if (hintMessageState.n !== undefined) text = text.replace('{n}', String(hintMessageState.n));
    el.textContent = text;
  }

  function updateTelemetry() {
    dom.progressText.textContent = `${path.length} / ${puzzle.walkable}`;
    dom.timerText.textContent = E.formatDuration(elapsedSec);
  }

  function updateHeaderIndicators() {
    const isDaily = store.mode === 'daily';
    dom.modeDaily.setAttribute('aria-selected', String(isDaily));
    dom.modeEndless.setAttribute('aria-selected', String(!isDaily));
    dom.dailyBar.hidden = !isDaily;
    dom.endlessBar.hidden = isDaily;

    const streak = E.computeDailyStreak(store.daily, todayKey);
    dom.streakVal.textContent = String(streak);

    const rec = store.daily[todayKey];
    dom.dailyBtns.forEach((btn, i) => {
      const done = Boolean(rec?.cleared?.[i]);
      btn.setAttribute('aria-pressed', String(isDaily && store.dailyIndex === i));
      btn.classList.toggle('is-cleared', done);
    });

    dom.sizeBtns.forEach(btn => {
      const s = Number(btn.dataset.size);
      btn.setAttribute('aria-pressed', String(!isDaily && store.endlessSize === s));
    });

    if (puzzle?.mode === 'endless') {
      dom.seedTag.textContent = `#${puzzle.seedCode}`;
    }
  }

  function updateSoundUI() {
    dom.soundBtn.setAttribute('aria-pressed', String(store.sound));
    dom.soundIconOn.hidden = !store.sound;
    dom.soundIconOff.hidden = store.sound;
    const t = getWords();
    dom.soundLabel.textContent = store.sound ? t.soundOn : t.soundOff;
  }

  function updateClearBanner() {
    if (!cleared) {
      dom.clearBanner.hidden = true;
      return;
    }
    const t = getWords();
    const rec = store.daily[todayKey];
    const allDailyDone = puzzle.mode === 'daily' && rec?.cleared?.every(Boolean);
    dom.clearTitle.textContent = allDailyDone ? t.dailyComplete : t.clearedTitle;
    dom.clearStats.textContent = backtracks > 0
      ? `${E.formatDuration(elapsedSec)} · ↩${backtracks}`
      : E.formatDuration(elapsedSec);
    dom.clearBanner.hidden = false;
  }

  function computeGeom(size) {
    const view = 360;
    const pad = 12;
    const gap = size === 4 ? 10 : size === 5 ? 8 : 7;
    const cell = (view - pad * 2 - gap * (size - 1)) / size;
    return { size, pad, gap, cell, view };
  }

  function cellCenter(idx) {
    const { size, pad, gap, cell } = boardGeom;
    const r = Math.floor(idx / size);
    const c = idx % size;
    return [pad + c * (cell + gap) + cell / 2, pad + r * (cell + gap) + cell / 2];
  }

  function cellOrigin(idx) {
    const { size, pad, gap, cell } = boardGeom;
    const r = Math.floor(idx / size);
    const c = idx % size;
    return [pad + c * (cell + gap), pad + r * (cell + gap)];
  }

  function svgEl(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    return node;
  }

  function renderBoardBase() {
    boardGeom = computeGeom(puzzle.size);
    wallSet = new Set(puzzle.walls);
    tileRects.clear();

    const svg = dom.boardSvg;
    svg.replaceChildren();
    svg.setAttribute('viewBox', `0 0 ${boardGeom.view} ${boardGeom.view}`);

    const tilesLayer = svgEl('g', { id: 'tilesLayer' });
    const radius = Math.max(8, Math.round(boardGeom.cell * 0.16));

    for (let i = 0; i < puzzle.size * puzzle.size; i++) {
      const [x, y] = cellOrigin(i);
      const isWall = wallSet.has(i);
      const rect = svgEl('rect', {
        x: x.toFixed(2),
        y: y.toFixed(2),
        width: boardGeom.cell.toFixed(2),
        height: boardGeom.cell.toFixed(2),
        rx: radius,
        ry: radius,
        fill: isWall ? 'var(--wall)' : 'var(--tile)',
        class: isWall ? 'tile-rect is-wall' : 'tile-rect'
      });
      tilesLayer.append(rect);
      tileRects.set(i, rect);

      if (isWall) {
        const [cx, cy] = cellCenter(i);
        const s = boardGeom.cell * 0.13;
        tilesLayer.append(svgEl('line', {
          x1: (cx - s).toFixed(2), y1: (cy - s).toFixed(2),
          x2: (cx + s).toFixed(2), y2: (cy + s).toFixed(2),
          stroke: 'var(--wall-mark)', 'stroke-width': 2.4, 'stroke-linecap': 'round'
        }));
        tilesLayer.append(svgEl('line', {
          x1: (cx + s).toFixed(2), y1: (cy - s).toFixed(2),
          x2: (cx - s).toFixed(2), y2: (cy + s).toFixed(2),
          stroke: 'var(--wall-mark)', 'stroke-width': 2.4, 'stroke-linecap': 'round'
        }));
      }
    }
    svg.append(tilesLayer);

    // Subtle hint guide layer underneath head node.
    hintEl = svgEl('polyline', {
      class: 'hint-path',
      'stroke-width': (boardGeom.cell * 0.16).toFixed(2),
      points: ''
    });
    svg.append(hintEl);

    // Main continuous ink stroke.
    pathEl = svgEl('polyline', {
      class: 'stroke-path',
      'stroke-width': (boardGeom.cell * 0.28).toFixed(2),
      points: ''
    });
    svg.append(pathEl);

    // Start marker (double concentric ink ring).
    const [sx, sy] = cellCenter(puzzle.start);
    startGroupEl = svgEl('g', { class: 'start-marker', 'pointer-events': 'none' });
    startGroupEl.append(svgEl('circle', {
      cx: sx.toFixed(2), cy: sy.toFixed(2),
      r: (boardGeom.cell * 0.24).toFixed(2),
      fill: 'var(--accent-deep)'
    }));
    startGroupEl.append(svgEl('circle', {
      cx: sx.toFixed(2), cy: sy.toFixed(2),
      r: (boardGeom.cell * 0.105).toFixed(2),
      fill: 'var(--surface)'
    }));
    svg.append(startGroupEl);

    // Backtrack warning ring (only visible when dead end detected via Hint).
    backtrackRingEl = svgEl('circle', {
      class: 'backtrack-ring',
      r: (boardGeom.cell * 0.34).toFixed(2),
      visibility: 'hidden'
    });
    svg.append(backtrackRingEl);

    // Active pen head.
    headEl = svgEl('circle', {
      class: 'head-node',
      cx: sx.toFixed(2), cy: sy.toFixed(2),
      r: (boardGeom.cell * 0.16).toFixed(2),
      fill: 'var(--accent-deep)',
      stroke: 'var(--surface)',
      'stroke-width': '3',
      'pointer-events': 'none'
    });
    svg.append(headEl);

    updatePathVisuals();
    updateHintOverlay();
  }

  function updatePathVisuals(popCell = -1) {
    const visited = new Set(path);
    for (const [idx, rect] of tileRects.entries()) {
      if (wallSet.has(idx)) continue;
      rect.setAttribute('fill', visited.has(idx) ? 'var(--tile-visited)' : 'var(--tile)');
      if (idx === popCell) {
        rect.classList.remove('is-pop');
        void rect.getBoundingClientRect();
        rect.classList.add('is-pop');
      }
    }

    const pts = path.map(idx => cellCenter(idx).map(v => v.toFixed(2)).join(',')).join(' ');
    pathEl.setAttribute('points', pts);
    pathEl.classList.toggle('is-cleared', cleared);

    const last = path[path.length - 1];
    const [hx, hy] = cellCenter(last);
    headEl.setAttribute('cx', hx.toFixed(2));
    headEl.setAttribute('cy', hy.toFixed(2));
    headEl.setAttribute('visibility', path.length > 1 || cleared ? 'visible' : 'hidden');

    updateTelemetry();
  }

  function updateHintOverlay() {
    if (!hintEl || !backtrackRingEl) return;
    if (hintCells.length >= 2) {
      hintEl.setAttribute('points', hintCells.map(idx => cellCenter(idx).map(v => v.toFixed(2)).join(',')).join(' '));
    } else {
      hintEl.setAttribute('points', '');
    }
    if (backtrackHighlight >= 0) {
      const [bx, by] = cellCenter(backtrackHighlight);
      backtrackRingEl.setAttribute('cx', bx.toFixed(2));
      backtrackRingEl.setAttribute('cy', by.toFixed(2));
      backtrackRingEl.setAttribute('visibility', 'visible');
    } else {
      backtrackRingEl.setAttribute('visibility', 'hidden');
    }
  }

  function loadPuzzle({ mode, dailyIndex, size, seed, preserveRun = true }) {
    stopTimer();
    dragging = false;
    activePointerId = null;
    resetSnapshot = null;
    replayingDaily = false;
    todayKey = E.getLocalDateKey();

    if (mode === 'daily') {
      store.mode = 'daily';
      store.dailyIndex = Math.max(0, Math.min(2, Number(dailyIndex) || 0));
      puzzle = E.getDailyPuzzle(todayKey, store.dailyIndex);
    } else {
      store.mode = 'endless';
      store.endlessSize = E.normalizeSize(size ?? store.endlessSize);
      store.endlessSeed = E.normalizeSeed(seed ?? store.endlessSeed);
      if (!store.endlessSeeds || typeof store.endlessSeeds !== 'object') store.endlessSeeds = {};
      store.endlessSeeds[store.endlessSize] = store.endlessSeed;
      puzzle = E.getEndlessPuzzle(store.endlessSize, store.endlessSeed);
    }

    path = [puzzle.start];
    backtracks = 0;
    elapsedSec = 0;
    cleared = false;

    const key = currentPuzzleKey();
    const savedRun = preserveRun
      ? (store.runs?.[key] || (store.activeRun?.key === key ? store.activeRun : null))
      : null;

    if (savedRun && Array.isArray(savedRun.path) && (savedRun.path.length > 1 || savedRun.replaying)) {
      const candidate = savedRun.path;
      const valid = candidate[0] === puzzle.start &&
        candidate.every((cell, i) =>
          cell >= 0 && cell < puzzle.size * puzzle.size &&
          !puzzle.walls.includes(cell) &&
          candidate.indexOf(cell) === i &&
          (i === 0 || E.areAdjacent(candidate[i - 1], cell, puzzle.size))
        );
      if (valid) {
        path = candidate.slice();
        backtracks = savedRun.backtracks || 0;
        elapsedSec = savedRun.elapsedSec || 0;
        replayingDaily = Boolean(savedRun.replaying);
      }
    } else if (puzzle.mode === 'daily' && store.daily[todayKey]?.cleared?.[puzzle.dailyIndex]) {
      // Show completed daily board softly if returning to an already cleared stage.
      path = puzzle.solution.slice();
      const stat = store.daily[todayKey].stats?.[puzzle.dailyIndex];
      elapsedSec = stat?.seconds || 0;
      backtracks = stat?.backtracks || 0;
      cleared = true;
    }

    saveStore();
    renderBoardBase();
    clearHint();
    updateHeaderIndicators();
    updateClearBanner();
    startTimerIfNeeded();
  }

  function handleCleared() {
    cleared = true;
    replayingDaily = false;
    resetSnapshot = null;
    dragging = false;
    stopTimer();
    clearHint();
    playClearChord();

    if (puzzle.mode === 'daily') {
      const rec = ensureDailyRecord(puzzle.dateKey);
      const prevStat = rec.stats[puzzle.dailyIndex];
      rec.cleared[puzzle.dailyIndex] = true;
      if (!prevStat || elapsedSec < prevStat.seconds || (elapsedSec === prevStat.seconds && backtracks < prevStat.backtracks)) {
        rec.stats[puzzle.dailyIndex] = { seconds: elapsedSec, backtracks };
      }
    } else {
      store.endlessCleared = (store.endlessCleared || 0) + 1;
    }

    store.activeRun = null;
    if (store.runs) delete store.runs[currentPuzzleKey()];
    saveStore();
    updatePathVisuals(path[path.length - 1]);
    updateHeaderIndicators();
    updateClearBanner();
  }

  function attemptStepTo(cell) {
    if (cleared || cell < 0 || cell >= puzzle.size * puzzle.size || wallSet.has(cell)) return false;
    const head = path[path.length - 1];
    if (cell === head) return false;

    const existingIdx = path.indexOf(cell);
    if (existingIdx !== -1) {
      // Seamless backtrack to an earlier tile on the current line.
      if (existingIdx < path.length - 1) {
        const removed = path.length - 1 - existingIdx;
        path.length = existingIdx + 1;
        backtracks += removed;
        playBackNote();
        clearHint();
        updatePathVisuals(cell);
        syncActiveRun();
        return true;
      }
      return false;
    }

    if (!E.areAdjacent(head, cell, puzzle.size)) return false;
    path.push(cell);
    clearHint();
    updatePathVisuals(cell);
    startTimerIfNeeded();

    if (path.length === puzzle.walkable) {
      handleCleared();
    } else {
      playStepNote(path.length, puzzle.walkable);
      syncActiveRun();
    }
    return true;
  }

  function moveAlongSteps(targetCell) {
    if (cleared || targetCell < 0 || targetCell >= puzzle.size * puzzle.size) return;
    const head = path[path.length - 1];
    if (targetCell === head) return;
    const existingIdx = path.indexOf(targetCell);
    if (existingIdx !== -1 && existingIdx < path.length - 1) {
      attemptStepTo(targetCell);
      return;
    }
    const steps = E.gridStepBetween(head, targetCell, puzzle.size);
    for (const s of steps) {
      if (wallSet.has(s)) break;
      const moved = attemptStepTo(s);
      if (!moved || cleared) break;
    }
  }

  function cellFromPointerEvent(event) {
    const rect = dom.boardSvg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return -1;
    const vx = ((event.clientX - rect.left) / rect.width) * boardGeom.view;
    const vy = ((event.clientY - rect.top) / rect.height) * boardGeom.view;
    const { size, pad, gap, cell } = boardGeom;
    const stride = cell + gap;
    const col = Math.floor((vx - pad + gap * 0.45) / stride);
    const row = Math.floor((vy - pad + gap * 0.45) / stride);
    if (col < 0 || col >= size || row < 0 || row >= size) return -1;
    return row * size + col;
  }

  function pulseGuide() {
    const target = path.length > 1 ? headEl : startGroupEl;
    if (target) {
      target.classList.remove('is-pulse');
      void target.getBoundingClientRect();
      target.classList.add('is-pulse');
    }
    hintMessageState = { kind: 'muted', key: path.length > 1 ? 'dragFromHead' : 'dragFromStart' };
    updateStatusText();
  }

  function bindBoardEvents() {
    const svg = dom.boardSvg;
    svg.addEventListener('pointerdown', event => {
      if (event.button !== undefined && event.button !== 0 && event.pointerType === 'mouse') return;
      ensureAudio();
      if (cleared) return;
      const cell = cellFromPointerEvent(event);
      if (cell < 0) return;
      if (wallSet.has(cell)) {
        pulseGuide();
        return;
      }

      const head = path[path.length - 1];
      const onPathIdx = path.indexOf(cell);

      if (cell === head || E.areAdjacent(head, cell, puzzle.size) || (onPathIdx !== -1 && onPathIdx < path.length - 1)) {
        resetSnapshot = null;
        dragging = true;
        activePointerId = event.pointerId;
        try { svg.setPointerCapture(event.pointerId); } catch { /* ignore */ }
        if (cell !== head) attemptStepTo(cell);
        event.preventDefault();
      } else {
        pulseGuide();
      }
    });

    svg.addEventListener('pointermove', event => {
      if (!dragging || event.pointerId !== activePointerId || cleared) return;
      const cell = cellFromPointerEvent(event);
      if (cell >= 0) moveAlongSteps(cell);
      event.preventDefault();
    });

    const endDrag = event => {
      if (event.pointerId !== activePointerId) return;
      dragging = false;
      activePointerId = null;
    };
    svg.addEventListener('pointerup', endDrag);
    svg.addEventListener('pointercancel', endDrag);
  }

  function triggerHint() {
    if (cleared) {
      hintMessageState = { kind: 'ok', key: 'alreadySolved' };
      updateStatusText();
      return;
    }
    const res = E.findCompletionFrom(puzzle, path);
    if (res.status === 'ok' && res.path && res.path.length > path.length) {
      hintCells = res.path.slice(Math.max(0, path.length - 1), path.length + 2);
      backtrackHighlight = -1;
      hintMessageState = { kind: 'ok', key: 'hintShown' };
    } else if (res.status === 'deadend') {
      hintCells = [];
      const backIdx = Math.max(0, res.backtrackTo);
      const backSteps = Math.max(1, path.length - 1 - backIdx);
      backtrackHighlight = path[backIdx];
      hintMessageState = { kind: 'warn', key: 'deadEnd', n: backSteps };
    } else {
      hintCells = [];
      const backIdx = Number.isInteger(res.backtrackTo) ? Math.max(0, Math.min(path.length - 1, res.backtrackTo)) : -1;
      if (backIdx >= 0 && backIdx < path.length - 1) {
        backtrackHighlight = path[backIdx];
        const backSteps = Math.max(1, path.length - 1 - backIdx);
        hintMessageState = { kind: 'warn', key: 'deadEnd', n: backSteps };
      } else {
        backtrackHighlight = -1;
        hintMessageState = { kind: 'warn', key: 'hintUnknown' };
      }
    }
    updateHintOverlay();
    updateStatusText();
  }

  function undoReset() {
    if (!resetSnapshot || resetSnapshot.key !== currentPuzzleKey()) return;
    stopTimer();
    path = resetSnapshot.path.slice();
    backtracks = resetSnapshot.backtracks;
    elapsedSec = resetSnapshot.elapsedSec;
    cleared = resetSnapshot.cleared;
    replayingDaily = resetSnapshot.replayingDaily;
    resetSnapshot = null;
    hideToast();
    clearHint();
    updatePathVisuals(path[path.length - 1]);
    updateClearBanner();
    syncActiveRun();
    startTimerIfNeeded();
  }

  function resetCurrent() {
    const canRestore = path.length > 3 || cleared;
    if (canRestore) {
      resetSnapshot = {
        key: currentPuzzleKey(),
        path: path.slice(),
        backtracks,
        elapsedSec,
        cleared,
        replayingDaily
      };
    } else {
      resetSnapshot = null;
    }
    stopTimer();
    replayingDaily = puzzle.mode === 'daily' && Boolean(store.daily[todayKey]?.cleared?.[puzzle.dailyIndex]);
    path = [puzzle.start];
    backtracks = 0;
    elapsedSec = 0;
    cleared = false;
    clearHint();
    updatePathVisuals(puzzle.start);
    updateClearBanner();
    syncActiveRun();
    if (canRestore) {
      const t = getWords();
      showToast(t.resetDone, {
        actionText: t.undo,
        onAction: undoReset,
        duration: 3600
      });
    }
  }

  function goNext() {
    if (puzzle.mode === 'daily') {
      if (store.dailyIndex < 2) {
        loadPuzzle({ mode: 'daily', dailyIndex: store.dailyIndex + 1, preserveRun: true });
      } else {
        const rec = store.daily[todayKey];
        const nextUnfinished = [0, 1, 2].find(i => !rec?.cleared?.[i]);
        if (nextUnfinished !== undefined) {
          loadPuzzle({ mode: 'daily', dailyIndex: nextUnfinished, preserveRun: true });
        } else {
          loadPuzzle({ mode: 'endless', size: store.endlessSize, seed: E.randomSeedCode(), preserveRun: false });
        }
      }
    } else {
      loadPuzzle({ mode: 'endless', size: store.endlessSize, seed: E.randomSeedCode(), preserveRun: false });
    }
  }

  // Share dialog & offline canvas card generator.
  function renderShareCard() {
    const canvas = dom.shareCanvas;
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const rec = store.daily[todayKey];
    const streak = E.computeDailyStreak(store.daily, todayKey);
    const t = getWords();

    // Paper backdrop.
    ctx.fillStyle = '#f6f4ee';
    ctx.fillRect(0, 0, w, h);

    // Inner quiet card frame.
    ctx.fillStyle = '#fdfcf7';
    ctx.strokeStyle = '#d6d3c8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(24, 24, w - 48, h - 48, 20);
    ctx.fill();
    ctx.stroke();

    // Title & meta.
    ctx.fillStyle = '#252824';
    ctx.font = '600 30px system-ui, -apple-system, sans-serif';
    ctx.fillText(t.appTitle, 56, 82);

    ctx.fillStyle = '#5c6058';
    ctx.font = '500 20px ui-monospace, SFMono-Regular, monospace';
    const sub = puzzle.mode === 'daily'
      ? `${todayKey} · ${t.streakLabel} ${streak}`
      : `${t.modeEndless} ${puzzle.size}×${puzzle.size} · #${puzzle.seedCode}`;
    ctx.fillText(sub, 56, 118);

    // Mini grid preview(s).
    if (puzzle.mode === 'daily') {
      E.DAILY_SIZES.forEach((sz, idx) => {
        const box = 148;
        const bx = 56 + idx * (box + 28);
        const by = 158;
        const puz = E.getDailyPuzzle(todayKey, idx);
        const isDone = Boolean(rec?.cleared?.[idx]);
        drawMiniBoard(ctx, puz, bx, by, box, isDone);

        ctx.fillStyle = isDone ? '#1e372b' : '#5c6058';
        ctx.font = '600 18px ui-monospace, SFMono-Regular, monospace';
        const stat = rec?.stats?.[idx];
        const caption = isDone && stat
          ? `${sz}×${sz} · ${E.formatDuration(stat.seconds)}`
          : `${sz}×${sz} · —`;
        ctx.fillText(caption, bx + 4, by + box + 30);
      });
    } else {
      drawMiniBoard(ctx, puzzle, 56, 154, 186, cleared, path);
      ctx.fillStyle = '#252824';
      ctx.font = '600 28px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(`${path.length} / ${puzzle.walkable}`, 286, 224);
      ctx.fillStyle = '#5c6058';
      ctx.font = '500 20px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(`${E.formatDuration(elapsedSec)} · ↩${backtracks}`, 286, 266);
      ctx.fillText(`${t.seedLabel} #${puzzle.seedCode}`, 286, 304);
    }

    // Quiet attribution footer.
    ctx.fillStyle = '#6f736b';
    ctx.font = '500 17px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText('peterkuo.github.io/one-stroke', 56, h - 50);
    ctx.textAlign = 'right';
    ctx.fillText(`${RELEASE} · Beta  by TaiOne`, w - 56, h - 50);
    ctx.textAlign = 'left';
  }

  function drawMiniBoard(ctx, puz, x, y, sizePx, showSolution, customPath) {
    const pad = 10;
    const gap = puz.size === 4 ? 5 : 4;
    const cell = (sizePx - pad * 2 - gap * (puz.size - 1)) / puz.size;
    const walls = new Set(puz.walls);

    ctx.fillStyle = '#f6f4ee';
    ctx.strokeStyle = '#dfdcd1';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, sizePx, sizePx, 12);
    ctx.fill();
    ctx.stroke();

    for (let i = 0; i < puz.size * puz.size; i++) {
      const r = Math.floor(i / puz.size), c = i % puz.size;
      const tx = x + pad + c * (cell + gap);
      const ty = y + pad + r * (cell + gap);
      ctx.fillStyle = walls.has(i) ? '#d6d3c8' : (showSolution ? '#e0e8e1' : '#ebe8de');
      ctx.beginPath();
      ctx.roundRect(tx, ty, cell, cell, 4);
      ctx.fill();
    }

    const line = customPath && customPath.length > 1 ? customPath : (showSolution ? puz.solution : []);
    if (line.length > 1) {
      ctx.strokeStyle = '#2f5241';
      ctx.lineWidth = Math.max(4, cell * 0.28);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      line.forEach((idx, k) => {
        const r = Math.floor(idx / puz.size), c = idx % puz.size;
        const cx = x + pad + c * (cell + gap) + cell / 2;
        const cy = y + pad + r * (cell + gap) + cell / 2;
        if (k === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      });
      ctx.stroke();
    }
    const sr = Math.floor(puz.start / puz.size), sc = puz.start % puz.size;
    const sx = x + pad + sc * (cell + gap) + cell / 2;
    const sy = y + pad + sr * (cell + gap) + cell / 2;
    ctx.fillStyle = '#1e372b';
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(3, cell * 0.22), 0, Math.PI * 2);
    ctx.fill();
  }

  function openShareDialog() {
    const rec = store.daily[todayKey];
    const streak = E.computeDailyStreak(store.daily, todayKey);
    const text = E.formatShareText({
      mode: puzzle.mode,
      dateKey: todayKey,
      dailyCleared: rec?.cleared || [false, false, false],
      dailyStats: rec?.stats || [null, null, null],
      streak,
      puzzle,
      elapsedSec,
      backtracks,
      url: SITE_URL
    });
    dom.shareText.value = text;
    renderShareCard();
    dom.shareDialog.showModal();
  }

  async function copyShareText() {
    const t = getWords();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(dom.shareText.value);
        showToast(t.copied);
        return;
      }
      throw Error('Clipboard unavailable');
    } catch {
      dom.shareText.focus();
      dom.shareText.select();
      showToast(t.copyFailed);
    }
  }

  async function saveOrShareImage() {
    const t = getWords();
    const canvas = dom.shareCanvas;
    canvas.toBlob(async blob => {
      if (!blob) return;
      const fileName = puzzle.mode === 'daily'
        ? `one-stroke-${todayKey}.png`
        : `one-stroke-${puzzle.size}x${puzzle.size}-${puzzle.seedCode}.png`;
      try {
        const file = new File([blob], fileName, { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
          await navigator.share({ files: [file], title: t.appTitle });
          return;
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.setAttribute('href', url);
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(t.savedImage);
    }, 'image/png');
  }

  // Bind UI controls.
  function bindControls() {
    dom.modeDaily.addEventListener('click', () => {
      if (store.mode === 'daily') return;
      loadPuzzle({ mode: 'daily', dailyIndex: store.dailyIndex, preserveRun: true });
    });

    dom.modeEndless.addEventListener('click', () => {
      if (store.mode === 'endless') return;
      loadPuzzle({ mode: 'endless', size: store.endlessSize, seed: store.endlessSeed, preserveRun: true });
    });

    dom.dailyBtns.forEach((btn, i) => {
      btn.addEventListener('click', () => {
        loadPuzzle({ mode: 'daily', dailyIndex: i, preserveRun: true });
      });
    });

    dom.sizeBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const s = Number(btn.dataset.size);
        if (store.mode === 'endless' && store.endlessSize === s) return;
        const savedSeed = store.endlessSeeds?.[s] || E.randomSeedCode();
        loadPuzzle({ mode: 'endless', size: s, seed: savedSeed, preserveRun: true });
      });
    });

    dom.seedTag?.addEventListener('click', async () => {
      if (!puzzle || puzzle.mode !== 'endless') return;
      const t = getWords();
      const link = `${SITE_URL}#mode=endless&size=${puzzle.size}&seed=${encodeURIComponent(puzzle.seedCode)}`;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(link);
          showToast(t.seedCopied);
          return;
        }
        throw Error('Clipboard unavailable');
      } catch {
        openShareDialog();
      }
    });

    dom.seedInputBtn?.addEventListener('click', () => {
      if (dom.seedInput) dom.seedInput.value = puzzle?.seedCode || '';
      dom.seedDialog?.showModal();
      dom.seedInput?.select();
    });

    dom.seedForm?.addEventListener('submit', event => {
      event.preventDefault();
      const parsed = E.parseSeedInput(dom.seedInput?.value, store.endlessSize);
      if (!parsed) return;
      dom.seedDialog?.close();
      loadPuzzle({ mode: 'endless', size: parsed.size, seed: parsed.seed, preserveRun: true });
    });

    dom.toastAction?.addEventListener('click', () => {
      if (typeof toastActionHandler === 'function') toastActionHandler();
    });

    dom.nextEndless.addEventListener('click', () => {
      loadPuzzle({ mode: 'endless', size: store.endlessSize, seed: E.randomSeedCode(), preserveRun: false });
    });

    dom.soundBtn.addEventListener('click', () => {
      store.sound = !store.sound;
      saveStore();
      updateSoundUI();
      if (store.sound) playStepNote(3, 10);
    });

    dom.hintBtn.addEventListener('click', triggerHint);
    dom.resetBtn.addEventListener('click', resetCurrent);
    dom.shareBtn.addEventListener('click', openShareDialog);
    dom.clearShareBtn.addEventListener('click', openShareDialog);
    dom.clearNextBtn.addEventListener('click', goNext);

    dom.copyShareBtn.addEventListener('click', copyShareText);
    dom.saveShareImgBtn.addEventListener('click', saveOrShareImage);

    dom.helpBtn.addEventListener('click', () => {
      dom.helpDialog.showModal();
    });

    // Backdrop click closes dialogs cleanly.
    for (const dlg of [dom.helpDialog, dom.shareDialog, dom.seedDialog].filter(Boolean)) {
      dlg.addEventListener('click', event => {
        if (event.target === dlg) dlg.close();
      });
    }

    dom.crashReset?.addEventListener('click', () => {
      safeStorageRemove(STORAGE_KEY);
      window.history.go(0);
    });
    dom.crashReload?.addEventListener('click', () => window.history.go(0));

    // Keyboard controls (Ctrl/Cmd+S remains reserved for offline HTML download).
    document.addEventListener('keydown', event => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const tag = event.target?.tagName;
      if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (event.key === 'Escape') {
        if (dom.helpDialog.open) dom.helpDialog.close();
        if (dom.shareDialog.open) dom.shareDialog.close();
        if (dom.seedDialog?.open) dom.seedDialog.close();
        return;
      }
      if (dom.helpDialog.open || dom.shareDialog.open || dom.seedDialog?.open) return;

      const key = event.key;
      if (key === '?') {
        event.preventDefault();
        dom.helpDialog.showModal();
        return;
      }
      const lower = key.toLowerCase();
      if (cleared && (key === 'Enter' || lower === 'n')) {
        event.preventDefault();
        goNext();
        return;
      }
      if (lower === 'm') { dom.soundBtn.click(); return; }
      if (lower === 'h') { triggerHint(); return; }
      if (lower === 'r') { resetCurrent(); return; }
      if (lower === 'z' || key === 'Backspace') {
        if (path.length === 1 && !cleared && resetSnapshot) {
          event.preventDefault();
          undoReset();
          return;
        }
        if (path.length > 1 && !cleared) {
          event.preventDefault();
          attemptStepTo(path[path.length - 2]);
        }
        return;
      }
      const deltas = {
        ArrowUp: -puzzle.size, w: -puzzle.size,
        ArrowDown: puzzle.size, s: puzzle.size,
        ArrowLeft: -1, a: -1,
        ArrowRight: 1, d: 1
      };
      const delta = deltas[key] ?? deltas[lower];
      if (delta !== undefined && !cleared) {
        event.preventDefault();
        const head = path[path.length - 1];
        const hr = Math.floor(head / puzzle.size), hc = head % puzzle.size;
        const next = head + delta;
        if (next < 0 || next >= puzzle.size * puzzle.size) return;
        const nr = Math.floor(next / puzzle.size), nc = next % puzzle.size;
        if (Math.abs(hr - nr) + Math.abs(hc - nc) === 1) attemptStepTo(next);
      }
    });

    // Expose safe update guard to site.js.
    window.__oneStrokeCanUpdate = () => cleared || path.length <= 1;

    // Rollover check when returning to tab on a new calendar day.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        const nowKey = E.getLocalDateKey();
        if (nowKey !== todayKey && puzzle?.mode === 'daily') {
          loadPuzzle({ mode: 'daily', dailyIndex: 0, preserveRun: true });
        }
      }
    });
  }

  // Initialization.
  if (dom.versionNum && typeof RELEASE === 'string') {
    dom.versionNum.textContent = `${RELEASE} · Beta`;
  }
  buildLanguageSelect();
  bindControls();
  bindBoardEvents();

  const deepLink = E.parseHashParams(location.hash);
  if (deepLink?.mode === 'endless') {
    loadPuzzle({
      mode: 'endless',
      size: deepLink.size,
      seed: deepLink.seed || E.randomSeedCode(),
      preserveRun: false
    });
  } else if (deepLink?.mode === 'daily') {
    loadPuzzle({ mode: 'daily', dailyIndex: 0, preserveRun: true });
  } else if (store.mode === 'endless') {
    loadPuzzle({ mode: 'endless', size: store.endlessSize, seed: store.endlessSeed, preserveRun: true });
  } else {
    loadPuzzle({ mode: 'daily', dailyIndex: store.dailyIndex, preserveRun: true });
  }

  updateSoundUI();
  applyLanguage(resolveInitialLang());
})();
