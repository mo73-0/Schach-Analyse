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
// game.bot = { level, me, base (plies before the bot game), busy, n (turn token), done, msg, sub }
const botOn = () => !!(game && game.bot && !game.bot.done);
// Displays (bar, move ratings, arrow, engine lines): the settings apply everywhere; games against a bot have their own
// switches on the card (S.botShow, starts with the values from the settings), so the other analyses stay unchanged.
const BOT_SHOW = [['evalbar', 'Bewertungsleiste'], ['badges', 'Zugbewertung'], ['arrow', 'Bester Zug'], ['lines', 'Engine-Linien']];
const shows = k => { const v = k === 'lines' ? true : S[k]; return botOn() && S.botShow && S.botShow[k] !== undefined ? S.botShow[k] : v; };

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
  renderBoardAndInfo(); // from here on it is a normal analysis board
}
async function botTurn() {
  const B = game.bot, n = ++B.n, g = game, o = BOTS[B.level - 1];
  B.busy = true; clearTimeout(liveTimer); Engine.cancel('live'); renderBotCard();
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
  if (!u) { renderBotCard(); return; }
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
  renderBoardAndInfo();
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

function renderBotCard() {
  const el = $('botCard'), on = botOn();
  document.body.classList.toggle('botplay', on);
  document.body.classList.toggle('botnolines', on && !shows('lines'));
  if (!game || !game.free || game.trainer || game.play) { el.style.display = 'none'; return; }
  const B = game.bot, over = !!C.status(C.parseFen(curFen()));
  const here = over ? '' : `<button class="iconbtn" data-bot="here">${B ? 'Ab hier gegen Bot' : BOT_ICON + 'Ab hier gegen Bot spielen'}</button>`;
  el.classList.toggle('plain', !B);
  el.style.display = B || here ? '' : 'none';
  if (!B) el.innerHTML = here;
  else if (on) el.innerHTML = `<div class="bott">${B.busy ? 'Bot überlegt …' : 'Du bist am Zug'}</div>
    <div class="row"><button class="iconbtn" data-bot="undo"${botCanUndo() ? '' : ' disabled'}>Zug zurücknehmen</button><button class="iconbtn" data-bot="give">Aufgeben</button></div>
    <div class="chips">${BOT_SHOW.map(([k, t]) => `<button class="chip${shows(k) ? ' on' : ''}" data-show="${k}" aria-pressed="${shows(k)}">${t}</button>`).join('')}</div>`;
  else el.innerHTML = `<div class="bott">${B.msg}</div>${B.sub ? `<div class="bots">${B.sub}</div>` : ''}<div class="row"><button class="primary" data-bot="again">Nochmal</button>${here}</div>`;
}
$('botCard').onclick = e => {
  const sw = e.target.closest('[data-show]');
  if (sw && botOn()) { const k = sw.dataset.show; S.botShow = Object.assign({}, S.botShow, { [k]: !shows(k) }); saveSettings(); renderBoardAndInfo(); return; }
  const b = e.target.closest('[data-bot]'); if (!b || !game) return;
  const a = b.dataset.bot, B = game.bot;
  if (a === 'here') openBot();
  else if (a === 'undo') botUndo();
  else if (a === 'give') { if (positions.length - 1 === B.base || window.confirm('Partie aufgeben?')) botFinish({ msg: 'Aufgegeben', sub: '' }); }
  else if (a === 'again') { variation = null; ply = B.base; startBot(B.level, B.me); }
};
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
