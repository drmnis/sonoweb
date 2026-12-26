// Sound analysis: audio samples -> frames -> sound points (nodes) -> 3D positions
export const HOP_S = 0.01, NMEL = 40, NCEP = 24, NCHR = 36, NSPEC = 128;

export function makeFFT(n) {
  const c = new Float32Array(n / 2), s = new Float32Array(n / 2), rev = new Uint32Array(n);
  for (let i = 0; i < n / 2; i++) { c[i] = Math.cos(2 * Math.PI * i / n); s[i] = -Math.sin(2 * Math.PI * i / n); }
  const bits = Math.log2(n);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i >> b & 1) r |= 1 << (bits - 1 - b); rev[i] = r; }
  return (re, im) => {
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let sz = 2; sz <= n; sz <<= 1) {
      const h = sz >> 1, st = n / sz;
      for (let i = 0; i < n; i += sz) for (let k = 0, a = i; k < h; k++, a++) {
        const b = a + h, wr = c[k * st], wi = s[k * st], xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
    }
  };
}
const mel = f => 2595 * Math.log10(1 + f / 700), imel = m => 700 * (10 ** (m / 2595) - 1);
export const pct = (arr, p) => { const a = Float64Array.from(arr).sort(); return a.length ? a[Math.min(a.length - 1, Math.max(0, Math.round(p * (a.length - 1))))] : 0; };

export function eigSym(A) { // Jacobi; returns [values, vectors as columns]
  const n = A.length, V = A.map((_, i) => A.map((_, j) => +(i === j)));
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += A[i][j] ** 2;
    if (off < 1e-14) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(A[p][q]) < 1e-15) continue;
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const a = A[k][p], b = A[k][q]; A[k][p] = c * a - s * b; A[k][q] = s * a + c * b; }
      for (let k = 0; k < n; k++) { const a = A[p][k], b = A[q][k]; A[p][k] = c * a - s * b; A[q][k] = s * a + c * b; }
      for (let k = 0; k < n; k++) { const a = V[k][p], b = V[k][q]; V[k][p] = c * a - s * b; V[k][q] = s * a + c * b; }
    }
  }
  return [A.map((r, i) => r[i]), V];
}

