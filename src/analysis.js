// Move classification + accuracy, independent of UI.
const Analysis = (() => {
  const C = typeof Chess !== 'undefined' ? Chess : require('./chess.js');

  const winPct = cp => {
    const x = Math.max(-1000, Math.min(1000, cp));
    return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * x)) - 1);
  };
  const moveAccuracy = loss => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));

  // own badge glyphs (drawn for Zugzwang, 17.12.2026): white strokes on a 24×24 grid – no third-party graphics
  const gSt = (d, w) => `<path d="${d}" fill="none" stroke="#fff" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const gDot = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/>`;
  const gEx = x => gSt(`M${x} 5.6v7.6`, 3.5) + gDot(x, 17.9, 2.05);
  const gQ = x => gSt(`M${x - 3.1} 8.4c0-2 1.4-3.2 3.2-3.2s3.2 1.2 3.2 3c0 1.5-.9 2.2-1.9 2.8-.9.5-1.3 1.1-1.3 2.1v.3`, 3) + gDot(x + 0.1, 17.9, 1.95);
  const gSvg = inner => `<svg viewBox="0 0 24 24" width="74%" height="74%" aria-hidden="true" style="overflow:visible">${inner}</svg>`;
  const gStar = (() => { const p = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 3.9 : 8.6; p.push((12 + r * Math.cos(a)).toFixed(2) + ' ' + (12.6 + r * Math.sin(a)).toFixed(2)); } return 'M' + p.join('L') + 'Z'; })();
  const gCheck = gSvg(gSt('M6.6 12.6l3.6 3.6 7.2-7.4', 3.2));
  const CLASSES = {
    book:       { desc: 'Ein bekannter Eröffnungszug aus der Theorie – so spielen ihn auch starke Spieler.', label: 'Theoriezug',     sym: '<svg viewBox="0 0 24 24" width="64%" height="64%" aria-hidden="true"><path fill="#fff" d="M3 5.2C3 4.5 3.6 4 4.3 4c2.6 0 5 .6 6.7 1.9V20c-1.7-1.2-4.1-1.8-6.7-1.8-.7 0-1.3-.5-1.3-1.2zm18 0V17c0 .7-.6 1.2-1.3 1.2-2.6 0-5 .6-6.7 1.8V5.9C14.7 4.6 17.1 4 19.7 4c.7 0 1.3.5 1.3 1.2z"/></svg>', color: '#a88865', phrase: 'ist ein Theoriezug' },
    brilliant:  { desc: 'Ein starkes Figurenopfer: Du gibst Material her, und die Stellung bleibt trotzdem gut. Selten und schwer zu finden.', label: 'Brillant',       sym: gSvg(gEx(9.1) + gEx(14.9)), color: '#1baca6', phrase: 'ist brillant' },
    tricky:     { desc: 'Ein Zug mit Hintergedanken: nicht ganz der beste, aber er stellt deinem Gegner eine Falle – nur ein einziger Zug hält seine Stellung.', label: 'Tricky',         sym: gSvg(gEx(7.6) + gQ(14.9)), color: '#9a72d6', phrase: 'ist tricky' },
    great:      { desc: 'Der einzige wirklich gute Zug: Fast jeder andere Zug hätte die Stellung deutlich verschlechtert.', label: 'Großartig',      sym: gSvg(gEx(12)),  color: '#5b8baf', phrase: 'ist ein großartiger Zug' },
    best:       { desc: 'Der Zug, den die Engine in dieser Stellung als besten bewertet.', label: 'Am besten',     sym: gSvg(`<path d="${gStar}" fill="#fff" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/>`),  color: '#81b64c', phrase: 'ist der beste Zug' },
    excellent:  { desc: 'Fast so gut wie der beste Zug – der Unterschied ist kaum messbar.', label: 'Exzellent',      sym: gCheck, color: '#81b64c', phrase: 'ist exzellent' },
    good:       { desc: 'Ein solider Zug, der die Stellung im Wesentlichen hält, aber es gab etwas Besseres.', label: 'Gut',            sym: gCheck,  color: '#95b776', phrase: 'ist gut' },
    forced:     { label: 'Erzwungen',      sym: gSvg(gSt('M5.8 12h11M13.2 7.6l4.4 4.4-4.4 4.4', 3)),  color: '#96af8b', phrase: 'ist erzwungen' },
    inaccuracy: { desc: 'Ein kleiner Fehler: Die Stellung wird etwas schlechter, aber nichts Entscheidendes geht verloren.', label: 'Ungenau',  sym: gSvg(gQ(8.9) + gEx(16.4)), color: '#f7c631', phrase: 'ist eine Ungenauigkeit' },
    mistake:    { desc: 'Ein deutlicher Fehler, der deine Gewinnchancen spürbar senkt – etwa ein Bauer weniger oder eine klar schlechtere Stellung.', label: 'Fehler',         sym: gSvg(gQ(12)),  color: '#ffa459', phrase: 'ist ein Fehler' },
    miss:       { desc: 'Der Gegner hatte gerade einen Fehler gemacht, und du hast die Gelegenheit, ihn zu bestrafen, nicht genutzt – oder du hast ein schnelles Matt übersehen.', label: 'Verpasst',       sym: '<svg viewBox="0 0 24 24" width="66%" height="66%" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/></svg>', color: '#ff7769', phrase: 'verpasst eine Chance' },
    blunder:    { desc: 'Ein schwerer Fehler, der die Partie kippen kann – meist wird eine Figur, die Dame oder ein Matt übersehen.', label: 'Patzer',         sym: gSvg(gQ(8.2) + gQ(15.6)), color: '#fa412d', phrase: 'ist ein Patzer' },
  };
  const ORDER = ['book', 'brilliant', 'great', 'tricky', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'miss', 'blunder'];

  // Did the move leave a piece en prise for a net material loss of >= 2?
  function isSacrifice(move, fenAfter) {
    const t = move.piece.toLowerCase();
    if (t === 'p' || t === 'k' || move.promo) return false;
    const pv = C.VAL[t], cv = move.captured ? C.VAL[move.captured.toLowerCase()] : 0;
    const p1 = C.parseFen(fenAfter);
    const caps = C.legal(p1).filter(x => x.to === move.to);
    if (!caps.length) return false;
    const v = m => (m.piece.toLowerCase() === 'k' ? 100 : C.VAL[m.piece.toLowerCase()]);
    caps.sort((a, b) => v(a) - v(b));
    const cap = caps[0];
    const p2 = C.make(p1, cap);
    const defended = C.legal(p2).some(x => x.to === move.to);
    const net = pv - cv - (defended ? Math.min(v(cap), 9) : 0);
    return net >= 2;
  }

  // Pieces (no pawns/king) of `side` that are not safe: attacked by a cheaper piece, or more attackers than defenders
  // (simple exchange check, idea as in the open-source WintrChess reporter). minVal: ignore pieces worth <= minVal.
  function unsafePieces(p, side, minVal = 0) {
    const opp = side === 'w' ? 'b' : 'w', out = [];
    const capturers = (q, sq, by) => { try { return C.legal({ ...q, turn: by, ep: -1 }).filter(m => m.to === sq); } catch (e) { return []; } };
    for (let s = 0; s < 64; s++) {
      const x = p.b[s]; if (!x || (x === x.toUpperCase() ? 'w' : 'b') !== side) continue;
      const t = x.toLowerCase(); if (t === 'p' || t === 'k' || C.VAL[t] <= minVal) continue;
      const att = capturers(p, s, opp); if (!att.length) continue;
      if (att.some(m => C.VAL[m.piece.toLowerCase()] < C.VAL[t])) { out.push(s); continue; }
      // play the cheapest capture for real: the capturer leaves its square, so a king may recapture an undefended piece
      const cap = att.slice().sort((a, b) => (C.VAL[a.piece.toLowerCase()] || 100) - (C.VAL[b.piece.toLowerCase()] || 100))[0];
      const q = { ...p, b: p.b.slice() }; q.b[s] = side === 'w' ? 'n' : 'N'; q.b[cap.from] = null;
      if (att.length > capturers(q, s, side).length) out.push(s);
    }
    return out;
  }

  // evals[i] = { lines:[{cpw, pv:[uci...]}], terminal } (white POV). Returns classification for move i.
  // ---- chess.com-calibrated review model (fitted on the user's games vs. chess.com Game Review, see CLAUDE.md) ----
  // Expected points: logistic in centipawns, steepness grows with the mover's rating (weaker players convert less reliably).
  const EP = {
    k: 0.003, r0: 1300, base: 700,          // k(R) = k * (R + r0) / (base + r0)
    tE: 0.02, tG: 0.05, tI: 0.08, tM: 0.22,  // expected-points loss limits: excellent/good/inaccuracy/mistake (else blunder)
    bestRaw: 0.03,                           // engine's top move only counts as "best" if it really keeps the evaluation
    // Brilliant (30.12.2026, fitted on 100 games with a chess.com brilliant + 38 own games): a piece is offered or left en prise
    // (net exchange loss >= brilNet), the move is (nearly) best, the mover does not stand worse, and it is no late endgame.
    brilNet: 1, brilLoss: 0.055, brilMinCp: -60, brilPieces: 18, brilLate: 12, brilAlt: 700, // brilAlt: not winning anyway (best other move, cp)
    brilStayLoss: 0.02, brilStayAlt: 1000,   // a piece that was attacked before and is just left there needs clearer evidence
    greatGap: 0.07, greatMinWin: 0.42, greatMax2nd: 700,       // 29.12.2026 on 31 real games + 18 games with every move labelled (hits 39 → 55 of 97)
    missOpp: 0.10, missMin: 0.05, missMinWin: 0.30, // opponent just lost >= 0.10, this move gives >= 0.05 back and does not leave a lost position (30.12.2026)
    missMate: 3,                             // letting go of a forced mate in <= 3 (or prolonging a mate in 1) is a miss
    // 30.12.2026: the separate capped curve of 28.12. was worse on 10 fresh real games (see CLAUDE.md) – back to the loss used for the classes
    accA: 16, accP: 0.7, accMin: -40,        // move accuracy = max(accMin, 100 - accA * (100*loss)^accP), book = 100, game = mean (clamped)
    bookExt: 6, bookLoss: 0.03,              // theory continues up to ply 6 while moves stay near-perfect
    // 23.12.2026 recalibrated on 5 new games (accuracy RMSE 5.3 → 3.1, leave-one-game-out 5.3 → 4.2): accMin −100 → −40, bookExt 10 → 6
    // 24.12.2026 checked on 10 more games (accuracy 4.6 → 3.6 there, all 15: 3.35); tM 0.30 → 0.22 (blunders 15 → 32, chess.com 39), bestRaw 0.02 → 0.03
    trickGap: 0.15, trickMaxWin: 0.90, trickMinWin: 0.15, trickMaxLoss: 0, trickNoCap: true, // tricky: opponent has only one good answer (gap best/2nd ≥ trickGap for him)
    defaultElo: 1000, liOffset: 400,
    mateBl: 0, mateMi: 0,                    // allowing a forced mate in <= mateBl: blunder, <= mateMi: mistake (0 = off)
  };
  const ratingOf = (game, color) => {
    const h = game.headers || {};
    const v = parseInt(color === 'w' ? h.WhiteElo : h.BlackElo, 10);
    if (!(v > 0)) return EP.defaultElo;
    // Lichess ratings are higher than chess.com ratings for the same strength (calibrated 01.12.2026 on 10 Lichess games)
    return /lichess\.org/.test(h.Site || '') ? Math.max(100, v - EP.liOffset) : v;
  };
  const expPts = (cp, rating) => {
    const k = EP.k * (rating + EP.r0) / (EP.base + EP.r0);
    const x = Math.max(-2000, Math.min(2000, cp));
    return 1 / (1 + Math.exp(-k * x));
  };
  const moveAcc = loss => Math.max(EP.accMin, 100 - EP.accA * Math.pow(loss * 100, EP.accP));

  // evals[i] = { lines:[{cpw, pv:[uci...]}], terminal } (white POV). Returns classification for move i.
  // Net gain of a capture sequence on sq for the side to move (cheapest capturer first, only legal moves); null = nothing to take
  function exchange(p, sq, d = 0) {
    if (d > 7) return 0;
    const caps = C.legal(p).filter(m => m.to === sq && m.captured);
    if (!caps.length) return null;
    const v = x => C.VAL[x.toLowerCase()] || 0;
    caps.sort((a, b) => (v(a.piece) || 50) - (v(b.piece) || 50));
    const m = caps[0], r = exchange(C.make(p, m), sq, d + 1);
    return v(m.captured) - Math.max(0, r || 0) + (m.promo ? v(m.promo) - 1 : 0);
  }
  // Pieces (no pawns) of `side` the opponent could win if it were his move: [{sq, gain}]
  function enPrise(p, side) {
    const opp = side === 'w' ? 'b' : 'w', q = { ...p, turn: opp, ep: p.turn === opp ? p.ep : -1 }, out = [];
    let caps; try { caps = C.legal(q).filter(m => m.captured); } catch (e) { return out; }
    for (const sq of new Set(caps.map(m => m.to))) {
      const x = p.b[sq]; if (!x || C.VAL[x.toLowerCase()] < 3) continue;
      const gain = exchange(q, sq); if (gain > 0) out.push({ sq, gain });
    }
    return out;
  }
  // alt: evaluation (mover's view, cp) of the best other move; after: evaluation after the move
  function isBrilliant(p0, m, fenAfter, line, loss, after, alt, inCheck) {
    if (loss > EP.brilLoss || after < EP.brilMinCp || m.promo) return false;
    const n = p0.b.filter(Boolean).length, late = n < EP.brilPieces;
    if (n < EP.brilLate) return false;
    const side = p0.turn, p1 = C.parseFen(fenAfter), v = x => (x ? C.VAL[x.toLowerCase()] || 0 : 0);
    const top = enPrise(p1, side).sort((a, b) => b.gain - a.gain)[0];
    if (!top || top.gain - v(m.captured) < EP.brilNet) return false;
    const moved = top.sq === m.to, was = enPrise(p0, side).some(x => x.sq === (moved ? m.from : top.sq));
    if (moved && !was && !late) return true; // a piece goes where it can be taken
    if (late && (!moved || was)) return false;
    // material balance of the move after the engine's line (up to 8 plies)
    let q = p1, bal = v(m.captured);
    for (const u of (line.pv || []).slice(0, 8)) {
      const x = C.legal(q).find(y => C.uci(y) === u); if (!x) break;
      bal += (q.turn === side ? 1 : -1) * (v(x.captured) + (x.promo ? v(x.promo) - 1 : 0));
      q = C.make(q, x);
    }
    if (late) return alt <= EP.brilAlt && bal >= 0;     // few pieces left: only if nothing else wins easily and the material comes back
    if (moved) return alt <= EP.brilAlt && bal >= -2;   // an attacked piece is given up for something
    if (!was) return alt <= EP.brilAlt && bal >= -1;    // the move uncovers another piece
    return loss <= EP.brilStayLoss && alt <= EP.brilStayAlt && bal >= 1 && !inCheck && m.piece.toLowerCase() !== 'k'; // an attacked piece is left there
  }
  function classify(game, positions, evals, i, prevCls) {
    const m = game.moves[i];
    const e0 = evals[i], e1 = evals[i + 1];
    if (!e0 || !e1 || !e0.lines.length || !e1.lines.length) return null;
    const p0 = C.parseFen(positions[i]);
    const sgn = p0.turn === 'w' ? 1 : -1;
    const R = ratingOf(game, p0.turn);
    const l0 = e0.lines[0], l1 = e0.lines[1];
    const eb = expPts(sgn * l0.cpw, R), ea = expPts(sgn * e1.lines[0].cpw, R);
    const rawLoss = Math.max(0, eb - ea);
    const deliversMate = e1.terminal === 'mate';
    const top = deliversMate || !!(l0.pv && l0.pv[0] === m.uci);
    let isBest = top;
    if (isBest && rawLoss > EP.bestRaw) isBest = false;
    const loss = isBest ? 0 : rawLoss;
    const res = { loss, eb, ea, acc: moveAcc(loss), bestUci: l0.pv && l0.pv[0], isBest };
    if (C.legal(p0).length === 1) { res.type = 'best'; res.isBest = true; res.forced = true; return res; }
    const inCheck = C.inCheck(p0);
    if (!deliversMate && isBrilliant(p0, m, positions[i + 1], e1.lines[0], loss, sgn * e1.lines[0].cpw, isBest ? (l1 ? sgn * l1.cpw : -1e5) : sgn * l0.cpw, inCheck)) { res.type = 'brilliant'; return res; }
    // Great (chess.com: critical to the outcome – the only good move, or punishing an error that turns the game).
    // Not when recapturing or clearly worse anyway; escaping check and mating moves count if everything else is much weaker.
    const prevM = i > 0 ? game.moves[i - 1] : null;
    const isRecapture = prevM && prevM.captured && prevM.to === m.to;
    if (isBest && l1 && !isRecapture && eb >= EP.greatMinWin && sgn * l1.cpw < EP.greatMax2nd && eb - expPts(sgn * l1.cpw, R) >= EP.greatGap) { res.type = 'great'; return res; }
    if (isBest) res.type = 'best';
    else if (loss < EP.tE) res.type = 'excellent';
    else if (loss < EP.tG) res.type = 'good';
    else if (loss < EP.tI) res.type = 'inaccuracy';
    else if (loss < EP.tM) res.type = 'mistake';
    else res.type = 'blunder';
    if (prevCls && prevCls.loss >= EP.missOpp && loss >= EP.missMin && ea >= EP.missMinWin && ['inaccuracy', 'mistake', 'blunder'].includes(res.type)) res.type = 'miss';
    if (l0.mate != null && Math.sign(l0.mate) === sgn && !isBest && !deliversMate) { // missed mate (chess.com: 7 of 7, 30.12.2026)
      const n = Math.abs(l0.mate), m1 = e1.lines[0].mate, still = m1 != null && m1 !== 0 && Math.sign(m1) === sgn;
      if (still ? n === 1 && Math.abs(m1) > 1 : n <= EP.missMate) { res.type = 'miss'; return res; }
    }
    // Tricky (own rule, idea after chess.com's description): a good move or small inaccuracy that sets a problem –
    // a sacrifice, a check or a new attack on a piece – after which the opponent has exactly one move that holds.
    // Not when escaping check, recapturing, retreating or when the game is decided anyway. No effect on accuracy.
    if ((res.type === 'good' || res.type === 'inaccuracy' || (res.type === 'mistake' && loss <= EP.trickMaxLoss)) && !inCheck && !isRecapture && eb <= EP.trickMaxWin && ea >= EP.trickMinWin && e1.lines[1]) {
      const fwd = m.piece.toLowerCase() === 'p' || (p0.turn === 'w' ? (m.to >> 3) <= (m.from >> 3) : (m.to >> 3) >= (m.from >> 3));
      const o0 = e1.lines[0], o1 = e1.lines[1], opp = p0.turn === 'w' ? 'b' : 'w', Ro = ratingOf(game, opp);
      const gapOpp = expPts(-sgn * o0.cpw, Ro) - expPts(-sgn * o1.cpw, Ro);
      const takesIt = o0.pv && o0.pv[0] && C.sqIdx(o0.pv[0].slice(2, 4)) === m.to;
      if (fwd && gapOpp >= EP.trickGap && !takesIt) {
        const p1 = C.parseFen(positions[i + 1]);
        // a check with hardly any replies leaves no room for a mistake – not tricky
        const sac = isSacrifice(m, positions[i + 1]);
        const threat = (C.inCheck(p1) && C.legal(p1).length >= 4) || sac || unsafePieces(p1, opp).length > unsafePieces(p0, opp).length;
        // simply taking material is not a trick (unless it is a sacrifice)
        if (threat && !(EP.trickNoCap && m.captured && !sac)) res.type = 'tricky';
      }
    }
    // Walking into a forced mate is at least a mistake (blunder for a short mate) even when the game was already lost
    // (chess.com does this; expected points barely change there).
    if (EP.mateBl) {
      const lm = e1.lines[0].mate, against = lm != null && lm !== 0 && Math.sign(lm) === -sgn;
      const before = l0.mate != null && l0.mate !== 0 && Math.sign(l0.mate) === -sgn;
      if (against && !before) {
        const n = Math.abs(lm), SEV = { best: 0, excellent: 0, good: 0, inaccuracy: 1, mistake: 2, miss: 2, blunder: 3 };
        const want = n <= EP.mateBl ? 'blunder' : n <= EP.mateMi ? 'mistake' : null;
        if (want && SEV[want] > (SEV[res.type] || 0)) { res.type = want; res.mateIn = n; }
      }
    }
    return res;
  }

  function accuracy(list) {
    // theory moves count as perfect (like chess.com; calibrated 17.11.2026: accuracy RMSE 5.6 → 5.2 / Lichess games 11.1 → 9.1)
    // forced moves (only one legal move) are not rated at all by chess.com (28 of 28 games, 27.12.2026)
    const a = list.filter(x => x && !x.forced).map(x => (x.type === 'book' ? 100 : x.acc));
    if (!a.length) return null;
    return Math.max(0, Math.min(100, a.reduce((s, x) => s + x, 0) / a.length));
  }

  return { winPct, moveAccuracy, CLASSES, ORDER, classify, accuracy, isSacrifice, EP, expPts };
})();
if (typeof module !== 'undefined') module.exports = Analysis;
