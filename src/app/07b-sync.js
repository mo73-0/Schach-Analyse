// Account + sync between devices (16.12.2026, wish of the user) with Google Firebase (Auth + Cloud Firestore, no-cost Spark plan).
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py (runs after 07-settings.js).
// The Firebase JS SDK (Apache-2.0, see THIRD_PARTY.md) is loaded at runtime from Google's CDN, only when sync is used – nothing in
// the repo. The config below is public by design; access is protected by the Firestore rules (each user only reads/writes
// users/{uid}/…, rules text in CLAUDE.md).
// Data: users/{uid}/games/{encodeURIComponent(id)} = { r: JSON of the archive record WITHOUT raw engine data ev, mt, su }
//       users/{uid}/kv/{key}                     = { v: localStorage string, mt, su }
// mt = client time of the last real change (last writer wins), su = server time (used to fetch only what changed).
// Some keys are merged instead of overwritten (union): sa_train, sa_ach, sa_drills, sa_crit, sa_otb (with tombstones x).
// Never synced: sounds (licence!), caches, custom piece images (too big), device state. Local data always stays on the device.
// Local bookkeeping: sa_sync {uid, email} (signed in), sa_syncmeta {kv: {key: mt}, su: last server time pulled, q: [game ids],
// kq: [keys], full: time of last full sync, last: time of last successful sync} – both excluded from backups and from sync.
const FB_VER = '13.2.0';
const FB_CFG = { apiKey: 'AIzaSyAPgetjtBuZLA0Wj-GVR3dmWIS1G7sf82Y', authDomain: 'zugzwang-22abd.firebaseapp.com', projectId: 'zugzwang-22abd',
  storageBucket: 'zugzwang-22abd.firebasestorage.app', messagingSenderId: '793987363452', appId: '1:793987363452:web:be12f4af587d29ccac0ff9' };
const SYNC_KEYS = ['sa_settings', 'sa_train', 'sa_drills', 'sa_crit', 'sa_ach', 'sa_otb', 'sa_otbsel', 'sa_goals', 'sa_self', 'sa_trainfocus', 'sa_board_img', 'sa_avatar', 'sa_blocked'];
const SYNC_LOCAL_SETTINGS = ['soundSet']; // the custom sound files never leave the device, so the choice stays per device
const syncMeta = () => { try { return Object.assign({ kv: {}, su: 0, q: [], kq: [], full: 0, last: 0 }, JSON.parse(localStorage.getItem('sa_syncmeta') || '{}')); } catch (e) { return { kv: {}, su: 0, q: [], kq: [], full: 0, last: 0 }; } };
const syncMetaSave = m => { try { localStorage.setItem('sa_syncmeta', JSON.stringify(m)); } catch (e) { /* ignore */ } };
const syncId = id => encodeURIComponent(id).replace(/\./g, '%2E');
// Sign-in with a plain user name (wish of the user 16.12.2026): Firebase only knows e-mail accounts, so a name without @ becomes
// the never-used address name@nutzer.zugzwang (no password reset possible for these). Input with @ = real e-mail.
const SYNC_NAME_DOMAIN = '@nutzer.zugzwang';
const syncLogin = v => { v = (v || '').trim(); return v.includes('@') ? v : v ? v.toLowerCase().replace(/[^a-z0-9._-]/g, '') + SYNC_NAME_DOMAIN : ''; };
const syncShown = e => (e || '').endsWith(SYNC_NAME_DOMAIN) ? e.slice(0, -SYNC_NAME_DOMAIN.length) : e;
// Account creation (wish of the user 18.12.2026): Benutzername + Passwort required, E-Mail optional. Every account starts on
// name@nutzer.zugzwang (Firebase keeps user names unique); an e-mail is linked via verifyBeforeUpdateEmail (at creation or later in
// „Kontoeinstellungen“) and becomes the sign-in address once confirmed. So the user name keeps working, logins/{name} holds
// { uid, s, i, c }: the e-mail encrypted with a key derived from the password (PBKDF2 + AES-GCM) – readable by anyone (get only),
// but only someone with the password learns the address. Without e-mail the doc is just { uid } (name taken).
const SYNC_USER_RE = /^[a-z0-9._-]{2,20}$/;
const syncUserKey = v => (v || '').trim().toLowerCase();
// the account's user name: display name if it is a valid user name, else the name address (old accounts like „Mo“: none)
const syncUserName = u => { const d = syncUserKey(u && u.displayName), e = (u && u.email) || ''; return SYNC_USER_RE.test(d) ? d : e.endsWith(SYNC_NAME_DOMAIN) && SYNC_USER_RE.test(syncShown(e)) ? syncShown(e) : ''; };
const syncPend = () => { try { return JSON.parse(localStorage.getItem('sa_mailpend') || 'null'); } catch (e) { return null; } };
const b64 = u => btoa(String.fromCharCode(...u)), unb64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
async function mailKey(pw, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 150000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function mailEnc(pw, mail) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await mailKey(pw, salt), new TextEncoder().encode(mail)));
  return { s: b64(salt), i: b64(iv), c: b64(c) };
}
async function mailDec(pw, d) {
  try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(d.i) }, await mailKey(pw, unb64(d.s)), unb64(d.c))); } catch (e) { return ''; }
}
// shown name: the name as typed at sign-up/sign-in (displayName, e.g. „Mo“) – Firebase stores e-mail addresses in lower case
const syncName = (u, st) => (u && u.displayName) || (st && st.name) || syncShown((u && u.email) || (st && st.email) || '') || 'Angemeldet';

// union merges for keys that only grow (never lose progress made on another device)
const SYNC_MERGE = {
  sa_train(a, b) { const o = Object.assign({}, b, a); for (const k in b) { const x = a[k], y = b[k]; if (x && y) o[k] = (x.ok && !y.ok) ? x : (y.ok && !x.ok) ? y : ((x.at || 0) <= (y.at || 0) ? x : y); } return o; },
  sa_ach(a, b) { const o = Object.assign({}, b, a); for (const k in b) if (a[k] && b[k]) o[k] = Math.min(a[k], b[k]); return o; },
  sa_drills(a, b) {
    const o = {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const m = new Map();
      for (const r of [...(a[k] || []), ...(b[k] || [])]) m.set(r.t + ':' + r.n + ':' + r.ok, r);
      o[k] = [...m.values()].sort((x, y) => x.t - y.t).slice(-50);
    }
    return o;
  },
  sa_crit(a, b) { const m = new Map(); for (const r of [...b, ...a]) m.set(r.t + ':' + r.n + ':' + r.ok, r); return [...m.values()].sort((x, y) => x.t - y.t).slice(-100); },
  sa_otb(a, b) {
    const x = [...new Set([...(a.x || []), ...(b.x || [])])], dead = new Set(x);
    const pm = new Map();
    for (const p of [...(b.p || []), ...(a.p || [])]) { const o = pm.get(p.id); if (!o || (p.u || 0) >= (o.u || 0)) pm.set(p.id, p); }
    const gm = new Map(); for (const g of [...(b.g || []), ...(a.g || [])]) gm.set(g.id, g);
    return { p: [...pm.values()].filter(p => !dead.has(p.id)), g: [...gm.values()].filter(g => !dead.has(g.id) && !dead.has(g.w) && !dead.has(g.b)), x };
  },
};

