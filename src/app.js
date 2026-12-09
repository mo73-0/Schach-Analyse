(() => {
'use strict';
const $ = id => document.getElementById(id);
const C = Chess, A = Analysis;
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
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
const STRENGTH = { fast: { label: 'Schnell', ms: 250, depth: 18 }, std: { label: 'Standard', ms: 600, depth: 20 }, deep: { label: 'Gründlich', ms: 1500, depth: 22 } };
const DEFAULTS = { ccUser: '', liUser: '', sound: true, anim: true, strength: 'std', liveDepth: 18, lines: 3, arrow: true, evalbar: true, badges: true, coords: true, theme: 'green',
  pattern: 'none', pieces: 'cburnett', boardLight: '#eeeed2', boardDark: '#6f8f9e', soundSet: '' };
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
let pendingAnim = null; // {from, to} in board squares: piece now on `to` slides in from `from`
function animMove(m, reverse) {
  if (!S.anim || !m) return;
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
  for (const a of list) {
    const el = boardEl.querySelector(`.sq[data-s="${a.to}"] .pc`);
    if (!el) continue;
    const [x1, y1] = sqXY(a.from), [x2, y2] = sqXY(a.to);
    el.classList.add('moving');
    el.style.transition = 'none';
    el.style.transform = `translate(${(x1 - x2) * 100}%, ${(y1 - y2) * 100}%)`;
    void el.offsetWidth;
    el.style.transition = 'transform 160ms cubic-bezier(.3,.7,.4,1)';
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
let analysisToken = 0;
let analyzing = false;
const liveCache = new Map();
let liveLines = null, liveDepth = 0, liveFen = null;
let pendingPromo = null;

// ---------- opening book (lichess-org/chess-openings, CC0) ----------
const fenHash = fen => {
  const s = fen.split(' ').slice(0, 4).join(' ');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
};
const BOOK = new Set(OPENINGS.book.split(','));
const OPEN_NAMES = new Map(OPENINGS.pos.split(',').map(s => { const [h, i] = s.split(':'); return [h, OPENINGS.names[parseInt(i, 36)]]; }));
const isStdStartOf = g => g && g.startFen.split(' ')[0] === C.START.split(' ')[0] && g.startFen.split(' ')[1] === 'w';
const isStdStart = () => isStdStartOf(game);
function openingOf(g, pos) {
  if (!isStdStartOf(g)) return '';
  let name = '';
  for (let i = 1; i < pos.length; i++) {
    const n = OPEN_NAMES.get(fenHash(pos[i]));
    if (n) name = n; else if (!BOOK.has(fenHash(pos[i]))) break;
  }
  return name;
}
// Moves count as theory while every position from the start is in the book.
function applyBookTo(g, pos, ev, cl) {
  if (!g || g.free || !isStdStartOf(g)) return;
  let i = 0;
  for (; i < g.moves.length; i++) {
    if (!BOOK.has(fenHash(pos[i + 1]))) break;
    if (cl[i]) cl[i] = Object.assign({}, cl[i], { type: 'book' });
  }
  // a theory move is no mistake to punish: re-rate the first move after the book without "Verpasst"
  if (i > 0 && cl[i] && cl[i].type === 'miss') cl[i] = A.classify(g, pos, ev, i, cl[i - 1]);
  // like chess.com: theory continues a few more plies while the moves stay near-perfect
  while (i < A.EP.bookExt && i < g.moves.length && cl[i] && cl[i].loss <= A.EP.bookLoss && (i === 0 || (cl[i - 1] && cl[i - 1].type === 'book'))) { cl[i] = Object.assign({}, cl[i], { type: 'book' }); i++; }
}
function classifyGame(g, pos, ev) {
  const cl = [];
  for (let i = 0; i < g.moves.length; i++) cl[i] = A.classify(g, pos, ev, i, cl[i - 1]);
  applyBookTo(g, pos, ev, cl);
  return cl;
}
// Which colour did the app's user play? (matched against saved account names)
function myColor(h) {
  const names = [S.ccUser, S.liUser, LS.get('sa_me', null)].filter(Boolean).map(x => x.toLowerCase());
  if (h && h.White && names.includes(h.White.toLowerCase())) return 'w';
  if (h && h.Black && names.includes(h.Black.toLowerCase())) return 'b';
  return null;
}
// Per-game statistics + training tasks (own mistakes), stored with the saved analysis.
function gameStats(g, pos, ev, cl) {
  const wl = [], bl = [];
  cl.forEach((c, i) => { if (c) (C.parseFen(pos[i]).turn === 'w' ? wl : bl).push(c); });
  const me = myColor(g.headers);
  const tr = [];
  if (me) cl.forEach((c, i) => {
    if (!c || !['inaccuracy', 'mistake', 'blunder', 'miss'].includes(c.type) || !c.bestUci) return;
    if (C.parseFen(pos[i]).turn !== me) return;
    const task = trainTask(g, pos, ev, c, i, me);
    // the same tactic often stays on the board for several moves – keep it only once
    if (task && !tr.some(x => x.best === task.best && x.mo === task.mo)) tr.push(task);
  });
  return { v: 8, aw: A.accuracy(wl), ab: A.accuracy(bl), me, tr };
}
// Only mistakes with a real learning effect become training tasks:
//  - a missed tactic: mate in <= 5, or a short line that wins >= 2 points of material (fork, loose piece, combination),
//    not just a plain recapture and not when the game was already completely won anyway;
//  - or a threat that had to be met: the played move allowed mate / lost a piece and only one move held the position.
function trainTask(g, pos, ev, c, i, me) {
  const ls = ev[i] && ev[i].lines || [];
  if (!ls[0] || !ls[0].pv || !ls[0].pv.length) return null;
  const sg = me === 'w' ? 1 : -1;
  const wp = l => A.winPct(sg * l.cpw);
  const clampCp = x => Math.max(-100000, Math.min(100000, x));
  let mo = { kind: null, gain: 0 };
  try { mo = Explain.lineMotif(pos[i], ls[0]); } catch (e) { /* ignore */ }
  const prev = i > 0 ? g.moves[i - 1] : null;
  const recapture = prev && prev.captured && mo.m && mo.m.to === prev.to && !mo.m.promo && mo.kind !== 'mate';
  let kind = null, why = '', line = null;
  // 1) missed tactic / mate (a missed recapture only counts when it was really costly)
  if (mo.kind === 'mate' && mo.n <= 5) kind = Explain.label(mo);
  else if (mo.kind && mo.gain >= 2 && (!recapture || c.loss >= 0.20) && c.loss >= 0.08 && c.eb < 0.97) kind = recapture ? 'Zurückschlagen' : Explain.label(mo);
  if (kind) { why = Explain.bestText(mo); line = solutionLine(pos[i], ls[0], mo); }
  // 2) own move lost a piece / allowed mate: find a safe move (any move that keeps the evaluation counts, checked by the engine)
  else if (['mistake', 'blunder', 'miss'].includes(c.type) && c.eb > 0.15) {
    const e1 = ev[i + 1], l1 = e1 && !e1.terminal && e1.lines[0];
    let opp = { kind: null, gain: 0 };
    try { if (l1) opp = Explain.lineMotif(pos[i + 1], l1); } catch (e) { /* ignore */ }
    const drop = Math.min(3000, sg * ls[0].cpw) - Math.max(-3000, sg * (l1 ? l1.cpw : ls[0].cpw));
    if (opp.kind === 'mate' || (opp.gain >= 3 && drop >= 150)) {
      const own = opp.kind === 'hanging' && opp.sq === g.moves[i].to;
      kind = opp.kind === 'mate' ? 'Matt verhindern' : own ? 'Figur nicht einstellen' : 'Drohung abwehren';
      why = opp.kind === 'mate' ? `Nach ${g.moves[i].san} hätte der Gegner Matt gesetzt (${opp.san}). ${mo.san || ''} verhindert das.`
        : `Nach ${g.moves[i].san} gewinnt der Gegner mit ${opp.san} Material. Besser war zum Beispiel ${mo.san || ''}.`;
      line = ls[0].pv.slice(0, 1);
    }
  }
  if (!kind) return null;
  const alt = ls[1] && ls[1].pv && ls[1].pv[0] && wp(ls[0]) - wp(ls[1]) < 4 ? ls[1].pv[0] : null;
  const pre = prev ? { fen: pos[i - 1], uci: prev.uci } : null;
  return { ply: i, fen: pos[i], best: c.bestUci, alt, played: g.moves[i].san, type: c.type, pv: ls[0].pv.slice(0, 3), line, mo: kind, why, pre, bestCp: clampCp(sg * ls[0].cpw) };
}
// Moves the player has to find, like a puzzle: the whole mate (mate in 3 = 3 own moves), or the moves until the
// material is really won (e.g. fork + capture). Odd length: own move, reply, own move, …
function solutionLine(fen, l, mo) {
  const pv = l.pv || [];
  try {
    if (mo.kind === 'mate') {
      const n = 2 * mo.n - 1;
      if (pv.length < n) return pv.slice(0, 1);
      let p = C.parseFen(fen);
      for (const u of pv.slice(0, n)) { const m = C.legal(p).find(x => C.uci(x) === u); if (!m) return pv.slice(0, 1); p = C.make(p, m); }
      return C.status(p) === 'mate' ? pv.slice(0, n) : pv.slice(0, 1);
    }
    // the key move alone when it already wins the material, otherwise key move + follow-up (max. 2 own moves)
    for (let k = 1; k <= Math.min(3, pv.length); k += 2) {
      const g1 = Explain.pvGain(fen, pv, k), g2 = pv.length > k ? Explain.pvGain(fen, pv, k + 1) : g1;
      if (g1 >= 2 && g2 >= 2) return pv.slice(0, k);
    }
  } catch (e) { /* ignore */ }
  return pv.slice(0, 1);
}
// German result sentence from Result/Termination headers (chess.com: "X won by checkmate", Lichess: "Normal", "Time forfeit").
function resultText(h, lastFen) {
  const res = h.Result || '', term = (h.Termination || '').trim();
  const winner = res === '1-0' ? (h.White || 'Weiß') : res === '0-1' ? (h.Black || 'Schwarz') : '';
  const draw = res === '1/2-1/2';
  const t = term.toLowerCase();
  let how = '';
  const m = term.match(/^(.+?) won\b/i);
  if (/checkmate/.test(t)) how = 'durch Schachmatt';
  else if (/resign/.test(t)) how = 'durch Aufgabe';
  else if (/abandon/.test(t)) how = 'durch Spielabbruch';
  else if (/insufficient material/.test(t)) how = draw ? 'durch Zeitablauf bei ungenügendem Material' : '';
  else if (/on time|time forfeit|timeout/.test(t)) how = 'auf Zeit';
  else if (/agreement/.test(t)) how = 'durch Einigung';
  else if (/repetition/.test(t)) how = 'durch Stellungswiederholung';
  else if (/stalemate/.test(t)) how = 'durch Patt';
  else if (/50|fifty/.test(t)) how = 'durch 50-Züge-Regel';
  else if (/rules infraction/.test(t)) how = 'durch Regelverstoß';
  if (/insufficient material/.test(t) && !/time/.test(t)) how = 'durch ungenügendes Material';
  if (!how && (t === 'normal' || !t) && lastFen) {
    try {
      const st = C.status(C.parseFen(lastFen));
      if (st === 'mate') how = 'durch Schachmatt';
      else if (st === 'stalemate') how = 'durch Patt';
      else if (st === 'insufficient') how = 'durch ungenügendes Material';
      else if (st === 'fifty') how = 'durch 50-Züge-Regel';
      else if (winner && t === 'normal') how = 'durch Aufgabe';
    } catch (e) {}
  }
  const who = winner || (m && !draw ? m[1] : '');
  if (who) return `${who} gewinnt${how ? ' ' + how : ''}`;
  if (draw) return `Remis${how ? ' ' + how : ''}`;
  return res === '*' ? 'Partie läuft' : '';
}
// Name of the deepest named opening position reached up to ply p.
function openingName(p = positions.length - 1) {
  if (!game || !isStdStart()) return '';
  let name = '';
  for (let i = 1; i <= p && i < positions.length; i++) {
    const n = OPEN_NAMES.get(fenHash(positions[i]));
    if (n) name = n; else if (!BOOK.has(fenHash(positions[i]))) break;
  }
  return name;
}

const gameId = g => {
  const s = g.startFen + '|' + g.moves.map(m => m.uci).join(' ');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36) + '_' + g.moves.length;
};

function curFen() {
  if (variation && variation.idx > 0) return variation.fens[variation.idx - 1];
  return positions[variation ? variation.base : ply];
}
function lastMove() {
  if (variation && variation.idx > 0) return variation.moves[variation.idx - 1];
  const p = variation ? variation.base : ply;
  return p > 0 ? game.moves[p - 1] : null;
}
const inGamePos = () => !variation || variation.idx === 0;
const gamePly = () => (variation ? variation.base : ply);

// ---------- storage of games: permanent archive (IndexedDB) ----------
// One record per game: { id, pgn, h, date, depth, ev, st, pf, hid }
//   ev  = raw engine data (2 lines per position) – large, can be dropped and recomputed by analysing again
//   st  = statistics + training tasks, pf = compact per-move profile (see buildProfile) – small, kept permanently
//   hid = removed from „Gespeicherte Analysen“ (ev deleted), st/pf stay for training and statistics
// Records only disappear with „Archiv endgültig löschen“ (settings → Daten). Fallback without IndexedDB:
// localStorage key sa_games (old format, smaller limits).
const EV_KEEP = { idb: 100, ls: 25 }, REC_KEEP = { idb: 2000, ls: 150 };
let gamesCache = [];
function storedGames() { return gamesCache; }
const visibleGames = () => gamesCache.filter(g => !g.hid);
const Store = {
  db: null, mode: 'ls',
  async init() {
    try {
      if (!window.indexedDB) throw new Error('no idb');
      this.db = await new Promise((res, rej) => {
        const r = indexedDB.open('zugzwang', 1);
        r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('games')) r.result.createObjectStore('games', { keyPath: 'id' }); };
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blocked'));
      });
      gamesCache = await this.tx('readonly', s => s.getAll()) || [];
      this.mode = 'idb';
    } catch (e) { this.mode = 'ls'; gamesCache = LS.get('sa_games', []); }
    if (this.mode === 'idb') {
      // migrate the old localStorage list (also used by restoring an old backup)
      const old = LS.get('sa_games', null);
      if (old && old.length) {
        const have = new Set(gamesCache.map(g => g.id));
        const add = old.filter(g => g && g.id && !have.has(g.id));
        try { await this.tx('readwrite', s => { add.forEach(g => s.put(g)); }); gamesCache.push(...add); localStorage.removeItem('sa_games'); } catch (e) { /* keep old list */ }
      } else if (old) localStorage.removeItem('sa_games');
    }
    sortGames();
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) { /* ignore */ }
  },
  tx(mode, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction('games', mode), r = fn(t.objectStore('games'));
      t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  },
  put(rec) {
    if (this.mode === 'idb') return this.tx('readwrite', s => s.put(rec)).catch(e => console.warn('store', e));
    this.saveLs(); return Promise.resolve();
  },
  del(id) {
    if (this.mode === 'idb') return this.tx('readwrite', s => s.delete(id)).catch(e => console.warn('store', e));
    this.saveLs(); return Promise.resolve();
  },
  clear() {
    if (this.mode === 'idb') return this.tx('readwrite', s => s.clear()).catch(e => console.warn('store', e));
    localStorage.removeItem('sa_games'); return Promise.resolve();
  },
  saveLs() {
    while (gamesCache.length > REC_KEEP.ls) gamesCache.pop();
    if (LS.set('sa_games', gamesCache)) return;
    // quota: drop raw engine data, oldest first, until it fits
    for (let i = gamesCache.length - 1; i >= 0; i--) {
      if (!gamesCache[i].ev) continue;
      gamesCache[i].ev = null;
      if (LS.set('sa_games', gamesCache)) return;
    }
  },
};
function sortGames() { gamesCache.sort((a, b) => (b.date || 0) - (a.date || 0)); }
function saveGame() {
  if (!game || game.free) return;
  const prev = gamesCache.find(g => g.id === game.id);
  const slim = evals.map(e => e && { t: e.terminal || 0, l: e.lines.map(l => ({ c: l.cpw, m: l.mate == null ? null : l.mate, p: l.pv.slice(0, 10), d: l.depth })) });
  const complete = evals.length === positions.length && evals.every(Boolean);
  // an unfinished analysis never wipes what we already know about this game (stats, tasks, profile)
  const entry = Object.assign({}, prev, { id: game.id, pgn: game.pgn, h: game.headers, date: Date.now(), depth: game.depth, hid: false });
  if (complete) {
    entry.ev = slim;
    if (cls.length) { entry.st = gameStats(game, positions, evals, cls); entry.pf = buildProfile(game, positions, evals, cls, game.depth); }
  } else if (!entry.ev) entry.ev = null;
  gamesCache = gamesCache.filter(g => g.id !== game.id);
  gamesCache.unshift(entry);
  Store.put(entry);
  // keep raw engine data only for the newest games; older ones keep stats + profile
  let n = 0;
  for (const g of gamesCache) if (g.ev && ++n > EV_KEEP[Store.mode]) { g.ev = null; if (Store.mode === 'idb') Store.put(g); }
  if (Store.mode === 'idb') while (gamesCache.length > REC_KEEP.idb) Store.del(gamesCache.pop().id);
  if (Store.mode === 'ls') Store.saveLs();
}
// Remove from „Gespeicherte Analysen“: raw engine data goes, statistics, tasks and profile stay.
function hideGame(g) { g.hid = true; g.ev = null; return Store.put(g); }
async function wipeArchive() { gamesCache = []; await Store.clear(); localStorage.removeItem('sa_train'); }
// Compact per-move profile of an analysed game, kept permanently (basis for deeper statistics later).
// Arrays per position i (0 = start): e = eval (white POV, cp; mates as large values), m = mate in n (or null),
// g = gap best vs 2nd best line (mover POV, cp; null = only one line), b = best move (uci), p = best line (≤ 6 plies).
// Arrays per move i: c = classification, x = lost expected points ×1000, k = clock after the move in seconds (null = none).
function buildProfile(g, pos, ev, cl, strength) {
  const cp = v => v == null ? null : Math.round(Math.max(-100000, Math.min(100000, v)));
  const pf = { v: 1, at: Date.now(), eng: 'sf19-lite', str: strength || null, model: 6, open: openingOf(g, pos) || null,
    e: [], m: [], g: [], b: [], p: [], term: {}, c: [], x: [], k: [] };
  pos.forEach((fen, i) => {
    const x = ev[i], l0 = x && x.lines[0], l1 = x && x.lines[1];
    const sg = fen.split(' ')[1] === 'w' ? 1 : -1;
    pf.e.push(l0 ? cp(l0.cpw) : null);
    pf.m.push(l0 && l0.mate != null ? l0.mate : null);
    pf.g.push(l0 && l1 ? cp(sg * (l0.cpw - l1.cpw)) : null);
    pf.b.push(l0 && l0.pv && l0.pv[0] || null);
    pf.p.push(l0 && l0.pv ? l0.pv.slice(0, 6).join(' ') : '');
    if (x && x.terminal) pf.term[i] = x.terminal;
  });
  g.moves.forEach((mv, i) => {
    const c = cl[i];
    pf.c.push(c ? c.type || null : null);
    pf.x.push(c && c.loss != null ? Math.round(c.loss * 1000) : null);
    pf.k.push(clockSec(mv.clock));
  });
  return pf;
}
function clockSec(s) {
  if (!s) return null;
  const p = String(s).split(':').map(Number);
  if (p.some(isNaN)) return null;
  return Math.round(p.reduce((t, v) => t * 60 + v, 0) * 10) / 10;
}
function unslim(ev) {
  return ev.map(e => e && { terminal: e.t || undefined, lines: e.l.map(l => ({ cpw: l.c, mate: l.m == null ? undefined : l.m, cp: l.m == null ? l.c : undefined, pv: l.p, depth: l.d })) });
}

// ---------- load ----------
function loadGame(parsed, pgnText, cached) {
  document.body.classList.remove('traindone');
  cancelAll();
  analysisToken++;
  game = { ...parsed, pgn: pgnText };
  game.id = gameId(game);
  positions = [game.startFen, ...game.moves.map(m => m.fenAfter)];
  evals = []; cls = [];
  variation = null; selected = null;
  liveCache.clear(); liveLines = null;
  ply = 0;
  const me = guessMe(game.headers);
  flipped = me === 'b';
  if (cached && cached.ev && cached.depth) {
    evals = unslim(cached.ev); game.depth = cached.depth;
    classifyAll();
    ply = 0;
  }
  closeModals();
  const ready = !game.free && cached && cached.ev;
  showView(ready ? 'review' : 'board');
  renderAll();
  if (!game.free) { saveGame(); if (!ready) startAnalysis(); }
  else requestLive();
}
function guessMe(h) {
  const last = LS.get('sa_me', null);
  if (last && h.Black && h.Black.toLowerCase() === last) return 'b';
  return 'w';
}
function rememberMe(h) {
  // the player whose games are imported repeatedly is "me"
  const cnt = LS.get('sa_names', {});
  for (const n of [h.White, h.Black]) if (n && n !== '?') cnt[n.toLowerCase()] = (cnt[n.toLowerCase()] || 0) + 1;
  LS.set('sa_names', cnt);
  const best = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
  if (best && best[1] >= 2) LS.set('sa_me', best[0]);
}

function freeBoard(fen) {
  const p = C.parseFen(fen || C.START);
  game = null;
  loadGame({ headers: { White: 'Weiß', Black: 'Schwarz' }, startFen: C.toFen(p), moves: [], free: true }, '');
}

// ---------- analysis ----------
async function startAnalysis() {
  if (!game || game.free) return;
  const token = ++analysisToken;
  const prof = STRENGTH[S.strength];
  game.depth = S.strength;
  analyzing = true; renderProgress(); showOverlay(true);
  try { await Engine.init(); } catch (e) { analyzing = false; showOverlay(false); renderProgress(); renderEngine(); return; }
  // run several Stockfish instances in parallel (one per spare CPU core)
  const nW = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1));
  const engines = [Engine];
  for (let k = 1; k < nW; k++) { try { engines.push(await getHelper(k)); } catch (e) { break; } }
  if (token !== analysisToken) return;
  engines.forEach(en => en.send('ucinewgame'));
  const t0 = Date.now();
  let next = 0, doneHere = 0;
  const tot = positions.length;
  const loop = async en => {
    while (token === analysisToken) {
      const i = next++;
      if (i >= tot) return;
      if (evals[i]) continue;
      const p = C.parseFen(positions[i]);
      const st = C.status(p);
      if (st === 'mate') evals[i] = { terminal: 'mate', lines: [{ cpw: p.turn === 'w' ? -100000 : 100000, mate: 0, pv: [] }] };
      else if (st === 'stalemate' || st === 'insufficient') evals[i] = { terminal: 'draw', lines: [{ cpw: 0, cp: 0, pv: [] }] };
      else {
        const r = await en.search({ fen: positions[i], depth: prof.depth, movetime: prof.ms, multipv: 2, kind: 'full' });
        if (token !== analysisToken || !r) return;
        evals[i] = { lines: r.lines };
        doneHere++;
      }
      const done = evals.filter(Boolean).length;
      updateOverlay(done, tot, doneHere ? (Date.now() - t0) / doneHere : 0);
    }
  };
  await Promise.all(engines.map(loop));
  if (token !== analysisToken) return;
  classifyAll();
  analyzing = false;
  showOverlay(false);
  saveGame();
  renderAll();
  showView('review');
}
function showOverlay(on) { $('anaov').classList.toggle('open', on); if (on) updateOverlay(evals.filter(Boolean).length, positions.length, 0); }
function updateOverlay(done, tot, msPer) {
  const pct = Math.round(done / tot * 100);
  $('anaBar').style.width = pct + '%';
  $('anaSt').textContent = Engine.status === 'loading' ? 'Stockfish 19 wird geladen …' : `Zug ${Math.min(Math.ceil(done / 2), Math.ceil((tot - 1) / 2))} von ${Math.ceil((tot - 1) / 2)} · ${pct} %`;
  const left = msPer ? Math.round((tot - done) * msPer / 1000) : null;
  $('anaEta').textContent = left == null ? '' : left > 0 ? `noch ca. ${left >= 60 ? Math.floor(left / 60) + ' min ' : ''}${left % 60} s` : 'gleich fertig …';
}
function classifyAll() {
  cls = classifyGame(game, positions, evals);
}

let liveTimer = null;
function requestLive() {
  clearTimeout(liveTimer);
  Engine.cancel('live');
  if (game && game.trainer) return;
  const fen = curFen();
  liveFen = fen;
  liveLines = null; liveDepth = 0;
  const c = liveCache.get(fen);
  if (c) { liveLines = c.lines; liveDepth = c.depth; }
  if (inGamePos() && game && !game.free) return; // game positions: precomputed analysis only
  const p = C.parseFen(fen);
  if (C.status(p) === 'mate' || C.status(p) === 'stalemate') return;
  if (c && c.depth >= S.liveDepth && c.lines.length >= S.lines) return;
  liveTimer = setTimeout(async () => {
    try { await Engine.init(); } catch (e) { return; }
    if (liveFen !== fen) return;
    const r = await Engine.search({
      fen, depth: S.liveDepth, multipv: S.lines, kind: 'live', front: true,
      onInfo: (lines, d) => { if (liveFen === fen) { liveLines = lines; liveDepth = d; renderEngineLines(); renderEvalBar(); renderArrows(); } },
    });
    if (r && r.lines.length) { liveCache.set(fen, { lines: r.lines, depth: S.liveDepth }); if (liveFen === fen) { liveLines = r.lines; liveDepth = S.liveDepth; renderEngineLines(); renderEvalBar(); renderArrows(); } }
  }, 180);
}

// best known lines for current view position
function currentLines() {
  // training: the evaluation of the task position is known (no live engine while solving)
  if (game && game.trainer && trainTasks[trainIdx] && trainTasks[trainIdx].bestCp != null) {
    const t = trainTasks[trainIdx], sg = t.color === 'w' ? 1 : -1;
    const mn = /Matt in (\d+)/.exec(t.mo || '');
    return { lines: [{ cpw: sg * t.bestCp, mate: t.bestCp > 90000 && mn ? sg * +mn[1] : undefined, pv: [] }] };
  }
  const stored = inGamePos() && game && !game.free ? evals[gamePly()] : null;
  if (stored) return { lines: stored.lines, depth: stored.lines[0] && stored.lines[0].depth, terminal: stored.terminal };
  if (liveLines) return { lines: liveLines, depth: liveDepth, live: true };
  return null;
}

