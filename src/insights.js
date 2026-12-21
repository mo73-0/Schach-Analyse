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

  // First own piece (not pawn/king, else any) the opponent captures in his best line → { piece, sq }
  function lostPiece(fen, pv, side) {
    let p = C.parseFen(fen), any = null;
    for (let i = 0; i < Math.min(pv.length, 6); i++) {
      const m = byUci(p, pv[i]); if (!m) break;
      if (m.captured && colorOf(m.piece) !== side) {
        const t = type(m.captured);
        if (t !== 'p' && t !== 'k') return { piece: t, sq: m.to };
        if (!any) any = { piece: t, sq: m.to };
      }
      p = C.make(p, m);
    }
    return any;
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
        if (['hung', 'threat', 'calc', 'mate'].includes(mv.cause)) mv.lost = lostPiece(g.pos[i + 1], pvOf(pf.p[i + 1]), side);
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

  // ---------- key points in plain language ("Zug 11: Du hast deinen Springer hängen lassen …") ----------
  // piece words: nominative, accusative with possessive, pronoun
  const PW = {
    p: { n: 'Bauer', a: 'Bauern', pr: 'ihn', g: 'm' }, n: { n: 'Springer', a: 'Springer', pr: 'ihn', g: 'm' },
    b: { n: 'Läufer', a: 'Läufer', pr: 'ihn', g: 'm' }, r: { n: 'Turm', a: 'Turm', pr: 'ihn', g: 'm' },
    q: { n: 'Dame', a: 'Dame', pr: 'sie', g: 'f' }, k: { n: 'König', a: 'König', pr: 'ihn', g: 'm' },
  };
  const yourA = t => (PW[t].g === 'f' ? 'deine ' : t === 'p' ? 'einen ' : 'deinen ') + PW[t].a;   // deinen Springer / deine Dame / einen Bauern
  const hisA = t => (PW[t].g === 'f' ? 'seine ' : t === 'p' ? 'einen ' : 'seinen ') + PW[t].a;
  const yourN = t => (PW[t].g === 'f' ? 'Deine ' : 'Dein ') + PW[t].n;                           // Dein Springer / Deine Dame
  const hisN = t => (PW[t].g === 'f' ? 'Seine ' : 'Sein ') + PW[t].n;
  const theA = t => (PW[t].g === 'f' ? 'die ' : 'den ') + PW[t].a;
  const zug = i => `Zug ${Math.floor(i / 2) + 1}`;
  // the piece that is lost/won in a line motif (or lostPiece fallback)
  const pieceOf = (r, fallback) => (r && r.piece && PW[r.piece] && r.piece !== 'k' ? r.piece : fallback && fallback.piece && fallback.piece !== 'k' ? fallback.piece : null);
  const mateIn = n => (n > 1 ? ` (Matt in ${n} Zügen)` : '');

  // What went wrong with an own move – from the player's view ("du")
  function ownErrorText(mv, next) {
    const r = mv.ref || {}, p = pieceOf(r, mv.lost), played = next && r.pv && r.pv[0] === next.uci;
    if (mv.cause === 'mate') return r.n === 1 ? 'Du hast ein Matt in einem Zug übersehen – dein Gegner konnte sofort mattsetzen.' : `Du hast übersehen, dass dein Gegner danach mattsetzen konnte${mateIn(r.n)}.`;
    if (mv.cause === 'hung' && r.kind === 'fork') return `Du hast eine Gabel zugelassen – dein Gegner greift zwei Figuren gleichzeitig an${p ? ` und gewinnt ${yourA(p)}` : ' und gewinnt Material'}.`;
    if (mv.cause === 'hung' && p) return played ? `Du hast ${yourA(p)} hängen lassen – dein Gegner hat ${PW[p].pr} sofort geschlagen.` : `Du hast ${yourA(p)} hängen lassen – dein Gegner hätte ${PW[p].pr} schlagen können.`;
    if (mv.cause === 'threat' && p) return `Du hast eine Drohung deines Gegners übersehen und dadurch ${yourA(p)} verloren.`;
    if (mv.cause === 'threat') return 'Du hast eine Drohung deines Gegners übersehen und dadurch Material verloren.';
    if (mv.cause === 'calc') return `Du hast dich verrechnet – ein paar Züge später verlierst du ${p ? yourA(p) : 'Material'}.`;
    if (mv.cause === 'hung') return 'Du hast Material eingestellt.';
    if (mv.cause === 'missed') return missedText(mv, true);
    return 'Ein schwacher Zug – danach stand dein Gegner deutlich besser.';
  }
  // A chance that was not used ("du hättest …")
  function missedText(mv, du) {
    const b = mv.best || {}, p = pieceOf(b, null);
    const subj = du ? 'Du hättest' : 'Hier hätte man';
    if (b.kind === 'mate') return `${subj} mattsetzen können${mateIn(b.n)}.`;
    if (b.kind === 'fork') return `${subj} mit einer Gabel ${p ? (du ? hisA(p) : theA(p)) : 'eine Figur'} gewinnen können.`;
    if (b.kind && p) return `${subj} ${du ? hisA(p) : theA(p)} gewinnen können.`;
    if (b.kind) return `${subj} Material gewinnen können.`;
    return du ? 'Dein Gegner hatte gerade einen Fehler gemacht – den hast du nicht ausgenutzt.' : 'Ein Fehler des Gegners blieb unbestraft.';
  }
  // What the opponent did wrong – from the player's view
  // nextBad = the player did not use the chance with his next move
  function oppErrorText(mv, next, nextBad, afterCp) {
    const r = mv.ref || {}, p = pieceOf(r, mv.lost), took = next && r.pv && r.pv[0] === next.uci;
    const miss = nextBad && !took ? ' – das hast du aber nicht gesehen' : '';
    if (r.kind === 'mate') return took ? 'Dein Gegner hat ein Matt übersehen – du hast es gefunden und mattgesetzt.' : `Dein Gegner hat ein Matt zugelassen${mateIn(r.n)}${miss}.`;
    if (r.kind === 'fork') return `Dein Gegner hat eine Gabel zugelassen${took ? ' – du hast sie genutzt' : miss}.`;
    if (r.kind && p) return took ? `Dein Gegner hat ${hisA(p)} hängen lassen – du hast ${PW[p].pr} geschlagen.` : `Dein Gegner hat ${hisA(p)} hängen lassen${miss}.`;
    if (r.kind) return `Dein Gegner hat Material eingestellt${miss}.`;
    return `Dein Gegner hat einen Fehler gemacht – danach standest du ${afterCp >= 250 ? 'klar' : 'etwas'} besser.`;
  }
  function beforeText(cpMine) {
    const a = Math.abs(cpMine);
    if (a < 80) return 'Bis dahin war die Partie ausgeglichen.';
    if (a < 250) return cpMine > 0 ? 'Bis dahin standest du etwas besser.' : 'Bis dahin standest du etwas schlechter.';
    return cpMine > 0 ? 'Bis dahin standest du klar besser.' : 'Bis dahin standest du schon klar schlechter.';
  }

  // → [{ text, ply, kind, w }] (max 3, most important first). me = 'w' | 'b' | null
  function keyPoints(f) {
    if (!f) return [];
    const me = f.me;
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
        const before = sgn(me || loser) * evalAt(t.i), next = mvs[t.i + 1];
        let text;
        if (me && loser === me) text = `${zug(t.i)}: ${ownErrorText(t, next)} ${beforeText(before)}`;
        else if (me) {
          const nextBad = next && next.loss >= 0.1;
          if (nextBad) t.missNext = true;
          const ot = oppErrorText(t, next, nextBad, sgn(me) * evalAt(t.i + 1));
          text = before <= -250 ? `${zug(t.i)}: Du standest klar schlechter, aber d${ot.slice(1)}` : `${zug(t.i)}: ${ot}`;
        }
        else {
          const r = t.ref || {}, p = pieceOf(r, t.lost);
          const what = r.kind === 'mate' ? 'ließ ein Matt zu' : p ? `ließ ${(PW[p].g === 'f' ? 'die ' : 'den ') + PW[p].a} hängen` : 'spielte einen schweren Fehler';
          text = `${zug(t.i)}: ${sideName(t.side)} ${what} – das hat die Partie entschieden.`;
        }
        out.push({ text, ply: t.i + 1, at: t.i, kind: 'turn', w: 100, before, skip: t.missNext ? t.i + 1 : -1 });
        if (me && winner === me) {
          const later = mvs.filter(m => m.side === me && m.i > t.i && m.loss >= 0.15);
          if (!later.length) out.push({ text: `Nach dem Fehler in ${zug(t.i)} hast du den Vorteil sicher nach Hause gebracht.`, ply: null, at: t.i + 0.5, kind: 'convert', w: 45 });
        }
      }
    }
    // 2) comeback / thrown advantage
    if (me) {
      let lo = { v: 1e9, i: 0 }, hi = { v: -1e9, i: 0 };
      for (let i = 0; i < f.e.length; i++) { const v = sgn(me) * evalAt(i); if (v < lo.v) lo = { v, i }; if (v > hi.v) hi = { v, i }; }
      const turn = out.find(o => o.kind === 'turn');
      if ((winner === me || draw) && lo.v <= -300 && !(turn && turn.before <= -250)) out.push({ text: `${zug(lo.i)}: Du standest schon klar auf Verlust – hast aber weitergekämpft und trotzdem ${winner === me ? 'gewonnen' : 'ein Remis geholt'}.`, ply: lo.i, at: lo.i, kind: 'comeback', w: 85 });
      // lost game: the turning point already says "Bis dahin standest du klar besser" → don't repeat it
      if ((loser === me || draw) && hi.v >= 300 && !(turn && loser === me && turn.before >= 250)) out.push({ text: `${zug(hi.i)}: Du standest klar auf Gewinn – ${loser === me ? 'am Ende hast du die Partie trotzdem verloren' : 'am Ende wurde es nur ein Remis'}.`, ply: hi.i, at: hi.i, kind: 'thrown', w: 80 });
    }
    // 3) biggest missed chance
    const sides = me ? [me] : ['w', 'b'];
    for (const s of sides) {
      const miss = mvs.filter(m => m.side === s && m.cause === 'missed' && m.loss >= 0.1 && m.best && m.best.kind).sort((a, b) => b.loss - a.loss)[0];
      if (miss && !out.some(o => o.ply === miss.i + 1 || o.skip === miss.i)) {
        const txt = me ? missedText(miss, true) : `${sideName(s)}: ${missedText(miss, false)}`;
        out.push({ text: `${zug(miss.i)}: ${txt}`, ply: miss.i, at: miss.i, kind: 'missed', w: 60 + 40 * Math.min(1, miss.loss) });
      }
    }
    // 4) time trouble
    if (me) {
      const own = errs(me), tt = own.filter(m => m.lowTime);
      if (tt.length >= 2 || (tt.length && own.length && tt.length / own.length >= 0.5 && tt.some(m => m.loss >= 0.15)))
        out.push({ text: `Zeitnot: ${tt.length === 1 ? 'Ein Fehler' : tt.length + ' Fehler'} passierte${tt.length === 1 ? '' : 'n'}, als du kaum noch Zeit hattest (unter ${Math.round(f.lowTime)} Sekunden).`, ply: tt[0].i + 1, kind: 'time', w: 65 });
    }
    // 5) phase / clean game
    if (me) {
      const own = errs(me);
      const big = own.filter(m => ['mistake', 'blunder', 'miss'].includes(m.type));
      // no "clean game" if you were clearly lost at some point
      const wasLost = f.e.some(v => v != null && sgn(me) * Math.max(-2000, Math.min(2000, v)) <= -300);
      if (!big.length && !wasLost && mvs.filter(m => m.side === me).length >= 10) out.push({ text: 'Keine groben Fehler – eine saubere Partie von dir.', ply: null, kind: 'clean', w: 55 });
      else if (own.length >= 2) {
        const by = { open: 0, mid: 0, end: 0 };
        own.forEach(m => { by[m.phase] += m.loss; });
        const PH = { open: 'in der Eröffnung (am Anfang der Partie)', mid: 'im Mittelspiel', end: 'im Endspiel (wenige Figuren auf dem Brett)' };
        const top = Object.keys(by).sort((a, b) => by[b] - by[a])[0], tot = by.open + by.mid + by.end;
        if (tot > 0 && by[top] / tot >= 0.6) out.push({ text: `Die meisten Fehler hast du ${PH[top]} gemacht.`, ply: null, kind: 'phase', w: 40 });
      }
    }
    out.sort((a, b) => b.w - a.w);
    // pick the 3 most important, then show them in game order: moves chronologically, general points (time, phase, clean) after
    return out.slice(0, 3).sort((a, b) => (a.at == null ? 1e9 : a.at) - (b.at == null ? 1e9 : b.at));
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

  // ---------- time management (16.12.2026, own tab „Zeit“) ----------
  // rows: [{ f (gameFacts), gm (with pf.g = gap best/2nd best in cp) }], newest first. Only games with clock data count.
  function timeStats(rows) {
    const med = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
    const avgOf = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
    const sideData = () => ({ all: [], crit: [], routine: [], phase: { open: [], mid: [], end: [] }, left: { 10: [], 20: [], 30: [], 40: [] } });
    const me = sideData(), op = sideData();
    const buckets = { fast: { n: 0, err: 0 }, normal: { n: 0, err: 0 }, long: { n: 0, err: 0 } };
    let games = 0, ttGames = 0, lostOnTime = 0, ttLost = 0, lost = 0, fastLimit = [];
    for (const { f, gm } of rows) {
      if (!f || !f.me || !f.init) continue;
      const mine = f.moves.filter(m => m.side === f.me);
      if (!mine.some(m => m.spent != null)) continue;
      games++;
      const gap = (gm.pf && gm.pf.g) || [];
      let tt = false;
      for (const m of f.moves) {
        if (m.spent == null || m.type === 'book' || m.type === 'forced') continue;
        const D = m.side === f.me ? me : op;
        D.all.push(m.spent); D.phase[m.phase].push(m.spent);
        const g = gap[m.i];
        if (g != null && m.i >= 8) { if (g >= 150) D.crit.push(m.spent); else if (g <= 25) D.routine.push(m.spent); }
        const mv = Math.floor(m.i / 2) + 1;
        if (m.clk != null && [10, 20, 30, 40].includes(mv)) D.left[mv].push(m.clk / f.init);
      }
      // speed buckets relative to the own average of this game (fast < ½ average, long > 2× average)
      const own = mine.filter(m => m.spent != null && m.type !== 'book' && m.type !== 'forced');
      const a = avgOf(own.map(m => m.spent)) || 0;
      for (const m of own) {
        const k = m.spent < a / 2 ? 'fast' : m.spent > a * 2 ? 'long' : 'normal';
        buckets[k].n++;
        if (['mistake', 'blunder'].includes(m.type) || (m.type === 'miss' && m.loss >= 0.1)) buckets[k].err++;
        if (k === 'fast') fastLimit.push(a / 2);
        if (m.lowTime) tt = true;
        if (m.cause && m.loss >= 0.05) { lost += m.loss; if (m.lowTime) ttLost += m.loss; }
      }
      if (tt) ttGames++;
      const term = String((f.h && f.h.Termination) || '');
      const iLost = (f.res === '1-0' && f.me === 'b') || (f.res === '0-1' && f.me === 'w');
      if (iLost && /time|zeit/i.test(term)) lostOnTime++;
    }
    const sum = D => ({ avg: avgOf(D.all), med: med(D.all), crit: med(D.crit), nCrit: D.crit.length, routine: med(D.routine), nRoutine: D.routine.length,
      phase: Object.fromEntries(['open', 'mid', 'end'].map(k => [k, D.phase[k].length >= 10 ? avgOf(D.phase[k]) : null])),
      left: Object.fromEntries([10, 20, 30, 40].map(k => [k, D.left[k].length >= 5 ? avgOf(D.left[k]) : null])) });
    const rate = b => (b.n ? b.err / b.n : null);
    return { games, me: sum(me), opp: sum(op), buckets: Object.fromEntries(Object.entries(buckets).map(([k, b]) => [k, { n: b.n, rate: rate(b) }])),
      fastSec: med(fastLimit), ttGames, lostOnTime, ttShare: lost ? ttLost / lost : 0 };
  }

  // ---------- you vs. your opponents (same games) ----------
  // Per side averages over the given games (16.12.2026, wish of the user: compare yourself with the opponents of exactly these
  // games instead of with your own games a day earlier – shows real strengths and weaknesses). accs: [{me, opp}] per fact.
  function duel(facts, accs = []) {
    const side = who => {
      let games = 0, moves = 0, blunders = 0, mistakes = 0, inacc = 0, lost = 0, first = [], phase = { open: 0, mid: 0, end: 0 }, cause = {}, lowLost = 0;
      CAUSE_ORDER.forEach(c => { cause[c] = 0; });
      facts.forEach(f => {
        if (!f.me) return;
        const sd = who === 'me' ? f.me : (f.me === 'w' ? 'b' : 'w');
        const own = f.moves.filter(m => m.side === sd && m.type !== 'book');
        games++; moves += own.length;
        let fe = null;
        for (const m of own) {
          if (m.type === 'blunder') blunders++;
          if (m.type === 'mistake') mistakes++;
          if (m.type === 'inaccuracy') inacc++;
          if (fe == null && ['mistake', 'blunder', 'miss'].includes(m.type) && m.loss >= 0.1) fe = Math.floor(m.i / 2) + 1;
          if (!m.cause || m.loss < 0.05) continue;
          lost += m.loss; phase[m.phase] += m.loss; cause[m.cause] += m.loss;
          if (m.lowTime) lowLost += m.loss;
        }
        if (fe != null) first.push(fe);
      });
      const per = v => (games ? v / games : null);
      const accL = accs.map(a => a && a[who]).filter(v => v != null);
      return { games, acc: avg(accL), blunders: per(blunders), mistakes: per(mistakes), inacc: per(inacc), lost: per(lost),
        first: avg(first), phase: { open: per(phase.open), mid: per(phase.mid), end: per(phase.end) },
        cause: Object.fromEntries(CAUSE_ORDER.map(c => [c, per(cause[c])])), low: per(lowLost) };
    };
    return { me: side('me'), opp: side('opp') };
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
    { name: 'Michail Tal', tip: 'Initiative ist oft mehr wert als ein Bauer – aber Tal hat seine Opfer konkret durchgerechnet. Rechne vor einem Opfer die Antworten des Gegners durch.', era: 'Weltmeister 1960', known: 'berühmt für kühne Angriffe und Opfer, die Gegner vor schwere Rechenaufgaben stellen', v: { attack: 2, sac: 2.5, simplify: -1.5, safety: -1 } },
    { name: 'Garri Kasparow', tip: 'Spiele aktiv und mit Plan und kenne deine Lieblingseröffnungen gut – dann hast du nach der Eröffnung die bessere Stellung.', era: 'Weltmeister 1985–2000', known: 'bekannt für dynamisches Spiel mit viel Initiative und scharfer Eröffnungsvorbereitung', v: { attack: 1.8, sac: 1, simplify: -1, safety: 0.5 } },
    { name: 'Bobby Fischer', tip: 'Bring zuerst alle Figuren ins Spiel und sichere deinen König, bevor du angreifst – sauber und konsequent.', era: 'Weltmeister 1972', known: 'bekannt für klares, aktives Figurenspiel und gnadenlose Konsequenz', v: { attack: 1, sac: 0, simplify: 0.3, safety: 1 } },
    { name: 'Magnus Carlsen', tip: 'Auch kleine Vorteile lohnen sich: geduldig weiterspielen und Druck machen, statt die Stellung zu früh aufzugeben.', era: 'Weltmeister 2013–2023', known: 'bekannt als Universalspieler, der kleine Vorteile bis ins Endspiel zieht und dort verwertet', v: { attack: 0, sac: 0, simplify: 1.2, safety: 0.5 } },
    { name: 'José Raúl Capablanca', tip: 'Wenn du vorne liegst, tausche Figuren – einfache Stellungen mit Mehrmaterial sind leichter zu gewinnen.', era: 'Weltmeister 1921–1927', known: 'bekannt für einfaches, klares Spiel, frühe Vereinfachung und meisterhafte Endspiele', v: { attack: -0.5, sac: -0.5, simplify: 2, safety: 0.8 } },
    { name: 'Anatoli Karpow', tip: 'Verbessere Zug für Zug deine schlechteste Figur und lass dem Gegner keine Gegenchancen.', era: 'Weltmeister 1975–1985', known: 'bekannt für positionelles Würgen: wenig Risiko, langsam die Stellung verbessern', v: { attack: -0.5, sac: -1, simplify: 0.5, safety: 1.5 } },
    { name: 'Tigran Petrosjan', tip: 'Frag dich vor jedem Zug: Was will mein Gegner? Wer Drohungen früh erkennt, stellt weniger Figuren ein.', era: 'Weltmeister 1963–1969', known: 'bekannt für Vorbeugung und Sicherheit – er verhinderte Pläne, bevor sie entstanden', v: { attack: -1.5, sac: -0.5, simplify: 0.3, safety: 2 } },
    { name: 'Judit Polgár', tip: 'Angriff braucht Vorbereitung: erst Figuren zum König bringen, dann zuschlagen – und vor jedem Opfer die Antworten prüfen.', era: 'Stärkste Spielerin der Geschichte', known: 'berühmt für wilde Königsangriffe und furchtloses Opferspiel', v: { attack: 2.2, sac: 1.8, simplify: -1.2, safety: -0.5 } },
    { name: 'Hikaru Nakamura', tip: 'Schnell spielen ist gut, solange du bei Schlagabtausch und Schachgeboten kurz innehältst – dort entscheiden sich Blitzpartien.', era: 'Großmeister und Streamer', known: 'bekannt für blitzschnelles, aktives Spiel und gefährliche Initiative', v: { attack: 1.4, sac: 0.5, simplify: -0.6, safety: 0 } },
    { name: 'Fabiano Caruana', tip: 'Gute Vorbereitung zahlt sich aus: Kenne die Pläne deiner Eröffnungen, dann spielst du die ersten Züge sicher und sparst Zeit.', era: 'Vizeweltmeister 2018', known: 'bekannt für tiefe Eröffnungsvorbereitung und präzises, solides Spiel', v: { attack: 0.4, sac: -0.3, simplify: 0.6, safety: 1.1 } },
    { name: 'Levy Rozman (GothamChess)', tip: 'Halte es praktisch: ein solides Eröffnungssystem, klare Pläne – und immer erst prüfen, ob eine Figur ungedeckt ist.', era: 'Internationaler Meister und YouTuber', known: 'bekannt für lehrreiche Videos und praktische, solide Eröffnungssysteme wie das Londoner System', v: { attack: 0.5, sac: 0, simplify: 0.4, safety: 0.9 } },
    { name: 'Viswanathan Anand', tip: 'Vertrau deinem Gefühl in einfachen Stellungen und spar dir die Zeit für die kritischen Momente.', era: 'Weltmeister 2000–2002 und 2007–2013', known: 'bekannt für schnelles, intuitives und vielseitiges Spiel', v: { attack: 0.8, sac: 0.3, simplify: 0.3, safety: 0.6 } },
    { name: 'Wladimir Kramnik', tip: 'Eine solide Stellung ist kein Stillstand: Tausche in Ruhe in ein besseres Endspiel ab, wenn der Angriff nichts bringt.', era: 'Weltmeister 2000–2007', known: 'bekannt für felsenfeste Verteidigung und starke Endspiele', v: { attack: -0.4, sac: -0.6, simplify: 1.5, safety: 1.4 } },
    { name: 'Ding Liren', tip: 'Ruhig bleiben, auch wenn es eng wird – wer in schwierigen Stellungen gute Züge findet, rettet viele Partien.', era: 'Weltmeister 2023–2024', known: 'bekannt für ruhiges, positionelles Spiel und zähe Verteidigung', v: { attack: 0, sac: -0.3, simplify: 0.8, safety: 1 } },
    { name: 'Gukesh Dommaraju', tip: 'Kämpfe in jeder Stellung weiter und rechne konkret – viele Partien werden erst spät entschieden.', era: 'Weltmeister 2024–2026', known: 'bekannt für Kampfgeist, genaue Rechnung und Mut zu komplizierten Stellungen', v: { attack: 1.2, sac: 0.8, simplify: -0.8, safety: 0.3 } },
    { name: 'Paul Morphy', tip: 'Entwickle schnell, rochiere früh und öffne dann Linien – mit mehr Figuren im Spiel kommt der Angriff von selbst.', era: 'Bester Spieler der 1850er-Jahre', known: 'berühmt für blitzschnelle Entwicklung und glänzende Angriffe auf offenen Linien', v: { attack: 1.6, sac: 1.5, simplify: -0.5, safety: 1.5 } },
    { name: 'Alireza Firouzja', tip: 'Tempo und Druck sind stark – aber nimm dir vor jedem scharfen Zug kurz Zeit für die Gegenchancen.', era: 'Großmeister, jüngster Spieler über 2800', known: 'bekannt für aggressives, risikofreudiges Spiel und Stärke im Blitz', v: { attack: 1.8, sac: 1, simplify: -1, safety: -0.3 } },
    { name: 'Anna Cramling', tip: 'Ungewöhnliche Eröffnungen machen Spaß – achte danach besonders auf deinen König und ungedeckte Figuren.', era: 'Schach-Streamerin', known: 'bekannt für unterhaltsame Partien und ungewöhnliche Eröffnungen', v: { attack: 0.8, sac: 0.6, simplify: -0.4, safety: -0.8 } },
    { name: 'Eric Rosen', tip: 'Fallen funktionieren, wenn die Stellung trotzdem gesund bleibt – stell nichts ein, nur um eine Falle aufzubauen.', era: 'Internationaler Meister und Streamer', known: 'bekannt für raffinierte Fallen, Gambits und überraschende Opfer', v: { attack: 0.6, sac: 1.6, simplify: -0.3, safety: 0.2 } },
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
    const ranked = PLAYERS.map(pl => ({ pl, d: Object.keys(dim).reduce((s, k) => s + (dim[k] - pl.v[k]) ** 2, 0) })).sort((a, b) => a.d - b.d);
    return { enough: true, games: gs.length, mine, theirs, dim, time: { me: tMe, opp: tOp }, player: ranked[0].pl, second: ranked[1].pl };
  }

  // ---------- per-game summary (behaviour, progress, openings) ----------
  function tcCategory(h) {
    const tc = (h && h.TimeControl) || '';
    if (/^\d+\/\d+$/.test(tc) || tc === '-') return 'daily';
    const m = tc.match(/^(\d+)(?:\+(\d+))?/);
    if (!m) return null;
    const est = +m[1] + 40 * (+m[2] || 0);
    return est < 180 ? 'bullet' : est < 480 ? 'blitz' : est < 1500 ? 'rapid' : 'classical';
  }
  function endType(fen) {
    const p = C.parseFen(fen), c = { q: 0, r: 0, m: 0 };
    for (const x of p.b) if (x) { const t = type(x); if (t === 'q') c.q++; else if (t === 'r') c.r++; else if (t === 'n' || t === 'b') c.m++; }
    if (!c.q && !c.r && !c.m) return 'pawn';
    if (c.q && !c.r && !c.m) return 'queen';
    if (c.r && !c.q && !c.m) return 'rook';
    if (c.m && !c.q && !c.r) return 'minor';
    return 'mixed';
  }
  // f = gameFacts, g = { pos, h, pf }, extra = { acc, t (start time ms) }
  function summary(f, g, extra = {}) {
    const me = f.me; if (!me) return null;
    const sg = me === 'w' ? 1 : -1;
    const res = f.res === '1/2-1/2' ? 'd' : f.res === '1-0' ? (me === 'w' ? 'w' : 'l') : f.res === '0-1' ? (me === 'b' ? 'w' : 'l') : null;
    const own = f.moves.filter(m => m.side === me);
    const big = own.filter(m => ['mistake', 'blunder', 'miss'].includes(m.type) && m.loss >= 0.1);
    const ev = i => { const v = f.e[i]; return v == null ? null : sg * Math.max(-2000, Math.min(2000, v)); };
    let win = false, loss = false;
    for (let i = 1; i < f.e.length; i++) { const v = ev(i); if (v == null) continue; if (v >= 300) win = true; if (v <= -300) loss = true; }
    const firstOwnNonBook = own.find(m => m.type !== 'book');
    let end = null;
    for (let i = 0; i < g.pos.length; i++) if (phaseOf(g.pos[i], i) === 'end') { end = endType(g.pos[i]); break; }
    const elo = h => { const v = parseInt(h, 10); return isNaN(v) ? null : v; };
    return {
      id: f.id, me, res, acc: extra.acc != null ? extra.acc : null, t: extra.t || 0,
      tc: tcCategory(f.h), myElo: elo(f.h[me === 'w' ? 'WhiteElo' : 'BlackElo']), opElo: elo(f.h[me === 'w' ? 'BlackElo' : 'WhiteElo']),
      blunders: own.filter(m => m.type === 'blunder').length, errors: big.length,
      firstErr: big.length ? Math.floor(big[0].i / 2) + 1 : null, moves: own.length,
      hung: own.filter(m => (m.cause === 'hung' || m.cause === 'threat') && m.loss >= 0.15).length,
      timeErr: own.filter(m => m.lowTime && m.cause && m.loss >= 0.1).length,
      reachedWin: win, reachedLoss: loss, end,
      open: (g.pf && g.pf.open) || null, theoryExit: firstOwnNonBook ? Math.floor(firstOwnNonBook.i / 2) + 1 : null,
      ev10: ev(20), ev15: ev(30),
    };
  }
  const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const score = l => (l.length ? l.reduce((s, x) => s + (x.res === 'w' ? 1 : x.res === 'd' ? 0.5 : 0), 0) / l.length : null);
  const bucket = l => ({ n: l.length, score: score(l), acc: avg(l.map(x => x.acc).filter(x => x != null)) });
  // Long-term comparison (16.12.2026, wish of the user: a block of recent games against a block that lies far enough back –
  // at least `gapGames` games AND `gapDays` days in between – so that e.g. 20 bullet games on one day are no „development“).
  // sums: newest first (with t). Returns the start index of the older block or -1.
  const DAY = 86400000;
  function oldBlockStart(sums, block, gapGames = 100, gapDays = 30) {
    const a = sums.slice(0, block); if (!a.length) return -1;
    const limit = Math.min(...a.map(x => x.t || 0)) - gapDays * DAY;
    for (let j = a.length + gapGames; j < sums.length; j++) if ((sums[j].t || 0) <= limit) return j;
    return -1;
  }
  function progress(sums, facts, block = 30, min = 20, gapGames = 100, gapDays = 30) {
    const a = sums.slice(0, block);
    const j = a.length >= min ? oldBlockStart(sums, block, gapGames, gapDays) : -1;
    const b = j >= 0 ? sums.slice(j, j + block) : [];
    if (a.length < min || b.length < min) return { enough: false, have: sums.length, need: block + gapGames + min };
    const fa = facts.slice(0, a.length), fb = facts.slice(j, j + b.length);
    const ca = causeStats(fa), cb = causeStats(fb);
    const share = (cs, c) => (cs.lost ? cs.byCause[c].lost / cs.lost : 0);
    const perGame = (l, k) => avg(l.map(x => x[k]));
    const ts = b.map(x => x.t || 0).sort((x, y) => x - y);
    return {
      enough: true, n: [a.length, b.length], between: j - a.length, then: ts[Math.floor(ts.length / 2)],
      acc: [avg(a.map(x => x.acc).filter(x => x != null)), avg(b.map(x => x.acc).filter(x => x != null))],
      blunders: [perGame(a, 'blunders'), perGame(b, 'blunders')],
      firstErr: [avg(a.map(x => x.firstErr).filter(x => x != null)), avg(b.map(x => x.firstErr).filter(x => x != null))],
      score: [score(a), score(b)],
      causes: CAUSE_ORDER.map(c => ({ c, now: share(ca, c), before: share(cb, c) })),
    };
  }
  // sums: newest first
  function bests(sums) {
    if (!sums.length) return null;
    const byAcc = sums.filter(x => x.acc != null).sort((a, b) => b.acc - a.acc)[0] || null;
    const chrono = sums.slice().sort((a, b) => a.t - b.t);
    let run = 0, best = 0, cur = 0;
    for (const x of chrono) { if (x.blunders === 0) { run++; best = Math.max(best, run); } else run = 0; }
    for (let i = chrono.length - 1; i >= 0 && chrono[i].blunders === 0; i--) cur++;
    const clean = chrono.filter(x => x.errors === 0 && x.moves >= 10);
    return { bestAcc: byAcc, longestNoBlunder: best, currentNoBlunder: cur, clean: clean.length, firstClean: clean[0] || null };
  }
  const HOURS = [['morning', 'Morgens (5–12 Uhr)', h => h >= 5 && h < 12], ['afternoon', 'Nachmittags (12–18 Uhr)', h => h >= 12 && h < 18], ['evening', 'Abends (18–23 Uhr)', h => h >= 18 && h < 23], ['night', 'Nachts (23–5 Uhr)', h => h >= 23 || h < 5]];
  const TCS = [['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Schnellschach'], ['classical', 'Klassisch'], ['daily', 'Täglich']];
  const ENDS = [['pawn', 'Bauernendspiele'], ['rook', 'Turmendspiele'], ['minor', 'Leichtfigurenendspiele'], ['queen', 'Damenendspiele'], ['mixed', 'Gemischte Endspiele']];
  // behaviour patterns. sums: newest first; hourOf(t) → local hour; gap = session break in ms
  function behaviour(sums, hourOf, gap = 60 * 60 * 1000) {
    const chrono = sums.filter(x => x.res).slice().sort((a, b) => a.t - b.t);
    // sessions: index of the game within a sitting, result of the previous game in the same sitting
    let idx = 0, prev = null;
    for (const x of chrono) {
      if (prev && x.t && prev.t && x.t - prev.t <= gap) { idx++; x.after = prev.res; } else { idx = 1; x.after = null; }
      x.sess = idx; prev = x;
    }
    const conv = chrono.filter(x => x.reachedWin), def = chrono.filter(x => x.reachedLoss);
    const strength = [['weaker', 'Gegner schwächer (> 100 darunter)', x => x.opElo - x.myElo < -100], ['equal', 'Gegner ähnlich stark (± 100)', x => Math.abs(x.opElo - x.myElo) <= 100], ['stronger', 'Gegner stärker (> 100 darüber)', x => x.opElo - x.myElo > 100]]
      .map(([k, l, f]) => ({ k, l, ...bucket(chrono.filter(x => x.myElo != null && x.opElo != null && f(x))) }));
    const tcs = TCS.map(([k, l]) => ({ k, l, ...bucket(chrono.filter(x => x.tc === k)) })).filter(b => b.n);
    const after = [['w', 'Nach einem Sieg'], ['d', 'Nach einem Remis'], ['l', 'Nach einer Niederlage'], [null, 'Erste Partie einer Sitzung']]
      .map(([k, l]) => ({ k, l, ...bucket(chrono.filter(x => x.after === k)) }));
    const sess = [[1, '1. Partie'], [2, '2. Partie'], [3, '3. Partie'], [4, '4. Partie und später']]
      .map(([k, l]) => ({ k, l, ...bucket(chrono.filter(x => (k === 4 ? x.sess >= 4 : x.sess === k))) }));
    const hours = HOURS.map(([k, l, f]) => ({ k, l, ...bucket(chrono.filter(x => x.t && f(hourOf(x.t)))) }));
    const ends = ENDS.map(([k, l]) => ({ k, l, ...bucket(chrono.filter(x => x.end === k)) })).filter(b => b.n);
    return {
      games: chrono.length,
      convert: { n: conv.length, won: conv.filter(x => x.res === 'w').length, drawn: conv.filter(x => x.res === 'd').length },
      defend: { n: def.length, saved: def.filter(x => x.res !== 'l').length, won: def.filter(x => x.res === 'w').length },
      strength, tcs, after, sess, hours, ends,
      early: bucket(chrono.filter(x => x.sess <= 2)), late: bucket(chrono.filter(x => x.sess >= 3)),
      afterLoss: bucket(chrono.filter(x => x.after === 'l')), afterWin: bucket(chrono.filter(x => x.after === 'w' || x.after === 'd')),
      sessions: chrono.filter(x => x.sess === 1).length,
    };
  }
  // compare two buckets honestly: only when both have enough games and the gap is clear
  function differs(a, b, minN = 8, minAcc = 4, minScore = 0.15) {
    if (!a || !b || a.n < minN || b.n < minN) return null;
    const dAcc = a.acc != null && b.acc != null ? a.acc - b.acc : 0, dScore = a.score - b.score;
    if (Math.abs(dAcc) >= minAcc || Math.abs(dScore) >= minScore) return { dAcc, dScore };
    return { dAcc: 0, dScore: 0, same: true };
  }
  // pieces lost and squares where they were lost
  function lossMap(facts) {
    const pieces = { q: 0, r: 0, b: 0, n: 0, p: 0 }, squares = new Array(64).fill(0);
    let n = 0;
    for (const f of facts) {
      if (!f.me) continue;
      for (const m of f.moves) if (m.side === f.me && m.lost && m.loss >= 0.1) {
        n++; if (pieces[m.lost.piece] != null) pieces[m.lost.piece]++;
        // squares from the player's own view (mirrored for Black, so f7 for White = f2 for Black: "the f-pawn square next to the king")
        const sq = f.me === 'w' ? m.lost.sq : (7 - (m.lost.sq >> 3)) * 8 + (m.lost.sq & 7);
        squares[sq]++;
      }
    }
    return { n, pieces, squares };
  }
  // openings: per (colour, name)
  function openingStats(sums, minN = 3) {
    const by = new Map();
    for (const x of sums) {
      if (!x.open) continue;
      const fam = x.open.replace(/^[A-E]\d\d\s+/, '').split(':')[0].trim();
      const k = x.me + '|' + fam;
      const o = by.get(k) || { me: x.me, name: fam, l: [] };
      o.l.push(x); by.set(k, o);
    }
    return [...by.values()].filter(o => o.l.length >= minN).map(o => ({
      me: o.me, name: o.name, n: o.l.length, score: score(o.l),
      exit: avg(o.l.map(x => x.theoryExit).filter(x => x != null)),
      ev10: avg(o.l.map(x => x.ev10).filter(x => x != null)),
    })).sort((a, b) => b.n - a.n);
  }
  // same position, same own mistake, in at least two games
  function recurring(facts, games) {
    const by = new Map();
    facts.forEach((f, k) => {
      if (!f.me) return;
      for (const m of f.moves) if (m.side === f.me && m.loss >= 0.08 && ['inaccuracy', 'mistake', 'blunder', 'miss'].includes(m.type)) {
        const fen = games[k].pos[m.i];
        const key = fen.split(' ').slice(0, 4).join(' ');
        const o = by.get(key) || { fen, me: f.me, ids: new Set(), moves: [], loss: 0, best: m.best && m.best.san, ply: m.i, id: f.id };
        if (o.ids.has(f.id)) continue;
        o.ids.add(f.id); o.moves.push(m.san); o.loss += m.loss; by.set(key, o);
      }
    });
    return [...by.values()].filter(o => o.ids.size >= 2).sort((a, b) => b.ids.size - a.ids.size || b.loss - a.loss)
      .map(o => ({ fen: o.fen, me: o.me, n: o.ids.size, moves: [...new Set(o.moves)], best: o.best, id: o.id, ply: o.ply }));
  }
  // ---------- goals: a game "meets" a goal or not; progress = last 10 vs. the 10 before ----------
  const GOALS = [
    { id: 'noblunder', label: 'Kein Patzer', desc: 'Partien ohne Patzer', test: x => x.blunders === 0 },
    { id: 'nohung', label: 'Keine Figur einstellen', desc: 'Partien ohne eingestellte Figur oder übersehene Drohung', test: x => x.hung === 0 },
    { id: 'acc70', label: 'Genauigkeit ab 70', desc: 'Partien mit mindestens 70 % Genauigkeit', test: x => x.acc != null && x.acc >= 70 },
    { id: 'acc80', label: 'Genauigkeit ab 80', desc: 'Partien mit mindestens 80 % Genauigkeit', test: x => x.acc != null && x.acc >= 80 },
    { id: 'notime', label: 'Keine Fehler in Zeitnot', desc: 'Partien ohne Fehler mit wenig Restzeit', test: x => x.timeErr === 0 },
    { id: 'convert', label: 'Vorteile verwerten', desc: 'Partien mit klarem Vorteil (+3), die du auch gewinnst', test: x => (x.reachedWin ? x.res === 'w' : null) },
  ];
  function goalProgress(sums, id, n = 10) {
    const g = GOALS.find(x => x.id === id); if (!g) return null;
    const rel = sums.map(x => g.test(x)).filter(v => v != null);
    const rs = sums.filter(x => g.test(x) != null);
    const a = rel.slice(0, n), j = oldBlockStart(rs, n), b = j >= 0 ? rel.slice(j, j + n) : []; // „früher“ = long ago, not the 10 before
    return { goal: g, n: a.length, met: a.filter(Boolean).length, before: b.length >= 5 ? b.filter(Boolean).length / b.length : null };
  }
  // ---------- critical moments (training: "think here?") ----------
  // positions where it is the player's turn: critical = only one good move (gap ≥ 150 cp), routine = several equal moves (gap ≤ 25 cp)
  function criticalCandidates(g, me) {
    const out = [], pf = g.pf;
    if (!pf || !pf.g) return out;
    for (let i = 0; i < g.moves.length; i++) {
      if (g.pos[i].split(' ')[1] !== me || pf.c[i] === 'book' || pf.c[i] === 'forced') continue;
      const gap = pf.g[i], e = pf.e[i];
      if (gap == null || e == null || pf.m[i] != null || Math.abs(e) > 500) continue;
      if (i < 8) continue;
      const kind = gap >= 150 ? 'critical' : gap <= 25 ? 'routine' : null;
      if (!kind) continue;
      const nLegal = C.legal(C.parseFen(g.pos[i])).length;
      if (nLegal < 3) continue;
      out.push({ i, kind, gap, best: (pf.b || [])[i], played: g.moves[i].san, type: pf.c[i], loss: pf.x[i] == null ? 0 : pf.x[i] / 1000,
        spent: pf.k && pf.k[i] != null && i >= 2 && pf.k[i - 2] != null ? Math.max(0, pf.k[i - 2] - pf.k[i]) : null });
    }
    return out;
  }

  return { CAUSES, CAUSE_ORDER, causeOf, summary, progress, oldBlockStart, duel, timeStats, bests, behaviour, differs, lossMap, openingStats, recurring, GOALS, goalProgress, criticalCandidates, tcCategory, endType, lostPiece, gameFacts, keyPoints, causeStats, styleStats, styleOf, phaseOf, threatBefore, gainPly };
})();
if (typeof module !== 'undefined') module.exports = Insights;
