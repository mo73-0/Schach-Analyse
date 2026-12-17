// Profiles for over-the-board games with the chess clock (16.12.2026, wish of the user).
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py (runs after 06-clock.js).
// Flow: clock → time → „Wer spielt?“ (pick two profiles, create one, or continue without) → colours are drawn at random →
// clock with three result buttons → rating change + head-to-head record.
// Storage: localStorage sa_otb = { p: [{id, name, cc, li, src, start, t}], g: [{id, t, w, b, r: 'w'|'b'|'d', tc: [min, inc]}] }.
// Ratings are never stored: otbCompute() replays all games from the start ratings, so deleting a wrongly entered game or
// profile, or changing a start rating, is exact.
// Rating model (keeps ratings realistic in a small circle of friends who play different amounts):
// - start: linked chess.com account → its rapid (else blitz, bullet, daily) rating; linked Lichess account → rapid/classical/
//   blitz − 400 (same scale shift as EP.liOffset); otherwise a self-estimate – such profiles are „vorläufig“ for 10 games.
// - normal Elo expectation without the FIDE 400 cap: 800 beats 150 → about +0.5.
// - K = 40 while provisional, else 20; short games count less (bullet ×0.5, blitz ×0.75 – more luck, less information).
// - an established player's K is scaled by the opponent's reliability (provisional opponent with n games: max(0.25, n/10)),
//   so a friend's badly guessed start rating can't pump up or drag down a reliable rating; the friend's rating moves instead.
const OTB_PROV = 10;
const OTB_LEVELS = [[400, 'Anfänger', 'kennt die Regeln'], [700, 'Gelegentlich', 'spielt ab und zu'], [1000, 'Regelmäßig', 'spielt oft'], [1400, 'Verein', 'Vereinsspieler']];
// x = ids of deleted profiles/games (tombstones, so the account sync doesn't bring them back), p[].u = last edit
const otbData = () => { const d = LS.get('sa_otb', null) || {}; return { p: d.p || [], g: d.g || [], x: d.x || [] }; };
const otbSave = d => LS.set('sa_otb', d);
const otbLinked = p => p.src === 'cc' || p.src === 'li';
// estimated game length in minutes (base + 40 moves increment) → weight of the game
function otbTcW(tc) { const m = tc ? tc[0] + tc[1] * 40 / 60 : 10; return m < 3 ? 0.5 : m < 10 ? 0.75 : 1; }
function otbCompute(d = otbData()) {
  const P = {};
  for (const p of d.p) P[p.id] = { p, r: p.start, n: 0, w: 0, d: 0, l: 0, hist: [p.start], vs: {} };
  const prov = x => !otbLinked(x.p) && x.n < OTB_PROV;
  const rel = x => prov(x) ? Math.max(0.25, x.n / OTB_PROV) : 1;
  const games = [];
  for (const g of d.g.slice().sort((a, b) => a.t - b.t)) {
    const W = P[g.w], B = P[g.b];
    if (!W || !B) continue;
    const tw = otbTcW(g.tc), ew = 1 / (1 + Math.pow(10, (B.r - W.r) / 400)), sw = g.r === 'w' ? 1 : g.r === 'b' ? 0 : 0.5;
    const kw = (prov(W) ? 40 : 20 * rel(B)) * tw, kb = (prov(B) ? 40 : 20 * rel(W)) * tw;
    const dw = kw * (sw - ew), db = kb * (ew - sw);
    games.push({ g, rw: W.r, rb: B.r, dw, db, ew });
    W.r += dw; B.r += db; W.n++; B.n++;
    const vw = W.vs[B.p.id] || (W.vs[B.p.id] = { w: 0, d: 0, l: 0 }), vb = B.vs[W.p.id] || (B.vs[W.p.id] = { w: 0, d: 0, l: 0 });
    if (sw === 1) { W.w++; B.l++; vw.w++; vb.l++; } else if (sw === 0) { W.l++; B.w++; vw.l++; vb.w++; } else { W.d++; B.d++; vw.d++; vb.d++; }
    W.hist.push(W.r); B.hist.push(B.r);
  }
  for (const id in P) P[id].prov = prov(P[id]);
  return { P, games };
}
const otbR = r => Math.round(r);
const otbSigned = x => { const v = Math.round(x); return v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '±0'; };
const otbRec = v => `${v.w} ${v.w === 1 ? 'Sieg' : 'Siege'} · ${v.d} Remis · ${v.l} ${v.l === 1 ? 'Niederlage' : 'Niederlagen'}`;
// online rating of a linked account: { rating (chess.com scale), label }
async function otbOnline(src, user) {
  if (src === 'cc') {
    const st = await getJson(`https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}/stats`);
    for (const [k, n] of [['chess_rapid', 'Schnellschach'], ['chess_blitz', 'Blitz'], ['chess_bullet', 'Bullet'], ['chess_daily', 'Täglich']])
      if (st[k] && st[k].last) return { rating: st[k].last.rating, label: `chess.com ${n}: ${st[k].last.rating}` };
    throw new Error('noch keine Wertung');
  }
  const u = await getJson(`https://lichess.org/api/user/${encodeURIComponent(user)}`);
  for (const [k, n] of [['rapid', 'Schnellschach'], ['classical', 'Klassisch'], ['blitz', 'Blitz'], ['bullet', 'Bullet']]) {
    const p = u.perfs && u.perfs[k];
    if (p && p.games > 0) { const r = Math.max(100, p.rating - 400); return { rating: r, label: `Lichess ${n}: ${p.rating} → ${r} (an chess.com angeglichen)` }; }
  }
  throw new Error('noch keine Wertung');
}

