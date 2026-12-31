// Start screen: filters, balance, rating tiles + rating history chart, background enrichment of stored games.
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py.
// ---------- start screen extras: ratings, filters, balance, trends, openings, training ----------
const TCL = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Schnellschach', classical: 'Klassisch', daily: 'Täglich', correspondence: 'Fernschach', ultraBullet: 'UltraBullet' };
const tcGroup = tc => (['daily', 'classical', 'correspondence'].includes(tc) ? 'long' : tc === 'ultraBullet' ? 'bullet' : tc);
const TC_GROUPS = [['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Schnell'], ['long', 'Lang']];
const srcKey = g => (g.src === 'Lichess' ? 'li' : 'cc');
function passFilter(g) {
  if (S.fTc && S.fTc !== 'all' && tcGroup(g.tc) !== S.fTc) return false;
  if (S.fSrc && S.fSrc !== 'all' && srcKey(g) !== S.fSrc) return false;
  return true;
}
function renderFilters() {
  const el = $('filterChips');
  const present = new Set(accGames.map(g => tcGroup(g.tc)));
  if (accGames.length < 2) { el.innerHTML = ''; return; }
  const chip = (kind, val, label) => `<button class="chip${(S[kind] || 'all') === val ? ' on' : ''}" data-f="${kind}" data-v="${val}">${label}</button>`;
  let h = chip('fTc', 'all', 'Alle') + TC_GROUPS.filter(([k]) => present.has(k)).map(([k, l]) => chip('fTc', k, l)).join('');
  if (S.ccUser && S.liUser) h += '<span class="chipsep"></span>' + chip('fSrc', 'all', 'Beide') + chip('fSrc', 'cc', 'chess.com') + chip('fSrc', 'li', 'Lichess');
  el.innerHTML = h;
}
$('filterChips').onclick = e => {
  const b = e.target.closest('[data-f]');
  if (!b) return;
  S[b.dataset.f] = b.dataset.v; saveSettings(); listLimit = 10; listExpanded = false; renderAccList(); balanceHomeSoon();
};
function renderBilanz() {
  const el = $('bilanz');
  const list = accGames.filter(passFilter);
  if (!list.length) { el.innerHTML = ''; return; }
  const sc = l => { const w = l.filter(g => g.res === 'w').length, d = l.filter(g => g.res === 'd').length; return `<b class="cw">${w} S</b> · <b class="cd">${d} R</b> · <b class="cl">${l.length - w - d} N</b>`; };
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const today = list.filter(g => g.t >= day.getTime());
  const parts = [];
  if (today.length) parts.push(`Heute: ${today.length} ${today.length === 1 ? 'Partie' : 'Partien'} · ${sc(today)}`);
  const last = list.slice(0, 10);
  parts.push(`Letzte ${last.length}: ${sc(last)}`);
  let n = 0; while (n < list.length && list[n].res === list[0].res) n++;
  if (n >= 2 && list[0].res !== 'd') parts.push(`Serie: ${n} ${list[0].res === 'w' ? 'Siege' : 'Niederlagen'} in Folge`);
  el.innerHTML = parts.map(p => `<div>${p}</div>`).join('');
}

// Opening families: Lichess-style family names from the opening database; chess.com URLs are matched against them.
const FAMILIES = (() => {
  const set = new Set(OPENINGS.names.map(n => n.slice(4).split(':')[0].trim()));
  return [...set].map(n => [n.toLowerCase().replace(/[^a-z]/g, ''), n]).sort((x, y) => y[0].length - x[0].length);
})();
function openingFamily(s) {
  if (!s) return '';
  if (/^https?:/.test(s)) {
    const slug = decodeURIComponent(s.split('/openings/')[1] || '').split('...')[0];
    if (!slug) return '';
    const norm = slug.toLowerCase().replace(/[^a-z]/g, '');
    const hit = FAMILIES.find(([k]) => k && norm.startsWith(k));
    return hit ? hit[1] : slug.split('-').slice(0, 3).join(' ');
  }
  return s.split(':')[0].trim();
}

