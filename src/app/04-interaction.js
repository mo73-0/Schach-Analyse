// Board interaction (taps, drags, navigation) and modals.
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py.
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
  const from = ply;
  ply = target;
  renderBoardAndInfo();
  // training: stepping forward back into the task position replays the move from the game once more
  if (game.trainer && target > from && target === positions.length - 1 && trainSt && !trainSt.done && trainSt.step === 0) {
    const t = trainTasks[trainIdx];
    trainSt.busy = true;
    setTimeout(() => { if (game && game.trainer && trainTasks[trainIdx] === t && ply === positions.length - 1) showPlayedMove(t); else if (trainSt) trainSt.busy = false; }, 380);
  }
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
    renderBoardAndInfo();
    if (game.play) playAfterUser(); else if (botOn()) botAfterUser();
    return;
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
// Board input with pointer events: tap–tap and drag & drop. The square is computed from the coordinates (not from the
// element under the finger), so a board re-render in between (engine/badge updates) can no longer swallow a tap.
// `drag` (current piece drag) is declared in 01-core.js because renderBoard checks it
function sqAt(x, y) {
  const r = boardEl.getBoundingClientRect();
  const c = Math.floor((x - r.left) / r.width * 8), w = Math.floor((y - r.top) / r.height * 8);
  if (c < 0 || c > 7 || w < 0 || w > 7) return -1;
  const vi = w * 8 + c;
  return flipped ? 63 - vi : vi;
}
function tryMoveTo(s, dropped) {
  const p = C.parseFen(curFen());
  const ms = C.legal(p).filter(m => m.from === selected && m.to === s);
  if (!ms.length) return false;
  if (ms.length > 1) { askPromo(ms); return true; }
  noAnimOnce = !!dropped;
  try { doMove(ms[0]); } finally { noAnimOnce = false; }
  return true;
}
function endDrag(render = true) {
  if (!drag) return;
  if (drag.ghost) drag.ghost.remove();
  if (drag.mark) drag.mark.remove();
  drag = null;
  if (render) renderBoard();
}
boardEl.addEventListener('pointerdown', e => {
  if (!game || (e.pointerType === 'mouse' && e.button !== 0)) return;
  if (drag) endDrag();
  // training: while browsing earlier moves, a tap on the board returns to the task position
  if (game.trainer && ply !== positions.length - 1) { if (!trainSt || !trainSt.busy) goto(positions.length - 1); return; }
  const s = sqAt(e.clientX, e.clientY);
  if (s < 0) return;
  // play drills: only your own pieces, and not while the engine is thinking
  if (game.play && !game.play.done && (game.play.busy || C.parseFen(curFen()).turn !== game.play.me)) return;
  // game against a bot: only your own turn; while browsing earlier moves a tap returns to the current position
  if (botView() && !botOn()) return; // finished: result is shown, free moves after „Analysieren“
  if (botOn()) {
    if (variation || ply !== positions.length - 1) { goto(positions.length - 1); return; }
    if (game.bot.busy || C.parseFen(curFen()).turn !== game.bot.me) return;
  }
  const p = C.parseFen(curFen());
  const piece = p.b[s];
  // second tap on a target square → move right away (on touch-down, feels instant)
  if (selected != null && s !== selected && S.moveInput !== 'drag' && tryMoveTo(s)) { e.preventDefault(); return; }
  if (piece && C.colorOf(piece) === p.turn) {
    const was = selected === s;
    selected = s; renderBoard();
    drag = { from: s, id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false, was, ghost: null, piece };
    try { boardEl.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    e.preventDefault();
  } else if (selected != null) { selected = null; renderBoard(); }
});
boardEl.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const r = boardEl.getBoundingClientRect(), size = r.width / 8;
  if (!drag.moved) {
    if (S.moveInput === 'tap' || Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < Math.max(6, size * 0.12)) return;
    drag.moved = true;
    const g = document.createElement('div');
    g.className = 'dragpc';
    g.style.cssText = `width:${size}px;height:${size}px;background-image:url('${pieceUrl(drag.piece)}')`;
    document.body.appendChild(g); drag.ghost = g;
    const src = boardEl.querySelector(`.sq[data-s="${drag.from}"] .pc`);
    if (src) src.style.opacity = '.3';
  }
  // finger: piece floats a little above the touch point so it stays visible; the square under the piece is outlined
  const lift = e.pointerType === 'touch' ? size * 0.3 : 0;
  drag.ghost.style.transform = `translate(${e.clientX - size / 2}px, ${e.clientY - size / 2 - lift}px) scale(${e.pointerType === 'touch' ? 1.15 : 1})`;
  drag.ghost._lift = lift;
  const t = sqAt(e.clientX, e.clientY - lift);
  if (!drag.mark) { drag.mark = document.createElement('div'); drag.mark.className = 'dragsq'; boardEl.appendChild(drag.mark); }
  if (t < 0) drag.mark.style.display = 'none';
  else {
    const vi = flipped ? 63 - t : t;
    Object.assign(drag.mark.style, { display: '', left: (vi & 7) * 12.5 + '%', top: (vi >> 3) * 12.5 + '%' });
  }
  e.preventDefault();
});
boardEl.addEventListener('pointerup', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  if (d.moved) {
    const s = sqAt(e.clientX, e.clientY - (d.ghost._lift || 0));
    endDrag(false);
    if (s < 0 || s === d.from || !tryMoveTo(s, true)) renderBoard(); // dropped off-board / illegal → back, stays selected
  } else {
    endDrag(false);
    if (d.was) { selected = null; renderBoard(); } // tap on the already selected piece → deselect
    else if (d.dirty) renderBoard();
  }
});
boardEl.addEventListener('pointercancel', e => { if (drag && e.pointerId === drag.id) endDrag(); });
function askPromo(ms) {
  if (S.autoQueen) { const q = ms.find(m => m.promo === 'q'); if (q) { doMove(q); return; } }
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
  let swipeOnPiece = false;
  bw.addEventListener('touchstart', e => {
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    const s = game ? sqAt(sx, sy) : -1, p = s >= 0 ? C.parseFen(curFen()) : null;
    swipeOnPiece = !!(p && p.b[s] && C.colorOf(p.b[s]) === p.turn);
  }, { passive: true });
  bw.addEventListener('touchend', e => {
    if (sx == null) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    // no swipe navigation when the touch started on a movable piece (that is a drag or a selection)
    if (!swipeOnPiece && Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) { dx < 0 ? next() : prev(); }
    sx = null;
  }, { passive: true });
})();

// ---------- modals ----------
function openModal(id) { $(id).classList.add('open'); }
// While any sheet/overlay is open the page behind must not scroll (iOS ignores overflow:hidden on body,
// so the body is pinned with position:fixed and the scroll position restored afterwards).
let scrollLockY = null;
function syncScrollLock() {
  const open = !!document.querySelector('.modal.open, #anaov.open, #clockView.open, body.trainfit, body.lockview, body.setupfit, body.botfit, body.boardfit, #recView.open');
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
// scroll to y – also while the page is locked (e.g. a screen opened from a window whose lock is still active)
function scrollToLocked(y) {
  if (scrollLockY != null) { scrollLockY = y; document.body.style.top = -y + 'px'; } else window.scrollTo(0, y);
}
new MutationObserver(() => { fitTrainCard(); syncScrollLock(); }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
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
