// Opening book, permanent game archive (IndexedDB) and loading a game.
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py.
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
  return { v: 12, aw: A.accuracy(wl), ab: A.accuracy(bl), me, tr };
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
  let bad = '';
  try {
    const e1 = ev[i + 1], l1 = e1 && !e1.terminal && e1.lines[0];
    const drop = Math.min(3000, sg * ls[0].cpw) - Math.max(-3000, sg * (l1 ? l1.cpw : ls[0].cpw));
    bad = Explain.playedText(pos[i + 1], l1, g.moves[i].to, drop >= 150, c.type);
  } catch (e) { /* ignore */ }
  const alt = ls[1] && ls[1].pv && ls[1].pv[0] && wp(ls[0]) - wp(ls[1]) < 4 ? ls[1].pv[0] : null;
  const pre = prev ? { fen: pos[i - 1], uci: prev.uci } : null;
  return { ply: i, fen: pos[i], best: c.bestUci, alt, played: g.moves[i].san, type: c.type, pv: ls[0].pv.slice(0, 3), line, mo: kind, why, bad, pre, bestCp: clampCp(sg * ls[0].cpw) };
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
    // all own moves until the material is really won and kept (e.g. check, forced reply, capture; max. 4 own moves)
    for (let k = 1; k <= Math.min(7, pv.length); k += 2) {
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
  saveRecord(game, positions, evals, cls, game.depth);
}
// Store one game (also used by the background analysis, which passes the game's own time as date).
function saveRecord(g, pos, ev, cl, depth, date) {
  const prev = gamesCache.find(x => x.id === g.id);
  const slim = ev.map(e => e && { t: e.terminal || 0, l: e.lines.map(l => ({ c: l.cpw, m: l.mate == null ? null : l.mate, p: l.pv.slice(0, 10), d: l.depth })) });
  const complete = ev.length === pos.length && ev.every(Boolean);
  // an unfinished analysis never wipes what we already know about this game (stats, tasks, profile)
  const entry = Object.assign({}, prev, { id: g.id, pgn: g.pgn, h: g.headers, date: date || Date.now(), depth, hid: false });
  if (complete) {
    entry.ev = slim;
    if (cl.length) { entry.st = gameStats(g, pos, ev, cl); entry.pf = buildProfile(g, pos, ev, cl, depth); }
  } else if (!entry.ev) entry.ev = null;
  gamesCache = gamesCache.filter(x => x.id !== g.id);
  gamesCache.unshift(entry);
  if (date) sortGames();
  Sync.touchGame(entry); // account sync (app/07b-sync.js): marks the change time and queues the upload
  Store.put(entry);
  // keep raw engine data only for the newest games; older ones keep stats + profile
  let n = 0;
  for (const x of gamesCache) if (x.ev && ++n > EV_KEEP[Store.mode]) { x.ev = null; if (Store.mode === 'idb') Store.put(x); }
  if (Store.mode === 'idb') while (gamesCache.length > REC_KEEP.idb) Store.del(gamesCache.pop().id);
  if (Store.mode === 'ls') Store.saveLs();
}
// Remove from „Gespeicherte Analysen“: raw engine data goes, statistics, tasks and profile stay.
function hideGame(g) { g.hid = true; g.ev = null; Sync.touchGame(g); return Store.put(g); }
async function wipeArchive() { gamesCache = []; await Store.clear(); localStorage.removeItem('sa_train'); try { await Sync.wipe(); } catch (e) { console.warn('sync wipe', e); } }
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
  selfShowId = null;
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