// Accuracy trend over analysed games (own colour only)
function gameTime(g) {
  const h = g.h || {};
  const d = (h.UTCDate || h.Date || '').replace(/\./g, '-'), tm = h.UTCTime || h.EndTime || '00:00:00';
  const t = Date.parse(d + 'T' + tm + 'Z');
  return isNaN(t) ? g.date || 0 : t;
}
// Fill in stats for analyses saved before stats existed (one game per tick, in the background).
function enrichStored() {
  const list = storedGames();
  const g = list.find(x => x.ev && (!x.st || x.st.v !== 18 || !x.pf)); // v18 = brilliant also with 12–17 pieces left 31.12.2026; v17 = new brilliant rule 30.12.2026; v16 = accuracy formula back, missed mates 30.12.2026; v15 = new rule for great moves 29.12.2026; v14 = new accuracy curve 28.12.2026; v13 = forced moves not counted, brilliant fixes 27.12.2026; v12 = calibration 24.12.2026; v11 = recalibration + tricky moves 23.12.2026; v10 = `bad` text for the played move (13.12.2026); v9 = longer training lines for combinations (09.12.2026); v8 = recalibration 01.12.2026 evening; v7 = great/brilliant rules; pf = permanent per-move profile (11/2026); v6 = book moves count 100 in accuracy; v5 = calibrated model + filtered multi-move training tasks with engine-checked answers
  if (!g) return;
  try {
    const pg = C.parsePgn(g.pgn);
    const pos = [pg.startFen, ...pg.moves.map(m => m.fenAfter)];
    const ev = unslim(g.ev);
    if (ev.length === pos.length) { const cl = classifyGame(pg, pos, ev); g.st = gameStats(pg, pos, ev, cl); g.pf = buildProfile(pg, pos, ev, cl, g.depth); }
    else { g.st = { v: 18, me: null, tr: [] }; g.pf = { v: 1, bad: true }; }
  } catch (e) { g.st = { v: 18, me: null, tr: [] }; g.pf = { v: 1, bad: true }; }
  Store.put(g);
  renderHomeExtras();
  setTimeout(enrichStored, 50);
}

// Ratings (current values) from the official APIs
let ratings = LS.get('sa_ratings', null), lastRatings = 0;
async function fetchRatings() {
  if (!S.ccUser && !S.liUser) { ratings = null; renderTiles(); return; }
  lastRatings = Date.now();
  const list = [];
  const jobs = [];
  if (S.ccUser) jobs.push(getJson(`https://api.chess.com/pub/player/${encodeURIComponent(S.ccUser.toLowerCase())}/stats`).then(st => {
    for (const [k, tc] of [['chess_bullet', 'bullet'], ['chess_blitz', 'blitz'], ['chess_rapid', 'rapid'], ['chess_daily', 'daily']]) {
      const s = st[k];
      if (s && s.last) list.push({ src: 'cc', tc, rating: s.last.rating, best: s.best ? s.best.rating : null, rec: s.record || null });
    }
  }));
  if (S.liUser) jobs.push(getJson(`https://lichess.org/api/user/${encodeURIComponent(S.liUser)}`).then(u => {
    for (const tc of ['bullet', 'blitz', 'rapid', 'classical', 'correspondence']) {
      const p = u.perfs && u.perfs[tc];
      if (p && p.games > 0) list.push({ src: 'li', tc, rating: p.rating, prog: p.prog || 0, prov: !!p.prov, games: p.games });
    }
  }));
  await Promise.allSettled(jobs);
  if (list.length) { ratings = { t: Date.now(), list }; LS.set('sa_ratings', ratings); }
  renderTiles();
}
function tileChange(r) {
  const gl = accGames.filter(g => srcKey(g) === r.src && g.tc === r.tc && g.myElo != null);
  // change over the last 10 games: current rating (tile) minus the rating going into the 10th-last game
  // (PGNs carry the rating *before* each game – using gl[0] would leave out the newest result)
  if (gl.length >= 1) { const k = Math.min(10, gl.length) - 1; return r.rating - gl[k].myElo; }
  return r.src === 'li' ? r.prog : null;
}
function renderTiles() {
  const el = $('ratingTiles');
  const names = { cc: S.ccUser, li: S.liUser };
  const SRC_ORD = { cc: 0, li: 1 }, TC_ORD = ['bullet', 'blitz', 'rapid', 'classical', 'daily', 'correspondence'];
  const list = ratings && ratings.list ? ratings.list.filter(r => names[r.src] && ['bullet', 'blitz', 'rapid'].includes(r.tc)).sort((a, b) => SRC_ORD[a.src] - SRC_ORD[b.src] || TC_ORD.indexOf(a.tc) - TC_ORD.indexOf(b.tc)) : [];
  if (!list.length) { el.innerHTML = ''; return; }
  el.innerHTML = list.map(r => {
    const ch = tileChange(r);
    return `<button class="tile" data-rsrc="${r.src}" data-rtc="${r.tc}"><span class="srcchip ${r.src}">${r.src === 'li' ? 'Lichess' : 'chess.com'}</span><span class="tl">${TCL[r.tc] || r.tc}</span><span class="tr">${r.rating}${r.prov ? '?' : ''}</span>${ch ? `<span class="td ${ch > 0 ? 'up' : 'dn'}">${ch > 0 ? '▲' : '▼'} ${Math.abs(ch)}</span>` : '<span class="td">&nbsp;</span>'}</button>`;
  }).join('');
}
$('ratingTiles').onclick = e => { const t = e.target.closest('.tile'); if (t) openRating(t.dataset.rsrc, t.dataset.rtc); };

