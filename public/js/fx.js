// ═══════════════════════════════════════════════════════
// FX — Animations, Haptics & Sounds
// Web Audio API synthesis — no audio files needed.
// ═══════════════════════════════════════════════════════

const FX = (() => {
  // ── AUDIO CONTEXT ─────────────────────────────────────
  let _ctx = null;
  let _muted = false;
  let _masterGain = null;
  let _userActivated = false;
  let _iosAudioSessionUnlocked = false;

  function _hasUserActivation() {
    return _userActivated || !!(navigator.userActivation && navigator.userActivation.hasBeenActive);
  }

  function _getCtx() {
    if (!_hasUserActivation()) return null;
    if (!_ctx) {
      try {
        _ctx = new (window.AudioContext || window.webkitAudioContext)();
        _masterGain = _ctx.createGain();
        _masterGain.gain.value = 0.6;
        _masterGain.connect(_ctx.destination);
      } catch (e) { return null; }
    }
    if (_ctx.state === 'suspended') _ctx.resume().catch(() => {});
    return _ctx;
  }

  function _unlockFromGesture() {
    _userActivated = true;

    // Switch iOS audio session to media/playback category. This must happen
    // inside a real gesture, so keep it in the unlock path only.
    if (!_iosAudioSessionUnlocked) {
      _iosAudioSessionUnlocked = true;
      const silence = new Audio(
        'data:audio/wav;base64,' +
        'UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA='
      );
      silence.play().catch(() => {});
    }

    _getCtx();
  }

  // ── HAPTICS ───────────────────────────────────────────
  function _vibrate(pattern) {
    if (!_hasUserActivation()) return;
    try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (_) {}
  }

  // ── SYNTH HELPERS ─────────────────────────────────────
  function _tone(freq, duration, type = 'sine', volume = 0.5, when = 0) {
    const ctx = _getCtx();
    if (!ctx || _muted) return;
    const now = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain); gain.connect(_masterGain);
    osc.start(now); osc.stop(now + duration + 0.02);
  }

  function _glide(fFrom, fTo, dur, type = 'sine', vol = 0.4, when = 0) {
    const ctx = _getCtx();
    if (!ctx || _muted) return;
    const now = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(fFrom, now);
    osc.frequency.linearRampToValueAtTime(fTo, now + dur);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.04);
    osc.connect(g); g.connect(_masterGain);
    osc.start(now); osc.stop(now + dur + 0.06);
  }

  // ── TILE CLACK — three-layer ceramic synthesis ─────────
  // Transient snap + ceramic body resonance + table thud.
  // volume: 0–1. delayS: seconds from now.
  // rackHit: true = higher resonance (hitting a wooden rack),
  //          false = lower resonance (landing on flat table/pool)
  function _tileClack(volume = 0.52, delayS = 0, rackHit = false) {
    const ctx = _getCtx();
    if (!ctx || _muted) return;
    const T = ctx.currentTime + delayS;

    // --- Layer 1: initial transient "tick" (first 2ms) ---
    {
      const len  = Math.ceil(ctx.sampleRate * 0.002);
      const buf  = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1);
      const src = ctx.createBufferSource(); src.buffer = buf;
      const hp  = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 5000;
      const g   = ctx.createGain();
      g.gain.setValueAtTime(volume * 0.9, T);
      g.gain.exponentialRampToValueAtTime(0.001, T + 0.003);
      src.connect(hp); hp.connect(g); g.connect(_masterGain);
      src.start(T); src.stop(T + 0.005);
    }

    // --- Layer 2: sharp click body (8ms shaped noise) ---
    {
      const len  = Math.ceil(ctx.sampleRate * 0.010);
      const buf  = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++)
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.8);
      const src  = ctx.createBufferSource(); src.buffer = buf;
      const hp   = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2800;
      const peak = ctx.createBiquadFilter(); peak.type = 'peaking';
      peak.frequency.value = rackHit ? 4500 : 3500;
      peak.Q.value = 1.4; peak.gain.value = 9;
      const g = ctx.createGain();
      g.gain.setValueAtTime(volume, T + 0.001);
      g.gain.exponentialRampToValueAtTime(0.001, T + 0.013);
      src.connect(hp); hp.connect(peak); peak.connect(g); g.connect(_masterGain);
      src.start(T + 0.001); src.stop(T + 0.016);
    }

    // --- Layer 3: ceramic body resonance (frequency-swept sine) ---
    {
      const bodyFreq = rackHit ? 920 : 650;
      const bodyEnd  = rackHit ? 420 : 280;
      const bodyDur  = rackHit ? 0.055 : 0.080;
      // Tiny randomisation so repeated hits feel organic
      const jitter   = 1 + (Math.random() - 0.5) * 0.12;
      const osc = ctx.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(bodyFreq * jitter, T);
      osc.frequency.exponentialRampToValueAtTime(bodyEnd, T + bodyDur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(volume * 0.42, T + 0.002);
      g.gain.exponentialRampToValueAtTime(0.001, T + bodyDur + 0.01);
      osc.connect(g); g.connect(_masterGain);
      osc.start(T); osc.stop(T + bodyDur + 0.02);
    }

    // --- Layer 4: table/rack thud (low-freq impact) ---
    {
      const len  = Math.ceil(ctx.sampleRate * 0.040);
      const buf  = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++)
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.10));
      const src = ctx.createBufferSource(); src.buffer = buf;
      const lp  = ctx.createBiquadFilter(); lp.type = 'lowpass';
      lp.frequency.value = rackHit ? 350 : 220;
      const g = ctx.createGain();
      g.gain.setValueAtTime(volume * 0.60, T);
      g.gain.exponentialRampToValueAtTime(0.001, T + 0.048);
      src.connect(lp); lp.connect(g); g.connect(_masterGain);
      src.start(T); src.stop(T + 0.055);
    }
  }

  // Slide sound: tile being drawn out of the wall
  function _tileSlide(volume = 0.18) {
    const ctx = _getCtx();
    if (!ctx || _muted) return;
    const T   = ctx.currentTime;
    const len = Math.ceil(ctx.sampleRate * 0.050);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d   = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = (i / len) * Math.pow(1 - i / len, 0.6);
      d[i] = (Math.random() * 2 - 1) * env;
    }
    const src = ctx.createBufferSource(); src.buffer = buf;
    const bp  = ctx.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.value = 4000; bp.Q.value = 1.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(volume, T);
    g.gain.exponentialRampToValueAtTime(0.001, T + 0.055);
    src.connect(bp); bp.connect(g); g.connect(_masterGain);
    src.start(T); src.stop(T + 0.060);
  }

  // Crisp ceramic tap for discard landing
  // Sharp decisive click — tile placed firmly on the table surface.
  function _discardThud(volume = 0.38) {
    const ctx = _getCtx();
    if (!ctx || _muted) return;
    const T = ctx.currentTime;

    // Layer 1: sharp initial crack
    {
      const len  = Math.ceil(ctx.sampleRate * 0.004);
      const buf  = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++)
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.0);
      const src = ctx.createBufferSource(); src.buffer = buf;
      const hp  = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3500;
      const g   = ctx.createGain();
      g.gain.setValueAtTime(volume * 0.85, T);
      g.gain.exponentialRampToValueAtTime(0.001, T + 0.006);
      src.connect(hp); hp.connect(g); g.connect(_masterGain);
      src.start(T); src.stop(T + 0.008);
    }

    // Layer 2: mid-range body click
    {
      const len  = Math.ceil(ctx.sampleRate * 0.012);
      const buf  = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++)
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.5);
      const src = ctx.createBufferSource(); src.buffer = buf;
      const bp  = ctx.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.value = 2200; bp.Q.value = 1.8;
      const g   = ctx.createGain();
      g.gain.setValueAtTime(volume * 0.70, T + 0.001);
      g.gain.exponentialRampToValueAtTime(0.001, T + 0.016);
      src.connect(bp); bp.connect(g); g.connect(_masterGain);
      src.start(T + 0.001); src.stop(T + 0.018);
    }

    // Layer 3: short ceramic ring
    {
      const jitter = 1 + (Math.random() - 0.5) * 0.1;
      const osc = ctx.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(780 * jitter, T);
      osc.frequency.exponentialRampToValueAtTime(320, T + 0.07);
      const g = ctx.createGain();
      g.gain.setValueAtTime(volume * 0.35, T + 0.001);
      g.gain.exponentialRampToValueAtTime(0.001, T + 0.075);
      osc.connect(g); g.connect(_masterGain);
      osc.start(T); osc.stop(T + 0.080);
    }
  }

  // ── NAMED SOUND EVENTS ────────────────────────────────
  function soundTilePick()    { _tileClack(0.20, 0, true);  }
  function soundTileDeselect(){ _tileClack(0.13, 0, true);  }

  function soundPung() {
    _tileClack(0.48, 0.00); _tileClack(0.42, 0.07); _tileClack(0.37, 0.14);
    _tone(523, 0.10, 'triangle', 0.22, 0.06);
    _tone(784, 0.18, 'triangle', 0.20, 0.20);
  }
  function soundChow() {
    _tileClack(0.44, 0.00); _tileClack(0.38, 0.07);
    _tone(440, 0.09, 'triangle', 0.18, 0.04);
    _tone(550, 0.13, 'triangle', 0.16, 0.10);
  }
  function soundBonus() {
    [0, 0.07, 0.14].forEach((d, i) => _tone([880, 1108, 1320][i], 0.18, 'sine', 0.22, d));
  }
  function soundMahjongDeclare() {
    [392, 523, 659, 784, 1047].forEach((f, i) => _tone(f, 0.25, 'triangle', 0.30 - i * 0.02, i * 0.09));
    _tileClack(0.30, 0.06);
  }
  function soundWin() {
    [523, 659, 784].forEach((f, i)  => _tone(f, 0.30, 'triangle', 0.30, i * 0.03));
    [659, 784, 988].forEach((f, i)  => _tone(f, 0.40, 'triangle', 0.28, 0.35 + i * 0.03));
    [784, 988, 1175].forEach((f, i) => _tone(f, 0.55, 'triangle', 0.25, 0.70 + i * 0.03));
    _glide(400, 800, 0.8, 'sine', 0.10, 0);
  }
  function soundInvalid() {
    _tone(200, 0.15, 'sawtooth', 0.25, 0);
    _tone(150, 0.20, 'sawtooth', 0.22, 0.12);
    _tone(100, 0.28, 'sawtooth', 0.18, 0.25);
  }
  function soundDeclWindow() {
    _tone(880, 0.08, 'sine', 0.22, 0);
    _tone(1100, 0.10, 'sine', 0.18, 0.06);
  }
  function soundYourTurn() {
    _tone(660, 0.12, 'sine', 0.20, 0);
    _tone(880, 0.15, 'sine', 0.18, 0.10);
  }

  // ── HAPTIC PATTERNS ───────────────────────────────────
  const HAPTICS = {
    tilePick: [15], tileDeselect: [8], discard: [25], draw: [18],
    pung: [20, 40, 30], chow: [15, 30, 20], bonus: [10, 20, 10, 20, 10],
    mahjong: [30, 50, 60, 50, 80], win: [50, 80, 50, 80, 50, 100, 150],
    invalid: [80, 30, 80], declWindow: [12, 20, 12], yourTurn: [20, 30, 20],
  };

  // ── ANIMATION HELPERS ─────────────────────────────────
  function _flash(el, cls, durationMs = 600) {
    if (!el) return;
    el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), durationMs);
  }

  // On iOS Safari, getBoundingClientRect() returns layout-viewport coords but
  // position:fixed uses the visual viewport as origin. When the browser chrome
  // (URL bar) is visible, offsetLeft/offsetTop are non-zero and the fly tile
  // appears displaced without this adjustment.
  function _vvAdjust(x, y) {
    const vv = window.visualViewport;
    if (!vv) return { x, y };
    return { x: x - vv.offsetLeft, y: y - vv.offsetTop };
  }

  // Particle burst — small colored geometric shapes, no emoji
  const _PARTICLE_COLORS = [
    'var(--rose)', 'var(--gold)', 'var(--teal)',
    'var(--rose-lt)', 'var(--gold-lt)', 'var(--teal-lt)',
  ];
  const _PARTICLE_SHAPES = ['circle', 'diamond', 'circle', 'circle', 'diamond', 'circle'];

  function _burst(el, _ignored, count = 6) {
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const { x: cx, y: cy } = _vvAdjust(rect.left + rect.width / 2, rect.top + rect.height / 2);
    for (let i = 0; i < count; i++) {
      const p = document.createElement('div');
      p.className = 'fx-particle';
      const angle = Math.PI * 2 * i / count + (Math.random() - 0.5) * 0.8;
      const dist  = 38 + Math.random() * 48;
      const color = _PARTICLE_COLORS[i % _PARTICLE_COLORS.length];
      const shape = _PARTICLE_SHAPES[i % _PARTICLE_SHAPES.length];
      const size  = 6 + Math.random() * 5;
      p.style.cssText = [
        `left:${cx}px`, `top:${cy}px`,
        `--dx:${Math.cos(angle) * dist}px`,
        `--dy:${Math.sin(angle) * dist - 18}px`,
        `animation-delay:${Math.random() * 0.10}s`,
        `width:${size}px`, `height:${size}px`,
        `background:${color}`,
        `border-radius:${shape === 'circle' ? '50%' : '2px'}`,
        `transform:${shape === 'diamond' ? 'rotate(45deg)' : 'none'}`,
        `opacity:1`, `font-size:0`,
      ].join(';');
      document.body.appendChild(p);
      p.addEventListener('animationend', () => p.remove(), { once: true });
    }
  }

  function _ripple(el) {
    if (!el) return;
    const r = document.createElement('span'); r.className = 'fx-ripple';
    el.style.position = 'relative'; el.style.overflow = 'hidden';
    el.appendChild(r);
    r.addEventListener('animationend', () => r.remove(), { once: true });
  }

  // ── PARABOLIC FLYING TILE ─────────────────────────────
  // Animates a cloned tile along an arc from fromRect → toRect.
  // CSS @keyframes (compositor-thread) — no JS per frame, no jitter.
  // The real tileEl (if provided) is hidden during flight then revealed.

  // Inject the shared @keyframes once on first use.
  function _ensureFlyKeyframes() {
    if (document.getElementById('fx-fly-keyframes')) return;
    const style = document.createElement('style');
    style.id = 'fx-fly-keyframes';
    // translate3d (not translate) forces GPU compositor layer
    style.textContent = `
      @keyframes fx-fly-arc {
        0%   { transform: translate3d(0px, 0px, 0); }
        40%  { transform: translate3d(calc(var(--fly-dx) * 0.4), calc(var(--fly-dy) * 0.4 - var(--fly-arc)), 0); }
        100% { transform: translate3d(var(--fly-dx), var(--fly-dy), 0); }
      }
    `;
    document.head.appendChild(style);
  }

  // Lightweight tile placeholder for the flying clone.
  // Uses CSS only — no SVG, no rasterization per frame.
  function _lightTileHtml(w, h, facedown = false) {
    if (facedown) {
      const css = getComputedStyle(document.body);
      const backA = css.getPropertyValue('--tile-back-a').trim() || '#2c3e5a';
      const backB = css.getPropertyValue('--tile-back-b').trim() || '#4a6080';
      return `<div style="width:${w}px;height:${h}px;background:linear-gradient(145deg,${backA},${backB});border-radius:8px;border:1.5px solid ${backA};box-shadow:0 3px 8px rgba(44,32,24,0.20);display:flex;align-items:center;justify-content:center;"><div style="width:60%;height:60%;border:2px solid rgba(255,255,255,0.20);border-radius:4px;"></div></div>`;
    }
    return `<div style="width:${w}px;height:${h}px;background:#fdfaf5;border-radius:8px;border:1px solid #ddd5c0;box-shadow:0 3px 8px rgba(44,32,24,0.18);"></div>`;
  }

  function _flyTile({ fromRect, toRect, durationMs = 280, arcHeight = 40, facedown = false, tileEl = null, keepHidden = false, cloneTileEl = false, onLand = null }) {
    if (!fromRect || !toRect) { if (tileEl && !keepHidden) { tileEl.style.opacity = ''; tileEl.style.visibility = ''; } if (onLand) onLand(); return; }

    _ensureFlyKeyframes();

    // Hide real tile during flight
    if (tileEl) { tileEl.style.opacity = '0'; tileEl.style.visibility = 'hidden'; }

    const dx   = (toRect.left + (toRect.width  - fromRect.width)  / 2) - fromRect.left;
    const dy   = (toRect.top  + (toRect.height - fromRect.height) / 2) - fromRect.top;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const arc  = Math.min(arcHeight, dist * 0.30);

    const vp = _vvAdjust(fromRect.left, fromRect.top);

    const fly = document.createElement('div');
    fly.className = 'fx-fly-tile';
    fly.style.cssText = `
      position:fixed; z-index:9998; pointer-events:none;
      left:${vp.x}px; top:${vp.y}px;
      width:${fromRect.width}px; height:${fromRect.height}px;
      transform-origin:center center;
      will-change:transform;
      --fly-dx:${dx}px; --fly-dy:${dy}px; --fly-arc:${arc}px;
      animation: fx-fly-arc ${durationMs}ms cubic-bezier(0.25,0.46,0.45,0.94) forwards;
    `;
    if (!facedown && cloneTileEl && tileEl) {
      const clone = tileEl.cloneNode(true);
      clone.classList.remove('selected', 'dragging');
      clone.style.width = '100%';
      clone.style.height = '100%';
      clone.style.margin = '0';
      clone.style.zoom = '1';
      clone.style.transform = 'none';
      clone.style.pointerEvents = 'none';
      const svg = clone.querySelector('svg');
      if (svg) {
        svg.style.width = '100%';
        svg.style.height = '100%';
      }
      fly.appendChild(clone);
    } else {
      fly.innerHTML = _lightTileHtml(fromRect.width, fromRect.height, facedown);
    }
    document.body.appendChild(fly);

    // Reveal real tile just before the clone is removed to avoid a pop
    // (unless keepHidden=true, e.g. discard — tile is leaving the hand permanently)
    const revealDelay = Math.max(0, durationMs - 16);
    setTimeout(() => {
      fly.remove();
      if (tileEl && !keepHidden) { tileEl.style.opacity = ''; tileEl.style.visibility = ''; }
      if (onLand) onLand();
    }, revealDelay);
  }

  // ── DOM POSITION HELPERS ──────────────────────────────

  // The wall pill in the header (source for all draws)
  function _wallPillRect() {
    const el = document.querySelector('.wall-pill');
    return el ? el.getBoundingClientRect() : null;
  }

  function _exchangePanelRect() {
    const el = document.getElementById('exchangePanel');
    return el ? el.getBoundingClientRect() : null;
  }

  function _exchangeIncomingRect() {
    const el = document.getElementById('exchangeIncomingPanel');
    return el ? el.getBoundingClientRect() : _exchangePanelRect();
  }

  function _exchangeOutgoingRect() {
    const el = document.getElementById('exchangeOutgoingPanel');
    return el ? el.getBoundingClientRect() : _exchangePanelRect();
  }

  function _exchangeSlotRect(panelId, slotIndex) {
    const panel = document.getElementById(panelId);
    if (!panel) return null;
    const slots = panel.querySelectorAll('.exchange-slot-box');
    const slot = slots[slotIndex];
    if (slot) return slot.getBoundingClientRect();
    return panel.getBoundingClientRect();
  }

  function _incomingSlotRect(slotIndex) {
    // On mobile landscape the exchange panel is hidden; tiles live in the pool instead
    if (window.innerHeight <= 500) {
      const r = _exchangeSlotRect('mobileIncomingSlots', slotIndex);
      if (_rectVisible(r)) return r;
    }
    return _exchangeSlotRect('exchangeIncomingPanel', slotIndex);
  }

  function _outgoingSlotRect(slotIndex) {
    if (window.innerHeight <= 500) {
      const r = _exchangeSlotRect('mobileOutgoingSlots', slotIndex);
      if (_rectVisible(r)) return r;
    }
    return _exchangeSlotRect('exchangeOutgoingPanel', slotIndex);
  }

  function _rectVisible(rect) {
    return !!(rect && rect.width > 0 && rect.height > 0);
  }

  function _virtualExchangeSectionRect(kind) {
    // On mobile landscape the exchange panel is hidden; use the actual pool section rects
    if (window.innerHeight <= 500) {
      const panelId = kind === 'incoming' ? 'mobileIncomingPanel' : 'mobileOutgoingPanel';
      const el = document.getElementById(panelId);
      const r = el ? el.getBoundingClientRect() : null;
      if (_rectVisible(r)) return r;
    }

    const panelRect = _exchangePanelRect();
    if (!_rectVisible(panelRect)) return null;

    const gap = 10;
    const sectionWidth = Math.max(72, (panelRect.width - gap) / 2);
    const sectionHeight = Math.max(72, panelRect.height - 12);
    const top = panelRect.top + (panelRect.height - sectionHeight) / 2;

    if (kind === 'incoming') {
      return {
        left: panelRect.left,
        top,
        width: sectionWidth,
        height: sectionHeight,
      };
    }

    return {
      left: panelRect.right - sectionWidth,
      top,
      width: sectionWidth,
      height: sectionHeight,
    };
  }

  function _virtualExchangeSlotRect(kind, slotIndex = 0, total = 3) {
    const sectionRect = _virtualExchangeSectionRect(kind);
    if (!_rectVisible(sectionRect)) return null;
    const tileW = 31;
    const tileH = 44;
    const idx = Math.max(0, Math.min(slotIndex, total - 1));
    const frac = total === 1 ? 0.5 : (idx + 1) / (total + 1);
    return {
      left: sectionRect.left + sectionRect.width * frac - tileW / 2,
      top: sectionRect.top + sectionRect.height / 2 - tileH / 2,
      width: tileW,
      height: tileH,
    };
  }

  // Get the panel rect for a given actual seat, via display map
  function _panelRectForSeat(seat) {
    const slot = window.getSeatDisplaySlot ? window.getSeatDisplaySlot(seat) : seat;
    let el = document.getElementById(`hand-${slot}`);
    if (!el || el.getBoundingClientRect().width === 0) el = document.getElementById(`panel-${slot}`);
    return el ? el.getBoundingClientRect() : null;
  }

  // Helper to center a WxH rect within a larger rect
  function _centerIn(outer, w, h) {
    return { left: outer.left + (outer.width - w) / 2, top: outer.top + (outer.height - h) / 2, width: w, height: h };
  }

  function _rackAnchorRect(actualSeat, slotIndex = 0, total = 3) {
    const slot = window.getSeatDisplaySlot ? window.getSeatDisplaySlot(actualSeat) : actualSeat;
    const handEl = document.getElementById(`hand-${slot}`);
    const fallbackEl = document.getElementById(`panel-${slot}`);
    const handRect = handEl ? handEl.getBoundingClientRect() : null;
    const useHand = !!(handRect && handRect.width > 24 && handRect.height > 24);
    const baseEl = useHand ? handEl : fallbackEl;
    if (!baseEl) return null;
    const rect = baseEl.getBoundingClientRect();
    const tileW = slot === 'south' ? 44 : slot === 'north' ? 31 : 23;
    const tileH = slot === 'south' ? 62 : slot === 'north' ? 44 : 32;
    const idx = Math.max(0, Math.min(slotIndex, total - 1));
    const frac = total === 1 ? 0.5 : (idx + 1) / (total + 1);

    if (!useHand && fallbackEl) {
      if (slot === 'south') {
        const x = rect.left + rect.width * frac - tileW / 2;
        const y = rect.top + rect.height * 0.62 - tileH / 2;
        return { left: x, top: y, width: tileW, height: tileH };
      }
      if (slot === 'north') {
        const x = rect.left + rect.width * frac - tileW / 2;
        const y = rect.top + rect.height * 0.38 - tileH / 2;
        return { left: x, top: y, width: tileW, height: tileH };
      }
      if (slot === 'east') {
        const x = rect.left + rect.width * 0.58 - tileW / 2;
        const y = rect.top + rect.height * frac - tileH / 2;
        return { left: x, top: y, width: tileW, height: tileH };
      }
      if (slot === 'west') {
        const x = rect.left + rect.width * 0.42 - tileW / 2;
        const y = rect.top + rect.height * frac - tileH / 2;
        return { left: x, top: y, width: tileW, height: tileH };
      }
    }

    if (slot === 'south' || slot === 'north') {
      const x = rect.left + rect.width * frac - tileW / 2;
      const y = rect.top + rect.height / 2 - tileH / 2;
      return { left: x, top: y, width: tileW, height: tileH };
    }

    const x = rect.left + rect.width / 2 - tileW / 2;
    const y = rect.top + rect.height * frac - tileH / 2;
    return { left: x, top: y, width: tileW, height: tileH };
  }

  function _seatTravelAnchorRect(actualSeat, slotIndex = 0, total = 3, intent = 'send') {
    const slot = window.getSeatDisplaySlot ? window.getSeatDisplaySlot(actualSeat) : actualSeat;
    const handEl = document.getElementById(`hand-${slot}`);
    const fallbackEl = document.getElementById(`panel-${slot}`);
    const handRect = handEl ? handEl.getBoundingClientRect() : null;
    const useHand = !!(handRect && handRect.width > 24 && handRect.height > 24);
    const rect = useHand ? handRect : (fallbackEl ? fallbackEl.getBoundingClientRect() : null);
    if (!_rectVisible(rect)) return null;

    const tileW = slot === 'south' ? 44 : slot === 'north' ? 31 : 23;
    const tileH = slot === 'south' ? 62 : slot === 'north' ? 44 : 32;
    const idx = Math.max(0, Math.min(slotIndex, total - 1));
    const frac = total === 1 ? 0.5 : (idx + 1) / (total + 1);

    if (slot === 'south') {
      const yFrac = intent === 'send' ? 0.28 : 0.56;
      return {
        left: rect.left + rect.width * frac - tileW / 2,
        top: rect.top + rect.height * yFrac - tileH / 2,
        width: tileW,
        height: tileH,
      };
    }

    if (slot === 'north') {
      const yFrac = intent === 'send' ? 0.70 : 0.42;
      return {
        left: rect.left + rect.width * frac - tileW / 2,
        top: rect.top + rect.height * yFrac - tileH / 2,
        width: tileW,
        height: tileH,
      };
    }

    if (slot === 'east') {
      const xFrac = intent === 'send' ? 0.72 : 0.54;
      return {
        left: rect.left + rect.width * xFrac - tileW / 2,
        top: rect.top + rect.height * frac - tileH / 2,
        width: tileW,
        height: tileH,
      };
    }

    const xFrac = intent === 'send' ? 0.28 : 0.46;
    return {
      left: rect.left + rect.width * xFrac - tileW / 2,
      top: rect.top + rect.height * frac - tileH / 2,
      width: tileW,
      height: tileH,
    };
  }

  function _seatExchangeAnchorRect(actualSeat, slotIndex = 0, total = 3) {
    const slot = window.getSeatDisplaySlot ? window.getSeatDisplaySlot(actualSeat) : actualSeat;
    const panelEl = document.getElementById(`panel-${slot}`);
    if (!panelEl) return _rackAnchorRect(actualSeat, slotIndex, total);
    const rect = panelEl.getBoundingClientRect();
    const tileW = slot === 'south' ? 44 : slot === 'north' ? 31 : 23;
    const tileH = slot === 'south' ? 62 : slot === 'north' ? 44 : 32;
    const idx = Math.max(0, Math.min(slotIndex, total - 1));
    const frac = total === 1 ? 0.5 : (idx + 1) / (total + 1);

    if (slot === 'south') {
      return { left: rect.left + rect.width * frac - tileW / 2, top: rect.top + rect.height * 0.72 - tileH / 2, width: tileW, height: tileH };
    }
    if (slot === 'north') {
      return { left: rect.left + rect.width * frac - tileW / 2, top: rect.top + rect.height * 0.28 - tileH / 2, width: tileW, height: tileH };
    }
    if (slot === 'east') {
      return { left: rect.left + rect.width * 0.68 - tileW / 2, top: rect.top + rect.height * frac - tileH / 2, width: tileW, height: tileH };
    }
    return { left: rect.left + rect.width * 0.32 - tileW / 2, top: rect.top + rect.height * frac - tileH / 2, width: tileW, height: tileH };
  }

  // Calculate where the NEXT discarded tile will land in the pool
  // (called before the pool is updated, for the human player's discard)
  const TILE_MD_W = 44, TILE_MD_H = 62, POOL_PADDING = 10, POOL_GAP = 2;
  function _nextDiscardRect() {
    const pool = document.getElementById('discardPool');
    if (!pool) return null;
    const poolRect  = pool.getBoundingClientRect();
    const children  = [...pool.querySelectorAll(':scope > div[data-id]')];
    if (children.length === 0) {
      // No tiles yet — estimate actual size from the CSS zoom in effect
      const isMobile = window.matchMedia('(max-height: 500px)').matches;
      const z = isMobile ? 0.59 : 1;
      return { left: poolRect.left + POOL_PADDING, top: poolRect.top + POOL_PADDING,
               width: Math.round(TILE_MD_W * z), height: Math.round(TILE_MD_H * z) };
    }
    const last     = children[children.length - 1];
    const lastRect = last.getBoundingClientRect();
    // Use actual rendered dimensions (post-zoom) so the wrap check and centering
    // are correct on mobile where tiles are scaled down via CSS zoom.
    const tW = lastRect.width  || TILE_MD_W;
    const tH = lastRect.height || TILE_MD_H;
    const nextLeft = lastRect.right + POOL_GAP;
    if (nextLeft + tW <= poolRect.right - POOL_PADDING) {
      return { left: nextLeft, top: lastRect.top, width: tW, height: tH };
    }
    return { left: poolRect.left + POOL_PADDING, top: lastRect.bottom + POOL_GAP, width: tW, height: tH };
  }

  // ── iOS AUDIO UNLOCK ──────────────────────────────────
  // Two separate problems on iOS Safari:
  // 1. AudioContext starts suspended — must call resume() from
  //    a direct user-gesture handler (_getCtx() handles this).
  // 2. Web Audio API uses the "ringer/alerts" audio category by
  //    default, so sounds are silent when the mute/ringer switch
  //    is off. Playing even a silent HTML5 <audio> element from
  //    a gesture switches the iOS audio session to "playback"
  //    (media) category, which follows the volume buttons and is
  //    unaffected by the mute switch.
  // Both fixes run together on the first real interaction anywhere.
  ['pointerdown', 'touchstart', 'keydown', 'click'].forEach(eventName => {
    document.addEventListener(eventName, _unlockFromGesture, {
      once: true,
      passive: true,
      capture: true,
    });
  });

  // ── PUBLIC API ────────────────────────────────────────
  return {
    get muted() { return _muted; },
    set muted(v) { _muted = v; },
    unlock() { _unlockFromGesture(); },

    setMuted(v) {
      _muted = !!v;
      if (_masterGain && _ctx)
        _masterGain.gain.setTargetAtTime(_muted ? 0 : 0.6, _ctx.currentTime, 0.05);
      return _muted;
    },

    muteToggle() {
      _muted = !_muted;
      if (_masterGain && _ctx)
        _masterGain.gain.setTargetAtTime(_muted ? 0 : 0.6, _ctx.currentTime, 0.05);
      return _muted;
    },

    // ── Tile pick / deselect ──────────────────────────
    tilePick(tileEl) {
      soundTilePick(); _vibrate(HAPTICS.tilePick);
      if (tileEl) { _ripple(tileEl); _flash(tileEl, 'fx-tile-pick'); }
    },
    tileDeselect() { soundTileDeselect(); _vibrate(HAPTICS.tileDeselect); },

    receiveToHand(tileEl, fromRect) {
      soundTilePick(); _vibrate(HAPTICS.tilePick);
      if (!tileEl) return;
      const toRect = tileEl.getBoundingClientRect();
      if (!fromRect || toRect.width === 0) {
        _ripple(tileEl);
        _flash(tileEl, 'fx-tile-land', 180);
        _tileClack(0.42, 0, true);
        return;
      }
      _flyTile({
        facedown: false,
        fromRect,
        toRect,
        durationMs: 280,
        arcHeight: 26,
        tileEl,
        cloneTileEl: true,
        onLand: () => {
          _ripple(tileEl);
          _flash(tileEl, 'fx-tile-land', 180);
          _tileClack(0.42, 0, true);
        },
      });
    },

    // ── DRAW: human player — tile flies from wall pill → rack ──
    draw(tileEl) {
      _tileSlide(0.22); _vibrate(HAPTICS.draw);
      if (!tileEl) return;
      const toRect   = tileEl.getBoundingClientRect();
      const wallRect = _wallPillRect();
      if (!wallRect || toRect.width === 0) {
        _flash(tileEl, 'fx-tile-land', 200); _tileClack(0.50, 0.04, true); return;
      }
      const fromRect = _centerIn(wallRect, toRect.width, toRect.height);
      _flyTile({
        facedown: false, fromRect, toRect,
        durationMs: 300, arcHeight: 45, tileEl,
        onLand: () => { _flash(tileEl, 'fx-tile-land', 200); _tileClack(0.50, 0, true); },
      });
    },

    // ── DRAW: bots/opponents — face-down tile flies from wall pill → their panel ──
    // tileEl: the newly added .tile-back element in the opponent's hand row
    drawBot(tileEl) {
      _tileSlide(0.14);
      if (!tileEl) return;
      const toRect   = tileEl.getBoundingClientRect();
      const wallRect = _wallPillRect();
      if (!wallRect || toRect.width === 0) return;
      const fromRect = _centerIn(wallRect, toRect.width, toRect.height);
      _flyTile({
        facedown: true, fromRect, toRect, durationMs: 260, arcHeight: 35, tileEl,
        onLand: () => { _flash(tileEl, 'fx-tile-land', 160); _tileClack(0.28, 0, true); },
      });
    },

    // ── DISCARD: human player — tile flies from hand → next pool slot ──
    discard(tileEl, onLandCallback) {
      _vibrate(HAPTICS.discard);
      if (!tileEl) { _discardThud(0.30); if (onLandCallback) onLandCallback(); return; }
      const fromRect = tileEl.getBoundingClientRect();
      const toRect   = _nextDiscardRect();
      if (!toRect || fromRect.width === 0) {
        // No animation possible — just remove the tile immediately
        tileEl.remove();
        _discardThud(0.30);
        if (onLandCallback) onLandCallback();
        return;
      }
      _flyTile({
        facedown: false, fromRect, toRect,
        durationMs: 280, arcHeight: 30,
        tileEl, keepHidden: true, // tile is leaving the hand — never restore it
        onLand: () => {
          tileEl.remove(); // remove from DOM immediately so gap closes
          _discardThud(0.30);
          _flash(document.getElementById('discardPool'), 'fx-pool-flash', 500);
          if (onLandCallback) onLandCallback();
        },
      });
    },

    // ── DISCARD: opponents — tile flies from their panel → actual pool position ──
    opponentDiscardAnimate(seat, tileEl) {
      if (!tileEl) { _discardThud(0.22); return; }
      const toRect    = tileEl.getBoundingClientRect();
      const panelRect = _panelRectForSeat(seat);
      if (!panelRect || toRect.width === 0) { _discardThud(0.22); return; }
      const fromRect = _centerIn(panelRect, toRect.width, toRect.height);
      _flyTile({
        facedown: false, fromRect, toRect,
        durationMs: 260, arcHeight: 30, tileEl,
        onLand: () => {
          _discardThud(0.22);
          _flash(document.getElementById('discardPool'), 'fx-pool-flash', 400);
        },
      });
    },

    // ── Deal animation: stagger tiles flying from wall → hand at game start ──
    dealHand(handEl) {
      if (!handEl) return;
      const wallRect = _wallPillRect();
      if (!wallRect) return;
      const tiles = [...handEl.querySelectorAll('.tile[data-id]')];
      if (tiles.length === 0) return;
      // Hide all tiles initially
      tiles.forEach(t => { t.style.opacity = '0'; t.style.visibility = 'hidden'; });
      tiles.forEach((tileEl, i) => {
        setTimeout(() => {
          const toRect = tileEl.getBoundingClientRect();
          if (toRect.width === 0) {
            tileEl.style.opacity = '';
            tileEl.style.visibility = '';
            return;
          }
          const fromRect = _centerIn(wallRect, toRect.width, toRect.height);
          _flyTile({
            facedown: false, fromRect, toRect,
            durationMs: 220, arcHeight: 30, tileEl,
            onLand: () => {
              _flash(tileEl, 'fx-tile-land', 180);
              _tileClack(0.28 - i * 0.005, 0, true);
            },
          });
        }, i * 55);
      });
    },

    // ── Pung / Chow ───────────────────────────────────────
    pung(displayedEl) {
      soundPung(); _vibrate(HAPTICS.pung);
      const el = displayedEl || document.getElementById('disp-south');
      _burst(el, null, 7); _flash(el, 'fx-claim', 700);
    },
    chow(displayedEl) {
      soundChow(); _vibrate(HAPTICS.chow);
      _flash(displayedEl || document.getElementById('disp-south'), 'fx-claim', 600);
    },

    // ── Opponent pung or chow (sound + subtle flash, no particle burst) ──
    opponentClaim(isPung, dispEl) {
      if (isPung) {
        soundPung();
        _vibrate([10, 20, 10]);
      } else {
        soundChow();
        _vibrate([8, 14, 8]);
      }
      if (dispEl) _flash(dispEl, 'fx-claim', 600);
    },

    // ── Bonus tile (flower/season drawn) — sound + flash only, no burst ──
    bonus(bonusTileEl) {
      soundBonus(); _vibrate(HAPTICS.bonus);
      if (bonusTileEl) _flash(bonusTileEl, 'fx-bonus', 800);
    },

    // ── Mahjong declare ───────────────────────────────
    mahjongDeclare() {
      soundMahjongDeclare(); _vibrate(HAPTICS.mahjong);
      _burst(document.getElementById('btnMahjong'), null, 9);
      _flash(document.getElementById('btnMahjong'), 'fx-mj-declare', 900);
    },

    // ── Win ───────────────────────────────────────────
    win(isMe) {
      soundWin(); _vibrate(HAPTICS.win);
      if (isMe) {
        setTimeout(() => _burst(document.body, null, 16), 0);
        setTimeout(() => _burst(document.body, null, 12), 420);
        _flash(document.getElementById('winOverlay'), 'fx-win-flash', 1200);
      }
    },

    // ── Invalid hand ──────────────────────────────────
    invalid() {
      soundInvalid(); _vibrate(HAPTICS.invalid);
      _flash(document.getElementById('gameScreen'), 'fx-invalid-shake', 700);
    },

    // ── Declaration window (claim available) ──────────
    declWindow() {
      soundDeclWindow(); _vibrate(HAPTICS.declWindow);
      ['btnClaim', 'btnPung', 'btnKong', 'btnQuint', 'btnSextet', 'btnChow'].forEach(id => {
        const btn = document.getElementById(id);
        if (btn && !btn.disabled) _flash(btn, 'fx-claim-available', 1800);
      });
    },

    // ── South Round Exchange Animation ────────────────
    exchangeAnimate({ type, routes = [], totalDuration = 1500 }, onDone) {
      const mySeat = window.G && window.G.mySeat;
      const routeList = Array.isArray(routes) ? routes : [];
      const choreography = (function getChoreography() {
        if (type === 'ttt_exchange') {
          return {
            directDuration: 620,
            wallOutDuration: 520,
            wallInDuration: 560,
            directArc: 58,
            wallOutArc: 44,
            wallInArc: 48,
            directDelay: (route) => (route.sourceIndex || 0) * 180 + (((route.order || 0) % 4) * 26),
            wallOutDelay: (route) => (route.sourceIndex || 0) * 120 + (((route.order || 0) % 4) * 28),
            wallInDelay: (route) => 880 + ((route.targetIndex || 0) * 140) + (((route.order || 0) % 4) * 30),
          };
        }
        if (type === 'wall_exchange') {
          return {
            directDuration: 640,
            wallOutDuration: 500,
            wallInDuration: 540,
            directArc: 56,
            wallOutArc: 38,
            wallInArc: 42,
            directDelay: (route) => (route.sourceIndex || 0) * 150 + (((route.order || 0) % 4) * 24),
            wallOutDelay: (route) => (route.sourceIndex || 0) * 135 + (((route.order || 0) % 4) * 28),
            wallInDelay: (route) => 960 + ((route.targetIndex || 0) * 125) + (((route.order || 0) % 4) * 26),
          };
        }
        return {
          directDuration: 560,
          wallOutDuration: 520,
          wallInDuration: 560,
          directArc: 52,
          wallOutArc: 44,
          wallInArc: 48,
          directDelay: (route) => (route.sourceIndex || 0) * 145 + (((route.order || 0) % 4) * 22),
          wallOutDelay: (route) => (route.sourceIndex || 0) * 120 + (((route.order || 0) % 4) * 28),
          wallInDelay: (route) => 880 + ((route.targetIndex || 0) * 140) + (((route.order || 0) % 4) * 30),
        };
      })();

      function myExchangeRect(kind, slotIndex) {
        const liveRect = kind === 'incoming' ? _incomingSlotRect(slotIndex) : _outgoingSlotRect(slotIndex);
        if (_rectVisible(liveRect)) return liveRect;
        return _virtualExchangeSlotRect(kind, slotIndex, 3);
      }

      function rectForEndpoint(endpoint, slotIndex, isSource, route = {}) {
        if (endpoint === 'wall') {
          const wallRect = _wallPillRect();
          return wallRect ? _centerIn(wallRect, 31, 44) : null;
        }
        if (!endpoint) return null;

        if (endpoint === mySeat) {
          if (isSource && route.sourceArea === 'incoming') {
            return myExchangeRect('incoming', slotIndex);
          }
          if (isSource && route.sourceArea === 'rack') {
            return _seatTravelAnchorRect(endpoint, slotIndex, 3, 'send') ||
              _rackAnchorRect(endpoint, slotIndex, 3);
          }
          if (!isSource && route.targetArea === 'rack') {
            return _seatTravelAnchorRect(endpoint, slotIndex, 3, 'receive') ||
              _rackAnchorRect(endpoint, slotIndex, 3);
          }
          return isSource ? myExchangeRect('outgoing', slotIndex) : myExchangeRect('incoming', slotIndex);
        }

        return _seatTravelAnchorRect(endpoint, slotIndex, 3, isSource ? 'send' : 'receive') ||
          _rackAnchorRect(endpoint, slotIndex, 3) ||
          _seatExchangeAnchorRect(endpoint, slotIndex, 3) ||
          _panelRectForSeat(endpoint);
      }

      const startRoutes = () => {
        routeList.forEach(route => {
          const phase = route.phase || 'direct';
          let delay = choreography.directDelay(route);
          let durationMs = choreography.directDuration;
          let arcHeight = choreography.directArc;

          if (phase === 'to_wall') {
            delay = choreography.wallOutDelay(route);
            durationMs = choreography.wallOutDuration;
            arcHeight = choreography.wallOutArc;
          } else if (phase === 'from_wall') {
            delay = choreography.wallInDelay(route);
            durationMs = choreography.wallInDuration;
            arcHeight = choreography.wallInArc;
          }

          setTimeout(() => {
            const fromRect = rectForEndpoint(route.from, route.sourceIndex || 0, true, route);
            const toRect = rectForEndpoint(route.to, route.targetIndex || 0, false, route);
            if (!fromRect || !toRect) return;
            _flyTile({
              fromRect,
              toRect,
              facedown: true,
              durationMs,
              arcHeight,
              onLand: () => { _tileClack(0.3, 0, false); }
            });
          }, delay);
        });
      };

      requestAnimationFrame(() => {
        requestAnimationFrame(startRoutes);
      });

      setTimeout(onDone, totalDuration + 32);
    },

    // Transient big-text banner for phase changes
    showPhaseBanner(text) {
      const b = document.createElement('div');
      b.className = 'fx-phase-banner';
      b.textContent = text;
      document.body.appendChild(b);
      setTimeout(() => b.classList.add('show'), 10);
      setTimeout(() => {
        b.classList.remove('show');
        setTimeout(() => b.remove(), 600);
      }, 2000);
    },

    yourTurn() {
      soundYourTurn(); _vibrate(HAPTICS.yourTurn);
      const btn = document.getElementById('btnDraw');
      if (btn && !btn.disabled) _flash(btn, 'fx-your-turn', 1000);
    },
  };
})();

window.FX = FX;
