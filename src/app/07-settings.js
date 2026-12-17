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
$('bCalib').onclick = async () => {
  const analysed = storedGames().filter(g => g.ev).map(g => ({ pgn: g.pgn, strength: g.depth, ev: g.ev, st: g.st || null }));
  const recent = accGames.slice(0, 60).map(g => ({ src: g.src, t: g.t, tc: g.tc, op: g.op, res: g.res, pgn: g.pgn }));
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
// Main list with sub pages (iOS style). `setPage` = 'main' or one of SET_PAGES; the static backup block (.adv in the
// template) is only shown on the "Daten & Speicher" page.
let sndOpen = false, setPage = 'main';
const SET_PAGES = { konto: 'Konto', acc: 'Verknüpfte Konten', ana: 'Analyse', train: 'Training', board: 'Brett & Figuren', sound: 'Ton', data: 'Daten & Speicher', about: 'Über Zugzwang' };
const NOTATIONS = { en: 'Englisch (N, B, R, Q)', de: 'Deutsch (S, L, T, D)', fig: 'Figurensymbole' };
const MOVE_INPUTS = { both: 'Tippen und Ziehen', tap: 'Nur tippen', drag: 'Nur ziehen' };
const ANIM_SPEEDS = { off: 'Aus', slow: 'Langsam', normal: 'Normal', fast: 'Schnell' };
const DEPTHS = { 12: '12', 15: '15', 18: '18', 21: '21', 24: '24' };
const LINES = { 1: '1', 2: '2', 3: '3' };
let accCheck = { cc: '', li: '' }; // result of the account name check: '' | 'ok' | 'bad' | 'wait'
function openSetPage(pg) { setPage = pg; renderSettings(); const sh = $('mSettings').querySelector('.sheet'); if (sh) sh.scrollTop = 0; }
function setRowsMain() {
  const su = Sync.user || LS.get('sa_sync', null);
  const row = (pg, label, val) => `<button class="set setbtn" data-page="${pg}"><label>${label}</label><span class="setval">${esc(val || '')}</span><span class="setarr">›</span></button>`;
  const accs = [S.ccUser, S.liUser].filter(Boolean).join(' · ');
  const theme = S.theme === 'custom' ? 'Eigene Farben' : S.theme === 'image' ? 'Eigenes Bild' : (THEMES[S.theme] || THEMES.green)[2];
  return (su ? row('konto', 'Konto', syncName(Sync.user, su)) : `<button class="set setbtn" id="setLogin"><label>Konto</label><span class="setval">Anmelden</span><span class="setarr">›</span></button>`) +
    row('acc', 'Verknüpfte Konten', accs || 'Keine') +
    `<div class="setgap"></div>` +
    row('ana', 'Analyse', STRENGTH[S.strength].label) +
    row('train', 'Training', '') +
    row('board', 'Brett & Figuren', theme) +
    row('sound', 'Ton', S.sound ? SOUND_SETS[S.soundSet] : 'Aus') +
    `<div class="setgap"></div>` +
    row('data', 'Daten & Speicher', `${gamesCache.length} ${gamesCache.length === 1 ? 'Partie' : 'Partien'}`) +
    row('about', 'Über Zugzwang', '');
}
function renderSettings() {
  const tog = (k, label, sub) => `<div class="set"><label>${label}${sub ? `<small>${sub}</small>` : ''}</label><button class="toggle ${S[k] ? 'on' : ''}" data-tog="${k}"></button></div>`;
  const sel = (k, label, opts, sub, cur = S[k]) => `<div class="set"><label>${label}${sub ? `<small>${sub}</small>` : ''}</label><select data-sel="${k}">${Object.entries(opts).map(([v, l]) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
  const head = t => `<h4 class="seth">${t}</h4>`;
  if (!SET_PAGES[setPage]) setPage = 'main';
  $('setTitle').textContent = setPage === 'main' ? 'Einstellungen' : SET_PAGES[setPage];
  $('setBack').style.display = setPage === 'main' ? 'none' : '';
  $('setAdv').style.display = setPage === 'data' ? '' : 'none';
  let h = '';
  if (setPage === 'main') h = setRowsMain();
  else if (setPage === 'konto') h = `<div id="syncBox">${Sync.html('settings')}</div>`;
  else if (setPage === 'acc') {
    const st = k => accCheck[k] === 'ok' ? '<small class="accok">✓ gefunden</small>' : accCheck[k] === 'bad' ? '<small class="accbad">Konto nicht gefunden</small>' : accCheck[k] === 'wait' ? '<small>wird geprüft …</small>' : '';
    h = `<div class="set"><label>chess.com${st('cc')}</label><input class="setin" id="setCc" placeholder="Benutzername" value="${esc(S.ccUser || '')}" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done"></div>` +
      `<div class="set"><label>Lichess${st('li')}</label><input class="setin" id="setLi" placeholder="Benutzername" value="${esc(S.liUser || '')}" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done"></div>`;
  } else if (setPage === 'ana') {
    h = `<div class="set"><label>Analyse-Stärke<small>Je länger die Analyse rechnet, desto genauer wird sie</small></label><span class="selshow"><span>${STRENGTH[S.strength].label}</span><select data-sel="strength">${Object.entries(STRENGTH).map(([k, v]) => `<option value="${k}" ${S.strength === k ? 'selected' : ''}>${v.label} · ${v.game} pro Partie</option>`).join('')}</select></span></div>` +
      tog('autoAna', 'Neue Partien automatisch analysieren', 'Deine 20 neuesten Partien werden im Hintergrund analysiert, solange der Startbildschirm offen ist.') +
      head('Analysebrett') +
      tog('arrow', 'Pfeil für besten Zug') +
      tog('evalbar', 'Bewertungsleiste') +
      tog('badges', 'Bewertungssymbole auf dem Brett') +
      sel('lines', 'Engine-Linien', LINES) +
      sel('liveDepth', 'Tiefe für eigene Varianten', DEPTHS, '', [12, 15, 18, 21, 24].reduce((a, d) => Math.abs(d - S.liveDepth) < Math.abs(a - S.liveDepth) ? d : a, 18));
  } else if (setPage === 'train') {
    h = tog('trainIntro', 'Partiezüge vor der Aufgabe zeigen') +
      tog('blindReview', 'Blinde Selbsteinschätzung', 'Vor der Auswertung markierst du selbst, wo du Fehler vermutest');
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
      head('Anzeige') +
      tog('coords', 'Koordinaten') +
      tog('lastHl', 'Letzten Zug hervorheben') +
      tog('hints', 'Mögliche Züge anzeigen') +
      sel('animSpeed', 'Animationen', ANIM_SPEEDS, '', S.anim ? S.animSpeed : 'off') +
      sel('notation', 'Notation', NOTATIONS) +
      head('Bedienung') +
      sel('moveInput', 'Zugeingabe', MOVE_INPUTS) +
      tog('autoQueen', 'Immer zur Dame umwandeln');
  } else if (setPage === 'sound') {
    h = tog('sound', 'Zug- und Schlaggeräusche') +
      sel('soundSet', 'Klang', SOUND_SETS) +
      (S.soundSet === 'custom' ? `<button class="set setbtn" id="sndToggle"><label>Eigene Töne</label><span class="setarr"${sndOpen ? ' style="transform:rotate(90deg)"' : ''}>›</span></button>` : '') +
      (S.soundSet === 'custom' && sndOpen ? ['move', 'capture'].map(k => `<div class="set"><label>${k === 'move' ? 'Zug-Ton' : 'Schlag-Ton'}<small>${LS.get('sa_snd_' + k, null) ? '✓ geladen' : 'noch keine Datei'}</small></label><label class="iconbtn">Datei wählen<input type="file" accept="audio/*,.mp3,.ogg,.wav,.m4a" data-sndfile="${k}" hidden></label></div>`).join('') : '') +
      `<div class="hint" id="sndHint"></div>`;
  } else if (setPage === 'data') {
    renderArchiveInfo();
  } else if (setPage === 'about') h = aboutHtml();
  $('setList').innerHTML = h;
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
function aboutHtml() {
  const v = window.SA_VERSION ? `Version ${esc(window.SA_VERSION)}${window.SA_BUILT ? ' · ' + esc(window.SA_BUILT) : ''}` : '';
  const os = [
    ['Stockfish 19', 'Schach-Engine', 'GPLv3'], ['Figuren „Klassisch“', 'Colin M.L. Burnett', 'GPLv2+'], ['Figuren „Chessnut“', 'Alexis Luengas', 'Apache 2.0'],
    ['Figuren „Fantasy“, „Spatial“, „Celtic“', 'Maurizio Monge', 'MIT'], ['Figuren „Firi“', 'James Faure', 'CC BY 4.0'], ['Figuren „Kiwen-suwi“', 'neverRare', 'CC BY 4.0'],
    ['Figuren „Formen“', 'flugsio', 'CC BY-SA 4.0'], ['Eröffnungsnamen', 'lichess-org/chess-openings', 'CC0'], ['Firebase SDK', 'Google, nur mit Konto', 'Apache 2.0'],
  ];
  return `<div class="about"><div class="abname">Zugzwang</div><div class="abver">${v}</div></div>` +
    `<h4 class="seth">Datenschutz</h4><div class="abtxt">Ohne Konto bleiben alle Daten nur auf diesem Gerät. Mit Konto werden Partien, Trainingsfortschritt und Einstellungen in deinem Konto bei Google Firebase (Rechenzentrum in der EU) gespeichert, damit sie auf allen Geräten gleich sind. Nur du hast Zugriff darauf. Partien und Wertungen kommen über die öffentlichen Schnittstellen von chess.com und Lichess.</div>` +
    `<h4 class="seth">Open Source</h4>` + os.map(([n, w, l]) => `<div class="set"><label>${n}<small>${w}</small></label><span class="setval">${l}</span></div>`).join('') +
    `<a class="set setbtn" href="https://github.com/mo73-0/Schach-Analyse" target="_blank" rel="noopener"><label>Quellcode und Lizenzen<small>Zugzwang selbst steht unter GPLv3</small></label><span class="setarr">›</span></a>`;
}
$('setBack').onclick = () => openSetPage('main');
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
  if (setPage === 'acc' && $('mSettings').classList.contains('open')) {
    renderSettings();
    if (res === 'bad') { const i = $(k === 'cc' ? 'setCc' : 'setLi'); if (i) i.value = name; }
  }
}
$('setList').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList.contains('setin')) e.target.blur(); });
$('setList').addEventListener('click', e => {
  if (e.target.closest('#setLogin')) { openLogin(); return; }
  const pg = e.target.closest('[data-page]');
  if (pg) { openSetPage(pg.dataset.page); return; }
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
  if (['coords', 'lastHl'].includes(t.dataset.tog) && setPage === 'board') renderSettings();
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
