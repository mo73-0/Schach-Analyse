// ---------- Stellung aus Bild erkennen ----------
// 1. Board: saddle points of the checker pattern -> lattice (homography) -> best 8x8 window (works for screenshots
//    and photos, also slanted). The user can drag the 4 corners. 2. Pieces: own small CNN (trained on freely licensed
//    piece sets, weights in recog.bin, int8), one 32x32 gray crop per square. Result goes into the position editor.
const REC = { PAD: 0.12, TOP: 0.18, net: null };
let rec = null; // { img, W, H, corners:[[x,y]x4] (image px), found }

// --- small linear algebra ---
function recHomography(src, dst) { // least squares, h33 = 1, with normalisation
  const norm = p => {
    const n = p.length; let cx = 0, cy = 0; p.forEach(q => { cx += q[0]; cy += q[1]; }); cx /= n; cy /= n;
    let d = 0; p.forEach(q => { d += Math.hypot(q[0] - cx, q[1] - cy); }); const s = Math.SQRT2 / (d / n || 1);
    return { p: p.map(q => [(q[0] - cx) * s, (q[1] - cy) * s]), T: [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1] };
  };
  const a = norm(src), b = norm(dst);
  const M = Array.from({ length: 8 }, () => new Float64Array(9));
  for (let k = 0; k < src.length; k++) {
    const [x, y] = a.p[k], [u, v] = b.p[k];
    const rows = [[x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]];
    for (const r of rows) for (let i = 0; i < 8; i++) { for (let j = 0; j < 8; j++) M[i][j] += r[i] * r[j]; M[i][8] += r[i] * r[8]; }
  }
  for (let i = 0; i < 8; i++) { // Gauss-Jordan
    let piv = i; for (let r = i + 1; r < 8; r++) if (Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r;
    [M[i], M[piv]] = [M[piv], M[i]];
    const d = M[i][i]; if (Math.abs(d) < 1e-12) return null;
    for (let j = i; j < 9; j++) M[i][j] /= d;
    for (let r = 0; r < 8; r++) if (r !== i) { const f = M[r][i]; if (f) for (let j = i; j < 9; j++) M[r][j] -= f * M[i][j]; }
  }
  const Hn = [M[0][8], M[1][8], M[2][8], M[3][8], M[4][8], M[5][8], M[6][8], M[7][8], 1];
  return recMul(recInv(b.T), recMul(Hn, a.T));
}
function recMul(A, B) { const C = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]; return C; }
function recInv(m) {
  const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = -(d * i - f * g), Cc = d * h - e * g, det = a * A + b * B + c * Cc;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, Cc / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}
function recApply(H, x, y) { const w = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]; }

