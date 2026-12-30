// Backup/restore, update notice, settings dialog.
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py.
// ---------- backup / restore (Einstellungen → Erweitert) ----------
function showAdv(msg) { $('advMsg').textContent = msg; }
// Hand a generated JSON file to the user: share sheet on iPhone, download elsewhere. Returns 'shared' | 'downloaded' | 'aborted'.
async function giveFile(name, json, title) {
  const file = new File([json], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title }); return 'shared'; }
  } catch (e) { if (e.name === 'AbortError') return 'aborted'; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'downloaded';
}
// Archive overview + permanent delete (settings → Daten)
function renderArchiveInfo() {
  const el = $('archInfo');
  if (!el) return;
  const n = gamesCache.length, raw = gamesCache.filter(g => g.ev).length;
  const all = buildTasks(true), open = buildTasks().length;
  let kb = 0; try { kb = Math.round(JSON.stringify(gamesCache).length / 1024); } catch (e) { /* ignore */ }
  el.innerHTML = `${n} ${n === 1 ? 'Partie' : 'Partien'} · ${all.length} Aufgaben · ${kb >= 1024 ? (kb / 1024).toFixed(1).replace('.', ',') + ' MB' : kb + ' KB'}${Store.mode === 'ls' ? '<br>Dieser Browser speichert nur eingeschränkt.' : ''}`;
  $('bWipe').style.display = n ? '' : 'none';
}
$('bWipe').onclick = async () => {
  if (!gamesCache.length || !window.confirm('Das komplette Partie-Archiv endgültig löschen?\n\nAlle Analysen, Statistiken, Trainingsaufgaben und der Trainingsfortschritt gehen verloren' + (Sync.user ? ' – auch in deinem Konto und damit auf allen Geräten' : '') + '. Das lässt sich nicht rückgängig machen.')) return;
  await wipeArchive();
  renderArchiveInfo(); renderGameList(); renderAccList(); renderHomeExtras();
  showAdv('Archiv gelöscht.');
};
$('bBackup').onclick = async () => {
  const data = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('sa_') && !k.startsWith('sa_cch_') && !k.startsWith('sa_sync') && k !== 'sa_games') data[k] = localStorage.getItem(k); }
  const json = JSON.stringify({ app: 'schach-analyse', format: 2, created: new Date().toISOString(), data, archive: gamesCache });
  const name = `zugzwang-sicherung-${new Date().toISOString().slice(0, 10)}.json`;
  const r = await giveFile(name, json, 'Zugzwang Sicherung');
  if (r === 'shared') showAdv('Sicherung erstellt. Lege die Datei z. B. in „Dateien“ oder iCloud ab.');
  else if (r === 'downloaded') showAdv('Sicherung heruntergeladen: ' + name);
};
// Calibration export: analysed games (with our engine data) + the recently played games list (PGNs),
// so the analysis can be compared with chess.com's Game Review offline (see CLAUDE.md, calibration).
// chess.com's own accuracy per game (public API, only there once a Game Review was run) for the calibration export
const calibAcc = new Map(), calibLink = pgn => (/\[Link "([^"]+)"\]/.exec(pgn || '') || [])[1];
let calibJob = null, calibAt = 0;
function calibLoad() {
  if (!S.ccUser || Date.now() - calibAt < 300000) return Promise.resolve();
  return calibJob || (calibJob = (async () => {
    try {
      const oldest = Math.min(...storedGames().filter(g => g.ev).map(g => g.date || Date.now()), Date.now()), st = {};
      for (let k = 0; k < 6 && !st.done; k++) {
        const list = await loadChesscom(S.ccUser, st);
        list.forEach(g => { if (g.ccAcc) calibAcc.set(calibLink(g.pgn), g.ccAcc); });
        if (list.length && Math.min(...list.map(g => g.t)) < oldest) break;
      }
      calibAt = Date.now();
    } catch (e) { /* export works without it */ }
    calibJob = null;
  })());
}
$('bCalib').onclick = async () => {
  // the share sheet needs a fresh tap on iOS, so do not wait long for the network
  await Promise.race([calibLoad(), new Promise(r => setTimeout(r, 2500))]);
  const analysed = storedGames().filter(g => g.ev).map(g => ({ pgn: g.pgn, strength: g.depth, ev: g.ev, st: g.st || null, ccAcc: calibAcc.get(calibLink(g.pgn)) }));
  const recent = accGames.slice(0, 60).map(g => ({ src: g.src, t: g.t, tc: g.tc, op: g.op, res: g.res, pgn: g.pgn, ccAcc: calibAcc.get(calibLink(g.pgn)) }));
  const json = JSON.stringify({ app: 'schach-analyse', kind: 'calibration', version: window.SA_VERSION || '', created: new Date().toISOString(),
    settings: { strength: S.strength }, me: [S.ccUser, S.liUser].filter(Boolean), analysed, recent });
  const r = await giveFile(`zugzwang-kalibrierung-${new Date().toISOString().slice(0, 10)}.json`, json, 'Zugzwang Kalibrierung');
  $('calibMsg').textContent = r === 'aborted' ? '' : `Exportiert: ${analysed.length} analysierte und ${recent.length} zuletzt gespielte Partien.`;
};
$('restoreIn').onchange = e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    let b;
    try { b = JSON.parse(r.result); } catch (err) { showAdv('Diese Datei ist keine gültige Sicherung.'); return; }
    if (!b || b.app !== 'schach-analyse' || !b.data || typeof b.data !== 'object') { showAdv('Diese Datei ist keine Sicherung von Zugzwang.'); return; }
    const keys = Object.keys(b.data).filter(k => k.startsWith('sa_') && !k.startsWith('sa_sync') && typeof b.data[k] === 'string');
    const arch = Array.isArray(b.archive) ? b.archive.filter(g => g && g.id && g.pgn) : null;
    (async () => {
      try {
        for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith('sa_') && !k.startsWith('sa_sync')) localStorage.removeItem(k); }
        // signed in: the restored data counts as new and is merged with the account on the next start
        try { const m = JSON.parse(localStorage.getItem('sa_syncmeta') || 'null'); if (m) { m.full = 0; m.kv = {}; localStorage.setItem('sa_syncmeta', JSON.stringify(m)); } } catch (e) { /* ignore */ }
        // old backups (format 1) carry the games in sa_games – they are migrated into the archive on the next start
        keys.forEach(k => localStorage.setItem(k, b.data[k]));
        if (Store.mode === 'idb') { await Store.clear(); if (arch) for (const g of arch) await Store.put(g); }
        else if (arch) { gamesCache = arch; Store.saveLs(); }
      } catch (err) { showAdv('Wiederherstellen fehlgeschlagen: ' + err.message); return; }
      showAdv('Wiederhergestellt – die App lädt neu …');
      setTimeout(() => location.reload(), 800);
    })();
  };
  r.readAsText(f);
};

