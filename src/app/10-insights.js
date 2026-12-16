// Deeper analysis „Dein Spiel“ (UI for src/insights.js).
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py.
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
      const oacc = rec.st && me ? (me === 'w' ? rec.st.ab : rec.st.aw) : null;
      r = { gm, f, t, oacc, s: f && me ? Insights.summary(f, gm, { acc, t }) : null };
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
const INS_TABS = [['err', 'Fehler'], ['time', 'Zeit'], ['prog', 'Fortschritt'], ['pat', 'Muster'], ['style', 'Stil']];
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
// „im Oktober“ / „im Oktober 2025“ for the older comparison block
function prWhen(t) {
  const d = new Date(t), same = d.getFullYear() === new Date().getFullYear();
  return 'im ' + d.toLocaleDateString('de-DE', same ? { month: 'long' } : { month: 'long', year: 'numeric' });
}
function activeGoals() { return LS.get(INS_GOAL_KEY, ['noblunder']); }
// what to do about the biggest cause (improvement focus)
const CAUSE_TIP = {
  hung: 'Bevor du ziehst: Kurz prüfen, ob jede deiner Figuren gedeckt ist – und ob dein Zug eine Figur ungeschützt zurücklässt.',
  threat: 'Nach jedem Zug deines Gegners fragen: Was will er damit? Erst dann deinen eigenen Plan weiterverfolgen.',
  mate: 'Achte auf deinen König: Nach jedem Gegnerzug alle Schachgebote prüfen, die er als Nächstes hat.',
  calc: 'Bei Schlagabtausch bis zum Ende rechnen: Wer schlägt zuletzt, und was bleibt übrig?',
  missed: 'Suche bei jedem Zug zuerst nach Schachs, Schlägen und Drohungen – für dich und für deinen Gegner.',
  positional: 'In ruhigen Stellungen: Welche deiner Figuren steht am schlechtesten? Verbessere sie, statt planlos zu ziehen.',
};
const PIECE_LOST = { q: 'die Dame', r: 'Türme', b: 'Läufer', n: 'Springer', p: 'Bauern' };
// everything the view needs, computed once per render
function insData(all) {
  const gs = all.slice(0, INS_CAUSE_GAMES), rows = all.filter(r => r.s), sums = rows.map(r => r.s);
  const cs = Insights.causeStats(gs.map(r => r.f));
  const lm = Insights.lossMap(gs.map(r => r.f));
  const pr = Insights.progress(sums, rows.map(r => r.f)); // long-term: last 30 vs 30 games ≥ 100 games and ≥ 30 days back
  const beh = Insights.behaviour(sums, t => new Date(t).getHours());
  const top = Insights.CAUSE_ORDER.filter(c => cs.byCause[c].n).sort((a, b) => cs.byCause[b].lost - cs.byCause[a].lost)[0] || null;
  return { all, gs, sums, cs, lm, pr, beh, top };
}
// behaviour patterns as plain sentences; only what the data supports. tone: good | bad | info
function patternStatements(b) {
  const out = [];
  if (b.convert.n >= 4) {
    const r = b.convert.won / b.convert.n;
    if (r >= 0.85) out.push({ tone: 'good', text: `Klar gewonnene Stellungen bringst du sicher nach Hause (${b.convert.won} von ${b.convert.n}).` });
    else if (r < 0.7) out.push({ tone: 'bad', text: `Aus klar gewonnenen Stellungen gewinnst du nur ${b.convert.won} von ${b.convert.n} – hier verschenkst du Punkte.` });
  }
  if (b.defend.n >= 4 && b.defend.saved / b.defend.n >= 0.3) out.push({ tone: 'good', text: `Du kämpfst gut: ${b.defend.saved} von ${b.defend.n} klar verlorenen Stellungen hast du noch gerettet.` });
  const d1 = Insights.differs(b.afterLoss, b.afterWin);
  if (d1 && !d1.same) out.push(d1.dAcc < 0 || (!d1.dAcc && d1.dScore < 0)
    ? { tone: 'bad', text: `Nach einer Niederlage spielst du schlechter${d1.dAcc ? ` (${Math.abs(Math.round(d1.dAcc))} Punkte ungenauer)` : ''} – eine kurze Pause kann helfen.` }
    : { tone: 'good', text: 'Nach einer Niederlage spielst du sogar besser – du lässt dich nicht unterkriegen.' });
  else if (d1 && d1.same) out.push({ tone: 'good', text: 'Niederlagen bringen dich nicht aus dem Tritt.' });
  const d2 = Insights.differs(b.late, b.early);
  if (d2 && !d2.same) out.push(d2.dAcc < 0 || (!d2.dAcc && d2.dScore < 0)
    ? { tone: 'bad', text: `Ab der 3. Partie am Stück lässt du nach${d2.dAcc ? ` (${Math.abs(Math.round(d2.dAcc))} Punkte ungenauer)` : ''} – nach zwei Partien eine Pause einlegen.` }
    : { tone: 'good', text: 'Je länger du spielst, desto besser wirst du – du brauchst etwas Anlauf.' });
  const hrs = b.hours.filter(x => x.n >= 8 && x.acc != null).sort((a, c) => c.acc - a.acc);
  if (hrs.length >= 2 && hrs[0].acc - hrs[hrs.length - 1].acc >= 4) out.push({ tone: 'info', text: `Am genauesten spielst du ${hrs[0].l.split(' (')[0].toLowerCase()}, am ungenauesten ${hrs[hrs.length - 1].l.split(' (')[0].toLowerCase()} (${Math.round(hrs[0].acc - hrs[hrs.length - 1].acc)} Punkte Unterschied).` });
  const tcs = b.tcs.filter(x => x.n >= 8 && x.acc != null).sort((a, c) => c.acc - a.acc);
  if (tcs.length >= 2 && tcs[0].acc - tcs[tcs.length - 1].acc >= 4) out.push({ tone: 'info', text: `Im ${tcs[0].l} spielst du deutlich genauer als im ${tcs[tcs.length - 1].l} (${Math.round(tcs[0].acc - tcs[tcs.length - 1].acc)} Punkte).` });
  const st = b.strength.find(x => x.k === 'stronger');
  if (st && st.n >= 8 && st.score >= 0.45) out.push({ tone: 'good', text: `Gegen stärkere Gegner holst du ${Math.round(st.score * 100)} % der Punkte – du spielst oft über deiner Wertung.` });
  const weakEnd = b.ends.filter(x => x.n >= 5 && x.score != null && x.score < 0.35).sort((a, c) => a.score - c.score)[0];
  if (weakEnd) out.push({ tone: 'bad', text: `${weakEnd.l} sind eine Baustelle: nur ${Math.round(weakEnd.score * 100)} % der Punkte in ${weakEnd.n} Partien.` });
  return out;
}
// the 3–5 most important findings (top of the view)
function keyFindings(d) {
  const out = [];
  if (d.top) {
    const x = d.cs.byCause[d.top];
    let t = `Die meisten Punkte verlierst du durch „${Insights.CAUSES[d.top].label}“ (${pct(x.lost, d.cs.lost)} %)`;
    if (['hung', 'threat', 'calc'].includes(d.top) && d.lm.n >= 3) {
      const pk = Object.keys(d.lm.pieces).sort((a, b) => d.lm.pieces[b] - d.lm.pieces[a])[0];
      if (pk && d.lm.pieces[pk] >= 2) t += ` – am häufigsten trifft es ${PIECE_LOST[pk]}`;
    }
    out.push({ tone: 'bad', text: t + '.', tab: 'err' });
  }
  if (d.pr.enough) {
    const [a0, a1] = d.pr.acc, [b0, b1] = d.pr.blunders;
    const drop = d.pr.causes.filter(c => c.before - c.now >= 0.1).sort((a, b) => (b.before - b.now) - (a.before - a.now))[0];
    if (a0 != null && a1 != null && a0 - a1 >= 3) out.push({ tone: 'good', text: `Du wirst genauer: im Schnitt ${Math.round(a0)} statt ${Math.round(a1)} ${prWhen(d.pr.then)}.`, tab: 'prog' });
    else if (b0 != null && b1 != null && b1 - b0 >= 0.3) out.push({ tone: 'good', text: `Weniger Patzer als ${prWhen(d.pr.then)}: ${b0.toFixed(1).replace('.', ',')} statt ${b1.toFixed(1).replace('.', ',')} pro Partie.`, tab: 'prog' });
    else if (drop) out.push({ tone: 'good', text: `„${Insights.CAUSES[drop.c].label}“ passiert dir seltener als ${prWhen(d.pr.then)} (${Math.round(drop.now * 100)} % statt ${Math.round(drop.before * 100)} %).`, tab: 'prog' });
    else if (a0 != null && a1 != null && a1 - a0 >= 3) out.push({ tone: 'bad', text: `Zuletzt etwas ungenauer: im Schnitt ${Math.round(a0)} statt ${Math.round(a1)} ${prWhen(d.pr.then)}.`, tab: 'prog' });
  }
  if (d.cs.time.games >= INS_MIN_GAMES && d.cs.lost > 0 && d.cs.time.lost / d.cs.lost >= 0.25)
    out.push({ tone: 'bad', text: `${pct(d.cs.time.lost, d.cs.lost)} % deiner verlorenen Punkte entstehen in Zeitnot – teil dir die Bedenkzeit besser ein.`, tab: 'time' });
  const pats = patternStatements(d.beh);
  pats.filter(p => p.tone === 'bad').concat(pats.filter(p => p.tone === 'good')).slice(0, 2).forEach(p => out.push({ ...p, tab: 'pat' }));
  return out.slice(0, 5);
}
const toneDot = t => `<i class="kdot ${t}"></i>`;
function renderInsights() {
  const el = $('viewInsights');
  const all = insGames(INS_BEH_GAMES);
  let h = `<h2 class="institle">Dein Spiel</h2>`;
  if (all.length < INS_MIN_GAMES) {
    el.innerHTML = h + `<div class="card"><div class="hint" style="margin:0">Noch ${INS_MIN_GAMES - all.length} analysierte ${INS_MIN_GAMES - all.length === 1 ? 'Partie' : 'Partien'} bis zur ersten Auswertung. Analysiere Partien aus „Zuletzt gespielt“.</div></div>`;
    return;
  }
  const d = insData(all);
  const kf = keyFindings(d);
  h += `<div class="card kfind"><h3>Das Wichtigste</h3>${kf.map(k => `<div class="kf" data-it="${k.tab}">${toneDot(k.tone)}<span>${esc(k.text)}</span><span class="kpgo">›</span></div>`).join('') || note('Noch keine deutlichen Erkenntnisse.')}` +
    (d.top ? `<div class="knext"><b>Dein nächster Schritt</b><div>${esc(CAUSE_TIP[d.top])}${causeTaskFilter(d.top) && buildTasks().filter(causeTaskFilter(d.top)).length ? ` In „Aus Fehlern lernen“ kannst du genau das gezielt üben.` : ''}</div></div>` : '') + `</div>`;
  h += `<div class="seg instabs">${INS_TABS.map(([k, l]) => `<button data-it="${k}" class="${insTab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  h += `<div class="instab">${({ err: insErrors, time: insTime, prog: insProgress, pat: insPatterns, style: insStyle }[insTab] || insErrors)(d)}</div>`;
  el.innerHTML = h;
}
function insErrors(d) {
  const { gs, cs, lm } = d;
  const COL = { hung: '#fa412d', threat: '#ff7769', mate: '#c33', calc: '#ffa459', missed: '#5c9ee6', positional: '#c9b458' };
  let h = '', b = '';
  if (!cs.errors) b += note('Keine nennenswerten Fehler gefunden.');
  for (const c of Insights.CAUSE_ORDER) {
    const x = cs.byCause[c]; if (!x.n) continue;
    const p = pct(x.lost, cs.lost), open = insOpen === c;
    b += `<div class="irow${open ? ' open' : ''}" data-ic="${c}"><span class="il">${esc(Insights.CAUSES[c].label)}</span>${insBar(p, COL[c])}<span class="ip">${p} %</span></div>`;
    if (open) b += `<div class="idet"><div>${esc(Insights.CAUSES[c].desc)}</div><div class="itip">${esc(CAUSE_TIP[c])}</div><div class="sub">${x.n} Fehler · Beispiele aus deinen Partien:</div>` +
      x.ex.slice(0, 5).map(e => `<button class="iex" data-gid="${esc(e.id)}" data-gply="${e.ply + 1}"><b>Zug ${Math.floor(e.ply / 2) + 1}</b> gegen ${esc((e.side === 'w' ? e.h.Black : e.h.White) || '?')}<span class="sub"> · ${esc(A.CLASSES[e.type] ? A.CLASSES[e.type].label : '')}</span></button>`).join('') + `</div>`;
  }
  h += card('Was dich Punkte kostet', `letzte ${gs.length} Partien`, b + (cs.errors ? note('Tippe auf eine Zeile für Erklärung, Tipp und Beispiele.') : ''));
  h += insDuel(d);
  if (lm.n >= 3) {
    const P = [['q', 'Dame'], ['r', 'Turm'], ['b', 'Läufer'], ['n', 'Springer'], ['p', 'Bauer']];
    let b2 = P.filter(([k]) => lm.pieces[k]).map(([k, l]) => `<div class="irow"><span class="il">${l}</span>${insBar(pct(lm.pieces[k], lm.n), '#fa412d')}<span class="ip">${lm.pieces[k]}×</span></div>`).join('');
    if (insShowMap) {
      const max = Math.max(...lm.squares, 1), shade = {};
      lm.squares.forEach((v, s) => { if (v) shade[s] = 0.25 + 0.6 * v / max; });
      b2 += `<div class="mbwrap" style="margin-top:10px">${miniBoard('8/8/8/8/8/8/8/8 w - - 0 1', 'w', { shade, noPieces: true })}</div>` + note('Felder, auf denen deine Figuren verloren gingen – aus deiner Sicht, bei Schwarz gespiegelt.');
    }
    b2 += `<button class="linkbtn" data-map="1" style="margin-top:8px">${insShowMap ? 'Gefahrenfelder ausblenden' : 'Gefahrenfelder auf dem Brett zeigen ›'}</button>`;
    h += card('Welche Figuren du verlierst', `${lm.n}×`, b2);
  }
  const ph = cs.phases, tot = ph.open + ph.mid + ph.end;
  if (tot > 0) {
    const PH = [['open', 'Eröffnung'], ['mid', 'Mittelspiel'], ['end', 'Endspiel']];
    let b3 = PH.map(([k, l]) => `<div class="irow"><span class="il">${l}</span>${insBar(pct(ph[k], tot), '#81b64c')}<span class="ip">${pct(ph[k], tot)} %</span></div>`).join('');
    if (cs.time.games >= INS_MIN_GAMES) b3 += `<div class="irow"><span class="il">In Zeitnot</span>${insBar(pct(cs.time.lost, cs.lost), '#ffa459')}<span class="ip">${pct(cs.time.lost, cs.lost)} %</span></div>`;
    const sums = gs.map(r => r.s).filter(Boolean), fe = sums.map(x => x.firstErr).filter(x => x != null);
    const lines = [];
    if (fe.length) lines.push(`Dein erster grober Fehler kommt im Schnitt in Zug ${Math.round(fe.reduce((a, c) => a + c, 0) / fe.length)}.`);
    h += card('Wann es passiert', '', b3 + (lines.length ? note(lines.join(' ')) : ''));
  }
  return h;
}
// you vs. the opponents of your last 20 games: where you lose more (or less) than the people you actually play against
const DUEL_GAMES = 20;
function insDuel(d) {
  const rs = d.all.slice(0, DUEL_GAMES);
  if (rs.length < 10) return '';
  const D = Insights.duel(rs.map(r => r.f), rs.map(r => ({ me: r.s ? r.s.acc : null, opp: r.oacc })));
  const me = D.me, op = D.opp;
  const n1 = v => (v == null ? '–' : v.toFixed(1).replace('.', ','));
  const pts = v => (v == null ? '–' : (v * 100).toFixed(0)); // lost expected points per game ×100 = „Punkte“ per 100 games
  // row: label | you | opponents; lowerBetter → green when you are clearly better
  const rows = [];
  const row = (l, a, b, fmt, lowerBetter, thr, kind = 'gen') => {
    if (a == null || b == null) return;
    const diff = lowerBetter ? b - a : a - b, cls = Math.abs(diff) < thr ? '' : diff > 0 ? ' up' : ' down';
    rows.push({ l, diff, thr, cls, kind, html: `<div class="prow duel"><span class="pl">${l}</span><span class="pv${cls}">${fmt(a)}</span><span class="pb">${fmt(b)}</span></div>` });
  };
  row('Genauigkeit', me.acc, op.acc, v => Math.round(v), false, 3);
  row('Patzer pro Partie', me.blunders, op.blunders, n1, true, 0.3);
  row('Fehler pro Partie', me.mistakes, op.mistakes, n1, true, 0.3);
  row('Erster grober Fehler', me.first, op.first, v => 'Zug ' + Math.round(v), false, 3);
  const P = [['open', 'Verlust in der Eröffnung'], ['mid', 'Verlust im Mittelspiel'], ['end', 'Verlust im Endspiel']];
  P.forEach(([k, l]) => row(l, me.phase[k], op.phase[k], pts, true, 0.04, 'phase'));
  Insights.CAUSE_ORDER.forEach(c => { if ((me.cause[c] || 0) + (op.cause[c] || 0) > 0.02) row(Insights.CAUSES[c].label, me.cause[c], op.cause[c], pts, true, 0.04, 'cause'); });
  // statements: biggest edge and biggest gap (only clear differences)
  const lab = r => r.l.replace(/^Verlust /, '');
  // prefer something concrete (a cause or a phase) over general numbers
  const pickBy = (cls, dir) => { const c = rows.filter(r => r.cls === cls).sort((a, b) => dir * (b.diff / b.thr - a.diff / a.thr)); return c.find(r => r.kind !== 'gen') || c[0]; };
  const worse = pickBy(' down', -1), better = pickBy(' up', 1);
  const st = [];
  if (better) st.push(`<div class="kf">${'<i class="kdot good"></i>'}<span>Stärker als deine Gegner: <b>${esc(lab(better))}</b>.</span></div>`);
  if (worse) st.push(`<div class="kf">${'<i class="kdot bad"></i>'}<span>Hier verlierst du mehr als deine Gegner: <b>${esc(lab(worse))}</b>.</span></div>`);
  const head = `<div class="prow duel dhead"><span class="pl"></span><span class="pv">Du</span><span class="pb">Gegner</span></div>`;
  return card('Du gegen deine Gegner', `deine letzten ${rs.length} Partien`, (st.length ? `<div class="kfind" style="margin-bottom:8px">${st.join('')}</div>` : '') + head + rows.map(r => r.html).join('') +
    note('Verlust = verlorene Gewinnchancen pro Partie (in Punkten von 100). Grün: du bist hier klar besser, rot: klar schlechter.'));
}
// time management: how you use your clock (last 50 games with clock data)
function insTime(d) {
  const T = Insights.timeStats(d.gs.map(r => ({ f: r.f, gm: r.gm })));
  if (T.games < INS_MIN_GAMES) return card('Zeit', '', note(`Für die Zeit-Auswertung braucht es Partien mit Uhrzeiten (online-Partien von chess.com oder Lichess) – zurzeit ${T.games}, nötig sind ${INS_MIN_GAMES}.`));
  const me = T.me, op = T.opp, sec = v => (v == null ? '–' : fmtSec(v));
  const st = [];
  // statements only when clearly supported
  if (me.nCrit >= 12 && me.nRoutine >= 12 && me.crit != null && me.routine != null) {
    if (me.crit <= me.routine * 1.25) st.push({ tone: 'bad', text: `In kritischen Stellungen (nur ein guter Zug) nimmst du dir kaum mehr Zeit als in einfachen: ${sec(me.crit)} statt ${sec(me.routine)}. Genau dort lohnt sich Nachdenken.` });
    else if (me.crit >= me.routine * 2) st.push({ tone: 'good', text: `In kritischen Stellungen nimmst du dir deutlich mehr Zeit (${sec(me.crit)} statt ${sec(me.routine)}) – gut so.` });
  }
  const bf = T.buckets.fast, bn = T.buckets.normal, bl = T.buckets.long;
  if (bf.n >= 30 && bn.n >= 30 && bn.rate > 0 && bf.rate >= bn.rate * 1.5)
    st.push({ tone: 'bad', text: `Bei schnellen Zügen machst du ${(bf.rate / bn.rate).toFixed(1).replace('.', ',')}-mal so oft einen groben Fehler wie bei normalem Tempo.` });
  if (bl.n >= 20 && bn.n >= 30 && bl.rate != null && bn.rate != null && bl.rate >= bn.rate * 1.5)
    st.push({ tone: 'info', text: `Nach langem Nachdenken unterlaufen dir öfter Fehler – meist sind das schon schwierige Stellungen. Hilft: Kandidatenzüge aufschreiben statt im Kreis rechnen.` });
  const pt = me.phase, tot = (pt.open || 0) + (pt.mid || 0) + (pt.end || 0);
  if (pt.open != null && op.phase.open != null && pt.open >= op.phase.open * 1.5 && pt.open >= 3)
    st.push({ tone: 'bad', text: `In der Eröffnung brauchst du pro Zug ${sec(pt.open)}, deine Gegner nur ${sec(op.phase.open)} – diese Zeit fehlt dir später.` });
  if (T.ttGames >= 3 && T.ttGames / T.games >= 0.3) st.push({ tone: 'bad', text: `In ${T.ttGames} von ${T.games} Partien gerätst du in Zeitnot${T.ttShare >= 0.1 ? ` – dort entstehen ${Math.round(T.ttShare * 100)} % deiner verlorenen Punkte` : ''}.` });
  if (T.lostOnTime >= 2) st.push({ tone: 'bad', text: `${T.lostOnTime} Partien hast du auf Zeit verloren.` });
  if (!st.length) st.push({ tone: 'good', text: 'Deine Zeiteinteilung zeigt keine auffälligen Schwächen.' });
  let h = `<div class="card kfind"><h3>Deine Zeiteinteilung</h3>${st.map(x => `<div class="kf">${toneDot(x.tone)}<span>${esc(x.text)}</span></div>`).join('')}</div>`;
  // per move: you vs. opponents
  const head = `<div class="prow duel dhead"><span class="pl"></span><span class="pv">Du</span><span class="pb">Gegner</span></div>`;
  const r = (l, a, b) => `<div class="prow duel"><span class="pl">${l}</span><span class="pv">${sec(a)}</span><span class="pb">${sec(b)}</span></div>`;
  h += card('Bedenkzeit pro Zug', `letzte ${T.games} Partien`, head + r('Im Schnitt', me.avg, op.avg) + r('Kritische Stellungen', me.crit, op.crit) + r('Einfache Stellungen', me.routine, op.routine) +
    r('Eröffnung', pt.open, op.phase.open) + r('Mittelspiel', pt.mid, op.phase.mid) + r('Endspiel', pt.end, op.phase.end) +
    note('Kritisch = nur ein Zug hält die Stellung, einfach = mehrere gleich gute Züge. Werte sind Mittelwerte bzw. typische Zeiten (Median).'));
  // tempo vs. errors
  const B = [['fast', 'Schnelle Züge'], ['normal', 'Normales Tempo'], ['long', 'Langes Nachdenken']];
  const maxR = Math.max(...B.map(([k]) => T.buckets[k].rate || 0), 0.01);
  h += card('Tempo und Fehler', '', B.map(([k, l]) => { const x = T.buckets[k]; return `<div class="irow"><span class="il">${l}</span>${insBar(Math.round((x.rate || 0) / maxR * 100), k === 'fast' ? '#ffa459' : k === 'long' ? '#5c9ee6' : '#81b64c')}<span class="ip">${x.rate == null ? '–' : Math.round(x.rate * 100) + ' %'}</span></div>`; }).join('') +
    note('Anteil der Züge mit grobem Fehler. Schnell = unter der Hälfte deiner Durchschnittszeit in dieser Partie, lang = mehr als das Doppelte.'));
  // remaining time over the game
  const L = [10, 20, 30, 40].filter(k => me.left[k] != null || op.left[k] != null);
  if (L.length) {
    const pc = v => (v == null ? '–' : Math.round(v * 100) + ' %');
    h += card('Restzeit im Partieverlauf', '', head + L.map(k => `<div class="prow duel"><span class="pl">Nach Zug ${k}</span><span class="pv">${pc(me.left[k])}</span><span class="pb">${pc(op.left[k])}</span></div>`).join('') +
      note('Wie viel deiner Anfangszeit im Schnitt noch übrig ist.'));
  }
  h += card('Zeitnot', '', `<div class="prow one"><span class="pl">Partien mit Zeitnot</span><span class="pv">${T.ttGames} von ${T.games}</span></div>` +
    `<div class="prow one"><span class="pl">Verlorene Punkte in Zeitnot</span><span class="pv">${Math.round(T.ttShare * 100)} %</span></div>` +
    `<div class="prow one"><span class="pl">Auf Zeit verloren</span><span class="pv">${T.lostOnTime}</span></div>` + note('Zeitnot = weniger als 10 % der Anfangszeit übrig (mindestens 15 Sekunden).'));
  return h;
}
function insProgress(d) {
  const { sums, pr, all } = d;
  let h = '';
  const act = activeGoals();
  let g = act.map(id => {
    const p = Insights.goalProgress(sums, id); if (!p) return '';
    const trend = p.before == null ? '' : ` · früher ${Math.round(p.before * 10)} von 10`;
    return `<div class="goal"><div class="gl"><b>${esc(p.goal.label)}</b><span class="sub">${p.met} von ${p.n} der letzten Partien${trend}</span></div><div class="gdots">${Array.from({ length: 10 }, (_, i) => `<i class="${i < p.met ? 'on' : ''}"></i>`).join('')}</div></div>`;
  }).join('');
  if (!act.length) g = note('Wähle unten ein Ziel aus.');
  g += `<div class="chips" style="margin-top:10px">${Insights.GOALS.map(x => `<button class="chip${act.includes(x.id) ? ' on' : ''}" data-goal="${x.id}">${esc(x.label)}</button>`).join('')}</div>`;
  h += card('Deine Ziele', '', g);
  if (pr.enough) {
    const row = (l, now, before, fmt, better) => {
      const dd = now != null && before != null ? now - before : null;
      const good = dd == null || Math.abs(dd) < 1e-9 ? '' : (better(dd) ? ' up' : ' down');
      return `<div class="prow"><span class="pl">${l}</span><span class="pv${good}">${fmt(now)}</span><span class="pb">früher ${fmt(before)}</span></div>`;
    };
    let b = row('Genauigkeit', pr.acc[0], pr.acc[1], fmtAcc, x => x > 0) +
      row('Patzer pro Partie', pr.blunders[0], pr.blunders[1], v => (v == null ? '–' : v.toFixed(1).replace('.', ',')), x => x < 0) +
      row('Erster grober Fehler', pr.firstErr[0], pr.firstErr[1], v => (v == null ? '–' : 'Zug ' + Math.round(v)), x => x > 0) +
      row('Punkte', pr.score[0], pr.score[1], fmtPct, x => x > 0);
    b += `<div class="sub" style="margin:10px 0 4px">Fehlerursachen</div>` +
      pr.causes.filter(c => c.now || c.before).map(c => row(Insights.CAUSES[c.c].label, c.now, c.before, fmtPct, x => x < 0)).join('');
    h += card('Früher – heute', `deine letzten ${pr.n[0]} Partien gegen ${pr.n[1]} Partien ${prWhen(pr.then)} (${pr.between} Partien dazwischen)`, b);
  } else h += card('Früher – heute', '', note(`Hier vergleichst du dich mit dir selbst von früher – mit Partien, die mindestens 100 Partien und einen Monat zurückliegen. Dafür braucht es noch etwas mehr Partien im Archiv (zurzeit ${sums.length}).`));
  const bs = Insights.bests(insSums(REC_KEEP.idb));
  if (bs) {
    const vs = x => { const r = recById(x.id); return r ? ` gegen ${esc((x.me === 'w' ? r.h.Black : r.h.White) || '?')}` : ''; };
    let b = '';
    if (bs.bestAcc) b += `<button class="iex" data-gid="${esc(bs.bestAcc.id)}" data-gply="0"><b>Beste Genauigkeit: ${fmtAcc(bs.bestAcc.acc)}</b>${vs(bs.bestAcc)}</button>`;
    b += `<div class="prow"><span class="pl">Längste Serie ohne Patzer</span><span class="pv">${bs.longestNoBlunder}</span><span class="pb">aktuell ${bs.currentNoBlunder}</span></div>`;
    b += `<div class="prow"><span class="pl">Partien ohne groben Fehler</span><span class="pv">${bs.clean}</span><span class="pb"></span></div>`;
    h += card('Bestwerte', '', b);
  }
  const self = selfStats();
  if (self) h += card('Selbsteinschätzung', `${self.games} Partien`, `<div class="irow"><span class="il">Fehler selbst erkannt</span>${insBar(self.found * 100, '#5c9ee6')}<span class="ip">${Math.round(self.found * 100)} %</span></div>` +
    (self.trend != null ? note(`Letzte 5 Partien: ${Math.round(self.trend * 100)} %.`) : ''));
  const cr = LS.get('sa_crit', []);
  if (cr.length) {
    const last = cr.slice(-5), ok = last.reduce((a, x) => a + x.ok, 0), n = last.reduce((a, x) => a + x.n, 0);
    h += card('Kritische Momente erkennen', '', `<div class="irow"><span class="il">Richtig eingeschätzt</span>${insBar(pct(ok, n), '#81b64c')}<span class="ip">${pct(ok, n)} %</span></div>`);
  }
  return h;
}
function insPatterns(d) {
  const { beh: b, sums, all } = d;
  const pats = patternStatements(b);
  let h = card('Deine Muster', `${b.games} Partien`, pats.length
    ? pats.map(p => `<div class="kf">${toneDot(p.tone)}<span>${esc(p.text)}</span></div>`).join('')
    : note('Noch keine deutlichen Muster. Aussagen erscheinen erst, wenn genug Partien einen klaren Unterschied zeigen – meist ab etwa 30 Partien.'));
  if (insShowAll) {
    let t = '';
    const sec = (title, tab) => (tab ? `<div class="sub tsec">${title}</div>${tab}` : '');
    t += sec('Nach dem Ergebnis der vorigen Partie', bucketTable(b.after.filter(x => x.k !== null)));
    t += sec('Partie in der Sitzung', bucketTable(b.sess));
    t += sec('Tageszeit', bucketTable(b.hours));
    t += sec('Gegnerstärke', bucketTable(b.strength));
    t += sec('Zeitkontrolle', bucketTable(b.tcs));
    t += sec('Endspiele', bucketTable(b.ends));
    h += card('Alle Zahlen', '', t + `<button class="linkbtn" data-all="1" style="margin-top:8px">Ausblenden</button>`);
  } else h += `<button class="linkbtn tall" data-all="1">Alle Zahlen anzeigen ›</button>`;
  const os = Insights.openingStats(sums, 2);
  const ol = ['w', 'b'].flatMap(me => os.filter(o => o.me === me).slice(0, 4));
  if (ol.length) h += card('Deine Eröffnungen', '', `<div class="btab otab"><div class="brow bh"><span></span><span>Partien</span><span>Theorie</span><span>Zug 10</span><span>Punkte</span></div>` +
    ol.map(o => `<div class="brow"><span class="bl"><i class="ocol ${o.me}"></i>${esc(o.name)}</span><span>${o.n}</span><span>${o.exit == null ? '–' : 'bis ' + Math.round(o.exit)}</span><span class="${o.ev10 == null ? '' : o.ev10 >= 50 ? 'up' : o.ev10 <= -50 ? 'down' : ''}">${fmtPawns(o.ev10)}</span><span>${fmtPct(o.score)}</span></div>`).join('') + `</div>` +
    note('„Zug 10“ = wie du nach dem 10. Zug im Schnitt stehst (+ = besser für dich).'));
  const rc = Insights.recurring(all.map(r => r.f), all.map(r => r.gm)).slice(0, 5);
  if (rc.length) h += card('Wiederkehrende Fehler', '', rc.map(x => `<button class="rcur" data-gid="${esc(x.id)}" data-gply="${x.ply}"><div class="mbwrap sm">${miniBoard(x.fen, x.me)}</div><div><b>${x.n}× dieselbe Stellung</b><div class="sub">Gespielt: ${esc(x.moves.join(', '))}${x.best ? ` · besser: ${esc(x.best)}` : ''}</div></div></button>`).join(''));
  return h;
}
function insStyle(d) {
  const sg = d.all.slice(0, INS_STYLE_GAMES);
  const st = Insights.styleStats(sg.map(r => r.gm), 15);
  if (!st.enough) return card('Dein Spielstil', '', `<div class="hint" style="margin:0">Ab ${st.need} analysierten Partien vergleicht die App deinen Stil mit deinen Gegnern und mit Schachweltmeistern – noch ${st.need - st.games} Partien.</div>`);
  const D = [['attack', 'Angriffslust'], ['sac', 'Opferbereitschaft'], ['simplify', 'Vereinfachen'], ['safety', 'Sicherheit']];
  const word = v => (v >= 1.2 ? 'deutlich mehr' : v >= 0.4 ? 'etwas mehr' : v <= -1.2 ? 'deutlich weniger' : v <= -0.4 ? 'etwas weniger' : 'wie deine Gegner');
  let h = `<div class="card shero"><div class="sub">Dein Stil erinnert an</div><div class="sname">${esc(st.player.name)}</div><div class="sub">${esc(st.player.era)}</div>
    <p>${esc(st.player.known.charAt(0).toUpperCase() + st.player.known.slice(1))}.</p>
    <div class="knext"><b>Davon kannst du lernen</b><div>${esc(st.player.tip)}</div></div>
    ${st.second ? `<div class="sub" style="margin-top:10px">Auch ähnlich: ${esc(st.second.name)}</div>` : ''}</div>`;
  h += card('Was deinen Stil ausmacht', `${st.games} Partien`, D.map(([k, l]) => `<div class="irow"><span class="il">${l}</span><span class="isc"><i style="left:${50 + st.dim[k] * 18}%"></i></span><span class="ip2">${word(st.dim[k])}</span></div>`).join('') +
    note('Im Vergleich mit deinen Gegnern aus denselben Partien. Grobe Einordnung, keine Aussage über Spielstärke.'));
  return h;
}
const recById = id => storedGames().find(g => g.id === id);
let insShowMap = false, insShowAll = false;
$('viewInsights').addEventListener('click', e => {
  const t = e.target.closest('[data-it]');
  if (t) {
    // switching tabs keeps the scroll position (no jump); a finding in „Das Wichtigste“ scrolls down to the tabs
    const fromFinding = !t.closest('.instabs'), y = window.scrollY;
    insTab = t.dataset.it; insOpen = null; renderInsights();
    const tabs = document.querySelector('#viewInsights .instabs');
    const tabsY = tabs ? tabs.getBoundingClientRect().top + window.scrollY - 8 : 0;
    window.scrollTo(0, fromFinding ? tabsY : Math.min(y, tabsY));
    return;
  }
  if (e.target.closest('[data-map]')) { insShowMap = !insShowMap; renderInsights(); return; }
  if (e.target.closest('[data-all]')) { insShowAll = !insShowAll; renderInsights(); return; }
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
