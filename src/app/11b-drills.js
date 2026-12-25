// Part of the app closure: all files in src/app/ are concatenated in name order by build.py.
// ---------- Weitere Übungen (13.12.2026): short drills built from the player's own games ----------
// Quiz drills run in #viewDrill (same layout as „Kritische Momente“), play drills run on the main board against the engine.
const DRILL_GAMES = 40, DRILL_N = 10, DRILL_MIN = 3;
const drillLog = () => LS.get('sa_drills', {});
const shuffleArr = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const otherSide = c => (c === 'w' ? 'b' : 'w');
const sideName = c => (c === 'w' ? 'Weiß' : 'Schwarz');
// fmtPawns (from 10-insights.js) formats centipawns as „+1,5“
const myCp = (g, i) => { const e = g.pf.e[i]; return e == null ? null : (g.me === 'w' ? e : -e); };
const sanOf = (fen, u) => { try { const p = C.parseFen(fen), m = C.legal(p).find(x => C.uci(x) === u); return m ? C.san(p, m) : u; } catch (e) { return u; } };
const pvArr = s => (s ? s.split(' ').filter(Boolean) : []);
const NOM_MY = { p: 'Bauer', n: 'Springer', b: 'Läufer', r: 'Turm', q: 'Dame', k: 'König' };
// one item per game at most, spread over many games
function pickSpread(items, n) {
  const seen = new Set(), out = [];
  for (const x of shuffleArr(items.slice())) { if (seen.has(x.gid)) continue; seen.add(x.gid); out.push(x); if (out.length >= n) break; }
  if (out.length < n) for (const x of items) { if (out.length >= n) break; if (!out.includes(x)) out.push(x); }
  return shuffleArr(out);
}
// undefended pieces that the other side attacks (kings excluded)
function hangingSquares(fen) {
  const p = C.parseFen(fen), out = [];
  for (let s = 0; s < 64; s++) {
    const x = p.b[s]; if (!x || x.toLowerCase() === 'k') continue;
    const c = C.colorOf(x);
    if (C.attacked(p, s, otherSide(c)) && !C.attacked(p, s, c)) out.push(s);
  }
  return out;
}
const isCapture = (g, i) => i > 0 && !!g.moves[i - 1].captured;
const ownIdx = g => g.pos.map((f, i) => i).filter(i => i < g.moves.length && g.pos[i].split(' ')[1] === g.me);