// x: mono Float32Array of the chosen part. opt: {fmin,fmax,sens,detail,space}
export async function analyse(x, sr, opt, onProgress = () => {}) {
  const N = sr > 60000 ? 4096 : sr < 20000 ? 1024 : 2048, half = N / 2, fft = makeFFT(N);
  const win = Float32Array.from({ length: N }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / N));
  const fmax = Math.min(opt.fmax, sr / 2 * .98), fmin = Math.min(opt.fmin, fmax / 2);
  const b0 = Math.max(1, Math.ceil(fmin * N / sr)), b1 = Math.min(half - 1, Math.floor(fmax * N / sr));
  const nF = Math.max(1, Math.floor(x.length / sr / HOP_S)), F = {};
  for (const k of ['db', 'cen', 'spr', 'fla', 'cre', 'pk']) F[k] = new Float32Array(nF);
  F.mel = new Float32Array(nF * NMEL); F.cep = new Float32Array(nF * NCEP); F.chr = new Float32Array(nF * NCHR); F.spec = new Float32Array(nF * NSPEC); F.wav = new Float32Array(nF);
  const edges = Array.from({ length: NMEL + 2 }, (_, i) => imel(mel(fmin) + (mel(fmax) - mel(fmin)) * i / (NMEL + 1)) * N / sr);
  const specBin = Array.from({ length: NSPEC }, (_, i) => fmin * (fmax / fmin) ** (i / (NSPEC - 1)) * N / sr);
  const chrOf = new Uint8Array(half);
  for (let b = b0; b <= b1; b++) chrOf[b] = ((Math.round(NCHR * Math.log2(b * sr / N / 440)) % NCHR) + NCHR) % NCHR;
  const re = new Float32Array(N), im = new Float32Array(N), P = new Float32Array(half);
  let last = performance.now();
  // steady background: quiet level of every frequency, removed only if the sound is clearly louder than its background
  const bgP = new Float32Array(half), smp = Math.min(160, nF), store = [], lev = [];
  for (let k = 0; k < smp; k++) {
    const c = Math.round((k + .5) / smp * nF * HOP_S * sr) - half; for (let i = 0; i < N; i++) { re[i] = (x[c + i] || 0) * win[i]; im[i] = 0; } fft(re, im);
    const q = new Float32Array(half); let s = 1e-20; for (let b = b0; b <= b1; b++) s += q[b] = (re[b] * re[b] + im[b] * im[b]) / (N * N / 16); store.push(q); lev.push(10 * Math.log10(s));
  }
  if (pct(lev, .95) - pct(lev, .15) > 15) for (let b = b0; b <= b1; b++) bgP[b] = 3 * pct(store.map(q => q[b]), .2);
  for (let f = 0; f < nF; f++) {
    const c = Math.round((f + .5) * HOP_S * sr) - half; let pkA = 0;
    for (let i = 0; i < N; i++) { const v = x[c + i] || 0; re[i] = v * win[i]; im[i] = 0; }
    for (let i = Math.floor(f * HOP_S * sr), e = Math.min(x.length, i + HOP_S * sr); i < e; i++) pkA = Math.max(pkA, Math.abs(x[i]));
    F.wav[f] = pkA; fft(re, im);
    let raw = 1e-20, sum = 1e-20, sf = 0, lg = 0, mx = 0, mb = b0;
    for (let b = b0; b <= b1; b++) { const p0 = (re[b] * re[b] + im[b] * im[b]) / (N * N / 16), p = Math.max(0, p0 - bgP[b]); raw += p0; P[b] = p; sum += p; sf += p * b; lg += Math.log(p0 + 1e-14); if (p > mx) { mx = p; mb = b; } }
    const nb = b1 - b0 + 1, cen = sum > 1e-18 ? sf / sum : b0; let v = 0;
    for (let b = b0; b <= b1; b++) v += P[b] * (b - cen) ** 2;
    F.db[f] = 10 * Math.log10(raw); F.cen[f] = cen * sr / N; F.spr[f] = Math.sqrt(v / sum) * sr / N;
    F.fla[f] = Math.min(1, Math.exp(lg / nb) / (raw / nb)); F.cre[f] = 10 * Math.log10(mx * nb / sum + 1e-9); F.pk[f] = mb * sr / N;
    for (let m = 0; m < NMEL; m++) {
      const l = edges[m], ce = edges[m + 1], r = edges[m + 2]; let e = 0, w = 0;
      for (let b = Math.max(b0, Math.floor(l)); b <= Math.min(b1, Math.ceil(r)); b++) { const g = b < ce ? (b - l) / (ce - l) : (r - b) / (r - ce); if (g > 0) { e += g * P[b]; w += g; } }
      if (!w) e = P[Math.min(b1, Math.max(b0, Math.round(ce)))];
      F.mel[f * NMEL + m] = 10 * Math.log10(e + 1e-10);
    }
    for (let k = 0; k < NCEP; k++) { let s = 0; for (let m = 0; m < NMEL; m++) s += F.mel[f * NMEL + m] * Math.cos(Math.PI * (k + 1) * (m + .5) / NMEL); F.cep[f * NCEP + k] = s / NMEL; }
    for (let b = b0; b <= b1; b++) F.chr[f * NCHR + chrOf[b]] += P[b];
    for (let i = 0; i < NSPEC; i++) { const b = specBin[i], a = Math.floor(b), z = Math.max(a + 1, Math.ceil(specBin[i + 1] || b + 1)); let p = 0; for (let q = a; q < z; q++) p = Math.max(p, P[q] || 0); F.spec[f * NSPEC + i] = 10 * Math.log10(p + 1e-14); }
    if ((f & 63) === 0 && performance.now() - last > 40) { onProgress(f / nF); await new Promise(r => setTimeout(r)); last = performance.now(); }
  }
  // what counts as sound: louder than the background by `sens` dB, and not far below the peak
  const peak = pct(F.db, .995), floor = pct(F.db, .15);
  const thr = Math.max(Math.min(floor + opt.sens, peak - 12), peak - 45, -80); // under -80 dB counts as silence
  const act = i => F.db[i] >= thr;
  // cut into short sound points where the timbre changes, or after maxLen
  const maxLen = Math.max(2, Math.round(.16 / opt.detail / HOP_S)), minLen = Math.max(1, Math.round(.03 / HOP_S)), nodes = [];
  let run = null; const mean = new Float32Array(NMEL);
  const close = () => {
    if (!run || run.n < 2) { run = null; return; }
    const nd = { t: run.i0 * HOP_S, dur: run.n * HOP_S, db: -200 }, cep = new Float64Array(14); let W = 0; for (const k of ['cen', 'spr', 'fla', 'cre', 'pk']) nd[k] = 0;
    for (let i = run.i0; i < run.i0 + run.n; i++) { const w = 10 ** ((F.db[i] - peak) / 10) + 1e-9; W += w; nd.db = Math.max(nd.db, F.db[i]); for (const k of ['cen', 'spr', 'fla', 'cre', 'pk']) nd[k] += w * F[k][i]; for (let c = 0; c < 14; c++) cep[c] += w * F.cep[i * NCEP + c]; }
    for (const k of ['cen', 'spr', 'fla', 'cre', 'pk']) nd[k] /= W;
    nd.cep = cep.map(v => v / W); nd.loud = Math.min(1, Math.max(0, (nd.db - thr) / Math.max(6, peak - thr))); nodes.push(nd); run = null;
  };
  for (let i = 0; i < nF; i++) {
    if (!act(i)) { close(); continue; }
    if (run) {
      let d = 0; for (let m = 0; m < NMEL; m++) d += Math.abs(F.mel[i * NMEL + m] - F.db[i] - mean[m] / run.n);
      if (run.n >= maxLen || (run.n >= minLen && d / NMEL > 7 / opt.detail)) close();
    }
    if (!run) { run = { i0: i, n: 0 }; mean.fill(0); }
    for (let m = 0; m < NMEL; m++) mean[m] += F.mel[i * NMEL + m] - F.db[i]; run.n++;
  }
  close();
  place(nodes, opt.space);
  const cepMax = pct(Array.from(F.cep.filter((_, i) => act(Math.floor(i / NCEP)) && i % 5 === 0), Math.abs), .97) || 1;
  const chrMax = 10 ** (peak / 10);
  return { F, nF, nodes, thr, peak, floor, cepMax, chrMax, fmin, fmax, dur: x.length / sr };
}

