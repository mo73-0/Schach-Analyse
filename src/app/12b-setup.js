// ---------- Stellung aufbauen (position editor) ----------
// Pieces are dragged from the palette onto the board (or tapped: palette piece = brush), board pieces can be dragged
// around or off the board. Validity is only checked on "Fertig". Then the position opens in the analysis board.
const SETUP_PAL = ['P', 'N', 'B', 'R', 'Q', 'K'];
const SETUP_ICON = {
  opt: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.3" fill="currentColor"/><circle cx="4.5" cy="12" r="1.3" fill="currentColor"/><circle cx="4.5" cy="18" r="1.3" fill="currentColor"/></svg>',
  flip: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v13M7 4L4 7M7 4l3 3M17 20V7M17 20l-3-3M17 20l3-3"/></svg>',
  bot: BOT_ICON,
  ok: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5"/></svg>',
};
let setup = null; // { b: Array(64), turn, castle: {K,Q,k,q}, ep, flip }
const SETUP_START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

function setupPlacement(b) {
  let s = '';
  for (let r = 0; r < 8; r++) {
    let e = 0;
    for (let f = 0; f < 8; f++) { const x = b[r * 8 + f]; if (!x) e++; else { if (e) s += e; e = 0; s += x; } }
    if (e) s += e;
    if (r < 7) s += '/';
  }
  return s;
}
function setupBoardFrom(placement) {
  const b = new Array(64).fill(null);
  let i = 0;
  for (const ch of placement) { if (ch === '/') continue; if (/\d/.test(ch)) i += +ch; else if (i < 64) b[i++] = ch; }
  return b;
}
// castling is only possible with king and rook on their start squares
function setupCastleOk(b) {
  return { K: b[60] === 'K' && b[63] === 'R', Q: b[60] === 'K' && b[56] === 'R', k: b[4] === 'k' && b[7] === 'r', q: b[4] === 'k' && b[0] === 'r' };
}
// en passant targets: the opponent's pawn just made a double step past this square
function setupEpCands(b, turn) {
  const out = [];
  for (let f = 0; f < 8; f++) {
    if (turn === 'w' && b[24 + f] === 'p' && !b[16 + f] && !b[8 + f]) out.push(16 + f);
    if (turn === 'b' && b[32 + f] === 'P' && !b[40 + f] && !b[48 + f]) out.push(40 + f);
  }
  return out;
}
function setupFen() {
  const ok = setupCastleOk(setup.b);
  const c = ['K', 'Q', 'k', 'q'].filter(k => setup.castle[k] && ok[k]).join('') || '-';
  const ep = setupEpCands(setup.b, setup.turn).includes(setup.ep) ? C.sqName(setup.ep) : '-';
  return `${setupPlacement(setup.b)} ${setup.turn} ${c} ${ep} 0 1`;
}
function setupError() {
  const b = setup.b, cnt = ch => b.filter(x => x === ch).length;
  if (cnt('K') !== 1 || cnt('k') !== 1) return 'Jede Seite braucht genau einen König.';
  for (let f = 0; f < 8; f++) if (/[pP]/.test(b[f] || '') || /[pP]/.test(b[56 + f] || '')) return 'Bauern dürfen nicht auf der ersten oder letzten Reihe stehen.';
  if (cnt('P') > 8 || cnt('p') > 8) return 'Eine Seite hat mehr als 8 Bauern.';
  if (b.filter(x => x && x === x.toUpperCase()).length > 16 || b.filter(x => x && x === x.toLowerCase()).length > 16) return 'Eine Seite hat mehr als 16 Figuren.';
  try {
    const p = C.parseFen(setupFen());
    const other = Object.assign({}, p, { turn: p.turn === 'w' ? 'b' : 'w' });
    if (C.inCheck(other)) return (p.turn === 'w' ? 'Schwarz' : 'Weiß') + ' steht im Schach, obwohl ' + (p.turn === 'w' ? 'Weiß' : 'Schwarz') + ' am Zug ist.';
  } catch (e) { return 'Die Stellung ist ungültig.'; }
  return '';
}