// Rating history (last 12 months), cached: finished chess.com months in localStorage, the rest in memory
const histMem = {};
const ym = d => `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}`;
async function ccHistory(onP) {
  const u = S.ccUser.toLowerCase();
  if (histMem['cc:' + u]) return histMem['cc:' + u];
  const arch = await getJson(`https://api.chess.com/pub/player/${encodeURIComponent(u)}/games/archives`);
  const since = new Date(); since.setMonth(since.getMonth() - 12); since.setDate(1);
  const cur = ym(new Date());
  const months = (arch.archives || []).filter(url => url.slice(-7) >= ym(since));
  const out = [];
  let done = 0, i = 0;
  const worker = async () => {
    while (i < months.length) {
      const url = months[i++], key = url.slice(-7), ck = `sa_cch_${u}_${key.replace('/', '-')}`;
      let items = key !== cur ? LS.get(ck, null) : null;
      if (!items) {
        const d = await getJson(url);
        items = (d.games || []).filter(g => !g.rules || g.rules === 'chess').map(g => {
          const w = (g.white.username || '').toLowerCase() === u, me = w ? g.white : g.black, op = w ? g.black : g.white;
          return [(g.end_time || 0) * 1000, g.time_class, me.rating, op.rating, me.result === 'win' ? 'w' : CC_DRAW.includes(me.result) ? 'd' : 'l', w ? 1 : 0];
        });
        if (key !== cur) LS.set(ck, items);
      }
      out.push(...items);
      onP && onP(++done, months.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const res = out.map(x => ({ t: x[0], tc: x[1], me: x[2], op: x[3], r: x[4], w: x[5] })).sort((x, y) => x.t - y.t);
  histMem['cc:' + u] = res;
  return res;
}
async function liHistory(tc) {
  const key = 'li:' + S.liUser.toLowerCase() + ':' + tc;
  if (histMem[key]) return histMem[key];
  const since = Date.now() - 365 * 86400000;
  const r = await fetch(`https://lichess.org/api/games/user/${encodeURIComponent(S.liUser)}?since=${since}&perfType=${tc}&moves=false&pgnInJson=false&max=3000`, { headers: { Accept: 'application/x-ndjson' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const u = S.liUser.toLowerCase();
  const res = (await r.text()).split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(g => g.rated !== false).map(g => {
    const w = ((g.players.white.user && g.players.white.user.name) || '').toLowerCase() === u;
    const me = w ? g.players.white : g.players.black, op = w ? g.players.black : g.players.white;
    return { t: g.lastMoveAt || g.createdAt, tc, me: me.rating != null ? me.rating + (me.ratingDiff || 0) : null, op: op.rating, r: !g.winner ? 'd' : g.winner === (w ? 'white' : 'black') ? 'w' : 'l', w: w ? 1 : 0 };
  }).filter(x => x.me != null).sort((x, y) => x.t - y.t);
  histMem[key] = res;
  return res;
}
let rState = null; // {src, tc, range, data}
async function openRating(src, tc) {
  rState = { src, tc, range: LS.get('sa_rrange', 90), data: null, err: '' };
  renderRating(); openModal('mRating');
  try {
    rState.data = src === 'cc'
      ? (await ccHistory((d, n) => { if (rState && !rState.data) { $('rLoad').textContent = `Lade Verlauf … ${d}/${n} Monate`; } })).filter(g => g.tc === tc)
      : await liHistory(tc);
  } catch (e) { rState.err = 'Verlauf konnte nicht geladen werden (' + (e.name === 'TypeError' ? 'keine Verbindung' : e.message) + ').'; }
  renderRating();
}
function fmtD(t, y) { return new Date(t).toLocaleDateString('de-DE', y ? { day: '2-digit', month: '2-digit', year: '2-digit' } : { day: '2-digit', month: '2-digit' }); }
function renderRating() {
  if (!rState) return;
  const r = (ratings && ratings.list || []).find(x => x.src === rState.src && x.tc === rState.tc) || {};
  const el = $('ratingSheet');
  const head = `<h2><span><span class="srcchip ${rState.src}">${rState.src === 'li' ? 'Lichess' : 'chess.com'}</span> ${TCL[rState.tc] || rState.tc}</span><button class="iconbtn" data-close>✕</button></h2>
    <div class="rbig">${r.rating || '–'}</div>
    <div class="seg rng">${[[1, '1 Tag'], [7, '1 Woche'], [30, '1 Monat'], [90, '3 Monate'], [365, '1 Jahr']].map(([d, l]) => `<button data-rg="${d}" class="${rState.range === d ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  if (rState.err) { el.innerHTML = head + `<div class="err" style="display:block">${esc(rState.err)}</div>`; return; }
  if (!rState.data) { el.innerHTML = head + `<div class="hint" id="rLoad">Lade Verlauf …</div>`; return; }
  const from = Date.now() - rState.range * 86400000;
  const all = rState.data;
  const pts = all.filter(g => g.t >= from && g.me != null);
  if (pts.length < 1) { el.innerHTML = head + '<div class="hint">In diesem Zeitraum keine Partien.</div>'; return; }
  const before = all.filter(g => g.t < from && g.me != null).pop();
  const startR = before ? before.me : pts[0].me;
  const nowR = pts[pts.length - 1].me;
  const W = 340, H = 150, padL = 34;
  const lo = Math.min(...pts.map(p => p.me), startR), hi = Math.max(...pts.map(p => p.me), startR);
  const span = Math.max(20, hi - lo), y0 = lo - span * 0.1, y1 = hi + span * 0.1;
  const X = t => padL + (t - from) / (Date.now() - from) * (W - padL - 4);
  const Y = v => H - 16 - (v - y0) / (y1 - y0) * (H - 24);
  const line = [[from, startR], ...pts.map(p => [p.t, p.me])];
  const path = line.map(([t, v], i) => (i ? 'L' : 'M') + X(t).toFixed(1) + ',' + Y(v).toFixed(1)).join(' ');
  const ticks = [lo, Math.round((lo + hi) / 2), hi];
  const svg = `<svg viewBox="0 0 ${W} ${H}" class="rchart" id="rChart">
    ${ticks.map(v => `<line x1="${padL}" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="#3a3733"/><text x="${padL - 4}" y="${Y(v) + 3}" text-anchor="end" fill="#999" font-size="10">${v}</text>`).join('')}
    <path d="${path} L${X(Date.now())},${Y(nowR)} L${X(Date.now())},${H - 16} L${padL},${H - 16} Z" fill="rgba(129,182,76,.15)"/>
    <path d="${path} L${X(Date.now())},${Y(nowR)}" fill="none" stroke="#81b64c" stroke-width="2"/>
    <text x="${padL}" y="${H - 3}" fill="#999" font-size="10">${rState.range === 1 ? 'vor 24 Std.' : fmtD(from, rState.range > 90)}</text><text x="${W}" y="${H - 3}" fill="#999" font-size="10" text-anchor="end">heute</text>
    <line id="rCur" x1="0" x2="0" y1="0" y2="${H - 16}" stroke="#fff" stroke-width="1" opacity="0"/></svg><div class="rtip" id="rTip">&nbsp;</div>`;
  // insights
  const w = pts.filter(g => g.r === 'w').length, d = pts.filter(g => g.r === 'd').length, l = pts.length - w - d;
  const ch = nowR - startR;
  const hiP = pts.reduce((m, p) => (p.me > m.me ? p : m)), loP = pts.reduce((m, p) => (p.me < m.me ? p : m));
  const wins = pts.filter(g => g.r === 'w' && g.op);
  const bestWin = wins.length ? wins.reduce((m, p) => (p.op > m.op ? p : m)) : null;
  let streak = 0, cur = 0; for (const p of pts) { cur = p.r === 'w' ? cur + 1 : 0; streak = Math.max(streak, cur); }
  const avgOp = Math.round(pts.filter(p => p.op).reduce((s, p) => s + p.op, 0) / (pts.filter(p => p.op).length || 1));
  const rate = (arr) => arr.length ? Math.round(arr.reduce((s, p) => s + (p.r === 'w' ? 1 : p.r === 'd' ? 0.5 : 0), 0) / arr.length * 100) + '%' : '–';
  const wW = pts.filter(p => p.w), wB = pts.filter(p => !p.w);
  const ins = [
    ['Veränderung', `<b style="color:${ch >= 0 ? '#81b64c' : '#e06a5a'}">${ch >= 0 ? '+' : ''}${ch}</b>`],
    ['Partien', pts.length],
    ['Bilanz', `<span class="cw">${w}</span> / <span class="cd">${d}</span> / <span class="cl">${l}</span>`],
    ['Punkte-Quote', rate(pts)],
    ['Höchstwert', `${hiP.me} <small>${fmtD(hiP.t)}</small>`],
    ['Tiefstwert', `${loP.me} <small>${fmtD(loP.t)}</small>`],
    ['Bester Sieg', bestWin ? `${bestWin.op} <small>${fmtD(bestWin.t)}</small>` : '–'],
    ['Längste Siegesserie', streak],
    ['Ø Gegner', avgOp || '–'],
    ['Quote Weiß / Schwarz', `${rate(wW)} / ${rate(wB)}`],
  ];
  if (r.best) ins.push(['Bestwert (insgesamt)', r.best]);
  el.innerHTML = head + svg + `<div class="ins">${ins.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>`;
  const chart = $('rChart');
  const show = ev => {
    const b = chart.getBoundingClientRect();
    const x = (ev.clientX - b.left) / b.width * W;
    let best = pts[0]; for (const p of pts) if (Math.abs(X(p.t) - x) < Math.abs(X(best.t) - x)) best = p;
    const c = $('rCur'); c.setAttribute('x1', X(best.t)); c.setAttribute('x2', X(best.t)); c.setAttribute('opacity', '.5');
    $('rTip').innerHTML = `<b>${best.me}</b> · ${fmtD(best.t, true)}${rState.range <= 7 ? ' ' + new Date(best.t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : ''} · ${best.r === 'w' ? 'Sieg' : best.r === 'd' ? 'Remis' : 'Niederlage'}${best.op ? ` gegen ${best.op}` : ''}`;
  };
  chart.addEventListener('pointerdown', show); chart.addEventListener('pointermove', e => { if (e.buttons || e.pointerType === 'touch') show(e); });
}
$('ratingSheet').addEventListener('click', e => { const b = e.target.closest('[data-rg]'); if (b && rState) { rState.range = +b.dataset.rg; LS.set('sa_rrange', rState.range); renderRating(); } });
