// Game analysis, formatting, board/move-list rendering, feedback for own variation moves.
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py.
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
  if (game && (game.trainer || (game.play && !game.play.done))) return; // no engine help while solving / playing a drill
  if (botView() && (game.bot.busy || !(shows('evalbar') || shows('arrow') || shows('lines')))) return; // the bot needs the engine itself
  const fen = curFen();
  liveFen = fen;
  liveLines = null; liveDepth = 0;
  const c = liveCache.get(fen);
  if (c) { liveLines = c.lines; liveDepth = c.depth; renderEvalBar(); } // cached/known value shows at once
  if (inGamePos() && game && !game.free && !game.sandbox) return; // game positions: precomputed analysis only (not after a solved task)
  const p = C.parseFen(fen);
  if (C.status(p) === 'mate' || C.status(p) === 'stalemate') return;
  if (c && c.depth >= S.liveDepth && c.lines.length >= S.lines) return;
  liveTimer = setTimeout(async () => {
    try { await Engine.init(); } catch (e) { return; }
    if (liveFen !== fen) return;
    const r = await Engine.search({
      fen, depth: S.liveDepth, multipv: S.lines, kind: 'live', front: true,
      onInfo: (lines, d) => { if (liveFen === fen && lines && lines[0]) { liveLines = lines; liveDepth = d; renderEngineLines(); renderEvalBar(); renderArrows(); } },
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
  // play drills: the value of the engine's last search (start: value from the game analysis)
  if (game && game.play && !game.play.done) return { lines: [game.play.line || { cpw: (game.play.me === 'w' ? 1 : -1) * game.play.start, pv: [] }] };
  // game against a bot without live values (bot is thinking): value of the last rated position
  if (botView() && !liveLines && inGamePos()) {
    for (let i = gamePly(); i >= 0; i--) { const e = posEval(i); if (e) return { lines: [{ cpw: e.lines[0].cpw, mate: e.lines[0].mate, pv: [] }], terminal: e.terminal }; }
    return null;
  }
  const fe = game && game.free && inGamePos() ? posEval(gamePly()) : null;
  if (fe && fe.terminal) return { lines: fe.lines, terminal: fe.terminal };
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
// instant feedback on a move in tasks/drills (own drawing): ok = green check, bad = red cross, wait = grey dots while the engine checks
const FB_DOTS = '<svg viewBox="0 0 24 24" width="66%" height="66%" aria-hidden="true"><circle cx="6" cy="12" r="2.2" fill="#fff"/><circle cx="12" cy="12" r="2.2" fill="#fff"/><circle cx="18" cy="12" r="2.2" fill="#fff"/></svg>';
function fbBadge(kind) {
  const sym = kind === 'ok' ? A.CLASSES.good.sym : kind === 'bad' ? A.CLASSES.miss.sym : FB_DOTS;
  const col = kind === 'ok' ? '#6fa83f' : kind === 'bad' ? '#e0533f' : '#8a8780';
  return `<span class="badge fbk ${kind}" style="background-color:${col}">${sym}</span>`;
}
function badge(type, extra = '') {
  const c = A.CLASSES[type];
  if (!c) return '';
  return `<span class="badge ${extra}" style="background-color:${c.color}" title="${c.label}">${c.sym}</span>`;
}

// ---------- rendering ----------
const boardEl = $('board');
function renderBoard() {
  if (drag && drag.moved) { drag.dirty = true; return; } // rebuilt after the drop
  const fen = curFen();
  const p = C.parseFen(fen);
  const boardImg = S.theme === 'image' ? LS.get('sa_board_img', null) : null;
  const [light, dark] = S.theme === 'custom' ? [S.boardLight, S.boardDark] : boardImg ? ['rgba(255,255,255,.9)', 'rgba(0,0,0,.55)'] : (THEMES[S.theme] || THEMES.green);
  boardEl.className = 'board' + (boardImg ? ' img' : ' pat-' + (S.pattern || 'none'));
  boardEl.style.backgroundImage = boardImg ? `url('${boardImg}')` : '';
  const lm = lastMove();
  // training: the game move shown at the start of a task carries its classification (colour + symbol)
  const lmCls = game && game.trainer && trainSt && trainSt.demo ? { type: trainTasks[trainIdx].type }
    : inGamePos() ? (gamePly() > 0 && game ? moveCls(gamePly() - 1) : null) : varCls();
  const rated = botView() && inGamePos() && gamePly() > 0 ? botRated(gamePly() - 1) : shows('badges');
  const mine = botOwnBadge(lm); // game against a bot: the own move keeps its symbol after the bot's answer
  const lmColor = lmCls && rated ? hexA(A.CLASSES[lmCls.type].color, 0.5) : 'rgba(255,255,51,.5)';
  const targets = selected != null ? C.legal(p).filter(m => m.from === selected) : [];
  const kingInCheck = C.inCheck(p) ? p.b.indexOf(p.turn === 'w' ? 'K' : 'k') : -1;
  // task feedback (✓/✗) on the player's move: visible on that position and right after the opponent's answer
  const tf = trainSt && trainSt.fb && game && (game.trainer || game.sandbox) ? trainSt.fb : null;
  const fbSq = tf && (ply === tf.ply || (ply === tf.ply + 1 && !(lm && lm.to === tf.sq))) ? tf.sq : -1;
  let h = '';
  for (let vi = 0; vi < 64; vi++) {
    const s = flipped ? 63 - vi : vi;
    const r = s >> 3, f = s & 7;
    const isLight = (r + f) % 2 === 0;
    let inner = '';
    if (lm && (s === lm.from || s === lm.to)) inner += `<div class="hl${game && game.trainer && trainSt && trainSt.demo ? '' : ' lm'}" style="background:${lmColor}"></div>`;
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
    if (fbSq === s) inner += fbBadge(trainSt.fb.kind);
    else if (rated && lmCls && lm && s === lm.to) inner += badge(lmCls.type);
    else if (mine && s === mine.to) inner += badge(mine.cls.type);
    h += `<div class="sq ${isLight ? 'l' : 'd'}" data-s="${s}"${boardImg ? '' : ` style="background-color:${isLight ? light : dark}"`}>${inner}</div>`;
  }
  boardEl.innerHTML = h;
  runAnim();
  renderArrows();
}
// re-render for background updates (badges of variation moves): never interrupts a slide animation or a drag
let boardSoonT = null;
function renderBoardSoon() {
  clearTimeout(boardSoonT);
  const wait = Math.max(0, animEnd - performance.now());
  boardSoonT = setTimeout(() => { if (drag) { drag.dirty = true; return; } renderBoard(); }, wait);
}
function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}
function sqXY(s, flip = flipped) {
  let x = (s & 7) + 0.5, y = (s >> 3) + 0.5;
  if (flip) { x = 8 - x; y = 8 - y; }
  return [x, y];
}
function arrowSvg(from, to, color, flip = flipped) {
  const [x1, y1] = sqXY(from, flip), [x2, y2] = sqXY(to, flip);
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
  // task finished: in the task position the best move is shown as a green arrow
  const tt = document.body.classList.contains('traindone') && trainTasks[trainIdx];
  if (tt && !trainArrow && curFen() === tt.fen) h += arrowSvg(C.sqIdx(tt.best.slice(0, 2)), C.sqIdx(tt.best.slice(2, 4)), 'rgba(129,182,76,.85)');
  else if (trainArrow) h += arrowSvg(C.sqIdx(trainArrow.slice(0, 2)), C.sqIdx(trainArrow.slice(2, 4)), 'rgba(70,140,230,.85)');
  else if (game && shows('arrow') && !game.trainer && !(game.play && !game.play.done)) {
    const cl = currentLines();
    const u = cl && cl.lines[0] && cl.lines[0].pv[0];
    if (u) h += arrowSvg(C.sqIdx(u.slice(0, 2)), C.sqIdx(u.slice(2, 4)), 'rgba(129,182,76,.82)');
  }
  svg.innerHTML = h;
}
function renderEvalBar() {
  const bar = $('evalbar');
  bar.style.display = shows('evalbar') ? '' : 'none';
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
  el.textContent = cl ? txt.replace(/^-/, '') : '';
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
    return `<span class="av ${color}">${color === 'w' ? '♔' : '♚'}</span><span class="pinfo"><span class="pname"><span class="pn">${esc(name || (color === 'w' ? 'Weiß' : 'Schwarz'))}</span>${elo && elo !== '?' ? `<span class="elo">(${esc(elo)})</span>` : ''}${botOn() && game.bot.busy && color !== game.bot.me ? '<span class="elo">überlegt …</span>' : ''}</span>${matHtml(color)}</span>${ck ? `<span class="clk">${esc(ck)}</span>` : ''}`;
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
  const nLines = boardFitOn() ? Math.max(1, boardLinesN) : Math.max(S.lines, 1);
  el.style.minHeight = (game ? nLines * (boardFitOn() && !document.body.classList.contains('desk') ? 26 : 32) : 0) + 'px';
  $('engMeta').classList.toggle('fail', Engine.status === 'failed');
  if (!game) { el.innerHTML = ''; return; }
  const cl = currentLines();
  const fen = curFen();
  if (Engine.status !== 'failed') {
    $('engMeta').innerHTML = cl && cl.depth !== undefined ? `<span>Stockfish 19 Lite · Tiefe ${cl.depth || '–'}</span><span>${cl.live && liveDepth < S.liveDepth && Engine.current ? 'rechnet …' : ''}</span>` : `<span>${Engine.status === 'loading' ? 'Stockfish 19 wird geladen …' : 'Rechnet …'}</span>`;
  }
  if (botView()) { el.innerHTML = ''; renderBotInfo(); return; } // own compact display
  if (!cl) { el.innerHTML = ''; return; }
  if (cl.terminal) { el.innerHTML = `<div class="line"><span class="sc ${cl.lines[0].cpw < 0 ? 'neg' : ''}">${fmtScore(cl.lines[0], cl.terminal)}</span><span class="pv">${cl.terminal === 'mate' ? 'Schachmatt' : 'Remis'}</span></div>`; return; }
  el.innerHTML = cl.lines.slice(0, nLines).map((L, k) => {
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
// Free analysis board: the moves are rated one by one in the background and carry their rating themselves
// (m.raw = classification, m.cls = with theory moves applied, m.e0/m.ev = evaluation before/after).
const moveCls = i => (game.free ? (game.moves[i] && game.moves[i].cls) || null : cls[i]);
function posEval(i) {
  if (!game.free) return evals[i];
  const a = game.moves[i - 1], b = game.moves[i];
  return (a && a.ev) || (b && b.e0) || varEv.get(positions[i]) || null;
}
let freeBusy = false;
async function classifyFree() {
  if (freeBusy) return;
  freeBusy = true;
  try {
    for (;;) {
      const g = game;
      if (!g || !g.free || g.trainer || g.play || view !== 'board') break;
      const i = g.moves.findIndex(m => m.raw === undefined);
      if (i < 0) break;
      const m = g.moves[i], fens = positions.slice(0, i + 2);
      const e0 = (i && g.moves[i - 1].ev) || await evalFen(fens[i]);
      const e1 = e0 ? await evalFen(fens[i + 1]) : null;
      if (game !== g || g.moves[i] !== m) continue; // move taken back or replaced meanwhile
      const evs = []; evs[i] = e0; evs[i + 1] = e1;
      const ms = g.moves.slice(0, i + 1), pseudo = { headers: g.headers, startFen: g.startFen, moves: ms };
      m.raw = e0 && e1 ? A.classify(pseudo, fens, evs, i, i ? g.moves[i - 1].raw : undefined) : null;
      m.e0 = e0; m.ev = e1;
      const cl = ms.map(x => x.raw || null), all = [ms[0].e0, ...ms.map(x => x.ev)];
      if (all.every(Boolean)) applyBookTo(pseudo, fens, all, cl);
      ms.forEach((x, k) => { x.cls = cl[k]; });
      renderBoardSoon(); renderFeedback(); renderMoves(); renderMvStrip(); renderEvalBar();
    }
  } finally { freeBusy = false; }
}
async function classifyVariation() {
  if (varBusy) return;
  varBusy = true;
  try {
    for (;;) {
      const v = variation;
      if (!v || !game || game.trainer || game.play) break;
      const k = v.moves.findIndex(m => m.cls === undefined);
      if (k < 0) break;
      const mv = v.moves[k], b = v.base;
      const fens = [...positions.slice(0, b + 1), ...v.fens];
      const e0 = k === 0 && evals[b] ? evals[b] : await evalFen(fens[b + k]);
      const e1 = e0 ? await evalFen(fens[b + k + 1]) : null;
      if (variation !== v || v.moves[k] !== mv) continue; // line changed meanwhile
      const evs = []; evs[b + k] = e0; evs[b + k + 1] = e1;
      const prev = k === 0 ? (b ? moveCls(b - 1) : undefined) : v.moves[k - 1].cls;
      const pseudo = { headers: game.headers, moves: [...game.moves.slice(0, b), ...v.moves] };
      mv.cls = e0 && e1 ? A.classify(pseudo, fens, evs, b + k, prev) : null;
      mv.ev = e1; mv.e0 = e0;
      renderBoardSoon(); renderFeedback(); renderVarbar();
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
  if (botView()) { card.style.display = 'none'; renderBotInfo(); return; }
  if (game && !game.trainer && !game.play && !inGamePos()) { renderVarFeedback(card); return; }
  const p = gamePly();
  if (!game || game.trainer || game.play || !inGamePos() || p === 0) {
    if (game && !game.free && p === 0 && inGamePos()) {
      card.style.display = '';
      const h = game.headers;
      card.innerHTML = `<div class="fb"><div><div class="t">${esc(h.White || 'Weiß')} – ${esc(h.Black || 'Schwarz')}</div><div class="s">${esc([h.Event, h.Date && h.Date.replace(/\./g, '.'), ].filter(x => x && x !== '?' && x !== '????.??.??').join(' · '))}${resultText(h, positions[positions.length - 1]) ? '<br>' + esc(resultText(h, positions[positions.length - 1])) : ''}${openingName() ? '<br>Eröffnung: ' + esc(openingName()) : ''}</div></div></div>`;
    } else card.style.display = 'none';
    return;
  }
  card.style.display = '';
  const m = game.moves[p - 1], c = moveCls(p - 1);
  const num = Math.floor((p - 1) / 2) + 1, white = C.parseFen(positions[p - 1]).turn === 'w';
  const label = `${num}${white ? '.' : '…'} ${m.san}`;
  if (!c) { card.innerHTML = `<div class="fb"><div><div class="t">${esc(label)}</div><div class="s">${analyzing ? 'Wird analysiert …' : game.free && m.raw === undefined ? 'Zug wird bewertet …' : ''}</div></div></div>`; return; }
  const info = A.CLASSES[c.type];
  const e0 = posEval(p - 1), e1 = posEval(p);
  const sc = e1 ? fmtScore(e1.lines[0], e1.terminal) : '';
  let sub = '';
  if (c.type === 'book') sub = esc(openingName(p) || 'Bekannte Eröffnungstheorie');
  else if (!c.isBest && c.bestUci && c.bestUci !== m.uci && c.type !== 'forced') {
    const bs = pvToSan(positions[p - 1], [c.bestUci], 1)[0] || '';
    sub = `<span>Bester Zug war <b style="color:#fff">${esc(bs.replace(/^\d+(\.|…)+ ?/, ''))}</b></span> <button class="linkbtn" id="bShowBest">Ansehen →</button>`;
  }
  const why = c.type === 'book' ? '' : moveWhy(positions[p - 1], m.uci, c, e0, e1);
  let cause = null;
  if (c.loss >= 0.02 && e0 && e1) {
    try {
      const l0 = e0.lines[0], r0 = e1.lines[0];
      cause = Insights.causeOf({ fen: positions[p - 1], fenAfter: positions[p], type: c.type, best: l0 && { pv: l0.pv || [], mate: l0.mate }, ref: r0 && { pv: r0.pv || [], mate: r0.mate } });
    } catch (e) { cause = null; }
  }
  card.innerHTML = `<div class="fb">${badge(c.type)}<div style="min-width:0"><div class="t" style="color:${info.color}">${esc(m.san)} ${info.phrase}</div>${sub ? `<div class="s">${sub}</div>` : ''}${why || cause ? `<div class="fbwhy">${cause ? `<i>Ursache: ${esc(Insights.CAUSES[cause.cause].label)}${why ? ' · ' : ''}</i>` : ''}${esc(why)}</div>` : ''}</div>${sc ? `<span class="ev ${e1.lines[0].cpw < 0 ? 'neg' : ''}">${sc}</span>` : ''}</div>`;
  const b = $('bShowBest');
  if (b) b.onclick = () => {
    const ev0 = posEval(p - 1);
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
  cls.forEach((c, i) => { if (c && !c.forced) (C.parseFen(positions[i]).turn === 'w' ? wl : bl).push(c); });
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
    const m = game.moves[i], c = moveCls(i);
    return `<div class="mv ${curPly === i + 1 ? 'cur' : ''}" data-ply="${i + 1}">${c ? badge(c.type) : ''}${esc(m.san)}</div>`;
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
    const bd = m.cls && shows('badges') ? badge(m.cls.type, 'vb') : '';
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
// ---------- analysis board without page scrolling ----------
// Everything on one screen: players, board, feedback + engine lines, move strip, controls. The board only gives way as much as
// needed; its size depends on the screen only, so it never moves while browsing.
let boardLinesN = 3;
const boardFitOn = () => !!(game && view === 'board' && !game.trainer && !game.play && !game.sandbox && !botView());
function syncBoardFit() {
  const on = boardFitOn(), b = document.body;
  if (b.classList.contains('boardfit') !== on) b.classList.toggle('boardfit', on);
  b.classList.toggle('hasvar', on && !!variation);
  $('bBot').style.display = on && game.free ? '' : 'none';
  $('bBot').disabled = on && !!C.status(C.parseFen(curFen()));
  document.querySelector('#viewBoard .controls').classList.toggle('bot', on && !!game.free);
  if (on) fitBoard(); else if (!botView() || view !== 'board') { $('viewBoard').style.height = ''; $('boardrow').style.maxWidth = ''; $('pTop').style.marginTop = ''; b.classList.remove('nolines'); }
}
function fitBoard() {
  const vb = $('viewBoard'), row = $('boardrow'), top = $('pTop'), b = document.body;
  row.style.maxWidth = ''; top.style.marginTop = '';
  const y0 = vb.getBoundingClientRect().top + (scrollLockY != null ? scrollLockY : window.scrollY);
  const H = Math.floor(window.innerHeight - y0 - Math.max(8, safeBottom() - 5));
  vb.style.height = H + 'px';
  const want = Math.max(1, S.lines), FB = 92 + 6;
  const rest = H - top.offsetHeight - $('pBot').offsetHeight - 44 - 46;
  if (b.classList.contains('desk')) boardLinesN = want;
  else if (b.classList.contains('land')) boardLinesN = Math.max(0, Math.min(want, Math.floor((rest - FB) / 26)));
  else {
    const bar = S.evalbar ? 28 : 0, W = vb.clientWidth - bar;
    boardLinesN = Math.max(0, Math.min(want, Math.floor((rest - W * .86 - FB) / 26)));
    const size = Math.max(160, Math.min(W, rest - FB - boardLinesN * 26));
    row.style.maxWidth = size + bar + 'px';
    top.style.marginTop = Math.max(0, rest - size - FB - boardLinesN * 26) * .4 + 'px';
  }
  b.classList.toggle('nolines', boardLinesN < 1 && Engine.status !== 'failed');
}
window.addEventListener('resize', () => { if (boardFitOn()) { fitBoard(); renderEngineLines(); } });
function moveStripHtml(withBadges) {
  const p0 = C.parseFen(game.startFen);
  let num = p0.full, white = p0.turn === 'w', h = '';
  game.moves.forEach((m, i) => {
    const c = withBadges ? moveCls(i) : null;
    h += `${white ? `<i>${num}.</i>` : i === 0 ? `<i>${num}…</i>` : ''}<button data-ply="${i + 1}"${gamePly() === i + 1 && inGamePos() ? ' class="cur"' : ''}>${c ? badge(c.type) : ''}${esc(m.san)}</button>`;
    if (!white) num++;
    white = !white;
  });
  return h;
}
function centerStrip(el) {
  const cur = el.querySelector('.cur');
  el.scrollLeft = cur ? cur.offsetLeft - el.clientWidth / 2 + cur.offsetWidth / 2 : 0;
}
function renderMvStrip() {
  if (!boardFitOn()) return;
  const el = $('mvStrip'), x = el.scrollLeft, key = game.id + '|' + ply + '|' + game.moves.length;
  el.innerHTML = moveStripHtml(true);
  // new move → centre it; new ratings only keep it centred while the user has not scrolled the strip himself
  if (el.dataset.k !== key || x === el._x) { if (el.dataset.k !== key) $('fbCard').classList.remove('open'); el.dataset.k = key; centerStrip(el); el._x = el.scrollLeft; }
  else el.scrollLeft = x;
}
$('fbCard').addEventListener('click', e => { // long explanations are cut to two lines; a tap shows all of it
  if (e.target.closest('button') || !boardFitOn()) return;
  const c = $('fbCard'), w = c.querySelector('.fbwhy'), t = c.querySelector('.s>span');
  if (c.classList.contains('open') || (w && w.scrollHeight > w.clientHeight + 2) || (t && t.scrollWidth > t.clientWidth + 1)) c.classList.toggle('open');
});
$('mvStrip').onclick = e => { const m = e.target.closest('[data-ply]'); if (m) goto(+m.dataset.ply); };
function renderBoardAndInfo() {
  renderBoard(); renderEvalBar(); renderPlayers(); renderFeedback(); renderVarbar();
  requestLive();
  renderEngineLines(); renderGraph();
  renderMoves(); renderBotCard(); syncBoardFit(); renderMvStrip();
  if (variation) classifyVariation();
  if (game && game.free) classifyFree();
}
function renderAll() {
  if (!game) { freeBoardRender(); return; }
  renderBoardAndInfo(); renderSummary(); renderProgress();
}
function freeBoardRender() { renderEmpty(); }