// ---------- formatting ----------
function fmtScore(L, terminal) {
  if (terminal === 'mate') return L.cpw > 0 ? '1-0' : '0-1';
  if (terminal === 'draw') return '½-½';
  if (L.mate != null && L.mate !== 0) return (L.mate > 0 ? '' : '-') + 'M' + Math.abs(L.mate);
  const v = (L.cpw || 0) / 100;
  return (v > 0 ? '+' : '') + v.toFixed(Math.abs(v) >= 10 ? 0 : 2);
}
function pvToSan(fen, pv, max = 12) {
  let p = C.parseFen(fen);
  const out = [];
  for (const u of pv.slice(0, max)) {
    const m = C.findMove(p, u);
    if (!m) break;
    const s = C.san(p, m);
    const num = p.turn === 'w' ? p.full + '. ' : (out.length === 0 ? p.full + '… ' : '');
    out.push(num + s);
    p = C.make(p, m);
  }
  return out;
}
function badge(type, extra = '') {
  const c = A.CLASSES[type];
  if (!c) return '';
  return `<span class="badge ${extra}" style="background:${c.color}" title="${c.label}">${c.sym}</span>`;
}

// ---------- rendering ----------
const boardEl = $('board');
function renderBoard() {
  const fen = curFen();
  const p = C.parseFen(fen);
  const boardImg = S.theme === 'image' ? LS.get('sa_board_img', null) : null;
  const [light, dark] = S.theme === 'custom' ? [S.boardLight, S.boardDark] : boardImg ? ['rgba(255,255,255,.9)', 'rgba(0,0,0,.55)'] : (THEMES[S.theme] || THEMES.green);
  boardEl.className = 'board' + (boardImg ? ' img' : ' pat-' + (S.pattern || 'none'));
  boardEl.style.backgroundImage = boardImg ? `url('${boardImg}')` : '';
  const lm = lastMove();
  const lmCls = inGamePos() ? (gamePly() > 0 && game && !game.free ? cls[gamePly() - 1] : null) : varCls();
  const lmColor = lmCls && S.badges ? hexA(A.CLASSES[lmCls.type].color, 0.5) : 'rgba(255,255,51,.5)';
  const targets = selected != null ? C.legal(p).filter(m => m.from === selected) : [];
  const kingInCheck = C.inCheck(p) ? p.b.indexOf(p.turn === 'w' ? 'K' : 'k') : -1;
  let h = '';
  for (let vi = 0; vi < 64; vi++) {
    const s = flipped ? 63 - vi : vi;
    const r = s >> 3, f = s & 7;
    const isLight = (r + f) % 2 === 0;
    let inner = '';
    if (lm && (s === lm.from || s === lm.to)) inner += `<div class="hl" style="background:${lmColor}"></div>`;
    if (s === selected) inner += `<div class="hl" style="background:rgba(255,255,51,.5)"></div>`;
    if (s === kingInCheck) inner += `<div class="hl" style="background:radial-gradient(circle, rgba(255,0,0,.85) 0%, rgba(231,0,0,.5) 35%, rgba(169,0,0,0) 75%)"></div>`;
    if (S.coords) {
      const col = isLight ? dark : light;
      if (vi % 8 === 0) inner += `<span class="co r" style="color:${col}">${8 - r}</span>`;
      if (vi >= 56) inner += `<span class="co f" style="color:${col}">${'abcdefgh'[f]}</span>`;
    }
    if (p.b[s]) inner += `<div class="pc" style="background-image:url('${pieceUrl(p.b[s])}')"></div>`;
    const tg = targets.find(m => m.to === s);
    if (tg) inner += tg.captured ? '<div class="ring"></div>' : '<div class="dot"></div>';
    if (S.badges && lmCls && lm && s === lm.to) inner += badge(lmCls.type);
    h += `<div class="sq ${isLight ? 'l' : 'd'}" data-s="${s}"${boardImg ? '' : ` style="background-color:${isLight ? light : dark}"`}>${inner}</div>`;
  }
  boardEl.innerHTML = h;
  runAnim();
  renderArrows();
}
function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}
function sqXY(s) {
  let x = (s & 7) + 0.5, y = (s >> 3) + 0.5;
  if (flipped) { x = 8 - x; y = 8 - y; }
  return [x, y];
}
function arrowSvg(from, to, color) {
  const [x1, y1] = sqXY(from), [x2, y2] = sqXY(to);
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
  const ux = dx / len, uy = dy / len;
  const head = 0.42, w = 0.15;
  const bx = x2 - ux * head, by = y2 - uy * head;
  const sx = x1 + ux * 0.25, sy = y1 + uy * 0.25;
  const px = -uy, py = ux;
  const pts = [
    [sx + px * w / 2, sy + py * w / 2], [bx + px * w / 2, by + py * w / 2], [bx + px * 0.24, by + py * 0.24],
    [x2 - ux * 0.08, y2 - uy * 0.08], [bx - px * 0.24, by - py * 0.24], [bx - px * w / 2, by - py * w / 2], [sx - px * w / 2, sy - py * w / 2],
  ];
  return `<polygon points="${pts.map(p => p.map(n => n.toFixed(3)).join(',')).join(' ')}" fill="${color}"/>`;
}
function renderArrows() {
  const svg = $('arrows');
  let h = '';
  if (trainArrow) h += arrowSvg(C.sqIdx(trainArrow.slice(0, 2)), C.sqIdx(trainArrow.slice(2, 4)), 'rgba(70,140,230,.85)');
  else if (S.arrow && game && !game.trainer) {
    const cl = currentLines();
    const u = cl && cl.lines[0] && cl.lines[0].pv[0];
    if (u) h += arrowSvg(C.sqIdx(u.slice(0, 2)), C.sqIdx(u.slice(2, 4)), 'rgba(129,182,76,.82)');
  }
  svg.innerHTML = h;
}
function renderEvalBar() {
  const bar = $('evalbar');
  bar.style.display = S.evalbar ? '' : 'none';
  const cl = currentLines();
  let w = 50, txt = '';
  if (cl && cl.lines[0]) {
    const L = cl.lines[0];
    // forced mate (or a mated position) fills the bar completely
    const mateSide = cl.terminal === 'mate' ? Math.sign(L.cpw) : L.mate != null && L.mate !== 0 ? Math.sign(L.mate) : 0;
    w = mateSide ? (mateSide > 0 ? 100 : 0) : A.winPct(L.cpw);
    txt = fmtScore(L, cl.terminal).replace('+', '');
  }
  // bar shows white from bottom (or top if flipped)
  const fill = $('evalfill');
  fill.style.height = w + '%';
  fill.style.bottom = flipped ? 'auto' : '0'; fill.style.top = flipped ? '0' : 'auto';
  bar.style.background = '#403d39';
  const whiteAhead = cl && cl.lines[0] ? cl.lines[0].cpw >= 0 : true;
  const top = $('evtop'), bot = $('evbot');
  top.textContent = ''; bot.textContent = '';
  const whiteEndIsTop = flipped;
  const lblAtTop = whiteAhead ? whiteEndIsTop : !whiteEndIsTop;
  const el = lblAtTop ? top : bot;
  el.textContent = cl ? txt.replace('-', '') : '';
  el.style.color = whiteAhead ? '#403d39' : '#fff';
}
function renderPlayers() {
  if (!game) { $('pTop').innerHTML = ''; $('pBot').innerHTML = ''; return; }
  const h = game.headers;
  const p = gamePly();
  const clockOf = color => {
    let c = '';
    for (let i = 0; i < p; i++) {
      const mover = C.parseFen(positions[i]).turn;
      if (mover === color && game.moves[i].clock) c = game.moves[i].clock;
    }
    return c ? c.replace(/^0:/, '').replace(/\.\d+$/, '') : '';
  };
  // material: pieces each side has captured (missing from the opponent's starting set) + point difference
  const board = C.parseFen(curFen()).b;
  const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9 }, START = { p: 8, n: 2, b: 2, r: 2, q: 1 };
  const have = { w: {}, b: {} };
  for (const x of board) if (x && x.toLowerCase() !== 'k') { const c = x === x.toUpperCase() ? 'w' : 'b', t = x.toLowerCase(); have[c][t] = (have[c][t] || 0) + 1; }
  const points = c => Object.entries(have[c]).reduce((s, [t, n]) => s + VAL[t] * n, 0);
  const diff = points('w') - points('b');
  const matHtml = color => {
    const opp = color === 'w' ? 'b' : 'w';
    let h2 = '';
    for (const t of ['p', 'b', 'n', 'r', 'q']) {
      const lost = Math.max(0, START[t] - (have[opp][t] || 0));
      if (!lost) continue;
      const key = opp === 'w' ? t.toUpperCase() : t;
      h2 += `<span class="mgrp">${`<i style="background-image:url('${pieceUrl(key)}')"></i>`.repeat(lost)}</span>`;
    }
    const adv = color === 'w' ? diff : -diff;
    return `<span class="mat">${h2}${adv > 0 ? `<b>+${adv}</b>` : ''}</span>`; // always present: reserves the row, no jump on first capture
  };
  const row = color => {
    const name = color === 'w' ? h.White : h.Black, elo = color === 'w' ? h.WhiteElo : h.BlackElo;
    const ck = clockOf(color);
    return `<span class="av ${color}">${color === 'w' ? '♔' : '♚'}</span><span class="pinfo"><span class="pname"><span class="pn">${esc(name || (color === 'w' ? 'Weiß' : 'Schwarz'))}</span>${elo && elo !== '?' ? `<span class="elo">(${esc(elo)})</span>` : ''}</span>${matHtml(color)}</span>${ck ? `<span class="clk">${esc(ck)}</span>` : ''}`;
  };
  $('pTop').innerHTML = row(flipped ? 'w' : 'b');
  $('pBot').innerHTML = row(flipped ? 'b' : 'w');
}
function renderEngine() {
  const meta = $('engMeta');
  if (!meta) return;
  if (Engine.status === 'loading') meta.innerHTML = '<span>Stockfish wird geladen …</span>';
  else if (Engine.status === 'failed') meta.innerHTML = '<span style="color:#ff9b8f">Stockfish 19 konnte nicht gestartet werden. Lade die Seite neu – klappt es dann immer noch nicht, läuft Stockfish 19 hier leider nicht.</span>';
  renderEngineLines();
}
function renderEngineLines() {
  const el = $('lines');
  el.style.minHeight = (game ? Math.max(S.lines, 1) * 32 : 0) + 'px';
  if (!game) { el.innerHTML = ''; return; }
  const cl = currentLines();
  const fen = curFen();
  if (Engine.status !== 'failed') {
    $('engMeta').innerHTML = cl ? `<span>Stockfish 19 Lite · Tiefe ${cl.depth || '–'}</span><span>${cl.live && liveDepth < S.liveDepth && Engine.current ? 'rechnet …' : ''}</span>` : `<span>${Engine.status === 'loading' ? 'Stockfish 19 wird geladen …' : 'Rechnet …'}</span>`;
  }
  if (!cl) { el.innerHTML = ''; return; }
  if (cl.terminal) { el.innerHTML = `<div class="line"><span class="sc ${cl.lines[0].cpw < 0 ? 'neg' : ''}">${fmtScore(cl.lines[0], cl.terminal)}</span><span class="pv">${cl.terminal === 'mate' ? 'Schachmatt' : 'Remis'}</span></div>`; return; }
  el.innerHTML = cl.lines.slice(0, Math.max(S.lines, 1)).map((L, k) => {
    const sans = pvToSan(fen, L.pv, 10);
    return `<div class="line"><span class="sc ${L.cpw < 0 ? 'neg' : ''}">${fmtScore(L)}</span><span class="pv" data-line="${k}"><b>${esc(sans[0] || '')}</b> ${esc(sans.slice(1).join(' '))}</span></div>`;
  }).join('');
}
// ---------- feedback for own moves in variations ----------
// Each variation move gets the same classification as game moves: both positions are evaluated with the
// game's time budget (MultiPV 2) on a helper engine, so live analysis keeps running on the main engine.
const varEv = new Map(); // fen -> eval
let varBusy = false;
function mkMove(p, m) { return { from: m.from, to: m.to, san: C.san(p, m), uci: C.uci(m), piece: m.piece, captured: m.captured || null, promo: m.promo || null }; }
function varCls() { return variation && variation.idx > 0 ? variation.moves[variation.idx - 1].cls || null : null; }
async function evalFen(fen) {
  if (varEv.has(fen)) return varEv.get(fen);
  const p = C.parseFen(fen), st = C.status(p);
  let e;
  if (st === 'mate') e = { terminal: 'mate', lines: [{ cpw: p.turn === 'w' ? -100000 : 100000, mate: 0, pv: [] }] };
  else if (st === 'stalemate' || st === 'insufficient') e = { terminal: 'draw', lines: [{ cpw: 0, cp: 0, pv: [] }] };
  else {
    try { await Engine.init(); } catch (err) { return null; }
    const en = await getHelper(1).catch(() => Engine);
    const prof = STRENGTH[game && game.depth] || STRENGTH[S.strength];
    const r = await en.search({ fen, depth: prof.depth, movetime: prof.ms, multipv: 2, kind: 'var' });
    if (!r || !r.lines.length) return null;
    e = { lines: r.lines };
  }
  if (varEv.size > 400) varEv.clear();
  varEv.set(fen, e);
  return e;
}
async function classifyVariation() {
  if (varBusy) return;
  varBusy = true;
  try {
    for (;;) {
      const v = variation;
      if (!v || !game || game.free || game.trainer) break;
      const k = v.moves.findIndex(m => m.cls === undefined);
      if (k < 0) break;
      const mv = v.moves[k], b = v.base;
      const fens = [...positions.slice(0, b + 1), ...v.fens];
      const e0 = k === 0 && evals[b] ? evals[b] : await evalFen(fens[b + k]);
      const e1 = e0 ? await evalFen(fens[b + k + 1]) : null;
      if (variation !== v || v.moves[k] !== mv) continue; // line changed meanwhile
      const evs = []; evs[b + k] = e0; evs[b + k + 1] = e1;
      const prev = k === 0 ? cls[b - 1] : v.moves[k - 1].cls;
      const pseudo = { headers: game.headers, moves: [...game.moves.slice(0, b), ...v.moves] };
      mv.cls = e0 && e1 ? A.classify(pseudo, fens, evs, b + k, prev) : null;
      mv.ev = e1; mv.e0 = e0;
      renderBoard(); renderFeedback(); renderVarbar();
    }
  } finally { varBusy = false; }
}
// Explanation sentence for a classified move (cached per position + move).
const whyCache = new Map();
function moveWhy(fen, uci, c, e0, e1) {
  if (!c || !e0 || !e1) return '';
  const key = fen + ' ' + uci + ' ' + c.type;
  if (!whyCache.has(key)) {
    let s = '';
    try { s = Explain.explain({ fen, uci, cls: c, e0, e1 }); } catch (e) { console.warn('explain', e); }
    if (whyCache.size > 500) whyCache.clear();
    whyCache.set(key, s);
  }
  return whyCache.get(key);
}
function renderVarFeedback(card) {
  const v = variation, k = v.idx - 1, m = v.moves[k], c = m.cls;
  const p0 = C.parseFen(k === 0 ? positions[v.base] : v.fens[k - 1]);
  const label = `${p0.full}${p0.turn === 'w' ? '.' : '…'} ${m.san}`;
  card.style.display = '';
  if (!c) { card.innerHTML = `<div class="fb"><div><div class="t">${esc(label)}</div><div class="s">${c === null ? 'Keine Bewertung möglich' : 'Eigener Zug wird bewertet …'}</div></div></div>`; return; }
  const info = A.CLASSES[c.type];
  let sub = 'Eigener Zug (Variante)';
  if (!c.isBest && c.bestUci && c.bestUci !== m.uci) {
    const bs = pvToSan(k === 0 ? positions[v.base] : v.fens[k - 1], [c.bestUci], 1)[0] || '';
    sub = `Bester Zug war <b style="color:#fff">${esc(bs.replace(/^\d+(\.|…)+ ?/, ''))}</b>`;
  }
  const sc = m.ev ? fmtScore(m.ev.lines[0], m.ev.terminal) : '';
  const why = moveWhy(k === 0 ? positions[v.base] : v.fens[k - 1], m.uci, c, m.e0, m.ev);
  card.innerHTML = `<div class="fb">${badge(c.type)}<div style="min-width:0"><div class="t" style="color:${info.color}">${esc(m.san)} ${info.phrase}</div><div class="s">${sub}</div>${why ? `<div class="fbwhy">${esc(why)}</div>` : ''}</div>${sc ? `<span class="ev ${m.ev.lines[0].cpw < 0 ? 'neg' : ''}">${esc(sc)}</span>` : ''}</div>`;
}
function renderFeedback() {
  const card = $('fbCard');
  if (game && !game.free && !game.trainer && !inGamePos()) { renderVarFeedback(card); return; }
  const p = gamePly();
  if (!game || game.free || !inGamePos() || p === 0) {
    if (game && !game.free && p === 0 && inGamePos()) {
      card.style.display = '';
      const h = game.headers;
      card.innerHTML = `<div class="fb"><div><div class="t">${esc(h.White || 'Weiß')} – ${esc(h.Black || 'Schwarz')}</div><div class="s">${esc([h.Event, h.Date && h.Date.replace(/\./g, '.'), ].filter(x => x && x !== '?' && x !== '????.??.??').join(' · '))}${resultText(h, positions[positions.length - 1]) ? '<br>' + esc(resultText(h, positions[positions.length - 1])) : ''}${openingName() ? '<br>Eröffnung: ' + esc(openingName()) : ''}</div></div></div>`;
    } else card.style.display = 'none';
    return;
  }
  card.style.display = '';
  const m = game.moves[p - 1], c = cls[p - 1];
  const num = Math.floor((p - 1) / 2) + 1, white = C.parseFen(positions[p - 1]).turn === 'w';
  const label = `${num}${white ? '.' : '…'} ${m.san}`;
  if (!c) { card.innerHTML = `<div class="fb"><div><div class="t">${esc(label)}</div><div class="s">${analyzing ? 'Wird analysiert …' : ''}</div></div></div>`; return; }
  const info = A.CLASSES[c.type];
  const e1 = evals[p];
  const sc = e1 ? fmtScore(e1.lines[0], e1.terminal) : '';
  let sub = '';
  let showBest = false;
  if (c.type === 'book') sub = esc(openingName(p) || 'Bekannte Eröffnungstheorie');
  else if (!c.isBest && c.bestUci && c.bestUci !== m.uci && c.type !== 'forced') {
    const bs = pvToSan(positions[p - 1], [c.bestUci], 1)[0] || '';
    sub = `Bester Zug war <b style="color:#fff">${esc(bs.replace(/^\d+(\.|…)+ ?/, ''))}</b>`;
    showBest = true;
  }
  const why = c.type === 'book' ? '' : moveWhy(positions[p - 1], m.uci, c, evals[p - 1], e1);
  let cause = null;
  if (c.loss >= 0.02 && evals[p - 1] && e1) {
    try {
      const l0 = evals[p - 1].lines[0], r0 = e1.lines[0];
      cause = Insights.causeOf({ fen: positions[p - 1], fenAfter: positions[p], type: c.type, best: l0 && { pv: l0.pv || [], mate: l0.mate }, ref: r0 && { pv: r0.pv || [], mate: r0.mate } });
    } catch (e) { cause = null; }
  }
  card.innerHTML = `<div class="fb">${badge(c.type)}<div style="min-width:0"><div class="t" style="color:${info.color}">${esc(m.san)} ${info.phrase}</div>${cause ? `<div class="fbcause">Ursache: ${esc(Insights.CAUSES[cause.cause].label)}</div>` : ''}${sub ? `<div class="s">${sub}</div>` : ''}${why ? `<div class="fbwhy">${esc(why)}</div>` : ''}${showBest ? '<button class="linkbtn" id="bShowBest">Besten Zug ansehen →</button>' : ''}</div>${sc ? `<span class="ev ${e1.lines[0].cpw < 0 ? 'neg' : ''}">${sc}</span>` : ''}</div>`;
  const b = $('bShowBest');
  if (b) b.onclick = () => {
    const ev0 = evals[p - 1];
    const pv = (ev0 && ev0.lines[0] && ev0.lines[0].pv) || [c.bestUci];
    ply = p - 1; variation = null;
    playLine(pv.slice(0, 8));
  };
}
function playLine(pv) {
  let fen = curFen();
  const base = gamePly();
  const v = { base, moves: [], fens: [], idx: 0 };
  for (const u of pv) {
    const p = C.parseFen(fen);
    const m = C.findMove(p, u);
    if (!m) break;
    v.moves.push(mkMove(p, m));
    fen = C.toFen(C.make(p, m));
    v.fens.push(fen);
  }
  if (!v.moves.length) return;
  v.idx = 1;
  variation = v; selected = null;
  animMove(v.moves[0]); Sound.forMove(v.moves[0], v.fens[0]);
  renderBoardAndInfo();
}
function renderSummary() {
  const card = $('sumCard');
  if (!game || game.free || !cls.some(Boolean)) { card.style.display = 'none'; return; }
  card.style.display = '';
  const wl = [], bl = [];
  cls.forEach((c, i) => { if (c) (C.parseFen(positions[i]).turn === 'w' ? wl : bl).push(c); });
  const aw = A.accuracy(wl), ab = A.accuracy(bl);
  const h = game.headers;
  const rows = A.ORDER.map(t => {
    const cw = wl.filter(c => c.type === t).length, cb = bl.filter(c => c.type === t).length;
    const col = A.CLASSES[t].color;
    return `<tr><td class="c" style="color:${cw ? col : '#666'}">${cw}</td><td class="l"><span class="lw">${badge(t)}${A.CLASSES[t].label}</span></td><td class="c" style="color:${cb ? col : '#666'}">${cb}</td></tr>`;
  }).join('');
  const opn = openingName();
  card.innerHTML = `<h3>Partie-Review${analyzing ? ' (läuft …)' : ''}</h3>${opn ? `<div class="meta" style="margin:-2px 0 8px"><span>${esc(opn)}</span></div>` : ''}
    <div class="acc"><div class="w"><div class="k">${esc(h.White || 'Weiß')}</div><div class="n">${aw == null ? '–' : aw.toFixed(1)}</div><div class="k">Genauigkeit</div></div>
    <div><div class="k">${esc(h.Black || 'Schwarz')}</div><div class="n" style="color:#bbb">${ab == null ? '–' : ab.toFixed(1)}</div><div class="k">Genauigkeit</div></div></div>
    <table class="ctab">${rows}</table>`;
}
function graphSvg(W, H, marker) {
  const n = positions.length - 1 || 1;
  const pts = [];
  for (let i = 0; i < positions.length; i++) {
    const e = evals[i];
    if (!e) break;
    pts.push([i / n * W, H - A.winPct(e.lines[0].cpw) / 100 * H]);
  }
  let h = `<rect width="${W}" height="${H}" fill="#403d39"/>`;
  if (pts.length) h += `<path d="M0,${H} ${pts.map(p => 'L' + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')} L${pts[pts.length - 1][0].toFixed(1)},${H} Z" fill="#fff"/>`;
  h += `<line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#888" stroke-width=".6" stroke-dasharray="3 3"/>`;
  cls.forEach((c, i) => {
    if (!c || !['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(c.type) || !pts[i + 1]) return;
    h += `<circle cx="${pts[i + 1][0]}" cy="${pts[i + 1][1]}" r="3.6" fill="${A.CLASSES[c.type].color}" stroke="#222" stroke-width=".8"/>`;
  });
  if (marker) { const cx = gamePly() / n * W; h += `<line x1="${cx}" y1="0" x2="${cx}" y2="${H}" stroke="#81b64c" stroke-width="2"/>`; }
  return h;
}
function renderGraph() {
  const card = $('graphCard');
  if (!game || game.free || !evals.some(Boolean)) { card.style.display = 'none'; return; }
  card.style.display = '';
  const svg = $('graph');
  svg.setAttribute('viewBox', '0 0 400 90');
  svg.innerHTML = graphSvg(400, 90, true);
}
function movesGridHtml(curPly) {
  const startBlack = C.parseFen(game.startFen).turn === 'b';
  let h = '';
  const cell = i => {
    const m = game.moves[i], c = cls[i];
    return `<div class="mv ${curPly === i + 1 ? 'cur' : ''}" data-ply="${i + 1}">${c && !game.free ? badge(c.type) : ''}${esc(m.san)}</div>`;
  };
  let i = 0, num = C.parseFen(game.startFen).full;
  if (startBlack) { h += `<div class="no">${num}.</div><div class="mv">…</div>${cell(0)}`; i = 1; num++; }
  for (; i < game.moves.length; i += 2, num++) {
    h += `<div class="no">${num}.</div>${cell(i)}${i + 1 < game.moves.length ? cell(i + 1) : '<div></div>'}`;
  }
  return h;
}
function renderMoves() {
  const card = $('movesCard');
  if (!game || !game.moves.length) { card.style.display = 'none'; return; }
  card.style.display = '';
  const h = movesGridHtml(inGamePos() ? gamePly() : -1);
  const el = $('moves');
  el.innerHTML = h;
  const cur = el.querySelector('.mv.cur');
  if (cur) {
    const top = cur.offsetTop - el.offsetTop;
    if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - 30) el.scrollTop = top - el.clientHeight / 2;
  }
}
function renderVarbar() {
  const vb = $('varbar');
  if (!variation) { vb.style.display = 'none'; return; }
  vb.style.display = '';
  const p0 = C.parseFen(positions[variation.base]);
  let num = p0.full, white = p0.turn === 'w';
  const parts = variation.moves.map((m, k) => {
    let s = '';
    if (white) s = num + '. ';
    else if (k === 0) s = num + '… ';
    const bd = m.cls && S.badges ? badge(m.cls.type, 'vb') : '';
    s += k === variation.idx - 1 ? `<b style="color:#fff">${bd}${esc(m.san)}</b>` : bd + esc(m.san);
    if (!white) num++;
    white = !white;
    return s;
  });
  $('vartext').innerHTML = 'Variante: ' + parts.join(' ');
}
function renderProgress() {
  const w = $('progressWrap');
  w.style.display = 'none';
  if (!analyzing || !game) return;
  const done = evals.filter(Boolean).length, tot = positions.length;
  const pct = Math.round(done / tot * 100);
  $('progBar').style.width = pct + '%';
  $('progPct').textContent = pct + '%';
  $('progText').textContent = Engine.status === 'loading' ? 'Stockfish 19 wird geladen …' : `Analysiere Zug ${Math.ceil(done / 2)} von ${Math.ceil((tot - 1) / 2)}`;
  renderSummary(); renderGraph();
}
function renderEmpty() {
  if (game) return;
  $('lines').innerHTML = '';
}
function renderBoardAndInfo() {
  renderBoard(); renderEvalBar(); renderPlayers(); renderFeedback(); renderVarbar();
  requestLive();
  renderEngineLines(); renderGraph();
  renderMoves();
  if (variation) classifyVariation();
}
function renderAll() {
  if (!game) { freeBoardRender(); return; }
  renderBoardAndInfo(); renderSummary(); renderProgress();
}
function freeBoardRender() { renderEmpty(); }

// ---------- interaction ----------
function goto(p, fx = true) {
  if (!game) return;
  if (game.trainer && trainSt && trainSt.busy) return; // no browsing while moves are being shown
  const target = Math.max(0, Math.min(positions.length - 1, p));
  if (fx && !variation) {
    if (target === ply + 1) { animMove(game.moves[ply]); Sound.forMove(game.moves[ply], positions[target]); }
    else if (target === ply - 1) { animMove(game.moves[target], true); Sound.play('move'); }
  }
  variation = null; selected = null;
  ply = target;
  renderBoardAndInfo();
}
function next() {
  if (variation) {
    if (variation.idx < variation.moves.length) {
      const m = variation.moves[variation.idx];
      animMove(m); Sound.forMove(m, variation.fens[variation.idx]);
      variation.idx++; selected = null; renderBoardAndInfo();
    }
    return;
  }
  goto(ply + 1);
}
function prev() {
  if (variation) {
    if (variation.idx > 0) { animMove(variation.moves[variation.idx - 1], true); Sound.play('move'); variation.idx--; }
    if (variation.idx === 0) { ply = variation.base; variation = null; }
    selected = null; renderBoardAndInfo(); return;
  }
  goto(ply - 1);
}
function doMove(m) {
  const fen = curFen();
  const p = C.parseFen(fen);
  const u = C.uci(m);
  selected = null;
  if (game && game.trainer) { trainerMove(m); return; }
  const sanNow = C.san(p, m);
  animMove({ from: m.from, to: m.to, san: sanNow });
  Sound.forMove({ san: sanNow }, C.toFen(C.make(p, m)));
  if (game.free && !variation) {
    // free board: the line itself is the "game"
    const s = C.san(p, m);
    game.moves = game.moves.slice(0, ply);
    const np = C.make(p, m);
    game.moves.push({ san: s, uci: u, from: m.from, to: m.to, piece: m.piece, captured: m.captured, promo: m.promo || null, fenBefore: fen, fenAfter: C.toFen(np) });
    positions = [game.startFen, ...game.moves.map(x => x.fenAfter)];
    ply++;
    renderBoardAndInfo(); return;
  }
  if (!variation && ply < game.moves.length && game.moves[ply].uci === u) { goto(ply + 1, false); return; }
  if (variation && variation.idx < variation.moves.length && variation.moves[variation.idx].uci === u) { variation.idx++; renderBoardAndInfo(); return; }
  const nf = C.toFen(C.make(p, m));
  const mv = mkMove(p, m);
  if (!variation) variation = { base: ply, moves: [mv], fens: [nf], idx: 1 };
  else {
    variation.moves = variation.moves.slice(0, variation.idx); variation.fens = variation.fens.slice(0, variation.idx);
    variation.moves.push(mv); variation.fens.push(nf); variation.idx++;
  }
  renderBoardAndInfo();
}
boardEl.addEventListener('click', e => {
  const sqEl = e.target.closest('.sq');
  if (!sqEl || !game) return;
  // training: while browsing earlier moves, a tap on the board returns to the task position
  if (game.trainer && ply !== positions.length - 1) { if (!trainSt || !trainSt.busy) goto(positions.length - 1); return; }
  const s = +sqEl.dataset.s;
  const p = C.parseFen(curFen());
  const piece = p.b[s];
  if (selected != null) {
    const ms = C.legal(p).filter(m => m.from === selected && m.to === s);
    if (ms.length) {
      if (ms.length > 1) { askPromo(ms); return; }
      doMove(ms[0]); return;
    }
  }
  if (piece && C.colorOf(piece) === p.turn && s !== selected) selected = s;
  else selected = null;
  renderBoard();
});
function askPromo(ms) {
  pendingPromo = ms;
  const color = C.colorOf(ms[0].piece);
  $('promoChoices').innerHTML = ['q', 'r', 'b', 'n'].map(t => {
    const k = color === 'w' ? t.toUpperCase() : t;
    return `<button data-pr="${t}" style="background-image:url('${pieceUrl(k)}')"></button>`;
  }).join('');
  $('promo').classList.add('open');
}
$('promo').addEventListener('click', e => {
  const b = e.target.closest('button');
  $('promo').classList.remove('open');
  if (b && pendingPromo) { const m = pendingPromo.find(x => x.promo === b.dataset.pr); if (m) doMove(m); }
  pendingPromo = null;
});
$('lines').addEventListener('click', e => {
  const pv = e.target.closest('.pv');
  if (!pv || pv.dataset.line == null) return;
  const cl = currentLines();
  const L = cl && cl.lines[+pv.dataset.line];
  if (!L) return;
  if (variation) {
    // extend from the current variation position
    let fen = curFen();
    variation.moves = variation.moves.slice(0, variation.idx); variation.fens = variation.fens.slice(0, variation.idx);
    for (const u of L.pv.slice(0, 8)) {
      const p = C.parseFen(fen), m = C.findMove(p, u);
      if (!m) break;
      variation.moves.push(mkMove(p, m));
      fen = C.toFen(C.make(p, m)); variation.fens.push(fen);
    }
    variation.idx++;
    renderBoardAndInfo();
  } else playLine(L.pv.slice(0, 8));
});
$('moves').addEventListener('click', e => { const m = e.target.closest('.mv[data-ply]'); if (m) goto(+m.dataset.ply); });
$('graph').addEventListener('click', e => {
  const r = e.currentTarget.getBoundingClientRect();
  goto(Math.round((e.clientX - r.left) / r.width * (positions.length - 1)));
});
$('bFirst').onclick = () => goto(0);
$('bPrev').onclick = prev;
$('bNext').onclick = next;
$('bLast').onclick = () => goto(positions.length - 1);
$('bFlip').onclick = () => { flipped = !flipped; renderBoardAndInfo(); };
$('bExitVar').onclick = () => { if (variation) goto(variation.base); };
document.addEventListener('keydown', e => {
  if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') return;
  if (e.key === 'ArrowLeft') prev(); else if (e.key === 'ArrowRight') next();
  else if (e.key === 'ArrowUp') goto(0); else if (e.key === 'ArrowDown') goto(positions.length - 1);
  else if (e.key === 'f') $('bFlip').click();
});
// swipe left/right on the board to step through moves
(() => {
  let sx = null, sy = null;
  const bw = $('boardwrap');
  bw.addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  bw.addEventListener('touchend', e => {
    if (sx == null) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) { dx < 0 ? next() : prev(); }
    sx = null;
  }, { passive: true });
})();

