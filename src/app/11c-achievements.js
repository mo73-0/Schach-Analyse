// Achievements („Erfolge“, 16.12.2026, idea of the user): trophies in three tiers – bronze (easy, ~40 %), silver (medium, ~40 %),
// gold (a lot of grinding, ~20 %). Everything is computed from data the app already keeps (archive records with st/pf, sa_train,
// sa_drills, sa_crit), so trophies count retroactively. Unlock times are kept in sa_ach {id: time}; newly unlocked ones are shown
// once as a small toast. Start screen card #achCard (between training and clock) opens the window #mAch with all trophies.
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py.

const ACH_TIERS = { b: { name: 'Bronze', color: '#c98a4b' }, s: { name: 'Silber', color: '#b9c3cc' }, g: { name: 'Gold', color: '#e6b422' }, p: { name: 'Platin', color: '#9fdcec' } };
const achIcon = (col, size = 26) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path fill="${col}" d="M7 3h10v2h3a1 1 0 0 1 1 1v2a5 5 0 0 1-4.4 4.96A5.01 5.01 0 0 1 13 15.9V18h3a1 1 0 0 1 1 1v2H7v-2a1 1 0 0 1 1-1h3v-2.1a5.01 5.01 0 0 1-3.6-2.94A5 5 0 0 1 3 8V6a1 1 0 0 1 1-1h3V3zm10 4v3.83A3 3 0 0 0 19 8V7h-2zM5 7v1a3 3 0 0 0 2 2.83V7H5z"/></svg>`;

// per-game numbers for the trophies (memoised per record + profile version)
const achMemo = new Map();
function achGame(rec) {
  if (!rec || !rec.pf || !rec.pf.c || !rec.h) return null;
  const me = (rec.st && rec.st.me) || myColor(rec.h);
  if (!me) return null;
  const key = rec.id + '|' + (rec.pf.at || 0);
  if (achMemo.has(key)) return achMemo.get(key);
  const pf = rec.pf, h = rec.h;
  const blackFirst = /\sb\s/.test(h.FEN || '');
  const own = i => ((i % 2 === 0) !== blackFirst) === (me === 'w');
  let n = 0, blund = 0, mist = 0, bril = 0, great = 0, book = 0, minE = 0, bookRun = true;
  for (let i = 0; i < pf.c.length; i++) {
    const c = pf.c[i];
    if (c == null && i === pf.c.length - 1) break;
    if (c !== 'book') bookRun = false;
    if (!own(i)) continue;
    n++;
    if (c === 'blunder') blund++;
    if (c === 'mistake') mist++;
    if (c === 'brilliant') bril++;
    if (c === 'great') great++;
    if (bookRun && c === 'book') book++;
  }
  for (let i = 0; i < (pf.e || []).length; i++) { const v = pf.e[i]; if (v != null) minE = Math.min(minE, me === 'w' ? v : -v); }
  const res = h.Result === '1-0' ? (me === 'w' ? 1 : 0) : h.Result === '0-1' ? (me === 'b' ? 1 : 0) : h.Result === '1/2-1/2' ? 0.5 : null;
  const last = (pf.e || []).length - 1;
  const mate = res === 1 && pf.term && pf.term[last] === 'mate';
  const acc = rec.st ? (me === 'w' ? rec.st.aw : rec.st.ab) : null;
  const site = /lichess/i.test(h.Site || '') ? 'li' : /chess\.com/i.test(h.Site || '') ? 'cc' : 'x';
  const base = parseInt(String(h.TimeControl || '').split('+')[0], 10);
  const tc = isNaN(base) ? 'x' : base < 180 ? 'bullet' : base < 600 ? 'blitz' : 'rapid';
  const elo = parseInt(me === 'w' ? h.WhiteElo : h.BlackElo, 10);
  const r = { t: gameTime(rec), n, blund, mist, bril, great, book, minE, res, mate, acc: acc == null ? null : acc, site, tc, elo: isNaN(elo) ? null : elo };
  if (achMemo.size > 4000) achMemo.clear();
  achMemo.set(key, r);
  return r;
}
const dayKey = t => { const d = new Date(t); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
function longestDayStreak(times) {
  const days = [...new Set(times.map(dayKey))].map(k => new Date(Math.floor(k / 10000), Math.floor(k / 100) % 100 - 1, k % 100).getTime()).sort((a, b) => a - b);
  let best = 0, cur = 0, prev = null;
  for (const d of days) { cur = prev != null && Math.round((d - prev) / 86400000) === 1 ? cur + 1 : 1; best = Math.max(best, cur); prev = d; }
  return best;
}
// everything the trophies need, in one pass
function achData() {
  const gs = storedGames().map(achGame).filter(Boolean).sort((a, b) => a.t - b.t); // oldest first
  const full = gs.filter(g => g.n >= 20); // „real“ games for accuracy/clean-game trophies
  let run = 0, bestRun = 0;
  for (const g of gs) { if (g.n < 10) continue; run = g.blund === 0 ? run + 1 : 0; bestRun = Math.max(bestRun, run); }
  const tr = trainProg(), solvedT = Object.values(tr).filter(x => x && x.ok).map(x => x.at || 0);
  const dl = drillLog(), rounds = [];
  for (const k of Object.keys(dl)) for (const r of dl[k] || []) rounds.push(Object.assign({ k }, r));
  const crit = LS.get('sa_crit', []);
  const trainTimes = solvedT.filter(Boolean).concat(rounds.map(r => r.t).filter(Boolean), crit.map(r => r.t).filter(Boolean));
  const perDay = {}; for (const t of solvedT) if (t) perDay[dayKey(t)] = (perDay[dayKey(t)] || 0) + 1;
  const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;
  // first vs. last block only counts when the blocks lie at least 30 days apart (no „progress“ within one marathon day)
  const apart = (x, y) => x.length && y.length && Math.min(...y.map(g => g.t)) - Math.max(...x.map(g => g.t)) >= 30 * 86400000;
  const ag = gs.filter(g => g.acc != null);
  const accGain = ag.length >= 100 && apart(ag.slice(0, 50), ag.slice(-50)) ? avg(ag.slice(-50).map(g => g.acc)) - avg(ag.slice(0, 50).map(g => g.acc)) : null;
  const blunderHalf = full.length >= 40 && apart(full.slice(0, 20), full.slice(-20)) ? { first: avg(full.slice(0, 20).map(g => g.blund)), last: avg(full.slice(-20).map(g => g.blund)) } : null;
  // rating gain per platform + time class: best later rating minus the rating of the first analysed game
  let eloGain = 0;
  const firstElo = {};
  for (const g of gs) {
    if (g.elo == null) continue;
    const k = g.site + g.tc;
    if (firstElo[k] == null) firstElo[k] = g.elo; else eloGain = Math.max(eloGain, g.elo - firstElo[k]);
  }
  const quiz = rounds.filter(r => !['convert', 'defend', 'endgame', 'timed'].includes(r.k));
  const play = rounds.filter(r => ['convert', 'defend', 'endgame'].includes(r.k));
  return {
    games: gs.length, solved: solvedT.length, bestRun,
    maxAcc: Math.max(0, ...full.map(g => g.acc || 0)),
    clean: full.some(g => g.blund === 0), noMistake: full.some(g => g.blund === 0 && g.mist === 0),
    book: Math.max(0, ...gs.map(g => g.book)),
    bril: gs.reduce((s, g) => s + g.bril, 0), great: gs.reduce((s, g) => s + g.great, 0),
    mate: gs.some(g => g.mate), comeback: gs.some(g => g.res === 1 && g.minE <= -300),
    sites: new Set(gs.map(g => g.site).filter(s => s !== 'x')).size,
    rounds: rounds.length + crit.filter(c => !rounds.some(r => r.k === 'crit' && r.t === c.t)).length,
    perfectQuiz: quiz.some(r => r.n >= 10 && r.ok === r.n), critBest: Math.max(0, ...crit.map(c => c.ok || 0)),
    drillKinds: new Set(rounds.map(r => r.k).concat(crit.length ? ['crit'] : [])).size,
    playPerfect: play.some(r => r.n >= 5 && r.ok === r.n),
    streak: longestDayStreak(trainTimes), dayMax: Math.max(0, ...Object.values(perDay)),
    accGain, blunderHalf, eloGain,
  };
}
// the trophies: id, tier, title, description, and a check returning [current, target] (done when current ≥ target)
const ACH = [
  // Bronze – easy
  { id: 'ana1', t: 'b', title: 'Erste Analyse', d: 'Analysiere deine erste Partie.', p: D => [D.games, 1] },
  { id: 'ana25', t: 'b', title: 'Am Ball', d: 'Analysiere 25 Partien.', p: D => [D.games, 25] },
  { id: 'sol1', t: 'b', title: 'Aus Fehlern gelernt', d: 'Löse deine erste Aufgabe in „Aus Fehlern lernen“.', p: D => [D.solved, 1] },
  { id: 'sol25', t: 'b', title: 'Fleißig', d: 'Löse 25 Aufgaben.', p: D => [D.solved, 25] },
  { id: 'clean1', t: 'b', title: 'Saubere Partie', d: 'Eine Partie mit mindestens 20 eigenen Zügen ohne Patzer.', p: D => [+D.clean, 1] },
  { id: 'acc80', t: 'b', title: 'Präzise', d: 'Mindestens 80 % Genauigkeit in einer Partie (ab 20 Zügen).', p: D => [Math.round(D.maxAcc), 80], unit: ' %' },
  { id: 'round1', t: 'b', title: 'Aufgewärmt', d: 'Schließe deine erste Übungsrunde ab.', p: D => [D.rounds, 1] },
  { id: 'book8', t: 'b', title: 'Vorbereitet', d: 'Spiele in einer Partie 8 eigene Züge lang Theorie.', p: D => [D.book, 8] },
  { id: 'run3', t: 'b', title: 'Konzentriert', d: '3 Partien am Stück ohne Patzer.', p: D => [D.bestRun, 3] },
  { id: 'days3', t: 'b', title: 'Dranbleiben', d: 'Trainiere an 3 Tagen hintereinander (Aufgaben oder Übungen).', p: D => [D.streak, 3], unit: ' Tagen' },
  { id: 'mate', t: 'b', title: 'Schachmatt', d: 'Gewinne eine analysierte Partie durch Matt.', p: D => [+D.mate, 1] },
  { id: 'great1', t: 'b', title: 'Großartig!', d: 'Spiele einen großartigen Zug (!).', p: D => [D.great, 1] },
  { id: 'day5', t: 'b', title: 'Trainingstag', d: 'Löse 5 Aufgaben an einem Tag.', p: D => [D.dayMax, 5] },
  { id: 'sites', t: 'b', title: 'Zwei Bühnen', d: 'Analysiere Partien von chess.com und von Lichess.', p: D => [D.sites, 2] },
  { id: 'crit7', t: 'b', title: 'Gespür', d: 'Erkenne in einer Runde „Kritische Momente“ mindestens 7 von 10 richtig.', p: D => [D.critBest, 7] },
  // Silver – medium
  { id: 'ana100', t: 's', title: 'Hundert', d: 'Analysiere 100 Partien.', p: D => [D.games, 100] },
  { id: 'sol100', t: 's', title: 'Lernmaschine', d: 'Löse 100 Aufgaben.', p: D => [D.solved, 100] },
  { id: 'run5', t: 's', title: 'Fehlerfrei', d: '5 Partien am Stück ohne Patzer.', p: D => [D.bestRun, 5] },
  { id: 'acc90', t: 's', title: 'Scharfschütze', d: 'Mindestens 90 % Genauigkeit in einer Partie (ab 20 Zügen).', p: D => [Math.round(D.maxAcc), 90], unit: ' %' },
  { id: 'bril1', t: 's', title: 'Brillant!', d: 'Spiele einen brillanten Zug (!!).', p: D => [D.bril, 1] },
  { id: 'perfect', t: 's', title: 'Zehn von zehn', d: 'Eine Übungsrunde komplett richtig.', p: D => [+D.perfectQuiz, 1] },
  { id: 'kinds', t: 's', title: 'Allrounder', d: 'Mach jede der 12 Übungen mindestens einmal.', p: D => [D.drillKinds, 12] },
  { id: 'comeback', t: 's', title: 'Aufholjagd', d: 'Gewinne eine Partie, in der du schon 3 Bauern oder mehr zurücklagst.', p: D => [+D.comeback, 1] },
  { id: 'days7', t: 's', title: 'Eine Woche', d: 'Trainiere an 7 Tagen hintereinander.', p: D => [D.streak, 7], unit: ' Tagen' },
  { id: 'nomist', t: 's', title: 'Makellos', d: 'Eine Partie (ab 20 Zügen) ohne Fehler und ohne Patzer.', p: D => [+D.noMistake, 1] },
  { id: 'book12', t: 's', title: 'Theoretiker', d: 'Spiele in einer Partie 12 eigene Züge lang Theorie.', p: D => [D.book, 12] },
  { id: 'playall', t: 's', title: 'Ausgespielt', d: 'Schaffe in einer Ausspiel-Übung alle 5 Stellungen.', p: D => [+D.playPerfect, 1] },
  { id: 'lessblund', t: 's', title: 'Weniger Patzer', d: 'In deinen letzten 20 Partien halb so viele Patzer wie in deinen ersten 20 (mindestens einen Monat auseinander).',
    p: D => D.blunderHalf ? [D.blunderHalf.last <= D.blunderHalf.first / 2 ? 1 : 0, 1] : [0, 1] },
  { id: 'elo100', t: 's', title: 'Aufsteiger', d: 'Deine Wertung liegt 100 Punkte über der in deiner ersten analysierten Partie (gleiche Plattform und Bedenkzeit).', p: D => [D.eloGain, 100] },
  // Gold – grinding
  { id: 'ana1000', t: 'g', title: 'Archivar', d: 'Analysiere 1000 Partien.', p: D => [D.games, 1000] },
  { id: 'sol500', t: 'g', title: 'Meisterschüler', d: 'Löse 500 Aufgaben.', p: D => [D.solved, 500] },
  { id: 'run15', t: 'g', title: 'Eiserne Nerven', d: '15 Partien am Stück ohne Patzer.', p: D => [D.bestRun, 15] },
  { id: 'days30', t: 'g', title: 'Ein Monat', d: 'Trainiere an 30 Tagen hintereinander.', p: D => [D.streak, 30], unit: ' Tagen' },
  { id: 'accup', t: 'g', title: 'Spürbar besser', d: 'Deine Genauigkeit der letzten 50 Partien liegt 10 Punkte über der deiner ersten 50 (mindestens einen Monat auseinander).',
    p: D => [D.accGain == null ? 0 : Math.max(0, Math.round(D.accGain)), 10], unit: ' Punkten' },
  { id: 'bril5', t: 'g', title: 'Künstler', d: 'Spiele insgesamt 5 brillante Züge.', p: D => [D.bril, 5] },
  // Platinum – everything else done (computed in achEval)
  { id: 'platin', t: 'p', title: 'Vollendet', d: 'Schalte alle anderen Erfolge frei.', meta: true, p: () => [0, 1] },
  { id: 'elo300', t: 'g', title: 'Durchbruch', d: 'Deine Wertung liegt 300 Punkte über der in deiner ersten analysierten Partie (gleiche Plattform und Bedenkzeit).', p: D => [D.eloGain, 300] },
];
// evaluate all trophies; remembers unlock times, returns the newly unlocked ones
function achEval() {
  let changed = false;
  const D = achData(), seen = LS.get('sa_ach', null), store = seen || { _init: Date.now() }, fresh = [];
  // retroactive: during the first two minutes (archive still being enriched in the background) unlocks stay silent
  const quiet = !seen || Date.now() - (store._init || 0) < 120000;
  const others = ACH.filter(a => !a.meta), doneOthers = others.filter(a => { const [c, g] = a.p(D); return c >= g; }).length;
  const list = ACH.map(a => {
    const [cur, goal] = a.meta ? [doneOthers, others.length] : a.p(D), done = cur >= goal;
    if (done && !store[a.id]) { store[a.id] = Date.now(); if (!quiet) fresh.push(a); else changed = true; }
    return Object.assign({}, a, { cur: Math.max(0, cur), goal, done, at: store[a.id] || null });
  });
  if (!seen || fresh.length || changed) LS.set('sa_ach', store); // first run: everything earned so far counts silently (retroactive)
  return { list, fresh };
}
function renderAchCard() {
  const el = $('achCard'); if (!el) return;
  if (!archiveReady) { el.style.visibility = 'hidden'; return; }
  el.style.visibility = '';
  const { list, fresh } = achEval();
  const done = list.filter(a => a.done);
  const last = done.slice().sort((a, b) => (b.at || 0) - (a.at || 0))[0];
  const tierCount = t => done.filter(a => a.t === t).length;
  el.innerHTML = `<span class="clkico">${achIcon(last ? ACH_TIERS[last.t].color : '#888', 30)}</span><span><b>Erfolge</b>` +
    `<small>${done.length} von ${list.length} · ${tierCount('p') ? `<span style="color:${ACH_TIERS.p.color}">Platin</span> · ` : ''}<span style="color:${ACH_TIERS.g.color}">${tierCount('g')}</span> Gold · <span style="color:${ACH_TIERS.s.color}">${tierCount('s')}</span> Silber · <span style="color:${ACH_TIERS.b.color}">${tierCount('b')}</span> Bronze</small>` +
    `</span><span class="clkarr">›</span>`;
  fresh.forEach((a, k) => setTimeout(() => achToast(a), 600 + k * 2600));
}
const fmtAch = (v, a) => (a.goal === 1 ? (v >= 1 ? '1' : '0') : String(Math.min(v, a.goal)));
function achToast(a) {
  const t = document.createElement('div');
  t.className = 'achtoast';
  t.innerHTML = `${achIcon(ACH_TIERS[a.t].color, 28)}<span><small>Erfolg freigeschaltet · ${ACH_TIERS[a.t].name}</small><b>${esc(a.title)}</b></span>`;
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('on'));
  setTimeout(() => { t.classList.remove('on'); setTimeout(() => t.remove(), 400); }, 2300);
}
function openAch() {
  const { list } = achEval();
  const date = t => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
  const row = a => {
    const pct = Math.min(100, Math.round(a.cur / a.goal * 100));
    return `<div class="achrow${a.done ? ' done' : ''}"><span class="achic">${achIcon(a.done ? ACH_TIERS[a.t].color : '#55524d', 30)}</span><span class="achtx"><b>${esc(a.title)}</b>` +
      `<small>${esc(a.d)}</small>` +
      (a.done ? `<small class="achok">Erreicht${a.at ? ' am ' + date(a.at) : ''}</small>`
        : a.goal > 1 ? `<span class="achbar"><i style="width:${pct}%"></i></span><small>${fmtAch(a.cur, a)} von ${a.goal}${a.unit || ''}</small>` : '') +
      `</span></div>`;
  };
  $('achAll').innerHTML = ['b', 's', 'g', 'p'].map(t => {
    const l = list.filter(a => a.t === t);
    return `<div class="trgrp" style="color:${ACH_TIERS[t].color}">${ACH_TIERS[t].name} · ${l.filter(a => a.done).length} von ${l.length}</div>` + l.map(row).join('');
  }).join('');
  openModal('mAch');
}
$('achCard').addEventListener('click', openAch);
