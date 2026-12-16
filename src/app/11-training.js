// Training: „Aus Fehlern lernen“ and „Kritische Momente erkennen“.
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py.
// ---------- training: learn from own mistakes ----------
let trainTasks = [], trainIdx = 0, trainArrow = null, trainSt = null;
const trainProg = () => LS.get('sa_train', {});
const TASK_GAMES = 20, TASK_OPEN = 20;
function buildTasks(includeSolved = false, noLimit = false) {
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
    .sort((a, b) => b.gt - a.gt || a.ply - b.ply).slice(0, noLimit ? Infinity : TASK_OPEN);
}
// ---------- „Gelöste Aufgaben wiederholen“ (16.12.2026, wish of the user: separate from the open tasks) ----------
// Solved tasks come back after 3, 10 and 30 days (spaced repetition). Own store sa_rev {id: {lvl, due}} – the normal progress
// (sa_train) is never touched, so reviewed tasks never sneak back into the open tasks. First try → next level; solved after a
// wrong try → same level again in 3 days; with the solution shown → back to the start, again tomorrow. After the 30-day
// review the task counts as learned („sitzt“).
const REV_DAYS = [3, 10, 30], REV_MAX = 20, DAYMS = 86400000;
let trainReview = false;
const revStore = () => LS.get('sa_rev', {});
function reviewState() {
  const pr = trainProg(), rv = revStore(), now = Date.now();
  const solved = buildTasks(true).filter(t => pr[t.id] && pr[t.id].ok);
  const due = [], learned = [];
  let next = Infinity;
  for (const t of solved) {
    const r = rv[t.id] || { lvl: 0, due: (pr[t.id].at || now) + REV_DAYS[0] * DAYMS };
    if (r.lvl >= REV_DAYS.length) { learned.push(t); continue; }
    if (r.due <= now) due.push(Object.assign({ revDue: r.due }, t)); else next = Math.min(next, r.due);
  }
  due.sort((a, b) => a.revDue - b.revDue);
  return { solved: solved.length, due, learned: learned.length, next: next === Infinity ? null : next };
}
function startReview() {
  const st = reviewState();
  if (!st.due.length) return;
  trainReview = { ok: 0, n: Math.min(REV_MAX, st.due.length), done: new Set() };
  trainTimed = false;
  trainTasks = st.due.slice(0, REV_MAX);
  openTask(0);
}
// result of one review: 'first' (solved at the first try) | 'later' (solved after a wrong try) | 'shown' (solution shown)
function reviewResult(t, how) {
  if (!trainReview || trainReview.done.has(t.id)) return;
  trainReview.done.add(t.id);
  const rv = revStore(), cur = rv[t.id] || { lvl: 0 }, now = Date.now();
  if (how === 'first') { trainReview.ok++; const lvl = cur.lvl + 1; rv[t.id] = lvl >= REV_DAYS.length ? { lvl, due: null } : { lvl, due: now + REV_DAYS[lvl] * DAYMS }; }
  else if (how === 'later') rv[t.id] = { lvl: cur.lvl, due: now + REV_DAYS[0] * DAYMS };
  else rv[t.id] = { lvl: 0, due: now + DAYMS };
  rv[t.id].at = now;
  LS.set('sa_rev', rv);
}
function revRowHtml() {
  const r = reviewState();
  if (!r.solved) return '';
  const inDays = r.next ? Math.max(1, Math.ceil((r.next - Date.now()) / DAYMS)) : null;
  const sub = r.due.length ? `${r.learned ? `${r.learned} sitzen schon · ` : ''}kommen nach 3, 10 und 30 Tagen wieder`
    : `Nichts fällig${inDays ? ` · nächste in ${inDays} ${inDays === 1 ? 'Tag' : 'Tagen'}` : ''}${r.learned ? ` · ${r.learned} sitzen schon` : ''}`;
  return `<div class="trrow trrev"><div><b>${r.due.length ? `${r.due.length} ${r.due.length === 1 ? 'gelöste Aufgabe' : 'gelöste Aufgaben'} wiederholen` : 'Gelöste Aufgaben wiederholen'}</b><div class="sub">${sub}</div></div>` +
    (r.due.length ? `<button class="iconbtn" id="bReview">Wiederholen</button>` : '') + `</div>`;
}
function renderTrainHome() {
  const el = $('trainHome');
  const tasks = buildTasks();
  const analysed = storedGames().filter(g => g.st && g.st.me).length;
  if (!analysed) { el.style.display = 'none'; return; }
  el.style.display = '';
  const prog = trainProg();
  const solved = buildTasks(true).filter(t => prog[t.id] && prog[t.id].ok).length;
  // real numbers: all open tasks of the last games (the list itself shows at most TASK_OPEN) and solved today
  const openAll = buildTasks(false, true).length;
  const day0 = new Date(); day0.setHours(0, 0, 0, 0);
  const today = Object.values(prog).filter(x => x && x.ok && x.at >= day0.getTime()).length;
  // focus: all tasks or only one kind of mistake (the biggest weakness from „Dein Spiel“ is marked)
  const groups = {};
  tasks.forEach(t => { const c = taskCause(t); groups[c] = (groups[c] || 0) + 1; });
  if (trainFocus !== 'all' && !groups[trainFocus]) trainFocus = 'all';
  const top = topCause();
  const keys = Insights.CAUSE_ORDER.filter(c => groups[c]);
  const chips = keys.length > 1 ? `<div class="chips trchips"><button class="chip${trainFocus === 'all' ? ' on' : ''}" data-tf="all">Alle ${tasks.length}</button>` +
    keys.map(c => `<button class="chip${trainFocus === c ? ' on' : ''}" data-tf="${c}">${esc(Insights.CAUSES[c].label)} ${groups[c]}${c === top ? ' <span class="tfmark">Schwerpunkt</span>' : ''}</button>`).join('') + `</div>` : '';
  const n = trainFocus === 'all' ? tasks.length : groups[trainFocus];
  el.innerHTML = `<div class="cardhead"><h3>Training</h3></div><div class="trmain"><div class="trsec">Aus Fehlern lernen</div>
    <div class="trexp">Spiele Stellungen aus deinen Partien nach, in denen du danebengegriffen hast – und finde diesmal den besten Zug.</div>` + (tasks.length
    ? chips + `<div class="trrow"><div><b>${trainFocus === 'all' && openAll > n ? `${n} von ${openAll} offenen Aufgaben` : `${n} ${n === 1 ? 'offene Aufgabe' : 'offene Aufgaben'}`}</b>${trainFocus === 'all' ? ' aus deinen Fehlern' : ` · ${esc(Insights.CAUSES[trainFocus].label)}`}<div class="sub">${today ? `Heute ${today} gelöst · ` : ''}${solved} gelöst insgesamt</div></div><button class="primary" id="bTrain">Starten</button></div>`
    : `<div class="hint" style="margin:0">Gerade keine offenen Aufgaben${solved ? ` – ${solved} gelöst` : ''}. Neue kommen mit deinen nächsten analysierten Partien.</div>`) + revRowHtml() +
    `</div><div class="trsec trsec2">Übungen für dich</div><div class="trexp">Kurze Übungen zu dem, was dich in deinen letzten Partien am meisten Punkte kostet.</div>` +
    drillRecHtml() + `<button class="trall" id="bAllDrills"><span>Alle Übungen</span><span class="clkarr">›</span></button>`;
}
let trainFocus = LS.get('sa_trainfocus', 'all');
$('trainHome').onclick = e => {
  const f = e.target.closest('[data-tf]');
  if (f) { trainFocus = f.dataset.tf; LS.set('sa_trainfocus', trainFocus); renderTrainHome(); return; }
  if (e.target.closest('#bReview')) { startReview(); return; }
  if (e.target.closest('#bTrain')) startTraining(trainFocus === 'all' ? null : t => taskCause(t) === trainFocus);
  if (e.target.closest('#bCrit')) startCrit();
  if (e.target.closest('#bAllDrills')) { openAllDrills(); return; }
  const dr = e.target.closest('[data-drill]'); if (dr) { drillOrigin = null; startDrill(dr.dataset.drill); }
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
  crit = { items: shuffle(items), k: 0, ok: 0, ans: null, res: [] };
  showView('crit'); renderCrit();
}
function renderCrit() {
  const el = $('viewCrit');
  if (!crit) { el.innerHTML = ''; return; }
  if (crit.k >= crit.items.length) {
    const n = crit.items.length;
    el.innerHTML = `<div class="card"><h2 style="margin:0 0 8px">Kritische Momente</h2><div class="critres">${crit.ok} von ${n}</div><div class="hint">${crit.ok >= n * 0.8 ? 'Sehr gut – du spürst, wann es darauf ankommt.' : crit.ok >= n * 0.5 ? 'Ordentlich. Achte auf Stellungen mit Schlagabtausch, Schachgeboten und ungedeckten Figuren.' : 'Hier steckt Potenzial: In kritischen Stellungen gibt es oft nur einen guten Zug – gerade dort lohnt sich die Bedenkzeit.'}</div><div class="row" style="margin-top:12px"><button class="primary" id="critAgain">Nochmal</button><button class="iconbtn" id="critBack">Zurück</button></div></div>`;
    fitViewSoon(); return;
  }
  const x = crit.items[crit.k], g = x.r.gm, fen = g.pos[x.i], prev = g.moves[x.i - 1];
  const p = C.parseFen(fen), bm = C.legal(p).find(m => C.uci(m) === x.best), bestSan = bm ? C.san(p, bm) : x.best;
  let h = `<div class="card"><div class="cardhead"><h3>Kritische Momente</h3><span class="sub">${crit.k + 1} von ${crit.items.length}</span></div>
    <div class="mbwrap big">${drillBoard(fen, g.me, { last: prev ? [prev.from, prev.to] : null })}</div>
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
  el.innerHTML = h + liveStatsHtml('crit', crit.res, crit.k, crit.items.length) + `</div>`;
  fitViewSoon();
}
$('viewCrit').addEventListener('click', e => {
  const a = e.target.closest('[data-crit]');
  if (a && crit && !crit.ans) { crit.ans = a.dataset.crit; if (crit.ans === crit.items[crit.k].kind) crit.ok++; crit.res[crit.k] = crit.ans === crit.items[crit.k].kind; renderCrit(); return; }
  if (e.target.closest('#critNext')) {
    crit.k++; crit.ans = null;
    if (crit.k >= crit.items.length) drillSave('crit', crit.ok, crit.items.length);
    renderCrit(); return;
  }
  if (e.target.closest('#critAgain')) { startCrit(); return; }
  if (e.target.closest('#critBack')) showView('home');
});
function startTraining(filter) {
  trainTimed = false; trainReview = false;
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
  if (trainTimed) timedLoop();
  closeModals();
  showView('board');
  document.body.classList.add('training'); document.body.classList.remove('traindone');
  renderBoardAndInfo();
  renderTrainCard();
  // first show the opponent's move that led to the task position
  // then the move played in the game slides in and back once, so you see what went wrong
  trainSt.busy = true;
  setTimeout(async () => {
    if (!game || !game.trainer || trainTasks[trainIdx] !== t) return;
    if (t.pre) { trainerApply(t.pre.uci); renderBoardAndInfo(); renderTrainCard(); await wait(650); }
    await showPlayedMove(t);
  }, 450);
}
// Plays the game move on the board, holds it briefly and takes it back (task start, or tap on „Gespielt: …“).
async function showPlayedMove(t) {
  const alive = () => game && game.trainer && trainTasks[trainIdx] === t;
  if (!alive()) return;
  const u = playedUci(t);
  if (!u || curFen() !== t.fen) { trainSt.busy = false; renderTrainCard(); return; }
  trainSt.busy = true; trainSt.demo = true;
  const mv = trainerApply(u);
  renderBoard(); renderTrainCard();
  await wait(1100);
  if (!alive()) return;
  if (mv) { game.moves.pop(); positions.pop(); ply = positions.length - 1; animMove(mv, true); }
  trainSt.busy = false; trainSt.demo = false;
  renderBoardAndInfo(); renderTrainCard();
}
// landscape only: where the task comes from – the moves that led to it and how the whole game went (eval graph, marker at the task)
let trainCtxCache = { id: null, html: '' };
function renderTrainCtx() {
  const el = $('trainCtx');
  const t = trainTasks[trainIdx];
  if (!t || !document.body.classList.contains('land')) { el.innerHTML = ''; return; }
  if (trainCtxCache.id !== t.id) {
    let html = '';
    try {
      const rec = storedGames().find(g => g.id === t.id.slice(0, t.id.lastIndexOf(':')));
      const pg = rec && C.parsePgn(rec.pgn);
      if (pg) {
        const k = t.ply, from = Math.max(0, k - 8);
        const mv = pg.moves.slice(from, k).map((m, j) => { const i = from + j; return (i % 2 === 0 ? `${i / 2 + 1}.\u00a0` : j === 0 ? `${Math.floor(i / 2) + 1}…\u00a0` : '') + esc(m.san); }).join(' ');
        const e = rec.pf && rec.pf.e || [], n = Math.max(1, e.length - 1), W = 400, H = 46;
        let path = '';
        if (e.length > 1) {
          path = `M0,${H} ` + e.map((v, i) => `L${(i / n * W).toFixed(1)},${(H - A.winPct(v == null ? 0 : v) / 100 * H).toFixed(1)}`).join(' ') + ` L${W},${H} Z`;
        }
        const mx = (k / n * W).toFixed(1);
        const res = (rec.h && rec.h.Result) || '';
        html = `<div class="sub">So kam es dazu · Partie ${res ? esc(res) : ''}</div><div class="ctxmv">${mv || 'Partiebeginn'} <b style="color:#81b64c">?</b></div>` +
          (path ? `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><rect width="${W}" height="${H}" fill="#403d39"/><path d="${path}" fill="#fff"/><line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#888" stroke-width=".6" stroke-dasharray="3 3"/><line x1="${mx}" y1="0" x2="${mx}" y2="${H}" stroke="#81b64c" stroke-width="3"/></svg>` : '');
      }
    } catch (err) { html = ''; }
    trainCtxCache = { id: t.id, html };
  }
  el.innerHTML = trainCtxCache.html;
}
function renderTrainCard() {
  renderTrainCtx();
  renderTrainCard0();
  fitTrainCard();
}
// Training on the phone: nothing below the task card, the card ends exactly at the bottom of the screen and the page does
// not scroll (body locked via syncScrollLock + class trainfit). Long card text scrolls inside the card.
function fitTrainCard() {
  const b = document.body, el = $('trainCard');
  const on = (b.classList.contains('training') || b.classList.contains('traindone')) && $('viewBoard').style.display !== 'none' && (window.innerWidth < 900 || b.classList.contains('land'));
  const bw = $('boardwrap');
  if (!on) { el.style.minHeight = ''; el.style.height = ''; bw.style.maxWidth = ''; trainFitKey = null; if (b.classList.contains('trainfit')) b.classList.remove('trainfit'); return; }
  const gap = Math.max(10, safeBottom() - 14); // the home indicator only needs a small gap
  const off = scrollLockY != null ? scrollLockY : window.scrollY;
  const availNow = () => Math.floor(window.innerHeight - (el.getBoundingClientRect().top + off) - gap);
  // Board size for every screen (responsive): the board is as big as the width allows, but only so big that the task
  // card still fits completely below it. Where it already fits (e.g. the user's iPhone) nothing changes; on short phones
  // (SE) and wide screens (foldables, iPad upright) the board gets smaller instead of the page being pushed up.
  // Measured once per task and screen size, so the board never changes size while solving.
  const key = window.innerWidth + 'x' + window.innerHeight + '|' + (game ? game.startFen : '');
  if (key !== trainFitKey) {
    trainFitKey = key;
    bw.style.maxWidth = '';
    el.style.minHeight = ''; el.style.height = '';
    const need = Math.max(170, el.offsetHeight), av = availNow();
    if (av < need && !b.classList.contains('land')) bw.style.maxWidth = Math.max(160, bw.offsetWidth - (need - av)) + 'px'; // landscape: card sits next to the board
  }
  const avail = availNow();
  el.style.minHeight = ''; el.style.height = '';
  const h = el.offsetHeight;
  // fits → card fills the rest of the screen; too tall (e.g. long message) → page shifted up just enough to show the
  // card's bottom edge. Either way the page is locked: no scrolling anywhere in „Aus Fehlern lernen“.
  // The board must never move: the card gets exactly the rest of the screen (texts are clamped by CSS so they fit).
  // Only on very small screens (< 150 px left) the page is shifted up as a last resort.
  const y = avail >= 150 ? 0 : Math.max(0, Math.ceil(h - avail));
  el.style.minHeight = '';
  el.style.height = avail >= 150 ? avail + 'px' : '';
  if (!b.classList.contains('trainfit')) b.classList.add('trainfit');
  if ((scrollLockY != null ? scrollLockY : window.scrollY) !== y) scrollToLocked(y);
}
window.addEventListener('resize', () => fitTrainCard());
// the board column changes height when the variation bar appears or wraps → fit again
if (window.ResizeObserver) new ResizeObserver(() => fitTrainCard()).observe(document.querySelector('#viewBoard .main'));
let sabProbe = null, trainFitKey = null;
function safeBottom() {
  if (!sabProbe) { sabProbe = document.createElement('div'); sabProbe.style.cssText = 'position:fixed;left:0;bottom:0;height:0;visibility:hidden;padding-bottom:env(safe-area-inset-bottom)'; document.body.appendChild(sabProbe); }
  return parseFloat(getComputedStyle(sabProbe).paddingBottom) || 0;
}
function renderTrainCard0() {
  if (game && game.play) { renderPlayCard(); return; }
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
    // best move only when it was not the player's own solution (solution shown, or a different equally good move)
    const alt = ok && /genauso gut/.test(trainSt.msg);
    const best = `${taskLine(t).length > 1 ? 'Beste Fortsetzung' : 'Bester Zug'}: ${solutionHtml(t)}`;
    const rvNote = () => { const r = revStore()[t.id]; if (!r) return ''; if (r.due == null) return ' · Sitzt jetzt – keine weitere Wiederholung.'; const d = Math.max(1, Math.round((r.due - Date.now()) / DAYMS)); return ` · Kommt in ${d} ${d === 1 ? 'Tag' : 'Tagen'} wieder.`; };
    const sub = trainReview ? (!ok ? `${best}${rvNote()}` : `${esc(trainSt.msg.replace(/^Richtig!\s*/, '').replace(/^\S+ ist der beste Zug\.\s*/, '') || 'Gut gemacht.')}${rvNote()}`) : !ok ? `${best} · bleibt in deiner Liste` : alt ? `${esc(trainSt.msg.replace(/^Richtig!\s*/, ''))} ${best}` : esc(trainSt.msg.replace(/^Richtig!\s*/, '').replace(/^\S+ ist der beste Zug\.\s*/, '') || 'Gut gemacht.');
    el.innerHTML = `<div class="tsolved"><div class="tsico">${ok ? '✓' : '!'}</div><div><div class="tst">${ok ? 'Aufgabe gelöst!' : 'Mit Lösungshilfe geschafft'}</div><div class="tss">${sub}</div></div></div>
      ${t.why ? `<div class="fbwhy">${esc(t.why)}</div>` : ''}
      <div class="row"><button class="primary" id="bTrNext">${trainIdx + 1 < trainTasks.length ? 'Nächste Aufgabe ›' : 'Fertig'}</button></div>`;
    return;
  }
  el.innerHTML = `<div class="meta"><span>${trainTimed ? 'Unter Zeitdruck · ' : trainReview ? 'Wiederholung · ' : ''}Aufgabe ${trainIdx + 1} von ${trainTasks.length}${trainTimed ? '' : ` · gegen ${esc(opp || '?')}`}</span>${trainTimed ? `<span id="trTimer" class="trtimer">${timedLeft()} s</span>` : `<span>${t.gt ? timeAgo(t.gt) : ''}</span>`}</div>
    <div class="ttask"><span class="ttxt">${nOwn > 1 ? `Beste Fortsetzung für ${side}` : `Finde den besten Zug für ${side}`}</span>${nOwn > 1 ? `<span class="tsteps">Zug ${Math.min(Math.floor(trainSt.step / 2) + 1, nOwn)} von ${nOwn}</span>` : ''}</div>
    <div class="tinfo">${trainSt.msg ? status : `<div class="tplayed" data-replay="1">Gespielt: <b>${esc(t.played)}</b>${badge(t.type)}<span>${esc(info.label)}</span><span class="treplay">nochmal zeigen</span></div>${t.bad ? `<div class="tbad">${esc(t.bad)}</div>` : ''}${status}`}</div>
    <div class="row">${trainSt.done ? '' : `${t.mo && !trainSt.tip ? '<button class="iconbtn" id="bTrTip">Tipp</button>' : ''}<button class="iconbtn" id="bTrHint">Lösung zeigen</button>`}<button class="${trainSt.done ? 'primary' : 'iconbtn'}" id="bTrNext">${trainIdx + 1 < trainTasks.length ? 'Nächste Aufgabe ›' : 'Fertig'}</button></div>`;
}
$('trainCard').onclick = e => {
  if (e.target.closest('[data-replay]')) { const t = trainTasks[trainIdx]; if (t && game && game.trainer && !trainSt.busy && !trainSt.done && trainSt.step === 0) showPlayedMove(t); return; }
  if (e.target.closest('#bTrNext')) {
    if (trainTimed && trainSt.done && !trainSt.shown) trainTimed.ok++;
    if (trainIdx + 1 < trainTasks.length) openTask(trainIdx + 1);
    else { if (trainTimed) drillSave('timed', trainTimed.ok, trainTimed.n); trainTimed = false; trainReview = false; showView('home'); }
    return;
  }
  if (e.target.closest('#bTrTip')) { trainSt.tip = true; renderTrainCard(); return; }
  if (e.target.closest('#bTrHint')) {
    const t = trainTasks[trainIdx];
    if (trainSt.busy) return;
    trainSt.shown = true; trainArrow = taskLine(t)[trainSt.step] || t.best;
    if (trainReview) reviewResult(t, 'shown');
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
// the move played in the game (uci) – shown as a red arrow while the task is open
function playedUci(t) {
  if (t._pu !== undefined) return t._pu;
  let u = null;
  try { const p = C.parseFen(t.fen), m = C.legal(p).find(x => C.san(p, x) === t.played); if (m) u = C.uci(m); } catch (e) { /* ignore */ }
  return (t._pu = u);
}
// solution in SAN, own moves bold: „Qh4+ Kg1 Qxh1“
function solutionHtml(t) {
  const line = taskLine(t); let p, out = [];
  try {
    p = C.parseFen(t.fen);
    line.forEach((u, i) => { const m = C.findMove(p, u); if (!m) throw 0; const s = esc(C.san(p, m)); out.push(i % 2 ? `<span>${s}</span>` : `<b>${s}</b>`); p = C.make(p, m); });
  } catch (e) { /* keep what we have */ }
  return out.join(' ');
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
      if (!trainSt.shown && !trainTimed && !trainReview) { const pr = trainProg(); pr[t.id] = { ok: true, tries: trainSt.tries + 1, at: Date.now() }; LS.set('sa_train', pr); }
      if (trainReview && !trainSt.shown) reviewResult(t, trainSt.tries ? 'later' : 'first');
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
  } else if (t.bestCp != null && !trainSt.shown) {
    // a different move can be just as good (other move order, other winning move): let the engine judge it
    trainSt.busy = true; trainSt.msg = `${san} wird geprüft …`; trainSt.good = true; trainSt.moveAt = Date.now();
    const mv = trainerApply(u);
    renderBoard(); renderTrainCard();
    checkTrainMove(t, mv.fenAfter).then(res => {
      if (!game || !game.trainer || trainTasks[trainIdx] !== t) return;
      trainSt.busy = false;
      if (res.ok) {
        trainSt.done = true; trainSt.step = line.length;
        trainSt.msg = `Richtig! ${san} ist genauso gut.`;
        if (!trainTimed && !trainReview) { const pr = trainProg(); pr[t.id] = { ok: true, tries: trainSt.tries + 1, at: Date.now() }; LS.set('sa_train', pr); }
        if (trainReview) reviewResult(t, trainSt.tries ? 'later' : 'first');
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
  // the evaluation is known (task value) – show it right away instead of 0.00 until the live engine has a result
  const t = trainTasks[trainIdx];
  if (t && t.bestCp != null && !liveCache.has(positions[ply])) {
    const sg = t.color === 'w' ? 1 : -1, mn = /Matt in (\d+)/.exec(t.mo || '');
    const left = mn ? Math.max(1, +mn[1] - Math.floor(trainSt.step / 2)) : null;
    liveCache.set(positions[ply], { lines: [{ cpw: sg * t.bestCp, mate: t.bestCp > 90000 && left ? sg * left : undefined, pv: [] }], depth: 0 });
  }
  document.body.classList.remove('training');
  document.body.classList.add('traindone'); // task card (solved + „Nächste Aufgabe“) stays visible
  renderBoardAndInfo(); renderTrainCard();
}