// ---------- update notice ----------
async function checkUpdate() {
  if (!window.SA_VERSION) return;
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (j.version && j.version !== window.SA_VERSION) $('updBar').style.display = '';
  } catch (e) { /* offline */ }
}
$('bUpdate').onclick = () => location.reload();
$('verInfo').textContent = window.SA_VERSION ? `Version ${window.SA_VERSION} · ${window.SA_BUILT || ''}` : '';
setTimeout(checkUpdate, 3000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkUpdate(); });
$('fileIn').onchange = e => {
  const f = e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => { $('pgnIn').value = r.result; importText(r.result); };
  r.readAsText(f);
  e.target.value = '';
};
function renderGameList() {
  const list = visibleGames();
  const el = $('glist');
  $('bDelAll').style.display = list.length ? '' : 'none';
  if (!list.length) { el.innerHTML = '<div class="hint">Noch keine Partien analysiert.</div>'; return; }
  el.innerHTML = list.map(g => {
    const h = g.h || {};
    return `<div class="g" data-id="${esc(g.id)}"><div class="nm">${esc(h.White || '?')} – ${esc(h.Black || '?')} <span class="sub">${esc(h.Result || '')}</span><div class="sub">${g.ev ? 'analysiert' : 'nicht fertig analysiert'} ${g.date ? timeAgo(g.date) : ''}</div></div><button class="iconbtn" data-del="${esc(g.id)}" aria-label="Löschen">✕</button></div>`;
  }).join('');
}
$('bDelAll').onclick = () => {
  const list = visibleGames();
  if (!list.length || !window.confirm(`Alle ${list.length} gespeicherten Analysen löschen?\n\nTrainingsaufgaben und Statistik bleiben erhalten.`)) return;
  list.forEach(hideGame);
  renderGameList(); renderAccList(); renderHomeExtras();
};
$('glist').onclick = e => {
  const del = e.target.closest('[data-del]');
  if (del) {
    e.stopPropagation();
    const item = gamesCache.find(g => g.id === del.dataset.del);
    if (item) hideGame(item);
    renderGameList();
    renderAccList(); renderHomeExtras(); // „analysiert“-Markierung, Training und Trends sofort aktualisieren
    return;
  }
  const g = e.target.closest('.g');
  if (!g) return;
  const item = storedGames().find(x => x.id === g.dataset.id);
  if (item) { try { loadGame(C.parsePgn(item.pgn), item.pgn, item); } catch (err) { showErr(err.message); } }
};