// --- gray image helpers ---
function recGray(img, maxSide) {
  const sc = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * sc)), h = Math.max(1, Math.round(img.height * sc));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d'); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
  for (let k = 0; k < w * h; k++) g[k] = 0.299 * d[k * 4] + 0.587 * d[k * 4 + 1] + 0.114 * d[k * 4 + 2];
  return { g, w, h, sc };
}
function recBlur(g, w, h, s) {
  const r = Math.ceil(s * 3), k = []; let sum = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-i * i / (2 * s * s)); k.push(v); sum += v; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let a = 0; for (let i = -r; i <= r; i++) a += g[y * w + Math.min(w - 1, Math.max(0, x + i))] * k[i + r]; t[y * w + x] = a; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let a = 0; for (let i = -r; i <= r; i++) a += t[Math.min(h - 1, Math.max(0, y + i)) * w + x] * k[i + r]; o[y * w + x] = a; }
  return o;
}
function recSaddles(g, w, h, sigma) {
  const b = recBlur(g, w, h, sigma), S = new Float32Array(w * h);
  let mx = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const ixx = b[i + 1] - 2 * b[i] + b[i - 1], iyy = b[i + w] - 2 * b[i] + b[i - w];
    const ixy = (b[i + w + 1] - b[i + w - 1] - b[i - w + 1] + b[i - w - 1]) / 4;
    const v = -(ixx * iyy - ixy * ixy);
    if (v > 0) { S[i] = v; if (v > mx) mx = v; }
  }
  const pts = [], r = 3, th = mx * 0.03;
  for (let y = r; y < h - r; y++) for (let x = r; x < w - r; x++) {
    const v = S[y * w + x]; if (v < th) continue;
    let ok = true;
    for (let dy = -r; dy <= r && ok; dy++) for (let dx = -r; dx <= r; dx++) if (S[(y + dy) * w + x + dx] > v) { ok = false; break; }
    if (ok) pts.push([v, x, y]);
  }
  pts.sort((p, q) => q[0] - p[0]);
  return pts.slice(0, 500).map(p => [p[1], p[2]]);
}
function recGrid(P, cell) { // spatial hash for nearest-point queries
  const m = new Map();
  P.forEach((p, i) => { const k = Math.floor(p[0] / cell) + ',' + Math.floor(p[1] / cell); if (!m.has(k)) m.set(k, []); m.get(k).push(i); });
  return (x, y, rad) => {
    let best = -1, bd = rad;
    const x0 = Math.floor((x - rad) / cell), x1 = Math.floor((x + rad) / cell), y0 = Math.floor((y - rad) / cell), y1 = Math.floor((y + rad) / cell);
    for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
      const l = m.get(gx + ',' + gy); if (!l) continue;
      for (const i of l) { const d = Math.hypot(P[i][0] - x, P[i][1] - y); if (d < bd) { bd = d; best = i; } }
    }
    return best;
  };
}
function recLattice(P) {
  if (P.length < 8) return null;
  const near = recGrid(P, 8);
  let best = { sup: 0 };
  const n = Math.min(P.length, 120);
  for (let ai = 0; ai < n; ai++) {
    const a = P[ai];
    const nb = P.map((p, i) => [Math.hypot(p[0] - a[0], p[1] - a[1]), i]).sort((p, q) => p[0] - q[0]).slice(1, 9).map(x => x[1]);
    for (let x = 0; x < nb.length; x++) for (let y = x + 1; y < nb.length; y++) {
      const u = [P[nb[x]][0] - a[0], P[nb[x]][1] - a[1]], v = [P[nb[y]][0] - a[0], P[nb[y]][1] - a[1]];
      const lu = Math.hypot(...u), lv = Math.hypot(...v);
      if (lu < 4 || lv < 4 || Math.max(lu, lv) / Math.min(lu, lv) > 1.5) continue;
      if (Math.abs(u[0] * v[0] + u[1] * v[1]) / lu / lv > 0.5) continue;
      const tol = 0.18 * Math.min(lu, lv);
      let sup = 0;
      for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) if (near(a[0] + i * u[0] + j * v[0], a[1] + i * u[1] + j * v[1], tol) >= 0) sup++;
      if (sup > best.sup) best = { sup, a, u, v, tol: 0.2 * Math.min(lu, lv) };
    }
  }
  if (!best.a) return null;
  const ij = [];
  for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) ij.push([i, j]);
  let pred = ij.map(([i, j]) => [best.a[0] + i * best.u[0] + j * best.v[0], best.a[1] + i * best.u[1] + j * best.v[1]]);
  let H = null, m = [];
  for (let it = 0; it < 5; it++) {
    m = [];
    pred.forEach((q, k) => { const t = near(q[0], q[1], best.tol); if (t >= 0) m.push([ij[k], P[t]]); });
    if (m.length < 6) return null;
    H = recHomography(m.map(x => x[0]), m.map(x => x[1]));
    if (!H) return null;
    pred = ij.map(([i, j]) => recApply(H, i, j));
  }
  return { H, ij: m.map(x => x[0]), P };
}
function recChecker(G, H, i0, j0) {
  const vals = [];
  let mean = 0;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    let s = 0, n = 0;
    for (const dx of [-.3, 0, .3]) for (const dy of [-.3, 0, .3]) {
      const [x, y] = recApply(H, i0 + c + .5 + dx, j0 + r + .5 + dy);
      const xi = Math.min(G.w - 1, Math.max(0, Math.round(x))), yi = Math.min(G.h - 1, Math.max(0, Math.round(y)));
      s += G.g[yi * G.w + xi] / 255; n++;
    }
    vals.push(s / n); mean += s / n;
  }
  mean /= 64;
  let num = 0, den = 0;
  vals.forEach((v, k) => { const chk = ((k >> 3) + (k & 7)) % 2 ? 1 : -1; num += (v - mean) * chk; den += Math.abs(v - mean); });
  return Math.abs(num) / (den + 1e-6);
}
function recDetect(img) {
  const G = recGray(img, 640);
  let best = null;
  for (const sigma of [1.5, 2.5]) {
    const L = recLattice(recSaddles(G.g, G.w, G.h, sigma));
    if (!L) continue;
    const is = L.ij.map(x => x[0]), js = L.ij.map(x => x[1]);
    const imin = Math.min(...is), imax = Math.max(...is), jmin = Math.min(...js), jmax = Math.max(...js);
    for (let i0 = Math.min(imin, imax - 8); i0 <= Math.max(imin, imax - 8); i0++)
      for (let j0 = Math.min(jmin, jmax - 8); j0 <= Math.max(jmin, jmax - 8); j0++) {
        const inside = L.ij.filter(([i, j]) => i > i0 && i < i0 + 8 && j > j0 && j < j0 + 8).length;
        const score = inside / 49 + recChecker(G, L.H, i0, j0);
        if (!best || score > best.score) best = { score, H: L.H, i0, j0, inside, P: L.P };
      }
  }
  if (!best || best.inside < 10) return null;
  // refit only with the inner corners of the chosen board (other checker patterns around must not pull the fit)
  {
    const near = recGrid(best.P, 8), src = [], dst = [];
    const a = recApply(best.H, best.i0, best.j0), b = recApply(best.H, best.i0 + 1, best.j0);
    const tol = 0.15 * Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let i = best.i0 + 1; i < best.i0 + 8; i++) for (let j = best.j0 + 1; j < best.j0 + 8; j++) {
      const q = recApply(best.H, i, j), t = near(q[0], q[1], tol);
      if (t >= 0) { src.push([i, j]); dst.push(best.P[t]); }
    }
    if (src.length >= 8) { const H2 = recHomography(src, dst); if (H2) best.H = H2; }
  }
  let q = [[0, 0], [8, 0], [8, 8], [0, 8]].map(([i, j]) => recApply(best.H, best.i0 + i, best.j0 + j)).map(([x, y]) => [x / G.sc, y / G.sc]);
  // order: top-left, top-right, bottom-right, bottom-left (as seen in the picture)
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  q.sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let k = 0; q.forEach((p, i) => { if (p[0] + p[1] < q[k][0] + q[k][1]) k = i; });
  return q.slice(k).concat(q.slice(0, k));
}