// ---------- item builders (data from the last DRILL_GAMES games) ----------
const DRILLS = {
  threat: {
    title: 'Was droht?', group: 'Gefahren sehen', sub: 'Dein Gegner hat gerade gezogen – tippe die Figur an, mit der er etwas droht.',
    build(gs) {
      const out = [];
      for (const { gm: g } of gs) for (const i of ownIdx(g)) {
        if (i < 6 || !['inaccuracy', 'mistake', 'blunder', 'miss'].includes(g.pf.c[i])) continue;
        const pv = pvArr(g.pf.p[i + 1]); if (!pv.length) continue;
        const mate = g.pf.m[i + 1];
        let thr = false; try { thr = Insights.threatBefore(g.pos[i], pv, mate != null && mate !== 0); } catch (e) { /* ignore */ }
        if (!thr) continue;
        const parts = g.pos[i].split(' '); parts[1] = otherSide(parts[1]); parts[3] = '-';
        const nf = parts.join(' ');
        let mo = { kind: null }; try { mo = Explain.lineMotif(nf, { pv, mate }); } catch (e) { /* ignore */ }
        out.push({ gid: g.id, fen: g.pos[i], me: g.me, last: g.moves[i - 1], ans: C.sqIdx(pv[0].slice(0, 2)), threat: pv[0], nullFen: nf, mo, played: g.moves[i].san });
      }
      return out;
    },
  },
  hang: {
    title: 'Hängende Figuren finden', group: 'Gefahren sehen', sub: 'Tippe alle ungedeckten Figuren an, die angegriffen werden – deine und die deines Gegners.',
    build(gs) {
      const out = [];
      for (const { gm: g } of gs) for (const i of ownIdx(g)) {
        if (i < 10) continue;
        const p = C.parseFen(g.pos[i]); if (C.inCheck(p)) continue;
        const h = hangingSquares(g.pos[i]);
        if (h.length < 1 || h.length > 3) continue;
        out.push({ gid: g.id, fen: g.pos[i], me: g.me, last: g.moves[i - 1], ans: h });
      }
      return out;
    },
  },
  predict: {
    title: 'Gegnerzug vorhersagen', group: 'Gefahren sehen', sub: 'Was spielt dein Gegner jetzt? Momente kurz bevor er dir wehgetan hat.',
    build(gs) {
      const out = [];
      for (const { gm: g } of gs) for (let j = 1; j < g.moves.length; j++) {
        if (g.pos[j].split(' ')[1] === g.me || !['mistake', 'blunder'].includes(g.pf.c[j - 1])) continue;
        const mv = g.moves[j]; if (!mv || mv.uci !== g.pf.b[j]) continue;
        let mo = { kind: null }; try { mo = Explain.lineMotif(g.pos[j], { pv: pvArr(g.pf.p[j]), mate: g.pf.m[j] }); } catch (e) { /* ignore */ }
        out.push({ gid: g.id, fen: g.pos[j], me: g.me, last: g.moves[j - 1], ans: [mv.uci, g.pf.b[j]], san: mv.san, mo, mine: g.moves[j - 1].san });
      }
      return out;
    },
  },
  crit: {
    title: 'Kritische Momente erkennen', group: 'Einschätzen und entscheiden', sub: 'Musste man hier genau nachdenken – oder war es Routine?',
    build() { return critPool(); },
  },
  eval: {
    title: 'Wer steht besser?', group: 'Einschätzen und entscheiden', sub: 'Schätze die Stellung ein – ohne zu rechnen.',
    build(gs) {
      const out = [];
      for (const { gm: g } of gs) for (const i of ownIdx(g)) {
        const e = g.pf.e[i];
        if (i < 12 || e == null || g.pf.m[i] != null || Math.abs(e) > 1200 || isCapture(g, i) || C.inCheck(C.parseFen(g.pos[i]))) continue;
        const ans = e >= 150 ? 'w' : e <= -150 ? 'b' : Math.abs(e) <= 60 ? '=' : null;
        if (ans) out.push({ gid: g.id, fen: g.pos[i], me: g.me, last: g.moves[i - 1], ans, e });
      }
      return out;
    },
    pick(items, n) { // about the same number of each answer
      const by = { w: [], '=': [], b: [] }; items.forEach(x => by[x.ans].push(x));
      const k = Math.ceil(n / 3); return shuffleArr([].concat(pickSpread(by.w, k), pickSpread(by['='], k), pickSpread(by.b, k)).slice(0, n));
    },
  },
  ab: {
    title: 'A oder B?', group: 'Einschätzen und entscheiden', sub: 'Zwei Züge, einer davon deiner aus der Partie: Welcher ist besser?',
    // Two kinds of positions (16.12.2026, so „not my move“ is no shortcut): your weak move vs. the best one, and your good
    // move (= engine's top move) vs. a clearly worse alternative (2nd engine line from the raw analysis, ≥ 0,8 pawns worse).
    build(gs) {
      const out = [], recs = new Map(storedGames().map(r => [r.id, r]));
      for (const { gm: g } of gs) for (const i of ownIdx(g)) {
        const c = g.pf.c[i];
        if (['inaccuracy', 'mistake', 'blunder'].includes(c) && g.pf.b[i] && g.pf.b[i] !== g.moves[i].uci) {
          out.push({ gid: g.id, fen: g.pos[i], me: g.me, last: g.moves[i - 1], best: g.pf.b[i], other: g.moves[i].uci, playedU: g.moves[i].uci, played: g.moves[i].san,
            bestSan: sanOf(g.pos[i], g.pf.b[i]), loss: (g.pf.x[i] || 0) / 1000, type: c, flip: Math.random() < 0.5 });
          continue;
        }
        // good own move: the engine's top move, the alternative clearly worse, not opening theory, no mate already on the board
        if (!['brilliant', 'great', 'best', 'excellent'].includes(c) || g.pf.b[i] !== g.moves[i].uci || (g.pf.g[i] || 0) < 80 || g.pf.m[i] != null) continue;
        const rec = recs.get(g.id), ev = rec && rec.ev && rec.ev[i], l2 = ev && ev.l && ev.l[1];
        const alt = l2 && l2.p && l2.p[0];
        if (!alt || alt === g.moves[i].uci) continue;
        out.push({ gid: g.id, fen: g.pos[i], me: g.me, last: g.moves[i - 1], best: g.moves[i].uci, other: alt, playedU: g.moves[i].uci, played: g.moves[i].san,
          bestSan: g.moves[i].san, otherSan: sanOf(g.pos[i], alt), gap: g.pf.g[i], good: true, type: c, flip: Math.random() < 0.5 });
      }
      return out;
    },
    pick(items, n) { // about half each, so your own move is the right answer about as often as not
      const good = items.filter(x => x.good), bad = items.filter(x => !x.good);
      const g = pickSpread(good, Math.min(good.length, Math.ceil(n / 2)));
      return shuffleArr(g.concat(pickSpread(bad, n - g.length)).slice(0, n));
    },
  },
  cand: {
    title: 'Kandidatenzüge', group: 'Einschätzen und entscheiden', sub: 'Markiere deine drei besten Ideen und vergleiche sie mit der Engine.',
    build(gs) {
      const out = [];
      for (const { gm: g } of gs) for (const i of ownIdx(g)) {
        if (i < 10 || g.pf.m[i] != null || (g.pf.g[i] || 0) < 40 || Math.abs(g.pf.e[i] || 0) > 600 || g.pf.c[i] === 'book') continue;
        out.push({ gid: g.id, fen: g.pos[i], me: g.me, last: g.moves[i - 1], played: g.moves[i].san });
      }
      return out;
    },
  },
  convert: {
    title: 'Vorteil verwerten', group: 'Ausspielen', play: true, empty: 'Noch zu wenig Partien, in denen du klar besser standest und nicht gewonnen hast.', sub: 'Stellungen, in denen du klar besser standest – bring den Vorteil gegen die Engine nach Hause.',
    build(gs) {
      const out = [];
      for (const { gm: g } of gs) {
        const res = g.h && g.h.Result, won = (res === '1-0' && g.me === 'w') || (res === '0-1' && g.me === 'b');
        if (won) continue;
        const i = ownIdx(g).find(k => k >= 10 && myCp(g, k) != null && myCp(g, k) >= 300 && myCp(g, k) <= 1500 && g.pf.m[k] == null);
        if (i != null) out.push({ gid: g.id, fen: g.pos[i], me: g.me, start: myCp(g, i), goal: 'win', moves: 12 });
      }
      return out;
    },
  },
  defend: {
    title: 'Verteidigen', group: 'Ausspielen', play: true, sub: 'Schlechtere Stellungen aus deinen Partien – halte sie gegen die Engine.',
    build(gs) {
      const out = [];
      for (const { gm: g } of gs) {
        const i = ownIdx(g).find(k => k >= 10 && myCp(g, k) != null && myCp(g, k) <= -200 && myCp(g, k) >= -500 && g.pf.m[k] == null);
        if (i != null) out.push({ gid: g.id, fen: g.pos[i], me: g.me, start: myCp(g, i), goal: 'hold', moves: 12 });
      }
      return out;
    },
  },
  endgame: {
    title: 'Endspiel-Technik', group: 'Ausspielen', play: true, sub: 'Endspiele aus deinen Partien: gewinnen, wenn du besser stehst, sonst halten.',
    build(gs) {
      const out = [];
      for (const { gm: g } of gs) {
        const i = ownIdx(g).find(k => Insights.phaseOf(g.pos[k], k) === 'end' && myCp(g, k) != null && Math.abs(myCp(g, k)) <= 600 && myCp(g, k) >= -150 && g.pf.m[k] == null);
        if (i != null) { const s = myCp(g, i); out.push({ gid: g.id, fen: g.pos[i], me: g.me, start: s, goal: s >= 150 ? 'win' : 'hold', moves: 15 }); }
      }
      return out;
    },
  },
  opening: {
    title: 'Deine Eröffnungen', group: 'Eröffnung und Tempo', sub: 'Stellungen, in denen du die Theorie verlassen hast: Was spielst du hier?',
    build(gs) {
      const map = new Map();
      for (const { gm: g } of gs) for (const i of ownIdx(g)) {
        if (i > 24 || g.pf.c[i] === 'book' || !['inaccuracy', 'mistake', 'blunder'].includes(g.pf.c[i]) || !g.pf.b[i]) continue;
        const k = fenHash(g.pos[i]);
        if (map.has(k)) { map.get(k).times++; continue; }
        map.set(k, { gid: g.id, fen: g.pos[i], me: g.me, last: g.moves[i - 1], best: g.pf.b[i], bestSan: sanOf(g.pos[i], g.pf.b[i]), played: g.moves[i].san, times: 1, inBook: BOOK.has(k) });
      }
      return [...map.values()];
    },
  },
  timed: {
    title: 'Unter Zeitdruck', group: 'Eröffnung und Tempo', timedTasks: true, empty: 'Löse zuerst mindestens 3 Aufgaben.', sub: 'Schon gelöste Aufgaben nochmal – mit 15 Sekunden pro Aufgabe.',
    build() { const pr = trainProg(); return buildTasks(true).filter(t => pr[t.id] && pr[t.id].ok); },
  },
};
const DRILL_ORDER = ['crit', 'eval', 'ab', 'cand', 'threat', 'hang', 'predict', 'convert', 'defend', 'endgame', 'opening', 'timed'];