// ---------- modals ----------
function openModal(id) { $(id).classList.add('open'); }
// While any sheet/overlay is open the page behind must not scroll (iOS ignores overflow:hidden on body,
// so the body is pinned with position:fixed and the scroll position restored afterwards).
let scrollLockY = null;
function syncScrollLock() {
  const open = !!document.querySelector('.modal.open, #anaov.open, #clockView.open');
  const b = document.body.style;
  if (open && scrollLockY == null) {
    scrollLockY = window.scrollY;
    Object.assign(b, { position: 'fixed', top: -scrollLockY + 'px', left: '0', right: '0', width: '100%' });
  } else if (!open && scrollLockY != null) {
    const y = scrollLockY; scrollLockY = null;
    Object.assign(b, { position: '', top: '', left: '', right: '', width: '' });
    window.scrollTo(0, y);
  }
}
new MutationObserver(syncScrollLock).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
function closeModals() { document.querySelectorAll('.modal').forEach(m => m.classList.remove('open')); }
document.querySelectorAll('.modal').forEach(m => m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) closeModals(); }));
function openPgnModal() { $('impErr').style.display = 'none'; $('multiPick').innerHTML = ''; openModal('mImport'); }
$('btnSettings').onclick = () => { renderSettings(); renderArchiveInfo(); openModal('mSettings'); };

function showErr(msg) { const e = $('impErr'); e.textContent = msg; e.style.display = 'block'; }
function importText(text) {
  text = (text || '').trim();
  if (!text) { showErr('Bitte zuerst ein PGN einfügen.'); return; }
  if (/^([rnbqkpRNBQKP1-8]+\/){7}[rnbqkpRNBQKP1-8]+(\s+[wb])/.test(text)) {
    try { freeBoard(text); } catch (e) { showErr('FEN ungültig: ' + e.message); }
    return;
  }
  const games = C.splitPgn(text);
  if (games.length > 1) { pickGame(games); return; }
  importOne(games[0] || text);
}
function importOne(pgn) {
  try {
    const g = C.parsePgn(pgn);
    if (!g.moves.length) { showErr('In diesem PGN wurden keine Züge gefunden.'); return; }
    rememberMe(g.headers);
    const id = gameId(g);
    const cached = storedGames().find(x => x.id === id);
    loadGame(g, pgn, cached);
  } catch (e) { showErr('PGN konnte nicht gelesen werden: ' + e.message); }
}
function pickGame(games) {
  const items = games.map((t, k) => {
    const h = {}; t.replace(/\[(\w+)\s+"([^"]*)"\]/g, (_, a, b) => { h[a] = b; });
    return `<div class="g" data-k="${k}"><div class="nm">${esc(h.White || '?')} – ${esc(h.Black || '?')} <span class="sub">${esc(h.Result || '')}</span><div class="sub">${esc(h.Date || '')} ${esc(h.TimeControl ? '· ' + h.TimeControl : '')}</div></div><span>›</span></div>`;
  }).join('');
  $('multiPick').innerHTML = `<div class="hint" style="margin-top:14px">${games.length} Partien gefunden – wähle eine:</div><div class="glist">${items}</div>`;
  $('multiPick').onclick = e => { const g = e.target.closest('.g'); if (g) importOne(games[+g.dataset.k]); };
}
$('bAnalyze').onclick = () => importText($('pgnIn').value);