// --- classifier ---
async function recLoadNet() {
  if (REC.net) return REC.net;
  const buf = await (await fetch('recog.bin')).arrayBuffer();
  const dv = new DataView(buf); let off = 0;
  const shapes = [['c0w', 216], ['c0b', 24], ['c1w', 10368], ['c1b', 48], ['c2w', 27648], ['c2b', 64], ['f0w', 131072], ['f0b', 128], ['f1w', 1664], ['f1b', 13]];
  const nets = [];
  while (off < buf.byteLength) { // the file holds several nets (ensemble), their log-probabilities are added
  const net = {};
  for (const [name, n] of shapes) {
    const out = new Float32Array(n);
    if (name.endsWith('w')) {
      const s = dv.getFloat32(off, true); off += 4;
      for (let i = 0; i < n; i++) out[i] = dv.getInt8(off + i) * s;
      off += Math.ceil(n / 4) * 4;
    } else { for (let i = 0; i < n; i++) out[i] = dv.getFloat32(off + i * 4, true); off += n * 4; }
    net[name] = out;
  }
  nets.push(net);
  }
  REC.net = nets;
  return nets;
}
function recConv(x, H, W, Ci, w, b, Co) { // 3x3 SAME + ReLU + 2x2 max pool, NHWC / HWIO
  const y = new Float32Array(H * W * Co);
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const o = (r * W + c) * Co;
    for (let k = 0; k < Co; k++) y[o + k] = b[k];
    for (let dy = 0; dy < 3; dy++) {
      const rr = r + dy - 1; if (rr < 0 || rr >= H) continue;
      for (let dx = 0; dx < 3; dx++) {
        const cc = c + dx - 1; if (cc < 0 || cc >= W) continue;
        const xi = (rr * W + cc) * Ci, wi = (dy * 3 + dx) * Ci * Co;
        for (let i = 0; i < Ci; i++) { const v = x[xi + i]; if (!v) continue; const wo = wi + i * Co; for (let k = 0; k < Co; k++) y[o + k] += v * w[wo + k]; }
      }
    }
  }
  const h2 = H >> 1, w2 = W >> 1, p = new Float32Array(h2 * w2 * Co);
  for (let r = 0; r < h2; r++) for (let c = 0; c < w2; c++) for (let k = 0; k < Co; k++) {
    let m = 0;
    for (const [a, bb] of [[0, 0], [0, 1], [1, 0], [1, 1]]) { const v = y[((2 * r + a) * W + 2 * c + bb) * Co + k]; if (v > m) m = v; }
    p[(r * w2 + c) * Co + k] = m; // ReLU folded into max with 0
  }
  return p;
}
function recClassify(net, crop) { // crop: Float32Array(32*32) gray 0..255 -> logits(13)
  let m = 0; for (const v of crop) m += v; m /= crop.length;
  let s = 0; for (const v of crop) s += (v - m) * (v - m); s = Math.sqrt(s / crop.length) + 8;
  let x = new Float32Array(crop.length); for (let i = 0; i < crop.length; i++) x[i] = (crop[i] - m) / s;
  x = recConv(x, 32, 32, 1, net.c0w, net.c0b, 24);
  x = recConv(x, 16, 16, 24, net.c1w, net.c1b, 48);
  x = recConv(x, 8, 8, 48, net.c2w, net.c2b, 64);
  const h = new Float32Array(128);
  for (let k = 0; k < 128; k++) { let a = net.f0b[k]; for (let i = 0; i < 1024; i++) a += x[i] * net.f0w[i * 128 + k]; h[k] = a > 0 ? a : 0; }
  const out = new Float32Array(13);
  for (let k = 0; k < 13; k++) { let a = net.f1b[k]; for (let i = 0; i < 128; i++) a += h[i] * net.f1w[i * 13 + k]; out[k] = a; }
  return out;
}
function recCrops(img, corners) {
  // working gray image: board about 640 px wide (cells ~80 px), crops sampled at 96x96, then 3x3 box -> 32x32
  const bw = Math.max(Math.hypot(corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]), Math.hypot(corners[2][0] - corners[3][0], corners[2][1] - corners[3][1]));
  const G = recGray(img, Math.max(img.width, img.height) * Math.min(1, 640 / bw));
  const H = recHomography([[0, 0], [8, 0], [8, 8], [0, 8]], corners.map(([x, y]) => [x * G.sc, y * G.sc]));
  const bil = (x, y) => {
    x = Math.min(G.w - 1.001, Math.max(0, x)); y = Math.min(G.h - 1.001, Math.max(0, y));
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, i = y0 * G.w + x0;
    return (G.g[i] * (1 - fx) + G.g[i + 1] * fx) * (1 - fy) + (G.g[i + G.w] * (1 - fx) + G.g[i + G.w + 1] * fx) * fy;
  };
  const out = [];
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const u0 = c - REC.PAD, u1 = c + 1 + REC.PAD, v0 = r - REC.PAD - REC.TOP, v1 = r + 1 + REC.PAD;
    const big = new Float32Array(96 * 96);
    for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
      const [px, py] = recApply(H, u0 + (u1 - u0) * (x + .5) / 96, v0 + (v1 - v0) * (y + .5) / 96);
      big[y * 96 + x] = bil(px - .5, py - .5);
    }
    const sm = new Float32Array(32 * 32);
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      let a = 0; for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) a += big[(y * 3 + dy) * 96 + x * 3 + dx];
      sm[y * 32 + x] = a / 9;
    }
    out.push(sm);
  }
  return out;
}
const REC_PC = [null, 'P', 'N', 'B', 'R', 'Q', 'K', 'p', 'n', 'b', 'r', 'q', 'k'];
function recBoard(logits) {
  const prob = logits.map(l => { const m = Math.max(...l); const e = l.map(v => Math.exp(v - m)); const s = e.reduce((a, b) => a + b, 0); return e.map(v => v / s); });
  const cls = prob.map(p => p.indexOf(Math.max(...p)));
  const next = (s, banned) => { let bi = 0, bv = -1; prob[s].forEach((v, k) => { if (!banned.includes(k) && v > bv) { bv = v; bi = k; } }); return bi; };
  // pawns never stand on the first or last rank
  for (let s = 0; s < 64; s++) if ((s < 8 || s >= 56) && (cls[s] === 1 || cls[s] === 7)) cls[s] = next(s, [1, 7]);
  // only one king per side: keep the most certain one
  for (const k of [6, 12]) {
    const ks = cls.map((c, s) => c === k ? s : -1).filter(s => s >= 0).sort((a, b) => prob[b][k] - prob[a][k]);
    ks.slice(1).forEach(s => { cls[s] = next(s, [k]); });
  }
  let b = cls.map(c => REC_PC[c]);
  // seen from Black's side? (white pieces mostly at the top)
  let wy = 0, by = 0, nw = 0, nb = 0;
  b.forEach((p, s) => { if (!p) return; if (p === p.toUpperCase()) { wy += s >> 3; nw++; } else { by += s >> 3; nb++; } });
  const wk = b.indexOf('K'), bk = b.indexOf('k');
  let flip = nw && nb ? wy / nw < by / nb : false;
  if (wk >= 0 && bk >= 0 && nw + nb < 10) flip = (wk >> 3) < (bk >> 3);
  if (flip) b = b.reverse();
  return b;
}

