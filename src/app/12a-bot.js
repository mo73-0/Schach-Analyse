// Play a position of the analysis board against a bot.
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py.
const BOT_ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="8" width="15" height="11" rx="2.5"/><path d="M12 8V4.5M2.5 12.5v3M21.5 12.5v3M9.5 16h5"/><circle cx="12" cy="3.8" r="1" fill="currentColor"/><circle cx="9" cy="12.3" r="1.1" fill="currentColor"/><circle cx="15" cy="12.3" r="1.1" fill="currentColor"/></svg>';
// Stockfish's own weakening only goes down to about 1300, therefore own levels: a shallow search rates (almost) all moves,
// then each value gets random noise; in `slip` of the moves the noise is `sf` times larger (= an oversight).
// Calibrated 31.12.2026: level 3 loses about as much per move as the ~690 rated players of the calibration games; the others
// follow from matches between the levels. The numbers are rough estimates (chess.com blitz).
const BOTS = [
  { name: 'Neuling', elo: 250, depth: 4, mpv: 60, noise: 70, slip: .55, sf: 9 },
  { name: 'Anfänger', elo: 450, depth: 4, mpv: 60, noise: 45, slip: .42, sf: 12 },
  { name: 'Gelegenheitsspieler', elo: 700, depth: 5, mpv: 60, noise: 30, slip: .38, sf: 14 },
  { name: 'Fortgeschritten', elo: 900, depth: 5, mpv: 60, noise: 25, slip: .18, sf: 14 },
  { name: 'Vereinsspieler', elo: 1100, depth: 6, mpv: 40, noise: 20, slip: .09, sf: 14 },
  { name: 'Stark', elo: 1400, depth: 8, mpv: 20, noise: 14, slip: .03, sf: 12 },
  { name: 'Experte', elo: 1800, depth: 10, mpv: 4, noise: 8 },
  { name: 'Maximal', elo: 0, depth: 30, mpv: 1, noise: 0, ms: 1000 },
];
// game.bot = { level, me, base (plies before the bot game), busy, n (turn token), done, closed, hint (fen), msg, sub }
const botOn = () => !!(game && game.bot && !game.bot.done);
// the bot screen (fixed, no scrolling) stays until „Analysieren“ after the game
const botView = () => !!(game && game.bot && !game.bot.closed);
// Displays: games against a bot have their own switches (options, S.botShow, start values from the settings),
// so the normal analyses stay unchanged.
const BOT_SHOW = [['evalbar', 'Bewertungsleiste'], ['badges', 'Deine Züge bewerten'], ['badgesBot', 'Züge des Bots bewerten'], ['arrow', 'Pfeil für besten Zug'], ['lines', 'Engine-Linien']];
function shows(k) {
  if (!botView()) return k === 'lines' ? true : S[k];
  if (k === 'arrow' && botOn() && game.bot.hint === curFen()) return true;
  const o = S.botShow || {};
  if (o[k] !== undefined) return o[k];
  return k === 'badgesBot' ? shows('badges') : k === 'lines' ? true : S[k];
}
const moverOf = i => positions[i].split(' ')[1];
const botRated = i => shows(moverOf(i) === game.bot.me ? 'badges' : 'badgesBot');
function botOwnBadge(lm) {
  if (!botView() || variation || ply < 2 || !lm || moverOf(ply - 1) === game.bot.me || !shows('badges')) return null;
  const m = game.moves[ply - 2];
  return m && m.cls && m.to !== lm.to ? m : null;
}