function openSetup(fen) {
  let b, turn = 'w', castle = { K: true, Q: true, k: true, q: true }, ep = -1;
  if (fen) {
    const parts = fen.trim().split(/\s+/);
    b = setupBoardFrom(parts[0]); turn = parts[1] === 'b' ? 'b' : 'w';
    const c = parts[2] || '-'; castle = { K: c.includes('K'), Q: c.includes('Q'), k: c.includes('k'), q: c.includes('q') };
    if (parts[3] && parts[3] !== '-') try { ep = C.sqIdx(parts[3]); } catch (e) {}
  } else b = new Array(64).fill(null); // empty board; the start position is one tap away („Brett zurücksetzen“)
  setup = { b, turn, castle, ep, flip: false };
  showView('setup');
  scrollToLocked(0); // the page may still be locked at the scroll position of the menu window
  renderSetup();
  requestAnimationFrame(() => { scrollToLocked(0); fitSetup(); });
}
function renderSetup() {
  const el = $('viewSetup');
  if (!setup) { el.innerHTML = ''; return; }
  // side to move: hand picking up a pawn (turn-w.png / turn-b.png, see THIRD_PARTY.md)
  const turnBtn = (c) => `<button class="stturn${setup.turn === c ? ' on' : ''}" data-turn="${c}" aria-label="${c === 'w' ? 'Weiß' : 'Schwarz'} am Zug"><img src="turn-${c}.png" alt=""></button>`;
  const pal = (col) => SETUP_PAL.map(t => {
    const ch = col === 'w' ? t : t.toLowerCase();
    return `<button class="stpc" data-pc="${ch}" aria-label="${ch}"><span style="background-image:url('${pieceUrl(ch)}')"></span></button>`;
  }).join('');
  el.innerHTML = `<div class="stwrap"><div class="stboard" id="stBoard"></div>
    <div class="stside"><div class="stpal">${pal('w')}${turnBtn('w')}
      ${pal('b')}${turnBtn('b')}</div>
    <div class="stbar"><button id="stOpt">${SETUP_ICON.opt}<span>Optionen</span></button><button id="stFlip">${SETUP_ICON.flip}<span>Drehen</span></button><button id="stBot">${SETUP_ICON.bot}<span>Gegen Bot</span></button><button id="stOk" class="stok">${SETUP_ICON.ok}<span>Fertig</span></button></div></div></div>`;
  renderSetupBoard();
  el.querySelectorAll('.stpc').forEach(x => x.addEventListener('pointerdown', e => setupPalDown(e, x.dataset.pc)));
  el.querySelectorAll('.stturn').forEach(x => x.onclick = () => { if (setup.turn !== x.dataset.turn) { setup.turn = x.dataset.turn; setup.ep = -1; } renderSetup(); });
  $('stOpt').onclick = openSetupOpt;
  $('stFlip').onclick = () => { setup.flip = !setup.flip; renderSetupBoard(); };
  $('stOk').onclick = setupDone;
  $('stBot').onclick = setupBot;
  $('stBoard').addEventListener('pointerdown', setupBoardDown);
  fitSetup();
}
function renderSetupBoard() {
  const fen = setupPlacement(setup.b) + ' w - - 0 1';
  $('stBoard').innerHTML = drillBoard(fen, setup.flip ? 'b' : 'w', { check: false });
}
// portrait: the bar sits near the bottom edge, board and pieces share the space above it (board low, pieces close to the bar)
function fitSetup() {
  const w = document.querySelector('#viewSetup .stwrap'), bd = $('stBoard');
  if (!w || !bd) return;
  const pal = w.querySelector('.stpal'), bar = w.querySelector('.stbar');
  bd.style.marginTop = pal.style.marginTop = bar.style.marginTop = '';
  const top = w.getBoundingClientRect().top + (scrollLockY != null ? 0 : window.scrollY);
  if (document.body.classList.contains('land')) {
    const H = window.innerHeight - top - Math.max(10, safeBottom() - 14);
    const side = Math.max(260, Math.min(420, window.innerWidth * .38));
    bd.style.width = Math.max(160, Math.min(H, w.clientWidth - side - 16)) + 'px';
    return;
  }
  const H = window.innerHeight - top - Math.max(8, safeBottom() - 5) - pal.offsetHeight - bar.offsetHeight;
  const size = Math.max(160, Math.min(w.clientWidth, H - 14)), spare = Math.max(14, H - size);
  const gBar = Math.max(4, spare * .11), gPal = Math.max(10, spare * .215);
  bd.style.width = size + 'px';
  bd.style.marginTop = Math.max(0, spare - gBar - gPal) + 'px';
  pal.style.marginTop = gPal + 'px';
  bar.style.marginTop = gBar + 'px';
}
window.addEventListener('resize', () => { if (view === 'setup') fitSetup(); });

