// Chess clock (classic) and the switched-off voice mode (Dict, needs src/voice.js; VOICE_CLOCK in build.py).
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py.
// ---------- chess clock (for over-the-board games) ----------
// Two modes: "classic" (two big halves, tap after your move) and "voice" (moves are spoken, the clock switches by itself,
// a board in the middle shows the game; at the end the game is analysed).
const CLOCK_PRESETS = [[1, 0, 'Bullet'], [2, 1, 'Bullet'], [3, 0, 'Blitz'], [3, 2, 'Blitz'], [5, 0, 'Blitz'], [5, 3, 'Blitz'],
  [10, 0, 'Schnell'], [10, 5, 'Schnell'], [15, 10, 'Schnell'], [30, 0, 'Klassisch'], [60, 0, 'Klassisch'], [90, 30, 'Klassisch']];
const clkPages = ['clkMode', 'clkSetup', 'clkPlay', 'clkVoice'];
// Voice input is switched off for now (VOICE_CLOCK in build.py); then the clock opens directly as classic clock.
const VOICE_CLOCK = !!window.SA_VOICE_CLOCK && typeof Voice !== 'undefined';
function clkPage(id) { clkPages.forEach(p => { $(p).style.display = p === id ? '' : 'none'; }); }
const Clock = {
  mode: 'classic', otb: null, tc: null, left: { w: 0, b: 0 }, moves: { w: 0, b: 0 }, turn: null, running: false, last: 0, timer: null, flag: null, lock: null, sound: true,
  open() {
    Dict.stop(); this.stop(); this.turn = null; this.flag = null;
    $('dRes').style.display = 'none';
    if (VOICE_CLOCK) clkPage('clkMode'); else this.setup('classic');
    $('clkBack').style.display = VOICE_CLOCK ? '' : 'none';
    $('clockView').classList.add('open');
  },
  setup(mode) {
    this.mode = mode;
    const tc = S.clockTC || [5, 0];
    $('clkMin').value = tc[0]; $('clkInc').value = tc[1];
    const nm = S.clockNames || [S.ccUser || S.liUser || '', ''];
    $('clkWName').value = nm[0] || ''; $('clkBName').value = nm[1] || '';
    const v = mode === 'voice';
    $('clkSetTitle').textContent = v ? 'Uhr mit Spracheingabe' : VOICE_CLOCK ? 'Klassische Uhr' : 'Schachuhr';
    $('clkNames').style.display = v ? '' : 'none';
    $('vTestBox').style.display = v ? '' : 'none';
    $('clkHint').textContent = v
      ? 'Leg das Handy zwischen euch, Weiß unten. Nach jedem Zug den Zug ansagen, z. B. „Springer f3“ – die Uhr wechselt von selbst. Versteht die App etwas nicht, fragt sie nach.'
      : 'Leg das Handy zwischen euch. Wer am Zug war, tippt nach seinem Zug auf seine Hälfte. Schwarz tippt zuerst, damit die Uhr von Weiß startet.';
    this.renderPresets();
    clkPage('clkSetup');
  },
  close() { this.stop(); this.releaseLock(); Dict.stop(); try { speechSynthesis.cancel(); } catch (e) { /* ignore */ } $('clockView').classList.remove('open'); },
  renderPresets() {
    const m = +$('clkMin').value, i = +$('clkInc').value;
    $('clkPresets').innerHTML = CLOCK_PRESETS.map(([a, b, n]) => `<button class="clkpre${a === m && b === i ? ' on' : ''}" data-tc="${a},${b}">${a} + ${b}<small>${n}</small></button>`).join('');
  },
  start() {
    const m = Math.max(0, Math.min(180, +$('clkMin').value || 0)), inc = Math.max(0, Math.min(60, +$('clkInc').value || 0));
    if (!m && !inc) return;
    S.clockTC = [m, inc];
    if (this.mode === 'voice') S.clockNames = [$('clkWName').value.trim(), $('clkBName').value.trim()];
    saveSettings();
    this.tc = { ms: m * 60000 || 10000, inc: inc * 1000 };
    this.left = { w: this.tc.ms, b: this.tc.ms }; this.moves = { w: 0, b: 0 };
    this.turn = null; this.running = false; this.flag = null;
    $('clkPause').textContent = 'Pause'; $('vPause').textContent = 'Pause';
    if (this.mode === 'voice') { this.sound = false; Dict.prepare(); clkPage('clkVoice'); } // iOS: sound playback can block the microphone
    else { this.sound = true; clkPage('clkPlay'); }
    this.requestLock();
    this.render();
    Otb.renderRes();
  },
  // classic: tap on a half = that player finished his move
  press(side) {
    if (this.flag) return;
    if (this.turn && this.turn !== side) return;
    if (!this.turn) { this.turn = side === 'b' ? 'w' : 'b'; this.go(); this.click(); this.render(); return; }
    if (!this.running) return;
    this.moved(side);
    this.click();
  },
  // a move of `side` was made (tap or voice): add increment, switch
  moved(side) {
    this.tick();
    if (this.flag) return;
    this.left[side] += this.tc.inc; this.moves[side]++;
    this.turn = side === 'w' ? 'b' : 'w';
    this.render();
  },
  go() { this.running = true; this.last = performance.now(); clearInterval(this.timer); this.timer = setInterval(() => { this.tick(); this.render(); }, 100); },
  stop() { this.tick(); this.running = false; clearInterval(this.timer); this.timer = null; },
  tick() {
    if (!this.running || !this.turn) return;
    const now = performance.now();
    this.left[this.turn] -= now - this.last; this.last = now;
    if (this.left[this.turn] <= 0) {
      this.left[this.turn] = 0; this.flag = this.turn; this.running = false; clearInterval(this.timer);
      if (this.mode === 'voice') Dict.onFlag(this.flag);
      else if (this.sound) { Sound.play('capture'); setTimeout(() => Sound.play('capture'), 250); }
    }
  },
  pause() {
    if (this.flag || !this.turn) return;
    if (this.running) this.stop(); else this.go();
    const t = this.running ? 'Pause' : 'Weiter';
    $('clkPause').textContent = t; $('vPause').textContent = t;
    if (this.mode === 'voice') { if (this.running) Dict.listen(); else Dict.pauseListen(); }
    this.render();
  },
  click() { if (this.sound && S.sound) Sound.play('move'); },
  fmt(ms) {
    if (ms < 10000) return (Math.floor(ms / 100) / 10).toFixed(1);
    const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    return h ? `${h}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`;
  },
  render() {
    const voice = this.mode === 'voice';
    const nm = S.clockNames || ['', ''];
    for (const side of ['w', 'b']) {
      const el = voice ? $(side === 'w' ? 'vW' : 'vB') : $(side === 'w' ? 'clkW' : 'clkB'), ms = this.left[side];
      const col = side === 'w' ? 'Weiß' : 'Schwarz', pn = !voice && this.otb ? Otb.name(this.otb[side]) : '';
      const who = voice ? ((side === 'w' ? nm[0] : nm[1]) || col) : pn ? `${pn} · ${col}` : col;
      el.querySelector('.clkt').textContent = this.fmt(ms);
      el.querySelector('.clkm').textContent = this.flag === side ? 'Zeit abgelaufen'
        : !this.turn ? (voice ? who : side === 'b' ? `${who} – tippen zum Start` : who)
          : `${who} · ${this.moves[side]} ${this.moves[side] === 1 ? 'Zug' : 'Züge'}${this.turn === side && !this.running && !this.flag ? ' · Pause' : ''}`;
      const base = voice ? 'vclk ' : 'clkside ';
      el.className = base + (side === 'b' ? 'top' : 'bottom') + (this.flag === side ? ' flag' : this.turn === side && this.running ? ' run' : ' wait') + (ms < 20000 ? ' low' : '');
    }
    $('clkSound').textContent = this.sound ? 'Ton an' : 'Ton aus';
    if (!voice && this.otb) Otb.syncRes();
  },
  // keep the screen on while the clock is in use (iOS 16.4+)
  async requestLock() { try { if ('wakeLock' in navigator) this.lock = await navigator.wakeLock.request('screen'); } catch (e) { /* ignore */ } },
  releaseLock() { try { if (this.lock) this.lock.release(); } catch (e) { /* ignore */ } this.lock = null; },
};