// ---------- import from chess.com / Lichess (external build only) ----------
const TC = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Schnellschach', classical: 'Klassisch', daily: 'Täglich', correspondence: 'Fernschach', ultraBullet: 'UltraBullet' };
const CC_DRAW = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];
let accGames = [];
async function getJson(url, opts) {
  const r = await fetch(url, opts);
  if (r.status === 404) throw new Error('Benutzer nicht gefunden');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
const errText = (src, e) => src + ': ' + (e.name === 'TypeError' ? 'keine Verbindung oder vom Browser blockiert' : e.message);
// Paging state per account: chess.com walks its monthly archives backwards, Lichess pages with `until`.
let accState = null;
async function loadChesscom(user, st) {
  const u = user.toLowerCase();
  if (!st.archives) {
    const arch = await getJson(`https://api.chess.com/pub/player/${encodeURIComponent(u)}/games/archives`);
    st.archives = arch.archives || []; st.idx = st.archives.length - 1;
  }
  const out = [];
  while (st.idx >= 0 && out.length < 20) {
    const d = await getJson(st.archives[st.idx--]);
    for (const g of (d.games || [])) {
      if (!g.pgn || (g.rules && g.rules !== 'chess')) continue;
      const white = (g.white.username || '').toLowerCase() === u;
      const me = white ? g.white : g.black, op = white ? g.black : g.white;
      out.push({ src: 'chess.com', pgn: g.pgn, t: (g.end_time || 0) * 1000, white, me: me.username, op: op.username, opElo: op.rating, myElo: me.rating,
        res: me.result === 'win' ? 'w' : CC_DRAW.includes(me.result) ? 'd' : 'l', tc: g.time_class, open: openingFamily(g.eco || '') });
    }
  }
  st.done = st.idx < 0;
  return out;
}
async function loadLichess(user, st) {
  const u = user.toLowerCase(), max = 30;
  const r = await fetch(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?max=${max}&pgnInJson=true&clocks=true&opening=true${st.until ? '&until=' + st.until : ''}`, { headers: { Accept: 'application/x-ndjson' } });
  if (r.status === 404) throw new Error('Benutzer nicht gefunden');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const lines = (await r.text()).split('\n').filter(Boolean).map(l => JSON.parse(l));
  if (lines.length) st.until = Math.min(...lines.map(g => g.createdAt)) - 1;
  st.done = lines.length < max;
  return lines.filter(g => g.pgn && g.variant === 'standard' && g.status !== 'aborted' && g.status !== 'noStart').map(g => {
    const wName = (g.players.white.user && g.players.white.user.name) || 'Anonym', bName = (g.players.black.user && g.players.black.user.name) || 'Anonym';
    const white = wName.toLowerCase() === u;
    const color = white ? 'white' : 'black';
    const mine = white ? g.players.white : g.players.black;
    return { src: 'Lichess', pgn: g.pgn, t: g.lastMoveAt || g.createdAt, white, me: white ? wName : bName, op: white ? bName : wName,
      opElo: (white ? g.players.black : g.players.white).rating, myElo: mine.rating != null ? mine.rating + (mine.ratingDiff || 0) : null,
      res: !g.winner ? 'd' : g.winner === color ? 'w' : 'l', tc: g.speed, open: openingFamily(g.opening && g.opening.name || '') };
  });
}
// Identify a game by its headers (cheap, no move parsing) to mark already analysed games.
function pgnHeaders(pgn) { const h = {}; pgn.replace(/\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]/g, (_, k, v) => { h[k] = v; return ''; }); return h; }
function headerKey(h) {
  if (h.Link) return h.Link;
  if (h.Site && /lichess\.org\/\w{8}/.test(h.Site)) return h.Site.slice(0, 28);
  return [h.White, h.Black, h.UTCDate || h.Date, h.UTCTime || h.StartTime || ''].join('|');
}
function analysedKeys() { return new Set(storedGames().filter(g => g.ev && !g.hid && g.h).map(g => headerKey(g.h))); }
// more=false: fresh first page; more=true: next (older) page. Returns error text or ''.
async function fetchAccountGames(more) {
  if (!more || !accState) accState = { cc: S.ccUser ? {} : null, li: S.liUser ? {} : null };
  const jobs = [];
  if (accState.cc && !accState.cc.done) jobs.push(loadChesscom(S.ccUser, accState.cc).catch(e => { accState.cc.done = true; throw new Error(errText('chess.com', e)); }));
  if (accState.li && !accState.li.done) jobs.push(loadLichess(S.liUser, accState.li).catch(e => { accState.li.done = true; throw new Error(errText('Lichess', e)); }));
  const res = await Promise.allSettled(jobs);
  const fresh = res.filter(r => r.status === 'fulfilled').flatMap(r => r.value);
  accGames = (more ? accGames.concat(fresh) : fresh).sort((x, y) => y.t - x.t);
  if (!more) LS.set('sa_accgames', accGames.slice(0, 40));
  return res.filter(r => r.status === 'rejected').map(r => r.reason.message).join(' · ');
}
let lastFetch = 0, fetching = false;
async function loadAccountGames(more = false, fromInputs = false) {
  if (fromInputs) {
    S.ccUser = $('ccUser').value.trim(); S.liUser = $('liUser').value.trim(); saveSettings();
    if (S.ccUser || S.liUser) $('accCard').style.display = 'none';
    renderAccInfo();
    fetchRatings();
  }
  const err = $('accErr'); err.style.display = 'none';
  if (!S.ccUser && !S.liUser) { if (fromInputs) { err.textContent = 'Gib mindestens einen Benutzernamen ein.'; err.style.display = 'block'; } return; }
  if (fetching) return;
  fetching = true; lastFetch = Date.now();
  $('bRefresh').classList.add('spinning');
  if (!more && !accGames.length) $('accList').innerHTML = '<div class="hint">Lade Partien …</div>';
  else { const b = $('bMoreGames'); if (b) { b.disabled = true; b.textContent = 'Lade …'; } }
  const msg = await fetchAccountGames(more);
  fetching = false;
  $('bRefresh').classList.remove('spinning');
  if (msg) { err.textContent = msg; err.style.display = 'block'; }
  renderAccList();
}
function timeAgo(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'gerade eben';
  const m = Math.floor(s / 60); if (m < 60) return `vor ${m} Min.`;
  const h = Math.floor(m / 60); if (h < 24) return `vor ${h} Std.`;
  const d = Math.floor(h / 24); if (d === 1) return 'gestern'; if (d < 7) return `vor ${d} Tagen`;
  const w = Math.floor(d / 7); if (d < 30) return w === 1 ? 'vor 1 Woche' : `vor ${w} Wochen`;
  const mo = Math.floor(d / 30); if (d < 365) return mo === 1 ? 'vor 1 Monat' : `vor ${mo} Monaten`;
  const y = Math.floor(d / 365); return y === 1 ? 'vor 1 Jahr' : `vor ${y} Jahren`;
}
function renderAccInfo() {
  const parts = [];
  if (S.ccUser) parts.push('chess.com: <b>' + esc(S.ccUser) + '</b>');
  if (S.liUser) parts.push('Lichess: <b>' + esc(S.liUser) + '</b>');
  $('accInfo').innerHTML = parts.length ? parts.join(' · ') + ' · <button id="bEditAcc">ändern</button>' : '';
  if (!parts.length) { $('accCard').style.display = ''; }
}
function renderAccList() {
  const el = $('accList');
  renderFilters();
  renderBilanz();
  renderOpenings();
  renderTiles();
  if (!accGames.length) {
    el.innerHTML = (S.ccUser || S.liUser) && !fetching ? '<div class="hint">Keine Partien gefunden.</div>' : '';
    return;
  }
  const done = analysedKeys();
  const canMore = accState && ((accState.cc && !accState.cc.done) || (accState.li && !accState.li.done));
  const shown = accGames.map((g, k) => [g, k]).filter(([g]) => passFilter(g));
  if (!shown.length) { el.innerHTML = '<div class="hint">Keine Partien für diesen Filter.</div>' + (canMore ? '<button class="iconbtn" id="bMoreGames" style="width:100%;margin-top:8px">Ältere Partien laden</button>' : ''); return; }
  const full = shown.length;
  const page = shown.slice(0, listLimit);
  el.innerHTML = page.map(([g, k]) => `<div class="g" data-acc="${k}"><span class="res ${g.res}">${g.res === 'w' ? 'S' : g.res === 'l' ? 'N' : '½'}</span><div class="nm"><div class="top"><span>${g.white ? '♔' : '♚'} gegen ${esc(g.op)} ${g.opElo ? `<span class="sub">(${esc(g.opElo)})</span>` : ''}</span><span class="ago">${timeAgo(g.t)}</span></div><div class="sub"><span class="srcchip ${g.src === 'Lichess' ? 'li' : 'cc'}">${esc(g.src)}</span>${esc(TC[g.tc] || g.tc || '')}${done.has(headerKey(pgnHeaders(g.pgn))) ? ' · <span style="color:#81b64c">✓ analysiert</span>' : ''}</div></div><span>›</span></div>`).join('') +
    (full > listLimit ? `<button class="iconbtn" id="bShowMore" style="width:100%;margin-top:8px">Mehr anzeigen (${full - listLimit} weitere)</button>`
      : canMore ? '<button class="iconbtn" id="bMoreGames" style="width:100%;margin-top:8px">Ältere Partien laden</button>' : '');
}
let listLimit = 10;
function openAccGame(g) {
  LS.set('sa_me', g.me.toLowerCase());
  importOne(g.pgn);
}
$('accList').onclick = e => {
  if (e.target.closest('#bMoreGames')) { listLimit += 15; loadAccountGames(true); return; }
  if (e.target.closest('#bShowMore')) { listLimit += 15; renderAccList(); return; }
  const it = e.target.closest('[data-acc]');
  if (!it) return;
  const g = accGames[+it.dataset.acc];
  if (g) openAccGame(g);
};
$('bLoadGames').onclick = () => loadAccountGames(false, true);
$('bRefresh').onclick = () => loadAccountGames(false);
$('accInfo').onclick = e => {
  if (!e.target.closest('#bEditAcc')) return;
  $('ccUser').value = S.ccUser || ''; $('liUser').value = S.liUser || '';
  const c = $('accCard'); c.style.display = c.style.display === 'none' ? '' : 'none';
};
$('bHomePgn').onclick = openPgnModal;
$('bHomeSaved').onclick = () => { renderGameList(); openModal('mSaved'); };
$('bHomeFree').onclick = () => freeBoard();

// ---------- chess clock (for over-the-board games) ----------
// Two modes: "classic" (two big halves, tap after your move) and "voice" (moves are spoken, the clock switches by itself,
// a board in the middle shows the game; at the end the game is analysed).
const CLOCK_PRESETS = [[1, 0, 'Bullet'], [2, 1, 'Bullet'], [3, 0, 'Blitz'], [3, 2, 'Blitz'], [5, 0, 'Blitz'], [5, 3, 'Blitz'],
  [10, 0, 'Schnell'], [10, 5, 'Schnell'], [15, 10, 'Schnell'], [30, 0, 'Klassisch'], [60, 0, 'Klassisch'], [90, 30, 'Klassisch']];
const clkPages = ['clkMode', 'clkSetup', 'clkPlay', 'clkVoice'];
// Voice input is switched off for now (VOICE_CLOCK in build.py); then the clock opens directly as classic clock.
const VOICE_CLOCK = !!window.SA_VOICE_CLOCK && typeof Voice !== 'undefined';
function clkPage(id) { clkPages.forEach(p => { $(p).style.display = p === id ? '' : 'none'; }); }
const Clock = {
  mode: 'classic', tc: null, left: { w: 0, b: 0 }, moves: { w: 0, b: 0 }, turn: null, running: false, last: 0, timer: null, flag: null, lock: null, sound: true,
  open() {
    Dict.stop(); this.stop(); this.turn = null; this.flag = null;
    $('dRes').style.display = 'none';
    if (VOICE_CLOCK) clkPage('clkMode'); else this.setup('classic');
    $('clkBack').style.display = VOICE_CLOCK ? '' : 'none';
    $('clockView').classList.add('open');
  },
  setup(mode) {
    this.mode = mode;
    const tc = S.clockTC || [5, 0];
    $('clkMin').value = tc[0]; $('clkInc').value = tc[1];
    const nm = S.clockNames || [S.ccUser || S.liUser || '', ''];
    $('clkWName').value = nm[0] || ''; $('clkBName').value = nm[1] || '';
    const v = mode === 'voice';
    $('clkSetTitle').textContent = v ? 'Uhr mit Spracheingabe' : VOICE_CLOCK ? 'Klassische Uhr' : 'Schachuhr';
    $('clkNames').style.display = v ? '' : 'none';
    $('vTestBox').style.display = v ? '' : 'none';
    $('clkHint').textContent = v
      ? 'Leg das Handy zwischen euch, Weiß unten. Nach jedem Zug den Zug ansagen, z. B. „Springer f3“ – die Uhr wechselt von selbst. Versteht die App etwas nicht, fragt sie nach.'
      : 'Leg das Handy zwischen euch. Wer am Zug war, tippt nach seinem Zug auf seine Hälfte. Schwarz tippt zuerst, damit die Uhr von Weiß startet.';
    this.renderPresets();
    clkPage('clkSetup');
  },
  close() { this.stop(); this.releaseLock(); Dict.stop(); try { speechSynthesis.cancel(); } catch (e) { /* ignore */ } $('clockView').classList.remove('open'); },
  renderPresets() {
    const m = +$('clkMin').value, i = +$('clkInc').value;
    $('clkPresets').innerHTML = CLOCK_PRESETS.map(([a, b, n]) => `<button class="clkpre${a === m && b === i ? ' on' : ''}" data-tc="${a},${b}">${a} + ${b}<small>${n}</small></button>`).join('');
  },
  start() {
    const m = Math.max(0, Math.min(180, +$('clkMin').value || 0)), inc = Math.max(0, Math.min(60, +$('clkInc').value || 0));
    if (!m && !inc) return;
    S.clockTC = [m, inc];
    if (this.mode === 'voice') S.clockNames = [$('clkWName').value.trim(), $('clkBName').value.trim()];
    saveSettings();
    this.tc = { ms: m * 60000 || 10000, inc: inc * 1000 };
    this.left = { w: this.tc.ms, b: this.tc.ms }; this.moves = { w: 0, b: 0 };
    this.turn = null; this.running = false; this.flag = null;
    $('clkPause').textContent = 'Pause'; $('vPause').textContent = 'Pause';
    if (this.mode === 'voice') { this.sound = false; Dict.prepare(); clkPage('clkVoice'); } // iOS: sound playback can block the microphone
    else { this.sound = true; clkPage('clkPlay'); }
    this.requestLock();
    this.render();
  },
  // classic: tap on a half = that player finished his move
  press(side) {
    if (this.flag) return;
    if (this.turn && this.turn !== side) return;
    if (!this.turn) { this.turn = side === 'b' ? 'w' : 'b'; this.go(); this.click(); this.render(); return; }
    if (!this.running) return;
    this.moved(side);
    this.click();
  },
  // a move of `side` was made (tap or voice): add increment, switch
  moved(side) {
    this.tick();
    if (this.flag) return;
    this.left[side] += this.tc.inc; this.moves[side]++;
    this.turn = side === 'w' ? 'b' : 'w';
    this.render();
  },
  go() { this.running = true; this.last = performance.now(); clearInterval(this.timer); this.timer = setInterval(() => { this.tick(); this.render(); }, 100); },
  stop() { this.tick(); this.running = false; clearInterval(this.timer); this.timer = null; },
  tick() {
    if (!this.running || !this.turn) return;
    const now = performance.now();
    this.left[this.turn] -= now - this.last; this.last = now;
    if (this.left[this.turn] <= 0) {
      this.left[this.turn] = 0; this.flag = this.turn; this.running = false; clearInterval(this.timer);
      if (this.mode === 'voice') Dict.onFlag(this.flag);
      else if (this.sound) { Sound.play('capture'); setTimeout(() => Sound.play('capture'), 250); }
    }
  },
  pause() {
    if (this.flag || !this.turn) return;
    if (this.running) this.stop(); else this.go();
    const t = this.running ? 'Pause' : 'Weiter';
    $('clkPause').textContent = t; $('vPause').textContent = t;
    if (this.mode === 'voice') { if (this.running) Dict.listen(); else Dict.pauseListen(); }
    this.render();
  },
  click() { if (this.sound && S.sound) Sound.play('move'); },
  fmt(ms) {
    if (ms < 10000) return (Math.floor(ms / 100) / 10).toFixed(1);
    const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    return h ? `${h}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`;
  },
  render() {
    const voice = this.mode === 'voice';
    const nm = S.clockNames || ['', ''];
    for (const side of ['w', 'b']) {
      const el = voice ? $(side === 'w' ? 'vW' : 'vB') : $(side === 'w' ? 'clkW' : 'clkB'), ms = this.left[side];
      const who = voice ? ((side === 'w' ? nm[0] : nm[1]) || (side === 'w' ? 'Weiß' : 'Schwarz')) : (side === 'w' ? 'Weiß' : 'Schwarz');
      el.querySelector('.clkt').textContent = this.fmt(ms);
      el.querySelector('.clkm').textContent = this.flag === side ? 'Zeit abgelaufen'
        : !this.turn ? (voice ? who : side === 'b' ? 'Schwarz – tippen zum Start' : 'Weiß')
          : `${who} · ${this.moves[side]} ${this.moves[side] === 1 ? 'Zug' : 'Züge'}${this.turn === side && !this.running && !this.flag ? ' · Pause' : ''}`;
      const base = voice ? 'vclk ' : 'clkside ';
      el.className = base + (side === 'b' ? 'top' : 'bottom') + (this.flag === side ? ' flag' : this.turn === side && this.running ? ' run' : ' wait') + (ms < 20000 ? ' low' : '');
    }
    $('clkSound').textContent = this.sound ? 'Ton an' : 'Ton aus';
  },
  // keep the screen on while the clock is in use (iOS 16.4+)
  async requestLock() { try { if ('wakeLock' in navigator) this.lock = await navigator.wakeLock.request('screen'); } catch (e) { /* ignore */ } },
  releaseLock() { try { if (this.lock) this.lock.release(); } catch (e) { /* ignore */ } this.lock = null; },
};

// ---------- voice mode: spoken moves, spoken questions ----------
const PIECE_DE = { p: 'Bauer', n: 'Springer', b: 'Läufer', r: 'Turm', q: 'Dame', k: 'König' };
const sqName = C.sqName;
const sqSpeak = s => 'abcdefgh'[s & 7].toUpperCase() + ' ' + (8 - (s >> 3));
const Dict = {
  on: false, rec: null, pos: null, moves: [], sel: null, opts: [], err: null, msg: '', speaking: false, started: false, lastAsk: 0,
  prepare() {
    this.stop();
    this.pos = C.parseFen(C.START); this.moves = []; this.sel = null; this.opts = []; this.started = false;
    this.msg = 'Tippe auf „Start“, wenn Weiß beginnt.';
    $('vStart').style.display = '';
    this.render();
  },
  begin() { // user tap: starts White's clock, unlocks speech output on iOS
    $('vStart').style.display = 'none';
    this.started = true; this.on = true;
    Clock.turn = 'w'; Clock.go(); Clock.render();
    this.msg = 'Sag den Zug an, z. B. „e4“ oder „Springer f3“.';
    this.render();
    this.say('Los gehts');
  },
  stop() { this.on = false; this.pauseListen(); },
  pauseListen() { const r = this.rec; this.rec = null; try { if (r) r.abort(); } catch (e) { /* ignore */ } },
  listen() {
    if (!this.on || this.rec || this.speaking || !Clock.running) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { this.msg = '✗ Spracherkennung nicht verfügbar – Züge auf dem Brett antippen.'; this.renderStat(); return; }
    const rec = new SR();
    rec.lang = 'de-DE'; rec.interimResults = true; rec.continuous = true; rec.maxAlternatives = 5;
    rec.onresult = e => {
      if (this.speaking) return;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) this.heard([...r].map(a => a.transcript));
        else { this.msg = `„${esc(r[0].transcript)}“ …`; this.renderStat(); }
      }
    };
    rec.onerror = e => {
      this.err = e.error;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        this.on = false; this.msg = '✗ Mikrofon/Spracherkennung nicht erlaubt – Züge auf dem Brett antippen.'; this.renderStat();
      }
    };
    rec.onend = () => {
      if (this.rec === rec) this.rec = null;
      if (this.on && !this.speaking) setTimeout(() => this.listen(), this.err && this.err !== 'no-speech' ? 600 : 80); // keep listening
      this.err = null;
    };
    this.rec = rec;
    try { rec.start(); } catch (e) { this.rec = null; }
  },
  // speak a short sentence; the microphone pauses meanwhile so the app doesn't hear itself
  say(text) {
    const synth = window.speechSynthesis;
    if (!synth || !window.SpeechSynthesisUtterance) { this.listen(); return; }
    this.speaking = true; this.pauseListen();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'de-DE'; u.rate = 1.1;
    const v = synth.getVoices().find(x => /^de/i.test(x.lang));
    if (v) u.voice = v;
    const done = () => { if (!this.speaking) return; this.speaking = false; setTimeout(() => this.listen(), 150); };
    u.onend = done; u.onerror = done;
    setTimeout(done, 4000); // safety net if onend never fires
    try { synth.cancel(); synth.speak(u); } catch (e) { done(); }
  },
  // does the text look like an attempt at a move? (other chatter is ignored silently)
  chessy(t) { return /[a-h]\s?[1-8]|springer|l(ä|ae|e)ufer|turm|dame|k(ö|oe|o)nig|bauer|rochade|schl(ä|ae)gt|nimmt|zur(ü|ue)ck|eins|zwei|drei|vier|fünf|sechs|sieben|acht/i.test(t); },
  heard(alts) {
    if (!this.started || Clock.flag) return;
    if (this.opts.length) { // answer to "von welchem Feld?"
      const k = this.pickFrom(alts);
      if (k != null) { this.apply(this.opts[k]); return; }
    }
    let ambiguous = null, wasChessy = false, parsedTo = false;
    for (const a of alts) {
      const res = Voice.match(a, this.pos);
      if (res.undo) { this.undo(); return; }
      if (res.moves.length === 1) { this.apply(res.moves[0]); return; }
      if (res.moves.length > 1 && !ambiguous) ambiguous = res.moves;
      if (this.chessy(a)) wasChessy = true;
      if (res.parsed && (res.parsed.to || res.parsed.castle)) parsedTo = true;
    }
    if (ambiguous) { this.ask(ambiguous); return; }
    this.msg = `✗ „${esc(alts[0])}“ – ${parsedTo ? 'dieser Zug geht nicht' : 'nicht verstanden'}`;
    this.renderStat();
    if (wasChessy && Date.now() - this.lastAsk > 1500) { this.lastAsk = Date.now(); this.say(parsedTo ? 'Der Zug geht nicht. Nochmal bitte.' : 'Nochmal bitte.'); }
  },
  ask(opts) {
    this.opts = opts;
    const pc = PIECE_DE[opts[0].piece.toLowerCase()];
    const from = opts.map(m => sqSpeak(m.from));
    this.msg = `Welcher ${esc(pc)}? Von ${opts.map(m => sqName(m.from)).join(' oder ')}?`;
    this.render();
    this.lastAsk = Date.now();
    this.say(`${pc} von ${from.slice(0, -1).join(', ')} oder ${from[from.length - 1]}?`);
  },
  // "b1", "b", "von f drei", "eins" → which of the ambiguous moves
  pickFrom(alts) {
    for (const a of alts) {
      const toks = Voice.normalise(a);
      const sq = toks.find(t => this.opts.some(m => sqName(m.from) === t));
      if (sq) return this.opts.findIndex(m => sqName(m.from) === sq);
      const LET = { a: 'a', ah: 'a', be: 'b', b: 'b', ce: 'c', c: 'c', ze: 'c', de: 'd', d: 'd', die: 'd', e: 'e', eh: 'e', ef: 'f', f: 'f', ge: 'g', g: 'g', ha: 'h', h: 'h' };
      for (const t of toks) {
        const f = LET[t] || (/^[1-8]$/.test(t) ? t : null);
        if (!f) continue;
        const hits = this.opts.map((m, i) => [m, i]).filter(([m]) => sqName(m.from)[0] === f || sqName(m.from)[1] === f);
        if (hits.length === 1) return hits[0][1];
      }
      const res = Voice.match(a, this.pos); // full move said again ("Springer b d2")
      if (res.moves.length === 1) { const i = this.opts.findIndex(m => C.uci(m) === C.uci(res.moves[0])); if (i >= 0) return i; }
    }
    return null;
  },
  apply(m) {
    const side = this.pos.turn, san = C.san(this.pos, m), n = this.pos.full;
    this.moves.push({ uci: C.uci(m), san, from: m.from, to: m.to });
    this.pos = C.make(this.pos, m); this.sel = null; this.opts = [];
    this.msg = `✓ <b>${n}${side === 'w' ? '.' : '…'} ${esc(san)}</b>`;
    if (this.started && Clock.turn === side && !Clock.flag) Clock.moved(side); // clock switches by itself
    const st = C.status(this.pos);
    this.render();
    if (st === 'mate' || st === 'stalemate') {
      Clock.stop(); this.stop();
      this.msg += st === 'mate' ? ' – Schachmatt!' : ' – Patt.';
      this.renderStat();
      this.say(st === 'mate' ? 'Schachmatt.' : 'Patt.');
      setTimeout(() => openResult(), 900);
    }
  },
  undo() {
    if (!this.moves.length) return;
    const last = this.moves.pop();
    let p = C.parseFen(C.START);
    for (const mv of this.moves) p = C.make(p, C.legal(p).find(x => C.uci(x) === mv.uci));
    this.pos = p; this.sel = null; this.opts = [];
    if (this.started && !Clock.flag) { // give the move back to the player who made it
      const side = p.turn;
      Clock.tick(); Clock.moves[side] = Math.max(0, Clock.moves[side] - 1); Clock.left[side] = Math.max(0, Clock.left[side] - Clock.tc.inc);
      Clock.turn = side; Clock.render();
    }
    this.msg = `↶ ${esc(last.san)} zurückgenommen`;
    this.render();
    this.say('Zurückgenommen.');
  },
  onFlag(side) {
    this.stop();
    this.msg = `Zeit abgelaufen: ${side === 'w' ? 'Weiß' : 'Schwarz'}`; this.renderStat();
    this.say('Zeit abgelaufen.');
    setTimeout(() => openResult(), 900);
  },
  tap(s) {
    if (!this.started) return;
    const legal = C.legal(this.pos);
    if (this.sel != null) {
      const m = legal.filter(x => x.from === this.sel && x.to === s);
      if (m.length) { this.apply(m.find(x => !x.promo || x.promo === 'q') || m[0]); return; }
    }
    this.sel = legal.some(x => x.from === s) ? s : null;
    this.render();
  },
  pgn(result) {
    const d = new Date(), date = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
    const [w, b] = S.clockNames || ['', ''];
    const tc = Clock.tc ? `${Math.round(Clock.tc.ms / 1000)}+${Math.round(Clock.tc.inc / 1000)}` : '-';
    let body = '';
    this.moves.forEach((m, i) => { body += (i % 2 === 0 ? `${i / 2 + 1}. ` : '') + m.san + ' '; });
    return `[Event "Partie am Brett"]\n[Site "Zugzwang"]\n[Date "${date}"]\n[White "${w || 'Weiß'}"]\n[Black "${b || 'Schwarz'}"]\n[Result "${result}"]\n[TimeControl "${tc}"]\n\n${body}${result}\n`;
  },
  renderStat() { $('dStat').innerHTML = this.msg; },
  render() {
    if (!this.pos) return;
    const last = this.moves[this.moves.length - 1];
    const boardImg = S.theme === 'image' ? LS.get('sa_board_img', null) : null;
    const [l, dk] = S.theme === 'custom' ? [S.boardLight, S.boardDark] : (THEMES[S.theme] || THEMES.green);
    let h = '';
    for (let s = 0; s < 64; s++) {
      const r = s >> 3, f = s & 7, light = (r + f) % 2 === 0, pc = this.pos.b[s];
      h += `<div data-ds="${s}" class="sq ${light ? 'l' : 'd'}${s === this.sel ? ' sel' : ''}${last && (s === last.from || s === last.to) ? ' lm' : ''}"${boardImg ? '' : ` style="background-color:${light ? l : dk}"`}>${f === 0 ? `<span class="co r"${boardImg ? '' : ` style="color:${light ? dk : l}"`}>${8 - r}</span>` : ''}${r === 7 ? `<span class="co f"${boardImg ? '' : ` style="color:${light ? dk : l}"`}>${'abcdefgh'[f]}</span>` : ''}${pc ? `<div class="pc" style="background-image:url('${pieceUrl(pc)}')"></div>` : ''}</div>`;
    }
    const bd = $('dBoard');
    bd.innerHTML = h;
    bd.className = 'board vboard' + (boardImg ? ' img' : ' pat-' + (S.pattern || 'none'));
    bd.style.backgroundImage = boardImg ? `url('${boardImg}')` : '';
    this.renderStat();
    $('dOpts').innerHTML = this.opts.map((m, i) => `<button class="iconbtn" data-dopt="${i}">${esc(sqName(m.from))} → ${esc(sqName(m.to))}</button>`).join('');
    $('dUndo').disabled = !this.moves.length;
  },
};
function openResult() {
  const st = C.status(Dict.pos);
  document.querySelectorAll('#dRes [data-res]').forEach(b => b.classList.remove('primary'));
  const guess = st === 'mate' ? (Dict.pos.turn === 'w' ? '0-1' : '1-0') : st === 'stalemate' ? '1/2-1/2' : Clock.flag ? (Clock.flag === 'w' ? '0-1' : '1-0') : null;
  if (guess) document.querySelector(`#dRes [data-res="${guess}"]`).classList.add('primary');
  $('dRes').style.display = '';
}
function confirmClock(msg) { return window.confirm(msg); }

$('bHomeClock').onclick = () => Clock.open();
if (!VOICE_CLOCK) $('bHomeClock').querySelector('small').textContent = 'Für Partien am echten Brett';
document.querySelectorAll('[data-clkclose]').forEach(b => { b.onclick = () => Clock.close(); });
$('clkMode').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (b) Clock.setup(b.dataset.mode); });
$('clkBack').onclick = () => clkPage('clkMode');
$('clkStart').onclick = () => { Sound.unlock(); Clock.start(); };
$('clkPresets').addEventListener('click', e => { const b = e.target.closest('[data-tc]'); if (!b) return; const [m, i] = b.dataset.tc.split(','); $('clkMin').value = m; $('clkInc').value = i; Clock.renderPresets(); });
['clkMin', 'clkInc'].forEach(id => $(id).addEventListener('input', () => Clock.renderPresets()));
// classic
$('clkW').addEventListener('pointerdown', e => { e.preventDefault(); Clock.press('w'); });
$('clkB').addEventListener('pointerdown', e => { e.preventDefault(); Clock.press('b'); });
$('clkExit').onclick = () => { if (Clock.turn && !Clock.flag && !confirmClock('Uhr beenden?')) return; Clock.close(); };
$('clkReset').onclick = () => { if (Clock.turn && !Clock.flag && !confirmClock('Neue Partie? Die laufende Zeit wird zurückgesetzt.')) return; Clock.stop(); Clock.setup(Clock.mode); };
$('clkPause').onclick = () => Clock.pause();
$('clkSound').onclick = () => { Clock.sound = !Clock.sound; Clock.render(); };
// voice
$('vStart').onclick = () => Dict.begin();
$('vPause').onclick = () => Clock.pause();
$('vExit').onclick = () => { if (Dict.moves.length && !confirmClock('Partie verwerfen und Uhr beenden?')) return; Clock.close(); };
$('dBoard').addEventListener('pointerdown', e => { const d = e.target.closest('[data-ds]'); if (d) { e.preventDefault(); Dict.tap(+d.dataset.ds); } });
$('dOpts').addEventListener('click', e => { const b = e.target.closest('[data-dopt]'); if (b) Dict.apply(Dict.opts[+b.dataset.dopt]); });
$('dUndo').onclick = () => Dict.undo();
$('dEnd').onclick = () => {
  if (!Dict.moves.length) { Dict.msg = 'Noch keine Züge erfasst.'; Dict.renderStat(); return; }
  Clock.stop(); Dict.stop();
  openResult();
};
$('dRes').addEventListener('click', e => {
  const b = e.target.closest('[data-res]');
  if (!b) return;
  $('dRes').style.display = 'none';
  if (b.dataset.res === 'cancel') { if (Clock.turn && !Clock.flag) { Clock.go(); Dict.on = true; Dict.listen(); } return; }
  const pgn = Dict.pgn(b.dataset.res);
  Clock.close();
  importOne(pgn);
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && $('clockView').classList.contains('open') && Clock.tc) Clock.requestLock(); });

// Test: does speech recognition work here (Safari vs. home-screen app)?
let vRec = null;
$('vTest').onclick = () => {
  const out = $('vOut');
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const mode = (window.navigator.standalone || matchMedia('(display-mode: standalone)').matches) ? 'Homescreen-App' : 'Browser';
  if (vRec) { try { vRec.stop(); } catch (e) { /* ignore */ } return; }
  if (!SR) { out.textContent = `✗ Spracherkennung ist hier nicht verfügbar (${mode}).`; return; }
  let rec;
  try { rec = new SR(); } catch (e) { out.textContent = `✗ Spracherkennung konnte nicht gestartet werden (${mode}): ${e.message}`; return; }
  rec.lang = 'de-DE'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 3;
  let heard = '', alts = [];
  rec.onstart = () => { out.textContent = `Hört zu … sag z. B. „Springer d4“ (${mode})`; $('vTest').textContent = 'Stopp'; };
  rec.onresult = e => {
    const r = e.results[e.results.length - 1];
    heard = r[0].transcript;
    if (r.isFinal) alts = [...r].map(a => a.transcript);
    out.textContent = `„${heard}“`;
  };
  rec.onerror = e => { out.textContent = `✗ Fehler: ${e.error}${e.error === 'not-allowed' ? ' – Mikrofon oder Spracherkennung nicht erlaubt' : e.error === 'service-not-allowed' ? ' – in dieser Umgebung gesperrt (evtl. nur in Safari möglich) oder Diktieren in den iPhone-Einstellungen aus' : ''} (${mode})`; };
  rec.onend = () => {
    vRec = null; $('vTest').textContent = 'Spracheingabe testen';
    if (heard) out.textContent = `✓ Funktioniert (${mode})!\nErkannt: „${heard}“${alts.length > 1 ? `\nAlternativen: ${alts.slice(1).map(a => `„${a}“`).join(', ')}` : ''}`;
  };
  vRec = rec;
  try { rec.start(); } catch (e) { vRec = null; out.textContent = `✗ Start fehlgeschlagen (${mode}): ${e.message}`; }
};
$('btnHome').onclick = () => showView('home');
{
  $('bPaste').onclick = async () => {
    try { const t = await navigator.clipboard.readText(); if (t) { $('pgnIn').value = t; importText(t); } }
    catch (e) { showErr('Einfügen wurde nicht erlaubt – tippe lange ins Textfeld und wähle „Einsetzen“.'); }
  };
  accGames = LS.get('sa_accgames', []);
}

// ---------- backup / restore (Einstellungen → Erweitert) ----------
function showAdv(msg) { $('advMsg').textContent = msg; }
// Hand a generated JSON file to the user: share sheet on iPhone, download elsewhere. Returns 'shared' | 'downloaded' | 'aborted'.
async function giveFile(name, json, title) {
  const file = new File([json], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title }); return 'shared'; }
  } catch (e) { if (e.name === 'AbortError') return 'aborted'; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'downloaded';
}
// Archive overview + permanent delete (settings → Daten)
function renderArchiveInfo() {
  const el = $('archInfo');
  if (!el) return;
  const n = gamesCache.length, raw = gamesCache.filter(g => g.ev).length;
  const all = buildTasks(true), open = buildTasks().length;
  let kb = 0; try { kb = Math.round(JSON.stringify(gamesCache).length / 1024); } catch (e) { /* ignore */ }
  el.innerHTML = `<b>Partie-Archiv:</b> ${n} ${n === 1 ? 'Partie' : 'Partien'} (davon ${raw} mit vollständigen Engine-Daten), ${all.length} Trainingsaufgaben (${open} offen), ca. ${kb >= 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb + ' KB'}.<br>Löschen in „Gespeicherte Analysen“ entfernt nur die Engine-Daten; Statistik und Aufgaben bleiben hier erhalten.${Store.mode === 'ls' ? '<br>Hinweis: Dieser Browser speichert eingeschränkt (kein IndexedDB).' : ''}`;
  $('bWipe').style.display = n ? '' : 'none';
}
$('bWipe').onclick = async () => {
  if (!gamesCache.length || !window.confirm('Das komplette Partie-Archiv endgültig löschen?\n\nAlle Analysen, Statistiken, Trainingsaufgaben und der Trainingsfortschritt gehen verloren. Das lässt sich nicht rückgängig machen.')) return;
  await wipeArchive();
  renderArchiveInfo(); renderGameList(); renderAccList(); renderHomeExtras();
  showAdv('Archiv gelöscht.');
};
$('bBackup').onclick = async () => {
  const data = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('sa_') && !k.startsWith('sa_cch_') && k !== 'sa_games') data[k] = localStorage.getItem(k); }
  const json = JSON.stringify({ app: 'schach-analyse', format: 2, created: new Date().toISOString(), data, archive: gamesCache });
  const name = `zugzwang-sicherung-${new Date().toISOString().slice(0, 10)}.json`;
  const r = await giveFile(name, json, 'Zugzwang Sicherung');
  if (r === 'shared') showAdv('Sicherung erstellt. Lege die Datei z. B. in „Dateien“ oder iCloud ab.');
  else if (r === 'downloaded') showAdv('Sicherung heruntergeladen: ' + name);
};
// Calibration export: analysed games (with our engine data) + the recently played games list (PGNs),
// so the analysis can be compared with chess.com's Game Review offline (see CLAUDE.md, calibration).
$('bCalib').onclick = async () => {
  const analysed = storedGames().filter(g => g.ev).map(g => ({ pgn: g.pgn, strength: g.depth, ev: g.ev, st: g.st || null }));
  const recent = accGames.slice(0, 60).map(g => ({ src: g.src, t: g.t, tc: g.tc, op: g.op, res: g.res, pgn: g.pgn }));
  const json = JSON.stringify({ app: 'schach-analyse', kind: 'calibration', version: window.SA_VERSION || '', created: new Date().toISOString(),
    settings: { strength: S.strength }, me: [S.ccUser, S.liUser].filter(Boolean), analysed, recent });
  const r = await giveFile(`zugzwang-kalibrierung-${new Date().toISOString().slice(0, 10)}.json`, json, 'Zugzwang Kalibrierung');
  $('calibMsg').textContent = r === 'aborted' ? '' : `Exportiert: ${analysed.length} analysierte und ${recent.length} zuletzt gespielte Partien.`;
};
$('restoreIn').onchange = e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    let b;
    try { b = JSON.parse(r.result); } catch (err) { showAdv('Diese Datei ist keine gültige Sicherung.'); return; }
    if (!b || b.app !== 'schach-analyse' || !b.data || typeof b.data !== 'object') { showAdv('Diese Datei ist keine Sicherung von Zugzwang.'); return; }
    const keys = Object.keys(b.data).filter(k => k.startsWith('sa_') && typeof b.data[k] === 'string');
    const arch = Array.isArray(b.archive) ? b.archive.filter(g => g && g.id && g.pgn) : null;
    (async () => {
      try {
        for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith('sa_')) localStorage.removeItem(k); }
        // old backups (format 1) carry the games in sa_games – they are migrated into the archive on the next start
        keys.forEach(k => localStorage.setItem(k, b.data[k]));
        if (Store.mode === 'idb') { await Store.clear(); if (arch) for (const g of arch) await Store.put(g); }
        else if (arch) { gamesCache = arch; Store.saveLs(); }
      } catch (err) { showAdv('Wiederherstellen fehlgeschlagen: ' + err.message); return; }
      showAdv('Wiederhergestellt – die App lädt neu …');
      setTimeout(() => location.reload(), 800);
    })();
  };
  r.readAsText(f);
};

// ---------- update notice ----------
async function checkUpdate() {
  if (!window.SA_VERSION) return;
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (j.version && j.version !== window.SA_VERSION) $('updBar').style.display = '';
  } catch (e) { /* offline */ }
}
$('bUpdate').onclick = () => location.reload();
setTimeout(checkUpdate, 3000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkUpdate(); });
$('verInfo').textContent = window.SA_VERSION ? `Version ${window.SA_VERSION} · ${window.SA_BUILT || ''}` : '';
$('fileIn').onchange = e => {
  const f = e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => { $('pgnIn').value = r.result; importText(r.result); };
  r.readAsText(f);
  e.target.value = '';
};
function renderGameList() {
  const list = visibleGames();
  const el = $('glist');
  $('bDelAll').style.display = list.length ? '' : 'none';
  if (!list.length) { el.innerHTML = '<div class="hint">Noch keine Partien analysiert.</div>'; return; }
  el.innerHTML = list.map(g => {
    const h = g.h || {};
    return `<div class="g" data-id="${esc(g.id)}"><div class="nm">${esc(h.White || '?')} – ${esc(h.Black || '?')} <span class="sub">${esc(h.Result || '')}</span><div class="sub">${g.ev ? 'analysiert' : 'nicht fertig analysiert'} ${g.date ? timeAgo(g.date) : ''}</div></div><button class="iconbtn" data-del="${esc(g.id)}" aria-label="Löschen">✕</button></div>`;
  }).join('');
}
$('bDelAll').onclick = () => {
  const list = visibleGames();
  if (!list.length || !window.confirm(`Alle ${list.length} gespeicherten Analysen löschen?\n\nTrainingsaufgaben und Statistik bleiben erhalten.`)) return;
  list.forEach(hideGame);
  renderGameList(); renderAccList(); renderHomeExtras();
};
$('glist').onclick = e => {
  const del = e.target.closest('[data-del]');
  if (del) {
    e.stopPropagation();
    const item = gamesCache.find(g => g.id === del.dataset.del);
    if (item) hideGame(item);
    renderGameList();
    renderAccList(); renderHomeExtras(); // „analysiert“-Markierung, Training und Trends sofort aktualisieren
    return;
  }
  const g = e.target.closest('.g');
  if (!g) return;
  const item = storedGames().find(x => x.id === g.dataset.id);
  if (item) { try { loadGame(C.parsePgn(item.pgn), item.pgn, item); } catch (err) { showErr(err.message); } }
};

