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