// ---------- voice mode: spoken moves, spoken questions ----------
const PIECE_DE = { p: 'Bauer', n: 'Springer', b: 'Läufer', r: 'Turm', q: 'Dame', k: 'König' };
const sqName = C.sqName;
const sqSpeak = s => 'abcdefgh'[s & 7].toUpperCase() + ' ' + (8 - (s >> 3));
const Dict = {
  on: false, rec: null, pos: null, moves: [], sel: null, opts: [], err: null, msg: '', speaking: false, started: false, lastAsk: 0,
  prepare() {
    this.stop();
    this.pos = C.parseFen(C.START); this.moves = []; this.sel = null; this.opts = []; this.started = false;
    this.msg = 'Tippe auf „Start“, wenn Weiß beginnt.';
    $('vStart').style.display = '';
    this.render();
  },
  begin() { // user tap: starts White's clock, unlocks speech output on iOS
    $('vStart').style.display = 'none';
    this.started = true; this.on = true;
    Clock.turn = 'w'; Clock.go(); Clock.render();
    this.msg = 'Sag den Zug an, z. B. „e4“ oder „Springer f3“.';
    this.render();
    this.say('Los gehts');
  },
  stop() { this.on = false; this.pauseListen(); },
  pauseListen() { const r = this.rec; this.rec = null; try { if (r) r.abort(); } catch (e) { /* ignore */ } },
  listen() {
    if (!this.on || this.rec || this.speaking || !Clock.running) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { this.msg = '✗ Spracherkennung nicht verfügbar – Züge auf dem Brett antippen.'; this.renderStat(); return; }
    const rec = new SR();
    rec.lang = 'de-DE'; rec.interimResults = true; rec.continuous = true; rec.maxAlternatives = 5;
    rec.onresult = e => {
      if (this.speaking) return;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) this.heard([...r].map(a => a.transcript));
        else { this.msg = `„${esc(r[0].transcript)}“ …`; this.renderStat(); }
      }
    };
    rec.onerror = e => {
      this.err = e.error;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        this.on = false; this.msg = '✗ Mikrofon/Spracherkennung nicht erlaubt – Züge auf dem Brett antippen.'; this.renderStat();
      }
    };
    rec.onend = () => {
      if (this.rec === rec) this.rec = null;
      if (this.on && !this.speaking) setTimeout(() => this.listen(), this.err && this.err !== 'no-speech' ? 600 : 80); // keep listening
      this.err = null;
    };
    this.rec = rec;
    try { rec.start(); } catch (e) { this.rec = null; }
  },
  // speak a short sentence; the microphone pauses meanwhile so the app doesn't hear itself
  say(text) {
    const synth = window.speechSynthesis;
    if (!synth || !window.SpeechSynthesisUtterance) { this.listen(); return; }
    this.speaking = true; this.pauseListen();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'de-DE'; u.rate = 1.1;
    const v = synth.getVoices().find(x => /^de/i.test(x.lang));
    if (v) u.voice = v;
    const done = () => { if (!this.speaking) return; this.speaking = false; setTimeout(() => this.listen(), 150); };
    u.onend = done; u.onerror = done;
    setTimeout(done, 4000); // safety net if onend never fires
    try { synth.cancel(); synth.speak(u); } catch (e) { done(); }
  },
  // does the text look like an attempt at a move? (other chatter is ignored silently)
  chessy(t) { return /[a-h]\s?[1-8]|springer|l(ä|ae|e)ufer|turm|dame|k(ö|oe|o)nig|bauer|rochade|schl(ä|ae)gt|nimmt|zur(ü|ue)ck|eins|zwei|drei|vier|fünf|sechs|sieben|acht/i.test(t); },
  heard(alts) {
    if (!this.started || Clock.flag) return;
    if (this.opts.length) { // answer to "von welchem Feld?"
      const k = this.pickFrom(alts);
      if (k != null) { this.apply(this.opts[k]); return; }
    }
    let ambiguous = null, wasChessy = false, parsedTo = false;
    for (const a of alts) {
      const res = Voice.match(a, this.pos);
      if (res.undo) { this.undo(); return; }
      if (res.moves.length === 1) { this.apply(res.moves[0]); return; }
      if (res.moves.length > 1 && !ambiguous) ambiguous = res.moves;
      if (this.chessy(a)) wasChessy = true;
      if (res.parsed && (res.parsed.to || res.parsed.castle)) parsedTo = true;
    }
    if (ambiguous) { this.ask(ambiguous); return; }
    this.msg = `✗ „${esc(alts[0])}“ – ${parsedTo ? 'dieser Zug geht nicht' : 'nicht verstanden'}`;
    this.renderStat();
    if (wasChessy && Date.now() - this.lastAsk > 1500) { this.lastAsk = Date.now(); this.say(parsedTo ? 'Der Zug geht nicht. Nochmal bitte.' : 'Nochmal bitte.'); }
  },
  ask(opts) {
    this.opts = opts;
    const pc = PIECE_DE[opts[0].piece.toLowerCase()];
    const from = opts.map(m => sqSpeak(m.from));
    this.msg = `Welcher ${esc(pc)}? Von ${opts.map(m => sqName(m.from)).join(' oder ')}?`;
    this.render();
    this.lastAsk = Date.now();
    this.say(`${pc} von ${from.slice(0, -1).join(', ')} oder ${from[from.length - 1]}?`);
  },
  // "b1", "b", "von f drei", "eins" → which of the ambiguous moves
  pickFrom(alts) {
    for (const a of alts) {
      const toks = Voice.normalise(a);
      const sq = toks.find(t => this.opts.some(m => sqName(m.from) === t));
      if (sq) return this.opts.findIndex(m => sqName(m.from) === sq);
      const LET = { a: 'a', ah: 'a', be: 'b', b: 'b', ce: 'c', c: 'c', ze: 'c', de: 'd', d: 'd', die: 'd', e: 'e', eh: 'e', ef: 'f', f: 'f', ge: 'g', g: 'g', ha: 'h', h: 'h' };
      for (const t of toks) {
        const f = LET[t] || (/^[1-8]$/.test(t) ? t : null);
        if (!f) continue;
        const hits = this.opts.map((m, i) => [m, i]).filter(([m]) => sqName(m.from)[0] === f || sqName(m.from)[1] === f);
        if (hits.length === 1) return hits[0][1];
      }
      const res = Voice.match(a, this.pos); // full move said again ("Springer b d2")
      if (res.moves.length === 1) { const i = this.opts.findIndex(m => C.uci(m) === C.uci(res.moves[0])); if (i >= 0) return i; }
    }
    return null;
  },
  apply(m) {
    const side = this.pos.turn, san = C.san(this.pos, m), n = this.pos.full;
    this.moves.push({ uci: C.uci(m), san, from: m.from, to: m.to });
    this.pos = C.make(this.pos, m); this.sel = null; this.opts = [];
    this.msg = `✓ <b>${n}${side === 'w' ? '.' : '…'} ${esc(san)}</b>`;
    if (this.started && Clock.turn === side && !Clock.flag) Clock.moved(side); // clock switches by itself
    const st = C.status(this.pos);
    this.render();
    if (st === 'mate' || st === 'stalemate') {
      Clock.stop(); this.stop();
      this.msg += st === 'mate' ? ' – Schachmatt!' : ' – Patt.';
      this.renderStat();
      this.say(st === 'mate' ? 'Schachmatt.' : 'Patt.');
      setTimeout(() => openResult(), 900);
    }
  },
  undo() {
    if (!this.moves.length) return;
    const last = this.moves.pop();
    let p = C.parseFen(C.START);
    for (const mv of this.moves) p = C.make(p, C.legal(p).find(x => C.uci(x) === mv.uci));
    this.pos = p; this.sel = null; this.opts = [];
    if (this.started && !Clock.flag) { // give the move back to the player who made it
      const side = p.turn;
      Clock.tick(); Clock.moves[side] = Math.max(0, Clock.moves[side] - 1); Clock.left[side] = Math.max(0, Clock.left[side] - Clock.tc.inc);
      Clock.turn = side; Clock.render();
    }
    this.msg = `↶ ${esc(last.san)} zurückgenommen`;
    this.render();
    this.say('Zurückgenommen.');
  },
  onFlag(side) {
    this.stop();
    this.msg = `Zeit abgelaufen: ${side === 'w' ? 'Weiß' : 'Schwarz'}`; this.renderStat();
    this.say('Zeit abgelaufen.');
    setTimeout(() => openResult(), 900);
  },
  tap(s) {
    if (!this.started) return;
    const legal = C.legal(this.pos);
    if (this.sel != null) {
      const m = legal.filter(x => x.from === this.sel && x.to === s);
      if (m.length) { this.apply(m.find(x => !x.promo || x.promo === 'q') || m[0]); return; }
    }
    this.sel = legal.some(x => x.from === s) ? s : null;
    this.render();
  },
  pgn(result) {
    const d = new Date(), date = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
    const [w, b] = S.clockNames || ['', ''];
    const tc = Clock.tc ? `${Math.round(Clock.tc.ms / 1000)}+${Math.round(Clock.tc.inc / 1000)}` : '-';
    let body = '';
    this.moves.forEach((m, i) => { body += (i % 2 === 0 ? `${i / 2 + 1}. ` : '') + m.san + ' '; });
    return `[Event "Partie am Brett"]\n[Site "Zugzwang"]\n[Date "${date}"]\n[White "${w || 'Weiß'}"]\n[Black "${b || 'Schwarz'}"]\n[Result "${result}"]\n[TimeControl "${tc}"]\n\n${body}${result}\n`;
  },
  renderStat() { $('dStat').innerHTML = this.msg; },
  render() {
    if (!this.pos) return;
    const last = this.moves[this.moves.length - 1];
    const boardImg = S.theme === 'image' ? LS.get('sa_board_img', null) : null;
    const [l, dk] = S.theme === 'custom' ? [S.boardLight, S.boardDark] : (THEMES[S.theme] || THEMES.green);
    let h = '';
    for (let s = 0; s < 64; s++) {
      const r = s >> 3, f = s & 7, light = (r + f) % 2 === 0, pc = this.pos.b[s];
      h += `<div data-ds="${s}" class="sq ${light ? 'l' : 'd'}${s === this.sel ? ' sel' : ''}${last && (s === last.from || s === last.to) ? ' lm' : ''}"${boardImg ? '' : ` style="background-color:${light ? l : dk}"`}>${f === 0 ? `<span class="co r"${boardImg ? '' : ` style="color:${light ? dk : l}"`}>${8 - r}</span>` : ''}${r === 7 ? `<span class="co f"${boardImg ? '' : ` style="color:${light ? dk : l}"`}>${'abcdefgh'[f]}</span>` : ''}${pc ? `<div class="pc" style="background-image:url('${pieceUrl(pc)}')"></div>` : ''}</div>`;
    }
    const bd = $('dBoard');
    bd.innerHTML = h;
    bd.className = 'board vboard' + (boardImg ? ' img' : ' pat-' + (S.pattern || 'none'));
    bd.style.backgroundImage = boardImg ? `url('${boardImg}')` : '';
    this.renderStat();
    $('dOpts').innerHTML = this.opts.map((m, i) => `<button class="iconbtn" data-dopt="${i}">${esc(sqName(m.from))} → ${esc(sqName(m.to))}</button>`).join('');
    $('dUndo').disabled = !this.moves.length;
  },
};
function openResult() {
  const st = C.status(Dict.pos);
  document.querySelectorAll('#dRes [data-res]').forEach(b => b.classList.remove('primary'));
  const guess = st === 'mate' ? (Dict.pos.turn === 'w' ? '0-1' : '1-0') : st === 'stalemate' ? '1/2-1/2' : Clock.flag ? (Clock.flag === 'w' ? '0-1' : '1-0') : null;
  if (guess) document.querySelector(`#dRes [data-res="${guess}"]`).classList.add('primary');
  $('dRes').style.display = '';
}
function confirmClock(msg) { return window.confirm(msg); }