// ---------- recommendation: which drill fits the last games best ----------
function drillRecommend(gs) {
  if (gs.length < 5) return [];
  const cs = Insights.causeStats(gs.map(r => r.f)), L = cs.lost || 0;
  if (!L) return [];
  const sh = c => cs.byCause[c] ? cs.byCause[c].lost / L : 0, pc = x => Math.round(x * 100);
  const rec = [
    { k: 'hang', s: sh('hung'), why: x => `${pc(x)} % deiner verlorenen Punkte kamen von eingestellten Figuren.` },
    { k: 'threat', s: sh('threat') + sh('mate'), why: x => `${pc(x)} % deiner verlorenen Punkte kamen von übersehenen Drohungen.` },
    { k: 'predict', s: sh('calc'), why: x => `${pc(x)} % deiner verlorenen Punkte waren Rechenfehler – die Antwort deines Gegners kam unerwartet.` },
    { k: 'cand', s: sh('missed') * 0.8, why: x => `Du lässt oft Chancen liegen (${pc(x / 0.8)} % der verlorenen Punkte) – mehr Kandidaten prüfen hilft.` },
    { k: 'ab', s: sh('positional') * 0.7, why: x => `${pc(x / 0.7)} % der verlorenen Punkte waren ruhige Stellungsfehler.` },
    { k: 'endgame', s: (cs.phases.end || 0) / L * 0.8, why: x => `${pc(x / 0.8)} % deiner verlorenen Punkte entstanden im Endspiel.` },
    { k: 'opening', s: (cs.phases.open || 0) / L * 0.8, why: x => `${pc(x / 0.8)} % deiner verlorenen Punkte entstanden schon in der Eröffnung.` },
    { k: 'timed', s: cs.time.games >= 5 ? cs.time.lost / L * 0.8 : 0, why: x => `${pc(x / 0.8)} % deiner verlorenen Punkte entstanden in Zeitnot.` },
  ];
  // advantage not converted
  let adv = 0, thrown = 0;
  for (const { gm: g } of gs) {
    if (!ownIdx(g).some(k => (myCp(g, k) || 0) >= 300)) continue;
    adv++;
    const res = g.h && g.h.Result; if (!((res === '1-0' && g.me === 'w') || (res === '0-1' && g.me === 'b'))) thrown++;
  }
  if (adv >= 5) rec.push({ k: 'convert', s: thrown / adv * 0.6, why: () => `Von ${adv} Partien mit klarem Vorteil hast du ${thrown} nicht gewonnen.` });
  return rec.filter(r => r.s > 0.08).sort((a, b) => b.s - a.s).slice(0, 2).map(r => ({ k: r.k, why: r.why(r.s) }));
}

// ---------- training card: recommendation (2–3 exercises) + „Alle Übungen“ sheet ----------
function drillPools(gs) {
  const pools = {};
  DRILL_ORDER.forEach(k => { try { pools[k] = DRILLS[k].build(gs).length; } catch (e) { console.warn('drill', k, e); pools[k] = 0; } });
  return pools;
}
const drillRow = (k, sub, pools) => {
  const d = DRILLS[k], n = pools[k], ok = n >= DRILL_MIN, last = (drillLog()[k] || []).slice(-1)[0];
  return `<div class="trrow trdrill${ok ? '' : ' off'}"><div><b>${esc(d.title)}</b><div class="sub">${esc(sub)}${last ? ` <span class="trstat">Zuletzt ${last.ok} von ${last.n}</span>` : ''}` +
    `${ok ? '' : ` <span class="trstat">${esc(d.empty || 'Noch zu wenig passende Stellungen aus deinen Partien.')}</span>`}</div></div>` +
    (ok ? `<button class="iconbtn" data-drill="${k}">Starten</button>` : '') + `</div>`;
};
// recommended exercises for the home card: by the last games' weaknesses, filled up to 2 with exercises not done for a while
function drillRecHtml() {
  const gs = insGames(DRILL_GAMES), pools = drillPools(gs), log = drillLog();
  const recs = drillRecommend(gs).filter(r => pools[r.k] >= DRILL_MIN);
  const lastT = k => ((log[k] || []).slice(-1)[0] || { t: 0 }).t;
  const rest = DRILL_ORDER.filter(k => pools[k] >= DRILL_MIN && !recs.some(r => r.k === k)).sort((a, b) => lastT(a) - lastT(b));
  while (recs.length < 2 && rest.length) { const k = rest.shift(); recs.push({ k, why: DRILLS[k].sub }); }
  return recs.slice(0, 3).map(r => drillRow(r.k, r.why, pools)).join('');
}
function drillAllHtml() {
  const gs = insGames(DRILL_GAMES), pools = drillPools(gs);
  let h = '', grp = null;
  for (const k of DRILL_ORDER) {
    const d = DRILLS[k];
    if (d.group !== grp) { grp = d.group; h += `<div class="trgrp">${esc(grp)}</div>`; }
    h += drillRow(k, d.sub, pools);
  }
  return h;
}
function openAllDrills() { $('drillAll').innerHTML = drillAllHtml(); openModal('mDrills'); }
// started from „Alle Übungen“ → going back to the start screen reopens that window (drillOrigin, used in showView)
let drillOrigin = null;
$('drillAll').addEventListener('click', e => { const dr = e.target.closest('[data-drill]'); if (dr) { closeModals(); startDrill(dr.dataset.drill); drillOrigin = 'all'; } });
function drillSave(k, ok, n) {
  const l = drillLog(); (l[k] = l[k] || []).push({ t: Date.now(), ok, n }); l[k] = l[k].slice(-50); LS.set('sa_drills', l);
  if (k === 'crit') { const c = LS.get('sa_crit', []); c.push({ t: Date.now(), n, ok }); LS.set('sa_crit', c.slice(-100)); }
}
function startDrill(k) {
  const d = DRILLS[k]; if (!d) return;
  if (k === 'crit') { startCrit(); return; }
  if (d.timedTasks) { startTimedTraining(); return; }
  const gs = insGames(DRILL_GAMES);
  const all = d.build(gs);
  if (all.length < DRILL_MIN) return;
  if (d.play) { startPlay(k, pickSpread(all, 5)); return; }
  const items = d.pick ? d.pick(all, DRILL_N) : pickSpread(all, DRILL_N);
  drill = { k, items, i: 0, ok: 0, st: null, res: [] };
  showView('drill'); drillNext(true);
}