function botPick(lines, sg, o) {
  const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  const slip = Math.random() < (o.slip || 0);
  let best = null, top = -Infinity;
  for (const l of lines) {
    if (!l.pv || !l.pv[0]) continue;
    const cp = sg * l.cpw;
    const v = Math.abs(cp) > 90000 ? Math.sign(cp) * (1000 - (100000 - Math.abs(cp)) * 20) : 600 * Math.tanh(cp / 600) + cp * .03;
    const s = v + gauss() * o.noise * (slip ? o.sf : 1);
    if (s > top) { top = s; best = l.pv[0]; }
  }
  return best;
}
// result of the position on the board: null = game goes on
function botResult() {
  const p = C.parseFen(positions[positions.length - 1]), st = C.status(p), B = game.bot;
  if (st === 'mate') return p.turn === B.me ? { msg: 'Du hast verloren', sub: 'Schachmatt' } : { msg: 'Du hast gewonnen', sub: 'Schachmatt' };
  const draw = st === 'stalemate' ? 'Patt' : st === 'insufficient' ? 'Zu wenig Material' : st === 'fifty' ? '50-Züge-Regel' : null;
  if (draw) return { msg: 'Remis', sub: draw };
  const key = f => f.split(' ').slice(0, 4).join(' '), k = key(positions[positions.length - 1]);
  if (positions.filter(f => key(f) === k).length >= 3) return { msg: 'Remis', sub: 'Dreimal dieselbe Stellung' };
  return null;
}
function botFinish(r) {
  const B = game.bot;
  B.done = true; B.busy = false; B.n++; B.msg = r.msg; B.sub = r.sub;
  Engine.cancel('bot');
  variation = null; ply = positions.length - 1;
  renderBoardAndInfo(); // result; „Analysieren“ turns it into a normal analysis board
}
async function botTurn() {
  const B = game.bot, n = ++B.n, g = game, o = BOTS[B.level - 1];
  B.busy = true; clearTimeout(liveTimer); Engine.cancel('live'); renderBotCard(); renderPlayers();
  const fen = positions[positions.length - 1], t0 = performance.now();
  let u = null;
  try {
    await Engine.init();
    if (game !== g || B.n !== n) return;
    const r = await Engine.search({ fen, depth: o.depth, movetime: o.ms, multipv: Math.min(o.mpv, C.legal(C.parseFen(fen)).length), kind: 'bot', front: true });
    if (r) u = botPick(r.lines, fen.split(' ')[1] === 'w' ? 1 : -1, o);
  } catch (e) { console.warn('bot', e); }
  await new Promise(r => setTimeout(r, Math.max(0, 700 - (performance.now() - t0)))); // not faster than a quick human move
  if (game !== g || B.n !== n || B.done) return;
  B.busy = false;
  if (!u) { renderBotCard(); renderPlayers(); return; }
  endDrag(false); selected = null; variation = null; ply = positions.length - 1;
  playApply(u);
  const end = botResult();
  if (end) botFinish(end); else renderBoardAndInfo();
}
function botAfterUser() {
  const end = botResult();
  if (end) botFinish(end); else botTurn();
}
// start from the position on the board; the moves before stay in the move list
function startBot(level, me) {
  if (variation) {
    let fen = positions[variation.base];
    game.moves = game.moves.slice(0, variation.base);
    variation.moves.slice(0, variation.idx).forEach((m, k) => {
      game.moves.push({ san: m.san, uci: m.uci, from: m.from, to: m.to, piece: m.piece, captured: m.captured, promo: m.promo, fenBefore: fen, fenAfter: variation.fens[k] });
      fen = variation.fens[k];
    });
    variation = null;
  } else game.moves = game.moves.slice(0, ply);
  positions = [game.startFen, ...game.moves.map(x => x.fenAfter)];
  ply = positions.length - 1; selected = null; liveLines = null;
  const bot = `Bot (${BOTS[level - 1].name})`;
  game.headers = { White: me === 'w' ? 'Du' : bot, Black: me === 'w' ? bot : 'Du' };
  game.bot = { level, me, base: ply, busy: false, n: 0, done: false, msg: '', sub: '' };
  flipped = me === 'b';
  closeModals(); showView('board');
  renderBoardAndInfo(); scrollToLocked(0);
  if (C.parseFen(curFen()).turn !== me) botTurn();
}
function botLeave() { if (botOn()) { game.bot.n++; game.bot.busy = false; Engine.cancel('bot'); } }
function botUndo() {
  const B = game.bot;
  Engine.cancel('bot'); B.n++; B.busy = false;
  let k = positions.length - 1;
  do k--; while (k > B.base && C.parseFen(positions[k]).turn !== B.me);
  if (k < B.base || C.parseFen(positions[k]).turn !== B.me) return;
  game.moves = game.moves.slice(0, k); positions = positions.slice(0, k + 1);
  variation = null; selected = null; ply = k;
  renderBoardAndInfo();
}
function botCanUndo() { const B = game.bot; return positions.slice(B.base, -1).some(f => C.parseFen(f).turn === B.me); }

