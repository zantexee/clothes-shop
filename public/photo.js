// Turns an ordinary phone photo of a garment into a shop photo, entirely on the phone.
// Steps: shrink, gently brighten, find the garment, refine its edge, centre it on the shop's backdrop.
export const BACKDROP = '#efeeec'; // must match --photo in style.css so photos melt into the page
const OUT_W = 1200, OUT_H = 1500, NET = 320;
let engine;

async function download(url, onBytes) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  if (!r.body) return new Uint8Array(await r.arrayBuffer());
  const parts = [], reader = r.body.getReader();
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); n += value.length; onBytes(value.length);
  }
  const all = new Uint8Array(n);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all;
}

const watchers = new Set();
let loaded = 0;
const TOTAL = 18.0e6;
export function onLoading(fn) { watchers.add(fn); fn(Math.min(1, loaded / TOTAL)); return () => watchers.delete(fn); }

export function prepare() {
  engine ||= (async () => {
    const tick = n => { loaded += n; watchers.forEach(f => f(Math.min(1, loaded / TOTAL))); };
    const [ort, wasm, packed] = await Promise.all([
      import('./vendor/ort.js'), download('vendor/ort.wasm', tick), download('vendor/cutout.json', tick)]);
    // The model travels as text because some hosts refuse to serve .onnx files.
    const model = Uint8Array.from(atob(JSON.parse(new TextDecoder().decode(packed)).model), c => c.charCodeAt(0));
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmBinary = wasm;
    ort.env.logLevel = 'error';
    return { ort, session: await ort.InferenceSession.create(model, { executionProviders: ['wasm'] }) };
  })().catch(e => { engine = null; loaded = 0; throw e; });
  return engine;
}

const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(h) });
const ctx2d = c => c.getContext('2d', { willReadFrequently: true });
const breathe = () => new Promise(r => setTimeout(r, 30));

export async function open(file, turns = 0) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = img.naturalWidth * k, h = img.naturalHeight * k;
    const c = turns % 2 ? canvas(h, w) : canvas(w, h), x = ctx2d(c);
    x.translate(c.width / 2, c.height / 2);
    x.rotate(turns * Math.PI / 2);
    x.drawImage(img, -w / 2, -h / 2, w, h);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

// Lift a dim photo without washing out dark clothes: small, capped changes only.
function brighten(c) {
  const x = ctx2d(c), im = x.getImageData(0, 0, c.width, c.height), d = im.data, hist = new Uint32Array(256);
  let n = 0;
  for (let i = 0; i < d.length; i += 16) { hist[(d[i] * 54 + d[i + 1] * 183 + d[i + 2] * 19) >> 8]++; n++; }
  const at = q => { let s = 0; for (let i = 0; i < 256; i++) if ((s += hist[i]) >= n * q) return i; return 255; };
  const gain = Math.min(1.15, Math.max(1, 244 / Math.max(1, at(.99))));
  const mid = Math.min(254, Math.max(1, at(.5) * gain)) / 255;
  const gamma = mid < .42 ? Math.max(.9, Math.log(.42) / Math.log(mid)) : 1;
  if (gain < 1.02 && gamma > .98) return c;
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) lut[i] = 255 * Math.pow(Math.min(1, i * gain / 255), gamma);
  for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
  x.putImageData(im, 0, 0);
  return c;
}

async function findGarment(c) {
  const { ort, session } = await prepare();
  const s = canvas(NET, NET), x = ctx2d(s);
  x.imageSmoothingQuality = 'high';
  x.drawImage(c, 0, 0, NET, NET);
  const d = x.getImageData(0, 0, NET, NET).data, P = NET * NET, t = new Float32Array(3 * P);
  const mean = [.485, .456, .406], sd = [.229, .224, .225];
  let max = 1;
  for (let i = 0; i < d.length; i++) if (i % 4 < 3 && d[i] > max) max = d[i];
  for (let i = 0; i < P; i++) for (let k = 0; k < 3; k++) t[k * P + i] = (d[i * 4 + k] / max - mean[k]) / sd[k];
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, NET, NET]) });
  const m = Float32Array.from(out[session.outputNames[0]].data);
  let lo = Infinity, hi = -Infinity;
  for (const v of m) { if (v < lo) lo = v; if (v > hi) hi = v; }
  for (let i = 0; i < P; i++) m[i] = (m[i] - lo) / (hi - lo || 1);
  return dropSpecks(m);
}

// Keep the main piece and anything comparable (a pair of shoes); remove small stray bits.
function dropSpecks(m) {
  const id = new Int32Array(m.length), sizes = [0], stack = [];
  for (let s = 0; s < m.length; s++) {
    if (m[s] < .3 || id[s]) continue;
    const k = sizes.length; let n = 0;
    stack.push(s); id[s] = k;
    while (stack.length) {
      const p = stack.pop(), px = p % NET; n++;
      for (const q of [px ? p - 1 : -1, px < NET - 1 ? p + 1 : -1, p - NET, p + NET])
        if (q >= 0 && q < m.length && !id[q] && m[q] >= .3) { id[q] = k; stack.push(q); }
    }
    sizes.push(n);
  }
  const big = Math.max(...sizes);
  for (let i = 0; i < m.length; i++) if (!id[i] || sizes[id[i]] < big * .12) m[i] = Math.min(m[i], .02);
  return m;
}

