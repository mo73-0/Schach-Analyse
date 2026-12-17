// Friends (17.12.2026, wish of the user): add friends by their Zugzwang name, compare profile cards, send a task from your own
// games now and then (small extra, not a big feature), and link clock profiles to friends so a game at the board appears
// for both. Part of the app closure (runs after 07b-sync.js). Needs a signed-in account (Sync.user).
// Firestore (besides the private users/{uid}/…):
//   profiles/{uid}       public card: name, avatar, chess.com/Lichess names, trophies, accuracy, games, style – any signed-in user may read
//   names/{lowercase}    { uid } – find a friend by name
//   links/{uid}          { to: [uids I added], no: [uids whose request I declined] } – friends = both added each other
//   inbox/{uid}/items/x  { type: 'task' | 'res' | 'otb', from, fromName, … } – only people the owner added may write here
let trainFriend = null; // inbox item of a friend's task being solved in the trainer (see 11-training.js)
const frAv = (src, name, px) => {
  const st = `width:${px}px;height:${px}px;font-size:${Math.round(px * 0.44)}px`;
  return src ? `<img class="avatar" src="${src}" style="${st}" alt="">` : `<span class="avatar" style="${st}">${esc((String(name || '?').trim()[0] || '?').toUpperCase())}</span>`;
};
const frId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
// trophies without side effects (achEval would swallow the unlock toasts)
function frAchCounts() {
  try {
    const D = achData(), others = ACH.filter(a => !a.meta), done = others.filter(a => { const [c, g] = a.p(D); return c >= g; });
    const plat = done.length === others.length ? 1 : 0, n = t => done.filter(a => a.t === t).length;
    return { n: done.length + plat, tot: ACH.length, g: n('g'), s: n('s'), b: n('b'), p: plat };
  } catch (e) { return null; }
}
function frMyStats() {
  const own = storedGames().filter(g => g.st && g.st.me).sort((a, b) => gameTime(b) - gameTime(a));
  const accs = own.slice(0, 30).map(g => (g.st.me === 'w' ? g.st.aw : g.st.ab)).filter(x => typeof x === 'number');
  let style = '';
  try { const st = Insights.styleStats(insGames(INS_STYLE_GAMES).map(r => r.gm), 15); if (st.enough) style = st.player.name; } catch (e) { /* ignore */ }
  return { acc: accs.length >= 5 ? Math.round(accs.reduce((a, b) => a + b, 0) / accs.length * 10) / 10 : null, games: own.length, style };
}
// current online ratings (bullet, blitz, rapid) of a chess.com / Lichess name, cached for the session
const frRatingCache = new Map();
function frRatings(src, user) {
  if (!user) return Promise.resolve(null);
  const k = src + ':' + user.toLowerCase();
  if (!frRatingCache.has(k)) {
    const p = (src === 'cc'
      ? getJson(`https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}/stats`).then(s => ({ bullet: s.chess_bullet && s.chess_bullet.last && s.chess_bullet.last.rating, blitz: s.chess_blitz && s.chess_blitz.last && s.chess_blitz.last.rating, rapid: s.chess_rapid && s.chess_rapid.last && s.chess_rapid.last.rating }))
      : getJson(`https://lichess.org/api/user/${encodeURIComponent(user)}`).then(u => { const r = k2 => (u.perfs && u.perfs[k2] && u.perfs[k2].games ? u.perfs[k2].rating : undefined); return { bullet: r('bullet'), blitz: r('blitz'), rapid: r('rapid') }; })
    ).catch(() => null);
    frRatingCache.set(k, p);
  }
  return frRatingCache.get(k);
}