// ---------- settings UI ----------
function renderSettings() {
  const tog = (k, label, sub) => `<div class="set"><label>${label}${sub ? `<small>${sub}</small>` : ''}</label><button class="toggle ${S[k] ? 'on' : ''}" data-tog="${k}"></button></div>`;
  const rng = (k, label, min, max, sub) => `<div class="set"><label>${label}: <span id="v_${k}">${S[k]}</span>${sub ? `<small>${sub}</small>` : ''}</label><input type="range" min="${min}" max="${max}" value="${S[k]}" data-rng="${k}"></div>`;
  const PK = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'];
  const nCustom = PK.filter(k => customPieces[k]).length;
  const sw = (k, l, d, name, extra = '') => `<button class="sw${S.theme === k ? ' on' : ''}" data-theme="${k}" title="${name}"><span class="swb"${extra}>${[l, d, d, l].map(c => `<i style="background:${c}"></i>`).join('')}</span><span>${name}</span></button>`;
  const setTile = k => {
    const prev = S.pieces; S.pieces = k; const a = pieceUrl('N'), b = pieceUrl('k'); S.pieces = prev;
    return `<button class="pset${S.pieces === k ? ' on' : ''}" data-pieces="${k}"><span class="psimg"><i style="background-image:url('${a}')"></i><i style="background-image:url('${b}')"></i></span><span>${PIECE_SETS[k]}</span></button>`;
  };
  const img = LS.get('sa_board_img', null);
  $('setList').innerHTML =
    `<div class="set"><label>Analyse-Stärke<small>Schnell ≈ 0,25 s, Standard ≈ 0,6 s, Gründlich ≈ 1,5 s pro Stellung</small></label><select data-sel="strength">${Object.entries(STRENGTH).map(([k, v]) => `<option value="${k}" ${S.strength === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></div>` +
    rng('liveDepth', 'Tiefe für eigene Varianten', 10, 24, 'Nur wenn du selbst Züge auf dem Brett ausprobierst') +
    rng('lines', 'Engine-Linien', 1, 3) +
    tog('blindReview', 'Blinde Selbsteinschätzung', 'Vor der Auswertung markierst du selbst, wo du Fehler vermutest – die App misst, wie gut du sie erkennst') +
    `<h4 class="seth">Aussehen</h4>` +
    `<div class="setblk"><label>Brett</label><div class="swgrid">${Object.entries(THEMES).map(([k, v]) => sw(k, v[0], v[1], v[2])).join('')}` +
      sw('custom', S.boardLight, S.boardDark, 'Eigene Farben') +
      `<button class="sw${S.theme === 'image' ? ' on' : ''}" data-theme="image"><span class="swb img"${img ? ` style="background-image:url('${img}')"` : ''}>${img ? '' : '<b>+</b>'}</span><span>Eigenes Bild</span></button></div>` +
      (S.theme === 'custom' ? `<div class="setrow"><label>Hell <input type="color" data-col="boardLight" value="${S.boardLight}"></label><label>Dunkel <input type="color" data-col="boardDark" value="${S.boardDark}"></label></div>` : '') +
      (S.theme === 'image' ? `<div class="setrow"><label class="iconbtn">${img ? 'Anderes Bild wählen' : 'Bild wählen'}<input type="file" accept="image/*" data-boardimg hidden></label><small>Ein Foto oder Bild eines Bretts (wird quadratisch zugeschnitten)</small></div>` : '') +
    `<div class="hint" id="setHint"></div></div>` +
    (S.theme === 'image' ? '' : `<div class="set"><label>Muster</label><select data-sel="pattern">${Object.entries(PATTERNS).map(([k, v]) => `<option value="${k}" ${S.pattern === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>`) +
    `<div class="setblk"><label>Figuren</label><div class="psgrid">${Object.keys(PIECE_SETS).map(setTile).join('')}</div>` +
      (S.pieces === 'custom' ? `<div class="setrow"><label class="iconbtn">Bilder wählen<input type="file" accept="image/*,.svg" multiple data-piecefiles hidden></label><small>${nCustom}/12 geladen. Dateinamen wie wK, wQ … bP (oder „white-king“, „black-pawn“), SVG oder PNG.</small></div><div class="hint" id="pcHint"></div>` : '') +
    `</div>` +
    `<h4 class="seth">Ton</h4>` +
    tog('sound', 'Ton', 'Zug- und Schlaggeräusche') +
    `<div class="set"><label>Klang<small>Eingebaute Klänge sind selbst erzeugt</small></label><select data-sel="soundSet">${Object.entries(SOUND_SETS).map(([k, v]) => `<option value="${k}" ${S.soundSet === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>` +
    (S.soundSet === 'custom' ? ['move', 'capture'].map(k => `<div class="set"><label>${k === 'move' ? 'Zug-Ton' : 'Schlag-Ton'}<small>${LS.get('sa_snd_' + k, null) ? '✓ geladen' : 'noch keine Datei'}</small></label><label class="iconbtn">Datei wählen<input type="file" accept="audio/*,.mp3,.ogg,.wav,.m4a" data-sndfile="${k}" hidden></label></div>`).join('') : '') +
    `<div class="hint" id="sndHint"></div>` +
    `<h4 class="seth">Brett & Anzeige</h4>` +
    tog('anim', 'Animationen', 'Figuren gleiten beim Durchklicken') +
    tog('arrow', 'Pfeil für besten Zug') +
    tog('evalbar', 'Bewertungsleiste') +
    tog('badges', 'Bewertungssymbole auf dem Brett') +
    tog('coords', 'Koordinaten');
}
$('setList').addEventListener('click', e => {
  const th = e.target.closest('[data-theme]');
  if (th) { S.theme = th.dataset.theme; saveSettings(); renderSettings(); renderAll(); return; }
  const ps = e.target.closest('[data-pieces]');
  if (ps) { S.pieces = ps.dataset.pieces; saveSettings(); preloadPieces(); renderSettings(); renderAll(); return; }
  const t = e.target.closest('[data-tog]');
  if (!t) return;
  S[t.dataset.tog] = !S[t.dataset.tog]; saveSettings();
  t.classList.toggle('on', S[t.dataset.tog]);
  liveCache.clear(); renderAll();
});
$('setList').addEventListener('input', e => {
  const col = e.target.closest('[data-col]');
  if (col) { S[col.dataset.col] = col.value; saveSettings(); renderBoard(); return; }
  const r = e.target.closest('[data-rng]');
  if (r) { S[r.dataset.rng] = +r.value; $('v_' + r.dataset.rng).textContent = r.value; saveSettings(); }
});
$('setList').addEventListener('change', e => {
  const sf = e.target.closest('[data-sndfile]');
  if (sf) {
    const f = sf.files[0];
    if (!f) return;
    const hint = $('sndHint');
    if (f.size > 600000) { hint.textContent = 'Die Datei ist zu groß (max. 600 KB).'; return; }
    const r = new FileReader();
    r.onload = async () => {
      const kind = sf.dataset.sndfile;
      if (!LS.set('sa_snd_' + kind, String(r.result).split(',')[1] || '')) { hint.textContent = 'Speichern fehlgeschlagen.'; return; }
      renderSettings();
      Sound.bufs = null; Sound.unlock();
      if (Sound.building) await Sound.building;
      const was = S.sound; S.sound = true; Sound.play(kind); S.sound = was; // short confirmation
    };
    r.readAsDataURL(f);
    return;
  }
  const bi = e.target.closest('[data-boardimg]');
  if (bi && bi.files[0]) { loadBoardImage(bi.files[0]); return; }
  const pf = e.target.closest('[data-piecefiles]');
  if (pf && pf.files.length) { loadPieceFiles([...pf.files]); return; }
  const s = e.target.closest('[data-sel]');
  if (s) {
    S[s.dataset.sel] = s.value; saveSettings();
    if (s.dataset.sel === 'soundSet') {
      Sound.bufs = null; renderSettings();
      Sound.unlock();
      (async () => { if (Sound.building) await Sound.building; const was = S.sound; S.sound = true; Sound.play('move'); setTimeout(() => { Sound.play('capture'); S.sound = was; }, 350); })();
    } else renderSettings();
    renderAll();
  }
  if (e.target.closest('[data-rng]')) { liveCache.clear(); if (game) renderBoardAndInfo(); }
});
// own board image: cropped to a square and stored as JPEG in localStorage
function loadImageFile(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => { res(im); setTimeout(() => URL.revokeObjectURL(url), 1000); };
    im.onerror = () => rej(new Error('Bild konnte nicht gelesen werden.'));
    im.src = url;
  });
}
async function loadBoardImage(file) {
  try {
    const im = await loadImageFile(file), n = 720, s = Math.min(im.width, im.height);
    const cv = document.createElement('canvas'); cv.width = cv.height = n;
    cv.getContext('2d').drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, 0, 0, n, n);
    if (!LS.set('sa_board_img', cv.toDataURL('image/jpeg', 0.85))) throw new Error('Speichern fehlgeschlagen (zu wenig Speicher).');
    S.theme = 'image'; saveSettings(); renderSettings(); renderAll();
  } catch (err) { const h = $('setHint'); if (h) h.textContent = err.message; }
}
// own piece set: file names decide which piece it is (wK.svg, black-knight.png, …)
function pieceKeyFromName(name) {
  const n = name.toLowerCase().replace(/\.[a-z0-9]+$/, '');
  let m = /^([wb])[-_ ]?([kqrbnp])$/.exec(n);
  if (m) return m[1] + m[2].toUpperCase();
  const col = /white|weiss|weiß|^w[-_ ]/.test(n) ? 'w' : /black|schwarz|^b[-_ ]/.test(n) ? 'b' : null;
  const words = { king: 'K', koenig: 'K', könig: 'K', queen: 'Q', dame: 'Q', rook: 'R', turm: 'R', bishop: 'B', laeufer: 'B', läufer: 'B', knight: 'N', springer: 'N', pawn: 'P', bauer: 'P' };
  const w = Object.keys(words).find(k => n.includes(k));
  return col && w ? col + words[w] : null;
}
async function loadPieceFiles(files) {
  const hint = $('pcHint'), next = Object.assign({}, customPieces), skipped = [];
  for (const f of files) {
    const key = pieceKeyFromName(f.name);
    if (!key) { skipped.push(f.name); continue; }
    try {
      if (/svg/.test(f.type) || /\.svg$/i.test(f.name)) {
        if (f.size > 150000) { skipped.push(f.name); continue; }
        next[key] = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
      } else {
        const im = await loadImageFile(f), cv = document.createElement('canvas'); cv.width = cv.height = 160;
        const sc = Math.min(160 / im.width, 160 / im.height), w = im.width * sc, h = im.height * sc;
        cv.getContext('2d').drawImage(im, (160 - w) / 2, (160 - h) / 2, w, h);
        next[key] = cv.toDataURL('image/png');
      }
    } catch (e) { skipped.push(f.name); }
  }
  if (!LS.set('sa_pieces_custom', next)) { if (hint) hint.textContent = 'Speichern fehlgeschlagen (zu wenig Speicher).'; return; }
  customPieces = next;
  renderSettings(); renderAll();
  const h2 = $('pcHint');
  if (h2 && skipped.length) h2.textContent = `Nicht erkannt: ${skipped.join(', ')}`;
}
$('bCancelAna').onclick = () => { analysisToken++; cancelAll('full'); analyzing = false; showOverlay(false); renderAll(); };

// ---------- review overview (shown after the analysis) ----------
// Rough playing-strength estimate from one game's accuracy (own heuristic, not chess.com's formula).
// Playing-strength estimate from one game's accuracy, fitted to chess.com's "Game Rating" on the user's games (~700 Elo).
function estRating(acc, nMoves) {
  if (acc == null || nMoves < 8) return null;
  return Math.max(100, Math.min(3000, Math.round((-364 + 0.2 * acc * acc) / 50) * 50));
}
let rvOpenCat = null;
const REVIEW_ROWS = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
function renderReview() {
  const el = $('viewReview');
  if (!game || game.free) { el.innerHTML = ''; return; }
  const h = game.headers;
  const wl = [], bl = [];
  cls.forEach((c, i) => { if (c) (C.parseFen(positions[i]).turn === 'w' ? wl : bl).push(c); });
  const aw = A.accuracy(wl), ab = A.accuracy(bl);
  const rw = estRating(aw, wl.length), rb = estRating(ab, bl.length);
  const res = h.Result || '';
  const winW = res === '1-0', winB = res === '0-1';
  const me = LS.get('sa_me', null);
  const nameCell = (name, color, win) => `<div class="rvp"><div class="rvn${me && name && name.toLowerCase() === me ? ' me' : ''}">${esc(name || (color === 'w' ? 'Weiß' : 'Schwarz'))}</div><div class="rva ${color}${win ? ' win' : ''}" style="background-image:url('${PIECE_SVG[color === 'w' ? 'K' : 'k']}')"></div></div>`;
  const row = t => rowHtml(t) + (rvOpenCat === t ? `<div class="rvdef">${esc(A.CLASSES[t].desc || '')}</div>` : '');
  const rowHtml = t => {
    const cw = wl.filter(c => c.type === t).length, cb = bl.filter(c => c.type === t).length, col = A.CLASSES[t].color;
    return `<div class="rvrow rvcat${rvOpenCat === t ? ' open' : ''}" data-cat="${t}"><span class="rvl">${A.CLASSES[t].label}</span><span class="rvc" style="color:${cw ? col : '#666'}">${cw}</span>${badge(t)}<span class="rvc" style="color:${cb ? col : '#666'}">${cb}</span></div>`;
  };
  const opn = openingName();
  const resText = resultText(h, positions[positions.length - 1]);
  const mine = myColor(h);
  const complete = cls.length && evals.length === positions.length && evals.every(Boolean);
  const selfAll = LS.get('sa_self', {});
  if (S.blindReview && mine && complete && !game.trainer && !game.sandbox && !selfAll[game.id] && !selfSkip.has(game.id)) {
    const own = game.moves.map((m, i) => ({ m, i })).filter(x => (x.i % 2 === 0) === (mine === (C.parseFen(positions[0]).turn)));
    el.innerHTML = `<div class="card rv"><div class="rvhead">${esc(resText)}${opn ? `<br><span>${esc(opn)}</span>` : ''}</div>
      <div class="rvrow rvtop"><span class="rvl">Spieler</span>${nameCell(h.White, 'w', winW)}${nameCell(h.Black, 'b', winB)}</div></div>
      <div class="card rv"><h3>Selbsteinschätzung</h3><div class="hint" style="margin:0 0 10px">Bevor du die Auswertung siehst: Tippe die Züge an, bei denen du glaubst, einen Fehler gemacht zu haben.</div>
      <div class="selfgrid">${own.map(x => `<button class="chip${selfMarks.has(x.i) ? ' on' : ''}" data-self="${x.i}">${Math.floor(x.i / 2) + 1}${x.i % 2 ? '…' : '.'} ${esc(x.m.san)}</button>`).join('')}</div>
      <div class="row" style="margin-top:12px"><button class="primary" id="selfDone">Auswerten</button><button class="iconbtn" id="selfSkip">Überspringen</button></div></div>`;
    return;
  }
  const kp = currentKeyPoints();
  const self = selfAll[game.id];
  const sq = i => `${Math.floor(i / 2) + 1}${i % 2 ? '…' : '.'} ${esc(game.moves[i] ? game.moves[i].san : '')}`;
  const selfCard = self && self.actual ? (() => {
    const hit = self.actual.filter(i => self.marked.includes(i)), miss = self.actual.filter(i => !self.marked.includes(i)), fa = self.marked.filter(i => !self.actual.includes(i));
    const line = (l, arr, cls2) => arr.length ? `<div class="kp"><b>${l}:</b> ${arr.map(i => `<span class="selfmv ${cls2}" data-ply="${i + 1}">${sq(i)}</span>`).join(' ')}</div>` : '';
    return `<div class="card rv rvkey"><h3>Deine Selbsteinschätzung</h3><div class="kp">${self.actual.length ? `Du hast <b>${hit.length} von ${self.actual.length}</b> Fehlern selbst erkannt.` : 'Laut Engine gab es keinen groben Fehler von dir.'}${fa.length ? ` ${fa.length} ${fa.length === 1 ? 'Zug war' : 'Züge waren'} besser als gedacht.` : ''}</div>${line('Erkannt', hit, 'ok')}${line('Übersehen', miss, 'bad')}${line('Falscher Alarm', fa, 'fa')}</div>`;
  })() : '';
  const oppName = mine ? (mine === 'w' ? h.Black : h.White) : null;
  const oppSrc = gameSource(h);
  el.innerHTML = selfCard + `
    <div class="card rv">
      <div class="rvhead">${esc(resText)}${opn ? `<br><span>${esc(opn)}</span>` : ''}</div>
      <div class="rvrow rvtop"><span class="rvl">Spieler</span>${nameCell(h.White, 'w', winW)}${nameCell(h.Black, 'b', winB)}</div>
      <div class="rvrow"><span class="rvl">Genauigkeit</span><span class="rvbox w">${aw == null ? '–' : aw.toFixed(1)}</span><span class="rvbox b">${ab == null ? '–' : ab.toFixed(1)}</span></div>
      <svg class="graph rvgraph" id="rvGraph" viewBox="0 0 400 80" preserveAspectRatio="none">${graphSvg(400, 80, false)}</svg>
      <div class="rvsep"></div>
      ${REVIEW_ROWS.map(row).join('')}
      <div class="rvhint">Tippe auf eine Bewertung für eine Erklärung.</div>
      <div class="rvsep"></div>
      <div class="rvrow"><span class="rvl">Spielstärke</span><span class="rvbox w">${rw == null ? '–' : rw}</span><span class="rvbox b">${rb == null ? '–' : rb}</span></div>
    </div>
    ${kp.length ? `<div class="card rv rvkey"><h3>Das Wichtigste</h3>${kp.map(k => `<div class="kp"${k.ply != null ? ` data-ply="${k.ply}"` : ''}>${esc(k.text)}${k.ply != null ? '<span class="kpgo">›</span>' : ''}</div>`).join('')}</div>` : ''}
    ${oppName && oppSrc ? `<button class="iconbtn rvopp" id="rvOpp" data-opp="${esc(oppName)}" data-src="${oppSrc}">Profil von ${esc(oppName)} ansehen ›</button>` : ''}
    <div class="card rv"><h3>Züge</h3><div class="moves rvmoves" id="rvMoves">${movesGridHtml(-1)}</div></div>
    <div class="rvfoot"><button class="primary rvstart" id="rvStart">Partieanalyse starten</button></div>`;
}
const selfMarks = new Set(), selfSkip = new Set();
// own errors for the self assessment: mistakes, blunders, missed wins
function ownErrors(mine) {
  const out = [];
  cls.forEach((c, i) => { if (c && ['mistake', 'blunder', 'miss'].includes(c.type) && positions[i].split(' ')[1] === mine) out.push(i); });
  return out;
}
function selfStats() {
  const all = Object.values(LS.get('sa_self', {})).filter(x => x && x.actual).sort((a, b) => a.t - b.t);
  if (!all.length) return null;
  const rate = l => { const a = l.reduce((s, x) => s + x.actual.length, 0); return a ? l.reduce((s, x) => s + x.actual.filter(i => x.marked.includes(i)).length, 0) / a : null; };
  const m = all.reduce((s, x) => s + x.marked.length, 0);
  return { games: all.length, found: rate(all) || 0, fa: m ? all.reduce((s, x) => s + x.marked.filter(i => !x.actual.includes(i)).length, 0) / m : 0, trend: all.length >= 8 ? rate(all.slice(-5)) : null };
}
function gameSource(h) {
  if (!h) return null;
  if ((h.Site || '').includes('lichess.org')) return 'li';
  if ((h.Link || h.Site || '').includes('chess.com')) return 'cc';
  return null;
}
$('viewReview').addEventListener('click', e => {
  const sm = e.target.closest('[data-self]');
  if (sm) { const i = +sm.dataset.self; selfMarks.has(i) ? selfMarks.delete(i) : selfMarks.add(i); sm.classList.toggle('on'); return; }
  if (e.target.closest('#selfDone')) {
    const mine = myColor(game.headers), all = LS.get('sa_self', {});
    all[game.id] = { t: Date.now(), marked: [...selfMarks], actual: ownErrors(mine) };
    const keys = Object.keys(all); if (keys.length > 300) keys.sort((a, b) => all[a].t - all[b].t).slice(0, keys.length - 300).forEach(k => delete all[k]);
    LS.set('sa_self', all); selfMarks.clear(); renderReview(); window.scrollTo(0, 0); return;
  }
  if (e.target.closest('#selfSkip')) { selfSkip.add(game.id); selfMarks.clear(); renderReview(); return; }
  const op = e.target.closest('#rvOpp');
  if (op) { openOpponent(op.dataset.opp, op.dataset.src); return; }
  if (e.target.closest('#rvStart')) { goto(0, false); showView('board'); return; }
  const cat = e.target.closest('[data-cat]');
  if (cat) { rvOpenCat = rvOpenCat === cat.dataset.cat ? null : cat.dataset.cat; renderReview(); return; }
  const k = e.target.closest('[data-ply]');
  if (k) { showView('board'); goto(+k.dataset.ply, false); return; }
  const g = e.target.closest('#rvGraph');
  if (g) { const r = g.getBoundingClientRect(); showView('board'); goto(Math.round((e.clientX - r.left) / r.width * (positions.length - 1)), false); }
});
$('btnReview').onclick = () => showView('review');

// ---------- start screen extras: ratings, filters, balance, trends, openings, training ----------
const TCL = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Schnellschach', classical: 'Klassisch', daily: 'Täglich', correspondence: 'Fernschach', ultraBullet: 'UltraBullet' };
const tcGroup = tc => (['daily', 'classical', 'correspondence'].includes(tc) ? 'long' : tc === 'ultraBullet' ? 'bullet' : tc);
const TC_GROUPS = [['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Schnell'], ['long', 'Lang']];
const srcKey = g => (g.src === 'Lichess' ? 'li' : 'cc');
function passFilter(g) {
  if (S.fTc && S.fTc !== 'all' && tcGroup(g.tc) !== S.fTc) return false;
  if (S.fSrc && S.fSrc !== 'all' && srcKey(g) !== S.fSrc) return false;
  return true;
}
function renderFilters() {
  const el = $('filterChips');
  const present = new Set(accGames.map(g => tcGroup(g.tc)));
  if (accGames.length < 2) { el.innerHTML = ''; return; }
  const chip = (kind, val, label) => `<button class="chip${(S[kind] || 'all') === val ? ' on' : ''}" data-f="${kind}" data-v="${val}">${label}</button>`;
  let h = chip('fTc', 'all', 'Alle') + TC_GROUPS.filter(([k]) => present.has(k)).map(([k, l]) => chip('fTc', k, l)).join('');
  if (S.ccUser && S.liUser) h += '<span class="chipsep"></span>' + chip('fSrc', 'all', 'Beide') + chip('fSrc', 'cc', 'chess.com') + chip('fSrc', 'li', 'Lichess');
  el.innerHTML = h;
}
$('filterChips').onclick = e => {
  const b = e.target.closest('[data-f]');
  if (!b) return;
  S[b.dataset.f] = b.dataset.v; saveSettings(); listLimit = 10; renderAccList();
};
function renderBilanz() {
  const el = $('bilanz');
  const list = accGames.filter(passFilter);
  if (!list.length) { el.innerHTML = ''; return; }
  const sc = l => { const w = l.filter(g => g.res === 'w').length, d = l.filter(g => g.res === 'd').length; return `<b class="cw">${w} S</b> · <b class="cd">${d} R</b> · <b class="cl">${l.length - w - d} N</b>`; };
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const today = list.filter(g => g.t >= day.getTime());
  const parts = [];
  if (today.length) parts.push(`Heute: ${today.length} ${today.length === 1 ? 'Partie' : 'Partien'} · ${sc(today)}`);
  const last = list.slice(0, 10);
  parts.push(`Letzte ${last.length}: ${sc(last)}`);
  let n = 0; while (n < list.length && list[n].res === list[0].res) n++;
  if (n >= 2 && list[0].res !== 'd') parts.push(`Serie: ${n} ${list[0].res === 'w' ? 'Siege' : 'Niederlagen'} in Folge`);
  el.innerHTML = parts.map(p => `<div>${p}</div>`).join('');
}

// Opening families: Lichess-style family names from the opening database; chess.com URLs are matched against them.
const FAMILIES = (() => {
  const set = new Set(OPENINGS.names.map(n => n.slice(4).split(':')[0].trim()));
  return [...set].map(n => [n.toLowerCase().replace(/[^a-z]/g, ''), n]).sort((x, y) => y[0].length - x[0].length);
})();
function openingFamily(s) {
  if (!s) return '';
  if (/^https?:/.test(s)) {
    const slug = decodeURIComponent(s.split('/openings/')[1] || '').split('...')[0];
    if (!slug) return '';
    const norm = slug.toLowerCase().replace(/[^a-z]/g, '');
    const hit = FAMILIES.find(([k]) => k && norm.startsWith(k));
    return hit ? hit[1] : slug.split('-').slice(0, 3).join(' ');
  }
  return s.split(':')[0].trim();
}
let openColor = 'w';
function renderOpenings() {
  const el = $('openCard');
  const list = accGames.filter(g => g.open && passFilter(g));
  if (list.length < 3) { el.style.display = 'none'; return; }
  el.style.display = '';
  const mine = list.filter(g => (openColor === 'w') === !!g.white);
  const by = new Map();
  for (const g of mine) { const o = by.get(g.open) || { n: 0, s: 0 }; o.n++; o.s += g.res === 'w' ? 1 : g.res === 'd' ? 0.5 : 0; by.set(g.open, o); }
  const top = [...by.entries()].sort((x, y) => y[1].n - x[1].n).slice(0, 5);
  el.innerHTML = `<div class="cardhead"><h3>Deine Eröffnungen</h3><div class="seg"><button data-oc="w" class="${openColor === 'w' ? 'on' : ''}">Weiß</button><button data-oc="b" class="${openColor === 'b' ? 'on' : ''}">Schwarz</button></div></div>` +
    (top.length ? top.map(([name, o]) => { const p = Math.round(o.s / o.n * 100); return `<div class="orow"><span class="on">${esc(name)}</span><span class="oc">${o.n}×</span><span class="obar"><i style="width:${p}%;background:${p >= 55 ? '#81b64c' : p >= 45 ? '#c9b458' : '#e06a5a'}"></i></span><span class="op">${p}%</span></div>`; }).join('') + `<div class="hint" style="margin:8px 0 0">Aus ${list.length} geladenen Partien · Prozent = erzielte Punkte</div>`
      : `<div class="hint">Keine Partien mit ${openColor === 'w' ? 'Weiß' : 'Schwarz'} geladen.</div>`);
}
$('openCard').onclick = e => { const b = e.target.closest('[data-oc]'); if (b) { openColor = b.dataset.oc; renderOpenings(); } };

// ---------- deeper analysis „Dein Spiel“ (src/insights.js) ----------
const INS_CAUSE_GAMES = 50, INS_STYLE_GAMES = 100, INS_MIN_GAMES = 5;
const factsMemo = new Map();
// Parsed game + facts of an archived record (memoised per profile version)
function recFacts(rec) {
  if (!rec || !rec.pf || !rec.pf.e || !rec.pgn) return null;
  const key = rec.id + '|' + (rec.pf.at || 0);
  if (factsMemo.has(key)) return factsMemo.get(key);
  let r = null;
  try {
    const g = C.parsePgn(rec.pgn);
    const pos = [g.startFen, ...g.moves.map(m => m.fenAfter)];
    if (rec.pf.e.length === pos.length) {
      const me = (rec.st && rec.st.me) || myColor(rec.h);
      const gm = { id: rec.id, moves: g.moves, pos, pf: rec.pf, h: rec.h || g.headers, me };
      const f = Insights.gameFacts(gm), t = gameTime(rec);
      const acc = rec.st && me ? (me === 'w' ? rec.st.aw : rec.st.ab) : null;
      r = { gm, f, t, s: f && me ? Insights.summary(f, gm, { acc, t }) : null };
    }
  } catch (e) { console.warn('facts', e); }
  if (factsMemo.size > 3000) factsMemo.clear();
  factsMemo.set(key, r);
  return r;
}
// Own analysed games with profile, newest first
function insGames(n) {
  const out = [];
  for (const rec of storedGames()) { const r = recFacts(rec); if (r && r.f && r.gm.me) out.push(r); }
  out.sort((a, b) => b.t - a.t);
  return out.slice(0, n);
}
const pct = (a, b) => (b > 0 ? Math.round(a / b * 100) : 0);
// training tasks matching a cause
function causeTaskFilter(c) {
  const pre = (Insights.CAUSES[c] || {}).train || [];
  return pre.length ? t => pre.some(p => String(t.mo || '').startsWith(p)) : null;
}
// cause with the largest share of lost points over the last games (null if too few games)
function topCause() {
  const gs = insGames(INS_CAUSE_GAMES);
  if (gs.length < INS_MIN_GAMES) return null;
  const cs = Insights.causeStats(gs.map(r => r.f));
  return Insights.CAUSE_ORDER.filter(c => cs.byCause[c].n).sort((a, b) => cs.byCause[b].lost - cs.byCause[a].lost)[0] || null;
}
// which cause a training task belongs to
function taskCause(t) {
  for (const c of Insights.CAUSE_ORDER) if (causeTaskFilter(c) && causeTaskFilter(c)(t)) return c;
  return 'missed';
}
function renderInsightCard() {
  const el = $('insCard');
  const gs = insGames(INS_CAUSE_GAMES);
  const anyAnalysed = storedGames().some(g => g.st && g.st.me);
  if (!anyAnalysed) { el.style.display = 'none'; return; }
  el.style.display = '';
  const head = `<div class="cardhead"><h3>Dein Spiel</h3><button class="linkbtn" id="bIns">Ansehen ›</button></div>`;
  if (gs.length < INS_MIN_GAMES) {
    el.innerHTML = head + `<div class="hint" style="margin:0">Noch ${INS_MIN_GAMES - gs.length} analysierte ${INS_MIN_GAMES - gs.length === 1 ? 'Partie' : 'Partien'} bis zur ersten Auswertung deiner Fehlerursachen.</div>`;
    return;
  }
  const cs = Insights.causeStats(gs.map(r => r.f));
  const top = Insights.CAUSE_ORDER.filter(c => cs.byCause[c].n).sort((a, b) => cs.byCause[b].lost - cs.byCause[a].lost)[0];
  if (!top) { el.innerHTML = head + `<div class="hint" style="margin:0">Keine nennenswerten Fehler in deinen letzten ${gs.length} Partien.</div>`; return; }
  const b = cs.byCause[top];
  const goal = activeGoals()[0], gp = goal ? Insights.goalProgress(gs.map(r => r.s).filter(Boolean), goal) : null;
  el.innerHTML = head + `<div class="trrow"><div><div class="sub">Deine größte Baustelle</div><b>${esc(Insights.CAUSES[top].label)}</b><div class="sub">${pct(b.lost, cs.lost)} % der verlorenen Punkte · ${b.n} Fehler in ${gs.length} Partien</div></div></div>` +
    (gp && gp.n ? `<div class="goal home"><div class="gl"><span class="sub">Ziel</span><b>${esc(gp.goal.label)}</b></div><div class="gdots">${Array.from({ length: 10 }, (_, i) => `<i class="${i < gp.met ? 'on' : ''}"></i>`).join('')}</div><span class="sub">${gp.met}/${gp.n}</span></div>` : '');
}
$('insCard').onclick = () => showView('insights');
let insOpen = null;
let insTab = 'err';
const INS_TABS = [['err', 'Fehler'], ['prog', 'Verlauf'], ['beh', 'Verhalten'], ['open', 'Eröffnungen'], ['style', 'Stil']];
const INS_BEH_GAMES = 300, INS_GOAL_KEY = 'sa_goals';
function insBar(p, col) { return `<span class="ibar"><i style="width:${Math.max(2, Math.min(100, p))}%;background:${col}"></i></span>`; }
const fmtSec = s => (s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')} min` : `${Math.round(s)} s`);
const fmtPawns = cp => (cp == null ? '–' : (cp >= 0 ? '+' : '−') + (Math.abs(cp) / 100).toFixed(1).replace('.', ','));
const fmtPct = v => (v == null ? '–' : Math.round(v * 100) + ' %');
const fmtAcc = v => (v == null ? '–' : String(Math.round(v)));
const card = (title, sub, body) => `<div class="card"><div class="cardhead"><h3>${title}</h3>${sub ? `<span class="sub">${sub}</span>` : ''}</div>${body}</div>`;
const note = t => `<div class="hint">${t}</div>`;
const few = (have, need) => `<div class="hint" style="margin:0">Noch zu wenig Daten (${have} von ${need} Partien).</div>`;
// summaries of own analysed games, newest first
function insSums(n) {
  return insGames(n).map(r => r.s).filter(Boolean);
}
// mini board (fen, from `me`'s view), optional square shading {sq: alpha}, last move squares
function miniBoard(fen, me, opts = {}) {
  const p = C.parseFen(fen);
  const boardImg = S.theme === 'image' ? LS.get('sa_board_img', null) : null;
  const [l, dk] = S.theme === 'custom' ? [S.boardLight, S.boardDark] : (THEMES[S.theme] || THEMES.green);
  let h = '';
  for (let k = 0; k < 64; k++) {
    const s = me === 'b' ? 63 - k : k, r = s >> 3, f = s & 7, light = (r + f) % 2 === 0;
    const pc = opts.noPieces ? null : p.b[s];
    const shade = opts.shade && opts.shade[s] ? `<i class="mshade" style="opacity:${opts.shade[s]}"></i>` : '';
    const lm = opts.last && opts.last.includes(s) ? ' lm' : '';
    const col = k % 8 === 0 ? `<span class="co r"${boardImg ? '' : ` style="color:${light ? dk : l}"`}>${8 - r}</span>` : '';
    const row = k >= 56 ? `<span class="co f"${boardImg ? '' : ` style="color:${light ? dk : l}"`}>${'abcdefgh'[f]}</span>` : '';
    h += `<div class="sq${lm}"${boardImg ? '' : ` style="background-color:${light ? l : dk}"`}>${shade}${col}${row}${pc ? `<div class="pc" style="background-image:url('${pieceUrl(pc)}')"></div>` : ''}</div>`;
  }
  return `<div class="board mboard${boardImg ? ' img' : ' pat-' + (S.pattern || 'none')}"${boardImg ? ` style="background-image:url('${boardImg}')"` : ''}>${h}</div>`;
}
// table of buckets: label | games | points | accuracy
function bucketTable(rows, minN = 1) {
  const r = rows.filter(b => b.n >= minN);
  if (!r.length) return '';
  return `<div class="btab"><div class="brow bh"><span></span><span>Partien</span><span>Punkte</span><span>Genauigk.</span></div>` +
    r.map(b => `<div class="brow"><span class="bl">${esc(b.l)}</span><span>${b.n}</span><span>${b.n >= 3 ? fmtPct(b.score) : '–'}</span><span>${b.n >= 3 ? fmtAcc(b.acc) : '–'}</span></div>`).join('') + `</div>`;
}
// honest one-line verdict for two groups
function verdict(a, b, more, less, same) {
  const d = Insights.differs(a, b);
  if (!d) return note(`Für eine Aussage braucht es mindestens 8 Partien je Gruppe (bisher ${a ? a.n : 0} und ${b ? b.n : 0}).`);
  if (d.same) return `<div class="iverd">${same}</div>`;
  const parts = [];
  if (d.dAcc) parts.push(`${Math.abs(Math.round(d.dAcc))} Punkte ${d.dAcc > 0 ? 'genauer' : 'ungenauer'}`);
  if (d.dScore) parts.push(`${Math.abs(Math.round(d.dScore * 100))} % ${d.dScore > 0 ? 'mehr' : 'weniger'} Punkte`);
  return `<div class="iverd">${(d.dAcc < 0 || (!d.dAcc && d.dScore < 0)) ? less : more}: ${parts.join(', ')}.</div>`;
}
function activeGoals() { return LS.get(INS_GOAL_KEY, ['noblunder']); }
function renderInsights() {
  const el = $('viewInsights');
  const all = insGames(INS_BEH_GAMES);
  let h = `<div class="card"><h2 style="margin:0 0 4px">Dein Spiel</h2><div class="hint" style="margin:0">Auswertung deiner analysierten Partien. Jede Aussage nennt, auf wie vielen Partien sie beruht – mit mehr Partien wird sie genauer.</div></div>`;
  h += `<div class="seg instabs">${INS_TABS.map(([k, l]) => `<button data-it="${k}" class="${insTab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  if (all.length < INS_MIN_GAMES) {
    el.innerHTML = h + `<div class="card"><div class="hint" style="margin:0">Noch zu wenig Daten: ${all.length} von mindestens ${INS_MIN_GAMES} analysierten eigenen Partien. Analysiere ein paar Partien aus „Zuletzt gespielt“ – dann erscheint hier die Auswertung.</div></div>`;
    return;
  }
  h += ({ err: insErrors, prog: insProgress, beh: insBehaviour, open: insOpenings, style: insStyle }[insTab] || insErrors)(all);
  el.innerHTML = h;
}
function insErrors(all) {
  const gs = all.slice(0, INS_CAUSE_GAMES);
  const cs = Insights.causeStats(gs.map(r => r.f));
  const COL = { hung: '#fa412d', threat: '#ff7769', mate: '#c33', calc: '#ffa459', missed: '#5c9ee6', positional: '#c9b458' };
  let h = '', b = '';
  if (!cs.errors) b += note('Keine nennenswerten Fehler gefunden.');
  for (const c of Insights.CAUSE_ORDER) {
    const x = cs.byCause[c]; if (!x.n) continue;
    const p = pct(x.lost, cs.lost), open = insOpen === c;
    b += `<div class="irow${open ? ' open' : ''}" data-ic="${c}"><span class="il">${esc(Insights.CAUSES[c].label)}</span>${insBar(p, COL[c])}<span class="ip">${p} %</span></div>`;
    if (open) b += `<div class="idet"><div>${esc(Insights.CAUSES[c].desc)}</div><div class="sub">${x.n} Fehler · Beispiele aus deinen Partien:</div>` +
      x.ex.slice(0, 5).map(e => `<button class="iex" data-gid="${esc(e.id)}" data-gply="${e.ply + 1}"><b>${Math.floor(e.ply / 2) + 1}${e.side === 'w' ? '.' : '…'} ${esc(e.san)}</b> gegen ${esc((e.side === 'w' ? e.h.Black : e.h.White) || '?')}<span class="sub"> · ${esc(A.CLASSES[e.type] ? A.CLASSES[e.type].label : '')}</span></button>`).join('') + `</div>`;
  }
  b += note('Prozent = Anteil an den Gewinnchancen, die du durch Fehler verloren hast. Tippe auf eine Ursache für Erklärung und Beispiele. Gezielt üben kannst du in „Aus Fehlern lernen“ auf dem Startbildschirm.');
  h += card('Fehlerursachen', `letzte ${gs.length} Partien`, b);
  // pieces + squares
  const lm = Insights.lossMap(gs.map(r => r.f));
  if (lm.n >= 3) {
    const P = [['q', 'Dame'], ['r', 'Turm'], ['b', 'Läufer'], ['n', 'Springer'], ['p', 'Bauer']];
    const max = Math.max(...lm.squares, 1), shade = {};
    lm.squares.forEach((v, s) => { if (v) shade[s] = 0.25 + 0.6 * v / max; });
    const top = lm.squares.map((v, s) => [v, s]).filter(x => x[0]).sort((a, b) => b[0] - a[0]).slice(0, 3).map(([v, s]) => `${C.sqName(s)} (${v}×)`);
    h += card('Welche Figuren du verlierst', `${lm.n} Figurenverluste`,
      P.filter(([k]) => lm.pieces[k]).map(([k, l]) => `<div class="irow"><span class="il">${l}</span>${insBar(pct(lm.pieces[k], lm.n), '#fa412d')}<span class="ip">${lm.pieces[k]}×</span></div>`).join('') +
      `<div class="sub" style="margin:12px 0 6px">Gefahrenfelder – wo deine Figuren verloren gingen (aus deiner Sicht, du spielst von unten):</div><div class="mbwrap">${miniBoard('8/8/8/8/8/8/8/8 w - - 0 1', 'w', { shade, noPieces: true })}</div>` +
      (top.length ? note(`Am häufigsten: ${top.join(', ')}. Bei Schwarz gespiegelt, damit beide Farben vergleichbar sind.`) : ''));
  }
  // phases
  const ph = cs.phases, tot = ph.open + ph.mid + ph.end;
  if (tot > 0) {
    const PH = [['open', 'Eröffnung'], ['mid', 'Mittelspiel'], ['end', 'Endspiel']];
    const sums = gs.map(r => r.s).filter(Boolean), fe = sums.map(x => x.firstErr).filter(x => x != null);
    h += card('Spielphasen', `letzte ${gs.length} Partien`, PH.map(([k, l]) => `<div class="irow"><span class="il">${l}</span>${insBar(pct(ph[k], tot), '#81b64c')}<span class="ip">${pct(ph[k], tot)} %</span></div>`).join('') +
      note(`Wo deine Fehlerpunkte entstehen. Endspiel = wenig Figuren auf dem Brett.${fe.length ? ` Dein erster grober Fehler kommt im Schnitt in Zug ${Math.round(fe.reduce((a, b) => a + b, 0) / fe.length)}; ${sums.length - fe.length} von ${sums.length} Partien blieben ohne groben Fehler.` : ''}`));
  }
  // time
  if (cs.time.games >= INS_MIN_GAMES) {
    const st = Insights.styleStats(gs.map(r => r.gm), 1);
    h += card('Zeit', `${cs.time.games} Partien mit Uhrzeiten`, `<div class="irow"><span class="il">Fehler in Zeitnot</span>${insBar(pct(cs.time.lost, cs.lost), '#ffa459')}<span class="ip">${pct(cs.time.lost, cs.lost)} %</span></div>` +
      note(`${cs.time.errors} von ${cs.errors} Fehlern entstanden mit wenig Restzeit (unter 10 % der Bedenkzeit, mindestens 15 s).${st && st.time && st.time.me != null && st.time.opp != null ? ` Für einen Zug brauchst du im Mittel ${fmtSec(st.time.me)}, deine Gegner ${fmtSec(st.time.opp)}.` : ''}`));
  }
  return h;
}
function insProgress(all) {
  const sums = all.map(r => r.s).filter(Boolean);
  let h = '';
  // goals
  const act = activeGoals();
  let g = act.map(id => {
    const p = Insights.goalProgress(sums, id); if (!p) return '';
    const trend = p.before == null ? '' : ` · davor ${Math.round(p.before * 10)} von 10`;
    return `<div class="goal"><div class="gl"><b>${esc(p.goal.label)}</b><span class="sub">${p.met} von ${p.n} der letzten Partien${trend}</span></div><div class="gdots">${Array.from({ length: 10 }, (_, i) => `<i class="${i < p.met ? 'on' : ''}"></i>`).join('')}</div></div>`;
  }).join('');
  if (!act.length) g = note('Kein Ziel gewählt.');
  g += `<div class="sub" style="margin:10px 0 6px">Ziele auswählen:</div><div class="chips">${Insights.GOALS.map(x => `<button class="chip${act.includes(x.id) ? ' on' : ''}" data-goal="${x.id}">${esc(x.label)}</button>`).join('')}</div>` +
    note('Gezählt wird, wie viele deiner letzten 10 passenden Partien das Ziel erreichen. Das erste Ziel erscheint auch auf dem Startbildschirm.');
  h += card('Deine Ziele', '', g);
  // progress
  const half = Math.min(INS_CAUSE_GAMES, Math.floor(sums.length / 2));
  const pr = Insights.progress(sums, all.map(r => r.f), half, 10);
  if (!pr.enough) h += card('Fortschritt', '', few(sums.length, 20) + note('Verglichen werden deine neuesten Partien mit den Partien davor.'));
  else {
    const row = (l, now, before, fmt, better) => {
      const d = now != null && before != null ? now - before : null;
      const good = d == null || Math.abs(d) < 1e-9 ? '' : (better(d) ? ' up' : ' down');
      return `<div class="prow"><span class="pl">${l}</span><span class="pv${good}">${fmt(now)}</span><span class="pb">vorher ${fmt(before)}</span></div>`;
    };
    let b = row('Genauigkeit', pr.acc[0], pr.acc[1], fmtAcc, d => d > 0) +
      row('Patzer pro Partie', pr.blunders[0], pr.blunders[1], v => (v == null ? '–' : v.toFixed(1).replace('.', ',')), d => d < 0) +
      row('Erster grober Fehler', pr.firstErr[0], pr.firstErr[1], v => (v == null ? '–' : 'Zug ' + Math.round(v)), d => d > 0) +
      row('Punkte', pr.score[0], pr.score[1], fmtPct, d => d > 0);
    b += `<div class="sub" style="margin:10px 0 4px">Fehlerursachen (Anteil an verlorenen Punkten)</div>` +
      pr.causes.filter(c => c.now || c.before).map(c => row(Insights.CAUSES[c.c].label, c.now, c.before, fmtPct, d => d < 0)).join('');
    h += card('Fortschritt', `letzte ${pr.n[0]} gegen ${pr.n[1]} Partien davor`, b + note('Grün = besser geworden, Rot = schlechter.'));
  }
  // bests
  const bs = Insights.bests(insSums(REC_KEEP.idb));
  if (bs) {
    const vs = x => { const r = recById(x.id); return r ? ` gegen ${esc((x.me === 'w' ? r.h.Black : r.h.White) || '?')}` : ''; };
    let b = '';
    if (bs.bestAcc) b += `<button class="iex" data-gid="${esc(bs.bestAcc.id)}" data-gply="0"><b>Beste Genauigkeit: ${fmtAcc(bs.bestAcc.acc)}</b>${vs(bs.bestAcc)}</button>`;
    b += `<div class="prow"><span class="pl">Längste Serie ohne Patzer</span><span class="pv">${bs.longestNoBlunder} ${bs.longestNoBlunder === 1 ? 'Partie' : 'Partien'}</span><span class="pb">aktuell ${bs.currentNoBlunder}</span></div>`;
    b += `<div class="prow"><span class="pl">Partien ganz ohne groben Fehler</span><span class="pv">${bs.clean}</span><span class="pb"></span></div>`;
    h += card('Bestwerte', 'alle analysierten Partien', b);
  }
  // self assessment + critical moments
  const self = selfStats();
  if (self) h += card('Selbsteinschätzung', `${self.games} Partien`, `<div class="irow"><span class="il">Fehler selbst erkannt</span>${insBar(self.found * 100, '#5c9ee6')}<span class="ip">${Math.round(self.found * 100)} %</span></div><div class="irow"><span class="il">Falscher Alarm</span>${insBar(self.fa * 100, '#c9b458')}<span class="ip">${Math.round(self.fa * 100)} %</span></div>` +
    (self.trend != null ? note(`Erkennungsrate der letzten 5 Partien: ${Math.round(self.trend * 100)} %.`) : '') + note('Aus der blinden Selbsteinschätzung vor der Auswertung (Einstellungen → Analyse).'));
  const cr = LS.get('sa_crit', []);
  if (cr.length) {
    const last = cr.slice(-5), ok = last.reduce((a, x) => a + x.ok, 0), n = last.reduce((a, x) => a + x.n, 0);
    h += card('Kritische Momente erkennen', `${cr.length} ${cr.length === 1 ? 'Runde' : 'Runden'}`, `<div class="irow"><span class="il">Richtig eingeschätzt</span>${insBar(pct(ok, n), '#81b64c')}<span class="ip">${pct(ok, n)} %</span></div>` + note('Aus den letzten 5 Runden des Trainings „Kritische Momente“.'));
  }
  return h;
}
function insBehaviour(all) {
  const sums = all.map(r => r.s).filter(Boolean);
  const b = Insights.behaviour(sums, t => new Date(t).getHours());
  let h = '';
  // convert / defend
  let cd = '';
  if (b.convert.n >= 3) cd += `<div class="irow"><span class="il">Klar gewonnene Stellungen verwertet<small>${b.convert.won} von ${b.convert.n} Partien mit +3 oder besser gewonnen</small></span>${insBar(pct(b.convert.won, b.convert.n), '#81b64c')}<span class="ip">${pct(b.convert.won, b.convert.n)} %</span></div>`;
  if (b.defend.n >= 3) cd += `<div class="irow"><span class="il">Klar verlorene Stellungen gerettet<small>${b.defend.saved} von ${b.defend.n} Partien mit −3 oder schlechter nicht verloren</small></span>${insBar(pct(b.defend.saved, b.defend.n), '#5c9ee6')}<span class="ip">${pct(b.defend.saved, b.defend.n)} %</span></div>`;
  h += card('Verwerten und Verteidigen', `${b.games} Partien`, cd ? cd + note('+3 = drei Bauerneinheiten Vorteil laut Engine, also etwa eine Figur mehr.') : few(Math.min(b.convert.n, b.defend.n), 3));
  // tilt
  h += card('Nach Niederlagen', '', bucketTable(b.after.filter(x => x.k !== null)) +
    verdict(b.afterLoss, b.afterWin, 'Nach einer Niederlage spielst du besser', 'Nach einer Niederlage spielst du schlechter', 'Kein deutlicher Unterschied – Niederlagen bringen dich nicht aus dem Tritt.') +
    note('Verglichen wird die nächste Partie derselben Sitzung (Pause unter 1 Stunde).'));
  // session length
  h += card('Sitzungslänge', `${b.sessions} Sitzungen`, bucketTable(b.sess) +
    verdict(b.late, b.early, 'Ab der 3. Partie einer Sitzung spielst du besser', 'Ab der 3. Partie einer Sitzung lässt du nach', 'Kein deutlicher Unterschied zwischen frühen und späten Partien einer Sitzung.'));
  // time of day
  const hrs = b.hours.filter(x => x.n);
  let hv = '';
  const ranked = hrs.filter(x => x.n >= 8 && x.acc != null).sort((a, c) => c.acc - a.acc);
  if (ranked.length >= 2 && ranked[0].acc - ranked[ranked.length - 1].acc >= 4) hv = `<div class="iverd">Am genauesten spielst du ${ranked[0].l.split(' (')[0].toLowerCase()}, am ungenauesten ${ranked[ranked.length - 1].l.split(' (')[0].toLowerCase()} (${Math.round(ranked[0].acc - ranked[ranked.length - 1].acc)} Punkte Unterschied).</div>`;
  else hv = note('Eine Aussage gibt es, sobald mindestens zwei Tageszeiten je 8 Partien haben und sich deutlich unterscheiden.');
  h += card('Tageszeit', '', bucketTable(hrs) + hv);
  // opponents + time controls + endgames
  h += card('Gegnerstärke', '', bucketTable(b.strength) || note('Keine Wertungszahlen in den Partien.'));
  if (b.tcs.length) h += card('Zeitkontrollen', '', bucketTable(b.tcs));
  if (b.ends.length) h += card('Endspiele', `${b.ends.reduce((a, x) => a + x.n, 0)} Partien mit Endspiel`, bucketTable(b.ends) + note('Art des ersten Endspiels der Partie, Punkte = dein Ergebnis.'));
  return h;
}
function insOpenings(all) {
  const sums = all.map(r => r.s).filter(Boolean);
  const os = Insights.openingStats(sums, 2);
  let h = '';
  for (const me of ['w', 'b']) {
    const l = os.filter(o => o.me === me).slice(0, 8);
    if (!l.length) continue;
    h += card(`Mit ${me === 'w' ? 'Weiß' : 'Schwarz'}`, '', `<div class="btab otab"><div class="brow bh"><span></span><span>Partien</span><span>Theorie bis</span><span>Zug 10</span><span>Punkte</span></div>` +
      l.map(o => `<div class="brow"><span class="bl">${esc(o.name)}</span><span>${o.n}</span><span>${o.exit == null ? '–' : 'Zug ' + Math.round(o.exit)}</span><span class="${o.ev10 == null ? '' : o.ev10 >= 50 ? 'up' : o.ev10 <= -50 ? 'down' : ''}">${fmtPawns(o.ev10)}</span><span>${fmtPct(o.score)}</span></div>`).join('') + `</div>` +
      note('„Theorie bis“ = wann du im Schnitt die Eröffnungstheorie verlässt. „Zug 10“ = durchschnittliche Stellung nach dem 10. Zug aus deiner Sicht (+ = besser für dich).'));
  }
  if (!h) h = card('Eröffnungen', '', few(sums.length, 10) + note('Eine Eröffnung erscheint, sobald du sie mindestens zweimal gespielt hast.'));
  // recurring mistakes
  const rc = Insights.recurring(all.map(r => r.f), all.map(r => r.gm)).slice(0, 5);
  h += card('Wiederkehrende Fehler', '', rc.length ? rc.map(x => `<button class="rcur" data-gid="${esc(x.id)}" data-gply="${x.ply}"><div class="mbwrap sm">${miniBoard(x.fen, x.me)}</div><div><b>${x.n}× dieselbe Stellung</b><div class="sub">Gespielt: ${esc(x.moves.join(', '))}${x.best ? ` · besser: ${esc(x.best)}` : ''}</div></div></button>`).join('')
    : note('Noch keine Stellung, in der du mehrmals denselben Fehler gemacht hast. Typisch sind solche Fallen in der Eröffnung.'));
  return h;
}
function insStyle(all) {
  const sg = all.slice(0, INS_STYLE_GAMES);
  const st = Insights.styleStats(sg.map(r => r.gm), 15);
  let b = '';
  if (!st.enough) b = `<div class="hint" style="margin:0">Ab ${st.need} analysierten Partien vergleicht die App deinen Stil mit deinen Gegnern und mit bekannten Weltmeistern (noch ${st.need - st.games}).</div>`;
  else {
    const D = [['attack', 'Angriffslust', 'Züge in die gegnerische Hälfte und Schachgebote'], ['sac', 'Opferbereitschaft', 'bewusste Opfer (kein Fehler)'], ['simplify', 'Vereinfachen', 'früher Damentausch, Partien bis ins Endspiel'], ['safety', 'Sicherheit', 'frühe Rochade']];
    const word = v => (v >= 1.2 ? 'deutlich mehr' : v >= 0.4 ? 'etwas mehr' : v <= -1.2 ? 'deutlich weniger' : v <= -0.4 ? 'etwas weniger' : 'etwa gleich');
    b += D.map(([k, l, d]) => `<div class="irow"><span class="il">${l}<small>${d}</small></span><span class="isc"><i style="left:${50 + st.dim[k] * 18}%"></i></span><span class="ip2">${word(st.dim[k])}</span></div>`).join('');
    b += note('Vergleich mit deinen Gegnern aus denselben Partien (Mitte = wie deine Gegner).');
    if (st.player) b += `<div class="istyle">Am ehesten erinnert dein Stil an <b>${esc(st.player.name)}</b> (${esc(st.player.era)}) – ${esc(st.player.known)}.</div>` + note('Grobe Einordnung nach Stilmerkmalen, keine Aussage über Spielstärke.');
  }
  return card('Dein Spielstil', `${st.games} Partien`, b);
}
const recById = id => storedGames().find(g => g.id === id);
$('viewInsights').addEventListener('click', e => {
  const t = e.target.closest('[data-it]');
  if (t) { insTab = t.dataset.it; insOpen = null; renderInsights(); window.scrollTo(0, 0); return; }
  const gl = e.target.closest('[data-goal]');
  if (gl) {
    let a = activeGoals();
    a = a.includes(gl.dataset.goal) ? a.filter(x => x !== gl.dataset.goal) : [...a, gl.dataset.goal];
    LS.set(INS_GOAL_KEY, a); renderInsights(); renderInsightCard(); return;
  }
  const ex = e.target.closest('[data-gid]');
  if (ex) {
    const rec = recById(ex.dataset.gid);
    if (rec) { try { loadGame(C.parsePgn(rec.pgn), rec.pgn, rec); if (rec.ev && +ex.dataset.gply) { showView('board'); goto(+ex.dataset.gply, false); } } catch (err) { showErr(err.message); } }
    return;
  }
  const r = e.target.closest('[data-ic]');
  if (r) { insOpen = insOpen === r.dataset.ic ? null : r.dataset.ic; renderInsights(); }
});
// Key points of the game on screen (review card „Das Wichtigste“)
function currentKeyPoints() {
  if (!game || game.free || !cls.length || evals.length !== positions.length || !evals.every(Boolean)) return [];
  try {
    const pf = buildProfile(game, positions, evals, cls, game.depth);
    const me = myColor(game.headers) || guessMe(game.headers) || null;
    return Insights.keyPoints(Insights.gameFacts({ id: game.id, moves: game.moves, pos: positions, pf, h: game.headers, me }));
  } catch (e) { console.warn('keypoints', e); return []; }
}

// Accuracy trend over analysed games (own colour only)
function gameTime(g) {
  const h = g.h || {};
  const d = (h.UTCDate || h.Date || '').replace(/\./g, '-'), tm = h.UTCTime || h.EndTime || '00:00:00';
  const t = Date.parse(d + 'T' + tm + 'Z');
  return isNaN(t) ? g.date || 0 : t;
}
function renderTrend() {
  const el = $('trendCard');
  const pts = storedGames().filter(g => g.st && g.st.me && (g.st.me === 'w' ? g.st.aw : g.st.ab) != null)
    .map(g => ({ t: gameTime(g), a: g.st.me === 'w' ? g.st.aw : g.st.ab })).sort((x, y) => x.t - y.t).slice(-20);
  if (pts.length < 2) { el.style.display = 'none'; return; }
  el.style.display = '';
  const W = 300, H = 70, n = pts.length;
  const lo = Math.max(0, Math.min(...pts.map(p => p.a)) - 5), hi = Math.min(100, Math.max(...pts.map(p => p.a)) + 5);
  const xy = pts.map((p, i) => [i / (n - 1) * (W - 8) + 4, H - 6 - (p.a - lo) / (hi - lo || 1) * (H - 12)]);
  const avg = pts.reduce((s, p) => s + p.a, 0) / n;
  const l5 = pts.slice(-5), p5 = pts.slice(-10, -5);
  const m = l => l.reduce((s, p) => s + p.a, 0) / l.length;
  const diff = p5.length ? m(l5) - m(p5) : null;
  el.innerHTML = `<div class="cardhead"><h3>Deine Genauigkeit</h3><span class="tstat">Ø ${avg.toFixed(1)}${diff != null ? ` · <b style="color:${diff >= 0 ? '#81b64c' : '#e06a5a'}">${diff >= 0 ? '▲' : '▼'} ${Math.abs(diff).toFixed(1)}</b>` : ''}</span></div>
    <svg viewBox="0 0 ${W} ${H}" class="spark" preserveAspectRatio="none"><polyline points="${xy.map(p => p.join(',')).join(' ')}" fill="none" stroke="#81b64c" stroke-width="2" vector-effect="non-scaling-stroke"/>${xy.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="2.6" fill="#81b64c"/>`).join('')}</svg>
    <div class="hint" style="margin:6px 0 0">Letzte ${n} analysierte Partien${diff != null ? ' · Pfeil: letzte 5 im Vergleich zu den 5 davor' : ''}</div>`;
}
// Fill in stats for analyses saved before stats existed (one game per tick, in the background).
function enrichStored() {
  const list = storedGames();
  const g = list.find(x => x.ev && (!x.st || x.st.v !== 8 || !x.pf)); // v8 = recalibration 01.12.2026 evening; v7 = great/brilliant rules; pf = permanent per-move profile (11/2026); v6 = book moves count 100 in accuracy; v5 = calibrated model + filtered multi-move training tasks with engine-checked answers
  if (!g) return;
  try {
    const pg = C.parsePgn(g.pgn);
    const pos = [pg.startFen, ...pg.moves.map(m => m.fenAfter)];
    const ev = unslim(g.ev);
    if (ev.length === pos.length) { const cl = classifyGame(pg, pos, ev); g.st = gameStats(pg, pos, ev, cl); g.pf = buildProfile(pg, pos, ev, cl, g.depth); }
    else { g.st = { v: 8, me: null, tr: [] }; g.pf = { v: 1, bad: true }; }
  } catch (e) { g.st = { v: 8, me: null, tr: [] }; g.pf = { v: 1, bad: true }; }
  Store.put(g);
  renderHomeExtras();
  setTimeout(enrichStored, 50);
}

// Ratings (current values) from the official APIs
let ratings = LS.get('sa_ratings', null), lastRatings = 0;
async function fetchRatings() {
  if (!S.ccUser && !S.liUser) { ratings = null; renderTiles(); return; }
  lastRatings = Date.now();
  const list = [];
  const jobs = [];
  if (S.ccUser) jobs.push(getJson(`https://api.chess.com/pub/player/${encodeURIComponent(S.ccUser.toLowerCase())}/stats`).then(st => {
    for (const [k, tc] of [['chess_bullet', 'bullet'], ['chess_blitz', 'blitz'], ['chess_rapid', 'rapid'], ['chess_daily', 'daily']]) {
      const s = st[k];
      if (s && s.last) list.push({ src: 'cc', tc, rating: s.last.rating, best: s.best ? s.best.rating : null, rec: s.record || null });
    }
  }));
  if (S.liUser) jobs.push(getJson(`https://lichess.org/api/user/${encodeURIComponent(S.liUser)}`).then(u => {
    for (const tc of ['bullet', 'blitz', 'rapid', 'classical', 'correspondence']) {
      const p = u.perfs && u.perfs[tc];
      if (p && p.games > 0) list.push({ src: 'li', tc, rating: p.rating, prog: p.prog || 0, prov: !!p.prov, games: p.games });
    }
  }));
  await Promise.allSettled(jobs);
  if (list.length) { ratings = { t: Date.now(), list }; LS.set('sa_ratings', ratings); }
  renderTiles();
}
function tileChange(r) {
  const gl = accGames.filter(g => srcKey(g) === r.src && g.tc === r.tc && g.myElo != null);
  if (gl.length >= 2) { const k = Math.min(10, gl.length - 1); return gl[0].myElo - gl[k].myElo; }
  return r.src === 'li' ? r.prog : null;
}
function renderTiles() {
  const el = $('ratingTiles');
  const names = { cc: S.ccUser, li: S.liUser };
  const list = ratings && ratings.list ? ratings.list.filter(r => names[r.src]) : [];
  if (!list.length) { el.innerHTML = ''; return; }
  el.innerHTML = list.map(r => {
    const ch = tileChange(r);
    return `<button class="tile" data-rsrc="${r.src}" data-rtc="${r.tc}"><span class="srcchip ${r.src}">${r.src === 'li' ? 'Lichess' : 'chess.com'}</span><span class="tl">${TCL[r.tc] || r.tc}</span><span class="tr">${r.rating}${r.prov ? '?' : ''}</span>${ch ? `<span class="td ${ch > 0 ? 'up' : 'dn'}">${ch > 0 ? '▲' : '▼'} ${Math.abs(ch)}</span>` : '<span class="td">&nbsp;</span>'}</button>`;
  }).join('');
}
$('ratingTiles').onclick = e => { const t = e.target.closest('.tile'); if (t) openRating(t.dataset.rsrc, t.dataset.rtc); };