// ---------- settings UI ----------
// One scrolling page with sections (SET_SECTIONS); the static backup block (#setAdv in the template) follows at the bottom.
let sndOpen = false;
const SET_SECTIONS = [['konto', 'Konto'], ['acc', 'Verknüpfte Konten'], ['ana', 'Analyse'], ['train', 'Training'], ['board', 'Brett & Figuren'], ['sound', 'Ton']];
const NOTATIONS = { en: 'Englisch (N, B, R, Q)', de: 'Deutsch (S, L, T, D)', fig: 'Figurensymbole' };
const MOVE_INPUTS = { both: 'Tippen und Ziehen', tap: 'Nur tippen', drag: 'Nur ziehen' };
const ANIM_SPEEDS = { off: 'Aus', slow: 'Langsam', normal: 'Normal', fast: 'Schnell' };
const DEPTHS = { 12: '12', 15: '15', 18: '18', 21: '21', 24: '24' };
const LINES = { 1: '1', 2: '2', 3: '3' };
let accCheck = { cc: '', li: '' }; // result of the account name check: '' | 'ok' | 'bad' | 'wait'
// account fields as wide as the name in them (or the placeholder when empty), like the select boxes (wish 17.12.2026)
let fitCanvas = null;
function fitSetIn(el) {
  const cs = getComputedStyle(el), ctx = (fitCanvas || (fitCanvas = document.createElement('canvas'))).getContext('2d');
  ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  if (el.tagName === 'SELECT') { const o = el.options[el.selectedIndex]; el.style.width = Math.ceil(ctx.measureText(o ? o.textContent : '').width + 42) + 'px'; return; }
  el.style.width = Math.ceil(ctx.measureText(el.value || el.placeholder || '').width + 22) + 'px';
}
function renderSettings() {
  const info = sub => sub ? `<button class="infob" data-info="${esc(sub)}" aria-label="Info">i</button>` : '';
  const tog = (k, label, sub) => `<div class="set"><label>${label}${info(sub)}</label><button class="toggle ${S[k] ? 'on' : ''}" data-tog="${k}"></button></div>`;
  const sel = (k, label, opts, sub, cur = S[k]) => `<div class="set"><label>${label}${info(sub)}</label><select data-sel="${k}">${Object.entries(opts).map(([v, l]) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
  const head = t => `<h5 class="setsub">${t}</h5>`;
  const sec = {};
  for (const [setPage] of SET_SECTIONS) {
  let h = '';
  if (setPage === 'konto') h = `<div id="syncBox">${Sync.html('settings')}</div>`;
  else if (setPage === 'acc') {
    const st = k => accCheck[k] === 'ok' ? '<small class="accok">✓ gefunden</small>' : accCheck[k] === 'bad' ? '<small class="accbad">Konto nicht gefunden</small>' : accCheck[k] === 'wait' ? '<small>wird geprüft …</small>' : '';
    h = `<div class="set"><label>chess.com${st('cc')}</label><input class="setin" id="setCc" placeholder="Benutzername" value="${esc(S.ccUser || '')}" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done"></div>` +
      `<div class="set"><label>Lichess${st('li')}</label><input class="setin" id="setLi" placeholder="Benutzername" value="${esc(S.liUser || '')}" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done"></div>`;
  } else if (setPage === 'ana') {
    h = `<div class="set"><label>Analyse-Stärke${info('Je länger die Analyse rechnet, desto genauer wird sie.')}</label><span class="selshow"><span>${STRENGTH[S.strength].label}</span><select data-sel="strength">${Object.entries(STRENGTH).map(([k, v]) => `<option value="${k}" ${S.strength === k ? 'selected' : ''}>${v.label} · ${v.game} pro Partie</option>`).join('')}</select></span></div>` +
      tog('autoAna', 'Neue Partien automatisch analysieren', 'Deine 20 neuesten Partien werden im Hintergrund analysiert, solange der Startbildschirm offen ist.') +
      head('Analysebrett', 1) +
      tog('arrow', 'Pfeil für besten Zug', 'Zeigt auf dem Brett den besten Zug der Engine.') +
      tog('evalbar', 'Bewertungsleiste', 'Zeigt, wer besser steht. Je mehr Weiß, desto besser für Weiß.') +
      tog('badges', 'Bewertungssymbole auf dem Brett', 'Zeigt am gespielten Zug, wie gut er war, z. B. Bester Zug oder Patzer.') +
      sel('lines', 'Engine-Linien', LINES, 'Wie viele der besten Züge unter dem Brett angezeigt werden.') +
      sel('liveDepth', 'Tiefe für eigene Varianten', DEPTHS, 'Wie weit die Engine bei deinen eigenen Zügen vorausrechnet. Höher ist genauer, aber langsamer.', [12, 15, 18, 21, 24].reduce((a, d) => Math.abs(d - S.liveDepth) < Math.abs(a - S.liveDepth) ? d : a, 18));
  } else if (setPage === 'train') {
    h = tog('trainIntro', 'Partiezüge vor der Aufgabe zeigen', 'Vor jeder Aufgabe siehst du den Zug des Gegners und deinen Zug aus der Partie.') +
      tog('trainReply', 'Gegnerantwort bei falschem Zug', 'Nach einem falschen Zug spielt der Gegner kurz seine beste Antwort, damit du siehst, warum der Zug nicht geht.') +
      tog('blindReview', 'Blinde Selbsteinschätzung', 'Vor der Auswertung markierst du selbst, wo du Fehler vermutest.');
  } else if (setPage === 'board') {
    const PK = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'];
    const nCustom = PK.filter(k => customPieces[k]).length;
    const sw = (k, l, d, name, extra = '') => `<button class="sw${S.theme === k ? ' on' : ''}" data-theme="${k}" title="${name}"><span class="swb"${extra}>${[l, d, d, l].map(c => `<i style="background:${c}"></i>`).join('')}</span><span>${name}</span></button>`;
    const setTile = k => {
      const prev = S.pieces; S.pieces = k; const a = pieceUrl('N'), b = pieceUrl('k'); S.pieces = prev;
      return `<button class="pset${S.pieces === k ? ' on' : ''}" data-pieces="${k}"><span class="psimg"><i style="background-image:url('${a}')"></i><i style="background-image:url('${b}')"></i></span><span>${PIECE_SETS[k]}</span></button>`;
    };
    const img = LS.get('sa_board_img', null);
    h = previewBoardHtml() +
      `<div class="setblk"><label>Brett</label><div class="swgrid">${Object.entries(THEMES).map(([k, v]) => sw(k, v[0], v[1], v[2])).join('')}` +
        sw('custom', S.boardLight, S.boardDark, 'Eigene Farben') +
        `<button class="sw${S.theme === 'image' ? ' on' : ''}" data-theme="image"><span class="swb img"${img ? ` style="background-image:url('${img}')"` : ''}>${img ? '' : '<b>+</b>'}</span><span>Eigenes Bild</span></button></div>` +
        (S.theme === 'custom' ? `<div class="setrow"><label>Hell <input type="color" data-col="boardLight" value="${S.boardLight}"></label><label>Dunkel <input type="color" data-col="boardDark" value="${S.boardDark}"></label></div>` : '') +
        (S.theme === 'image' ? `<div class="setrow"><label class="iconbtn">${img ? 'Anderes Bild wählen' : 'Bild wählen'}<input type="file" accept="image/*" data-boardimg hidden></label></div>` : '') +
      `<div class="hint" id="setHint"></div></div>` +
      (S.theme === 'image' ? '' : sel('pattern', 'Muster', PATTERNS)) +
      `<div class="setblk"><label>Figuren</label><div class="psgrid">${Object.keys(PIECE_SETS).map(setTile).join('')}</div>` +
        (S.pieces === 'custom' ? `<div class="setrow"><label class="iconbtn">Bilder wählen<input type="file" accept="image/*,.svg" multiple data-piecefiles hidden></label><small>${nCustom} von 12 · Dateinamen wie wK, bP</small></div><div class="hint" id="pcHint"></div>` : '') +
      `</div>` +
      head('Anzeige', 1) +
      tog('coords', 'Koordinaten', 'Zeigt die Buchstaben und Zahlen am Rand des Bretts.') +
      tog('lastHl', 'Letzten Zug hervorheben', 'Markiert Start- und Zielfeld des letzten Zugs.') +
      tog('hints', 'Mögliche Züge anzeigen', 'Punkte auf den Feldern, auf die die gewählte Figur ziehen kann.') +
      sel('animSpeed', 'Animationen', ANIM_SPEEDS, 'Wie schnell die Figuren beim Durchklicken über das Brett gleiten.', S.anim ? S.animSpeed : 'off') +
      sel('notation', 'Notation', NOTATIONS, 'Wie Züge geschrieben werden, z. B. Nf3, Sf3 oder ♘\uFE0Ef3.') +
      head('Bedienung', 1) +
      sel('moveInput', 'Zugeingabe', MOVE_INPUTS, 'Tippen = Figur und dann Zielfeld antippen, Ziehen = Figur mit dem Finger ziehen.') +
      tog('autoQueen', 'Immer zur Dame umwandeln', 'Bauern werden ohne Nachfrage zur Dame.');
  } else if (setPage === 'sound') {
    h = tog('sound', 'Zug- und Schlaggeräusche') +
      sel('soundSet', 'Klang', SOUND_SETS) +
      (S.soundSet === 'custom' ? `<button class="set setbtn" id="sndToggle"><label>Eigene Töne</label><span class="setarr"${sndOpen ? ' style="transform:rotate(90deg)"' : ''}>›</span></button>` : '') +
      (S.soundSet === 'custom' && sndOpen ? ['move', 'capture'].map(k => `<div class="set"><label>${k === 'move' ? 'Zug-Ton' : 'Schlag-Ton'}<small>${LS.get('sa_snd_' + k, null) ? '✓ geladen' : 'noch keine Datei'}</small></label><label class="iconbtn">Datei wählen<input type="file" accept="audio/*,.mp3,.ogg,.wav,.m4a" data-sndfile="${k}" hidden></label></div>`).join('') : '') +
      `<div class="hint" id="sndHint"></div>`;
  }
  sec[setPage] = h;
  }
  $('setList').innerHTML = SET_SECTIONS.map(([k, t], i) => `<h4 class="seth"${i ? '' : ' style="margin-top:0"'}>${t}</h4>` + sec[k]).join('');
  document.querySelectorAll('#setList .setin, #setList .set > select').forEach(fitSetIn);
}
// small board on "Brett & Figuren" that shows colours, pattern, pieces, coordinates and last move as they are set
function previewBoardHtml() {
  const p = C.parseFen('r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4');
  const boardImg = S.theme === 'image' ? LS.get('sa_board_img', null) : null;
  const [light, dark] = S.theme === 'custom' ? [S.boardLight, S.boardDark] : boardImg ? ['rgba(255,255,255,.9)', 'rgba(0,0,0,.55)'] : (THEMES[S.theme] || THEMES.green);
  let h = '';
  for (let s = 0; s < 64; s++) {
    const r = s >> 3, f = s & 7, isLight = (r + f) % 2 === 0;
    let inner = '';
    if (S.lastHl && (s === 21 || s === 6)) inner += '<div class="hl" style="background:rgba(255,255,51,.5)"></div>';
    if (S.coords) {
      const col = isLight ? dark : light;
      if (f === 0) inner += `<span class="co r" style="color:${col}">${8 - r}</span>`;
      if (r === 7) inner += `<span class="co f" style="color:${col}">${'abcdefgh'[f]}</span>`;
    }
    if (p.b[s]) inner += `<div class="pc" style="background-image:url('${pieceUrl(p.b[s])}')"></div>`;
    h += `<div class="sq ${isLight ? 'l' : 'd'}"${boardImg ? '' : ` style="background-color:${isLight ? light : dark}"`}>${inner}</div>`;
  }
  return `<div class="setprev"><div class="board ${boardImg ? 'img' : 'pat-' + (S.pattern || 'none')}"${boardImg ? ` style="background-image:url('${boardImg}')"` : ''}>${h}</div></div>`;
}
// account names: taken over when the field is left, checked against chess.com / Lichess, then the games are loaded
async function checkAccName(k, name) {
  if (!name) return '';
  try {
    const url = k === 'cc' ? `https://api.chess.com/pub/player/${encodeURIComponent(name.toLowerCase())}` : `https://lichess.org/api/user/${encodeURIComponent(name)}`;
    const r = await fetch(url);
    if (r.status === 404) return 'bad';
    if (!r.ok) return '';
    const j = await r.json();
    return j && (j.username || j.id || j.player_id) && !j.disabled ? 'ok' : 'bad';
  } catch (e) { return ''; }
}
async function saveAccName(k, el) {
  const key = k === 'cc' ? 'ccUser' : 'liUser', name = el.value.trim();
  if (name === (S[key] || '') && accCheck[k] !== 'bad') return;
  accCheck[k] = name ? 'wait' : ''; renderSettings();
  const res = await checkAccName(k, name);
  accCheck[k] = res;
  if (res !== 'bad') {
    S[key] = name; $('ccUser').value = S.ccUser || ''; $('liUser').value = S.liUser || '';
    accGames = []; ratings = null; loadAccountGames(false, true);
  }
  if ($('mSettings').classList.contains('open')) {
    renderSettings();
    if (res === 'bad') { const i = $(k === 'cc' ? 'setCc' : 'setLi'); if (i) i.value = name; }
  }
}
$('setList').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList.contains('setin')) e.target.blur(); });
$('setList').addEventListener('input', e => { if (e.target.classList.contains('setin') || (e.target.tagName === 'SELECT' && !e.target.closest('.selshow'))) fitSetIn(e.target); });
$('setList').addEventListener('click', e => {
  const ib = e.target.closest('.infob');
  const old = $('setList').querySelector('.infopop');
  if (old) { const same = ib && old.previousElementSibling === ib; old.remove(); if (same) return; }
  if (ib) { e.preventDefault(); const pop = document.createElement('div'); pop.className = 'infopop nonot'; pop.textContent = ib.dataset.info; ib.after(pop); const rowW = ib.closest('.set').clientWidth, pw = pop.offsetWidth, c = ib.offsetLeft + ib.offsetWidth / 2;
    let l = c + 26 > pw ? c + 26 - pw : 0; l = Math.max(0, Math.min(l, rowW - pw));
    pop.style.left = l + 'px'; pop.style.setProperty('--ax', Math.round(Math.max(10, Math.min(pw - 22, c - l - 6))) + 'px'); return; }
  if (e.target.closest('#sndToggle')) { sndOpen = !sndOpen; renderSettings(); return; }
  const th = e.target.closest('[data-theme]');
  if (th) { S.theme = th.dataset.theme; saveSettings(); renderSettings(); renderAll(); return; }
  const ps = e.target.closest('[data-pieces]');
  if (ps) { S.pieces = ps.dataset.pieces; saveSettings(); preloadPieces(); renderSettings(); renderAll(); return; }
  const t = e.target.closest('[data-tog]');
  if (!t) return;
  S[t.dataset.tog] = !S[t.dataset.tog]; saveSettings();
  t.classList.toggle('on', S[t.dataset.tog]);
  if (t.dataset.tog === 'autoAna') bgKick();
  if (['coords', 'lastHl'].includes(t.dataset.tog)) { const pv = $('setList').querySelector('.setprev'); if (pv) pv.outerHTML = previewBoardHtml(); }
  applyDisplayPrefs();
  liveCache.clear(); renderAll();
});
$('setList').addEventListener('input', e => {
  const col = e.target.closest('[data-col]');
  if (col) { S[col.dataset.col] = col.value; saveSettings(); renderBoard(); const pv = $('setList').querySelector('.setprev'); if (pv) pv.outerHTML = previewBoardHtml(); }
});
$('setList').addEventListener('change', e => {
  if (e.target.id === 'setCc') { saveAccName('cc', e.target); return; }
  if (e.target.id === 'setLi') { saveAccName('li', e.target); return; }
  const sf = e.target.closest('[data-sndfile]');
  if (sf) {
    const f = sf.files[0];
    if (!f) return;
    const hint = $('sndHint');
    if (f.size > 600000) { hint.textContent = 'Die Datei ist zu groß (max. 600 KB).'; return; }
    const r = new FileReader();
    r.onload = async () => {
      const kind = sf.dataset.sndfile;
      if (!LS.set('sa_snd_' + kind, String(r.result).split(',')[1] || '')) { hint.textContent = 'Speichern fehlgeschlagen.'; return; }
      renderSettings();
      Sound.bufs = null; Sound.unlock();
      if (Sound.building) await Sound.building;
      const was = S.sound; S.sound = true; Sound.play(kind); S.sound = was; // short confirmation
    };
    r.readAsDataURL(f);
    return;
  }
  const bi = e.target.closest('[data-boardimg]');
  if (bi && bi.files[0]) { loadBoardImage(bi.files[0]); return; }
  const pf = e.target.closest('[data-piecefiles]');
  if (pf && pf.files.length) { loadPieceFiles([...pf.files]); return; }
  const s = e.target.closest('[data-sel]');
  if (s) {
    const k = s.dataset.sel;
    if (k === 'animSpeed') { S.anim = s.value !== 'off'; if (S.anim) S.animSpeed = s.value; }
    else if (k === 'lines' || k === 'liveDepth') S[k] = +s.value;
    else S[k] = s.value;
    saveSettings();
    if (k === 'strength') { s.previousElementSibling.textContent = STRENGTH[s.value].label; renderAll(); return; }
    if (k === 'soundSet') {
      Sound.bufs = null; renderSettings();
      Sound.unlock();
      (async () => { if (Sound.building) await Sound.building; const was = S.sound; S.sound = true; Sound.play('move'); setTimeout(() => { Sound.play('capture'); S.sound = was; }, 350); })();
    } else renderSettings();
    if (k === 'notation') applyNotation();
    if (k === 'lines' || k === 'liveDepth') liveCache.clear();
    applyDisplayPrefs();
    renderAll();
  }
});
$('bResetSet').onclick = () => {
  if (!window.confirm('Alle Einstellungen auf den Standard zurücksetzen?\n\nKonto, verknüpfte Konten, Partien und Trainingsfortschritt bleiben erhalten.')) return;
  const keep = { ccUser: S.ccUser, liUser: S.liUser, soundSet: LS.get('sa_snd_move', null) ? S.soundSet : 'wood' };
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, DEFAULTS, keep);
  saveSettings(); preloadPieces(); applyNotation(); applyDisplayPrefs(); Sound.bufs = null;
  liveCache.clear(); renderAll(); showAdv('Einstellungen zurückgesetzt.');
};
// own board image: cropped to a square and stored as JPEG in localStorage
function loadImageFile(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => { res(im); setTimeout(() => URL.revokeObjectURL(url), 1000); };
    im.onerror = () => rej(new Error('Bild konnte nicht gelesen werden.'));
    im.src = url;
  });
}
async function loadBoardImage(file) {
  try {
    const im = await loadImageFile(file), n = 720, s = Math.min(im.width, im.height);
    const cv = document.createElement('canvas'); cv.width = cv.height = n;
    cv.getContext('2d').drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, 0, 0, n, n);
    if (!LS.set('sa_board_img', cv.toDataURL('image/jpeg', 0.85))) throw new Error('Speichern fehlgeschlagen (zu wenig Speicher).');
    S.theme = 'image'; saveSettings(); renderSettings(); renderAll();
  } catch (err) { const h = $('setHint'); if (h) h.textContent = err.message; }
}
// own piece set: file names decide which piece it is (wK.svg, black-knight.png, …)
function pieceKeyFromName(name) {
  const n = name.toLowerCase().replace(/\.[a-z0-9]+$/, '');
  let m = /^([wb])[-_ ]?([kqrbnp])$/.exec(n);
  if (m) return m[1] + m[2].toUpperCase();
  const col = /white|weiss|weiß|^w[-_ ]/.test(n) ? 'w' : /black|schwarz|^b[-_ ]/.test(n) ? 'b' : null;
  const words = { king: 'K', koenig: 'K', könig: 'K', queen: 'Q', dame: 'Q', rook: 'R', turm: 'R', bishop: 'B', laeufer: 'B', läufer: 'B', knight: 'N', springer: 'N', pawn: 'P', bauer: 'P' };
  const w = Object.keys(words).find(k => n.includes(k));
  return col && w ? col + words[w] : null;
}
async function loadPieceFiles(files) {
  const hint = $('pcHint'), next = Object.assign({}, customPieces), skipped = [];
  for (const f of files) {
    const key = pieceKeyFromName(f.name);
    if (!key) { skipped.push(f.name); continue; }
    try {
      if (/svg/.test(f.type) || /\.svg$/i.test(f.name)) {
        if (f.size > 150000) { skipped.push(f.name); continue; }
        next[key] = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
      } else {
        const im = await loadImageFile(f), cv = document.createElement('canvas'); cv.width = cv.height = 160;
        const sc = Math.min(160 / im.width, 160 / im.height), w = im.width * sc, h = im.height * sc;
        cv.getContext('2d').drawImage(im, (160 - w) / 2, (160 - h) / 2, w, h);
        next[key] = cv.toDataURL('image/png');
      }
    } catch (e) { skipped.push(f.name); }
  }
  if (!LS.set('sa_pieces_custom', next)) { if (hint) hint.textContent = 'Speichern fehlgeschlagen (zu wenig Speicher).'; return; }
  customPieces = next;
  renderSettings(); renderAll();
  const h2 = $('pcHint');
  if (h2 && skipped.length) h2.textContent = `Nicht erkannt: ${skipped.join(', ')}`;
}
$('bCancelAna').onclick = () => { analysisToken++; cancelAll('full'); analyzing = false; showOverlay(false); renderAll(); };
