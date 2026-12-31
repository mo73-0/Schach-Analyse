// Basics: helpers, settings, sound, piece animation, engine workers, global state. Opens the app closure.
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py.
(() => {
'use strict';
const $ = id => document.getElementById(id);
const C = Chess, A = Analysis;
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return false; } try { syncTouch(k); } catch (e) { /* sync not ready yet */ } return true; },
};
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- settings ----------
// Board colours (own choice of colours, no third-party assets). [light, dark, name]
const THEMES = {
  green: ['#ebecd0', '#739552', 'Grün'], brown: ['#f0d9b5', '#b58863', 'Holz'], walnut: ['#e6c9a8', '#8b5a3c', 'Nussbaum'],
  blue: ['#dee3e6', '#8ca2ad', 'Blau'], ice: ['#e5f0f5', '#6e9ab3', 'Eis'], purple: ['#e8e3f2', '#8d78b5', 'Lila'],
  pink: ['#f6e5ea', '#d58ea4', 'Rosa'], coral: ['#f3e2cf', '#c96f58', 'Koralle'], sand: ['#f4ead2', '#c9a76b', 'Sand'],
  olive: ['#eceacf', '#8c9157', 'Oliv'], gray: ['#e0e0e0', '#9a9a9a', 'Grau'], night: ['#8a97a8', '#4a5568', 'Nacht'],
};
const PATTERNS = { none: 'Keins', wood: 'Holzmaserung', linen: 'Leinen', gloss: 'Glanz' };
// Piece sets: cburnett is built in (src/pieces.js), the others live in pieces/<set>/ (licences: THIRD_PARTY.md).
const PIECE_SETS = {
  cburnett: 'Klassisch', chessnut: 'Chessnut', fantasy: 'Fantasy', spatial: 'Spatial', celtic: 'Celtic',
  firi: 'Firi', 'kiwen-suwi': 'Kiwen-suwi', shapes: 'Formen', custom: 'Eigene',
};
const STRENGTH = { fast: { label: 'Schnell', ms: 250, depth: 18, game: 'ca. 20 s' }, std: { label: 'Standard', ms: 600, depth: 20, game: 'ca. 45 s' }, deep: { label: 'Gründlich', ms: 1500, depth: 22, game: 'ca. 2 Min.' } }; // game ≈ 70 Stellungen
const DEFAULTS = { ccUser: '', liUser: '', autoAna: true, sound: true, anim: true, strength: 'std', liveDepth: 18, lines: 3, arrow: true, evalbar: true, badges: true, coords: true, theme: 'green',
  pattern: 'none', pieces: 'cburnett', boardLight: '#eeeed2', boardDark: '#6f8f9e', soundSet: '',
  trainIntro: true, trainReply: true, lastHl: true, hints: true, animSpeed: 'normal', notation: 'en', moveInput: 'both', autoQueen: false, botLevel: 3, botShow: null };
let S = Object.assign({}, DEFAULTS, LS.get('sa_settings', {}));
if (!S.soundSet) S.soundSet = LS.get('sa_snd_move', null) ? 'custom' : 'wood'; // keep own sounds for existing users
let customPieces = LS.get('sa_pieces_custom', null) || {};
function pieceUrl(c) {
  const key = (c === c.toUpperCase() ? 'w' : 'b') + c.toUpperCase();
  if (S.pieces === 'custom') return customPieces[key] || PIECE_SVG[c];
  if (S.pieces && S.pieces !== 'cburnett' && PIECE_SETS[S.pieces]) return `pieces/${S.pieces}/${key}.svg`;
  return PIECE_SVG[c];
}
// preload the images of a set, so switching doesn't flicker
function preloadPieces() { 'KQRBNPkqrbnp'.split('').forEach(c => { const i = new Image(); i.src = pieceUrl(c); }); }
S.lines = Math.min(3, Math.max(1, S.lines));
if (!STRENGTH[S.strength]) S.strength = 'std';
const saveSettings = () => LS.set('sa_settings', S);

