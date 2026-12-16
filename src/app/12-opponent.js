// Opponent profile from public games.
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py.
// ---------- opponent profile (public games from chess.com / Lichess) ----------
async function openOpponent(name, src) {
  $('oppTitle').textContent = name;
  $('oppBody').innerHTML = '<div class="hint">Lade öffentliche Partien …</div>';
  openModal('mOpp');
  const st = {}, games = [];
  try {
    for (let k = 0; k < 4 && games.length < 60 && !st.done; k++) games.push(...await (src === 'li' ? loadLichess(name, st) : loadChesscom(name, st)));
  } catch (e) { $('oppBody').innerHTML = `<div class="hint">${esc(errText(src === 'li' ? 'Lichess' : 'chess.com', e))}</div>`; return; }
  if ($('oppTitle').textContent !== name) return;
  $('oppBody').innerHTML = oppHtml(name, games.slice(0, 60));
}
function oppHtml(name, games) {
  if (!games.length) return '<div class="hint">Keine öffentlichen Partien gefunden.</div>';
  const n = games.length, sc = l => (l.length ? l.reduce((s, g) => s + (g.res === 'w' ? 1 : g.res === 'd' ? 0.5 : 0), 0) / l.length : 0);
  const w = games.filter(g => g.res === 'w').length, d = games.filter(g => g.res === 'd').length;
  const rating = {}; games.forEach(g => { if (g.myElo && rating[g.tc] == null) rating[g.tc] = g.myElo; });
  const tcs = {}; games.forEach(g => { tcs[g.tc] = (tcs[g.tc] || 0) + 1; });
  const openTable = white => {
    const by = new Map();
    games.filter(g => !!g.white === white && g.open).forEach(g => { const o = by.get(g.open) || []; o.push(g); by.set(g.open, o); });
    const top = [...by.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 4);
    return top.length ? top.map(([o, l]) => `<div class="orow"><span class="on">${esc(o)}</span><span class="oc">${l.length}×</span><span class="obar"><i style="width:${Math.round(sc(l) * 100)}%;background:${sc(l) >= 0.55 ? '#81b64c' : sc(l) >= 0.45 ? '#c9b458' : '#e06a5a'}"></i></span><span class="op">${Math.round(sc(l) * 100)}%</span></div>`).join('') : '<div class="hint" style="margin:0">Keine Daten.</div>';
  };
  // how he loses
  const losses = games.filter(g => g.res === 'l');
  const how = { time: 0, mate: 0, resign: 0 };
  losses.forEach(g => { const t = (pgnHeaders(g.pgn).Termination || '').toLowerCase(); if (/time|zeit/.test(t)) how.time++; else if (/checkmate/.test(t)) how.mate++; else if (/resign/.test(t)) how.resign++; });
  const meNames = [S.ccUser, S.liUser].filter(Boolean).map(x => x.toLowerCase());
  const h2h = games.filter(g => meNames.includes((g.op || '').toLowerCase()));
  const tips = [];
  const favW = games.filter(g => g.white && g.open), favB = games.filter(g => !g.white && g.open);
  const fav = l => { const c = {}; l.forEach(g => { c[g.open] = (c[g.open] || 0) + 1; }); const t = Object.entries(c).sort((a, b) => b[1] - a[1])[0]; return t && t[1] >= 3 ? t : null; };
  const fw = fav(favW), fb = fav(favB);
  if (fw) tips.push(`Mit Weiß spielt er am häufigsten ${esc(fw[0])} (${fw[1]} von ${favW.length} Partien).`);
  if (fb) tips.push(`Mit Schwarz kommt am häufigsten ${esc(fb[0])} (${fb[1]} von ${favB.length} Partien).`);
  if (losses.length >= 5 && how.time / losses.length >= 0.3) tips.push(`${Math.round(how.time / losses.length * 100)} % seiner Niederlagen sind auf Zeit – Tempo machen kann sich lohnen.`);
  if (losses.length >= 5 && how.mate / losses.length >= 0.4) tips.push(`${Math.round(how.mate / losses.length * 100)} % seiner Niederlagen enden mit Matt – Angriffe auf seinen König lohnen sich.`);
  return `<div class="hint" style="margin:0 0 8px">Aus seinen letzten ${n} öffentlichen Partien.</div>
    <div class="prow"><span class="pl">Bilanz</span><span class="pv">${w} S · ${d} R · ${n - w - d} N</span><span class="pb">${Math.round(sc(games) * 100)} % Punkte</span></div>
    <div class="prow"><span class="pl">Wertung</span><span class="pv">${Object.entries(rating).map(([k, v]) => `${TCL[k] || k} ${v}`).join(' · ') || '–'}</span><span class="pb"></span></div>
    <div class="prow"><span class="pl">Spielt meist</span><span class="pv">${Object.entries(tcs).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${TCL[k] || k} (${v})`).join(', ')}</span><span class="pb"></span></div>
    ${h2h.length ? `<div class="prow"><span class="pl">Gegen dich</span><span class="pv">${h2h.filter(g => g.res === 'l').length} S · ${h2h.filter(g => g.res === 'd').length} R · ${h2h.filter(g => g.res === 'w').length} N</span><span class="pb">aus deiner Sicht</span></div>` : ''}
    ${tips.length ? `<div class="istyle">${tips.join('<br>')}</div>` : ''}
    <h4 class="seth">Seine Eröffnungen mit Weiß</h4>${openTable(true)}
    <h4 class="seth">Seine Eröffnungen mit Schwarz</h4>${openTable(false)}
    <div class="hint">Prozent = seine erzielten Punkte. Daten öffentlich von ${games[0].src}.</div>`;
}
