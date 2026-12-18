// Friends (17.12.2026, wish of the user): add friends by their Zugzwang name, compare profile cards, and link clock profiles
// to friends so a game at the board appears for both. Part of the app closure (runs after 07b-sync.js). Needs a signed-in account (Sync.user).
// Firestore (besides the private users/{uid}/…):
//   profiles/{uid}       public: name, n, avatar, country – any signed-in user may read (search)
//   cards/{uid}          stats: chess.com/Lichess names, trophies, accuracy, games, style – only the owner and friends may read (18.12.2026)
//   blocks/{a_b}         a blocked b (b's search hides a; b's requests are ignored) – readable by a and b only
//   names/{lowercase}    { uid } – find a friend by name
//   links/{uid}          { to: [uids I added], no: [uids whose request I declined] } – friends = both added each other
//   inbox/{uid}/items/x  { type: 'otb', from, fromName, … } – only people the owner added may write here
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

const FR_SEARCH_MAX = 15;
const Friends = {
  to: [], no: [], friends: [], incoming: [], sent: [], profs: {}, loaded: false, busy: false, view: null, err: '', msg: '', lastRefresh: 0,
  get on() { return !!(Sync.user && Sync.db); },
  get me() { return Sync.user ? Sync.user.uid : null; },
  myName() { return syncName(Sync.user, LS.get('sa_sync', null)); },
  ref(...p) { return Sync.fb.doc(Sync.db, ...p); },
  // ---------- own public card ----------
  async publish(force) {
    if (!this.on) return;
    const f = Sync.fb, uid = this.me, name = this.myName();
    // profile picture for everybody or friends only (setting „Profilbild sichtbar für“, wish 18.12.2026)
    const av = LS.get('sa_avatar', '') || '', avAll = S.avVis !== 'friends';
    const pub = { name, n: name.toLowerCase(), av: avAll ? av : '', co: S.country || '' };
    const card = Object.assign({ cc: S.ccUser || '', li: S.liUser || '', ach: frAchCounts(), av }, frMyStats());
    const sig = JSON.stringify([pub, card]), last = LS.get('sa_syncpub', {});
    if (!force && last.sig === sig && last.v === 2 && Date.now() - (last.t || 0) < 7 * 86400000) return;
    pub.t = Date.now();
    await f.setDoc(this.ref('profiles', uid), pub);
    await f.setDoc(this.ref('cards', uid), card);
    // name for the search (first come; a name taken by someone else just isn't findable)
    const nr = this.ref('names', pub.n), nd = await f.getDoc(nr);
    if (!nd.exists() || nd.data().uid === uid) { if (!nd.exists()) await f.setDoc(nr, { uid }); }
    if (last.n && last.n !== pub.n) { try { const od = await f.getDoc(this.ref('names', last.n)); if (od.exists() && od.data().uid === uid) await f.deleteDoc(this.ref('names', last.n)); } catch (e) { /* ignore */ } }
    try { localStorage.setItem('sa_syncpub', JSON.stringify({ sig, t: Date.now(), n: pub.n, v: 2 })); } catch (e) { /* ignore */ }
  },
  // ---------- blocking (18.12.2026): ends the friendship, ignores their requests and games, hides me in their search ----------
  blocked() { return LS.get('sa_blocked', []); },
  isBlocked(u) { return this.blocked().some(b => b.uid === u); },
  async block(uid) {
    const nm = (this.profs[uid] || {}).name || 'Diese Person';
    if (!window.confirm(`${nm} blockieren? Ihr seid dann keine Freunde mehr, ${nm} kann dir keine Anfragen schicken und findet dich nicht mehr in der Suche.`)) return;
    try {
      await this.setLinks(this.to.filter(u => u !== uid), this.no.concat(uid));
      await Sync.fb.setDoc(this.ref('blocks', this.me + '_' + uid), { t: Date.now() });
      LS.set('sa_blocked', this.blocked().filter(b => b.uid !== uid).concat({ uid, name: nm }));
      this.view = null; await this.refresh();
    } catch (e) { this.err = syncErrText(e); this.render(); }
  },
  async unblock(uid) {
    try {
      await Sync.fb.deleteDoc(this.ref('blocks', this.me + '_' + uid));
      LS.set('sa_blocked', this.blocked().filter(b => b.uid !== uid));
      await this.setLinks(this.to, this.no.filter(u => u !== uid));
    } catch (e) { Sync.err = syncErrText(e); }
    Sync.render();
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
      this.incoming = [...inc].filter(u => !this.to.includes(u) && !this.no.includes(u) && !this.isBlocked(u));
      const need = [...new Set([...this.to, ...this.incoming])];
      await Promise.all(need.map(async u => { try { const d = await f.getDoc(this.ref('profiles', u)); this.profs[u] = d.exists() ? d.data() : { name: '?' }; } catch (e) { this.profs[u] = this.profs[u] || { name: '?' }; } }));
      // statistics only for friends (the rules refuse them for everybody else)
      await Promise.all(this.friends.map(async u => { try { const d = await f.getDoc(this.ref('cards', u)); if (d.exists()) Object.assign(this.profs[u], d.data()); } catch (e) { /* not (yet) friends on their side */ } }));
      const items = []; (await f.getDocs(f.collection(Sync.db, 'inbox', uid, 'items'))).forEach(d => items.push(Object.assign({ id: d.id }, d.data())));
      // games at the board are taken over right away
      for (const it of items.filter(x => x.type === 'otb')) { try { if (!this.isBlocked(it.from)) this.importOtb(it); await f.deleteDoc(this.ref('inbox', uid, 'items', it.id)); } catch (e) { console.warn('otb import', e); } }
      this.loaded = true; this.lastRefresh = Date.now();
    } catch (e) { console.warn('friends', e); this.err = syncErrText(e); }
    this.busy = false;
    this.renderCard(); if ($('mFriends').classList.contains('open')) this.render();
  },
  async setLinks(to, no) {
    this.to = [...new Set(to)]; this.no = [...new Set(no)].filter(u => !this.to.includes(u));
    await Sync.fb.setDoc(this.ref('links', this.me), { to: this.to, no: this.no });
  },
  // search (wish of the user 18.12.2026): by user name only – all accounts whose name starts with the input (like Instagram);
  // then the user picks whom to send a request
  results: null, query: '',
  async search(q) {
    this.err = ''; this.msg = '';
    q = (q || '').trim(); this.query = q;
    if (!q) { this.results = null; this.render(); return; }
    this.results = 'busy'; this.render();
    try {
      const f = Sync.fb, col = f.collection(Sync.db, 'profiles'), out = [];
      const qq = f.query(col, f.where('n', '>=', q.toLowerCase()), f.where('n', '<=', q.toLowerCase() + '\uf8ff'), f.orderBy('n'), f.limit(FR_SEARCH_MAX));
      (await f.getDocs(qq)).forEach(d => { const v = d.data(); out.push({ uid: d.id, name: v.name, av: v.av }); this.profs[d.id] = Object.assign(this.profs[d.id] || {}, v); });
      const hide = await Promise.all(out.map(r => r.uid === this.me ? false : f.getDoc(this.ref('blocks', r.uid + '_' + this.me)).then(d => d.exists()).catch(() => false)));
      this.results = out.filter((r, i) => !hide[i]);
    } catch (e) { this.results = null; this.err = syncErrText(e); }
    this.render();
  },
  async request(uid) {
    this.err = ''; this.msg = '';
    try {
      await this.setLinks(this.to.concat(uid), this.no);
      await this.refresh();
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
    const refs = [this.ref('profiles', uid), this.ref('cards', uid), this.ref('links', uid), ...this.blocked().map(b => this.ref('blocks', uid + '_' + b.uid))];
    try { const n = this.myName().toLowerCase(), d = await f.getDoc(this.ref('names', n)); if (d.exists() && d.data().uid === uid) refs.push(this.ref('names', n)); } catch (e) { /* ignore */ }
    if (last.n && last.n !== this.myName().toLowerCase()) refs.push(this.ref('names', last.n));
    try { (await f.getDocs(f.collection(Sync.db, 'inbox', uid, 'items'))).forEach(d => refs.push(d.ref)); } catch (e) { /* ignore */ }
    for (const r of refs) { try { await f.deleteDoc(r); } catch (e) { /* ignore */ } }
    localStorage.removeItem('sa_syncpub');
    this.reset();
  },
  reset() { this.to = []; this.no = []; this.friends = []; this.incoming = []; this.sent = []; this.profs = {}; this.loaded = false; this.view = null; this.renderCard(); },
  // ---------- start screen card ----------
  renderCard() {
    const el = $('frCard'); if (!el) return;
    if (!LS.get('sa_sync', null)) { el.style.display = 'none'; return; }
    el.style.display = '';
    const n = this.friends.length, req = this.incoming.length;
    const extra = req ? `${req} ${req === 1 ? 'Anfrage' : 'Anfragen'}` : '';
    el.innerHTML = `<span class="clkico"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><circle cx="17" cy="9" r="2.8"/><path d="M16.5 14.2c2.9.3 5 2.3 5 5.3"/></svg></span>` +
      `<span><b>Freunde</b><small>${!this.loaded ? '…' : n ? `${n} ${n === 1 ? 'Freund' : 'Freunde'}` : 'Noch keine Freunde'}${extra ? ` · <span class="frnew">${extra}</span>` : ''}</small></span><span class="clkarr">›</span>`;
  },
  // ---------- window ----------
  open() {
    this.view = null; this.err = ''; this.msg = ''; this.results = null; this.query = '';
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
    let h = `<div class="fradd"><input id="frName" type="text" enterkeyhint="search" placeholder="Benutzername eingeben" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(this.query)}"><button class="iconbtn" id="frAdd">Suchen</button></div>${note}`;
    if (this.results) {
      h += `<h4 class="seth frresh"><span>Suchergebnisse</span><button class="synlink" id="frClear">Schließen</button></h4>`;
      if (this.results === 'busy') h += `<div class="hint">Suche …</div>`;
      else if (!this.results.length) h += `<div class="hint">Kein Konto gefunden.</div>`;
      else h += this.results.map(r => {
        const u = r.uid;
        const right = u === this.me ? '<small class="frst">Du</small>' : this.isBlocked(u) ? '<small class="frst">Blockiert</small>' : this.friends.includes(u) ? '<small class="frst">Freund</small>'
          : this.sent.includes(u) ? '<small class="frst">Angefragt</small>'
          : this.incoming.includes(u) ? `<button class="iconbtn primary frbtn" data-facc="${u}">Annehmen</button>`
          : `<button class="iconbtn primary frbtn" data-freq="${u}">Anfrage senden</button>`;
        return `<div class="frrow">${frAv(r.av, r.name, 40)}<span class="frn"><b>${esc(r.name || '?')}</b></span>${right}</div>`;
      }).join('');
      box.innerHTML = h; return;
    }
    if (this.incoming.length) h += `<h4 class="seth">Anfragen</h4>` + this.incoming.map(u => row(u, '', 'möchte mit dir befreundet sein')).join('');
    h += `<h4 class="seth">Deine Freunde</h4>`;
    h += this.friends.length ? this.friends.map(u => row(u, '', '')).join('') : `<div class="hint">${this.loaded ? 'Noch keine Freunde.' : 'Wird geladen …'}</div>`;
    if (this.sent.length) h += this.sent.map(u => row(u, `<button class="otbdel" data-fwd="${u}" aria-label="Anfrage zurückziehen">✕</button>`, 'Anfrage gesendet')).join('');
    box.innerHTML = h;
  },
  renderProfile(uid, note) {
    const p = this.profs[uid] || { name: '?' }, box = $('frBox');
    if (!this.friends.includes(uid)) {
      // request from someone who isn't a friend yet: only the public card
      $('frTitle').innerHTML = `<button class="iconbtn" id="frBack">‹</button><span>${esc(p.name)}</span>`;
      box.innerHTML = `<div class="frsolo">${frAv(p.av, p.name, 84)}<b>${esc(p.name)}</b>${p.co ? `<small class="frco">${esc(countryName(p.co))}</small>` : ''}</div>${note}
        <div class="frbtns">${this.incoming.includes(uid) ? `<button class="iconbtn primary" data-facc="${uid}">Annehmen</button><button class="iconbtn" data-fdec="${uid}">Ablehnen</button>` : ''}<button class="iconbtn danger" data-fblk="${uid}">Blockieren</button></div>`;
      return;
    }
    const mine = Object.assign({ name: this.myName(), av: LS.get('sa_avatar', '') || '', cc: S.ccUser, li: S.liUser, ach: frAchCounts() }, frMyStats());
    $('frTitle').innerHTML = `<button class="iconbtn" id="frBack">‹</button><span>${esc(p.name)}</span>`;
    const cell = v => (v === null || v === undefined || v === '' ? '–' : esc(String(v)));
    const better = (a, b, hi = true) => (typeof a === 'number' && typeof b === 'number' && a !== b ? ((a > b) === hi ? 0 : 1) : -1);
    const line = (label, a, b, cmp) => { const w = cmp === undefined ? -1 : cmp; return `<div class="frcmp"><span>${label}</span><span class="${w === 0 ? 'win' : ''}">${cell(a)}</span><span class="${w === 1 ? 'win' : ''}">${cell(b)}</span></div>`; };
    const achTxt = a => (a ? `${a.n} von ${a.tot}` : null), achSub = a => (a ? `${a.g} G · ${a.s} S · ${a.b} B` : null);
    const rec = this.boardRecord(uid);
    // same height in both columns, so the pictures stay level even if only one has a country
    const anyCo = S.country || p.co, co = k => (anyCo ? `<small class="frco">${k ? esc(countryName(k)) : '&nbsp;'}</small>` : '');
    let h = `<div class="frhead"><span></span><span>${frAv(mine.av, mine.name, 56)}<b>Du</b>${co(S.country)}</span><span>${frAv(p.av, p.name, 56)}<b>${esc(p.name)}</b>${co(p.co)}</span></div>`;
    h += `<div id="frRatings">${['cc', 'li'].map(src => `<div class="frgroup" data-frsrc="${src}"></div>`).join('')}</div>`;
    h += `<div class="frgroup"><div class="frgh">Zugzwang</div>` +
      line('Trophäen', achTxt(mine.ach), achTxt(p.ach), better(mine.ach && mine.ach.n, p.ach && p.ach.n)) +
      line('', achSub(mine.ach), achSub(p.ach)) +
      line('Genauigkeit', mine.acc !== null ? `${String(mine.acc).replace('.', ',')} %` : null, p.acc !== null && p.acc !== undefined ? `${String(p.acc).replace('.', ',')} %` : null, better(mine.acc, p.acc)) +
      line('Analysierte Partien', mine.games, p.games) +
      line('Stil wie', mine.style || null, p.style || null) + `</div>`;
    if (rec) h += `<div class="frgroup"><div class="frgh">Am Brett gegeneinander</div><div class="frrec">${otbRec(rec)}</div></div>`;
    h += `${note}<div class="frbtns"><button class="iconbtn danger" data-frem="${uid}">Entfernen</button><button class="iconbtn danger" data-fblk="${uid}">Blockieren</button></div>`;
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
  if (q('#frAdd')) { $('frName').blur(); Friends.search($('frName').value); return; }
  if (q('#frClear')) { Friends.results = null; Friends.query = ''; Friends.err = ''; Friends.msg = ''; Friends.render(); return; }
  if ((b = q('[data-freq]'))) { Friends.request(b.dataset.freq); return; }
  if ((b = q('[data-facc]'))) { Friends.view = null; Friends.accept(b.dataset.facc); return; }
  if ((b = q('[data-fdec]'))) { Friends.view = null; Friends.decline(b.dataset.fdec); return; }
  if ((b = q('[data-fwd]'))) { const u = b.dataset.fwd; Friends.setLinks(Friends.to.filter(x => x !== u), Friends.no).then(() => Friends.refresh()).catch(err => { Friends.err = syncErrText(err); Friends.render(); }); return; }
  if ((b = q('[data-frem]'))) { Friends.remove(b.dataset.frem); return; }
  if ((b = q('[data-fblk]'))) { Friends.block(b.dataset.fblk); return; }
  if ((b = q('[data-fprof]'))) { Friends.view = b.dataset.fprof; Friends.err = ''; Friends.msg = ''; Friends.render(); $('mFriends').querySelector('.sheet').scrollTop = 0; }
});
$('frTitle').addEventListener('click', e => { if (e.target.closest('#frBack')) { Friends.view = null; Friends.err = ''; Friends.msg = ''; Friends.render(); } });
$('frBox').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'frName') { e.target.blur(); Friends.search(e.target.value); } });