// ---------- sound (Lichess move/capture samples) ----------
// modes: [freq Hz, decay time-constant s, amplitude]
// Built-in sound sets, synthesised in code (own work, no third-party audio): short decaying resonators/tones.
const SOUND_SETS = { wood: 'Holz', click: 'Klick', soft: 'Weich', digital: 'Digital', glass: 'Glas', custom: 'Eigene Dateien' };
const Synth = {
  // fill an AudioBuffer with fn(t, i, sr), normalise, soft attack
  make(ctx, dur, gen) {
    const sr = ctx.sampleRate, n = Math.floor(sr * dur), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
    gen(d, sr);
    for (let i = 0; i < n; i++) d[i] *= Math.min(1, i / (sr * 0.0008)) * Math.min(1, (n - i) / (sr * 0.004));
    let pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(d[i]));
    const g = pk ? 0.8 / pk : 0;
    for (let i = 0; i < n; i++) d[i] *= g;
    return b;
  },
  // knock: noise burst exciting two resonators (wood/click/soft), optional second hit
  knock(d, sr, f1, f2, r1, r2, burst, hits) {
    for (const [at, amp] of hits) {
      let y1 = 0, y2 = 0, z1 = 0, z2 = 0;
      const w1 = 2 * Math.PI * f1 / sr, w2 = 2 * Math.PI * f2 / sr, c1 = 2 * r1 * Math.cos(w1), c2 = 2 * r2 * Math.cos(w2);
      let seed = 12345 + at * 1e5;
      for (let i = Math.floor(at * sr); i < d.length; i++) {
        const t = i / sr - at;
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        const x = t < burst ? ((seed / 0x7fffffff) * 2 - 1) * (1 - t / burst) : 0;
        const a = x + c1 * y1 - r1 * r1 * y2; y2 = y1; y1 = a;
        const b2 = x + c2 * z1 - r2 * r2 * z2; z2 = z1; z1 = b2;
        d[i] += amp * (a * (1 - r1) + 0.6 * b2 * (1 - r2)) + amp * x * 0.03;
      }
    }
  },
  tone(d, sr, parts, at = 0, amp = 1) {
    for (const [f, dec, a, sq] of parts) for (let i = Math.floor(at * sr); i < d.length; i++) {
      const t = i / sr - at, s = Math.sin(2 * Math.PI * f * t);
      d[i] += amp * a * (sq ? Math.sign(s) * 0.5 + s * 0.5 : s) * Math.exp(-t / dec);
    }
  },
  build(ctx, set) {
    const S2 = this, k = (f1, f2, r1, r2, burst, hits, dur) => S2.make(ctx, dur, (d, sr) => S2.knock(d, sr, f1, f2, r1, r2, burst, hits));
    const t = (parts, dur, more) => S2.make(ctx, dur, (d, sr) => { S2.tone(d, sr, parts); if (more) more(d, sr); });
    switch (set) {
      case 'click': return { move: k(2600, 4200, 0.985, 0.97, 0.0012, [[0, 1]], 0.06), capture: k(2100, 3600, 0.987, 0.975, 0.0015, [[0, 0.8], [0.022, 1]], 0.09) };
      case 'soft': return { move: t([[190, 0.045, 1], [380, 0.02, 0.3]], 0.16), capture: t([[150, 0.06, 1], [300, 0.03, 0.4]], 0.2, (d, sr) => S2.tone(d, sr, [[210, 0.04, 0.7]], 0.03)) };
      case 'digital': return { move: t([[880, 0.03, 1, true]], 0.09), capture: t([[660, 0.025, 1, true]], 0.13, (d, sr) => S2.tone(d, sr, [[990, 0.03, 1, true]], 0.05)) };
      case 'glass': return { move: t([[1480, 0.12, 1], [3420, 0.06, 0.45], [5150, 0.035, 0.25]], 0.35), capture: t([[1110, 0.15, 1], [2570, 0.08, 0.5], [3900, 0.05, 0.3]], 0.42, (d, sr) => S2.tone(d, sr, [[1480, 0.1, 0.6]], 0.04)) };
      default: return { move: k(720, 1180, 0.994, 0.99, 0.002, [[0, 1]], 0.14), capture: k(540, 900, 0.995, 0.99, 0.0025, [[0, 0.75], [0.018, 1]], 0.17) };
    }
  },
};
const Sound = {
  ctx: null, bufs: null, building: null, stale: false,
  // Must run inside a user gesture. iOS suspends ("interrupted") the audio context whenever the app is left;
  // resume() alone often fails afterwards, so after a return to the app a fresh context is created
  // (decoded AudioBuffers can be reused across contexts) and primed with a silent sample.
  unlock() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (this.ctx && (this.stale || this.ctx.state === 'closed' || this.ctx.state === 'interrupted')) {
        try { this.ctx.close(); } catch (e) { /* ignore */ }
        this.ctx = null;
      }
      this.stale = false;
      if (!this.ctx) {
        this.ctx = new AC();
        const sil = this.ctx.createBufferSource(); sil.buffer = this.ctx.createBuffer(1, 1, 22050);
        sil.connect(this.ctx.destination); sil.start(0);
      }
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
      if (!this.bufs && !this.building) this.build();
    } catch (e) { this.ctx = null; }
  },
  async build() {
    this.building = (async () => {
      const out = {};
      if (S.soundSet === 'custom') {
        for (const kind of ['move', 'capture']) {
          const b64 = LS.get('sa_snd_' + kind, null);
          const b = b64 ? await this.decodeB64(b64) : null;
          out[kind] = b ? [b] : [];
        }
      } else {
        const g = Synth.build(this.ctx, S.soundSet);
        out.move = [g.move]; out.capture = [g.capture];
      }
      this.bufs = out;
    })();
    try { await this.building; } catch (e) { console.warn('sound', e); }
    this.building = null;
  },
  async decodeB64(b64) {
    try {
      const bin = atob(b64), arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return await new Promise((res, rej) => {
        const p = this.ctx.decodeAudioData(arr.buffer, res, rej);
        if (p && p.then) p.then(res, rej);
      });
    } catch (e) { console.warn('decode', e); return null; }
  },
  playBuf(kind, when = 0, vol = 1) {
    const list = this.bufs && this.bufs[kind];
    if (!list || !list.length) return;
    const src = this.ctx.createBufferSource(); src.buffer = list[Math.floor(Math.random() * list.length)];
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(g).connect(this.ctx.destination);
    src.start(this.ctx.currentTime + 0.005 + when);
  },
  play(kind) {
    if (!S.sound) return;
    this.unlock();
    if (!this.ctx || !this.bufs) return;
    try { this.playBuf(kind === 'capture' ? 'capture' : 'move'); } catch (e) { /* ignore */ }
  },
  forMove(m, fenAfter) {
    if (!m) return;
    const san = m.san || '';
    if (san.includes('#') || (fenAfter && C.status(C.parseFen(fenAfter)) === 'stalemate')) this.play('end');
    else if (san.startsWith('O-O')) this.play('castle');
    else if (san.includes('x')) this.play('capture');
    else this.play('move');
  },
};
['touchend', 'pointerdown'].forEach(ev => document.addEventListener(ev, () => { if (S.sound) Sound.unlock(); }, { passive: true, capture: true }));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') Sound.stale = true; });
window.addEventListener('pagehide', () => { Sound.stale = true; });
// block pinch / double-tap zoom (iOS ignores user-scalable=no)
['gesturestart', 'gesturechange', 'gestureend'].forEach(ev => document.addEventListener(ev, e => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', e => { if (e.touches.length > 1 || (e.scale && e.scale !== 1)) e.preventDefault(); }, { passive: false });
document.addEventListener('dblclick', e => e.preventDefault(), { passive: false });
document.addEventListener('click', () => { if (S.sound) Sound.unlock(); });

// ---------- piece animation ----------
const ANIM_MS = { slow: 300, normal: 160, fast: 90 };
// display preferences that only need a class on <body> (hide move dots / last-move highlight)
function applyDisplayPrefs() { document.body.classList.toggle('nohints', !S.hints); document.body.classList.toggle('nolast', !S.lastHl); }
// Notation: the app writes English SAN everywhere; a text pass converts what is shown to German letters or figurines.
// Text nodes are rewritten in place (MutationObserver), inputs and scripts are left alone.
const NOT_MAP = { de: { K: 'K', Q: 'D', R: 'T', B: 'L', N: 'S' }, fig: { K: '\u2654\uFE0E', Q: '\u2655\uFE0E', R: '\u2656\uFE0E', B: '\u2657\uFE0E', N: '\u2658\uFE0E' } };
const SQ_AHEAD = '(?=[a-h]?[1-8]?x?[a-h][1-8])';
let notShown = 'en';
function notToEn(t, from) {
  if (from === 'en') return t;
  const m = NOT_MAP[from], back = {}; for (const k in m) back[m[k]] = k;
  if (from === 'de') return t.replace(new RegExp('\\b([KDTLS])' + SQ_AHEAD, 'g'), (x, l) => back[l]).replace(/([a-h][18])=([DTLS])/g, (x, q, l) => q + '=' + back[l]);
  return t.replace(new RegExp('(' + Object.keys(back).map(x => x.replace(/[\uFE0E]/g, '\\uFE0E')).join('|') + ')', 'g'), x => back[x]);
}
function notFromEn(t, to) {
  if (to === 'en') return t;
  const m = NOT_MAP[to];
  return t.replace(new RegExp('\\b([KQRBN])' + SQ_AHEAD, 'g'), (x, l) => m[l]).replace(/([a-h][18])=([QRBN])/g, (x, q, l) => q + '=' + m[l]);
}
const notSkip = pe => !pe || /^(SCRIPT|STYLE|TEXTAREA|INPUT|OPTION)$/.test(pe.tagName) || !!pe.closest('.nonot');
function notWalk(root, from, to) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const pe = n.parentElement; if (notSkip(pe)) continue;
    const v = n.nodeValue; if (!/[A-Z\u2654-\u2658]/.test(v)) continue;
    const nv = notFromEn(notToEn(v, from), to); if (nv !== v) n.nodeValue = nv;
  }
}
const notObs = new MutationObserver(list => {
  if (notShown === 'en') return;
  for (const r of list) {
    if (r.type === 'characterData') { const n = r.target, pe = n.parentElement; if (pe && !notSkip(pe)) { const nv = notFromEn(n.nodeValue, notShown); if (nv !== n.nodeValue) n.nodeValue = nv; } }
    else for (const n of r.addedNodes) { if (n.nodeType === 3) { const pe = n.parentElement; if (pe && !notSkip(pe)) { const nv = notFromEn(n.nodeValue, notShown); if (nv !== n.nodeValue) n.nodeValue = nv; } } else if (n.nodeType === 1) notWalk(n, 'en', notShown); }
  }
});
function applyNotation() {
  const to = NOT_MAP[S.notation] ? S.notation : 'en';
  if (to === notShown) return;
  notWalk(document.body, notShown, to);
  notShown = to;
  if (to === 'en') notObs.disconnect(); else notObs.observe(document.body, { childList: true, subtree: true, characterData: true });
}
let pendingAnim = null; // {from, to} in board squares: piece now on `to` slides in from `from`
let noAnimOnce = false; // set while a dragged piece is dropped: it is already on its square
let animEnd = 0;          // time the current slide animation ends (re-renders wait for it)
function animMove(m, reverse) {
  if (!S.anim || !m || noAnimOnce) return;
  const list = [reverse ? { from: m.to, to: m.from } : { from: m.from, to: m.to }];
  // castling: animate the rook too
  if (Math.abs(m.from - m.to) === 2 && /^O-O/.test(m.san || '')) {
    const kside = m.to > m.from;
    const rf = kside ? m.to + 1 : m.to - 2, rt = kside ? m.to - 1 : m.to + 1;
    list.push(reverse ? { from: rt, to: rf } : { from: rf, to: rt });
  }
  pendingAnim = list;
}
function runAnim() {
  const list = pendingAnim; pendingAnim = null;
  if (!list) return;
  animEnd = performance.now() + (ANIM_MS[S.animSpeed] || 160) + 10;
  for (const a of list) {
    const el = boardEl.querySelector(`.sq[data-s="${a.to}"] .pc`);
    if (!el) continue;
    const [x1, y1] = sqXY(a.from), [x2, y2] = sqXY(a.to);
    el.classList.add('moving');
    el.style.transition = 'none';
    el.style.transform = `translate(${(x1 - x2) * 100}%, ${(y1 - y2) * 100}%)`;
    void el.offsetWidth;
    el.style.transition = `transform ${ANIM_MS[S.animSpeed] || 160}ms cubic-bezier(.3,.7,.4,1)`;
    el.style.transform = 'translate(0,0)';
    el.addEventListener('transitionend', () => el.classList.remove('moving'), { once: true });
  }
}