// ---------- quiz view ----------
let drill = null;
function drillNext(first) {
  if (!first) drill.i++;
  drill.st = { marks: [], sel: null, moves: [], done: false, right: false, eng: null, busy: false, msg: '' };
  renderDrill();
}
// interactive board for drills (orientation = player's colour) – looks exactly like the main board:
// same square colours/patterns, last move + selection as yellow overlay, dots/rings for legal moves, check glow,
// coordinates only if switched on, same arrow shape
function drillBoard(fen, me, o = {}) {
  const p = C.parseFen(fen), flip = me === 'b';
  const boardImg = S.theme === 'image' ? LS.get('sa_board_img', null) : null;
  const [l, dk] = S.theme === 'custom' ? [S.boardLight, S.boardDark] : boardImg ? ['rgba(255,255,255,.9)', 'rgba(0,0,0,.55)'] : (THEMES[S.theme] || THEMES.green);
  const targets = o.sel != null ? C.legal(p).filter(m => m.from === o.sel) : [];
  const kingInCheck = o.check !== false && C.inCheck(p) ? p.b.indexOf(p.turn === 'w' ? 'K' : 'k') : -1;
  let h = '';
  for (let k = 0; k < 64; k++) {
    const s = flip ? 63 - k : k, r = s >> 3, f = s & 7, light = (r + f) % 2 === 0;
    const pc = p.b[s];
    const cl = ['sq', light ? 'l' : 'd'];
    if (o.marks && o.marks.includes(s)) cl.push('dmark');
    if (o.good && o.good.includes(s)) cl.push('dgood');
    if (o.bad && o.bad.includes(s)) cl.push('dbad');
    let inner = '';
    if (o.last && o.last.includes(s)) inner += `<div class="hl lm" style="background:rgba(255,255,51,.5)"></div>`;
    if (o.sel === s) inner += `<div class="hl" style="background:rgba(255,255,51,.5)"></div>`;
    if (s === kingInCheck) inner += `<div class="hl" style="background:radial-gradient(circle, rgba(255,0,0,.85) 0%, rgba(231,0,0,.5) 35%, rgba(169,0,0,0) 75%)"></div>`;
    if (S.coords) {
      const col = light ? dk : l;
      if (k % 8 === 0) inner += `<span class="co r" style="color:${col}">${8 - r}</span>`;
      if (k >= 56) inner += `<span class="co f" style="color:${col}">${'abcdefgh'[f]}</span>`;
    }
    if (pc) inner += `<div class="pc" style="background-image:url('${pieceUrl(pc)}')"></div>`;
    const tg = targets.find(m => m.to === s);
    if (tg) inner += tg.captured ? '<div class="ring"></div>' : '<div class="dot"></div>';
    const fbk = o.fb && o.fb.find(z => z.s === s);
    if (fbk) inner += fbBadge(fbk.kind);
    h += `<div class="${cl.join(' ')}" data-s="${s}"${boardImg ? '' : ` style="background-color:${light ? l : dk}"`}>${inner}</div>`;
  }
  const svg = o.arrows && o.arrows.length ? `<svg class="darrows" viewBox="0 0 8 8">` +
    o.arrows.map(a => arrowSvg(C.sqIdx(a.u.slice(0, 2)), C.sqIdx(a.u.slice(2, 4)), a.color, flip)).join('') + `</svg>` : '';
  return `<div class="board mboard dboard${boardImg ? ' img' : ' pat-' + (S.pattern || 'none')}"${boardImg ? ` style="background-image:url('${boardImg}')"` : ''}>${h}${svg}</div>`;
}
const GREEN = 'rgba(129,182,76,.85)', RED = 'rgba(220,70,55,.85)', BLUE = 'rgba(70,140,230,.85)', ORANGE = 'rgba(230,160,40,.9)';
// landscape only: this round so far (✓/✗ per position), streak and the last round – there is room next to the board
function liveStatsHtml(k, res, cur, n) {
  if (!document.body.classList.contains('land')) return '';
  res = res || [];
  const dots = Array.from({ length: n }, (_, j) => res[j] === true ? '<i class="ok">✓</i>' : res[j] === false ? '<i class="bad">✗</i>' : `<i class="${j === cur ? 'cur' : ''}"></i>`).join('');
  const done = res.filter(v => v != null), right = done.filter(Boolean).length;
  let streak = 0; for (let j = res.length - 1; j >= 0 && res[j] === true; j--) streak++;
  const last = (drillLog()[k] || []).slice(-1)[0];
  const parts = [done.length ? `${right} von ${done.length} richtig` : 'Noch keine Antwort'];
  if (streak >= 2) parts.push(`Serie ${streak}`);
  if (last) parts.push(`Letzte Runde ${last.ok} von ${last.n}`);
  return `<div class="drlive"><div class="drdots">${dots}</div><div class="sub">${parts.join(' · ')}</div></div>`;
}
function renderDrill() {
  const el = $('viewDrill');
  if (!drill) { el.innerHTML = ''; return; }
  const d = DRILLS[drill.k], n = drill.items.length;
  if (drill.i >= n) {
    el.innerHTML = `<div class="card"><h2 style="margin:0 0 8px">${esc(d.title)}</h2><div class="critres">${drill.ok} von ${n}</div>
      <div class="hint">${drill.ok >= n * 0.8 ? 'Sehr gut!' : drill.ok >= n * 0.5 ? 'Ordentlich – mit etwas Übung wird das zum Reflex.' : 'Hier steckt Potenzial. Genau das kostet dich in deinen Partien Punkte – dranbleiben lohnt sich.'}</div>
      <div class="row" style="margin-top:12px"><button class="primary" id="drAgain">Nochmal</button><button class="iconbtn" id="drBack">Zurück</button></div></div>`;
    fitViewSoon(); return;
  }
  const x = drill.items[drill.i], st = drill.st;
  const last = x.last ? [x.last.from, x.last.to] : null;
  const head = `<div class="cardhead"><h3>${esc(d.title)}</h3><span class="sub">${drill.i + 1} von ${n}</span></div>`;
  const who = `Du spielst ${sideName(x.me)}`;
  let q = '', ui = '', fb = '', bo = { last, sel: st.sel, marks: st.marks.slice(), arrows: [] };
  const nextBtn = `<div class="row"><button class="primary" id="drNext">${drill.i + 1 < n ? 'Weiter' : 'Ergebnis'}</button></div>`;
  const fbox = (ok, html) => `<div class="critfb ${ok ? 'ok' : 'bad'}"><b>${ok ? '✓ Richtig' : '✗ Nicht ganz'}</b> – ${html}</div>`;
  switch (drill.k) {
    case 'threat': {
      q = `${who}. Dein Gegner zog ${esc(x.last ? x.last.san : '')}. Was droht er jetzt? Tippe die Figur an, mit der er droht.`;
      if (st.done) {
        bo.arrows.push({ u: x.threat, color: RED }); bo.good = [x.ans];
        let txt = ''; try { txt = x.mo && x.mo.kind ? Explain.bestText(x.mo) : ''; } catch (e) { /* ignore */ }
        fb = fbox(st.right, `Die Drohung: <b>${esc(sanOf(x.nullFen, x.threat))}</b>. ${esc(txt)}`) + `<div class="hint">In der Partie hast du ${esc(x.played)} gespielt und die Drohung übersehen.</div>` + nextBtn;
      }
      break;
    }
    case 'hang': {
      q = `${who}. Welche Figuren hängen? Tippe alle angegriffenen Figuren an, die nicht gedeckt sind – auf beiden Seiten.`;
      if (!st.done) ui = `<div class="row"><button class="primary" id="drCheck">Fertig</button><span class="sub">${st.marks.length} markiert</span></div>`;
      else {
        bo.marks = []; bo.good = x.ans.filter(s => st.marks.includes(s)); bo.bad = st.marks.filter(s => !x.ans.includes(s));
        const missed = x.ans.filter(s => !st.marks.includes(s));
        bo.marks = missed;
        const p = C.parseFen(x.fen), nm = s => `${p.b[s] && C.colorOf(p.b[s]) === x.me ? 'dein' : 'sein'} ${NOM_MY[p.b[s].toLowerCase()]} auf ${C.sqName(s)}`;
        fb = fbox(st.right, `Ungedeckt und angegriffen: ${x.ans.map(nm).map(esc).join(', ')}.${missed.length && !st.right ? ' Übersehen ist weiß umrandet.' : ''}${bo.bad.length ? ' Rot = nicht hängend.' : ''}`) + nextBtn;
      }
      break;
    }
    case 'predict': {
      q = `${who}. Du hast gerade ${esc(x.mine)} gespielt. Was spielt dein Gegner jetzt? Zieh für ihn.`;
      if (st.done) {
        bo.arrows.push({ u: x.ans[0], color: RED });
        if (!st.right && st.moves[0]) bo.arrows.push({ u: st.moves[0], color: BLUE });
        let txt = ''; try { txt = x.mo && x.mo.kind ? Explain.bestText(x.mo) : ''; } catch (e) { /* ignore */ }
        fb = fbox(st.right, `Dein Gegner spielte <b>${esc(x.san)}</b>. ${esc(txt)}`) + nextBtn;
      }
      break;
    }
    case 'eval': {
      q = `${who}, du bist am Zug. Wer steht besser?`;
      if (!st.done) ui = `<div class="row drchoice"><button class="iconbtn" data-ans="w">Weiß</button><button class="iconbtn" data-ans="=">Ausgeglichen</button><button class="iconbtn" data-ans="b">Schwarz</button></div>`;
      else fb = fbox(st.right, `Bewertung <b>${fmtPawns(x.e)}</b> – ${x.ans === '=' ? 'ausgeglichen' : sideName(x.ans) + ' steht besser'}.`) + nextBtn;
      break;
    }
    case 'ab': {
      const [a, b] = x.flip ? [x.best, x.other] : [x.other, x.best];
      const lab = u => sanOf(x.fen, u);
      q = `${who}, du bist am Zug. Welcher der beiden Züge ist besser?`;
      bo.arrows.push({ u: a, color: BLUE }, { u: b, color: ORANGE });
      if (!st.done) ui = `<div class="drleg"><span><i style="background:${BLUE}"></i>${esc(lab(a))}</span><span><i style="background:${ORANGE}"></i>${esc(lab(b))}</span></div>` +
        (st.msg ? `<div class="hint" style="margin:4px 0 0">${esc(st.msg)}</div>` : '');
      else if (x.good) {
        bo.arrows = [{ u: x.best, color: GREEN }, { u: x.other, color: RED }];
        fb = fbox(st.right, `<b>${esc(x.bestSan)}</b> ist besser – und genau das hast du in der Partie gespielt. ${esc(x.otherSan)} wäre etwa ${(x.gap / 100).toFixed(1).replace('.', ',')} Bauern schlechter gewesen.`) + nextBtn;
      } else {
        bo.arrows = [{ u: x.best, color: GREEN }, { u: x.playedU, color: RED }];
        const lbl = A.CLASSES[x.type] ? A.CLASSES[x.type].label : '';
        fb = fbox(st.right, `<b>${esc(x.bestSan)}</b> ist besser. ${esc(x.played)} war in deiner Partie ${lbl ? `ein${x.type === 'inaccuracy' ? 'e' : ''} ${esc(lbl)}` : 'schwächer'}.`) + nextBtn;
      }
      break;
    }
    case 'cand': {
      q = `${who}, du bist am Zug. Welche drei Züge kommen in Frage? Ziehe sie nacheinander (Pfeile).`;
      st.moves.forEach(u => bo.arrows.push({ u, color: BLUE }));
      if (!st.done) ui = `<div class="row"><button class="primary" id="drCheck"${st.moves.length ? '' : ' disabled'}>${st.busy ? 'Engine rechnet …' : 'Prüfen'}</button><button class="iconbtn" id="drUndo"${st.moves.length ? '' : ' disabled'}>Zurücknehmen</button><span class="sub">${st.moves.length} von 3</span></div>`;
      else {
        const ls = st.eng || [], sg = x.me === 'w' ? 1 : -1;
        bo.arrows = ls.map((l, k) => ({ u: l.pv[0], color: k === 0 ? GREEN : 'rgba(129,182,76,.5)' })).concat(st.moves.filter(u => !ls.some(l => l.pv[0] === u)).map(u => ({ u, color: RED })));
        // compact: one line with the engine's three candidates (found ones in green)
        const rows = ls.map((l, k) => `<span class="drcand${st.moves.includes(l.pv[0]) ? ' hit' : ''}">${k + 1}. ${esc(sanOf(x.fen, l.pv[0]))} ${l.mate != null ? 'M' + Math.abs(l.mate) : fmtPawns(sg * l.cpw)}${st.moves.includes(l.pv[0]) ? ' ✓' : ''}</span>`).join(' · ');
        const hits = ls.filter(l => st.moves.includes(l.pv[0])).length;
        fb = fbox(st.right, `${st.right ? 'Den besten Zug hattest du dabei' : 'Der beste Zug war nicht dabei'} (${hits} von ${ls.length} Engine-Kandidaten gefunden).`) +
          `<div class="drcands">Engine: ${rows}<br><span class="sub">In der Partie: ${esc(x.played)}</span></div>` + nextBtn;
      }
      break;
    }
    case 'opening': {
      q = `${who}, du bist am Zug. Was spielst du hier?${x.times > 1 ? ` (kam in ${x.times} deiner Partien vor)` : ''}`;
      if (st.done) {
        bo.arrows.push({ u: x.best, color: GREEN });
        if (!st.right && st.moves[0]) bo.arrows.push({ u: st.moves[0], color: RED });
        fb = fbox(st.right, `Gut ist <b>${esc(x.bestSan)}</b>${st.right && st.moves[0] !== x.best ? ` – dein Zug steht auch in der Theorie` : ''}. In der Partie hast du ${esc(x.played)} gespielt.`) + nextBtn;
      }
      break;
    }
  }
  if (!st.done && ['predict', 'opening', 'cand'].includes(drill.k) && st.sel != null) ui = (ui || '') + '';
  // instant ✓/✗ right on the board where the answer was given
  if (st.done) {
    const to = u => C.sqIdx(u.slice(2, 4));
    if (drill.k === 'threat' && st.pick != null) bo.fb = [{ s: st.pick, kind: st.right ? 'ok' : 'bad' }];
    else if (['predict', 'opening', 'ab'].includes(drill.k) && st.moves[0]) bo.fb = [{ s: to(st.moves[0]), kind: st.right ? 'ok' : 'bad' }];
    else if (drill.k === 'cand') { const ls = (st.eng || []).map(l => l.pv[0]); bo.fb = st.moves.map(u => ({ s: to(u), kind: ls.includes(u) ? 'ok' : 'bad' })); }
  }
  el.innerHTML = `<div class="card">${head}<div class="mbwrap big">${drillBoard(x.fen, x.me, bo)}</div><div class="critq">${q}</div>${ui}${fb}${liveStatsHtml(drill.k, drill.res, drill.i, n)}</div>`;
  fitViewSoon();
}
function drillAnswer(right) {
  const st = drill.st; if (st.done) return;
  st.done = true; st.right = right; if (right) drill.ok++;
  (drill.res = drill.res || [])[drill.i] = !!right;
  renderDrill();
}
// a move entered on the drill board (tap from, tap to); promotion always to a queen
function drillMoveInput(s) {
  const x = drill.items[drill.i], st = drill.st, p = C.parseFen(x.fen);
  if (st.sel == null) { if (p.b[s] && C.colorOf(p.b[s]) === p.turn) st.sel = s; renderDrill(); return null; }
  if (s === st.sel) { st.sel = null; renderDrill(); return null; } // tap the selected piece again = deselect
  const ms = C.legal(p).filter(m => m.from === st.sel && m.to === s);
  st.sel = null;
  if (!ms.length) { if (p.b[s] && C.colorOf(p.b[s]) === p.turn) st.sel = s; renderDrill(); return null; }
  const m = ms.find(z => !z.promo || /q/i.test(z.promo)) || ms[0];
  return C.uci(m);
}
$('viewDrill').addEventListener('click', async e => {
  if (!drill) return;
  if (e.target.closest('#drAgain')) { startDrill(drill.k); return; }
  if (e.target.closest('#drBack')) { showView('home'); return; }
  if (e.target.closest('#drNext')) {
    drillNext(false);
    if (drill.i >= drill.items.length) drillSave(drill.k, drill.ok, drill.items.length);
    return;
  }
  const x = drill.items[drill.i], st = drill.st; if (!x || st.done) return;
  const a = e.target.closest('[data-ans]');
  if (a) { drillAnswer(a.dataset.ans === (drill.k === 'ab' ? x.best : x.ans)); return; }
  if (e.target.closest('#drUndo')) { st.moves.pop(); renderDrill(); return; }
  if (e.target.closest('#drCheck')) {
    if (drill.k === 'hang') { const set = new Set(st.marks); drillAnswer(set.size === x.ans.length && x.ans.every(s => set.has(s))); return; }
    if (drill.k === 'cand' && st.moves.length && !st.busy) {
      st.busy = true; renderDrill();
      try {
        await Engine.init();
        const r = await Engine.search({ fen: x.fen, depth: 30, movetime: 900, multipv: 3, kind: 'drill', front: true });
        st.eng = (r && r.lines || []).filter(l => l.pv && l.pv[0]);
      } catch (err) { st.eng = []; }
      st.busy = false;
      if (drill.items[drill.i] !== x) return;
      drillAnswer(!!(st.eng[0] && st.moves.includes(st.eng[0].pv[0])));
    }
    return;
  }
  const sq = e.target.closest('.dboard .sq');
  if (!sq || Date.now() - drDragEnd < 400) return; // the click after a drag was already handled on drop
  if (S.moveInput === 'drag' && MOVE_DRILLS.includes(drill.k) && drill.st.sel != null) { const p = C.parseFen(drill.items[drill.i].fen), q = p.b[+sq.dataset.s]; if (!q || C.colorOf(q) !== p.turn) return; } // drag only: no tap-to-move
  drillSquare(+sq.dataset.s);
});
const MOVE_DRILLS = ['predict', 'opening', 'cand', 'ab'];
// a tap (or a drop) on square s of the drill board
function drillSquare(s) {
  const x = drill.items[drill.i], st = drill.st; if (!x || st.done) return;
  if (drill.k === 'threat') {
    const p = C.parseFen(x.fen);
    if (!p.b[s] || C.colorOf(p.b[s]) === x.me) return; // only opponent pieces
    st.pick = s;
    drillAnswer(s === x.ans);
  } else if (drill.k === 'hang') {
    const p = C.parseFen(x.fen); if (!p.b[s] || p.b[s].toLowerCase() === 'k') return;
    const k = st.marks.indexOf(s); if (k >= 0) st.marks.splice(k, 1); else st.marks.push(s);
    renderDrill();
  } else if (MOVE_DRILLS.includes(drill.k)) {
    const u = drillMoveInput(s); if (!u) return;
    if (drill.k === 'cand') { if (!st.moves.includes(u) && st.moves.length < 3) st.moves.push(u); renderDrill(); return; }
    if (drill.k === 'ab') {
      if (u !== x.best && u !== x.other) { st.msg = 'Spiel einen der beiden Züge mit Pfeil.'; renderDrill(); return; }
      st.moves = [u]; drillAnswer(u === x.best); return;
    }
    st.moves = [u];
    if (drill.k === 'predict') drillAnswer(x.ans.includes(u));
    else drillAnswer(u === x.best || BOOK.has(fenHash(C.toFen(C.make(C.parseFen(x.fen), C.findMove(C.parseFen(x.fen), u))))));
  }
}
// drag & drop on the drill board (like the main board): pick up an own piece, the square under it is outlined, drop = move
let drDrag = null, drDragEnd = 0;
function drSqAt(board, cx, cy) {
  const r = board.getBoundingClientRect(), c = Math.floor((cx - r.left) / r.width * 8), w = Math.floor((cy - r.top) / r.height * 8);
  if (c < 0 || c > 7 || w < 0 || w > 7) return -1;
  const k = w * 8 + c; return drill.items[drill.i].me === 'b' ? 63 - k : k;
}
$('viewDrill').addEventListener('pointerdown', e => {
  if (!drill || drDrag || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const x = drill.items[drill.i], st = drill.st; if (!x || st.done || st.busy || !MOVE_DRILLS.includes(drill.k)) return;
  const sqEl = e.target.closest('.dboard .sq'); if (!sqEl) return;
  const s = +sqEl.dataset.s, p = C.parseFen(x.fen);
  if (!p.b[s] || C.colorOf(p.b[s]) !== p.turn || S.moveInput === 'tap') return;
  drDrag = { from: s, id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false, piece: p.b[s], board: sqEl.closest('.dboard') };
});
$('viewDrill').addEventListener('pointermove', e => {
  const d = drDrag; if (!d || e.pointerId !== d.id) return;
  const r = d.board.getBoundingClientRect(), size = r.width / 8;
  if (!d.moved) {
    if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < Math.max(6, size * 0.12)) return;
    d.moved = true;
    if (drill.st.sel !== d.from) { drill.st.sel = d.from; renderDrill(); d.board = $('viewDrill').querySelector('.dboard'); }
    const g = document.createElement('div');
    g.className = 'dragpc';
    g.style.cssText = `width:${size}px;height:${size}px;background-image:url('${pieceUrl(d.piece)}')`;
    document.body.appendChild(g); d.ghost = g;
    const src = d.board.querySelector(`.sq[data-s="${d.from}"] .pc`); if (src) src.style.opacity = '.3';
    d.mark = document.createElement('div'); d.mark.className = 'dragsq'; d.board.appendChild(d.mark);
  }
  const lift = e.pointerType === 'touch' ? size * 0.3 : 0; d.lift = lift;
  d.ghost.style.transform = `translate(${e.clientX - size / 2}px, ${e.clientY - size / 2 - lift}px) scale(${e.pointerType === 'touch' ? 1.15 : 1})`;
  const t = drSqAt(d.board, e.clientX, e.clientY - lift);
  if (t < 0) d.mark.style.display = 'none';
  else { const vi = drill.items[drill.i].me === 'b' ? 63 - t : t; Object.assign(d.mark.style, { display: '', left: (vi & 7) * 12.5 + '%', top: (vi >> 3) * 12.5 + '%' }); }
  e.preventDefault();
});
function drEndDrag(e) {
  const d = drDrag; if (!d || e.pointerId !== d.id) return;
  drDrag = null;
  if (!d.moved) return; // a plain tap → the click handler
  if (d.ghost) d.ghost.remove();
  drDragEnd = Date.now();
  const t = e.type === 'pointerup' ? drSqAt(d.board, e.clientX, e.clientY - (d.lift || 0)) : -1;
  if (t < 0 || t === d.from) { renderDrill(); return; } // dropped off the board → back, stays selected
  drill.st.sel = d.from; drillSquare(t);
}
$('viewDrill').addEventListener('pointerup', drEndDrag);
$('viewDrill').addEventListener('pointercancel', drEndDrag);

