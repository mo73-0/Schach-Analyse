// Background analysis (15.12.2026): the newest not yet analysed games of the user's accounts (max. BG_MAX) are analysed
// automatically, one after another, with the normal analysis strength – on its own Stockfish instance (one core).
// It only runs while the start screen is open and the app is in the foreground; anything else the user does has
// priority (the loop pauses after the current position). Each finished game is saved at once (unfinished ones never).
// Setting: S.autoAna („Neue Partien automatisch analysieren“).
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py.
const BG_MAX = 20;
const Bg = { eng: null, run: false, cur: null, done: 0, total: 0, bad: new Set() };
function bgActive() { return S.autoAna && view === 'home' && document.visibilityState === 'visible' && !analyzing; }
// games of the account lists (newest first) without a finished analysis – deleted analyses (`hid`) still count as done
function bgQueue() {
  const done = new Set(storedGames().filter(g => g.h && (g.st || g.ev)).map(g => headerKey(g.h)));
  return accGames.slice(0, BG_MAX).filter(a => { const k = headerKey(pgnHeaders(a.pgn)); return !done.has(k) && !Bg.bad.has(k); });
}
const bgWait = () => new Promise(res => { const f = () => (!S.autoAna || bgActive()) ? res() : setTimeout(f, 700); f(); });
async function bgKick() {
  if (Bg.run || !S.autoAna || !bgQueue().length) { bgRender(); return; }
  Bg.run = true; Bg.done = 0;
  try {
    await bgWait();
    if (!Bg.eng) {
      await Engine.init();
      const e = makeEngine(); await e._try(ENGINE_URL); e.status = 'ready'; Bg.eng = e;
    }
    while (S.autoAna) {
      const q = bgQueue(); if (!q.length) break;
      Bg.total = Bg.done + q.length;
      const r = await bgAnalyse(q[0]);
      if (r === 'stop') break;
      Bg.done++;
    }
  } catch (e) { console.warn('background analysis', e); }
  Bg.run = false; Bg.cur = null;
  bgRender(); renderAccList();
}
async function bgAnalyse(a) {
  const key = headerKey(pgnHeaders(a.pgn));
  let pg;
  try { pg = C.parsePgn(a.pgn); } catch (e) { pg = null; }
  if (!pg || !pg.moves.length) { Bg.bad.add(key); return 'skip'; }
  pg.pgn = a.pgn; pg.id = gameId(pg);
  const pos = [pg.startFen, ...pg.moves.map(m => m.fenAfter)], ev = [];
  const strength = S.strength, prof = STRENGTH[strength];
  Bg.cur = { key, pct: 0 };
  bgRender(); renderAccList();
  Bg.eng.send('ucinewgame');
  for (let i = 0; i < pos.length; i++) {
    await bgWait();
    if (!S.autoAna) return 'stop';
    const rec = storedGames().find(x => x.id === pg.id);
    if (rec && (rec.st || rec.ev)) return 'skip'; // analysed in the foreground meanwhile
    const p = C.parseFen(pos[i]), st = C.status(p);
    if (st === 'mate') ev[i] = { terminal: 'mate', lines: [{ cpw: p.turn === 'w' ? -100000 : 100000, mate: 0, pv: [] }] };
    else if (st === 'stalemate' || st === 'insufficient') ev[i] = { terminal: 'draw', lines: [{ cpw: 0, cp: 0, pv: [] }] };
    else {
      const r = await Bg.eng.search({ fen: pos[i], depth: prof.depth, movetime: prof.ms, multipv: 2, kind: 'bg' });
      if (!r || !r.lines.length) return 'stop';
      ev[i] = { lines: r.lines };
    }
    Bg.cur.pct = Math.round((i + 1) / pos.length * 100);
    const el = document.querySelector('.bgpct'); if (el) el.textContent = `wird analysiert … ${Bg.cur.pct} %`;
  }
  const cl = classifyGame(pg, pos, ev);
  saveRecord(pg, pos, ev, cl, strength, a.t);
  Bg.cur = null;
  renderAccList(); renderHomeExtras();
  return 'ok';
}
function bgRender() {
  const el = $('bgAna'); if (!el) return;
  if (Bg.run && Bg.cur && Bg.total > 0) {
    el.style.display = '';
    el.textContent = `Neue Partien werden analysiert · ${Math.min(Bg.done + 1, Bg.total)} von ${Bg.total}`;
  } else el.style.display = 'none';
}