// Rating history (last 12 months), cached: finished chess.com months in localStorage, the rest in memory
const histMem = {};
const ym = d => `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}`;
async function ccHistory(onP) {
  const u = S.ccUser.toLowerCase();
  if (histMem['cc:' + u]) return histMem['cc:' + u];
  const arch = await getJson(`https://api.chess.com/pub/player/${encodeURIComponent(u)}/games/archives`);
  const since = new Date(); since.setMonth(since.getMonth() - 12); since.setDate(1);
  const cur = ym(new Date());
  const months = (arch.archives || []).filter(url => url.slice(-7) >= ym(since));
  const out = [];
  let done = 0, i = 0;
  const worker = async () => {
    while (i < months.length) {
      const url = months[i++], key = url.slice(-7), ck = `sa_cch_${u}_${key.replace('/', '-')}`;
      let items = key !== cur ? LS.get(ck, null) : null;
      if (!items) {
        const d = await getJson(url);
        items = (d.games || []).filter(g => !g.rules || g.rules === 'chess').map(g => {
          const w = (g.white.username || '').toLowerCase() === u, me = w ? g.white : g.black, op = w ? g.black : g.white;
          return [(g.end_time || 0) * 1000, g.time_class, me.rating, op.rating, me.result === 'win' ? 'w' : CC_DRAW.includes(me.result) ? 'd' : 'l', w ? 1 : 0];
        });
        if (key !== cur) LS.set(ck, items);
      }
      out.push(...items);
      onP && onP(++done, months.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const res = out.map(x => ({ t: x[0], tc: x[1], me: x[2], op: x[3], r: x[4], w: x[5] })).sort((x, y) => x.t - y.t);
  histMem['cc:' + u] = res;
  return res;
}
async function liHistory(tc) {
  const key = 'li:' + S.liUser.toLowerCase() + ':' + tc;
  if (histMem[key]) return histMem[key];
  const since = Date.now() - 365 * 86400000;
  const r = await fetch(`https://lichess.org/api/games/user/${encodeURIComponent(S.liUser)}?since=${since}&perfType=${tc}&moves=false&pgnInJson=false&max=3000`, { headers: { Accept: 'application/x-ndjson' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const u = S.liUser.toLowerCase();
  const res = (await r.text()).split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(g => g.rated !== false).map(g => {
    const w = ((g.players.white.user && g.players.white.user.name) || '').toLowerCase() === u;
    const me = w ? g.players.white : g.players.black, op = w ? g.players.black : g.players.white;
    return { t: g.lastMoveAt || g.createdAt, tc, me: me.rating != null ? me.rating + (me.ratingDiff || 0) : null, op: op.rating, r: !g.winner ? 'd' : g.winner === (w ? 'white' : 'black') ? 'w' : 'l', w: w ? 1 : 0 };
  }).filter(x => x.me != null).sort((x, y) => x.t - y.t);
  histMem[key] = res;
  return res;
}
let rState = null; // {src, tc, range, data}
async function openRating(src, tc) {
  rState = { src, tc, range: LS.get('sa_rrange', 90), data: null, err: '' };
  renderRating(); openModal('mRating');
  try {
    rState.data = src === 'cc'
      ? (await ccHistory((d, n) => { if (rState && !rState.data) { $('rLoad').textContent = `Lade Verlauf … ${d}/${n} Monate`; } })).filter(g => g.tc === tc)
      : await liHistory(tc);
  } catch (e) { rState.err = 'Verlauf konnte nicht geladen werden (' + (e.name === 'TypeError' ? 'keine Verbindung' : e.message) + ').'; }
  renderRating();
}
function fmtD(t, y) { return new Date(t).toLocaleDateString('de-DE', y ? { day: '2-digit', month: '2-digit', year: '2-digit' } : { day: '2-digit', month: '2-digit' }); }
function renderRating() {
  if (!rState) return;
  const r = (ratings && ratings.list || []).find(x => x.src === rState.src && x.tc === rState.tc) || {};
  const el = $('ratingSheet');
  const head = `<h2><span><span class="srcchip ${rState.src}">${rState.src === 'li' ? 'Lichess' : 'chess.com'}</span> ${TCL[rState.tc] || rState.tc}</span><button class="iconbtn" data-close>✕</button></h2>
    <div class="rbig">${r.rating || '–'}</div>
    <div class="seg rng">${[[1, '1 Tag'], [7, '1 Woche'], [30, '1 Monat'], [90, '3 Monate'], [365, '1 Jahr']].map(([d, l]) => `<button data-rg="${d}" class="${rState.range === d ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  if (rState.err) { el.innerHTML = head + `<div class="err" style="display:block">${esc(rState.err)}</div>`; return; }
  if (!rState.data) { el.innerHTML = head + `<div class="hint" id="rLoad">Lade Verlauf …</div>`; return; }
  const from = Date.now() - rState.range * 86400000;
  const all = rState.data;
  const pts = all.filter(g => g.t >= from && g.me != null);
  if (pts.length < 1) { el.innerHTML = head + '<div class="hint">In diesem Zeitraum keine Partien.</div>'; return; }
  const before = all.filter(g => g.t < from && g.me != null).pop();
  const startR = before ? before.me : pts[0].me;
  const nowR = pts[pts.length - 1].me;
  const W = 340, H = 150, padL = 34;
  const lo = Math.min(...pts.map(p => p.me), startR), hi = Math.max(...pts.map(p => p.me), startR);
  const span = Math.max(20, hi - lo), y0 = lo - span * 0.1, y1 = hi + span * 0.1;
  const X = t => padL + (t - from) / (Date.now() - from) * (W - padL - 4);
  const Y = v => H - 16 - (v - y0) / (y1 - y0) * (H - 24);
  const line = [[from, startR], ...pts.map(p => [p.t, p.me])];
  const path = line.map(([t, v], i) => (i ? 'L' : 'M') + X(t).toFixed(1) + ',' + Y(v).toFixed(1)).join(' ');
  const ticks = [lo, Math.round((lo + hi) / 2), hi];
  const svg = `<svg viewBox="0 0 ${W} ${H}" class="rchart" id="rChart">
    ${ticks.map(v => `<line x1="${padL}" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="#3a3733"/><text x="${padL - 4}" y="${Y(v) + 3}" text-anchor="end" fill="#999" font-size="10">${v}</text>`).join('')}
    <path d="${path} L${X(Date.now())},${Y(nowR)} L${X(Date.now())},${H - 16} L${padL},${H - 16} Z" fill="rgba(129,182,76,.15)"/>
    <path d="${path} L${X(Date.now())},${Y(nowR)}" fill="none" stroke="#81b64c" stroke-width="2"/>
    <text x="${padL}" y="${H - 3}" fill="#999" font-size="10">${rState.range === 1 ? 'vor 24 Std.' : fmtD(from, rState.range > 90)}</text><text x="${W}" y="${H - 3}" fill="#999" font-size="10" text-anchor="end">heute</text>
    <line id="rCur" x1="0" x2="0" y1="0" y2="${H - 16}" stroke="#fff" stroke-width="1" opacity="0"/></svg><div class="rtip" id="rTip">&nbsp;</div>`;
  // insights
  const w = pts.filter(g => g.r === 'w').length, d = pts.filter(g => g.r === 'd').length, l = pts.length - w - d;
  const ch = nowR - startR;
  const hiP = pts.reduce((m, p) => (p.me > m.me ? p : m)), loP = pts.reduce((m, p) => (p.me < m.me ? p : m));
  const wins = pts.filter(g => g.r === 'w' && g.op);
  const bestWin = wins.length ? wins.reduce((m, p) => (p.op > m.op ? p : m)) : null;
  let streak = 0, cur = 0; for (const p of pts) { cur = p.r === 'w' ? cur + 1 : 0; streak = Math.max(streak, cur); }
  const avgOp = Math.round(pts.filter(p => p.op).reduce((s, p) => s + p.op, 0) / (pts.filter(p => p.op).length || 1));
  const rate = (arr) => arr.length ? Math.round(arr.reduce((s, p) => s + (p.r === 'w' ? 1 : p.r === 'd' ? 0.5 : 0), 0) / arr.length * 100) + '%' : '–';
  const wW = pts.filter(p => p.w), wB = pts.filter(p => !p.w);
  const ins = [
    ['Veränderung', `<b style="color:${ch >= 0 ? '#81b64c' : '#e06a5a'}">${ch >= 0 ? '+' : ''}${ch}</b>`],
    ['Partien', pts.length],
    ['Bilanz', `<span class="cw">${w}</span> / <span class="cd">${d}</span> / <span class="cl">${l}</span>`],
    ['Punkte-Quote', rate(pts)],
    ['Höchstwert', `${hiP.me} <small>${fmtD(hiP.t)}</small>`],
    ['Tiefstwert', `${loP.me} <small>${fmtD(loP.t)}</small>`],
    ['Bester Sieg', bestWin ? `${bestWin.op} <small>${fmtD(bestWin.t)}</small>` : '–'],
    ['Längste Siegesserie', streak],
    ['Ø Gegner', avgOp || '–'],
    ['Quote Weiß / Schwarz', `${rate(wW)} / ${rate(wB)}`],
  ];
  if (r.best) ins.push(['Bestwert (insgesamt)', r.best]);
  el.innerHTML = head + svg + `<div class="ins">${ins.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>`;
  const chart = $('rChart');
  const show = ev => {
    const b = chart.getBoundingClientRect();
    const x = (ev.clientX - b.left) / b.width * W;
    let best = pts[0]; for (const p of pts) if (Math.abs(X(p.t) - x) < Math.abs(X(best.t) - x)) best = p;
    const c = $('rCur'); c.setAttribute('x1', X(best.t)); c.setAttribute('x2', X(best.t)); c.setAttribute('opacity', '.5');
    $('rTip').innerHTML = `<b>${best.me}</b> · ${fmtD(best.t, true)}${rState.range <= 7 ? ' ' + new Date(best.t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : ''} · ${best.r === 'w' ? 'Sieg' : best.r === 'd' ? 'Remis' : 'Niederlage'}${best.op ? ` gegen ${best.op}` : ''}`;
  };
  chart.addEventListener('pointerdown', show); chart.addEventListener('pointermove', e => { if (e.buttons || e.pointerType === 'touch') show(e); });
}
$('ratingSheet').addEventListener('click', e => { const b = e.target.closest('[data-rg]'); if (b && rState) { rState.range = +b.dataset.rg; LS.set('sa_rrange', rState.range); renderRating(); } });

// ---------- training: learn from own mistakes ----------
let trainTasks = [], trainIdx = 0, trainArrow = null, trainSt = null;
const trainProg = () => LS.get('sa_train', {});
const TASK_GAMES = 20, TASK_OPEN = 20;
function buildTasks(includeSolved = false) {
  const prog = trainProg();
  const all = [];
  for (const g of storedGames()) {
    if (!g.st || !g.st.tr || !g.st.me) continue;
    const h = g.h || {};
    for (const t of g.st.tr) all.push(Object.assign({ id: g.id + ':' + t.ply, color: g.st.me, h, gt: gameTime(g) }, t));
  }
  if (includeSolved) return all;
  // only tasks from the last TASK_GAMES games (by game time), at most TASK_OPEN open ones, newest first
  const recent = new Set(storedGames().filter(g => g.st && g.st.me).sort((a, b) => gameTime(b) - gameTime(a)).slice(0, TASK_GAMES).map(g => g.id));
  return all.filter(t => recent.has(t.id.slice(0, t.id.lastIndexOf(':'))) && !(prog[t.id] && prog[t.id].ok))
    .sort((a, b) => b.gt - a.gt || a.ply - b.ply).slice(0, TASK_OPEN);
}
function renderTrainHome() {
  const el = $('trainHome');
  const tasks = buildTasks();
  const analysed = storedGames().filter(g => g.st && g.st.me).length;
  if (!analysed) { el.style.display = 'none'; return; }
  el.style.display = '';
  const prog = trainProg();
  const solved = buildTasks(true).filter(t => prog[t.id] && prog[t.id].ok).length;
  // focus: all tasks or only one kind of mistake (the biggest weakness from „Dein Spiel“ is marked)
  const groups = {};
  tasks.forEach(t => { const c = taskCause(t); groups[c] = (groups[c] || 0) + 1; });
  if (trainFocus !== 'all' && !groups[trainFocus]) trainFocus = 'all';
  const top = topCause();
  const keys = Insights.CAUSE_ORDER.filter(c => groups[c]);
  const chips = keys.length > 1 ? `<div class="chips trchips"><button class="chip${trainFocus === 'all' ? ' on' : ''}" data-tf="all">Alle ${tasks.length}</button>` +
    keys.map(c => `<button class="chip${trainFocus === c ? ' on' : ''}" data-tf="${c}">${esc(Insights.CAUSES[c].label)} ${groups[c]}${c === top ? ' <span class="tfmark">Schwerpunkt</span>' : ''}</button>`).join('') + `</div>` : '';
  const n = trainFocus === 'all' ? tasks.length : groups[trainFocus];
  el.innerHTML = `<div class="cardhead"><h3>Aus Fehlern lernen</h3></div>` + (tasks.length
    ? chips + `<div class="trrow"><div><b>${n} ${n === 1 ? 'offene Aufgabe' : 'offene Aufgaben'}</b>${trainFocus === 'all' ? ' aus deinen Fehlern' : ` · ${esc(Insights.CAUSES[trainFocus].label)}`}<div class="sub">${solved} gelöst · aus ${analysed} analysierten Partien</div></div><button class="primary" id="bTrain">Starten</button></div>`
    : `<div class="hint" style="margin:0">Gerade keine offenen Aufgaben${solved ? ` – ${solved} gelöst` : ''}. Hier landen nur Fehler mit echtem Lerneffekt: verpasste Taktiken und Matts, eingestellte Figuren und übersehene Drohungen.</div>`) +
    (critPool().length >= 6 ? `<div class="trrow trcrit"><div><b>Kritische Momente erkennen</b><div class="sub">Stellungen aus deinen Partien: Musste man hier genau nachdenken?</div></div><button class="iconbtn" id="bCrit">Starten</button></div>` : '');
}
let trainFocus = LS.get('sa_trainfocus', 'all');
$('trainHome').onclick = e => {
  const f = e.target.closest('[data-tf]');
  if (f) { trainFocus = f.dataset.tf; LS.set('sa_trainfocus', trainFocus); renderTrainHome(); return; }
  if (e.target.closest('#bTrain')) startTraining(trainFocus === 'all' ? null : t => taskCause(t) === trainFocus);
  if (e.target.closest('#bCrit')) startCrit();
};
// ---------- training „Kritische Momente erkennen“ ----------
function critPool() {
  const out = [];
  for (const r of insGames(30)) for (const c of Insights.criticalCandidates(r.gm, r.gm.me)) out.push({ ...c, r });
  return out;
}
let crit = null;
function startCrit() {
  const pool = critPool();
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const cr = shuffle(pool.filter(x => x.kind === 'critical')), ro = shuffle(pool.filter(x => x.kind === 'routine'));
  // at most one position per game and kind, about half critical
  const pick = (l, n) => { const seen = new Set(), out = []; for (const x of l) { const k = x.r.gm.id + x.kind; if (seen.has(k)) continue; seen.add(k); out.push(x); if (out.length >= n) break; } return out; };
  let items = pick(cr, 5); items = items.concat(pick(ro, 10 - items.length));
  if (items.length < 10) items = items.concat(pick(cr.filter(x => !items.includes(x)), 10 - items.length));
  crit = { items: shuffle(items), k: 0, ok: 0, ans: null };
  showView('crit'); renderCrit();
}
function renderCrit() {
  const el = $('viewCrit');
  if (!crit) { el.innerHTML = ''; return; }
  if (crit.k >= crit.items.length) {
    const n = crit.items.length;
    el.innerHTML = `<div class="card"><h2 style="margin:0 0 8px">Kritische Momente</h2><div class="critres">${crit.ok} von ${n}</div><div class="hint">${crit.ok >= n * 0.8 ? 'Sehr gut – du spürst, wann es darauf ankommt.' : crit.ok >= n * 0.5 ? 'Ordentlich. Achte auf Stellungen mit Schlagabtausch, Schachgeboten und ungedeckten Figuren.' : 'Hier steckt Potenzial: In kritischen Stellungen gibt es oft nur einen guten Zug – gerade dort lohnt sich die Bedenkzeit.'}</div><div class="row" style="margin-top:12px"><button class="primary" id="critAgain">Nochmal</button><button class="iconbtn" id="critBack">Zurück</button></div></div>`;
    return;
  }
  const x = crit.items[crit.k], g = x.r.gm, fen = g.pos[x.i], prev = g.moves[x.i - 1];
  const p = C.parseFen(fen), bm = C.legal(p).find(m => C.uci(m) === x.best), bestSan = bm ? C.san(p, bm) : x.best;
  let h = `<div class="card"><div class="cardhead"><h3>Kritische Momente</h3><span class="sub">${crit.k + 1} von ${crit.items.length}</span></div>
    <div class="mbwrap big">${miniBoard(fen, g.me, { last: prev ? [prev.from, prev.to] : null })}</div>
    <div class="critq">Zug ${Math.floor(x.i / 2) + 1}, du spielst ${g.me === 'w' ? 'Weiß' : 'Schwarz'}${prev ? ` – dein Gegner zog ${esc(prev.san)}` : ''}. Musste man hier genau nachdenken?</div>`;
  if (!crit.ans) h += `<div class="row"><button class="primary" data-crit="critical">Ja, kritisch</button><button class="iconbtn" data-crit="routine">Nein, Routine</button></div>`;
  else {
    const right = crit.ans === x.kind, lbl = A.CLASSES[x.type] ? A.CLASSES[x.type].label : '';
    h += `<div class="critfb ${right ? 'ok' : 'bad'}"><b>${right ? '✓ Richtig' : '✗ Nicht ganz'}</b> – ${x.kind === 'critical'
      ? `kritisch: Nur <b>${esc(bestSan)}</b> hält die Stellung, der zweitbeste Zug ist ${(x.gap / 100).toFixed(1).replace('.', ',')} Bauern schlechter.`
      : 'Routine: Mehrere Züge sind praktisch gleich gut.'}</div>
      <div class="hint">In der Partie: ${esc(x.played)}${lbl ? ` (${esc(lbl)})` : ''}${x.spent != null ? ` nach ${fmtSec(x.spent)} Bedenkzeit` : ''}.</div>
      <div class="row"><button class="primary" id="critNext">${crit.k + 1 < crit.items.length ? 'Weiter' : 'Ergebnis'}</button></div>`;
  }
  el.innerHTML = h + `</div>`;
}
$('viewCrit').addEventListener('click', e => {
  const a = e.target.closest('[data-crit]');
  if (a && crit && !crit.ans) { crit.ans = a.dataset.crit; if (crit.ans === crit.items[crit.k].kind) crit.ok++; renderCrit(); return; }
  if (e.target.closest('#critNext')) {
    crit.k++; crit.ans = null;
    if (crit.k >= crit.items.length) { const l = LS.get('sa_crit', []); l.push({ t: Date.now(), n: crit.items.length, ok: crit.ok }); LS.set('sa_crit', l.slice(-100)); }
    renderCrit(); return;
  }
  if (e.target.closest('#critAgain')) { startCrit(); return; }
  if (e.target.closest('#critBack')) showView('home');
});
// ---------- opponent profile (public games from chess.com / Lichess) ----------
async function openOpponent(name, src) {
  $('oppTitle').textContent = name;
  $('oppBody').innerHTML = '<div class="hint">Lade öffentliche Partien …</div>';
  openModal('mOpp');
  const st = {}, games = [];
  try {
    for (let k = 0; k < 4 && games.length < 60 && !st.done; k++) games.push(...await (src === 'li' ? loadLichess(name, st) : loadChesscom(name, st)));
  } catch (e) { $('oppBody').innerHTML = `<div class="hint">${esc(errText(src === 'li' ? 'Lichess' : 'chess.com', e))}</div>`; return; }
  if ($('oppTitle').textContent !== name) return;
  $('oppBody').innerHTML = oppHtml(name, games.slice(0, 60));
}
function oppHtml(name, games) {
  if (!games.length) return '<div class="hint">Keine öffentlichen Partien gefunden.</div>';
  const n = games.length, sc = l => (l.length ? l.reduce((s, g) => s + (g.res === 'w' ? 1 : g.res === 'd' ? 0.5 : 0), 0) / l.length : 0);
  const w = games.filter(g => g.res === 'w').length, d = games.filter(g => g.res === 'd').length;
  const rating = {}; games.forEach(g => { if (g.myElo && rating[g.tc] == null) rating[g.tc] = g.myElo; });
  const tcs = {}; games.forEach(g => { tcs[g.tc] = (tcs[g.tc] || 0) + 1; });
  const openTable = white => {
    const by = new Map();
    games.filter(g => !!g.white === white && g.open).forEach(g => { const o = by.get(g.open) || []; o.push(g); by.set(g.open, o); });
    const top = [...by.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 4);
    return top.length ? top.map(([o, l]) => `<div class="orow"><span class="on">${esc(o)}</span><span class="oc">${l.length}×</span><span class="obar"><i style="width:${Math.round(sc(l) * 100)}%;background:${sc(l) >= 0.55 ? '#81b64c' : sc(l) >= 0.45 ? '#c9b458' : '#e06a5a'}"></i></span><span class="op">${Math.round(sc(l) * 100)}%</span></div>`).join('') : '<div class="hint" style="margin:0">Keine Daten.</div>';
  };
  // how he loses
  const losses = games.filter(g => g.res === 'l');
  const how = { time: 0, mate: 0, resign: 0 };
  losses.forEach(g => { const t = (pgnHeaders(g.pgn).Termination || '').toLowerCase(); if (/time|zeit/.test(t)) how.time++; else if (/checkmate/.test(t)) how.mate++; else if (/resign/.test(t)) how.resign++; });
  const meNames = [S.ccUser, S.liUser].filter(Boolean).map(x => x.toLowerCase());
  const h2h = games.filter(g => meNames.includes((g.op || '').toLowerCase()));
  const tips = [];
  const favW = games.filter(g => g.white && g.open), favB = games.filter(g => !g.white && g.open);
  const fav = l => { const c = {}; l.forEach(g => { c[g.open] = (c[g.open] || 0) + 1; }); const t = Object.entries(c).sort((a, b) => b[1] - a[1])[0]; return t && t[1] >= 3 ? t : null; };
  const fw = fav(favW), fb = fav(favB);
  if (fw) tips.push(`Mit Weiß spielt er am häufigsten ${esc(fw[0])} (${fw[1]} von ${favW.length} Partien).`);
  if (fb) tips.push(`Mit Schwarz kommt am häufigsten ${esc(fb[0])} (${fb[1]} von ${favB.length} Partien).`);
  if (losses.length >= 5 && how.time / losses.length >= 0.3) tips.push(`${Math.round(how.time / losses.length * 100)} % seiner Niederlagen sind auf Zeit – Tempo machen kann sich lohnen.`);
  if (losses.length >= 5 && how.mate / losses.length >= 0.4) tips.push(`${Math.round(how.mate / losses.length * 100)} % seiner Niederlagen enden mit Matt – Angriffe auf seinen König lohnen sich.`);
  return `<div class="hint" style="margin:0 0 8px">Aus seinen letzten ${n} öffentlichen Partien.</div>
    <div class="prow"><span class="pl">Bilanz</span><span class="pv">${w} S · ${d} R · ${n - w - d} N</span><span class="pb">${Math.round(sc(games) * 100)} % Punkte</span></div>
    <div class="prow"><span class="pl">Wertung</span><span class="pv">${Object.entries(rating).map(([k, v]) => `${TCL[k] || k} ${v}`).join(' · ') || '–'}</span><span class="pb"></span></div>
    <div class="prow"><span class="pl">Spielt meist</span><span class="pv">${Object.entries(tcs).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${TCL[k] || k} (${v})`).join(', ')}</span><span class="pb"></span></div>
    ${h2h.length ? `<div class="prow"><span class="pl">Gegen dich</span><span class="pv">${h2h.filter(g => g.res === 'l').length} S · ${h2h.filter(g => g.res === 'd').length} R · ${h2h.filter(g => g.res === 'w').length} N</span><span class="pb">aus deiner Sicht</span></div>` : ''}
    ${tips.length ? `<div class="istyle">${tips.join('<br>')}</div>` : ''}
    <h4 class="seth">Seine Eröffnungen mit Weiß</h4>${openTable(true)}
    <h4 class="seth">Seine Eröffnungen mit Schwarz</h4>${openTable(false)}
    <div class="hint">Prozent = seine erzielten Punkte. Daten öffentlich von ${games[0].src}.</div>`;
}
function startTraining(filter) {
  trainTasks = buildTasks();
  if (filter) trainTasks = trainTasks.filter(filter);
  if (!trainTasks.length) return;
  openTask(0);
}
function openTask(i) {
  trainIdx = i;
  const t = trainTasks[i];
  Engine.cancel('live');
  const start = t.pre ? t.pre.fen : t.fen;
  game = { headers: { White: t.h.White, Black: t.h.Black, WhiteElo: t.h.WhiteElo, BlackElo: t.h.BlackElo }, startFen: start, moves: [], free: true, trainer: true };
  positions = [start]; evals = []; cls = []; variation = null; selected = null; ply = 0;
  liveLines = null;
  flipped = t.color === 'b';
  trainArrow = null;
  trainSt = { tries: 0, done: false, shown: false, msg: '', step: 0, tip: false, busy: !!t.pre };
  closeModals();
  showView('board');
  document.body.classList.add('training'); document.body.classList.remove('traindone');
  renderBoardAndInfo();
  renderTrainCard();
  // first show the opponent's move that led to the task position
  if (t.pre) setTimeout(() => {
    if (!game || !game.trainer || trainTasks[trainIdx] !== t) return;
    trainerApply(t.pre.uci);
    trainSt.busy = false;
    renderBoardAndInfo(); renderTrainCard();
  }, 450);
}
function renderTrainCard() {
  const t = trainTasks[trainIdx], el = $('trainCard');
  if (!t) return;
  const info = A.CLASSES[t.type];
  const opp = t.color === 'w' ? t.h.Black : t.h.White;
  const side = t.color === 'w' ? 'Weiß' : 'Schwarz';
  const nOwn = (taskLine(t).length + 1) >> 1;
  let status = '';
  if (trainSt.done) status = `<div class="tstat ok">✓ ${esc(trainSt.msg)}</div>${t.why ? `<div class="fbwhy">${esc(t.why)}</div>` : ''}`;
  else if (trainSt.msg) status = `<div class="tstat ${trainSt.good ? 'ok' : 'no'}">${esc(trainSt.msg)}</div>`;
  if (!trainSt.done && trainSt.tip && t.mo) status += `<div class="fbwhy">Tipp: ${esc(t.mo)}</div>`;
  el.classList.toggle('solved', !!trainSt.done && !trainSt.shown);
  el.classList.toggle('helped', !!trainSt.done && !!trainSt.shown);
  if (trainSt.done) {
    // clearly marked result: big banner instead of the task text
    const ok = !trainSt.shown;
    el.innerHTML = `<div class="meta"><span>Aufgabe ${trainIdx + 1} von ${trainTasks.length}</span><span>${t.gt ? timeAgo(t.gt) : ''}</span></div>
      <div class="tsolved"><div class="tsico">${ok ? '✓' : '!'}</div><div><div class="tst">${ok ? 'Aufgabe gelöst!' : 'Mit Lösungshilfe geschafft'}</div><div class="tss">${esc(ok ? trainSt.msg.replace(/^Richtig!\s*/, '') : 'Diese Aufgabe bleibt in deiner Liste, damit du sie später nochmal allein lösen kannst.')}</div></div></div>
      ${t.why ? `<div class="fbwhy">${esc(t.why)}</div>` : ''}
      <div class="row"><button class="primary" id="bTrNext">${trainIdx + 1 < trainTasks.length ? 'Nächste Aufgabe ›' : 'Fertig'}</button></div>`;
    return;
  }
  el.innerHTML = `<div class="meta"><span>Aufgabe ${trainIdx + 1} von ${trainTasks.length}${nOwn > 1 ? ` · Zug ${Math.min(Math.floor(trainSt.step / 2) + 1, nOwn)}/${nOwn}` : ''}</span><span>${t.gt ? timeAgo(t.gt) : ''}</span></div>
    <div class="fb">${badge(t.type)}<div><div class="t">${nOwn > 1 ? `Finde die beste Fortsetzung für ${side} (${nOwn} Züge)` : `Finde den besten Zug für ${side}`}</div><div class="s">Gegen ${esc(opp || '?')} hast du hier <b style="color:#fff">${esc(t.played)}</b> gespielt – ${info.label.toLowerCase() === 'verpasst' ? 'eine verpasste Chance' : info.label === 'Patzer' ? 'ein Patzer' : 'ein Fehler'}.</div></div></div>
    ${status}
    <div class="row">${trainSt.done ? '' : `${t.mo && !trainSt.tip ? '<button class="iconbtn" id="bTrTip">Tipp</button>' : ''}<button class="iconbtn" id="bTrHint">Lösung zeigen</button>`}<button class="${trainSt.done ? 'primary' : 'iconbtn'}" id="bTrNext">${trainIdx + 1 < trainTasks.length ? 'Nächste Aufgabe ›' : 'Fertig'}</button></div>`;
}
$('trainCard').onclick = e => {
  if (e.target.closest('#bTrNext')) {
    if (trainIdx + 1 < trainTasks.length) openTask(trainIdx + 1); else showView('home');
    return;
  }
  if (e.target.closest('#bTrTip')) { trainSt.tip = true; renderTrainCard(); return; }
  if (e.target.closest('#bTrHint')) {
    const t = trainTasks[trainIdx];
    if (trainSt.busy) return;
    trainSt.shown = true; trainArrow = taskLine(t)[trainSt.step] || t.best;
    trainSt.msg = 'Der blaue Pfeil zeigt den besten Zug – spiel ihn nach.'; trainSt.good = false;
    renderArrows(); renderTrainCard();
  }
};
function trainerApply(u) {
  const fen = curFen(), p = C.parseFen(fen), m = C.findMove(p, u);
  if (!m) return;
  const s = C.san(p, m);
  animMove({ from: m.from, to: m.to, san: s });
  const np = C.make(p, m);
  Sound.forMove({ san: s }, C.toFen(np));
  const mv = { san: s, uci: u, from: m.from, to: m.to, piece: m.piece, captured: m.captured, promo: m.promo || null, fenBefore: fen, fenAfter: C.toFen(np) };
  game.moves.push(mv);
  positions.push(C.toFen(np)); ply = positions.length - 1;
  return mv;
}
const taskLine = t => (t.line && t.line.length ? t.line : [t.best]);
function trainerMove(m) {
  const t = trainTasks[trainIdx];
  if (!t || trainSt.done || trainSt.busy) return;
  // moves only from the current task position; while browsing back, a move attempt jumps back to it
  if (ply !== positions.length - 1) { goto(positions.length - 1); return; }
  const u = C.uci(m), line = taskLine(t), step = trainSt.step;
  const p = C.parseFen(curFen()), san = C.san(p, m);
  const mates = C.status(C.make(p, m)) === 'mate';
  const isAlt = step === 0 && t.alt && u === t.alt && u !== line[0];
  if (u === line[step] || isAlt || mates) {
    trainArrow = null;
    trainerApply(u);
    trainSt.step = step + 1;
    const finished = mates || isAlt || trainSt.step >= line.length;
    if (finished) {
      trainSt.done = true;
      trainSt.msg = line.length > 1 && !isAlt ? `Richtig! ${mates ? 'Schachmatt.' : 'Alle Züge gefunden.'}` : `Richtig! ${san} ${isAlt ? 'ist genauso gut' : 'ist der beste Zug'}.`;
      if (!trainSt.shown) { const pr = trainProg(); pr[t.id] = { ok: true, tries: trainSt.tries + 1 }; LS.set('sa_train', pr); }
      renderBoardAndInfo(); renderTrainCard(); flashSolved();
      // single-move tasks: show the opponent's answer afterwards
      const reply = line.length === 1 && !isAlt && !mates && t.pv[1];
      if (reply) {
        trainSt.busy = true;
        setTimeout(() => {
          if (!(game && game.trainer && trainTasks[trainIdx] === t)) return;
          trainerApply(reply); trainSt.busy = false; continueFromTask();
        }, 700);
      } else continueFromTask();
    } else {
      // opponent answers with the engine move, then it's the player's turn again
      trainSt.msg = `Richtig, ${san}! Wie geht es weiter?`; trainSt.good = true;
      trainSt.busy = true;
      renderBoardAndInfo(); renderTrainCard();
      setTimeout(() => {
        if (!game || !game.trainer || trainTasks[trainIdx] !== t) return;
        trainerApply(line[trainSt.step]);
        trainSt.step++;
        trainSt.busy = false;
        renderBoardAndInfo(); renderTrainCard();
      }, 650);
    }
  } else if (step === 0 && t.bestCp != null && !trainSt.shown) {
    // a different first move can be just as good: let the engine judge it
    trainSt.busy = true; trainSt.msg = `${san} wird geprüft …`; trainSt.good = true; trainSt.moveAt = Date.now();
    const mv = trainerApply(u);
    renderBoard(); renderTrainCard();
    checkTrainMove(t, mv.fenAfter).then(res => {
      if (!game || !game.trainer || trainTasks[trainIdx] !== t) return;
      trainSt.busy = false;
      if (res.ok) {
        trainSt.done = true; trainSt.step = line.length;
        trainSt.msg = `Richtig! ${san} ist genauso gut.`;
        const pr = trainProg(); pr[t.id] = { ok: true, tries: trainSt.tries + 1 }; LS.set('sa_train', pr);
        renderBoardAndInfo(); renderTrainCard(); flashSolved(); continueFromTask();
      } else wrongTrainMove(t, san, mv, true, null, res.line);
    });
  } else {
    trainSt.moveAt = Date.now();
    wrongTrainMove(t, san, null, false, u);
  }
}
function flashSolved() {
  if (trainSt.shown) return;
  const bw = $('boardwrap'); bw.classList.remove('solvedflash'); void bw.offsetWidth; bw.classList.add('solvedflash');
  const tries = trainSt.tries;
  if (!/Versuch/.test(trainSt.msg)) trainSt.msg += tries ? ` (im ${tries + 1}. Versuch)` : ' Im ersten Versuch!';
  renderTrainCard();
  setTimeout(() => $('trainCard').scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 150);
}
// Engine check: does the player's move keep (almost) the evaluation of the best move?
async function checkTrainMove(t, fenAfter) {
  try {
    await Engine.init();
    const prof = STRENGTH[S.strength] || STRENGTH.std;
    const r = await Engine.search({ fen: fenAfter, depth: prof.depth, movetime: 350, multipv: 1, kind: 'train' });
    if (!r || !r.lines.length) return { ok: false };
    const line = r.lines[0];
    const sg = t.color === 'w' ? 1 : -1, cp = Math.max(-100000, Math.min(100000, sg * line.cpw));
    if (t.bestCp > 90000) return { ok: cp > 90000, line };               // mate tasks: the move must keep a forced mate
    return { ok: cp >= t.bestCp - 60 || (t.bestCp > 800 && cp > 800 && cp >= t.bestCp - 250), line };
  } catch (e) { return { ok: false }; }
}
const wait = ms => new Promise(r => setTimeout(r, ms));
const PIECE_ACC = { p: 'deinen Bauern', n: 'deinen Springer', b: 'deinen Läufer', r: 'deinen Turm', q: 'deine Dame', k: 'deinen König' };
// Wrong move: show it, let the opponent answer with the engine's best reply, pause, then take both back.
async function wrongTrainMove(t, san, shown, already, u, line) {
  trainSt.tries++; trainSt.good = false; trainSt.busy = true;
  const mv = already ? shown : trainerApply(u);
  const t0 = trainSt.moveAt || Date.now();
  const alive = () => game && game.trainer && trainTasks[trainIdx] === t;
  trainSt.msg = `${san} ist nicht der beste Zug …`;
  renderBoard(); renderTrainCard();
  if (!mv) { trainSt.busy = false; return; }
  let reply = null, text = '';
  try {
    if (!line) {
      await Engine.init();
      const r = await Engine.search({ fen: mv.fenAfter, depth: 16, movetime: 200, multipv: 1, kind: 'train' });
      line = r && r.lines[0];
    }
    const ru = line && line.pv && line.pv[0];
    if (ru && alive()) {
      const p = C.parseFen(mv.fenAfter), rm = C.legal(p).find(x => C.uci(x) === ru);
      if (rm) {
        const rs = C.san(p, rm), after = C.make(p, rm);
        let mo = { kind: null };
        try { mo = Explain.lineMotif(mv.fenAfter, line); } catch (e) { /* ignore */ }
        if (C.status(after) === 'mate') text = `${rs} – Schachmatt!`;
        else if (mo.kind === 'mate') text = `${rs} – danach setzt der Gegner in ${mo.n} Zügen matt.`;
        else if (mo.kind === 'fork') text = `${rs} – eine Gabel!`;
        else if (rm.captured) text = `${rs} schlägt ${PIECE_ACC[rm.captured.toLowerCase()]}.`;
        else text = `Der Gegner antwortet ${rs}.`;
        reply = ru;
      }
    }
  } catch (e) { /* ignore */ }
  if (!alive()) return;
  await wait(Math.max(0, (reply ? 230 : 450) - (Date.now() - t0)));
  if (!alive()) return;
  let rmv = null;
  if (reply) {
    rmv = trainerApply(reply);
    trainSt.msg = `${san}? ${text}`;
    renderBoard(); renderTrainCard();
    await wait(1000);
    if (!alive()) return;
    game.moves.pop(); positions.pop(); ply = positions.length - 1;
    animMove(rmv, true); renderBoard();
    await wait(250);
    if (!alive()) return;
  }
  game.moves.pop(); positions.pop(); ply = positions.length - 1;
  animMove(mv, true); renderBoard();
  trainSt.msg = `${reply ? `${san}? ${text} ` : `${san} ist nicht der beste Zug. `}Versuch es nochmal.`;
  trainSt.busy = false;
  renderTrainCard();
}

// After a solved task: keep playing from here like an analysis variation (every move gets a feedback symbol).
function continueFromTask() {
  const g0 = game;
  game = { headers: g0.headers, startFen: g0.startFen, moves: g0.moves.slice(), free: false, trainer: false, sandbox: true };
  evals = []; cls = []; variation = null; selected = null; trainArrow = null; ply = positions.length - 1;
  document.body.classList.remove('training');
  document.body.classList.add('traindone'); // task card (solved + „Nächste Aufgabe“) stays visible
  renderBoardAndInfo(); renderTrainCard();
}

function renderHomeExtras() { renderTiles(); renderTrend(); renderInsightCard(); renderTrainHome(); renderOpenings(); }

// ---------- views: start screen <-> board ----------
let view = 'home';
function showView(v) {
  view = v;
  document.body.dataset.view = v;
  $('viewHome').style.display = v === 'home' ? '' : 'none';
  $('viewBoard').style.display = v === 'board' ? '' : 'none';
  $('viewReview').style.display = v === 'review' ? '' : 'none';
  $('viewInsights').style.display = v === 'insights' ? '' : 'none';
  $('viewCrit').style.display = v === 'crit' ? '' : 'none';
  if (v === 'insights') renderInsights();
  $('btnHome').style.display = v !== 'home' ? '' : 'none';
  $('bFlip').style.display = v === 'board' ? '' : 'none';
  $('btnReview').style.display = v === 'board' && game && !game.free && cls.some(Boolean) && !analyzing ? '' : 'none';
  if (v !== 'board' || !(game && game.trainer)) { document.body.classList.remove('training'); trainArrow = null; }
  if (v !== 'board') document.body.classList.remove('traindone');
  if (v === 'review') renderReview();
  if (v === 'home') {
    Engine.cancel('live');
    renderHomeExtras();
    renderAccList();
    if (Date.now() - lastRatings > 10 * 60000) fetchRatings();
    setTimeout(enrichStored, 400);
    if (Date.now() - lastFetch > 60000) loadAccountGames(false);
  }
  window.scrollTo(0, 0);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && view === 'home') { renderAccList(); if (Date.now() - lastFetch > 60000) loadAccountGames(false); if (Date.now() - lastRatings > 10 * 60000) fetchRatings(); }
});

// ---------- boot ----------
async function boot() {
  renderAccInfo();
  showView('home');
  await Store.init();
  renderHomeExtras(); renderAccList(); renderArchiveInfo();
  setTimeout(enrichStored, 400);
}
boot();
Engine.init().catch(() => {});

})();