// ---------- play drills on the main board (convert / defend / endgame) ----------
// game.play = { k, items, idx, me, goal, start, max, own, busy, done, ok, ev, msg, results }
function startPlay(k, items, idx = 0, results = []) {
  const x = items[idx];
  Engine.cancel('live');
  game = { headers: {}, startFen: x.fen, moves: [], free: true, trainer: false,
    play: { k, items, idx, me: x.me, goal: x.goal, start: x.start, max: x.moves, own: 0, busy: false, done: false, ok: false, ev: x.start, msg: '', results } };
  positions = [x.fen]; evals = []; cls = []; variation = null; selected = null; ply = 0; liveLines = null;
  flipped = x.me === 'b'; trainArrow = null;
  closeModals();
  showView('board');
  document.body.classList.add('training', 'playing'); document.body.classList.remove('traindone');
  renderBoardAndInfo(); renderTrainCard();
  if (C.parseFen(x.fen).turn !== x.me) playEngineReply();
}
function playApply(u) {
  const fen = curFen(), p = C.parseFen(fen), m = C.findMove(p, u); if (!m) return;
  const s = C.san(p, m), np = C.make(p, m);
  animMove({ from: m.from, to: m.to, san: s }); Sound.forMove({ san: s }, C.toFen(np));
  game.moves = game.moves.slice(0, ply);
  game.moves.push({ san: s, uci: u, from: m.from, to: m.to, piece: m.piece, captured: m.captured, promo: m.promo || null, fenBefore: fen, fenAfter: C.toFen(np) });
  positions = [game.startFen, ...game.moves.map(x => x.fenAfter)]; ply = positions.length - 1;
}
// result check; ev = evaluation from the player's view (cp, mate as ±100000)
function playCheck() {
  const P = game.play, p = C.parseFen(curFen()), stt = C.status(p);
  let end = null;
  if (stt === 'mate') end = p.turn === P.me ? { ok: false, msg: 'Du wurdest mattgesetzt.' } : { ok: true, msg: 'Schachmatt – sauber verwertet!' };
  else if (stt === 'stalemate') end = { ok: P.goal === 'hold', msg: P.goal === 'hold' ? 'Patt – Remis gehalten!' : 'Patt – der Sieg ist weg.' };
  else if (P.goal === 'win') {
    if (P.ev < 100) end = { ok: false, msg: `Der Vorteil ist weg (${fmtPawns(P.ev)}).` };
    else if (P.own >= P.max) end = P.ev >= P.start - 50 ? { ok: true, msg: `Vorteil gehalten und ausgebaut (${fmtPawns(P.ev)}).` } : { ok: false, msg: `Noch besser, aber weniger als vorher (${fmtPawns(P.start)} → ${fmtPawns(P.ev)}).` };
  } else {
    if (P.ev < Math.min(P.start - 200, -300)) end = { ok: false, msg: `Die Stellung ist verloren gegangen (${fmtPawns(P.ev)}).` };
    else if (P.own >= P.max) end = { ok: true, msg: `Gehalten! ${P.max} Züge ohne weiteren Schaden (${fmtPawns(P.ev)}).` };
  }
  if (end) { P.done = true; P.ok = end.ok; P.msg = end.msg; P.results.push(end.ok); document.body.classList.remove('playing'); renderBoardAndInfo(); }
  return !!end;
}
async function playEngineReply() {
  const P = game.play; if (!P || P.done) return;
  P.busy = true; renderTrainCard();
  let r = null;
  try { await Engine.init(); r = await Engine.search({ fen: curFen(), depth: 30, movetime: 650, multipv: 1, kind: 'play', front: true }); } catch (e) { /* ignore */ }
  if (!game || game.play !== P) return;
  const l = r && r.lines[0], sg = P.me === 'w' ? 1 : -1;
  if (l) { P.ev = l.mate != null ? (sg * l.mate > 0 ? 100000 : -100000) : sg * l.cpw; P.line = { cpw: l.cpw, mate: l.mate, pv: [] }; renderEvalBar(); }
  P.busy = false;
  if (playCheck()) { renderTrainCard(); return; }
  if (l && l.pv && l.pv[0]) { playApply(l.pv[0]); renderBoardAndInfo(); }
  playCheck();
  renderTrainCard();
}
function playAfterUser() {
  const P = game.play; if (!P || P.done) return;
  P.own++;
  if (playCheck()) { renderTrainCard(); return; }
  playEngineReply();
}
function renderPlayCard() {
  const el = $('trainCard'), P = game.play, d = DRILLS[P.k];
  el.classList.toggle('solved', P.done && P.ok); el.classList.toggle('helped', P.done && !P.ok);
  const goal = P.goal === 'win' ? `Verwerte deinen Vorteil (${fmtPawns(P.start)})` : `Halte die Stellung (${fmtPawns(P.start)})`;
  const nextLbl = P.idx + 1 < P.items.length ? 'Nächste Stellung ›' : 'Ergebnis';
  if (P.idx >= P.items.length) {
    const ok = P.results.filter(Boolean).length;
    el.innerHTML = `<div class="ttask">${esc(d.title)}: ${ok} von ${P.results.length}</div><div class="tinfo"><div class="tbad">${ok >= P.results.length * 0.6 ? 'Stark – du bringst deine Stellungen sicher über die Zeit.' : 'Genau hier gehen in deinen Partien Punkte verloren. Dranbleiben!'}</div></div>
      <div class="row"><button class="primary" id="plAgain">Nochmal</button><button class="iconbtn" id="plBack">Zurück</button></div>`;
    fitTrainCard(); return;
  }
  if (P.done) {
    el.innerHTML = `<div class="tsolved"><div class="tsico">${P.ok ? '✓' : '!'}</div><div><div class="tst">${P.ok ? 'Geschafft!' : 'Nicht geschafft'}</div><div class="tss">${esc(P.msg)}</div></div></div>
      <div class="tinfo"><div class="tbad">Du kannst jetzt frei weiterspielen oder die Engine-Bewertung ansehen.</div></div>
      <div class="row"><button class="iconbtn" id="plRetry">Nochmal</button><button class="primary" id="plNext">${nextLbl}</button></div>`;
  } else {
    el.innerHTML = `<div class="meta"><span>${esc(d.title)} · Stellung ${P.idx + 1} von ${P.items.length}</span><span>Zug ${Math.min(P.own + 1, P.max)} von ${P.max}</span></div>
      <div class="ttask"><span class="ttxt">${esc(goal)}</span></div>
      <div class="tinfo"><div class="tbad">${P.busy ? 'Die Engine überlegt …' : `Du spielst ${sideName(P.me)} gegen die Engine. ${P.goal === 'win' ? 'Der Vorteil soll bleiben – kein Risiko, keine Geschenke.' : 'Nicht weiter verschlechtern, aktiv verteidigen.'}`}</div></div>
      <div class="row"><button class="iconbtn" id="plGive">Aufgeben</button><button class="iconbtn" id="plNext">Überspringen</button></div>`;
  }
  fitTrainCard();
}
function playCardClick(e) {
  const P = game.play;
  if (e.target.closest('#plBack')) { showView('home'); return; }
  if (e.target.closest('#plAgain')) { startDrill(P.k); return; }
  if (e.target.closest('#plRetry')) { P.results.pop(); startPlay(P.k, P.items, P.idx, P.results); return; }
  if (e.target.closest('#plGive') && !P.done) { P.done = true; P.ok = false; P.msg = 'Aufgegeben.'; P.results.push(false); document.body.classList.remove('playing'); renderBoardAndInfo(); renderTrainCard(); return; }
  if (e.target.closest('#plNext')) {
    if (!P.done) P.results.push(false);
    if (P.idx + 1 < P.items.length) startPlay(P.k, P.items, P.idx + 1, P.results);
    else { drillSave(P.k, P.results.filter(Boolean).length, P.results.length); P.idx = P.items.length; P.done = true; document.body.classList.remove('playing'); renderTrainCard(); }
  }
}
{ const orig = $('trainCard').onclick; $('trainCard').onclick = e => { if (game && game.play) { playCardClick(e); return; } orig(e); }; }