// ---------- engine ----------
const ENGINE_URLS = ['stockfish/stockfish-19-lite-single.js']; // shipped with the page
function makeEngine() { return {
  worker: null, current: null, queue: [], initP: null, status: 'idle',
  init() {
    if (this.initP) return this.initP;
    this.status = 'loading'; renderEngine();
    this.initP = (async () => {
      for (const url of ENGINE_URLS) {
        try { await this._try(url); ENGINE_URL = url; this.status = 'ready'; renderEngine(); return true; } catch (e) { console.warn('engine', url, e); }
      }
      this.status = 'failed'; renderEngine(); showOverlay(false);
      throw new Error('Stockfish konnte nicht geladen werden.');
    })();
    return this.initP;
  },
  _try(url) {
    return new Promise((resolve, reject) => {
      let w;
      try { w = new Worker(url); } catch (e) { reject(e); return; }
      const to = setTimeout(() => { w.terminate(); reject(new Error('timeout')); }, 30000);
      w.onerror = e => { clearTimeout(to); w.terminate(); reject(e); };
      w.onmessage = e => {
        const line = typeof e.data === 'string' ? e.data : '';
        if (line.trim() === 'uciok') {
          clearTimeout(to);
          this.worker = w;
          w.onerror = ev => console.warn('engine error', ev);
          w.onmessage = ev => this._line(typeof ev.data === 'string' ? ev.data : '');
          this.send('setoption name Hash value 32');
          this.send('isready');
          resolve();
        }
      };
      w.postMessage('uci');
    });
  },
  send(cmd) { this.worker && this.worker.postMessage(cmd); },
  search(job) { // {fen, depth, multipv, kind, onInfo, front}
    return new Promise(resolve => {
      job.resolve = resolve; job.lines = [];
      if (job.front) this.queue.unshift(job); else this.queue.push(job);
      this._pump();
    });
  },
  _pump() {
    if (this.current || !this.queue.length || !this.worker) return;
    const j = this.current = this.queue.shift();
    j.turn = j.fen.split(' ')[1];
    this.send('setoption name MultiPV value ' + j.multipv);
    this.send('position fen ' + j.fen);
    this.send('go depth ' + j.depth + (j.movetime ? ' movetime ' + j.movetime : ''));
  },
  _line(line) {
    const j = this.current;
    if (!j) return;
    if (line.startsWith('info') && line.includes(' pv ') && !/ (lower|upper)bound/.test(line)) {
      const t = line.split(' ');
      let depth = 0, mpv = 1, cp = null, mate = null, pv = [];
      for (let k = 1; k < t.length; k++) {
        if (t[k] === 'depth') depth = +t[++k];
        else if (t[k] === 'multipv') mpv = +t[++k];
        else if (t[k] === 'score') { const ty = t[++k], v = +t[++k]; if (ty === 'cp') cp = v; else mate = v; }
        else if (t[k] === 'pv') { pv = t.slice(k + 1); break; }
      }
      const sg = j.turn === 'w' ? 1 : -1;
      const L = { depth, pv };
      if (mate != null) { L.mate = sg * mate; L.cpw = Math.sign(L.mate || sg) * (100000 - Math.abs(mate)); }
      else { L.cp = sg * cp; L.cpw = L.cp; }
      j.lines[mpv - 1] = L;
      if (j.onInfo && mpv === j.multipv) j.onInfo(j.lines.filter(Boolean), depth);
    } else if (line.startsWith('bestmove')) {
      this.current = null;
      j.resolve(j.cancelled ? null : { lines: j.lines.filter(Boolean) });
      this._pump();
    }
  },
  cancel(kind) {
    this.queue = this.queue.filter(j => { if (!kind || j.kind === kind) { j.resolve(null); return false; } return true; });
    if (this.current && (!kind || this.current.kind === kind)) { this.current.cancelled = true; this.send('stop'); }
  },
}; }
const Engine = makeEngine();
const Helpers = [];
let ENGINE_URL = null;
async function getHelper(k) {
  if (Helpers[k - 1]) return Helpers[k - 1];
  const e = makeEngine();
  await e._try(ENGINE_URL);
  e.status = 'ready';
  Helpers[k - 1] = e;
  return e;
}
function cancelAll(kind) { Engine.cancel(kind); Helpers.forEach(h => h && h.cancel(kind)); }

// ---------- state ----------
let game = null;        // {id, headers, startFen, moves[], free}
let positions = [];     // fens
let evals = [];         // per position
let cls = [];           // per move
let ply = 0;
let variation = null;   // {base, moves:[], fens:[], idx}
let flipped = false;
let selected = null;
let drag = null; // board piece drag in progress: { from, id, x0, y0, moved, was, ghost, dirty, piece } (04-interaction.js)
let analysisToken = 0;
let analyzing = false;
const liveCache = new Map();
let liveLines = null, liveDepth = 0, liveFen = null;
let pendingPromo = null;