function setupSqAt(x, y) {
  const r = $('stBoard').getBoundingClientRect();
  if (x < r.left || y < r.top || x >= r.right || y >= r.bottom) return -1;
  const f = Math.floor((x - r.left) / r.width * 8), rk = Math.floor((y - r.top) / r.height * 8);
  const s = rk * 8 + f;
  return setup.flip ? 63 - s : s;
}
// drag helper: floating piece that follows the finger, frame on the target square
let stDrag = null;
function setupDragStart(e, pc, from) {
  const r = $('stBoard').getBoundingClientRect(), size = r.width / 8;
  const ghost = document.createElement('div');
  ghost.className = 'dragpc';
  Object.assign(ghost.style, { width: size + 'px', height: size + 'px', backgroundImage: `url('${pieceUrl(pc)}')` });
  document.body.appendChild(ghost);
  stDrag = { pc, from, ghost, size, x0: e.clientX, y0: e.clientY, moved: false, id: e.pointerId, touch: e.pointerType === 'touch' };
  setupDragMove(e);
  window.addEventListener('pointermove', setupDragMove);
  window.addEventListener('pointerup', setupDragEnd);
  window.addEventListener('pointercancel', setupDragEnd);
}
function setupDragMove(e) {
  if (!stDrag || e.pointerId !== stDrag.id) return;
  if (Math.hypot(e.clientX - stDrag.x0, e.clientY - stDrag.y0) > 6) stDrag.moved = true;
  const lift = stDrag.touch ? stDrag.size * .55 : 0, sc = stDrag.touch ? 1.15 : 1;
  stDrag.ghost.style.transform = `translate(${e.clientX - stDrag.size / 2}px,${e.clientY - stDrag.size / 2 - lift}px) scale(${sc})`;
  stDrag.ghost.style.opacity = stDrag.moved || stDrag.from < 0 ? '1' : '0';
  const s = setupSqAt(e.clientX, e.clientY - lift);
  let fr = document.querySelector('#stBoard .dragsq');
  if (s < 0 || !stDrag.moved) { if (fr) fr.remove(); return; }
  if (!fr) { fr = document.createElement('div'); fr.className = 'dragsq'; $('stBoard').querySelector('.board').appendChild(fr); }
  const v = setup.flip ? 63 - s : s;
  fr.style.left = (v & 7) * 12.5 + '%'; fr.style.top = (v >> 3) * 12.5 + '%';
}
function setupDragEnd(e) {
  if (!stDrag || e.pointerId !== stDrag.id) return;
  window.removeEventListener('pointermove', setupDragMove);
  window.removeEventListener('pointerup', setupDragEnd);
  window.removeEventListener('pointercancel', setupDragEnd);
  const d = stDrag; stDrag = null; d.ghost.remove();
  const lift = d.touch ? d.size * .55 : 0;
  const s = e.type === 'pointercancel' ? -2 : setupSqAt(e.clientX, e.clientY - lift);
  if (!d.moved) { // a tap
    if (d.from >= 0) renderSetupBoard(); // a tap on a board piece does nothing
    return;
  }
  if (s === -2) { renderSetupBoard(); return; }
  if (d.from >= 0) setup.b[d.from] = null; // dropped outside the board = removed
  if (s >= 0) setup.b[s] = d.pc;
  renderSetupBoard();
}
function setupPalDown(e, pc) { e.preventDefault(); setupDragStart(e, pc, -1); }
function setupBoardDown(e) {
  const s = setupSqAt(e.clientX, e.clientY);
  if (s < 0) return;
  e.preventDefault();
  if (setup.b[s]) {
    const pc = setup.b[s];
    setupDragStart(e, pc, s);
    const sq = $('stBoard').querySelector(`.sq[data-s="${s}"] .pc`);
    if (sq) sq.style.opacity = '.35';
  }
}