// ---------- „Unter Zeitdruck“: solved tasks again with a timer ----------
const TIMED_SEC = 15;
let trainTimed = false, timedTick = null;
function startTimedTraining() {
  const pr = trainProg();
  const solved = shuffleArr(buildTasks(true).filter(t => pr[t.id] && pr[t.id].ok)).slice(0, DRILL_N);
  if (!solved.length) return;
  trainTimed = { ok: 0, n: solved.length, saved: false };
  trainTasks = solved; openTask(0);
}
// seconds left (frozen once the task is over)
function timedLeft() {
  if (!trainSt || !trainSt.t0) return TIMED_SEC;
  if ((trainSt.done || trainSt.shown) && !trainSt.tEnd) trainSt.tEnd = Date.now();
  return Math.max(0, Math.ceil(TIMED_SEC - ((trainSt.tEnd || Date.now()) - trainSt.t0) / 1000));
}
// called every 250 ms while a timed task runs
function timedLoop() {
  clearInterval(timedTick);
  timedTick = setInterval(() => {
    if (!trainTimed || !game || !game.trainer) { clearInterval(timedTick); return; }
    const el = $('trTimer');
    if (!trainSt || trainSt.done || trainSt.shown) return;
    if (trainSt.busy && !trainSt.t0) return;
    if (!trainSt.t0) trainSt.t0 = Date.now();
    const left = Math.max(0, TIMED_SEC - (Date.now() - trainSt.t0) / 1000);
    if (el) { el.textContent = `${Math.ceil(left)} s`; el.classList.toggle('low', left <= 5); }
    if (left <= 0 && !trainSt.busy) {
      const t = trainTasks[trainIdx];
      trainSt.shown = true; trainSt.tEnd = trainSt.t0 + TIMED_SEC * 1000; trainArrow = taskLine(t)[trainSt.step] || t.best;
      trainSt.msg = 'Zeit abgelaufen! Der blaue Pfeil zeigt den besten Zug.'; trainSt.good = false;
      renderBoard(); renderTrainCard();
    }
  }, 250);
}

