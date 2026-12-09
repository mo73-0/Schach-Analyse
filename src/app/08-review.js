// Review overview after the analysis.
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py.
// ---------- review overview (shown after the analysis) ----------
// Rough playing-strength estimate from one game's accuracy (own heuristic, not chess.com's formula).
// Playing-strength estimate from one game's accuracy, fitted to chess.com's "Game Rating" on the user's games (~700 Elo).
function estRating(acc, nMoves) {
  if (acc == null || nMoves < 8) return null;
  return Math.max(100, Math.min(3000, Math.round((-364 + 0.2 * acc * acc) / 50) * 50));
}
let rvOpenCat = null;
const REVIEW_ROWS = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
function renderReview() {
  const el = $('viewReview');
  if (!game || game.free) { el.innerHTML = ''; return; }
  const h = game.headers;
  const wl = [], bl = [];
  cls.forEach((c, i) => { if (c) (C.parseFen(positions[i]).turn === 'w' ? wl : bl).push(c); });
  const aw = A.accuracy(wl), ab = A.accuracy(bl);
  const rw = estRating(aw, wl.length), rb = estRating(ab, bl.length);
  const res = h.Result || '';
  const winW = res === '1-0', winB = res === '0-1';
  const me = LS.get('sa_me', null);
  const nameCell = (name, color, win) => `<div class="rvp"><div class="rvn${me && name && name.toLowerCase() === me ? ' me' : ''}">${esc(name || (color === 'w' ? 'Weiß' : 'Schwarz'))}</div><div class="rva ${color}${win ? ' win' : ''}" style="background-image:url('${PIECE_SVG[color === 'w' ? 'K' : 'k']}')"></div></div>`;
  const row = t => rowHtml(t) + (rvOpenCat === t ? `<div class="rvdef">${esc(A.CLASSES[t].desc || '')}</div>` : '');
  const rowHtml = t => {
    const cw = wl.filter(c => c.type === t).length, cb = bl.filter(c => c.type === t).length, col = A.CLASSES[t].color;
    return `<div class="rvrow rvcat${rvOpenCat === t ? ' open' : ''}" data-cat="${t}"><span class="rvl">${A.CLASSES[t].label}</span><span class="rvc" style="color:${cw ? col : '#666'}">${cw}</span>${badge(t)}<span class="rvc" style="color:${cb ? col : '#666'}">${cb}</span></div>`;
  };
  const opn = openingName();
  const resText = resultText(h, positions[positions.length - 1]);
  const mine = myColor(h);
  const complete = cls.length && evals.length === positions.length && evals.every(Boolean);
  const selfAll = LS.get('sa_self', {});
  if (S.blindReview && mine && complete && !game.trainer && !game.sandbox && !selfAll[game.id] && !selfSkip.has(game.id)) {
    const own = game.moves.map((m, i) => ({ m, i })).filter(x => (x.i % 2 === 0) === (mine === (C.parseFen(positions[0]).turn)));
    el.innerHTML = `<div class="card rv"><div class="rvhead">${esc(resText)}${opn ? `<br><span>${esc(opn)}</span>` : ''}</div>
      <div class="rvrow rvtop"><span class="rvl">Spieler</span>${nameCell(h.White, 'w', winW)}${nameCell(h.Black, 'b', winB)}</div></div>
      <div class="card rv"><h3>Selbsteinschätzung</h3><div class="hint" style="margin:0 0 10px">Bevor du die Auswertung siehst: Tippe die Züge an, bei denen du glaubst, einen Fehler gemacht zu haben.</div>
      <div class="selfgrid">${own.map(x => `<button class="chip${selfMarks.has(x.i) ? ' on' : ''}" data-self="${x.i}">${Math.floor(x.i / 2) + 1}${x.i % 2 ? '…' : '.'} ${esc(x.m.san)}</button>`).join('')}</div>
      <div class="row" style="margin-top:12px"><button class="primary" id="selfDone">Auswerten</button><button class="iconbtn" id="selfSkip">Überspringen</button></div></div>`;
    return;
  }
  const kp = currentKeyPoints();
  const self = selfAll[game.id];
  const sq = i => `${Math.floor(i / 2) + 1}${i % 2 ? '…' : '.'} ${esc(game.moves[i] ? game.moves[i].san : '')}`;
  const selfCard = self && self.actual ? (() => {
    const hit = self.actual.filter(i => self.marked.includes(i)), miss = self.actual.filter(i => !self.marked.includes(i)), fa = self.marked.filter(i => !self.actual.includes(i));
    const line = (l, arr, cls2) => arr.length ? `<div class="kp"><b>${l}:</b> ${arr.map(i => `<span class="selfmv ${cls2}" data-ply="${i + 1}">${sq(i)}</span>`).join(' ')}</div>` : '';
    return `<div class="card rv rvkey"><h3>Deine Selbsteinschätzung</h3><div class="kp">${self.actual.length ? `Du hast <b>${hit.length} von ${self.actual.length}</b> Fehlern selbst erkannt.` : 'Laut Engine gab es keinen groben Fehler von dir.'}${fa.length ? ` ${fa.length} ${fa.length === 1 ? 'Zug war' : 'Züge waren'} besser als gedacht.` : ''}</div>${line('Erkannt', hit, 'ok')}${line('Übersehen', miss, 'bad')}${line('Falscher Alarm', fa, 'fa')}</div>`;
  })() : '';
  const oppName = mine ? (mine === 'w' ? h.Black : h.White) : null;
  const oppSrc = gameSource(h);
  el.innerHTML = selfCard + `
    <div class="card rv">
      <div class="rvhead">${esc(resText)}${opn ? `<br><span>${esc(opn)}</span>` : ''}</div>
      <div class="rvrow rvtop"><span class="rvl">Spieler</span>${nameCell(h.White, 'w', winW)}${nameCell(h.Black, 'b', winB)}</div>
      <div class="rvrow"><span class="rvl">Genauigkeit</span><span class="rvbox w">${aw == null ? '–' : aw.toFixed(1)}</span><span class="rvbox b">${ab == null ? '–' : ab.toFixed(1)}</span></div>
      <svg class="graph rvgraph" id="rvGraph" viewBox="0 0 400 80" preserveAspectRatio="none">${graphSvg(400, 80, false)}</svg>
      <div class="rvsep"></div>
      ${REVIEW_ROWS.map(row).join('')}
      <div class="rvhint">Tippe auf eine Bewertung für eine Erklärung.</div>
      <div class="rvsep"></div>
      <div class="rvrow"><span class="rvl">Spielstärke</span><span class="rvbox w">${rw == null ? '–' : rw}</span><span class="rvbox b">${rb == null ? '–' : rb}</span></div>
    </div>
    ${kp.length ? `<div class="card rv rvkey"><h3>Das Wichtigste</h3>${kp.map(k => `<div class="kp"${k.ply != null ? ` data-ply="${k.ply}"` : ''}>${esc(k.text)}${k.ply != null ? '<span class="kpgo">›</span>' : ''}</div>`).join('')}</div>` : ''}
    ${oppName && oppSrc ? `<button class="iconbtn rvopp" id="rvOpp" data-opp="${esc(oppName)}" data-src="${oppSrc}">Profil von ${esc(oppName)} ansehen ›</button>` : ''}
    <div class="card rv"><h3>Züge</h3><div class="moves rvmoves" id="rvMoves">${movesGridHtml(-1)}</div></div>
    <div class="rvfoot"><button class="primary rvstart" id="rvStart">Partieanalyse starten</button></div>`;
}
const selfMarks = new Set(), selfSkip = new Set();
// own errors for the self assessment: mistakes, blunders, missed wins
function ownErrors(mine) {
  const out = [];
  cls.forEach((c, i) => { if (c && ['mistake', 'blunder', 'miss'].includes(c.type) && positions[i].split(' ')[1] === mine) out.push(i); });
  return out;
}
function selfStats() {
  const all = Object.values(LS.get('sa_self', {})).filter(x => x && x.actual).sort((a, b) => a.t - b.t);
  if (!all.length) return null;
  const rate = l => { const a = l.reduce((s, x) => s + x.actual.length, 0); return a ? l.reduce((s, x) => s + x.actual.filter(i => x.marked.includes(i)).length, 0) / a : null; };
  const m = all.reduce((s, x) => s + x.marked.length, 0);
  return { games: all.length, found: rate(all) || 0, fa: m ? all.reduce((s, x) => s + x.marked.filter(i => !x.actual.includes(i)).length, 0) / m : 0, trend: all.length >= 8 ? rate(all.slice(-5)) : null };
}
function gameSource(h) {
  if (!h) return null;
  if ((h.Site || '').includes('lichess.org')) return 'li';
  if ((h.Link || h.Site || '').includes('chess.com')) return 'cc';
  return null;
}
$('viewReview').addEventListener('click', e => {
  const sm = e.target.closest('[data-self]');
  if (sm) { const i = +sm.dataset.self; selfMarks.has(i) ? selfMarks.delete(i) : selfMarks.add(i); sm.classList.toggle('on'); return; }
  if (e.target.closest('#selfDone')) {
    const mine = myColor(game.headers), all = LS.get('sa_self', {});
    all[game.id] = { t: Date.now(), marked: [...selfMarks], actual: ownErrors(mine) };
    const keys = Object.keys(all); if (keys.length > 300) keys.sort((a, b) => all[a].t - all[b].t).slice(0, keys.length - 300).forEach(k => delete all[k]);
    LS.set('sa_self', all); selfMarks.clear(); renderReview(); window.scrollTo(0, 0); return;
  }
  if (e.target.closest('#selfSkip')) { selfSkip.add(game.id); selfMarks.clear(); renderReview(); return; }
  const op = e.target.closest('#rvOpp');
  if (op) { openOpponent(op.dataset.opp, op.dataset.src); return; }
  if (e.target.closest('#rvStart')) { goto(0, false); showView('board'); return; }
  const cat = e.target.closest('[data-cat]');
  if (cat) { rvOpenCat = rvOpenCat === cat.dataset.cat ? null : cat.dataset.cat; renderReview(); return; }
  const k = e.target.closest('[data-ply]');
  if (k) { showView('board'); goto(+k.dataset.ply, false); return; }
  const g = e.target.closest('#rvGraph');
  if (g) { const r = g.getBoundingClientRect(); showView('board'); goto(Math.round((e.clientX - r.left) / r.width * (positions.length - 1)), false); }
});
$('btnReview').onclick = () => showView('review');