// options sheet like the iOS action sheet (chess.com style): reset, clear, import
function openSetupOpt() {
  const m = document.createElement('div');
  m.className = 'avmenu';
  m.innerHTML = `<div class="avsheet stsheet"><button class="synbtn" data-a="start"><b>Brett zurücksetzen</b></button>
    <button class="synbtn" data-a="clear"><b>Brett aufräumen</b></button>
    <button class="synbtn" data-a="fen"><b>PGN oder FEN importieren</b></button>
    <button class="synbtn" data-a="img"><b>Bild importieren</b></button>
    <button class="synbtn avcancel" data-a="x"><b>Abbrechen</b></button></div>`;
  document.body.appendChild(m);
  m.addEventListener('click', e => {
    const b = e.target.closest('[data-a]');
    if (e.target !== m && !b) return;
    m.remove();
    const a = b ? b.dataset.a : 'x';
    if (a === 'start') { setup.b = setupBoardFrom(SETUP_START); setup.turn = 'w'; setup.castle = { K: true, Q: true, k: true, q: true }; setup.ep = -1; renderSetup(); }
    else if (a === 'clear') { setup.b = new Array(64).fill(null); setup.castle = { K: true, Q: true, k: true, q: true }; setup.ep = -1; renderSetupBoard(); }
    else if (a === 'fen') openSetupFen();
    else if (a === 'img') openRecognize();
  });
}
function openSetupFen() {
  // a FEN goes onto the setup board, a PGN is analysed like „PGN einfügen“
  $('stOptBox').innerHTML = `<textarea id="stFen" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="PGN oder FEN hier einfügen …"></textarea>
    <div class="hint" id="stFenMsg" style="display:none;margin-top:8px">Das ist weder eine gültige PGN noch eine FEN.</div>
    <button class="primary" id="stFenLoad" style="width:100%;margin-top:12px">Laden</button>`;
  $('stFenLoad').onclick = () => {
    const v = $('stFen').value.trim();
    if (!v) return;
    if (!/^([rnbqkpRNBQKP1-8]+\/){7}[rnbqkpRNBQKP1-8]+(\s|$)/.test(v)) {
      if (!/\d+\s*\.|\[\w+\s+"/.test(v)) { $('stFenMsg').style.display = ''; return; }
      closeModals(); openPgnModal(); $('pgnIn').value = v; $('bAnalyze').click(); return;
    }
    const f = setup.flip; closeModals(); openSetup(v); setup.flip = f; renderSetup();
  };
  openModal('mSetupOpt');
  setTimeout(() => { const i = $('stFen'); if (i) i.focus(); }, 50);
}
function setupBot() {
  const err = setupError() || (C.status(C.parseFen(setupFen())) ? 'In dieser Stellung ist die Partie schon zu Ende.' : '');
  if (err) { $('stErrMsg').textContent = err; openModal('mSetupErr'); return; }
  openBot(setupFen());
}
function setupDone() {
  const err = setupError();
  if (err) { $('stErrMsg').textContent = err; openModal('mSetupErr'); return; }
  const fen = setupFen();
  freeBoard(fen);
  showView('board');
}