// ---------- no scrolling in exercise screens ----------
// Quiz screens (#viewDrill, #viewCrit) fill exactly the screen: fixed board size (same for every position, so it never
// moves), texts are clamped, buttons sit at the bottom, page scrolling is locked (body.lockview → syncScrollLock).
const LOCK_RESERVE = 250; // px kept for header, question, feedback and buttons below the board
function fitView() {
  const b = document.body;
  const el = view === 'drill' ? $('viewDrill') : view === 'crit' ? $('viewCrit') : null;
  const card = el && el.querySelector('.card');
  const land = b.classList.contains('land');
  if (!card || (window.innerWidth >= 900 && !land)) {
    if (b.classList.contains('lockview')) b.classList.remove('lockview');
    if (card) { card.style.height = ''; card.style.maxHeight = ''; }
    return;
  }
  if (!b.classList.contains('lockview')) b.classList.add('lockview');
  if ((scrollLockY != null ? scrollLockY : window.scrollY) !== 0) scrollToLocked(0);
  const off = scrollLockY != null ? scrollLockY : window.scrollY;
  const top = card.getBoundingClientRect().top + off;
  const H = Math.floor(window.innerHeight - top - Math.max(10, safeBottom() - 14));
  card.style.height = ''; card.style.maxHeight = H + 'px'; // natural height (not stretched), never taller than the screen
  const wrap = card.querySelector('.mbwrap');
  if (wrap) {
    const inner = card.clientWidth - 24;
    // landscape: board left over the full card height, text and buttons right of it
    wrap.style.maxWidth = land ? Math.max(160, Math.min(H - 24, inner * 0.56)) + 'px' : Math.max(180, Math.min(inner, H - LOCK_RESERVE)) + 'px';
    if (land) wrap.style.width = wrap.style.maxWidth; else wrap.style.width = '';
  }
}
window.addEventListener('resize', () => { if (view === 'drill' || view === 'crit') fitView(); });
if (window.visualViewport) visualViewport.addEventListener('resize', () => { if (view === 'drill' || view === 'crit') fitView(); });
function fitViewSoon() { fitView(); requestAnimationFrame(() => fitView()); setTimeout(fitView, 120); }
