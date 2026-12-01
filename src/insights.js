// Deeper analysis ("Dein Spiel"): causes of mistakes, key points of a game, playing style.
// Works only on parsed games + the compact per-move profile (pf, see buildProfile in app.js),
// so it runs for every archived game (also when the raw engine data was dropped) and can be tested in Node.
const Insights = (() => {
  const C = typeof Chess !== 'undefined' ? Chess : require('./chess.js');
  const A = typeof Analysis !== 'undefined' ? Analysis : require('./analysis.js');
  const E = typeof Explain !== 'undefined' ? Explain : require('./explain.js');
  const VAL = C.VAL;
  const ERR = ['inaccuracy', 'mistake', 'blunder', 'miss'];
  const ACC = { p: 'deinen Bauern', n: 'deinen Springer', b: 'deinen Läufer', r: 'deinen Turm', q: 'deine Dame', k: 'deinen König' };
  const ACC3 = { p: 'den Bauern', n: 'den Springer', b: 'den Läufer', r: 'den Turm', q: 'die Dame', k: 'den König' };
  const type = x => x.toLowerCase();
  const colorOf = x => (x === x.toUpperCase() ? 'w' : 'b');
  const other = c => (c === 'w' ? 'b' : 'w');

  // Causes of a mistake (order = display order). `train` = matching label of the training tasks.
  const CAUSES = {
    hung:       { label: 'Figur eingestellt',   short: 'Figur eingestellt', desc: 'Dein Zug hat eine Figur ungeschützt gelassen oder in eine einfache Taktik (Gabel, Schlagabtausch) gestellt.', train: ['Figur nicht einstellen'] },
    threat:     { label: 'Drohung übersehen',   short: 'Drohung übersehen', desc: 'Der Gegner drohte schon vor deinem Zug etwas – dein Zug hat die Drohung nicht abgewehrt.', train: ['Drohung abwehren'] },
    mate:       { label: 'Matt übersehen',      short: 'Matt übersehen',    desc: 'Nach deinem Zug konnte der Gegner Matt setzen oder ein Matt erzwingen.', train: ['Matt verhindern'] },
    calc:       { label: 'Rechenfehler',        short: 'Rechenfehler',      desc: 'Die Widerlegung zeigt sich erst nach mehreren Zügen – eine längere Variante wurde falsch berechnet.', train: [] },
    missed:     { label: 'Chance verpasst',     short: 'Chance verpasst',   desc: 'Du hattest eine Taktik (Matt oder Materialgewinn) oder hättest einen Fehler deines Gegners bestrafen können, hast die Chance aber nicht genutzt.', train: ['Gabel', 'Ungedeckte Figur', 'Materialgewinn', 'Kombination', 'Zurückschlagen', 'Matt in'] },
    positional: { label: 'Stellungsfehler',     short: 'Stellungsfehler',   desc: 'Kein direkter Figurenverlust – der Zug war strategisch schwächer (Figurenstellung, Bauernstruktur, Königssicherheit, Tempo).', train: [] },
  };
  const CAUSE_ORDER = ['hung', 'threat', 'mate', 'calc', 'missed', 'positional'];

  const pvOf = s => (s ? s.split(' ').filter(Boolean) : []);
  const byUci = (p, u) => C.legal(p).find(m => C.uci(m) === u) || null;
  function material(p, side) { let s = 0; for (const x of p.b) if (x && colorOf(x) === side) s += VAL[type(x)]; return s; }
  const balance = (p, side) => material(p, side) - material(p, other(side));

  // First ply index in the line at which the side to move has won >= 2 points (or -1).
  function gainPly(fen, pv, maxPlies = 8) {
    let p = C.parseFen(fen);
    const me = p.turn, start = balance(p, me);
    for (let i = 0; i < Math.min(pv.length, maxPlies); i++) {
      const m = byUci(p, pv[i]); if (!m) break;
      p = C.make(p, m);
      // count only after the opponent had the chance to recapture (odd plies = after own move)
      if (i % 2 === 1 || i === pv.length - 1) { if (balance(p, me) - start >= 2) return i; }
    }
    return -1;
  }
  // Would the opponent's punishing move already have worked before our move (null-move test)?
  function threatBefore(fenBefore, pv, mate) {
    const p = C.parseFen(fenBefore);
    if (C.inCheck(p)) return false;
    const parts = fenBefore.split(' ');
    parts[1] = other(parts[1]); parts[3] = '-';
    let q;
    try { q = C.parseFen(parts.join(' ')); } catch (e) { return false; }
    const m = byUci(q, pv[0]); if (!m) return false;
    if (mate) { const r = C.make(q, m); return C.status(r) === 'mate' || E.pvGain(C.toFen(q), pv, 6) >= 3 || (pv.length > 1 && !!byUci(r, pv[1])); }
    return E.pvGain(C.toFen(q), pv, 6) >= 2;
  }

  // Cause of one move. a = { fen (before), fenAfter, best: {pv, mate}, ref: {pv, mate} (opponent's best reply line), type }
  function causeOf(a) {
    if (!ERR.includes(a.type)) return null;
    let ref = { kind: null, gain: 0 }, best = { kind: null, gain: 0 };
    try { if (a.ref && a.ref.pv.length) ref = E.lineMotif(a.fenAfter, a.ref); } catch (e) { /* ignore */ }
    try { if (a.best && a.best.pv.length) best = E.lineMotif(a.fen, a.best); } catch (e) { /* ignore */ }
    const out = { cause: 'positional', ref, best };
    if (ref.kind === 'mate') { out.cause = 'mate'; return out; }
    if (ref.kind && ref.gain >= 2) {
      const gp = gainPly(a.fenAfter, a.ref.pv);
      if (gp >= 3) out.cause = 'calc';
      else if (threatBefore(a.fen, a.ref.pv, false)) out.cause = 'threat';
      else out.cause = 'hung';
      return out;
    }
    if (best.kind === 'mate' || (best.kind && best.gain >= 2) || a.type === 'miss') { out.cause = 'missed'; return out; }
    return out;
  }

  // ---------- per game ----------
  function initialTime(h, k) {
    const tc = (h && h.TimeControl) || '';
    const m = tc.match(/^(\d+)(?:\+(\d+))?/);
    if (m && +m[1] > 0) return +m[1];
    const first = (k || []).find(x => x != null);
    return first || null;
  }
  function phaseOf(fen, ply) {
    const p = C.parseFen(fen);
    let minor = 0, queens = 0;
    for (const x of p.b) if (x) { const t = type(x); if (t === 'q') queens++; if ('nbrq'.includes(t)) minor += VAL[t]; }
    if (minor <= 13 || (queens === 0 && minor <= 20)) return 'end';
    if (ply < 20) return 'open';
    return 'mid';
  }

  // Facts of one analysed game. g = { id, moves, pos, pf, h, me }
  function gameFacts(g) {
    const pf = g.pf, n = g.moves.length;
    if (!pf || !pf.e || !pf.c) return null;
    const init = initialTime(g.h, pf.k);
    const lowTime = init ? Math.max(15, Math.min(60, init * 0.1)) : null;
    const moves = [];
    for (let i = 0; i < n; i++) {
      const side = g.pos[i].split(' ')[1];
      const type = pf.c[i];
      const loss = pf.x[i] == null ? 0 : pf.x[i] / 1000;
      const mv = { i, side, type, loss, san: g.moves[i].san, uci: g.moves[i].uci, clk: pf.k ? pf.k[i] : null, phase: phaseOf(g.pos[i], i) };
      const prevClk = i >= 2 && pf.k ? pf.k[i - 2] : init;
      if (mv.clk != null && prevClk != null) mv.spent = Math.max(0, prevClk - mv.clk);
      mv.lowTime = lowTime != null && mv.clk != null && mv.clk + (mv.spent || 0) < lowTime;
      if (ERR.includes(type) && loss >= 0.02) {
        const r = causeOf({ fen: g.pos[i], fenAfter: g.pos[i + 1], type,
          best: { pv: pvOf(pf.p[i]), mate: pf.m[i] }, ref: { pv: pvOf(pf.p[i + 1]), mate: pf.m[i + 1] } });
        if (r) Object.assign(mv, r);
      }
      moves.push(mv);
    }
    return { id: g.id, me: g.me, h: g.h, res: (g.h && g.h.Result) || '*', moves, e: pf.e, m: pf.m, lowTime, init, n };
  }

  // ---------- key points of one game (review "Das Wichtigste") ----------
  const pawns = cp => (cp >= 0 ? '+' : '−') + (Math.abs(cp) / 100).toFixed(1).replace('.', ',');
  const moveNo = (i, side) => `${Math.floor(i / 2) + 1}${side === 'w' ? '.' : '…'}`;
  function stateText(cpMine) {
    const a = Math.abs(cpMine);
    if (a < 80) return 'ausgeglichen';
    if (a < 250) return cpMine > 0 ? 'leicht besser für dich' : 'leicht schlechter für dich';
    return cpMine > 0 ? 'klar besser für dich' : 'klar schlechter für dich';
  }
  function stateText3(cpW) {
    const a = Math.abs(cpW);
    if (a < 80) return 'ausgeglichen';
    return (cpW > 0 ? 'Weiß' : 'Schwarz') + (a < 250 ? ' stand leicht besser' : ' stand klar besser');
  }
  // What the other side could do after the move. who: 'opp' (dein Gegner → deine Figur), 'you' (du → seine Figur), 'w'/'b' (neutral)
  function punishText(mv, who) {
    const r = mv.ref || {};
    const F = {
      opp: { s: 'dein Gegner', konnte: 'konnte dein Gegner', hatte: 'hatte dein Gegner', setzt: 'setzt dein Gegner', gew: 'gewinnt dein Gegner', acc: ACC },
      you: { s: 'du', konnte: 'konntest du', hatte: 'hattest du', setzt: 'setzt du', gew: 'gewinnst du', acc: { p: 'seinen Bauern', n: 'seinen Springer', b: 'seinen Läufer', r: 'seinen Turm', q: 'seine Dame', k: 'seinen König' } },
    };
    const nm = who === 'w' ? 'Weiß' : who === 'b' ? 'Schwarz' : null;
    const f = F[who] || { konnte: 'konnte ' + nm, hatte: 'hatte ' + nm, setzt: 'setzt ' + nm, gew: 'gewinnt ' + nm, acc: ACC3 };
    if (r.kind === 'mate') return r.n === 1 ? `danach ${f.setzt} mit ${r.san} matt` : `danach ${f.hatte} Matt in ${r.n || '?'} (${r.san})`;
    if (r.kind === 'hanging' && r.piece) return `danach ${f.konnte} mit ${r.san} ${f.acc[r.piece]} schlagen`;
    if (r.kind === 'fork') return `danach ${f.gew} mit der Gabel ${r.san} Material`;
    if (r.kind === 'trade' && r.piece) return `danach ${f.gew} mit ${r.san} ${f.acc[r.piece]}`;
    if (r.kind) return `danach ${f.gew} mit ${r.san} Material`;
    return '';
  }
  const causeWord = c => (c ? CAUSES[c].label : '');

  // → [{ text, ply, kind, w }] (max 3, most important first). me = 'w' | 'b' | null
  function keyPoints(f) {
    if (!f) return [];
    const me = f.me, du = !!me;
    const out = [];
    const sideName = s => (s === 'w' ? 'Weiß' : 'Schwarz');
    const winner = f.res === '1-0' ? 'w' : f.res === '0-1' ? 'b' : null;
    const draw = f.res === '1/2-1/2';
    const sgn = s => (s === 'w' ? 1 : -1);
    const evalAt = i => { const v = f.e[i]; return v == null ? 0 : Math.max(-2000, Math.min(2000, v)); };
    const mvs = f.moves;
    const errs = s => mvs.filter(m => m.side === s && m.cause && m.loss >= 0.08);

    // 1) turning point: biggest loss of the loser while the game was not lost yet
    const loser = winner ? other(winner) : null;
    if (loser) {
      const cand = mvs.filter(m => m.side === loser && m.loss >= 0.15 && sgn(loser) * evalAt(m.i) > -250);
      cand.sort((a, b) => b.loss - a.loss);
      const t = cand[0];
      if (t) {
        const before = sgn(me || loser) * evalAt(t.i);
        const st = du ? stateText(before) : stateText3(evalAt(t.i));
        const lbl = `${moveNo(t.i, t.side)} ${t.san}`;
        const how = A.CLASSES[t.type] ? A.CLASSES[t.type].label : '';
        let text;
        if (du && loser === me) {
          let pun = punishText(t, 'opp');
          if (!pun && t.best && t.best.san) pun = `besser war ${t.best.san}`;
          text = `Entscheidend war ${lbl} (${causeWord(t.cause) || how})${pun ? ' – ' + pun : ''}. Bis dahin war die Partie ${st}.`;
        } else if (du) {
          const pun = punishText(t, 'you');
          const was = before <= -250 ? `Bis dahin standest du klar schlechter (${pawns(before)}).` : `Bis dahin war die Partie ${st}.`;
          const noun = { blunder: 'einem Patzer', mistake: 'einem Fehler', miss: 'einer verpassten Chance', inaccuracy: 'einer Ungenauigkeit' }[t.type] || 'einem Fehler';
          text = `Die Wende kam mit ${lbl}, ${noun} deines Gegners${pun ? ': ' + pun : ''}. ${was}`;
        } else {
          const pun = punishText(t, winner);
          text = `Entscheidend war ${lbl} von ${sideName(t.side)} (${causeWord(t.cause) || how})${pun ? ' – ' + pun : ''}. Bis dahin: ${st}.`;
        }
        out.push({ text, ply: t.i + 1, kind: 'turn', w: 100, before });
        // did the winner convert cleanly?
        if (du && winner === me) {
          const later = mvs.filter(m => m.side === me && m.i > t.i && m.loss >= 0.15);
          if (!later.length) out.push({ text: 'Danach hast du den Vorteil ohne groben Fehler verwertet.', ply: null, kind: 'convert', w: 45 });
        }
      }
    }
    // 2) comeback / thrown advantage (from the user's view)
    if (me) {
      let lo = { v: 1e9, i: 0 }, hi = { v: -1e9, i: 0 };
      for (let i = 0; i < f.e.length; i++) { const v = sgn(me) * evalAt(i); if (v < lo.v) lo = { v, i }; if (v > hi.v) hi = { v, i }; }
      const turn = out.find(o => o.kind === 'turn');
      if ((winner === me || draw) && lo.v <= -300 && !(turn && turn.before <= -250)) out.push({ text: `Du lagst bei Zug ${Math.floor(lo.i / 2) + 1} klar hinten (${pawns(lo.v)}) und hast trotzdem ${winner === me ? 'gewonnen' : 'ein Remis geholt'}.`, ply: lo.i, kind: 'comeback', w: 85 });
      if ((loser === me || draw) && hi.v >= 300) out.push({ text: `Bei Zug ${Math.floor(hi.i / 2) + 1} standest du klar besser (${pawns(hi.v)}) – den Vorteil hast du nicht verwertet.`, ply: hi.i, kind: 'thrown', w: 80 });
    }
    // 3) biggest missed chance of the user (or both sides when unknown)
    const sides = me ? [me] : ['w', 'b'];
    for (const s of sides) {
      const miss = mvs.filter(m => m.side === s && m.cause === 'missed' && m.loss >= 0.1 && m.best && m.best.san).sort((a, b) => b.loss - a.loss)[0];
      if (miss && !out.some(o => o.ply === miss.i + 1)) {
        const who = me ? 'hast du eine Chance verpasst' : `hat ${sideName(s)} eine Chance verpasst`;
        const bt = miss.best.kind ? E.bestText(miss.best) : `Besser war ${miss.best.san}.`;
        out.push({ text: `Bei ${moveNo(miss.i, s)} ${miss.san} ${who}: ${bt}`, ply: miss.i + 1, kind: 'missed', w: 60 + 40 * Math.min(1, miss.loss) });
      }
    }
    // 4) time trouble
    if (me) {
      const own = errs(me);
      const tt = own.filter(m => m.lowTime);
      if (tt.length >= 2 || (tt.length && own.length && tt.length / own.length >= 0.5 && tt.some(m => m.loss >= 0.15)))
        out.push({ text: `${tt.length} von ${own.length} deiner Fehler kamen in Zeitnot (unter ${Math.round(f.lowTime)} s Restzeit).`, ply: tt[0].i + 1, kind: 'time', w: 65 });
    }
    // 5) phases / clean game
    if (me) {
      const own = errs(me);
      const big = own.filter(m => ['mistake', 'blunder', 'miss'].includes(m.type));
      if (!big.length && mvs.filter(m => m.side === me).length >= 10) out.push({ text: 'Keine groben Fehler – eine saubere Partie von dir.', ply: null, kind: 'clean', w: 55 });
      else if (own.length >= 2) {
        const by = { open: 0, mid: 0, end: 0 };
        own.forEach(m => { by[m.phase] += m.loss; });
        const PH = { open: 'in der Eröffnung', mid: 'im Mittelspiel', end: 'im Endspiel' };
        const top = Object.keys(by).sort((a, b) => by[b] - by[a])[0];
        const tot = by.open + by.mid + by.end;
        if (tot > 0 && by[top] / tot >= 0.6) {
          const cause = {};
          own.filter(m => m.phase === top).forEach(m => { cause[m.cause] = (cause[m.cause] || 0) + m.loss; });
          const c = Object.keys(cause).sort((a, b) => cause[b] - cause[a])[0];
          out.push({ text: `Die meisten Punkte hast du ${PH[top]} verloren${c ? ', vor allem durch „' + CAUSES[c].label + '“' : ''}.`, ply: null, kind: 'phase', w: 40 });
        }
      }
    }
    out.sort((a, b) => b.w - a.w);
    return out.slice(0, 3);
  }

  // ---------- aggregate: causes over many games ----------
  // facts = [gameFacts] (only games with known own colour). → { games, errors, lost, byCause: {c: {n, lost, ex: [...] }}, time, phases }
  function causeStats(facts) {
    const byCause = {}; CAUSE_ORDER.forEach(c => { byCause[c] = { n: 0, lost: 0, ex: [] }; });
    const phases = { open: 0, mid: 0, end: 0 };
    let errors = 0, lost = 0, ttErr = 0, ttLost = 0, withClock = 0, ownMoves = 0;
    for (const f of facts) {
      if (!f.me) continue;
      const own = f.moves.filter(m => m.side === f.me);
      ownMoves += own.length;
      if (own.some(m => m.clk != null)) withClock++;
      for (const m of own) {
        if (!m.cause || m.loss < 0.05) continue;
        errors++; lost += m.loss;
        const b = byCause[m.cause];
        b.n++; b.lost += m.loss;
        b.ex.push({ id: f.id, ply: m.i, san: m.san, side: m.side, loss: m.loss, h: f.h, type: m.type });
        phases[m.phase] += m.loss;
        if (m.lowTime) { ttErr++; ttLost += m.loss; }
      }
    }
    CAUSE_ORDER.forEach(c => byCause[c].ex.sort((a, b) => b.loss - a.loss));
    return { games: facts.filter(f => f.me).length, errors, lost, byCause, phases, ownMoves, time: { games: withClock, errors: ttErr, lost: ttLost } };
  }

  // ---------- playing style ----------
  // Raw style features of one side in one game (from moves + positions only).
  function styleOf(g, side) {
    const s = { moves: 0, attack: 0, checks: 0, caps: 0, sac: 0, castlePly: null, queenOff: null, end: false, pawnMoves: 0, spent: [], err: 0 };
    let p = C.parseFen(g.pos[0]);
    for (let i = 0; i < g.moves.length; i++) {
      const m = g.moves[i], mine = g.pos[i].split(' ')[1] === side;
      const after = C.parseFen(g.pos[i + 1]);
      if (mine) {
        s.moves++;
        const t = type(m.piece);
        const r = m.to >> 3; // 0 = rank 8
        if (t !== 'k' && ((side === 'w' && r <= 3) || (side === 'b' && r >= 4))) s.attack++;
        if (/[+#]/.test(m.san)) s.checks++;
        if (m.captured) s.caps++;
        if (t === 'p') s.pawnMoves++;
        if (/^O-O/.test(m.san) && s.castlePly == null) s.castlePly = i;
        const c = g.pf && g.pf.c ? g.pf.c[i] : null;
        if (c && !['mistake', 'blunder', 'miss'].includes(c)) { try { if (A.isSacrifice(m, g.pos[i + 1])) s.sac++; } catch (e) { /* ignore */ } }
        if (c && ['mistake', 'blunder', 'miss'].includes(c)) s.err++;
        if (g.pf && g.pf.k && g.pf.k[i] != null) { const prev = i >= 2 ? g.pf.k[i - 2] : null; if (prev != null) s.spent.push(Math.max(0, prev - g.pf.k[i])); }
      }
      if (s.queenOff == null && !after.b.some(x => x === 'Q') && !after.b.some(x => x === 'q')) s.queenOff = i;
      p = after;
    }
    s.end = phaseOf(g.pos[g.pos.length - 1], g.moves.length) === 'end';
    return s;
  }
  const PLAYERS = [
    { name: 'Michail Tal', era: 'Weltmeister 1960', known: 'berühmt für kühne Angriffe und Opfer, die Gegner vor schwere Rechenaufgaben stellen', v: { attack: 2, sac: 2.5, simplify: -1.5, safety: -1 } },
    { name: 'Garri Kasparow', era: 'Weltmeister 1985–2000', known: 'bekannt für dynamisches Spiel mit viel Initiative und scharfer Eröffnungsvorbereitung', v: { attack: 1.8, sac: 1, simplify: -1, safety: 0.5 } },
    { name: 'Bobby Fischer', era: 'Weltmeister 1972', known: 'bekannt für klares, aktives Figurenspiel und gnadenlose Konsequenz', v: { attack: 1, sac: 0, simplify: 0.3, safety: 1 } },
    { name: 'Magnus Carlsen', era: 'Weltmeister 2013–2023', known: 'bekannt als Universalspieler, der kleine Vorteile bis ins Endspiel zieht und dort verwertet', v: { attack: 0, sac: 0, simplify: 1.2, safety: 0.5 } },
    { name: 'José Raúl Capablanca', era: 'Weltmeister 1921–1927', known: 'bekannt für einfaches, klares Spiel, frühe Vereinfachung und meisterhafte Endspiele', v: { attack: -0.5, sac: -0.5, simplify: 2, safety: 0.8 } },
    { name: 'Anatoli Karpow', era: 'Weltmeister 1975–1985', known: 'bekannt für positionelles Würgen: wenig Risiko, langsam die Stellung verbessern', v: { attack: -0.5, sac: -1, simplify: 0.5, safety: 1.5 } },
    { name: 'Tigran Petrosjan', era: 'Weltmeister 1963–1969', known: 'bekannt für Vorbeugung und Sicherheit – er verhinderte Pläne, bevor sie entstanden', v: { attack: -1.5, sac: -0.5, simplify: 0.3, safety: 2 } },
  ];
  // Style summary for the user vs. his opponents (same games = same level).
  // games = [{ pos, moves, pf, me }] → null if too few games
  function styleStats(games, minGames = 15) {
    const gs = games.filter(g => g.me);
    if (gs.length < minGames) return { enough: false, games: gs.length, need: minGames };
    const agg = side => ({ moves: 0, attack: 0, checks: 0, caps: 0, sac: 0, castled: 0, castleEarly: 0, queenEarly: 0, end: 0, spent: [], games: 0 });
    const me = agg(), op = agg();
    for (const g of gs) {
      for (const [who, side] of [[me, g.me], [op, other(g.me)]]) {
        let s; try { s = styleOf(g, side); } catch (e) { continue; }
        who.games++; who.moves += s.moves; who.attack += s.attack; who.checks += s.checks; who.caps += s.caps; who.sac += s.sac;
        if (s.castlePly != null) { who.castled++; if (s.castlePly < 24) who.castleEarly++; }
        if (who === me) { if (s.queenOff != null && s.queenOff < 40) me.queenEarly++; if (s.end) me.end++; }
        who.spent.push(...s.spent);
      }
    }
    const rate = (a, b) => (b ? a / b : 0);
    const rel = (x, y) => (y > 0 ? x / y - 1 : 0); // +0.2 = 20 % more than the opponents
    const mine = { attack: rate(me.attack + me.checks, me.moves), caps: rate(me.caps, me.moves), sac: rate(me.sac, me.games), castle: rate(me.castleEarly, me.games), queenEarly: rate(me.queenEarly, gs.length), end: rate(me.end, gs.length) };
    const theirs = { attack: rate(op.attack + op.checks, op.moves), caps: rate(op.caps, op.moves), sac: rate(op.sac, op.games), castle: rate(op.castleEarly, op.games) };
    const med = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
    const tMe = med(me.spent), tOp = med(op.spent);
    // dimension scores (rough z-like values: 0 = like your opponents)
    const dim = {
      attack: Math.max(-2.5, Math.min(2.5, rel(mine.attack, theirs.attack) * 6)),
      sac: Math.max(-2.5, Math.min(2.5, (mine.sac - theirs.sac) * 8)),
      simplify: Math.max(-2.5, Math.min(2.5, (mine.queenEarly - 0.35) * 4 + (mine.end - 0.3) * 3)),
      safety: Math.max(-2.5, Math.min(2.5, (mine.castle - theirs.castle) * 4)),
    };
    let bestP = null, bestD = 1e9;
    for (const pl of PLAYERS) {
      const d = Object.keys(dim).reduce((s, k) => s + (dim[k] - pl.v[k]) ** 2, 0);
      if (d < bestD) { bestD = d; bestP = pl; }
    }
    return { enough: true, games: gs.length, mine, theirs, dim, time: { me: tMe, opp: tOp }, player: bestP };
  }

  return { CAUSES, CAUSE_ORDER, causeOf, gameFacts, keyPoints, causeStats, styleStats, styleOf, phaseOf, threatBefore, gainPly };
})();
if (typeof module !== 'undefined') module.exports = Insights;