$('bHomeClock').onclick = () => Clock.open();
if (!VOICE_CLOCK) $('bHomeClock').querySelector('small').textContent = 'Für Partien am echten Brett';
document.querySelectorAll('[data-clkclose]').forEach(b => { b.onclick = () => Clock.close(); });
$('clkMode').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (b) Clock.setup(b.dataset.mode); });
$('clkBack').onclick = () => clkPage('clkMode');
// classic clock: after the time comes „Wer spielt?“ (profiles, app/06b-otb.js); the voice mode starts directly
$('clkStart').onclick = () => {
  Sound.unlock();
  if (Clock.mode === 'voice') { Clock.otb = null; Clock.start(); return; }
  const m = +$('clkMin').value || 0, i = +$('clkInc').value || 0;
  if (!m && !i) return;
  S.clockTC = [Math.max(0, Math.min(180, m)), Math.max(0, Math.min(60, i))]; saveSettings();
  Otb.openWho();
};
$('clkPresets').addEventListener('click', e => { const b = e.target.closest('[data-tc]'); if (!b) return; const [m, i] = b.dataset.tc.split(','); $('clkMin').value = m; $('clkInc').value = i; Clock.renderPresets(); });
['clkMin', 'clkInc'].forEach(id => $(id).addEventListener('input', () => Clock.renderPresets()));
// classic
$('clkW').addEventListener('pointerdown', e => { e.preventDefault(); Clock.press('w'); });
$('clkB').addEventListener('pointerdown', e => { e.preventDefault(); Clock.press('b'); });
$('clkExit').onclick = () => { if (Clock.turn && !Clock.flag && !confirmClock('Uhr beenden?')) return; Clock.close(); };
$('clkReset').onclick = () => { if (Clock.turn && !Clock.flag && !confirmClock('Neue Partie? Die laufende Zeit wird zurückgesetzt.')) return; Clock.stop(); Clock.setup(Clock.mode); };
$('clkPause').onclick = () => Clock.pause();
$('clkSound').onclick = () => { Clock.sound = !Clock.sound; Clock.render(); };
// voice
$('vStart').onclick = () => Dict.begin();
$('vPause').onclick = () => Clock.pause();
$('vExit').onclick = () => { if (Dict.moves.length && !confirmClock('Partie verwerfen und Uhr beenden?')) return; Clock.close(); };
$('dBoard').addEventListener('pointerdown', e => { const d = e.target.closest('[data-ds]'); if (d) { e.preventDefault(); Dict.tap(+d.dataset.ds); } });
$('dOpts').addEventListener('click', e => { const b = e.target.closest('[data-dopt]'); if (b) Dict.apply(Dict.opts[+b.dataset.dopt]); });
$('dUndo').onclick = () => Dict.undo();
$('dEnd').onclick = () => {
  if (!Dict.moves.length) { Dict.msg = 'Noch keine Züge erfasst.'; Dict.renderStat(); return; }
  Clock.stop(); Dict.stop();
  openResult();
};
$('dRes').addEventListener('click', e => {
  const b = e.target.closest('[data-res]');
  if (!b) return;
  $('dRes').style.display = 'none';
  if (b.dataset.res === 'cancel') { if (Clock.turn && !Clock.flag) { Clock.go(); Dict.on = true; Dict.listen(); } return; }
  const pgn = Dict.pgn(b.dataset.res);
  Clock.close();
  importOne(pgn);
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && $('clockView').classList.contains('open') && Clock.tc) Clock.requestLock(); });