export function place(nodes, space) { // give every node x,y,z in about -1..1
  const n = nodes.length; if (!n) return;
  let C;
  if (space === 'axes') C = nodes.map(d => [Math.log2(d.cen), d.db, d.cre]);
  else {
    const X = nodes.map(d => [...d.cep, 4 * Math.log2(d.cen), 2 * Math.log2(d.spr + 30), 1.5 * Math.log(d.fla + 1e-4), d.cre, 2.5 * Math.log2(d.pk)]), D = X[0].length;
    for (let j = 0; j < D; j++) { let m = 0, s = 0; for (const r of X) m += r[j] / n; for (const r of X) s += (r[j] - m) ** 2 / n; s = Math.sqrt(s) || 1; for (const r of X) r[j] = (r[j] - m) / s * (j < 14 ? 1 / Math.sqrt(1 + j * .35) : 1.3); }
    const A = Array.from({ length: D }, (_, i) => Array.from({ length: D }, (_, j) => X.reduce((q, r) => q + r[i] * r[j], 0) / n));
    const [val, V] = eigSym(A), ord = val.map((v, i) => i).sort((a, b) => val[b] - val[a]).slice(0, 3);
    for (const o of ord) { let s = V[14][o]; if (Math.abs(s) < .05) s = V[0][o]; if (s < 0) for (let i = 0; i < D; i++) V[i][o] *= -1; }
    C = X.map(r => [1, 0, 2].map(a => r.reduce((q, v, i) => q + v * V[i][ord[a]], 0)));
  }
  const md = [0, 1, 2].map(a => pct(C.map(r => r[a]), .5)), sc = [0, 1, 2].map(a => pct(C.map(r => Math.abs(r[a] - md[a])), .92) || 1), big = Math.max(...sc);
  nodes.forEach((d, i) => { d.p = [0, 1, 2].map(a => { const v = (C[i][a] - md[a]) / (space === 'axes' ? sc[a] : sc[a] ** .7 * big ** .3); return 1.25 * Math.tanh(v / 1.25); }); });
}

export function demoSound(sr = 44100) { // made-up bird-like phrases, no recording used
  const T = 16, x = new Float32Array(sr * T); let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const tone = (t0, d, f0, f1, a, vib = 0, vr = 0, h = .03) => { let ph = 0; for (let i = 0, n = d * sr; i < n; i++) { const u = i / n, f = f0 * (f1 / f0) ** u + vib * Math.sin(2 * Math.PI * vr * i / sr); ph += 2 * Math.PI * f / sr; const e = Math.sin(Math.PI * Math.min(1, u * 1.02)) ** .6, k = Math.round(t0 * sr) + i; if (k < x.length) x[k] += a * e * (Math.sin(ph) + h * Math.sin(2 * ph)); } };
  const buzz = (t0, d, fc, bw, a) => { let y1 = 0, y2 = 0; const r = 1 - Math.PI * bw / sr, c = 2 * r * Math.cos(2 * Math.PI * fc / sr); for (let i = 0, n = d * sr; i < n; i++) { const y = (rnd() - .5) * (1 - r) * 6 + c * y1 - r * r * y2; y2 = y1; y1 = y; const k = Math.round(t0 * sr) + i; if (k < x.length) x[k] += a * y * Math.sin(Math.PI * i / n) * (.6 + .4 * Math.sin(2 * Math.PI * 45 * i / sr)); } };
  let t = .4;
  while (t < T - 2.2) {
    const kind = Math.floor(rnd() * 5), b = 1500 + rnd() * 3200;
    if (kind === 0) { for (let i = 0; i < 6; i++) tone(t + i * .19, .16, b, b * .93, .12 + i * .05); t += 1.3; }
    if (kind === 1) { for (let i = 0; i < 14; i++) tone(t + i * .07, .05, b * 1.5, b * .8, .32); t += 1.15; }
    if (kind === 2) { for (let i = 0; i < 8; i++) { tone(t + i * .13, .06, b, b * 1.7, .3); buzz(t + i * .13 + .06, .05, b * 1.2, 900, .3); } t += 1.2; }
    if (kind === 3) { tone(t, .7, b * .8, b * 1.1, .35, 350, 28); t += .85; }
    if (kind === 4) { buzz(t, .45, b * 1.3, 1800, .4); tone(t + .5, .25, b * 2, b, .3); t += .95; }
    t += .15 + rnd() * .35;
  }
  for (let i = 0; i < x.length; i++) x[i] += (rnd() - .5) * .002;
  return { x, sr };
}
