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
  el.innerHTML = `<b>Partie-Archiv:</b> ${n} ${n === 1 ? 'Partie' : 'Partien'} (davon ${raw} mit vollständigen Engine-Daten), ${all.length} Trainingsaufgaben (${open} offen), ca. ${kb >= 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb + ' KB'}.<br>Löschen in „Gespeicherte Analysen“ entfernt nur die Engine-Daten; Statistik und Aufgaben bleiben hier erhalten.${Store.mode === 'ls' ? '<br>Hinweis: Dieser Browser speichert eingeschränkt (kein IndexedDB).' : ''}`;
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
$('verInfo').textContent = window.SA_VERSION ? `Version ${window.SA_VERSION} · ${window.SA_BUILT || ''}` : '';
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
function renderSettings() {
  const tog = (k, label, sub) => `<div class="set"><label>${label}${sub ? `<small>${sub}</small>` : ''}</label><button class="toggle ${S[k] ? 'on' : ''}" data-tog="${k}"></button></div>`;
  const rng = (k, label, min, max, sub) => `<div class="set"><label>${label}: <span id="v_${k}">${S[k]}</span>${sub ? `<small>${sub}</small>` : ''}</label><input type="range" min="${min}" max="${max}" value="${S[k]}" data-rng="${k}"></div>`;
  const PK = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'];
  const nCustom = PK.filter(k => customPieces[k]).length;
  const sw = (k, l, d, name, extra = '') => `<button class="sw${S.theme === k ? ' on' : ''}" data-theme="${k}" title="${name}"><span class="swb"${extra}>${[l, d, d, l].map(c => `<i style="background:${c}"></i>`).join('')}</span><span>${name}</span></button>`;
  const setTile = k => {
    const prev = S.pieces; S.pieces = k; const a = pieceUrl('N'), b = pieceUrl('k'); S.pieces = prev;
    return `<button class="pset${S.pieces === k ? ' on' : ''}" data-pieces="${k}"><span class="psimg"><i style="background-image:url('${a}')"></i><i style="background-image:url('${b}')"></i></span><span>${PIECE_SETS[k]}</span></button>`;
  };
  const img = LS.get('sa_board_img', null);
  $('setList').innerHTML =
    `<h4 class="seth" style="margin-top:0">Konto</h4><div id="syncBox">${Sync.html('settings')}</div>` +
    `<h4 class="seth">chess.com &amp; Lichess</h4><div class="acc"><input id="setCc" placeholder="chess.com-Name" value="${esc(S.ccUser || '')}" autocapitalize="off" autocorrect="off" spellcheck="false"><input id="setLi" placeholder="Lichess-Name" value="${esc(S.liUser || '')}" autocapitalize="off" autocorrect="off" spellcheck="false"></div>` +
    `<button class="iconbtn" id="setAccSave" style="width:100%;margin:6px 0 4px">Speichern &amp; Partien laden</button>` +
    `<h4 class="seth">Analyse</h4>` +
    `<div class="set"><label>Analyse-Stärke<small>Schnell ≈ 0,25 s, Standard ≈ 0,6 s, Gründlich ≈ 1,5 s pro Stellung</small></label><select data-sel="strength">${Object.entries(STRENGTH).map(([k, v]) => `<option value="${k}" ${S.strength === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></div>` +
    tog('autoAna', 'Neue Partien automatisch analysieren', 'Deine 20 neuesten Partien werden im Hintergrund analysiert, solange der Startbildschirm offen ist. Braucht etwas Akku.') +
    rng('liveDepth', 'Tiefe für eigene Varianten', 10, 24, 'Nur wenn du selbst Züge auf dem Brett ausprobierst') +
    rng('lines', 'Engine-Linien', 1, 3) +
    tog('blindReview', 'Blinde Selbsteinschätzung', 'Vor der Auswertung markierst du selbst, wo du Fehler vermutest – die App misst, wie gut du sie erkennst') +
    `<h4 class="seth">Aussehen</h4>` +
    `<div class="setblk"><label>Brett</label><div class="swgrid">${Object.entries(THEMES).map(([k, v]) => sw(k, v[0], v[1], v[2])).join('')}` +
      sw('custom', S.boardLight, S.boardDark, 'Eigene Farben') +
      `<button class="sw${S.theme === 'image' ? ' on' : ''}" data-theme="image"><span class="swb img"${img ? ` style="background-image:url('${img}')"` : ''}>${img ? '' : '<b>+</b>'}</span><span>Eigenes Bild</span></button></div>` +
      (S.theme === 'custom' ? `<div class="setrow"><label>Hell <input type="color" data-col="boardLight" value="${S.boardLight}"></label><label>Dunkel <input type="color" data-col="boardDark" value="${S.boardDark}"></label></div>` : '') +
      (S.theme === 'image' ? `<div class="setrow"><label class="iconbtn">${img ? 'Anderes Bild wählen' : 'Bild wählen'}<input type="file" accept="image/*" data-boardimg hidden></label><small>Ein Foto oder Bild eines Bretts (wird quadratisch zugeschnitten)</small></div>` : '') +
    `<div class="hint" id="setHint"></div></div>` +
    (S.theme === 'image' ? '' : `<div class="set"><label>Muster</label><select data-sel="pattern">${Object.entries(PATTERNS).map(([k, v]) => `<option value="${k}" ${S.pattern === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>`) +
    `<div class="setblk"><label>Figuren</label><div class="psgrid">${Object.keys(PIECE_SETS).map(setTile).join('')}</div>` +
      (S.pieces === 'custom' ? `<div class="setrow"><label class="iconbtn">Bilder wählen<input type="file" accept="image/*,.svg" multiple data-piecefiles hidden></label><small>${nCustom}/12 geladen. Dateinamen wie wK, wQ … bP (oder „white-king“, „black-pawn“), SVG oder PNG.</small></div><div class="hint" id="pcHint"></div>` : '') +
    `</div>` +
    `<h4 class="seth">Ton</h4>` +
    tog('sound', 'Ton', 'Zug- und Schlaggeräusche') +
    `<div class="set"><label>Klang<small>Eingebaute Klänge sind selbst erzeugt</small></label><select data-sel="soundSet">${Object.entries(SOUND_SETS).map(([k, v]) => `<option value="${k}" ${S.soundSet === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>` +
    (S.soundSet === 'custom' ? ['move', 'capture'].map(k => `<div class="set"><label>${k === 'move' ? 'Zug-Ton' : 'Schlag-Ton'}<small>${LS.get('sa_snd_' + k, null) ? '✓ geladen' : 'noch keine Datei'}</small></label><label class="iconbtn">Datei wählen<input type="file" accept="audio/*,.mp3,.ogg,.wav,.m4a" data-sndfile="${k}" hidden></label></div>`).join('') : '') +
    `<div class="hint" id="sndHint"></div>` +
    `<h4 class="seth">Brett & Anzeige</h4>` +
    tog('anim', 'Animationen', 'Figuren gleiten beim Durchklicken') +
    tog('arrow', 'Pfeil für besten Zug') +
    tog('evalbar', 'Bewertungsleiste') +
    tog('badges', 'Bewertungssymbole auf dem Brett') +
    tog('coords', 'Koordinaten');
}
$('setList').addEventListener('click', e => {
  if (e.target.closest('#setAccSave')) {
    $('ccUser').value = $('setCc').value; $('liUser').value = $('setLi').value;
    accGames = []; closeModals(); loadAccountGames(false, true); return;
  }
  const th = e.target.closest('[data-theme]');
  if (th) { S.theme = th.dataset.theme; saveSettings(); renderSettings(); renderAll(); return; }
  const ps = e.target.closest('[data-pieces]');
  if (ps) { S.pieces = ps.dataset.pieces; saveSettings(); preloadPieces(); renderSettings(); renderAll(); return; }
  const t = e.target.closest('[data-tog]');
  if (!t) return;
  S[t.dataset.tog] = !S[t.dataset.tog]; saveSettings();
  t.classList.toggle('on', S[t.dataset.tog]);
  if (t.dataset.tog === 'autoAna') bgKick();
  liveCache.clear(); renderAll();
});
$('setList').addEventListener('input', e => {
  const col = e.target.closest('[data-col]');
  if (col) { S[col.dataset.col] = col.value; saveSettings(); renderBoard(); return; }
  const r = e.target.closest('[data-rng]');
  if (r) { S[r.dataset.rng] = +r.value; $('v_' + r.dataset.rng).textContent = r.value; saveSettings(); }
});
$('setList').addEventListener('change', e => {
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
    S[s.dataset.sel] = s.value; saveSettings();
    if (s.dataset.sel === 'soundSet') {
      Sound.bufs = null; renderSettings();
      Sound.unlock();
      (async () => { if (Sound.building) await Sound.building; const was = S.sound; S.sound = true; Sound.play('move'); setTimeout(() => { Sound.play('capture'); S.sound = was; }, 350); })();
    } else renderSettings();
    renderAll();
  }
  if (e.target.closest('[data-rng]')) { liveCache.clear(); if (game) renderBoardAndInfo(); }
});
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