// Test: does speech recognition work here (Safari vs. home-screen app)?
let vRec = null;
$('vTest').onclick = () => {
  const out = $('vOut');
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const mode = (window.navigator.standalone || matchMedia('(display-mode: standalone)').matches) ? 'Homescreen-App' : 'Browser';
  if (vRec) { try { vRec.stop(); } catch (e) { /* ignore */ } return; }
  if (!SR) { out.textContent = `✗ Spracherkennung ist hier nicht verfügbar (${mode}).`; return; }
  let rec;
  try { rec = new SR(); } catch (e) { out.textContent = `✗ Spracherkennung konnte nicht gestartet werden (${mode}): ${e.message}`; return; }
  rec.lang = 'de-DE'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 3;
  let heard = '', alts = [];
  rec.onstart = () => { out.textContent = `Hört zu … sag z. B. „Springer d4“ (${mode})`; $('vTest').textContent = 'Stopp'; };
  rec.onresult = e => {
    const r = e.results[e.results.length - 1];
    heard = r[0].transcript;
    if (r.isFinal) alts = [...r].map(a => a.transcript);
    out.textContent = `„${heard}“`;
  };
  rec.onerror = e => { out.textContent = `✗ Fehler: ${e.error}${e.error === 'not-allowed' ? ' – Mikrofon oder Spracherkennung nicht erlaubt' : e.error === 'service-not-allowed' ? ' – in dieser Umgebung gesperrt (evtl. nur in Safari möglich) oder Diktieren in den iPhone-Einstellungen aus' : ''} (${mode})`; };
  rec.onend = () => {
    vRec = null; $('vTest').textContent = 'Spracheingabe testen';
    if (heard) out.textContent = `✓ Funktioniert (${mode})!\nErkannt: „${heard}“${alts.length > 1 ? `\nAlternativen: ${alts.slice(1).map(a => `„${a}“`).join(', ')}` : ''}`;
  };
  vRec = rec;
  try { rec.start(); } catch (e) { vRec = null; out.textContent = `✗ Start fehlgeschlagen (${mode}): ${e.message}`; }
};
$('btnHome').onclick = () => showView('home');
{
  $('bPaste').onclick = async () => {
    try { const t = await navigator.clipboard.readText(); if (t) { $('pgnIn').value = t; importText(t); } }
    catch (e) { showErr('Einfügen wurde nicht erlaubt – tippe lange ins Textfeld und wähle „Einsetzen“.'); }
  };
  accGames = LS.get('sa_accgames', []);
}