function boxBlur(a, w, h, r) {
  const t = new Float32Array(a.length), o = new Float32Array(a.length);
  const pass = (src, dst, n, lines, step, jump) => {
    for (let l = 0; l < lines; l++) {
      const b = l * jump; let s = 0, c = 0;
      for (let i = 0; i < Math.min(r, n); i++) { s += src[b + i * step]; c++; }
      for (let i = 0; i < n; i++) {
        if (i + r < n) { s += src[b + (i + r) * step]; c++; }
        if (i - r - 1 >= 0) { s -= src[b + (i - r - 1) * step]; c--; }
        dst[b + i * step] = s / c;
      }
    }
  };
  pass(a, t, w, h, 1, w); pass(t, o, h, w, w, 1);
  return o;
}

// Guided filter: pulls the rough outline onto the real fabric edge.
function refine(mask, c) {
  const k = Math.min(1, 800 / Math.max(c.width, c.height)), g = canvas(c.width * k, c.height * k), w = g.width, h = g.height;
  const m = canvas(NET, NET), mx = ctx2d(m), md = mx.createImageData(NET, NET);
  for (let i = 0; i < mask.length; i++) { md.data[i * 4] = mask[i] * 255; md.data[i * 4 + 3] = 255; }
  mx.putImageData(md, 0, 0);
  const x = ctx2d(g), n = w * h, I = new Float32Array(n), p = new Float32Array(n);
  x.imageSmoothingQuality = 'high';
  x.drawImage(m, 0, 0, w, h);
  let d = x.getImageData(0, 0, w, h).data;
  for (let i = 0; i < n; i++) p[i] = d[i * 4] / 255;
  x.drawImage(c, 0, 0, w, h);
  d = x.getImageData(0, 0, w, h).data;
  for (let i = 0; i < n; i++) I[i] = (d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11) / 255;
  const r = 5, eps = 1e-3, mul = (a, b) => a.map((v, i) => v * b[i]);
  const mI = boxBlur(I, w, h, r), mp = boxBlur(p, w, h, r), II = boxBlur(mul(I, I), w, h, r), Ip = boxBlur(mul(I, p), w, h, r);
  const a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) { a[i] = (Ip[i] - mI[i] * mp[i]) / (II[i] - mI[i] * mI[i] + eps); b[i] = mp[i] - a[i] * mI[i]; }
  const A = boxBlur(a, w, h, r), B = boxBlur(b, w, h, r), im = x.createImageData(w, h);
  let area = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let i = 0; i < n; i++) {
    let v = (A[i] * I[i] + B[i] - .45) / .45;            // slightly tight, so no background colour bleeds in
    v = v < 0 ? 0 : v > 1 ? 1 : v; v = v * v * (3 - 2 * v);
    if (p[i] > .97) v = 1;
    im.data[i * 4 + 3] = v * 255;
    if (v > .5) { area++; const X = i % w, Y = (i / w) | 0; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y; }
  }
  x.putImageData(im, 0, 0);
  return { alpha: g, share: area / n, box: [x0 / w, y0 / h, (x1 - x0 + 1) / w, (y1 - y0 + 1) / h] };
}

function place(cut, [bx, by, bw, bh]) {
  const o = canvas(OUT_W, OUT_H), x = o.getContext('2d');
  x.fillStyle = BACKDROP; x.fillRect(0, 0, OUT_W, OUT_H);
  const sw = bw * cut.width, sh = bh * cut.height, k = Math.min(OUT_W * .82 / sw, OUT_H * .84 / sh);
  x.imageSmoothingQuality = 'high';
  x.shadowColor = 'rgba(40,28,34,.26)'; x.shadowBlur = 46; x.shadowOffsetY = 20;
  x.drawImage(cut, bx * cut.width, by * cut.height, sw, sh, (OUT_W - sw * k) / 2, (OUT_H - sh * k) / 2, sw * k, sh * k);
  return o;
}

// The photo as taken, just brightened and cropped to the shop's shape.
export function plain(c) {
  const o = canvas(OUT_W, OUT_H), x = o.getContext('2d'), k = Math.max(OUT_W / c.width, OUT_H / c.height);
  x.imageSmoothingQuality = 'high';
  x.drawImage(c, (OUT_W - c.width * k) / 2, (OUT_H - c.height * k) / 2, c.width * k, c.height * k);
  return o;
}

export async function studio(file, turns = 0) {
  const c = brighten(await open(file, turns));
  await breathe();
  const m = await findGarment(c);
  await breathe();
  const { alpha, share, box } = refine(m, c);
  const cut = canvas(c.width, c.height), x = cut.getContext('2d');
  x.drawImage(c, 0, 0);
  x.globalCompositeOperation = 'destination-in';
  x.imageSmoothingQuality = 'high';
  x.drawImage(alpha, 0, 0, c.width, c.height);
  const sure = share > .04 && share < .9;
  return { studio: share ? place(cut, box) : null, plain: plain(c), sure };
}

const jpeg = (c, q) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('encode')), 'image/jpeg', q));
export async function encode(c) {
  const s = canvas(480, 600), x = s.getContext('2d');
  x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, 480, 600);
  return { full: await jpeg(c, .86), thumb: await jpeg(s, .82) };
}