const Otb = {
  sel: LS.get('sa_otbsel', []), editId: null, level: 700, profId: null, dlg: null,
  name(id) { const p = otbData().p.find(x => x.id === id); return p ? p.name : '?'; },
  // ---------- „Wer spielt?“ ----------
  openWho() {
    const d = otbData(), { P } = otbCompute(d);
    this.sel = this.sel.filter(id => P[id]);
    const list = d.p.slice().sort((a, b) => P[b.id].r - P[a.id].r);
    $('otbList').innerHTML = list.length ? list.map(p => {
      const x = P[p.id], i = this.sel.indexOf(p.id);
      return `<div class="otbrow${i >= 0 ? ' on' : ''}" data-op="${p.id}"><span class="otbchk">${i >= 0 ? i + 1 : ''}</span>` +
        `<span class="otbn"><b>${esc(p.name)}</b><small>${x.n ? `${x.n} ${x.n === 1 ? 'Partie' : 'Partien'} · ${x.w}–${x.d}–${x.l}` : 'noch keine Partie'}${x.prov ? ' · vorläufig' : ''}</small></span>` +
        `<span class="otbelo">${otbR(x.r)}</span><button class="otbinfo" data-oinfo="${p.id}" aria-label="Profil">›</button></div>`;
    }).join('') : '<div class="hint" style="margin:0 0 4px">Noch keine Profile.</div>';
    const n = this.sel.length;
    $('otbGo').disabled = n < 2;
    $('otbGo').textContent = n < 2 ? (list.length < 2 ? 'Mindestens zwei Profile nötig' : `Noch ${2 - n} ${2 - n === 1 ? 'Spieler' : 'Spieler'} auswählen`) : 'Farben auslosen';
    clkPage('clkWho');
  },
  toggle(id) {
    const i = this.sel.indexOf(id);
    if (i >= 0) this.sel.splice(i, 1); else { if (this.sel.length >= 2) this.sel.shift(); this.sel.push(id); }
    LS.set('sa_otbsel', this.sel);
    this.openWho();
  },
  // ---------- colours ----------
  drawColours() {
    const [a, b] = this.sel;
    Clock.otb = Math.random() < 0.5 ? { w: a, b } : { w: b, b: a };
    this.renderDraw();
  },
  renderDraw() {
    const { P } = otbCompute(), o = Clock.otb, W = P[o.w], B = P[o.b];
    const ew = 1 / (1 + Math.pow(10, (B.r - W.r) / 400));
    const side = (x, c, where) => `<div class="otbside"><img src="${pieceUrl(c)}" alt=""><div><small>${c === 'K' ? 'Weiß' : 'Schwarz'} · ${where}</small><b>${esc(x.p.name)}</b><span>Wertung ${otbR(x.r)}${x.prov ? ' (vorläufig)' : ''}</span></div></div>`;
    $('otbDraw').innerHTML = side(W, 'K', 'untere Hälfte') + side(B, 'k', 'obere Hälfte') +
      `<div class="otbodds">Erwartung laut Wertung: ${esc(W.p.name)} ${Math.round(ew * 100)} % · ${esc(B.p.name)} ${Math.round((1 - ew) * 100)} %</div>`;
    clkPage('clkDraw');
  },
  // ---------- result buttons on the running clock ----------
  renderRes() {
    const el = $('clkRes'), o = Clock.otb;
    if (!o || o.saved) { el.style.display = 'none'; el.innerHTML = ''; return; }
    el.style.display = '';
    el.innerHTML = `<button class="iconbtn" data-otbr="w">${esc(this.name(o.w))} gewinnt</button><button class="iconbtn" data-otbr="d">Remis</button><button class="iconbtn" data-otbr="b">${esc(this.name(o.b))} gewinnt</button>`;
    this.syncRes();
  },
  // after a time-out the opponent's button is highlighted (still needs a tap: insufficient material etc. is the players' call)
  syncRes() {
    const f = Clock.flag;
    document.querySelectorAll('#clkRes [data-otbr]').forEach(b => b.classList.toggle('primary', !!f && b.dataset.otbr === (f === 'w' ? 'b' : 'w')));
  },
  askResult(r) {
    const o = Clock.otb;
    if (!o || o.saved) return;
    this.wasRunning = Clock.running; Clock.stop();
    const d = otbData(), g = { id: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), t: Date.now(), w: o.w, b: o.b, r, tc: S.clockTC || [5, 0] };
    const pre = otbCompute({ p: d.p, g: d.g.concat([g]) }).games.find(x => x.g.id === g.id);
    this.dlg = g;
    const title = r === 'd' ? 'Remis eintragen?' : `${esc(this.name(r === 'w' ? o.w : o.b))} gewinnt – eintragen?`;
    $('otbDlgBox').innerHTML = `<h3>${title}</h3>${this.changes(pre)}
      <button class="primary" data-oc="ok">Eintragen</button><button class="iconbtn" data-oc="cancel">Abbrechen</button>`;
    $('otbDlg').style.display = '';
  },
  changes(x) {
    const row = (id, r, dr) => `<div class="otbchg"><span>${esc(this.name(id))}</span><span>${otbR(r)} → <b>${otbR(r + dr)}</b></span><span class="${dr >= 0.5 ? 'up' : dr <= -0.5 ? 'dn' : ''}">${otbSigned(dr)}</span></div>`;
    return row(x.g.w, x.rw, x.dw) + row(x.g.b, x.rb, x.db);
  },
  confirm() {
    const g = this.dlg; if (!g) return;
    const d = otbData(); d.g.push(g); otbSave(d);
    Friends.sendOtb(g, d);
    Clock.otb.saved = true; this.renderRes();
    const { P, games } = otbCompute(d), x = games.find(y => y.g.id === g.id), A = P[g.w];
    const v = A.vs[g.b] || { w: 0, d: 0, l: 0 };
    const title = g.r === 'd' ? 'Remis' : `${esc(this.name(g.r === 'w' ? g.w : g.b))} gewinnt`;
    $('otbDlgBox').innerHTML = `<h3>${title}</h3>${this.changes(x)}
      <div class="otbh2h"><small>Bilanz ${esc(this.name(g.w))} gegen ${esc(this.name(g.b))}</small>${otbRec(v)}</div>
      <button class="primary" data-oc="again">Revanche – Farben getauscht</button><button class="iconbtn" data-oc="done">Fertig</button>`;
  },
  dlgClick(k) {
    if (k === 'ok') { this.confirm(); return; }
    $('otbDlg').style.display = 'none';
    if (k === 'cancel') { this.dlg = null; if (this.wasRunning && !Clock.flag) Clock.go(); Clock.render(); return; }
    this.dlg = null;
    if (k === 'again') { const o = Clock.otb; Clock.otb = { w: o.b, b: o.w }; this.renderDraw(); return; }
    Clock.close();
  },
  // ---------- new / edit profile ----------
  openEdit(id) {
    this.editId = id || null;
    const d = otbData(), p = id ? d.p.find(x => x.id === id) : null;
    $('otbEditTitle').textContent = p ? 'Profil bearbeiten' : 'Neues Profil';
    $('otbName').value = p ? p.name : '';
    $('otbCc').value = p ? p.cc || '' : (!d.p.length ? S.ccUser || '' : '');
    $('otbLi').value = p ? p.li || '' : (!d.p.length && !S.ccUser ? S.liUser || '' : '');
    this.level = p && p.src === 'est' ? p.start : 700;
    $('otbOwn').value = p && p.src === 'est' && !OTB_LEVELS.some(l => l[0] === p.start) ? p.start : '';
    $('otbErr').textContent = ''; $('otbLook').textContent = '';
    // link to a Zugzwang account (you or a friend): games against friends then appear for both
    const fr = LS.get('sa_sync', null) && Friends.loaded ? [[Friends.me, `Ich (${Friends.myName()})`], ...Friends.friends.map(u => [u, (Friends.profs[u] || {}).name || '?'])] : [];
    const cur = p ? p.fr || '' : '';
    if (cur && !fr.some(x => x[0] === cur)) fr.push([cur, 'Verknüpft']);
    $('otbFrRow').style.display = fr.length ? '' : 'none';
    $('otbFr').innerHTML = '<option value="">Keins</option>' + fr.map(([u, n]) => `<option value="${u}"${u === cur ? ' selected' : ''}>${esc(n)}</option>`).join('');
    this.renderLevels();
    clkPage('clkNew');
  },
  renderLevels() {
    const linked = !!($('otbCc').value.trim() || $('otbLi').value.trim()), own = +$('otbOwn').value;
    $('otbLv').innerHTML = OTB_LEVELS.map(([r, n, s]) => `<button class="clkpre${!linked && !own && this.level === r ? ' on' : ''}" data-olv="${r}">${n}<small>${s} · ${r}</small></button>`).join('');
    $('otbEst').classList.toggle('off', linked);
  },
  async save() {
    const name = $('otbName').value.trim().slice(0, 24), cc = $('otbCc').value.trim(), li = $('otbLi').value.trim();
    const err = m => { $('otbErr').textContent = m; };
    if (!name) return err('Bitte einen Namen eingeben.');
    const d = otbData(), old = this.editId ? d.p.find(x => x.id === this.editId) : null;
    if (d.p.some(x => x.id !== this.editId && x.name.toLowerCase() === name.toLowerCase())) return err('Diesen Namen gibt es schon.');
    let src = 'est', start = +$('otbOwn').value || this.level;
    if (cc || li) {
      src = cc ? 'cc' : 'li';
      const user = cc || li;
      if (old && old.src === src && (old[src] || '').toLowerCase() === user.toLowerCase()) start = old.start; // link unchanged → keep its start
      else {
        $('otbSave').disabled = true; err(''); $('otbLook').textContent = 'Wertung wird abgerufen …';
        try { const o = await otbOnline(src, user); start = o.rating; $('otbLook').textContent = o.label; }
        catch (e) { $('otbSave').disabled = false; $('otbLook').textContent = ''; return err(errText(src === 'cc' ? 'chess.com' : 'Lichess', e) + ' – Namen prüfen oder Feld leeren.'); }
        $('otbSave').disabled = false;
      }
    }
    start = Math.max(100, Math.min(3000, Math.round(start)));
    const fr = $('otbFr').value || '';
    if (fr && d.p.some(x => x.id !== this.editId && x.fr === fr)) return err('Dieses Konto ist schon mit einem anderen Profil verknüpft.');
    if (old) Object.assign(old, { name, cc, li, src, start, fr, u: Date.now() });
    else { const id = 'p' + Date.now().toString(36); d.p.push({ id, name, cc, li, src, start, fr, t: Date.now(), u: Date.now() }); if (this.sel.length < 2) this.sel.push(id); LS.set('sa_otbsel', this.sel); }
    otbSave(d);
    if (old && this.profId === old.id) this.openProf(old.id); else this.openWho();
  },
  // ---------- profile page: rating, history, head-to-head, games ----------
  openProf(id) {
    const d = otbData(), { P, games } = otbCompute(d), x = P[id];
    if (!x) { this.openWho(); return; }
    this.profId = id;
    const p = x.p;
    $('otbProfTitle').textContent = p.name;
    const vs = Object.entries(x.vs).sort((a, b) => (b[1].w + b[1].d + b[1].l) - (a[1].w + a[1].d + a[1].l));
    const mine = games.filter(y => y.g.w === id || y.g.b === id).reverse();
    const src = otbLinked(p) ? `Start mit ${p.src === 'cc' ? 'chess.com' : 'Lichess'}-Wertung (${esc(p[p.src])}): ${p.start}` : `Start geschätzt: ${p.start}`;
    $('otbProf').innerHTML = `<div class="otbbig"><b>${otbR(x.r)}</b><span>${x.prov ? `vorläufig – nach ${OTB_PROV} Partien verlässlich (noch ${OTB_PROV - x.n})` : 'Wertung'}</span></div>
      <div class="otbsub">${src}</div><div class="otbsub" id="otbOnl"></div>
      <div class="otbstats"><div><b>${x.n}</b><small>Partien</small></div><div><b>${x.w}</b><small>Siege</small></div><div><b>${x.d}</b><small>Remis</small></div><div><b>${x.l}</b><small>Niederlagen</small></div></div>
      ${x.hist.length > 2 ? this.chart(x.hist) : ''}
      ${vs.length ? `<div class="otbsec">Gegen</div>` + vs.map(([o, v]) => `<div class="otbvs"><span>${esc(this.name(o))}</span><span>${otbRec(v)}</span></div>`).join('') : ''}
      ${mine.length ? `<div class="otbsec">Partien</div>` + mine.slice(0, 50).map(y => {
        const white = y.g.w === id, opp = white ? y.g.b : y.g.w, res = y.g.r === 'd' ? 'Remis' : (y.g.r === 'w') === white ? 'Sieg' : 'Niederlage', dr = white ? y.dw : y.db;
        return `<div class="otbgame"><span class="otbcol ${white ? 'w' : 'b'}"></span><span class="otbgn"><b>${res}</b> gegen ${esc(this.name(opp))}<small>${new Date(y.g.t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })} · ${y.g.tc ? `${y.g.tc[0]} + ${y.g.tc[1]}` : ''}</small></span><span class="${dr >= 0.5 ? 'up' : dr <= -0.5 ? 'dn' : ''}">${otbSigned(dr)}</span><button class="otbdel" data-odel="${y.g.id}" aria-label="Partie löschen">✕</button></div>`;
      }).join('') : '<div class="hint">Noch keine Partien.</div>'}
      <div class="row otbbtns"><button class="iconbtn" id="otbEditBtn">Bearbeiten</button><button class="iconbtn danger" id="otbDelBtn">Profil löschen</button></div>`;
    clkPage('clkProf');
    $('clockView').scrollTop = 0;
    if (otbLinked(p)) otbOnline(p.src, p[p.src]).then(o => { if (this.profId === id && $('otbOnl')) $('otbOnl').textContent = 'Online aktuell: ' + o.label; }).catch(() => {});
  },
  chart(h) {
    const W = 320, H = 90, lo = Math.min(...h), hi = Math.max(...h), span = Math.max(20, hi - lo);
    const pts = h.map((r, i) => `${(i / (h.length - 1) * W).toFixed(1)},${(H - 6 - (r - lo) / span * (H - 12)).toFixed(1)}`).join(' ');
    return `<div class="otbchart"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="#81b64c" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg><div><span>${otbR(hi)}</span><span>${otbR(lo)}</span></div></div>`;
  },
  delGame(gid) {
    if (!confirmClock('Diese Partie löschen? Die Wertungen werden ohne sie neu berechnet.')) return;
    const d = otbData(); d.g = d.g.filter(g => g.id !== gid); d.x.push(gid); otbSave(d);
    this.openProf(this.profId);
  },
  delProfile() {
    const d = otbData(), id = this.profId, n = d.g.filter(g => g.w === id || g.b === id).length;
    if (!confirmClock(`Profil „${this.name(id)}“${n ? ` und seine ${n} ${n === 1 ? 'Partie' : 'Partien'}` : ''} löschen? Die Wertungen der anderen werden ohne diese Partien neu berechnet.`)) return;
    d.p = d.p.filter(p => p.id !== id); d.g = d.g.filter(g => g.w !== id && g.b !== id); d.x.push(id); otbSave(d);
    this.sel = this.sel.filter(x => x !== id); LS.set('sa_otbsel', this.sel);
    this.openWho();
  },
};
clkPages.push('clkWho', 'clkNew', 'clkDraw', 'clkProf');
$('otbList').addEventListener('click', e => {
  const i = e.target.closest('[data-oinfo]'); if (i) { Otb.openProf(i.dataset.oinfo); return; }
  const r = e.target.closest('[data-op]'); if (r) Otb.toggle(r.dataset.op);
});
$('otbNew').onclick = () => Otb.openEdit(null);
$('otbGo').onclick = () => { if (Otb.sel.length === 2) Otb.drawColours(); };
$('otbSkip').onclick = () => { Clock.otb = null; Clock.start(); };
$('otbSwap').onclick = () => { const o = Clock.otb; Clock.otb = { w: o.b, b: o.w }; Otb.renderDraw(); };
$('otbStart').onclick = () => { Sound.unlock(); Clock.start(); };
$('otbLv').addEventListener('click', e => { const b = e.target.closest('[data-olv]'); if (!b) return; Otb.level = +b.dataset.olv; $('otbOwn').value = ''; $('otbCc').value = ''; $('otbLi').value = ''; Otb.renderLevels(); });
['otbCc', 'otbLi', 'otbOwn'].forEach(k => $(k).addEventListener('input', () => Otb.renderLevels()));
$('otbSave').onclick = () => Otb.save();
$('otbProf').addEventListener('click', e => {
  const g = e.target.closest('[data-odel]'); if (g) { Otb.delGame(g.dataset.odel); return; }
  if (e.target.closest('#otbEditBtn')) Otb.openEdit(Otb.profId);
  else if (e.target.closest('#otbDelBtn')) Otb.delProfile();
});
document.querySelectorAll('[data-clkback]').forEach(b => { b.onclick = () => { const t = b.dataset.clkback; if (t === 'clkWho') Otb.openWho(); else if (t === 'clkProfBack') { if (Otb.editId) Otb.openProf(Otb.editId); else Otb.openWho(); } else clkPage(t); }; });
$('clkRes').addEventListener('click', e => { const b = e.target.closest('[data-otbr]'); if (b) Otb.askResult(b.dataset.otbr); });
$('otbDlgBox').addEventListener('click', e => { const b = e.target.closest('[data-oc]'); if (b) Otb.dlgClick(b.dataset.oc); });