// normal analysis board: button to start a game (or result of the last one)
function renderBotCard() {
  const el = $('botCard'), full = botView() && view === 'board';
  document.body.classList.toggle('botfit', full);
  if (full) { el.style.display = 'none'; renderBotPlay(); return; }
  $('boardrow').style.maxWidth = ''; $('pTop').style.marginTop = '';
  if (!game || !game.free || game.trainer || game.play) { el.style.display = 'none'; return; }
  const B = game.bot, over = !!C.status(C.parseFen(curFen()));
  const here = over ? '' : `<button class="iconbtn" data-bot="here">${B ? 'Ab hier gegen Bot' : BOT_ICON + 'Ab hier gegen Bot spielen'}</button>`;
  el.classList.toggle('plain', !B);
  el.style.display = B || here ? '' : 'none';
  el.innerHTML = !B ? here : `<div class="bott">${B.msg}</div>${B.sub ? `<div class="bots">${B.sub}</div>` : ''}<div class="row"><button class="primary" data-bot="again">Nochmal</button>${here}</div>`;
}
// ---------- bot screen: board, info (ratings, engine lines), move strip, action bar ----------
const botSvg = d => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const BOT_BAR = {
  opt: botSvg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  give: botSvg('<path d="M6 21V4M6 5c4-2.5 7 2 12 0v9c-5 2-8-2.5-12 0"/>'),
  hint: botSvg('<path d="M9 17.5h6M10 20.5h4M8.5 14.5a6 6 0 1 1 7 0c-.6.5-.9 1.200-.9 2H9.400c0-.8-.3-1.500-.9-2z"/>'),
  undo: botSvg('<path d="M9 6 4.500 10.500 9 15M5 10.500h9a5 5 0 0 1 5 5V18"/>'),
};
let botLinesN = 3; // engine lines that fit on the screen
function renderBotPlay() {
  const B = game.bot, on = botOn(), last = positions.length - 1;
  const p0 = C.parseFen(game.startFen);
  let num = p0.full, white = p0.turn === 'w', strip = '';
  game.moves.forEach((m, i) => {
    strip += `${white ? `<i>${num}.</i>` : i === 0 ? `<i>${num}…</i>` : ''}<button data-ply="${i + 1}"${ply === i + 1 ? ' class="cur"' : ''}>${esc(m.san)}</button>`;
    if (!white) num++;
    white = !white;
  });
  const btn = (a, t, dis, act) => `<button data-bot="${a}"${dis ? ' disabled' : ''}${act ? ' class="act"' : ''}>${BOT_BAR[a]}<span>${t}</span></button>`;
  $('botPlay').innerHTML = `<div class="bpinfo" id="bpInfo"></div>
    <div class="bpstrip"><button data-bot="prev" aria-label="Zurück"${ply ? '' : ' disabled'}>‹</button><div class="bpmoves" id="bpMoves">${strip}</div><button data-bot="next" aria-label="Vor"${ply < last ? '' : ' disabled'}>›</button></div>` +
    (on ? `<div class="bpbar">${btn('opt', 'Optionen')}${btn('give', 'Aufgeben')}${btn('hint', 'Hinweis', B.busy || ply !== last, B.hint === curFen())}${btn('undo', 'Rückgängig', !botCanUndo())}</div>`
      : `<div class="bpend"><button class="iconbtn" data-bot="again">Nochmal</button><button class="primary" data-bot="analyse">Analysieren</button></div>`);
  fitBot(); renderBotInfo();
  const mv = $('bpMoves'), cur = mv.querySelector('.cur');
  mv.scrollLeft = cur ? cur.offsetLeft - mv.clientWidth / 2 + cur.offsetWidth / 2 : 0;
}
// one line per side: rating of the last move, engine lines below; fixed heights, so nothing jumps
function renderBotInfo() {
  const el = $('bpInfo');
  if (!el || !botView()) return;
  const B = game.bot;
  // the result takes its place from ratings and lines, so the board does not move at the end
  let h = '', left = el.clientHeight - (B.done ? 46 : 0);
  if (B.done) h += `<div class="bpres"><b>${B.msg}</b>${B.sub ? `<span>${B.sub}</span>` : ''}</div>`;
  for (const me of [true, false]) {
    if (!shows(me ? 'badges' : 'badgesBot') || left < 30) continue;
    left -= 30;
    let i = ply - 1;
    while (i >= 0 && (moverOf(i) === B.me) !== me) i--;
    const m = i >= 0 ? game.moves[i] : null, c = m && m.cls;
    if (!m) { h += '<div class="bprow"></div>'; continue; }
    if (!c) { h += `<div class="bprow"><span class="bpwait"></span><b>${esc(m.san)}</b></div>`; continue; }
    const best = !c.isBest && c.type !== 'book' && c.bestUci && c.bestUci !== m.uci ? (pvToSan(positions[i], [c.bestUci], 1)[0] || '').replace(/^\d+(\.|…)+ ?/, '') : '';
    h += `<div class="bprow">${badge(c.type)}<b style="color:${A.CLASSES[c.type].color}">${esc(m.san)} ${A.CLASSES[c.type].phrase}</b>${best ? `<span>Bester Zug: ${esc(best)}</span>` : ''}</div>`;
  }
  if (shows('lines') && botLinesN > 0) {
    const cl = currentLines(), fen = curFen();
    const ls = cl && !cl.terminal ? cl.lines.filter(l => l.pv && l.pv.length).slice(0, botLinesN) : [];
    for (let k = 0; k < botLinesN && left >= 26; k++, left -= 26) {
      const L = ls[k];
      h += L ? `<div class="bpline"><span class="sc ${L.cpw < 0 ? 'neg' : ''}">${fmtScore(L)}</span><span>${esc(pvToSan(fen, L.pv, 8).join(' '))}</span></div>` : '<div class="bpline"></div>';
    }
  }
  el.innerHTML = h;
}
// Everything fits on one screen: the board takes what is left; free space goes above the board and around the info block.
function fitBot() {
  const bp = $('botPlay'), row = $('boardrow'), top = $('pTop');
  if (!botView() || view !== 'board') return;
  row.style.maxWidth = ''; top.style.marginTop = ''; bp.style.height = '';
  const y0 = $('viewBoard').getBoundingClientRect().top + (scrollLockY != null ? scrollLockY : window.scrollY);
  const H = window.innerHeight - y0 - Math.max(8, safeBottom() - 5);
  const rows = (shows('badges') ? 1 : 0) + (shows('badgesBot') ? 1 : 0), want = shows('lines') ? S.lines : 0;
  const fixed = 48 + 58 + 12 + rows * 30; // strip, bar, gaps, ratings
  const land = document.body.classList.contains('land');
  if (land) {
    const h = H - top.offsetHeight - $('pBot').offsetHeight;
    botLinesN = Math.max(0, Math.min(want, Math.floor((h - fixed) / 26)));
    bp.style.height = h + 'px';
    return;
  }
  const W = row.clientWidth, bar = shows('evalbar') ? 28 : 0, pl = top.offsetHeight + $('pBot').offsetHeight;
  const room = H - pl - fixed; // for the board and the engine lines
  const min = Math.min(W - bar, Math.max(200, (W - bar) * .86));
  botLinesN = Math.max(0, Math.min(want, Math.floor((room - min) / 26)));
  const size = Math.max(160, Math.min(W - bar, room - botLinesN * 26));
  row.style.maxWidth = size + bar + 'px';
  const spare = Math.max(0, room - botLinesN * 26 - size), above = spare * .5;
  top.style.marginTop = above + 'px';
  bp.style.height = H - pl - size - above + 'px';
}
window.addEventListener('resize', () => { if (botView() && view === 'board') { fitBot(); renderBotInfo(); } });
function renderBotOpt() {
  $('botOptBox').innerHTML = BOT_SHOW.map(([k, t]) => `<div class="set"><label>${t}</label><button class="toggle ${shows(k) ? 'on' : ''}" data-show="${k}" aria-label="${t}"></button></div>`).join('');
}
$('botOptBox').onclick = e => {
  const b = e.target.closest('[data-show]'); if (!b || !botView()) return;
  const k = b.dataset.show, v = !b.classList.contains('on');
  // the ratings of both sides are independent from the first change on
  S.botShow = Object.assign({ badges: shows('badges'), badgesBot: shows('badgesBot') }, S.botShow, { [k]: v });
  if (k === 'arrow') game.bot.hint = null;
  saveSettings(); renderBotOpt(); renderBoardAndInfo();
};
function botClick(e) {
  const mv = e.target.closest('[data-ply]'); if (mv) { goto(+mv.dataset.ply); return; }
  const b = e.target.closest('[data-bot]'); if (!b || !game) return;
  const a = b.dataset.bot, B = game.bot;
  if (a === 'here') openBot();
  else if (a === 'prev') prev();
  else if (a === 'next') next();
  else if (a === 'opt') { renderBotOpt(); openModal('mBotOpt'); }
  else if (a === 'hint') { B.hint = B.hint === curFen() ? null : curFen(); renderBoardAndInfo(); }
  else if (a === 'undo') botUndo();
  else if (a === 'give') { if (positions.length - 1 === B.base || window.confirm('Partie aufgeben?')) botFinish({ msg: 'Aufgegeben', sub: '' }); }
  else if (a === 'analyse') { B.closed = true; renderBoardAndInfo(); syncScrollLock(); window.scrollTo(0, 0); }
  else if (a === 'again') { variation = null; ply = B.base; startBot(B.level, B.me); }
}
$('botCard').onclick = botClick;
$('botPlay').onclick = botClick;
// level and colour; fen = position from the editor (else: position on the board)
let botSel = null;
function openBot(fen) {
  const f = fen || curFen();
  botSel = { fen: fen || null, me: !fen && game && game.bot ? game.bot.me : f.split(' ')[1] === 'b' ? 'b' : 'w' };
  renderBotBox(); openModal('mBot');
}
function renderBotBox() {
  $('botBox').innerHTML = BOTS.map((b, i) => `<button class="botlv${S.botLevel === i + 1 ? ' on' : ''}" data-lv="${i + 1}">${b.name}<small>${b.elo ? 'ca. ' + b.elo : 'volle Stärke'}</small></button>`).join('') +
    `<div class="botlbl">Du spielst</div><div class="botside"><button class="botlv${botSel.me === 'w' ? ' on' : ''}" data-me="w">Weiß</button><button class="botlv${botSel.me === 'b' ? ' on' : ''}" data-me="b">Schwarz</button></div>
    <button class="primary" id="botGo" style="width:100%">Starten</button>`;
}
$('botBox').onclick = e => {
  const l = e.target.closest('[data-lv]'), m = e.target.closest('[data-me]');
  if (l) { S.botLevel = +l.dataset.lv; LS.set('sa_settings', S); renderBotBox(); }
  else if (m) { botSel.me = m.dataset.me; renderBotBox(); }
  else if (e.target.closest('#botGo')) { closeModals(); syncScrollLock(); if (botSel.fen) freeBoard(botSel.fen); startBot(S.botLevel, botSel.me); }
};
