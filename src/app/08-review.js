// Review overview after the analysis.
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py.
// ---------- review overview (shown after the analysis) ----------
// Playing-strength estimate for one game (own formula, fitted to chess.com's "Game Rating" on the user's games, ~700 Elo):
// accuracy curve from 14.11.2026 + result (win/draw/loss) and blunders (refit 24.12.2026 on 15 games / 30 values: leave-one-out 211 vs. 270 accuracy only).
// score = 1 / 0.5 / 0 from the player's view (null = unknown → 0.5).
function estRating(acc, nMoves, score, blunders) {
  if (acc == null || nMoves < 8) return null;
  const s = score == null ? 0.5 : score;
  const r = -1300 + 26 * acc + 345 * s - 20 * (blunders || 0); // fitted 27.12.2026 on 28 games (56 sides), leave-one-out 212 (before: 232)
  return Math.max(100, Math.min(3000, Math.round(r / 50) * 50));
}
let rvOpenCat = null;
const REVIEW_ROWS = ['brilliant', 'great', 'tricky', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
function renderReview() {
  const el = $('viewReview');
  if (!game || game.free) { el.innerHTML = ''; return; }
  const h = game.headers;
  const wl = [], bl = [];
  cls.forEach((c, i) => { if (c && !c.forced) (C.parseFen(positions[i]).turn === 'w' ? wl : bl).push(c); });
  const aw = A.accuracy(wl), ab = A.accuracy(bl);
  const res = h.Result || '';
  const scW = res === '1-0' ? 1 : res === '0-1' ? 0 : res === '1/2-1/2' ? 0.5 : null;
  const nBl = l => l.filter(c => c.type === 'blunder').length;
  const rw = estRating(A.accuracy(wl, 'accR'), wl.length, scW, nBl(wl)), rb = estRating(A.accuracy(bl, 'accR'), bl.length, scW == null ? null : 1 - scW, nBl(bl));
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
    el.innerHTML = `<div class="card rv"><div class="rvhead">${esc(resText)}${opn ? `<br><span>${esc(opn)}</span>` : ''}</div>
      <div class="rvrow rvtop"><span class="rvl">Spieler</span>${nameCell(h.White, 'w', winW)}${nameCell(h.Black, 'b', winB)}</div></div>
      <div class="card rv" id="selfCard">${selfHtml(mine)}</div>`;
    return;
  }
  const kp = currentKeyPoints();
  const self = selfShowId === game.id ? selfAll[game.id] : null;
  const sq = i => `${Math.floor(i / 2) + 1}${i % 2 ? '…' : '.'} ${esc(game.moves[i] ? game.moves[i].san : '')}`;
  const selfCard = self && self.actual ? (() => {
    const hit = self.actual.filter(i => self.marked.includes(i)), miss = self.actual.filter(i => !self.marked.includes(i)), fa = self.marked.filter(i => !self.actual.includes(i));
    const line = (l, arr, cls2) => arr.length ? `<div class="kp"><b>${l}:</b> ${arr.map(i => `<span class="selfmv ${cls2}" data-ply="${i + 1}">${sq(i)}</span>`).join(' ')}</div>` : '';
    const alts = Object.entries(self.alts || {}).sort((a, b) => a[0] - b[0]);
    const altHtml = alts.length ? `<div class="kp"><b>Deine Vorschläge:</b></div>` + alts.map(([i, a]) => `<div class="kp selfalt" data-ply="${+i}"><span>${sq(+i)} → ${esc(a.san)}</span>${a.t && A.CLASSES[a.t] ? `<span class="selfaltc">${badge(a.t)}${A.CLASSES[a.t].label}</span>` : '<span class="selfaltc">–</span>'}</div>`).join('') : '';
    return `<div class="card rv rvkey"><h3>Deine Selbsteinschätzung</h3><div class="kp">${self.actual.length ? `Du hast <b>${hit.length} von ${self.actual.length}</b> Fehlern selbst erkannt.` : 'Laut Engine gab es keinen groben Fehler von dir.'}${fa.length ? ` ${fa.length} ${fa.length === 1 ? 'Zug war' : 'Züge waren'} besser als gedacht.` : ''}</div>${line('Erkannt', hit, 'ok')}${line('Übersehen', miss, 'bad')}${line('Falscher Alarm', fa, 'fa')}${altHtml}</div>`;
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
// Blind self assessment (rebuilt 21.12.2026): step through the game on a board WITHOUT symbols, bar, arrows or engine lines,
// mark suspected mistakes and optionally play the move you would rather have played; „Auswerten“ rates the suggestions
// with the engine (same classification as variation moves) and stores { marked, actual, alts } in sa_self.
const selfSkip = new Set();
// the result card is shown only right after the self-assessment, until another game is opened
var selfShowId = null;
let selfSt = null; // { id, ply, marks: Map(moveIndex -> alt uci | null), alt: moveIndex | null, sel: square | null, busy }
const selfMine = (mine, i) => positions[i].split(' ')[1] === mine;
function selfHtml(mine) {
  if (!selfSt || selfSt.id !== game.id) selfSt = { id: game.id, ply: 0, marks: new Map(), alt: null, sel: null, busy: false };
  const st = selfSt, n = game.moves.length, mv = i => `${Math.floor(i / 2) + 1}${i % 2 ? '…' : '.'} ${esc(game.moves[i].san)}`;
  const altSan = (i, u) => { const p = C.parseFen(positions[i]), m = C.legal(p).find(x => C.uci(x) === u); return m ? C.san(p, m) : u; };
  let board, cap, acts = '';
  if (st.alt != null) {
    const i = st.alt, lm = i > 0 ? game.moves[i - 1] : null;
    board = drillBoard(positions[i], mine, { sel: st.sel, last: lm ? [lm.from, lm.to] : [] });
    cap = mv(i);
    acts = `<div class="selfprompt">Welchen Zug hättest du stattdessen gespielt? Tippe ihn auf dem Brett.</div><button class="iconbtn" id="selfAltCancel">Abbrechen</button>`;
  } else {
    const i = st.ply - 1, lm = i >= 0 ? game.moves[i] : null, alt = i >= 0 ? st.marks.get(i) : null;
    board = drillBoard(positions[st.ply], mine, { last: lm ? [lm.from, lm.to] : [] });
    cap = i < 0 ? 'Ausgangsstellung' : `${mv(i)}${alt ? ` <span class="selfsug">→ ${esc(altSan(i, alt))}</span>` : ''}`;
    if (i >= 0 && selfMine(mine, i)) acts = st.marks.has(i)
      ? `<button class="iconbtn" id="selfAlt">${alt ? 'Anderen Zug wählen' : 'Besseren Zug eingeben'}</button><button class="iconbtn" id="selfUnmark">Markierung entfernen</button>`
      : `<button class="iconbtn selfmark" id="selfMark">Als Fehler markieren</button>`;
  }
  const marks = [...st.marks.keys()].sort((a, b) => a - b);
  return `<h3>Selbsteinschätzung</h3><div class="hint" style="margin:0 0 10px">Geh die Partie durch und markiere deine Züge, die du für Fehler hältst. Wenn du magst, gib an, was du stattdessen gespielt hättest.</div>
    <div class="selfbd" id="selfBoard">${board}</div>
    <div class="selfnav">${SELF_NAV.map(([k, d], j) => (j === 2 ? `<span class="selfcap">${cap}</span>` : '') + `<button class="iconbtn" data-snav="${k}"${st.alt != null ? ' disabled' : ''}><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="${d}"/></svg></button>`).join('')}</div>
    <div class="selfacts">${acts}</div>
    ${marks.length ? `<div class="selfgrid"><span class="selflbl">Markiert:</span>${marks.map(i => `<button class="chip on" data-sgo="${i + 1}">${mv(i)}${st.marks.get(i) ? ` → ${esc(altSan(i, st.marks.get(i)))}` : ''}</button>`).join('')}</div>` : ''}
    <div class="row" style="margin-top:12px"><button class="primary" id="selfDone"${st.busy || st.alt != null ? ' disabled' : ''}>${st.busy ? 'Wird ausgewertet …' : 'Auswerten'}</button><button class="iconbtn" id="selfSkip"${st.busy ? ' disabled' : ''}>Überspringen</button></div>`;
}
// same icons as the control bar under the main board (no emoji glyphs)
const SELF_NAV = [['start', 'M5 5h2.5v14H5zM19.5 5v14l-10-7z'], ['-1', 'M17 5v14L7 12z'], ['1', 'M7 5v14l10-7z'], ['end', 'M16.5 5H19v14h-2.5zM4.5 5v14l10-7z']];
function selfRender() { const c = $('selfCard'); if (c) c.innerHTML = selfHtml(myColor(game.headers)); }
// rate the suggested moves like variation moves (engine on the helper, same budget as the game analysis)
async function selfFinish() {
  const st = selfSt, mine = myColor(game.headers), alts = {};
  st.busy = true; selfRender();
  for (const [i, u] of st.marks) {
    if (!u) continue;
    const p = C.parseFen(positions[i]), m = C.legal(p).find(x => C.uci(x) === u);
    if (!m) continue;
    const np = C.make(p, m), fens = [...positions.slice(0, i + 1), C.toFen(np)], evs = [];
    evs[i] = evals[i]; evs[i + 1] = await evalFen(fens[i + 1]);
    const pseudo = { headers: game.headers, moves: [...game.moves.slice(0, i), { san: C.san(p, m), uci: u, from: m.from, to: m.to, piece: m.piece, captured: m.captured, promo: m.promo || null }] };
    let c = null; try { c = evs[i] && evs[i + 1] ? A.classify(pseudo, fens, evs, i, cls[i - 1]) : null; } catch (e) { c = null; }
    alts[i] = { u, san: C.san(p, m), t: c ? c.type : null };
  }
  if (!selfSt || selfSt !== st || !game || game.id !== st.id) return;
  const all = LS.get('sa_self', {});
  all[game.id] = { t: Date.now(), marked: [...st.marks.keys()], actual: ownErrors(mine), alts };
  const keys = Object.keys(all); if (keys.length > 300) keys.sort((a, b) => all[a].t - all[b].t).slice(0, keys.length - 300).forEach(k => delete all[k]);
  LS.set('sa_self', all); selfShowId = game.id; selfSt = null; renderReview(); window.scrollTo(0, 0);
}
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
  if (selfSt && e.target.closest('#selfCard')) {
    const st = selfSt, n = game.moves.length, mine = myColor(game.headers);
    const nav = e.target.closest('[data-snav]'), go = e.target.closest('[data-sgo]'), sqEl = e.target.closest('#selfBoard [data-s]');
    if (nav) { const v = nav.dataset.snav; st.ply = v === 'start' ? 0 : v === 'end' ? n : Math.max(0, Math.min(n, st.ply + +v)); selfRender(); return; }
    if (go) { st.alt = null; st.sel = null; st.ply = +go.dataset.sgo; selfRender(); return; }
    if (e.target.closest('#selfMark')) { st.marks.set(st.ply - 1, null); selfRender(); return; }
    if (e.target.closest('#selfUnmark')) { st.marks.delete(st.ply - 1); selfRender(); return; }
    if (e.target.closest('#selfAlt')) { st.alt = st.ply - 1; st.sel = null; selfRender(); return; }
    if (e.target.closest('#selfAltCancel')) { st.alt = null; st.sel = null; selfRender(); return; }
    if (sqEl && st.alt != null) {
      const s2 = +sqEl.dataset.s, p = C.parseFen(positions[st.alt]), pc = p.b[s2];
      if (st.sel != null) {
        const m = C.legal(p).filter(x => x.from === st.sel && x.to === s2);
        if (m.length) {
          const u = C.uci(m.find(x => !x.promo || x.promo === 'q') || m[0]);
          if (u === game.moves[st.alt].uci) { st.sel = null; selfRender(); return; } // the move actually played is no suggestion
          st.marks.set(st.alt, u); st.ply = st.alt + 1; st.alt = null; st.sel = null; selfRender(); return;
        }
      }
      st.sel = pc && C.colorOf(pc) === p.turn && st.sel !== s2 ? s2 : null; selfRender(); return;
    }
    if (e.target.closest('#selfDone')) { if (!st.busy) selfFinish(); return; }
    if (e.target.closest('#selfSkip')) { selfSkip.add(game.id); selfSt = null; renderReview(); return; }
    return;
  }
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