const Sync = {
  fb: null, auth: null, db: null, user: null, loading: null, busy: false, msg: '', err: '', timer: null, lastPull: 0, applying: false,
  // ---------- SDK ----------
  load() {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      const base = `https://www.gstatic.com/firebasejs/${FB_VER}/`;
      const [app, auth, fs] = await Promise.all(['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'].map(f => import(base + f)));
      this.fb = { ...app, ...auth, ...fs };
      const a = app.initializeApp(FB_CFG);
      this.auth = auth.getAuth(a); this.db = fs.getFirestore(a);
      await new Promise(res => {
        let first = true;
        auth.onAuthStateChanged(this.auth, u => { this.onUser(u); if (first) { first = false; res(); } });
      });
    })().catch(e => { this.loading = null; this.err = 'Verbindung zum Konto-Dienst fehlgeschlagen' + (navigator.onLine === false ? ' (offline)' : '') + '.'; this.render(); throw e; });
    return this.loading;
  },
  onUser(u) {
    const prev = LS.get('sa_sync', null);
    this.user = u || null;
    if (u) {
      try { localStorage.setItem('sa_sync', JSON.stringify({ uid: u.uid, email: u.email || '', name: u.displayName || '' })); } catch (e) { /* ignore */ }
      const m = syncMeta();
      const fresh = !prev || prev.uid !== u.uid || !m.full;
      this.run(fresh || Date.now() - m.full > 86400000);
    } else { localStorage.removeItem('sa_sync'); Friends.reset(); }
    if (u && $('mLogin').classList.contains('open')) { $('mLogin').classList.remove('open'); $('loginBox').innerHTML = ''; if (Sync.fromSettings) { Sync.fromSettings = false; renderSettings(); openModal('mSettings'); } }
    this.render();
  },
  // ---------- sign in / out ----------
  async signIn(id, pw) {
    this.err = ''; this.msg = 'Anmeldung …'; this.render();
    try {
      id = (id || '').trim();
      if (!id) throw { code: 'auth/missing-email' };
      if (!pw) throw { code: 'auth/missing-password' };
      await this.load();
      const f = this.fb;
      if (id.includes('@')) await f.signInWithEmailAndPassword(this.auth, id, pw);
      else {
        // user name: linked (confirmed) e-mail from logins/{name} first, then the name address
        const n = syncUserKey(id); let addrs = [], cred = null, err = null;
        try { const d = await f.getDoc(f.doc(this.db, 'logins', n)); if (d.exists() && d.data().c) addrs = (await mailDec(pw, d.data())).split('\n').filter(Boolean); } catch (e) { /* rules missing / offline */ }
        for (const a of addrs) { if (cred) break; try { cred = await f.signInWithEmailAndPassword(this.auth, a, pw); } catch (e) { err = e; } }
        if (!cred) { try { cred = await f.signInWithEmailAndPassword(this.auth, n + SYNC_NAME_DOMAIN, pw); } catch (e) { throw (err && err.code !== 'auth/invalid-credential' && err.code !== 'auth/user-not-found') ? err : e; } }
        if (cred.user.displayName !== id) { try { await f.updateProfile(cred.user, { displayName: id }); } catch (e) { /* only cosmetic */ } this.onUser(cred.user); }
      }
      await this.saveLogin(pw);
      this.msg = '';
    } catch (e) { this.msg = ''; this.err = syncErrText(e); }
    this.render();
  },
  async create(name, pw, mail) {
    this.err = ''; this.msg = 'Konto wird erstellt …'; this.render();
    try {
      name = (name || '').trim(); mail = (mail || '').trim();
      const n = syncUserKey(name);
      if (!n) throw { code: 'zz/no-name' };
      if (!SYNC_USER_RE.test(n)) throw { code: 'zz/bad-name' };
      if (!pw) throw { code: 'auth/missing-password' };
      if (pw.length < 6) throw { code: 'auth/weak-password' };
      if (mail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) throw { code: 'zz/bad-mail' };
      await this.load();
      const f = this.fb;
      let taken = false;
      try { taken = (await f.getDoc(f.doc(this.db, 'logins', n))).exists(); } catch (e) { /* rules missing / offline */ }
      if (taken) throw { code: 'zz/name-taken' };
      const cred = await f.createUserWithEmailAndPassword(this.auth, n + SYNC_NAME_DOMAIN, pw);
      try { await f.updateProfile(cred.user, { displayName: name }); } catch (e) { /* only cosmetic */ }
      this.onUser(cred.user);
      this.msg = '';
      if (mail) {
        try { await this.sendMailLink(mail); this.msg = `Bestätigungslink an ${mail} geschickt.`; }
        catch (e) { this.err = 'Konto erstellt, aber die E-Mail ließ sich nicht verknüpfen (' + syncErrText(e) + ') Du kannst sie in den Kontoeinstellungen hinzufügen.'; }
      }
      await this.saveLogin(pw);
    } catch (e) { this.msg = ''; this.err = syncErrText(e.code === 'auth/email-already-in-use' ? { code: 'zz/name-taken' } : e); }
    this.render();
  },
  // e-mail link: Firebase sends a confirmation link, the address becomes the sign-in address once confirmed
  async sendMailLink(mail) {
    const f = this.fb; this.auth.languageCode = 'de';
    try { await f.verifyBeforeUpdateEmail(this.auth.currentUser, mail); }
    catch (e) { throw e.code === 'auth/email-already-in-use' ? { code: 'zz/mail-used' } : e; }
    try { localStorage.setItem('sa_mailpend', JSON.stringify({ e: mail, t: Date.now() })); } catch (e) { /* ignore */ }
  },
  async addMail(mail, pw) {
    this.err = ''; this.msg = '';
    try {
      mail = (mail || '').trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) throw { code: 'zz/bad-mail' };
      if (!pw) throw { code: 'auth/missing-password' };
      await this.reauth(pw); await this.sendMailLink(mail); await this.saveLogin(pw);
      this.mode = null; this.msg = `Bestätigungslink an ${mail} geschickt.`;
    } catch (e) { this.err = syncErrText(e); }
    this.render();
  },
  // logins/{name}: keep the encrypted e-mail in step (after sign-in, creation, e-mail link, new password)
  async saveLogin(pw) {
    const u = this.auth && this.auth.currentUser; if (!u || !pw) return;
    const em = u.email || '', syn = em.endsWith(SYNC_NAME_DOMAIN);
    if (!syn) localStorage.removeItem('sa_mailpend');
    const n = syncUserName(u);
    if (!n) return; // old e-mail-only account
    const p = syncPend(), addrs = [...new Set([syn ? (p ? p.e : '') : '', em].filter(Boolean))];
    // the name address alone needs no entry content (signing in by name finds it directly)
    const d = { uid: u.uid }; if (addrs.length && !(addrs.length === 1 && addrs[0] === n + SYNC_NAME_DOMAIN)) Object.assign(d, await mailEnc(pw, addrs.join('\n')));
    try { await this.fb.setDoc(this.fb.doc(this.db, 'logins', n), d); } catch (e) { /* rules missing: user name sign-in then only before an e-mail is confirmed */ }
  },
  // change the user name (wish 18.12.2026): free name (logins + names), display name, logins entry, public card
  async rename(name, pw) {
    this.err = ''; this.msg = '';
    try {
      name = (name || '').trim(); const nn = syncUserKey(name), u = this.auth.currentUser, old = syncUserName(u);
      if (!nn) throw { code: 'zz/no-name' };
      if (!SYNC_USER_RE.test(nn)) throw { code: 'zz/bad-name' };
      if (!pw) throw { code: 'auth/missing-password' };
      await this.reauth(pw);
      const f = this.fb, uid = u.uid;
      if (nn !== old) {
        for (const c of ['logins', 'names']) { const d = await f.getDoc(f.doc(this.db, c, nn)); if (d.exists() && d.data().uid !== uid) throw { code: 'zz/name-taken' }; }
      }
      await f.updateProfile(u, { displayName: name });
      if (old && old !== nn) { try { const r = f.doc(this.db, 'logins', old), d = await f.getDoc(r); if (d.exists() && d.data().uid === uid) await f.deleteDoc(r); } catch (e) { /* ignore */ } }
      await this.saveLogin(pw);
      this.onUser(u);
      try { await Friends.publish(true); } catch (e) { /* next sync */ }
      this.mode = null; this.msg = 'Benutzername geändert.';
    } catch (e) { this.err = syncErrText(e); }
    this.render();
  },
  // e-mail confirmed in the meantime? (opening „Kontoeinstellungen“)
  async refreshUser() {
    const u = this.auth && this.auth.currentUser; if (!u) return;
    try { await u.reload(); } catch (e) { return; }
    this.user = this.auth.currentUser;
    const em = (this.user && this.user.email) || '';
    if (em && !em.endsWith(SYNC_NAME_DOMAIN)) localStorage.removeItem('sa_mailpend');
    const st = LS.get('sa_sync', null); if (st && st.email !== em) { st.email = em; try { localStorage.setItem('sa_sync', JSON.stringify(st)); } catch (e) { /* ignore */ } }
    this.render();
  },
  async resetPw(email) {
    this.err = ''; this.msg = '';
    if (!email) { this.err = 'Gib oben die E-Mail-Adresse ein, die mit deinem Konto verknüpft ist.'; this.render(); return; }
    if (!email.includes('@')) { this.err = 'Gib die E-Mail-Adresse ein, die mit deinem Konto verknüpft ist. Ohne verknüpfte E-Mail lässt sich das Passwort nicht zurücksetzen.'; this.render(); return; }
    try { await this.load(); await this.fb.sendPasswordResetEmail(this.auth, email); this.msg = 'E-Mail zum Zurücksetzen ist unterwegs.'; }
    catch (e) { this.err = syncErrText(e); }
    this.render();
  },
  async signOut() {
    if (!window.confirm('Abmelden? Deine Daten bleiben auf diesem Gerät und in deinem Konto, werden aber nicht mehr abgeglichen.')) return;
    try { await this.flush(); } catch (e) { /* ignore */ }
    try { await this.fb.signOut(this.auth); } catch (e) { /* ignore */ }
    localStorage.removeItem('sa_sync'); localStorage.removeItem('sa_syncmeta');
    this.user = null; this.msg = ''; this.err = ''; Friends.reset(); this.render();
  },
  // ---------- local changes ----------
  touchKey(k) {
    if (this.applying || !SYNC_KEYS.includes(k) || !LS.get('sa_sync', null)) return;
    const m = syncMeta(); m.kv[k] = Date.now(); if (!m.kq.includes(k)) m.kq.push(k); syncMetaSave(m);
    this.soon();
  },
  touchGame(rec) {
    rec.mt = Date.now();
    if (this.applying || !LS.get('sa_sync', null)) return;
    const m = syncMeta(); if (!m.q.includes(rec.id)) m.q.push(rec.id); syncMetaSave(m);
    this.soon();
  },
  soon(ms = 4000) { clearTimeout(this.timer); this.timer = setTimeout(() => { this.flush().catch(e => { this.err = syncErrText(e); this.render(); }); }, ms); },
  // ---------- upload pending changes ----------
  async flush() {
    if (!this.user || !this.db) return;
    const m = syncMeta(); if (!m.q.length && !m.kq.length) return;
    const f = this.fb, uid = this.user.uid, ops = [];
    for (const id of m.q) {
      const r = gamesCache.find(g => g.id === id);
      if (!r) continue;
      const rec = Object.assign({}, r); delete rec.ev;
      ops.push([f.doc(this.db, 'users', uid, 'games', syncId(id)), { r: JSON.stringify(rec), mt: r.mt || r.date || Date.now(), su: f.serverTimestamp() }]);
    }
    for (const k of m.kq) {
      const v = localStorage.getItem(k);
      if (v == null || v.length > 900000) continue; // Firestore document limit 1 MiB
      ops.push([f.doc(this.db, 'users', uid, 'kv', k), { v, mt: m.kv[k] || Date.now(), su: f.serverTimestamp() }]);
    }
    for (let i = 0; i < ops.length; i += 400) {
      const b = f.writeBatch(this.db);
      for (const [ref, data] of ops.slice(i, i + 400)) b.set(ref, data);
      await b.commit();
    }
    const m2 = syncMeta(); // changes made meanwhile stay queued
    m2.q = m2.q.filter(id => !m.q.includes(id)); m2.kq = m2.kq.filter(k => !m.kq.includes(k)); m2.last = Date.now(); syncMetaSave(m2);
    this.err = ''; this.render();
  },
  // ---------- download + merge ----------
  async pull(full) {
    const f = this.fb, uid = this.user.uid, m = syncMeta();
    let changed = false, maxSu = m.su || 0;
    const suOf = d => (d.su && d.su.toMillis) ? d.su.toMillis() : 0;
    // games
    const col = f.collection(this.db, 'users', uid, 'games');
    const snap = await f.getDocs(full || !m.su ? col : f.query(col, f.where('su', '>', f.Timestamp.fromMillis(m.su))));
    const cloud = new Map();
    snap.forEach(d => { const x = d.data(); cloud.set(d.id, x.mt || 0); maxSu = Math.max(maxSu, suOf(x));
      let rec; try { rec = JSON.parse(x.r); } catch (e) { return; }
      if (!rec || !rec.id) return;
      const i = gamesCache.findIndex(g => g.id === rec.id), local = i >= 0 ? gamesCache[i] : null;
      if (local && (local.mt || local.date || 0) >= (x.mt || 0)) return;
      rec.mt = x.mt; rec.ev = local && local.pgn === rec.pgn ? local.ev || null : null;
      if (i >= 0) gamesCache[i] = rec; else gamesCache.push(rec);
      Store.put(rec); changed = true;
    });
    if (full) { // upload what the cloud doesn't have yet (or has older)
      for (const g of gamesCache) {
        if (!g.st && !g.hid) continue;
        const cm = cloud.get(syncId(g.id));
        if (cm == null || (g.mt || g.date || 0) > cm) { if (!g.mt) g.mt = g.date || Date.now(); if (!m.q.includes(g.id)) m.q.push(g.id); }
      }
    }
    // small key/value data: always all documents (few)
    const kv = await f.getDocs(f.collection(this.db, 'users', uid, 'kv')), seen = new Set();
    this.applying = true;
    try {
      kv.forEach(d => {
        const k = d.id, x = d.data(); seen.add(k);
        if (!SYNC_KEYS.includes(k)) return;
        const local = localStorage.getItem(k), lm = m.kv[k] || 0;
        if (local === x.v) { m.kv[k] = Math.max(lm, x.mt || 0); return; }
        let next = null, push = false;
        if (SYNC_MERGE[k] && local != null) {
          try { next = JSON.stringify(SYNC_MERGE[k](JSON.parse(local), JSON.parse(x.v))); } catch (e) { next = (x.mt || 0) > lm ? x.v : null; }
          push = next !== x.v;
        } else if ((x.mt || 0) > lm || local == null) next = x.v;
        else push = true;
        if (k === 'sa_settings' && next != null) { // keep device-only settings
          try { const o = JSON.parse(next); for (const s of SYNC_LOCAL_SETTINGS) if (S[s] !== undefined) o[s] = S[s]; next = JSON.stringify(o); } catch (e) { /* ignore */ }
        }
        if (next != null && next !== local) { localStorage.setItem(k, next); changed = true; }
        m.kv[k] = push ? Date.now() : Math.max(lm, x.mt || 0);
        if (push && !m.kq.includes(k)) m.kq.push(k);
      });
      if (full) for (const k of SYNC_KEYS) if (!seen.has(k) && localStorage.getItem(k) != null && !m.kq.includes(k)) { m.kv[k] = m.kv[k] || Date.now(); m.kq.push(k); }
    } finally { this.applying = false; }
    m.su = maxSu; if (full) m.full = Date.now(); m.last = Date.now();
    syncMetaSave(m);
    if (changed) syncApply();
  },
  async run(full) {
    if (!this.user || this.busy) return;
    this.busy = true; this.err = ''; this.render();
    try { await this.pull(full); await this.flush(); this.lastPull = Date.now(); Friends.publish().catch(e => console.warn('publish', e)); Friends.refresh(); }
    catch (e) { this.err = syncErrText(e); console.warn('sync', e); }
    this.busy = false; this.render();
  },
  // „Archiv endgültig löschen“ while signed in: also remove the games + training progress from the account
  async wipe() {
    if (!this.user || !this.db) return;
    const f = this.fb, uid = this.user.uid;
    const snap = await f.getDocs(f.collection(this.db, 'users', uid, 'games')), refs = [];
    snap.forEach(d => refs.push(d.ref));
    refs.push(f.doc(this.db, 'users', uid, 'kv', 'sa_train'));
    for (let i = 0; i < refs.length; i += 400) { const b = f.writeBatch(this.db); refs.slice(i, i + 400).forEach(r => b.delete(r)); await b.commit(); }
    const m = syncMeta(); m.q = []; m.kq = m.kq.filter(k => k !== 'sa_train'); delete m.kv.sa_train; syncMetaSave(m);
  },
  // ---------- settings UI (inside #setList, see renderSettings) ----------
  mode: null, // settings: null | 'pw' (change password) | 'del' (delete account)
  // login form – only in the login window (#loginBox)
  form: 'in', // login window: 'in' (sign in) | 'new' (create account)
  formHtml(note) {
    const inp = (id, ph, ac, type = 'text') => `<input id="${id}" type="${type}" placeholder="${ph}" autocomplete="${ac}" autocapitalize="off" autocorrect="off" spellcheck="false">`;
    if (this.form === 'new') return `<div class="synfields">${inp('syncUser', 'Benutzername', 'username')}${inp('syncPw', 'Passwort (mind. 6 Zeichen)', 'new-password', 'password')}${inp('syncMailOpt', 'E-Mail (optional)', 'email', 'email')}</div>
      <div class="hint synhint">Ohne E-Mail kannst du dein Passwort nicht zurücksetzen, falls du es vergisst. Du kannst sie jederzeit in den Kontoeinstellungen hinzufügen.</div>
      <button class="iconbtn synmain" id="syncNew">Konto erstellen</button>${note}
      <div class="synlinks"><button class="synlink" id="syncToIn">Schon ein Konto? Anmelden</button></div>`;
    return `<div class="synfields">${inp('syncMail', 'Benutzername oder E-Mail', 'username')}${inp('syncPw', 'Passwort', 'current-password', 'password')}</div>
      <button class="iconbtn synmain" id="syncIn">Anmelden</button>${note}
      <div class="synlinks"><button class="synlink" id="syncToNew">Neues Konto erstellen</button><button class="synlink" id="syncReset">Passwort vergessen?</button></div>`;
  },
  // settings → „Konto“ (wish of the user 16.12.2026): not signed in = one row „Anmelden“ that opens the login window;
  // signed in = the usual account settings (who, last sync, sync now, change password, sign out, delete account)
  html(where) {
    const login = where === 'login';
    const st = LS.get('sa_sync', null), ago = t => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'gerade eben' : s < 3600 ? `vor ${Math.round(s / 60)} Min.` : s < 86400 ? `vor ${Math.round(s / 3600)} Std.` : `vor ${Math.round(s / 86400)} Tagen`; };
    const note = `${this.err ? `<div class="hint synerr">${esc(this.err)}</div>` : ''}${this.msg ? `<div class="hint">${esc(this.msg)}</div>` : ''}`;
    if (login) return this.formHtml(note);
    if (!this.user && !st) return `<button class="set setbtn" id="syncOpen"><label>Anmelden</label><span class="setarr">›</span></button>${note}`;
    const m = syncMeta(), name = esc(syncName(this.user, st));
    const off = !this.user ? ' disabled' : '';
    // settings: name row (opens „Kontoeinstellungen“) + sign out (wish of the user 16.12.2026)
    // settings: profile row like the iPhone settings (picture, name; opens „Kontoeinstellungen“) + sign out (wish 17.12.2026)
    if (where !== 'account') return `<button class="set setbtn setprof" id="syncAcc">${avatarHtml(name, 46)}<span class="profname"><b>${name}</b></span><span class="setarr">›</span></button>
      <button class="set setbtn" id="syncOut"><label class="setred">Abmelden</label></button>${$('mAccount').classList.contains('open') ? '' : note}`;
    // profile picture with a small pencil like WhatsApp (wish 18.12.2026): tap opens a small menu (change / remove)
    const prof = `<div class="accprof"><button class="accpic" id="avEdit" aria-label="Profilbild bearbeiten">${avatarHtml(name, 84)}<span class="accpen"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/></svg></span></button><b>${name}</b></div>`;
    const em = (this.user && this.user.email) || (st && st.email) || '', real = em && !em.endsWith(SYNC_NAME_DOMAIN), pend = !real && syncPend();
    if (this.mode === 'mail') return `<div class="hint" style="margin:0 0 8px">Du bekommst einen Link zum Bestätigen. Danach kannst du dich auch mit der E-Mail anmelden und dein Passwort zurücksetzen.</div>
        <div class="synfields"><input id="syncNewMail" type="email" placeholder="E-Mail" autocomplete="email" autocapitalize="off" autocorrect="off" spellcheck="false"${pend ? ` value="${esc(pend.e)}"` : ''}><input id="syncMailPw" type="password" placeholder="Passwort" autocomplete="current-password"></div>
        <div class="row synrow"><button class="iconbtn" id="syncMailSave">Link senden</button><button class="iconbtn" id="syncCancel">Abbrechen</button></div>${note}`;
    const mailRow = real ? `<button class="synbtn" id="syncMailOpen"${off}><b>E-Mail ändern</b><small>${esc(em)}</small></button>`
      : pend ? `<button class="synbtn" id="syncMailOpen"${off}><b>E-Mail bestätigen</b><small>Link an ${esc(pend.e)} geschickt · erneut senden</small></button>`
      : `<button class="synbtn" id="syncMailOpen"${off}><b>E-Mail hinzufügen</b><small>Damit du dein Passwort zurücksetzen kannst</small></button>`;
    if (this.mode === 'name') return `<div class="synfields"><input id="syncNewName" type="text" placeholder="Neuer Benutzername" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" value="${name}"><input id="syncNamePw" type="password" placeholder="Passwort" autocomplete="current-password"></div>
        <div class="row synrow"><button class="iconbtn" id="syncNameSave">Speichern</button><button class="iconbtn" id="syncCancel">Abbrechen</button></div>${note}`;
    if (this.mode === 'blocked') { const bl = Friends.blocked(); return `<h4 class="seth">Blockierte Personen</h4>${bl.length ? bl.map(x => `<div class="frrow">${frAv('', x.name, 36)}<span class="frn"><b>${esc(x.name)}</b></span><button class="iconbtn frbtn" data-unblk="${x.uid}">Aufheben</button></div>`).join('') : '<div class="hint">Du hast niemanden blockiert.</div>'}
        <div class="row synrow" style="margin-top:12px"><button class="iconbtn" id="syncCancel">Zurück</button></div>${note}`; }
    if (this.mode === 'pw') return `<div class="synfields"><input id="syncOldPw" type="password" placeholder="Aktuelles Passwort" autocomplete="current-password"><input id="syncNewPw" type="password" placeholder="Neues Passwort (mind. 6 Zeichen)" autocomplete="new-password"></div>
        <div class="row synrow"><button class="iconbtn" id="syncPwSave">Speichern</button><button class="iconbtn" id="syncCancel">Abbrechen</button></div>${note}`;
    if (this.mode === 'del') return `<div class="hint" style="margin:0 0 8px">Konto und alle Daten darin werden gelöscht. Die Daten auf diesem Gerät bleiben.</div>
        <div class="synfields"><input id="syncDelPw" type="password" placeholder="Passwort" autocomplete="current-password"></div>
        <div class="row synrow"><button class="iconbtn danger" id="syncDelGo">Endgültig löschen</button><button class="iconbtn" id="syncCancel">Abbrechen</button></div>${note}`;
    // no „Jetzt abgleichen“ (wish 18.12.2026): sync runs on its own (changes after 4 s, start/return, daily full sync)
    // sections like the normal settings (wish 18.12.2026): Profil · Sicherheit · Konto
    const co = S.country || '', since = this.user && this.user.metadata && this.user.metadata.creationTime ? new Date(this.user.metadata.creationTime) : null;
    const info = [since && !isNaN(since) ? `Mitglied seit ${since.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}` : '', `${gamesCache.length} ${gamesCache.length === 1 ? 'Partie' : 'Partien'} im Konto`].filter(Boolean).join(' · ');
    return `${prof}${note}<h4 class="seth">Profil</h4>
      <button class="synbtn" id="syncNameOpen"${off}><b>Benutzername ändern</b><small>${name}</small></button>
      <label class="synbtn accrow"><b>Land</b><select id="accCountry"><option value="">Keine Angabe</option>${COUNTRIES.map(([k, v]) => `<option value="${k}"${k === co ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <h4 class="seth">Sicherheit</h4>${mailRow}<button class="synbtn" id="syncPwOpen"${off}><b>Passwort ändern</b></button>
      <h4 class="seth">Privatsphäre</h4><label class="synbtn accrow"><b>Profilbild sichtbar für</b><select id="accAvVis"><option value="all"${S.avVis !== 'friends' ? ' selected' : ''}>Alle</option><option value="friends"${S.avVis === 'friends' ? ' selected' : ''}>Nur Freunde</option></select></label><button class="synbtn" id="syncBlkOpen"${off}><b>Blockierte Personen</b><small>${Friends.blocked().length || 'Keine'}</small></button>
      <h4 class="seth">Konto</h4><div class="accinfo">${info}</div>
      <button class="synbtn danger" id="syncDelOpen"${off}><b>Konto löschen</b></button>`;
  },
  render() {
    // login form only in the login window, name + sign out in the settings, the rest in „Kontoeinstellungen“ (#accBox)
    const login = $('mLogin').classList.contains('open');
    if (login) {
      // keep what was typed when the box is redrawn (e.g. after a wrong password)
      const keep = {}; $('loginBox').querySelectorAll('input').forEach(i => { if (i.id) keep[i.id] = i.value; });
      $('loginTitle').textContent = this.form === 'new' ? 'Konto erstellen' : 'Anmelden';
      $('loginBox').innerHTML = this.html('login');
      for (const id in keep) if ($(id)) $(id).value = keep[id];
    }
    if ($('syncBox')) $('syncBox').innerHTML = this.html('settings');
    if ($('mAccount').classList.contains('open')) {
      if (!this.user && !LS.get('sa_sync', null)) { $('mAccount').classList.remove('open'); this.mode = null; } else {
        // keep what was typed (a sync finishing in the background redraws the box)
        const keep = {}; $('accBox').querySelectorAll('input:not([type=file])').forEach(i => { if (i.id) keep[i.id] = i.value; });
        $('accBox').innerHTML = this.html('account');
        for (const id in keep) if ($(id)) $(id).value = keep[id];
      }
    }
  },
  // re-check the password (Firebase wants a recent sign-in for these changes)
  async reauth(pw) {
    const f = this.fb;
    await f.reauthenticateWithCredential(this.user, f.EmailAuthProvider.credential(this.user.email, pw));
  },
  async changePw(oldPw, newPw) {
    this.err = ''; this.msg = '';
    try { await this.reauth(oldPw); await this.fb.updatePassword(this.user, newPw); await this.saveLogin(newPw); this.mode = null; this.msg = 'Passwort geändert.'; }
    catch (e) { this.err = syncErrText(e); }
    this.render();
  },
  async deleteAccount(pw) {
    this.err = ''; this.msg = '';
    try {
      await this.reauth(pw);
      const f = this.fb, uid = this.user.uid, refs = [];
      for (const c of ['games', 'kv']) (await f.getDocs(f.collection(this.db, 'users', uid, c))).forEach(d => refs.push(d.ref));
      for (let i = 0; i < refs.length; i += 400) { const b = f.writeBatch(this.db); refs.slice(i, i + 400).forEach(r => b.delete(r)); await b.commit(); }
      await Friends.wipe();
      try { const n = syncUserName(this.user) || syncShown(this.user.email || ''), r = f.doc(this.db, 'logins', n), d = await f.getDoc(r); if (d.exists() && d.data().uid === uid) await f.deleteDoc(r); } catch (e) { /* ignore */ }
      await f.deleteUser(this.user);
      localStorage.removeItem('sa_mailpend');
      localStorage.removeItem('sa_sync'); localStorage.removeItem('sa_syncmeta');
      this.user = null; this.mode = null; this.msg = 'Konto gelöscht.';
    } catch (e) { this.err = syncErrText(e); }
    this.render();
  },
};
// profile picture (sa_avatar, square JPEG, synced + in the backup); without one: first letter in a green circle
function avatarHtml(name, px) {
  const img = LS.get('sa_avatar', '');
  const st = `width:${px}px;height:${px}px;font-size:${Math.round(px * 0.44)}px`;
  return img ? `<img class="avatar" src="${img}" style="${st}" alt="">` : `<span class="avatar" style="${st}">${esc((String(name).trim()[0] || '?').toUpperCase())}</span>`;
}
async function loadAvatar(file) {
  try { openCrop(await loadImageFile(file)); } catch (err) { Sync.err = err.message; Sync.render(); }
}
// crop window like the iPhone contacts (wish of the user 17.12.2026): picture large, round frame, move with one finger,
// zoom with two fingers (or the mouse wheel), „Fertig“ top right stores the part inside the circle
function openCrop(im) {
  const v = document.createElement('div'); v.id = 'cropView';
  v.innerHTML = '<div class="crophead"><button id="cropCancel">Abbrechen</button><button id="cropDone">Fertig</button></div><div class="cropstage"><img alt=""><div class="cropring"></div></div>';
  document.body.appendChild(v);
  const stage = v.querySelector('.cropstage'), img = v.querySelector('img'), ring = v.querySelector('.cropring');
  img.src = im.src;
  const W = im.naturalWidth || im.width, H = im.naturalHeight || im.height;
  let D, min, s, tx = 0, ty = 0;
  const layout = () => {
    const r = stage.getBoundingClientRect();
    D = Math.round(Math.min(r.width - 32, r.height - 32, 360));
    ring.style.width = ring.style.height = D + 'px';
    const m = D / Math.min(W, H); if (!min) s = m; else s = Math.max(m, s * m / min); min = m;
    apply();
  };
  const clamp = () => {
    s = Math.min(Math.max(s, min), min * 6);
    const mx = Math.max(0, (W * s - D) / 2), my = Math.max(0, (H * s - D) / 2);
    tx = Math.min(mx, Math.max(-mx, tx)); ty = Math.min(my, Math.max(-my, ty));
  };
  const apply = () => { clamp(); img.style.width = W * s + 'px'; img.style.height = H * s + 'px'; img.style.transform = `translate(-50%,-50%) translate(${tx}px,${ty}px)`; };
  const pts = new Map(); let last = null;
  const state = () => { const p = [...pts.values()]; if (p.length >= 2) { const [a, b] = p; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }; } return p.length ? { x: p[0].x, y: p[0].y, d: 0 } : null; };
  // zoom around a point (screen coordinates): the spot under the fingers stays put
  const zoomAt = (f, x, y) => {
    const r = stage.getBoundingClientRect(), cx = x - (r.left + r.width / 2), cy = y - (r.top + r.height / 2);
    const ns = Math.min(Math.max(s * f, min), min * 6), k = ns / s;
    tx = cx - (cx - tx) * k; ty = cy - (cy - ty) * k; s = ns;
  };
  stage.addEventListener('pointerdown', e => { stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); last = state(); e.preventDefault(); });
  stage.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = state(); if (!now || !last) return;
    tx += now.x - last.x; ty += now.y - last.y;
    if (now.d && last.d) zoomAt(now.d / last.d, now.x, now.y);
    last = now; apply();
  });
  const up = e => { pts.delete(e.pointerId); last = state(); };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', e => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY / 300), e.clientX, e.clientY); apply(); }, { passive: false });
  const close = () => { window.removeEventListener('resize', layout); v.remove(); };
  v.querySelector('#cropCancel').onclick = close;
  v.querySelector('#cropDone').onclick = () => {
    const n = 256, cv = document.createElement('canvas'); cv.width = cv.height = n;
    const size = D / s, sx = W / 2 - tx / s - size / 2, sy = H / 2 - ty / s - size / 2;
    cv.getContext('2d').drawImage(im, sx, sy, size, size, 0, 0, n, n);
    if (!LS.set('sa_avatar', cv.toDataURL('image/jpeg', 0.85))) Sync.err = 'Speichern fehlgeschlagen (zu wenig Speicher).'; else Sync.err = '';
    close(); Sync.render();
  };
  window.addEventListener('resize', layout);
  requestAnimationFrame(layout);
}
function syncErrText(e) {
  const c = (e && e.code) || '';
  const T = {
    'auth/invalid-credential': 'Benutzername/E-Mail oder Passwort stimmt nicht.', 'auth/wrong-password': 'Benutzername/E-Mail oder Passwort stimmt nicht.', 'auth/user-not-found': 'Dazu gibt es noch kein Konto.',
    'auth/invalid-email': 'Ungültige E-Mail-Adresse.', 'zz/bad-mail': 'Ungültige E-Mail-Adresse.', 'zz/no-name': 'Bitte einen Benutzernamen eingeben.',
    'zz/bad-name': 'Benutzername: 2–20 Zeichen, nur Buchstaben (ohne Umlaute), Zahlen und . _ -', 'zz/name-taken': 'Diesen Benutzernamen gibt es schon – bitte einen anderen wählen.',
    'zz/mail-used': 'Diese E-Mail gehört schon zu einem anderen Konto.', 'auth/requires-recent-login': 'Bitte melde dich einmal neu an und versuch es dann nochmal.', 'auth/missing-email': 'Bitte Benutzername oder E-Mail eingeben.', 'auth/missing-password': 'Bitte ein Passwort eingeben.', 'auth/weak-password': 'Das Passwort braucht mindestens 6 Zeichen.',
    'auth/email-already-in-use': 'Diesen Benutzernamen gibt es schon – bitte einen anderen wählen.', 'auth/too-many-requests': 'Zu viele Versuche – bitte kurz warten.',
    'auth/popup-closed-by-user': 'Anmeldung abgebrochen.', 'auth/cancelled-popup-request': 'Anmeldung abgebrochen.', 'auth/popup-blocked': 'Das Anmeldefenster wurde blockiert. Versuch es nochmal oder nimm E-Mail und Passwort.',
    'auth/network-request-failed': 'Keine Verbindung – bitte später nochmal.', 'auth/unauthorized-domain': 'Diese Adresse ist in Firebase noch nicht freigegeben (Authentication → Settings → Authorized domains).',
    'auth/operation-not-allowed': 'Diese Anmeldeart ist in Firebase noch nicht eingeschaltet (Authentication → Sign-in method).',
    'auth/web-storage-unsupported': 'Die Google-Anmeldung klappt hier nicht – bitte E-Mail und Passwort nehmen.',
    'permission-denied': 'Kein Zugriff auf die Datenbank – sind die Firestore-Regeln veröffentlicht?', 'unavailable': 'Keine Verbindung – der Abgleich wird später nachgeholt.',
  };
  return T[c] || (c.startsWith('auth/') ? 'Anmeldung fehlgeschlagen (' + c.slice(5) + ').' : 'Abgleich fehlgeschlagen' + (e && e.message ? ': ' + e.message : '.'));
}
// after data from the account arrived: reload what lives in memory and redraw
function syncApply() {
  const s = LS.get('sa_settings', {});
  for (const k of Object.keys(s)) if (!SYNC_LOCAL_SETTINGS.includes(k)) S[k] = s[k];
  sortGames();
  if (typeof trainFocus !== 'undefined') { try { trainFocus = LS.get('sa_trainfocus', trainFocus); } catch (e) { /* ignore */ } }
  preloadPieces(); applyDisplayPrefs(); applyNotation();
  if (view === 'home') { renderAccList(); renderHomeExtras(); }
  if (game) renderAll();
  if ($('mSettings').classList.contains('open')) renderSettings();
}
function syncTouch(k) { Sync.touchKey(k); }
function syncBoot() { if (LS.get('sa_sync', null)) Sync.load().catch(() => {}); else syncLoginPrompt(); }
function syncClick(e) {
  const b = e.target.closest('button'); if (!b || !b.closest('#syncBox, #loginBox, #accBox')) return;
  const mail = () => ($('syncMail') ? $('syncMail').value.trim() : ''), pw = () => ($('syncPw') ? $('syncPw').value : '');
  if (b.id === 'syncOpen') { openLogin(); return; }
  if (b.id === 'syncAcc') { Sync.mode = null; Sync.err = ''; Sync.msg = ''; $('mAccount').classList.add('open'); Sync.render(); Sync.refreshUser(); return; }
  if (b.id === 'syncBlkOpen') { Sync.mode = 'blocked'; Sync.err = ''; Sync.msg = ''; Sync.render(); return; }
  if (b.dataset.unblk) { Friends.unblock(b.dataset.unblk); return; }
  if (b.id === 'syncNameOpen') { Sync.mode = 'name'; Sync.err = ''; Sync.msg = ''; Sync.render(); return; }
  if (b.id === 'syncNameSave') { Sync.rename($('syncNewName').value, $('syncNamePw').value); return; }
  if (b.id === 'syncPwOpen' || b.id === 'syncDelOpen') { Sync.mode = b.id === 'syncPwOpen' ? 'pw' : 'del'; Sync.err = ''; Sync.msg = ''; Sync.render(); return; }
  if (b.id === 'avEdit') { openAvMenu(); return; }
  if (b.id === 'syncCancel') { Sync.mode = null; Sync.err = ''; Sync.render(); return; }
  if (b.id === 'syncPwSave') { Sync.changePw($('syncOldPw').value, $('syncNewPw').value); return; }
  if (b.id === 'syncDelGo') { if (window.confirm('Konto und alle Daten darin wirklich löschen?')) Sync.deleteAccount($('syncDelPw').value); return; }
  const val = id => ($(id) ? $(id).value : '');
  if (b.id === 'syncToNew' || b.id === 'syncToIn') { Sync.form = b.id === 'syncToNew' ? 'new' : 'in'; Sync.err = ''; Sync.msg = ''; $('loginBox').innerHTML = ''; Sync.render(); return; }
  if (b.id === 'syncMailOpen') { Sync.mode = 'mail'; Sync.err = ''; Sync.msg = ''; Sync.render(); return; }
  if (b.id === 'syncMailSave') { Sync.addMail(val('syncNewMail'), val('syncMailPw')); return; }
  if (b.id === 'syncIn') Sync.signIn(mail(), pw());
  else if (b.id === 'syncNew') Sync.create(val('syncUser'), pw(), val('syncMailOpt'));
  else if (b.id === 'syncReset') Sync.resetPw(mail());
  else if (b.id === 'syncNow') Sync.run(true);
  else if (b.id === 'syncOut') Sync.signOut();
}
$('setList').addEventListener('click', syncClick);
$('loginBox').addEventListener('click', syncClick);
$('accBox').addEventListener('click', syncClick);
$('accBox').addEventListener('change', e => {
  if (e.target.id === 'accCountry') S.country = e.target.value;
  else if (e.target.id === 'accAvVis') S.avVis = e.target.value;
  else return;
  saveSettings(); Friends.publish(true).catch(() => {});
});
// country on the profile card (no flags: those would be emoji)
const COUNTRIES = [['DE', 'Deutschland'], ['AT', 'Österreich'], ['CH', 'Schweiz'], ['LI', 'Liechtenstein'], ['LU', 'Luxemburg'], ['BE', 'Belgien'], ['NL', 'Niederlande'],
  ['FR', 'Frankreich'], ['IT', 'Italien'], ['ES', 'Spanien'], ['PT', 'Portugal'], ['GB', 'Vereinigtes Königreich'], ['IE', 'Irland'], ['DK', 'Dänemark'], ['SE', 'Schweden'],
  ['NO', 'Norwegen'], ['FI', 'Finnland'], ['PL', 'Polen'], ['CZ', 'Tschechien'], ['SK', 'Slowakei'], ['HU', 'Ungarn'], ['SI', 'Slowenien'], ['HR', 'Kroatien'],
  ['BA', 'Bosnien und Herzegowina'], ['RS', 'Serbien'], ['AL', 'Albanien'], ['XK', 'Kosovo'], ['MK', 'Nordmazedonien'], ['GR', 'Griechenland'], ['BG', 'Bulgarien'],
  ['RO', 'Rumänien'], ['UA', 'Ukraine'], ['RU', 'Russland'], ['TR', 'Türkei'], ['SY', 'Syrien'], ['IR', 'Iran'], ['AF', 'Afghanistan'], ['IN', 'Indien'],
  ['UZ', 'Usbekistan'], ['CN', 'China'], ['US', 'USA'], ['CA', 'Kanada'], ['BR', 'Brasilien'], ['AR', 'Argentinien'], ['XX', 'Anderes Land']];
const countryName = k => (COUNTRIES.find(c => c[0] === k) || [])[1] || '';
// small menu for the profile picture, in the style of the other sheets
function openAvMenu() {
  const pic = !!LS.get('sa_avatar', ''), m = document.createElement('div');
  m.className = 'avmenu';
  m.innerHTML = `<div class="avsheet"><label class="synbtn"><b>${pic ? 'Profilbild ändern' : 'Profilbild wählen'}</b><input type="file" accept="image/*" id="avFile" hidden></label>
    ${pic ? '<button class="synbtn danger" id="avDel"><b>Profilbild entfernen</b></button>' : ''}<button class="synbtn avcancel" id="avCancel"><b>Abbrechen</b></button></div>`;
  document.body.appendChild(m);
  const close = () => m.remove();
  m.addEventListener('click', e => {
    if (e.target === m || e.target.closest('#avCancel')) { close(); return; }
    if (e.target.closest('#avDel')) { LS.set('sa_avatar', ''); close(); Sync.render(); }
  });
  m.querySelector('#avFile').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; close(); if (f) loadAvatar(f); });
}
// „Kontoeinstellungen“ lies on top of the settings: closing it must not close the settings too
function closeAccount() { $('mAccount').classList.remove('open'); Sync.mode = null; Sync.err = ''; Sync.msg = ''; Sync.render(); }
$('mAccount').addEventListener('click', e => { if (e.target === $('mAccount') || e.target.closest('#accClose')) { e.stopImmediatePropagation(); closeAccount(); } }, true);
// Start-up login window (wish of the user 16.12.2026): shown while not signed in, until „Ohne Konto weiter“ (or closing it) was chosen
// once on this device (sa_nologin). Signing in later is always possible in the settings.
function syncLoginPrompt() {
  if (LS.get('sa_sync', null) || localStorage.getItem('sa_nologin')) return;
  openLogin(true);
}
// first = automatic window at start-up („Ohne Konto weiter“), otherwise opened from the settings („Abbrechen“)
function openLogin(first) {
  closeModals(); Sync.err = ''; Sync.msg = ''; Sync.form = 'in'; $('loginBox').innerHTML = '';
  Sync.fromSettings = !first;
  $('loginSkip').textContent = first ? 'Ohne Konto weiter' : 'Abbrechen';
  $('loginNote').style.display = first ? '' : 'none';
  openModal('mLogin'); Sync.render();
}
const skipLogin = () => { try { localStorage.setItem('sa_nologin', '1'); } catch (e) { /* ignore */ } $('loginBox').innerHTML = ''; };
$('loginSkip').onclick = () => { skipLogin(); closeModals(); if (Sync.fromSettings) { Sync.fromSettings = false; renderSettings(); openModal('mSettings'); } };
$('mLogin').addEventListener('click', e => { if (e.target === $('mLogin')) skipLogin(); });
document.addEventListener('visibilitychange', () => {
  if (!Sync.user) return;
  if (document.visibilityState === 'hidden') { clearTimeout(Sync.timer); Sync.flush().catch(() => {}); }
  else if (Date.now() - Sync.lastPull > 30000) Sync.run(false);
});