// --- UI ---
function openRecognize() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*';
  inp.style.cssText = 'position:fixed;left:-1000px;top:0;opacity:0';
  document.body.appendChild(inp); // iOS: the input must be in the page, otherwise "change" can get lost
  inp.onchange = () => {
    const f = inp.files && inp.files[0];
    inp.remove();
    if (f) recLoadFile(f);
  };
  inp.click();
}
function recShell(msg) {
  let v = $('recView');
  if (!v) { v = document.createElement('div'); v.id = 'recView'; document.body.appendChild(v); }
  v.innerHTML = `<div class="crophead"><button id="recCancel">Abbrechen</button><button id="recGo" disabled>Erkennen</button></div>
    <div class="recmsg" id="recMsg">${msg}</div>
    <div class="recstage" id="recStage"><canvas id="recCv"></canvas><svg id="recSvg"></svg><canvas id="recLoupe" width="120" height="120"></canvas></div>`;
  v.classList.add('open');
  $('recCancel').onclick = recClose;
}
const recFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 30)));
async function recLoadFile(f) {
  rec = null;
  recShell('Bild wird geladen …'); // show something right away (the picker has just closed)
  await recFrame();
  try {
    const url = URL.createObjectURL(f);
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Bild nicht lesbar')); i.src = url; });
    // keep a moderately sized copy (photos can be 12 MP; iOS has tight canvas memory limits)
    const sc = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(img.naturalWidth * sc)); cv.height = Math.max(1, Math.round(img.naturalHeight * sc));
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    URL.revokeObjectURL(url);
    $('recMsg').textContent = 'Brett wird gesucht …';
    await recFrame();
    recStart(cv);
  } catch (e) {
    const m = $('recMsg'); if (m) m.textContent = 'Das Bild konnte nicht geladen werden. (' + (e && e.message || e) + ')';
  }
}
function recStart(cv) {
  let corners = null;
  try { corners = recDetect(cv); } catch (e) { corners = null; }
  const W = cv.width, H = cv.height;
  const found = !!corners;
  if (!corners) { const s = Math.min(W, H) * .7, x = (W - s) / 2, y = (H - s) / 2; corners = [[x, y], [x + s, y], [x + s, y + s], [x, y + s]]; }
  rec = { img: cv, W, H, corners, found };
  recLoadNet().catch(() => {});
  if (!$('recStage')) recShell('');
  $('recMsg').textContent = found ? '' : 'Kein Brett gefunden – ziehe die Ecken auf die Brettecken.';
  $('recGo').disabled = false;
  $('recGo').onclick = recRun;
  requestAnimationFrame(() => { try { recLayout(); } catch (e) { $('recMsg').textContent = 'Anzeige fehlgeschlagen. (' + (e && e.message || e) + ')'; } });
}
function recClose() { const v = $('recView'); if (v) { v.classList.remove('open'); v.innerHTML = ''; } rec = null; }
function recLayout() {
  if (!rec) return;
  const st = $('recStage'), cv = $('recCv');
  const bw = st.clientWidth, bh = st.clientHeight;
  if (bw < 50 || bh < 50) { if ((rec.tries = (rec.tries || 0) + 1) < 40) requestAnimationFrame(recLayout); return; } // layout not ready yet
  // show the board region (with some margin) as large as possible
  let rx = 0, ry = 0, rw = rec.W, rh = rec.H;
  if (rec.found) {
    const xs = rec.corners.map(c => c[0]), ys = rec.corners.map(c => c[1]);
    const mx = (Math.max(...xs) - Math.min(...xs)) * .3, my = (Math.max(...ys) - Math.min(...ys)) * .3;
    rx = Math.max(0, Math.min(...xs) - mx); ry = Math.max(0, Math.min(...ys) - my);
    rw = Math.min(rec.W, Math.max(...xs) + mx) - rx; rh = Math.min(rec.H, Math.max(...ys) + my) - ry;
  }
  rec.region = rec.region || { rx, ry, rw, rh };
  ({ rx, ry, rw, rh } = rec.region);
  const sc = Math.min(bw / rw, bh / rh);
  rec.view = { sc, ox: (bw - rw * sc) / 2 - rx * sc, oy: (bh - rh * sc) / 2 - ry * sc };
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(rw * sc * dpr); cv.height = Math.round(rh * sc * dpr);
  Object.assign(cv.style, { width: rw * sc + 'px', height: rh * sc + 'px', left: rec.view.ox + rx * sc + 'px', top: rec.view.oy + ry * sc + 'px' });
  cv.getContext('2d').drawImage(rec.img, rx, ry, rw, rh, 0, 0, cv.width, cv.height);
  const svg = $('recSvg'); svg.setAttribute('width', bw); svg.setAttribute('height', bh);
  recDraw();
  svg.onpointerdown = recDown;
}
function recDraw() {
  const { sc, ox, oy } = rec.view, P = rec.corners.map(([x, y]) => [ox + x * sc, oy + y * sc]);
  const H = recHomography([[0, 0], [8, 0], [8, 8], [0, 8]], P);
  let lines = '';
  if (H) for (let i = 1; i < 8; i++) {
    const a = recApply(H, i, 0), b = recApply(H, i, 8), c = recApply(H, 0, i), d = recApply(H, 8, i);
    lines += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/><line x1="${c[0]}" y1="${c[1]}" x2="${d[0]}" y2="${d[1]}"/>`;
  }
  $('recSvg').innerHTML = `<polygon points="${P.map(p => p.join(',')).join(' ')}" class="recpoly"/><g class="recgrid">${lines}</g>` +
    P.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="13" class="rechandle" data-i="${i}"/>`).join('');
}
function recDown(e) {
  const r = $('recSvg').getBoundingClientRect(), { sc, ox, oy } = rec.view;
  const px = e.clientX - r.left, py = e.clientY - r.top;
  let bi = -1, bd = 44;
  rec.corners.forEach(([x, y], i) => { const d = Math.hypot(ox + x * sc - px, oy + y * sc - py); if (d < bd) { bd = d; bi = i; } });
  if (bi < 0) return;
  e.preventDefault();
  const start = rec.corners[bi].slice(), x0 = e.clientX, y0 = e.clientY, id = e.pointerId;
  const move = ev => {
    if (ev.pointerId !== id) return;
    const R = rec.region, nx = Math.min(R.rx + R.rw, Math.max(R.rx, start[0] + (ev.clientX - x0) / sc)), ny = Math.min(R.ry + R.rh, Math.max(R.ry, start[1] + (ev.clientY - y0) / sc));
    rec.corners[bi] = [nx, ny];
    recDraw(); recLoupe(nx, ny, ox + nx * sc, oy + ny * sc);
  };
  const up = ev => {
    if (ev.pointerId !== id) return;
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
    $('recLoupe').style.display = 'none';
  };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  recLoupe(start[0], start[1], ox + start[0] * sc, oy + start[1] * sc);
}
function recLoupe(ix, iy, sx, sy) { // magnifier above the finger, so the corner stays visible
  const L = $('recLoupe'), ctx = L.getContext('2d');
  const span = 120 / 3 / rec.view.sc; // shows 3x zoom of the screen view
  ctx.clearRect(0, 0, 120, 120);
  ctx.save(); ctx.beginPath(); ctx.arc(60, 60, 58, 0, Math.PI * 2); ctx.clip();
  ctx.drawImage(rec.img, ix - span / 2, iy - span / 2, span, span, 0, 0, 120, 120);
  ctx.restore();
  ctx.strokeStyle = '#81b64c'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(60, 60, 58, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(60, 48); ctx.lineTo(60, 72); ctx.moveTo(48, 60); ctx.lineTo(72, 60); ctx.stroke();
  Object.assign(L.style, { display: 'block', left: sx - 60 + 'px', top: Math.max(0, sy - 150) + 'px' });
}
async function recRun() {
  if (!rec) return;
  $('recGo').disabled = true; $('recMsg').textContent = 'Wird erkannt …';
  await new Promise(r => setTimeout(r, 30));
  try {
    const net = await recLoadNet();
    const crops = recCrops(rec.img, rec.corners);
    const b = recBoard(crops.map(c => {
      const sum = new Float32Array(13);
      for (const n of net) { const l = recClassify(n, c), m = Math.max(...l); let z = 0; for (const v of l) z += Math.exp(v - m); for (let k = 0; k < 13; k++) sum[k] += l[k] - m - Math.log(z); }
      return sum;
    }));
    recClose();
    openSetup();
    setup.b = b; setup.flip = false; setup.turn = 'w'; setup.ep = -1; setup.castle = { K: true, Q: true, k: true, q: true };
    renderSetup();
  } catch (e) {
    $('recGo').disabled = false; $('recMsg').textContent = 'Das hat nicht geklappt.';
  }
}
window.addEventListener('resize', () => { if (rec && $('recView') && $('recView').classList.contains('open')) recLayout(); });
window.ZZT = { fen: () => game && curFen(), rec: () => rec && { found: rec.found, corners: rec.corners }, setup: () => setup && setupFen(), crops: () => rec && recCrops(rec.img, rec.corners).map(a => Array.from(a)) }; // for tests