const Friends = {
  to: [], no: [], friends: [], incoming: [], sent: [], inbox: [], profs: {}, loaded: false, busy: false, view: null, err: '', msg: '', lastRefresh: 0,
  get on() { return !!(Sync.user && Sync.db); },
  get me() { return Sync.user ? Sync.user.uid : null; },
  myName() { return syncName(Sync.user, LS.get('sa_sync', null)); },
  ref(...p) { return Sync.fb.doc(Sync.db, ...p); },
  // ---------- own public card ----------
  async publish(force) {
    if (!this.on) return;
    const f = Sync.fb, uid = this.me, name = this.myName();
    const prof = Object.assign({ name, n: name.toLowerCase(), av: LS.get('sa_avatar', '') || '', cc: S.ccUser || '', li: S.liUser || '', ach: frAchCounts() }, frMyStats());
    const sig = JSON.stringify(prof), last = LS.get('sa_syncpub', {});
    if (!force && last.sig === sig && Date.now() - (last.t || 0) < 7 * 86400000) return;
    prof.t = Date.now();
    await f.setDoc(this.ref('profiles', uid), prof);
    // name for the search (first come; a name taken by someone else just isn't findable)
    const nr = this.ref('names', prof.n), nd = await f.getDoc(nr);
    if (!nd.exists() || nd.data().uid === uid) { if (!nd.exists()) await f.setDoc(nr, { uid }); }
    if (last.n && last.n !== prof.n) { try { const od = await f.getDoc(this.ref('names', last.n)); if (od.exists() && od.data().uid === uid) await f.deleteDoc(this.ref('names', last.n)); } catch (e) { /* ignore */ } }
    try { localStorage.setItem('sa_syncpub', JSON.stringify({ sig, t: Date.now(), n: prof.n })); } catch (e) { /* ignore */ }
  },
  // ---------- load friends, requests and inbox ----------
  async refresh() {
    if (!this.on || this.busy) return;
    this.busy = true;
    try {
      const f = Sync.fb, uid = this.me;
      const mine = await f.getDoc(this.ref('links', uid)), md = mine.exists() ? mine.data() : {};
      this.to = md.to || []; this.no = md.no || [];
      const inc = new Set(); (await f.getDocs(f.query(f.collection(Sync.db, 'links'), f.where('to', 'array-contains', uid)))).forEach(d => inc.add(d.id));
      this.friends = this.to.filter(u => inc.has(u));
      this.sent = this.to.filter(u => !inc.has(u));
      this.incoming = [...inc].filter(u => !this.to.includes(u) && !this.no.includes(u));
      const need = [...new Set([...this.to, ...this.incoming])];
      await Promise.all(need.map(async u => { try { const d = await f.getDoc(this.ref('profiles', u)); this.profs[u] = d.exists() ? d.data() : { name: '?' }; } catch (e) { this.profs[u] = this.profs[u] || { name: '?' }; } }));
      const items = []; (await f.getDocs(f.collection(Sync.db, 'inbox', uid, 'items'))).forEach(d => items.push(Object.assign({ id: d.id }, d.data())));
      // games at the board are taken over right away; tasks and results wait in the list
      for (const it of items.filter(x => x.type === 'otb')) { try { this.importOtb(it); await f.deleteDoc(this.ref('inbox', uid, 'items', it.id)); } catch (e) { console.warn('otb import', e); } }
      this.inbox = items.filter(x => x.type !== 'otb' && this.friends.includes(x.from)).sort((a, b) => (b.sent || 0) - (a.sent || 0));
      this.loaded = true; this.lastRefresh = Date.now();
    } catch (e) { console.warn('friends', e); this.err = syncErrText(e); }
    this.busy = false;
    this.renderCard(); if ($('mFriends').classList.contains('open')) this.render();
  },
  async setLinks(to, no) {
    this.to = [...new Set(to)]; this.no = [...new Set(no)].filter(u => !this.to.includes(u));
    await Sync.fb.setDoc(this.ref('links', this.me), { to: this.to, no: this.no });
  },
  async add(name) {
    this.err = ''; this.msg = '';
    const n = (name || '').trim().toLowerCase();
    if (!n) return;
    try {
      const d = await Sync.fb.getDoc(this.ref('names', n));
      if (!d.exists()) { this.err = 'Kein Konto mit diesem Namen gefunden.'; this.render(); return; }
      const uid = d.data().uid;
      if (uid === this.me) { this.err = 'Das bist du selbst.'; this.render(); return; }
      if (this.to.includes(uid)) { this.err = 'Schon hinzugefügt.'; this.render(); return; }
      await this.setLinks(this.to.concat(uid), this.no);
      await this.refresh();
      this.msg = this.friends.includes(uid) ? '' : 'Anfrage gesendet.';
    } catch (e) { this.err = syncErrText(e); }
    this.render();
  },
  async accept(uid) { try { await this.setLinks(this.to.concat(uid), this.no); await this.refresh(); } catch (e) { this.err = syncErrText(e); this.render(); } },
  async decline(uid) { try { await this.setLinks(this.to, this.no.concat(uid)); await this.refresh(); } catch (e) { this.err = syncErrText(e); this.render(); } },
  async remove(uid) {
    if (!window.confirm(`${this.profs[uid] ? this.profs[uid].name : 'Freund'} entfernen?`)) return;
    try { await this.setLinks(this.to.filter(u => u !== uid), this.no.concat(uid)); this.view = null; await this.refresh(); } catch (e) { this.err = syncErrText(e); this.render(); }
  },
  async send(uid, item) {
    const id = frId();
    await Sync.fb.setDoc(this.ref('inbox', uid, 'items', id), Object.assign({ from: this.me, fromName: this.myName(), sent: Date.now() }, item));
  },
  // ---------- tasks ----------
  async sendTask(uid) {
    this.err = ''; this.msg = '';
    const prog = trainProg(), sentTo = LS.get('sa_syncfrsent', {}), done = sentTo[uid] || [];
    const all = buildTasks(true), solved = all.filter(t => prog[t.id] && prog[t.id].ok).sort((a, b) => prog[b.id].at - prog[a.id].at);
    const t = solved.find(x => !done.includes(x.id)) || all.find(x => !done.includes(x.id));
    if (!t) { this.err = 'Keine Aufgabe zum Schicken – analysiere zuerst ein paar eigene Partien.'; this.render(); return; }
    try {
      const task = JSON.parse(JSON.stringify(t)); delete task.gt;
      await this.send(uid, { type: 'task', t: task });
      done.push(t.id); sentTo[uid] = done.slice(-200);
      try { localStorage.setItem('sa_syncfrsent', JSON.stringify(sentTo)); } catch (e) { /* ignore */ }
      this.msg = 'Aufgabe geschickt.';
    } catch (e) { this.err = syncErrText(e); }
    this.render();
  },
  solve(itemId) {
    const it = this.inbox.find(x => x.id === itemId); if (!it || !it.t) return;
    trainTimed = false;
    trainFriend = it;
    trainTasks = [Object.assign({}, it.t, { id: 'fr:' + it.id, gt: it.sent, fromName: it.fromName })];
    openTask(0);
  },
  // called by the trainer when a friend's task is finished (ok = without the solution)
  async report(it, ok, tries) {
    if (!it || it.reported) return; it.reported = true;
    this.inbox = this.inbox.filter(x => x.id !== it.id); this.renderCard();
    try {
      await Sync.fb.deleteDoc(this.ref('inbox', this.me, 'items', it.id));
      await this.send(it.from, { type: 'res', ok, tries });
    } catch (e) { console.warn('report', e); }
  },
  async dismiss(itemId) {
    this.inbox = this.inbox.filter(x => x.id !== itemId); this.render(); this.renderCard();
    try { await Sync.fb.deleteDoc(this.ref('inbox', this.me, 'items', itemId)); } catch (e) { /* ignore */ }
  },
  // ---------- clock games at the board ----------
  // after a game was entered: send it to every friend linked to one of the two profiles
  sendOtb(g, d) {
    if (!this.on) return;
    const side = id => { const p = d.p.find(x => x.id === id) || {}; return { name: p.name, fr: p.fr || '', src: p.src, cc: p.cc || '', li: p.li || '', start: p.start }; };
    const w = side(g.w), b = side(g.b);
    for (const u of new Set([w.fr, b.fr])) if (u && u !== this.me && this.friends.includes(u)) this.send(u, { type: 'otb', g: { id: g.id, t: g.t, r: g.r, tc: g.tc }, w, b }).catch(e => console.warn('otb send', e));
  },
  importOtb(it) {
    const d = otbData();
    if (d.g.some(g => g.id === it.g.id) || d.x.includes(it.g.id)) return;
    const find = s => {
      let p = s.fr && d.p.find(x => x.fr === s.fr);
      if (!p && s.fr === it.from) p = d.p.find(x => !x.fr && x.name.toLowerCase() === String(s.name).toLowerCase());
      if (!p) {
        let name = s.fr === this.me ? this.myName() : s.name || '?', k = 2;
        while (d.p.some(x => x.name.toLowerCase() === name.toLowerCase())) name = `${s.name} (${k++})`;
        p = { id: 'p' + frId(), name, cc: s.cc, li: s.li, src: s.src || 'est', start: s.start || 700, fr: s.fr || '', t: Date.now(), u: Date.now() };
        d.p.push(p);
      } else if (s.fr && !p.fr) { p.fr = s.fr; p.u = Date.now(); }
      return p.id;
    };
    d.g.push({ id: it.g.id, t: it.g.t, w: find(it.w), b: find(it.b), r: it.g.r, tc: it.g.tc });
    otbSave(d);
  },
  // clock record between me and a friend (both profiles linked)
  boardRecord(uid) {
    const d = otbData(), me = d.p.find(p => p.fr === this.me), fr = d.p.find(p => p.fr === uid);
    if (!me || !fr) return null;
    const v = otbCompute(d).P[me.id].vs[fr.id];
    return v && v.w + v.d + v.l ? v : null;
  },
  // account deletion: remove the public card, name, links and inbox
  async wipe() {
    const f = Sync.fb, uid = this.me, last = LS.get('sa_syncpub', {});
    const refs = [this.ref('profiles', uid), this.ref('links', uid)];
    try { const n = this.myName().toLowerCase(), d = await f.getDoc(this.ref('names', n)); if (d.exists() && d.data().uid === uid) refs.push(this.ref('names', n)); } catch (e) { /* ignore */ }
    if (last.n && last.n !== this.myName().toLowerCase()) refs.push(this.ref('names', last.n));
    try { (await f.getDocs(f.collection(Sync.db, 'inbox', uid, 'items'))).forEach(d => refs.push(d.ref)); } catch (e) { /* ignore */ }
    for (const r of refs) { try { await f.deleteDoc(r); } catch (e) { /* ignore */ } }
    localStorage.removeItem('sa_syncpub');
    this.reset();
  },
  reset() { this.to = []; this.no = []; this.friends = []; this.incoming = []; this.sent = []; this.inbox = []; this.profs = {}; this.loaded = false; this.view = null; this.renderCard(); },
  // ---------- start screen card ----------
  renderCard() {
    const el = $('frCard'); if (!el) return;
    if (!LS.get('sa_sync', null)) { el.style.display = 'none'; return; }
    el.style.display = '';
    const n = this.friends.length, tasks = this.inbox.filter(x => x.type === 'task').length, req = this.incoming.length;
    const extra = [req ? `${req} ${req === 1 ? 'Anfrage' : 'Anfragen'}` : '', tasks ? `${tasks} ${tasks === 1 ? 'Aufgabe' : 'Aufgaben'}` : ''].filter(Boolean).join(' · ');
    el.innerHTML = `<span class="clkico"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><circle cx="17" cy="9" r="2.8"/><path d="M16.5 14.2c2.9.3 5 2.3 5 5.3"/></svg></span>` +
      `<span><b>Freunde</b><small>${!this.loaded ? '…' : n ? `${n} ${n === 1 ? 'Freund' : 'Freunde'}` : 'Noch keine Freunde'}${extra ? ` · <span class="frnew">${extra}</span>` : ''}</small></span><span class="clkarr">›</span>`;
  },
  // ---------- window ----------
  open() {
    this.view = null; this.err = ''; this.msg = '';
    openModal('mFriends'); this.render();
    Sync.load().then(() => { if (this.on) { this.publish().catch(() => {}); this.refresh(); } }).catch(() => {});
  },
  render() {
    const box = $('frBox'); if (!box) return;
    const note = `${this.err ? `<div class="hint synerr">${esc(this.err)}</div>` : ''}${this.msg ? `<div class="hint">${esc(this.msg)}</div>` : ''}`;
    if (!LS.get('sa_sync', null)) { $('frTitle').textContent = 'Freunde'; box.innerHTML = `<div class="hint">Für Freunde brauchst du ein Konto.</div><button class="primary" id="frLogin">Anmelden</button>`; return; }
    if (this.view) { this.renderProfile(this.view, note); return; }
    $('frTitle').textContent = 'Freunde';
    const name = u => esc((this.profs[u] || {}).name || '…');
    const row = (u, right, sub) => `<div class="frrow" ${right ? '' : `data-fprof="${u}"`}>${frAv((this.profs[u] || {}).av, (this.profs[u] || {}).name, 40)}<span class="frn"><b>${name(u)}</b>${sub ? `<small>${sub}</small>` : ''}</span>${right || '<span class="setarr">›</span>'}</div>`;
    let h = `<div class="fradd"><input id="frName" placeholder="Name deines Freundes" autocomplete="off" autocapitalize="off" spellcheck="false"><button class="iconbtn" id="frAdd">Hinzufügen</button></div>${note}`;
    if (this.incoming.length) h += `<h4 class="seth">Anfragen</h4>` + this.incoming.map(u => row(u, `<button class="iconbtn primary frbtn" data-facc="${u}">Annehmen</button><button class="iconbtn frbtn" data-fdec="${u}">Ablehnen</button>`)).join('');
    if (this.inbox.length) h += `<h4 class="seth">Neu</h4>` + this.inbox.map(it => it.type === 'task'
      ? `<div class="frrow">${frAv((this.profs[it.from] || {}).av, it.fromName, 40)}<span class="frn"><b>Aufgabe von ${esc(it.fromName)}</b><small>${timeAgo(it.sent)}</small></span><button class="iconbtn primary frbtn" data-fsolve="${it.id}">Lösen</button></div>`
      : `<div class="frrow">${frAv((this.profs[it.from] || {}).av, it.fromName, 40)}<span class="frn"><b>${esc(it.fromName)} hat deine Aufgabe ${it.ok ? 'gelöst' : 'mit Lösungshilfe geschafft'}</b><small>${it.ok ? (it.tries === 1 ? 'im ersten Versuch' : `im ${it.tries}. Versuch`) + ' · ' : ''}${timeAgo(it.sent)}</small></span><button class="otbdel" data-fdis="${it.id}" aria-label="Ausblenden">✕</button></div>`).join('');
    h += `<h4 class="seth">Deine Freunde</h4>`;
    h += this.friends.length ? this.friends.map(u => row(u, '', '')).join('') : `<div class="hint">${this.loaded ? 'Noch keine Freunde.' : 'Wird geladen …'}</div>`;
    if (this.sent.length) h += this.sent.map(u => row(u, `<button class="otbdel" data-fwd="${u}" aria-label="Anfrage zurückziehen">✕</button>`, 'Anfrage gesendet')).join('');
    box.innerHTML = h;
  },
  renderProfile(uid, note) {
    const p = this.profs[uid] || { name: '?' }, box = $('frBox');
    const mine = Object.assign({ name: this.myName(), av: LS.get('sa_avatar', '') || '', cc: S.ccUser, li: S.liUser, ach: frAchCounts() }, frMyStats());
    $('frTitle').innerHTML = `<button class="iconbtn" id="frBack">‹</button><span>${esc(p.name)}</span>`;
    const cell = v => (v === null || v === undefined || v === '' ? '–' : esc(String(v)));
    const better = (a, b, hi = true) => (typeof a === 'number' && typeof b === 'number' && a !== b ? ((a > b) === hi ? 0 : 1) : -1);
    const line = (label, a, b, cmp) => { const w = cmp === undefined ? -1 : cmp; return `<div class="frcmp"><span>${label}</span><span class="${w === 0 ? 'win' : ''}">${cell(a)}</span><span class="${w === 1 ? 'win' : ''}">${cell(b)}</span></div>`; };
    const achTxt = a => (a ? `${a.n} von ${a.tot}` : null), achSub = a => (a ? `${a.g} G · ${a.s} S · ${a.b} B` : null);
    const rec = this.boardRecord(uid);
    let h = `<div class="frhead"><span></span><span>${frAv(mine.av, mine.name, 56)}<b>Du</b></span><span>${frAv(p.av, p.name, 56)}<b>${esc(p.name)}</b></span></div>`;
    h += `<div id="frRatings">${['cc', 'li'].map(src => `<div class="frgroup" data-frsrc="${src}"></div>`).join('')}</div>`;
    h += `<div class="frgroup"><div class="frgh">Zugzwang</div>` +
      line('Trophäen', achTxt(mine.ach), achTxt(p.ach), better(mine.ach && mine.ach.n, p.ach && p.ach.n)) +
      line('', achSub(mine.ach), achSub(p.ach)) +
      line('Genauigkeit', mine.acc !== null ? `${String(mine.acc).replace('.', ',')} %` : null, p.acc !== null && p.acc !== undefined ? `${String(p.acc).replace('.', ',')} %` : null, better(mine.acc, p.acc)) +
      line('Analysierte Partien', mine.games, p.games) +
      line('Stil wie', mine.style || null, p.style || null) + `</div>`;
    if (rec) h += `<div class="frgroup"><div class="frgh">Am Brett gegeneinander</div><div class="frrec">${otbRec(rec)}</div></div>`;
    h += `${note}<div class="frbtns"><button class="primary" id="frSend" data-fsend="${uid}">Aufgabe schicken</button><button class="iconbtn danger" data-frem="${uid}">Entfernen</button></div>`;
    box.innerHTML = h;
    // online ratings load afterwards
    const labels = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Schnellschach' };
    for (const src of ['cc', 'li']) {
      if (!mine[src] && !p[src]) continue;
      Promise.all([frRatings(src, mine[src]), frRatings(src, p[src])]).then(([a, b]) => {
        const g = box.querySelector(`[data-frsrc="${src}"]`); if (!g || this.view !== uid) return;
        const rows = Object.keys(labels).filter(k => (a && a[k]) || (b && b[k]));
        if (!rows.length) return;
        g.innerHTML = `<div class="frgh">${src === 'cc' ? 'chess.com' : 'Lichess'}</div>` + rows.map(k => line(labels[k], a && a[k], b && b[k], better(a && a[k], b && b[k]))).join('');
      });
    }
  },
};
$('frCard').addEventListener('click', () => Friends.open());
$('frBox').addEventListener('click', e => {
  const t = e.target, q = s => t.closest(s);
  let b;
  if (q('#frLogin')) { closeModals(); openLogin(); return; }
  if (q('#frAdd')) { Friends.add($('frName').value); return; }
  if ((b = q('[data-facc]'))) { Friends.accept(b.dataset.facc); return; }
  if ((b = q('[data-fdec]'))) { Friends.decline(b.dataset.fdec); return; }
  if ((b = q('[data-fwd]'))) { const u = b.dataset.fwd; Friends.setLinks(Friends.to.filter(x => x !== u), Friends.no).then(() => Friends.refresh()).catch(err => { Friends.err = syncErrText(err); Friends.render(); }); return; }
  if ((b = q('[data-fsolve]'))) { Friends.solve(b.dataset.fsolve); return; }
  if ((b = q('[data-fdis]'))) { Friends.dismiss(b.dataset.fdis); return; }
  if ((b = q('[data-fsend]'))) { Friends.sendTask(b.dataset.fsend); return; }
  if ((b = q('[data-frem]'))) { Friends.remove(b.dataset.frem); return; }
  if ((b = q('[data-fprof]'))) { Friends.view = b.dataset.fprof; Friends.err = ''; Friends.msg = ''; Friends.render(); $('mFriends').querySelector('.sheet').scrollTop = 0; }
});
$('frTitle').addEventListener('click', e => { if (e.target.closest('#frBack')) { Friends.view = null; Friends.err = ''; Friends.msg = ''; Friends.render(); } });
$('frBox').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'frName') Friends.add(e.target.value); });
