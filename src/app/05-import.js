// Import of recent games from chess.com / Lichess.
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py.
// ---------- import from chess.com / Lichess (external build only) ----------
const TC = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Schnellschach', classical: 'Klassisch', daily: 'Täglich', correspondence: 'Fernschach', ultraBullet: 'UltraBullet' };
const CC_DRAW = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];
let accGames = [];
async function getJson(url, opts) {
  const r = await fetch(url, opts);
  if (r.status === 404) throw new Error('Benutzer nicht gefunden');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
const errText = (src, e) => src + ': ' + (e.name === 'TypeError' ? 'keine Verbindung oder vom Browser blockiert' : e.message);
// Paging state per account: chess.com walks its monthly archives backwards, Lichess pages with `until`.
let accState = null;
async function loadChesscom(user, st) {
  const u = user.toLowerCase();
  if (!st.archives) {
    const arch = await getJson(`https://api.chess.com/pub/player/${encodeURIComponent(u)}/games/archives`);
    st.archives = arch.archives || []; st.idx = st.archives.length - 1;
  }
  const out = [];
  while (st.idx >= 0 && out.length < 20) {
    const d = await getJson(st.archives[st.idx--]);
    for (const g of (d.games || [])) {
      if (!g.pgn || (g.rules && g.rules !== 'chess')) continue;
      const white = (g.white.username || '').toLowerCase() === u;
      const me = white ? g.white : g.black, op = white ? g.black : g.white;
      out.push({ src: 'chess.com', pgn: g.pgn, t: (g.end_time || 0) * 1000, white, me: me.username, op: op.username, opElo: op.rating, myElo: me.rating,
        res: me.result === 'win' ? 'w' : CC_DRAW.includes(me.result) ? 'd' : 'l', tc: g.time_class, open: openingFamily(g.eco || ''),
        ccAcc: g.accuracies || null }); // chess.com's own accuracy, only there once a Game Review was run
    }
  }
  st.done = st.idx < 0;
  return out;
}
async function loadLichess(user, st) {
  const u = user.toLowerCase(), max = 30;
  const r = await fetch(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?max=${max}&pgnInJson=true&clocks=true&opening=true${st.until ? '&until=' + st.until : ''}`, { headers: { Accept: 'application/x-ndjson' } });
  if (r.status === 404) throw new Error('Benutzer nicht gefunden');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const lines = (await r.text()).split('\n').filter(Boolean).map(l => JSON.parse(l));
  if (lines.length) st.until = Math.min(...lines.map(g => g.createdAt)) - 1;
  st.done = lines.length < max;
  return lines.filter(g => g.pgn && g.variant === 'standard' && g.status !== 'aborted' && g.status !== 'noStart').map(g => {
    const wName = (g.players.white.user && g.players.white.user.name) || 'Anonym', bName = (g.players.black.user && g.players.black.user.name) || 'Anonym';
    const white = wName.toLowerCase() === u;
    const color = white ? 'white' : 'black';
    const mine = white ? g.players.white : g.players.black;
    return { src: 'Lichess', pgn: g.pgn, t: g.lastMoveAt || g.createdAt, white, me: white ? wName : bName, op: white ? bName : wName,
      opElo: (white ? g.players.black : g.players.white).rating, myElo: mine.rating != null ? mine.rating + (mine.ratingDiff || 0) : null,
      res: !g.winner ? 'd' : g.winner === color ? 'w' : 'l', tc: g.speed, open: openingFamily(g.opening && g.opening.name || '') };
  });
}
// Identify a game by its headers (cheap, no move parsing) to mark already analysed games.
function pgnHeaders(pgn) { const h = {}; pgn.replace(/\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]/g, (_, k, v) => { h[k] = v; return ''; }); return h; }
function headerKey(h) {
  if (h.Link) return h.Link;
  if (h.Site && /lichess\.org\/\w{8}/.test(h.Site)) return h.Site.slice(0, 28);
  return [h.White, h.Black, h.UTCDate || h.Date, h.UTCTime || h.StartTime || ''].join('|');
}
function analysedKeys() { return new Set(storedGames().filter(g => g.ev && !g.hid && g.h).map(g => headerKey(g.h))); }
// more=false: fresh first page; more=true: next (older) page. Returns error text or ''.
async function fetchAccountGames(more) {
  if (!more || !accState) accState = { cc: S.ccUser ? {} : null, li: S.liUser ? {} : null };
  const jobs = [];
  if (accState.cc && !accState.cc.done) jobs.push(loadChesscom(S.ccUser, accState.cc).catch(e => { accState.cc.done = true; throw new Error(errText('chess.com', e)); }));
  if (accState.li && !accState.li.done) jobs.push(loadLichess(S.liUser, accState.li).catch(e => { accState.li.done = true; throw new Error(errText('Lichess', e)); }));
  const res = await Promise.allSettled(jobs);
  const fresh = res.filter(r => r.status === 'fulfilled').flatMap(r => r.value);
  accGames = (more ? accGames.concat(fresh) : fresh).sort((x, y) => y.t - x.t);
  if (!more) LS.set('sa_accgames', accGames.slice(0, 40));
  return res.filter(r => r.status === 'rejected').map(r => r.reason.message).join(' · ');
}
let lastFetch = 0, fetching = false;
async function loadAccountGames(more = false, fromInputs = false) {
  if (fromInputs) {
    S.ccUser = $('ccUser').value.trim(); S.liUser = $('liUser').value.trim(); saveSettings();
    if (S.ccUser || S.liUser) $('accCard').style.display = 'none';
    renderAccInfo();
    fetchRatings();
  }
  const err = $('accErr'); err.style.display = 'none';
  if (!S.ccUser && !S.liUser) { if (fromInputs) { err.textContent = 'Gib mindestens einen Benutzernamen ein.'; err.style.display = 'block'; } return; }
  if (fetching) return;
  fetching = true; lastFetch = Date.now();
  $('bRefresh').classList.add('spinning');
  if (!more && !accGames.length) $('accList').innerHTML = '<div class="hint">Lade Partien …</div>';
  else { const b = $('bMoreGames'); if (b) { b.disabled = true; b.textContent = 'Lade …'; } }
  const msg = await fetchAccountGames(more);
  fetching = false;
  $('bRefresh').classList.remove('spinning');
  if (msg) { err.textContent = msg; err.style.display = 'block'; }
  renderAccList();
  bgKick();
}
function timeAgo(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'gerade eben';
  const m = Math.floor(s / 60); if (m < 60) return `vor ${m} Min.`;
  const h = Math.floor(m / 60); if (h < 24) return `vor ${h} Std.`;
  const d = Math.floor(h / 24); if (d === 1) return 'gestern'; if (d < 7) return `vor ${d} Tagen`;
  const w = Math.floor(d / 7); if (d < 30) return w === 1 ? 'vor 1 Woche' : `vor ${w} Wochen`;
  const mo = Math.floor(d / 30); if (d < 365) return mo === 1 ? 'vor 1 Monat' : `vor ${mo} Monaten`;
  const y = Math.floor(d / 365); return y === 1 ? 'vor 1 Jahr' : `vor ${y} Jahren`;
}
function renderAccInfo() {
  const parts = [];
  if (S.ccUser) parts.push('chess.com: <b>' + esc(S.ccUser) + '</b>');
  if (S.liUser) parts.push('Lichess: <b>' + esc(S.liUser) + '</b>');
  $('accInfo').innerHTML = '';   // accounts are edited in the settings now (09.12.2026)
  $('accCard').style.display = parts.length ? 'none' : '';
}
function renderAccList() {
  const el = $('accList');
  renderFilters();
  renderBilanz();
  renderTiles();
  if (!accGames.length) {
    el.innerHTML = (S.ccUser || S.liUser) && !fetching ? '<div class="hint">Keine Partien gefunden.</div>' : '';
    return;
  }
  const done = analysedKeys();
  const canMore = accState && ((accState.cc && !accState.cc.done) || (accState.li && !accState.li.done));
  const shown = accGames.map((g, k) => [g, k]).filter(([g]) => passFilter(g));
  if (!shown.length) { el.innerHTML = '<div class="hint">Keine Partien für diesen Filter.</div>' + (canMore ? '<button class="iconbtn" id="bMoreGames" style="width:100%;margin-top:8px">Ältere Partien laden</button>' : ''); return; }
  const full = shown.length;
  const lim = curListLimit();
  const page = shown.slice(0, lim);
  el.innerHTML = page.map(([g, k]) => `<div class="g" data-acc="${k}"><span class="res ${g.res}">${g.res === 'w' ? 'S' : g.res === 'l' ? 'N' : '½'}</span><div class="nm"><div class="top"><span>${g.white ? '♔' : '♚'} gegen ${esc(g.op)} ${g.opElo ? `<span class="sub">(${esc(g.opElo)})</span>` : ''}</span><span class="ago">${timeAgo(g.t)}</span></div><div class="sub"><span class="srcchip ${g.src === 'Lichess' ? 'li' : 'cc'}">${esc(g.src)}</span>${esc(TC[g.tc] || g.tc || '')}${done.has(headerKey(pgnHeaders(g.pgn))) ? ' · <span style="color:#81b64c">✓ analysiert</span>' : Bg.cur && Bg.cur.key === headerKey(pgnHeaders(g.pgn)) ? ` · <span class="bgpct">wird analysiert … ${Bg.cur.pct} %</span>` : ''}</div></div><span>›</span></div>`).join('') +
    (full > lim ? `<button class="iconbtn" id="bShowMore" style="width:100%;margin-top:8px">Mehr anzeigen (${full - lim} weitere)</button>`
      : canMore ? '<button class="iconbtn" id="bMoreGames" style="width:100%;margin-top:8px">Ältere Partien laden</button>' : '');
  balanceHomeSoon();
}
let listLimit = 10;
// Landscape start screen (16.12.2026): the list shows only as many games as fit next to the right column, so both columns
// end at the same height. „Mehr anzeigen“ switches back to the normal behaviour (listExpanded).
let landFit = null, listExpanded = false, balTimer = null;
function curListLimit() { return document.body.classList.contains('land') && !listExpanded && landFit != null ? landFit : listLimit; }
function balanceHome() {
  if (!document.body.classList.contains('land') || listExpanded || view !== 'home') return;
  const main = document.querySelector('.homemain'), side = document.querySelector('.homeside'), item = document.querySelector('#accList .g');
  if (!main || !side || !item) return;
  const total = accGames.filter(passFilter).length, cur = Math.min(curListLimit(), total);
  const step = item.getBoundingClientRect().height + 8; // item + gap
  const vh = $('viewHome'); vh.classList.add('measuring'); // natural heights (normally the left column is stretched)
  const diff = main.getBoundingClientRect().height - side.getBoundingClientRect().height;
  vh.classList.remove('measuring');
  let n = cur;
  if (diff > 1) n = cur - Math.ceil(diff / step);
  else if (-diff >= step && cur < total) n = cur + Math.floor(-diff / step);
  n = Math.max(3, Math.min(total, n));
  if (n !== cur || landFit == null) { landFit = n; renderAccList(); if (n !== cur) balanceHomeSoon(); }
}
function balanceHomeSoon() { clearTimeout(balTimer); balTimer = setTimeout(balanceHome, 60); }
function openAccGame(g) {
  LS.set('sa_me', g.me.toLowerCase());
  importOne(g.pgn);
}
$('accList').onclick = e => {
  if (e.target.closest('#bMoreGames')) { listLimit += 15; loadAccountGames(true); return; }
  if (e.target.closest('#bShowMore')) { if (document.body.classList.contains('land') && !listExpanded) { listExpanded = true; listLimit = Math.max(listLimit, (landFit || 0) + 15); } else listLimit += 15; renderAccList(); return; }
  const it = e.target.closest('[data-acc]');
  if (!it) return;
  const g = accGames[+it.dataset.acc];
  if (g) openAccGame(g);
};
$('bLoadGames').onclick = () => loadAccountGames(false, true);
$('bRefresh').onclick = () => loadAccountGames(false);
$('bHomeSaved').onclick = () => { renderGameList(); openModal('mSaved'); calibLoad(); };
$('bHomeFree').onclick = () => openModal('mAnaMenu');
// close the menu and release its scroll lock right away, so the next screen does not open shifted
const amGo = f => () => { closeModals(); syncScrollLock(); f(); };
$('amNew').onclick = amGo(() => freeBoard());
$('amSetup').onclick = amGo(() => openSetup());
$('amPgn').onclick = amGo(() => openPgnModal());
