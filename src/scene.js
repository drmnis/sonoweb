// Draws one complete picture for any moment t. Preview and video export use the same function,
// so every movement below is a formula of t (no step-by-step simulation).
import { HOP_S, NCEP, NCHR, NSPEC, pct } from './analysis.js';

const RAMPS = {
  soft: [[0, 111, 151, 245], [.27, 168, 120, 221], [.52, 238, 108, 53], [.76, 244, 184, 28], [1, 31, 163, 147]], // calm colors
  bright: [[0, 20, 20, 255], [.3, 255, 0, 0], [.65, 50, 255, 0], [1, 255, 250, 0]],
};
export function ramp(u, name = 'soft') { const S = RAMPS[name] || RAMPS.soft; u = Math.min(1, Math.max(0, u || 0)); let i = 1; while (u > S[i][0]) i++; const a = S[i - 1], b = S[i], k = (u - a[0]) / (b[0] - a[0]); return [1, 2, 3].map(j => (a[j] + (b[j] - a[j]) * k) / 255); }
const css = (q, a = 1) => `rgba(${q.map(v => Math.round(v * 255))},${a.toFixed(3)})`;
// background top, background bottom, panel, text, small text
export const BG = { dark: ['#2b241a', '#17130e', '#1f1a13', '#f6efdd', '#c9bfa9'], gray: ['#a5a5a5', '#a5a5a5', '#646464', '#ffffff', '#2a2a2a'], black: ['#08090c', '#08090c', '#15171c', '#ffffff', '#c9ccd3'], navy: ['#12233d', '#0a1524', '#14253f', '#ffffff', '#c4d2e6'], white: ['#ffffff', '#ffffff', '#4a4a4a', '#1b1b1b', '#444444'] };
export const COLOR_BY = { spr: ['SPECTRAL SPREAD', 'kHz'], pk: ['DOMINANT FREQUENCY', 'kHz'], cen: ['SPECTRAL CENTROID', 'kHz'], db: ['LOUDNESS', 'dB'], t: ['TIME', 's'] };
const FONT = '"Segoe UI Light","Segoe UI","Helvetica Neue",Inter,Arial,sans-serif', FONTR = '"Segoe UI","Helvetica Neue",Inter,Arial,sans-serif';

export function colorScale(A, o) {
  const v = A.nodes.map(d => d[o.colorBy]), k = o.colorBy;
  if (k === 't') return [0, A.dur]; if (k === 'db') return [A.thr, A.peak];
  if (o.colorMax > 0) return [0, o.colorMax * 1000]; // fixed scale, for comparing different sounds
  const a = pct(v, .04), b = pct(v, .96), step = 10 ** Math.floor(Math.log10(Math.max(20, b - a))) / 2; // automatic: the full color range is used
  const lo = a < b * .25 ? 0 : Math.floor(a / step) * step; return [lo, Math.max(lo + 2 * step, Math.ceil(b / step) * step)];
}


// Damped spring (pull 0.012, damping 0.88 per 1/60 s) solved exactly: 0 -> 1 with a small soft overshoot
export const spring = (a, k = 1) => { if (a <= 0) return 0; a *= k; return 1 - Math.exp(-3.84 * a) * (Math.cos(5.33 * a) + .72 * Math.sin(5.33 * a)); };
const smooth = u => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function drawWaveform(ctx, x, y, w, h, t, A, o, unit) { // grows from the left as the sound is heard
  const bw = Math.max(1.5, unit), step = bw * 1.7, n = Math.max(1, Math.floor(w / step)), F = A.F, mid = y + h / 2, [lo, hi] = colorScale(A, o);
  A.wmax ||= Math.max(.01, F.wav.reduce((m, v) => Math.max(m, v), 0));
  if (!A.ncol || A.ncolN !== n) { A.ncol = []; A.ncolN = n; let k = 0; for (let i = 0; i < n; i++) { const a = Math.floor(i / n * A.nF), b = Math.max(a + 1, Math.floor((i + 1) / n * A.nF)); let m = 0; for (let f = a; f < b; f++) m = Math.max(m, F.wav[f] || 0); const tm = (i + .5) / n * A.dur; while (k < A.nodes.length - 1 && A.nodes[k + 1].t <= tm) k++; const d = A.nodes[k]; A.ncol.push([m / A.wmax, d && tm >= d.t && tm <= d.t + d.dur + A.dur / n ? d : null]); } }
  ctx.lineCap = 'round'; ctx.lineWidth = bw; const now = t / A.dur * n;
  for (let i = 0; i < n && i <= now; i++) { const [m, d] = A.ncol[i], g = smooth((now - i) / n * A.dur / .18 + .15), l = Math.max(0, m * g * (h - bw)) / 2; ctx.strokeStyle = d ? css(ramp((d[o.colorBy] - lo) / (hi - lo), o.colors), .95) : 'rgba(150,150,150,.55)'; const px = x + (i + .5) * step * (w / (n * step)); ctx.beginPath(); ctx.moveTo(px, mid - l); ctx.lineTo(px, mid + l + .01); ctx.stroke(); }
}

export class SonoScene {
  setData(A) {
    this.A = A; const N = A.nodes, n = N.length; if (!n || A.ready) return; A.ready = true;
    // 1. open up crowded places a little, so bubbles do not sit on top of each other
    const sep = Math.min(.34, 1.25 * (4.2 / n) ** (1 / 3)), it = Math.max(4, Math.min(60, Math.floor(6e7 / (n * n)))); let P = N.map((d, i) => d.p.map((v, a) => v + .004 * Math.sin(i * 12.9 + a * 4.1)));
    for (let k = 0; k < it; k++) {
      const M = P.map((p, i) => p.map((v, a) => (N[i].p[a] - v) * .05));
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const dx = P[i][0] - P[j][0], dy = P[i][1] - P[j][1], dz = P[i][2] - P[j][2], d2 = dx * dx + dy * dy + dz * dz; if (d2 >= sep * sep) continue; const d = Math.sqrt(d2) || 1e-6, f = (sep - d) / d * .22; M[i][0] += dx * f; M[i][1] += dy * f; M[i][2] += dz * f; M[j][0] -= dx * f; M[j][1] -= dy * f; M[j][2] -= dz * f; }
      P = P.map((p, i) => p.map((v, a) => v + Math.max(-.08, Math.min(.08, M[i][a]))));
    }
    // 2. network: each sound is linked to the one before it and to its two most similar earlier sounds
    A.links = []; let lastLabel = -9;
    N.forEach((d, i) => {
      d.q = P[i]; d.ph = i * 2.399; const prev = N[i - 1], seq = prev && d.t - prev.t - prev.dur < .6; let b1 = -1, b2 = -1, m1 = 1e9, m2 = 1e9;
      for (let j = 0; j < i; j++) { const m = dist(P[i], P[j]); if (m < m1) { b2 = b1; m2 = m1; b1 = j; m1 = m; } else if (m < m2) { b2 = j; m2 = m; } }
      d.from = seq ? prev.q : b1 >= 0 ? P[b1] : P[i].map(v => v * .4); // a new bubble slides out of this place
      if (seq) A.links.push([i - 1, i, 1]); for (const [b, m] of [[b1, m1], [b2, m2]]) if (b >= 0 && m < sep * 3 && !(seq && b === i - 1)) A.links.push([b, i, .75 * (1 - m / (sep * 3)) + .15]);
      d.label = d.loud > .25 && d.t - lastLabel > .45; if (d.label) lastLabel = d.t;
    });
    // 3. camera: keeps the bubbles heard so far in the picture, changing slowly
    A.track = []; const c = [0, 0, 0]; let r = .7, k = 0, g = null; const T = .05, lo = [9, 9, 9], hi = [-9, -9, -9];
    for (let t = 0; t <= A.dur + T; t += T) {
      while (k < n && N[k].t <= t + .35) { for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], P[k][a]); hi[a] = Math.max(hi[a], P[k][a]); } k++; }
      if (k) { const w = [0, 1, 2].map(a => (lo[a] + hi[a]) / 2); let R = .5; for (let j = 0; j < k; j++) R = Math.max(R, dist(P[j], w) + .06); if (!g) { g = [...w, R]; c.splice(0, 3, ...w); r = R; } g = g.map((v, a) => v + ([...w, R][a] - v) * T / .55); for (let a = 0; a < 3; a++) c[a] += (g[a] - c[a]) * T / .55; r += (g[3] - r) * T / .55; }
      A.track.push([...c, r]);
    }
    if (g) { const f = A.track.findIndex((_, i) => i * T + .35 >= N[0].t); for (let i = 0; i < f; i++) A.track[i] = A.track[f]; }
  }
  drawSpheres(ctx, W, H, S, t, o, view, lo, hi, ink) { // "Spheres" style: shaded balls, white pop, time links only, fixed camera
    const N = this.A.nodes, D = 4.7 * Math.max(1, 1.22 * H / W) / view.zoom, f = H / (2 * Math.tan(16 * Math.PI / 180)), ya = (view.yaw + o.spin * t) * Math.PI / 180, pi = view.pitch * Math.PI / 180, sy = Math.sin(ya), cy = Math.cos(ya), sp = Math.sin(pi), cp = Math.cos(pi), V = [], y0 = o.title ? .12 : 0;
    for (const d of N) {
      const a = t - d.t; if (a < 0) break; const [px, py, pz] = d.p, x = px * cy - pz * sy, z0 = px * sy + pz * cy, y = py * cp - z0 * sp, z = py * sp + z0 * cp, s = f / Math.max(.3, D - z), age = Math.exp(-a / o.memory);
      const r = s * o.size * (.012 + .088 * d.loud ** 1.5) * (.2 + .8 * age) * (1 + .75 * Math.exp(-a / .16)) * Math.min(1, a / .03 + .3), w = Math.min(1, 1.25 * Math.exp(-a / .14)), c = ramp((d[o.colorBy] - lo) / (hi - lo), o.colors);
      V.push({ d, a, x: W / 2 + x * s, y: H / 2 - (y + y0) * s, z, r, c, q: c.map(v => v + (1 - v) * w) });
    }
    if (o.lines) { ctx.lineWidth = Math.max(.8, S / 850); for (let i = 1; i < V.length; i++) { const p = V[i - 1], v = V[i]; if (v.d.t - p.d.t - p.d.dur >= .6) continue; ctx.strokeStyle = css(v.c.map((q, k) => (q + p.c[k]) / 2), .75 * (.1 + .8 * Math.exp(-v.a / (o.memory * .8)))); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(v.x, v.y); ctx.stroke(); } }
    for (const v of [...V].sort((a, b) => a.z - b.z)) {
      if (v.r < .2) continue; if (v.r < 1.5) ctx.fillStyle = css(v.q); else { const g = ctx.createRadialGradient(v.x - v.r * .3, v.y - v.r * .42, v.r * .04, v.x - v.r * .12, v.y - v.r * .18, v.r * 1.22); g.addColorStop(0, css(v.q.map(c => c + (1 - c) * .42))); g.addColorStop(.28, css(v.q)); g.addColorStop(.7, css(v.q.map(c => c * .86))); g.addColorStop(1, css(v.q.map(c => c * .55))); ctx.fillStyle = g; }
      ctx.beginPath(); ctx.arc(v.x, v.y, v.r, 0, 7); ctx.fill();
    }
    if (!o.labels) return; ctx.fillStyle = ink; ctx.textBaseline = 'middle'; const used = [];
    for (const { d, x, y, r } of V.filter(v => v.r > S * .0085).sort((a, b) => b.r - a.r).slice(0, 80)) { // largest first; numbers never cover each other
      const fs = Math.min(S * .026, Math.max(S * .0095, r * .62)), bx = r + fs * 2.7, by = r + fs; if (used.length >= 26 || used.some(u => Math.abs(u[0] - x) < (u[2] + bx) * .72 && Math.abs(u[1] - y) < (u[3] + by) * .62)) continue; used.push([x, y, bx, by]);
      ctx.font = `${fs}px ${FONTR}`; ctx.globalAlpha = Math.min(1, .55 + r / (S * .05)); ctx.textAlign = 'center'; ctx.fillText((d.spr / 1000).toFixed(2) + 'K', x, y - r - fs * .65); ctx.textAlign = 'right'; ctx.fillText(d.fla.toFixed(3), x - r - fs * .3, y); ctx.textAlign = 'left'; ctx.fillText((d.cen / 1000).toFixed(2) + 'K', x + r + fs * .3, y);
    } ctx.globalAlpha = 1;
  }
  drawMap(ctx, R, t, o, view) {
    const A = this.A, [, , , ink, dim] = BG[o.bg], W = R.w, H = R.h, S = Math.min(W, H * 1.2), N = A.nodes, light = o.bg === 'white' || o.bg === 'gray';
    ctx.save(); ctx.beginPath(); ctx.rect(R.x, R.y, W, H); ctx.clip(); ctx.translate(R.x, R.y); const m = S * .055, [lo, hi] = colorScale(A, o);
    if (N.length && o.style === 'spheres') this.drawSpheres(ctx, W, H, S, t, o, view, lo, hi, ink);
    else if (N.length) {
      const u = Math.max(0, Math.min(A.track.length - 1.001, t / .05)), i0 = Math.floor(u), T = A.track[i0].map((v, a) => v + (A.track[Math.min(i0 + 1, A.track.length - 1)][a] - v) * (u - i0)), rad = T[3];
      const left = o.bar ? S * .15 : 0, cx = left + (W - left) / 2, cy = H / 2 - (o.title ? H * .05 : 0), unit = Math.min((W - left) * .46, H * (o.title ? .4 : .455)) / rad * view.zoom, D = rad * 4.2;
      const ya = (view.yaw + o.spin * t) * Math.PI / 180, pi = view.pitch * Math.PI / 180, sy = Math.sin(ya), cyw = Math.cos(ya), sp = Math.sin(pi), cp = Math.cos(pi), V = [];
      for (let i = 0; i < N.length; i++) {
        const d = N[i], a = t - d.t; if (a < 0) break;
        const e = spring(a), p = d.q.map((q, k) => d.from[k] + (q - d.from[k]) * e - T[k] + rad * .006 * Math.sin(t * (1.05 + .2 * k) + d.ph * (k + 1)));
        const x = p[0] * cyw - p[2] * sy, z0 = p[0] * sy + p[2] * cyw, y = p[1] * cp - z0 * sp, z = p[1] * sp + z0 * cp, per = D / Math.max(D * .25, D - z), age = Math.exp(-a / o.memory), fresh = Math.exp(-a / .45) * smooth(a / .08);
        V.push({ d, a, x: cx + x * unit * per, y: cy - y * unit * per, z, dep: Math.min(1, Math.max(0, .5 + z / rad / 2)), age, fresh, r: S * o.size * (.0044 + .0165 * d.loud ** 1.4) * (.42 + .58 * age) * (1 + .55 * fresh) * per * Math.max(0, spring(a, 1.7)), q: ramp((d[o.colorBy] - lo) / (hi - lo), o.colors) });
      }
      if (o.lines) for (const [i, j, w] of A.links) { // thin links
        const a = V[i], b = V[j]; if (!b) continue; const al = w * smooth(b.a / .35) * (.3 + .55 * b.age) * (.45 + .55 * (a.dep + b.dep) / 2) * (light ? 1.25 : 1); if (al < .012) continue;
        ctx.strokeStyle = css(a.q.map((v, k) => (v + b.q[k]) / 2), Math.min(1, al)); ctx.lineWidth = Math.max(.7, S / 760) * (1 + .9 * b.fresh); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      for (const v of [...V].sort((a, b) => a.z - b.z)) {
        if (v.r < .15) continue;
        if (v.fresh > .02) { const R2 = v.r * 2.6, g = ctx.createRadialGradient(v.x, v.y, v.r * .6, v.x, v.y, R2); g.addColorStop(0, css(v.q, .42 * v.fresh)); g.addColorStop(1, css(v.q, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(v.x, v.y, R2, 0, 7); ctx.fill(); }
        const w = .35 * v.fresh; ctx.fillStyle = css(v.q.map(c => c + (1 - c) * w), Math.min(1, (.5 + .3 * v.age + .2 * v.fresh) * (.62 + .38 * v.dep) + (light ? .12 : 0))); ctx.beginPath(); ctx.arc(v.x, v.y, v.r, 0, 7); ctx.fill();
      }
      if (o.labels) { ctx.fillStyle = ink; ctx.textBaseline = 'middle'; const fs = S * .0165; ctx.font = `${fs}px ${FONTR}`; for (const { d, a, x, y, r } of V) { if (!d.label || a > 2) continue; ctx.globalAlpha = .9 * smooth(a / .25) * smooth((2 - a) / .8); ctx.textAlign = 'center'; ctx.fillText((d.spr / 1000).toFixed(2) + 'K', x, y - r - fs * .8); ctx.textAlign = 'right'; ctx.fillText(d.fla.toFixed(3), x - r - fs * .4, y); ctx.textAlign = 'left'; ctx.fillText((d.cen / 1000).toFixed(2) + 'K', x + r + fs * .4, y); } ctx.globalAlpha = 1; }
    }
    ctx.textBaseline = 'middle';
    if (o.bar) {
      const bw = S * .014, bh = Math.min(H * .5, S * .5), bx = m, by = (H - bh) / 2 - (o.title ? H * .03 : 0), g = ctx.createLinearGradient(0, by + bh, 0, by);
      for (let i = 0; i <= 40; i++) g.addColorStop(i / 40, css(ramp(i / 40, o.colors))); ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, bw / 2); ctx.fill();
      const [nm, un] = COLOR_BY[o.colorBy], fs = S * .0155; ctx.fillStyle = dim; ctx.font = `${fs}px ${FONTR}`; ctx.textAlign = 'left';
      for (let i = 0; i <= 5; i++) { const v = lo + (hi - lo) * i / 5; ctx.fillText((un === 'kHz' ? (v / 1000).toFixed(hi - lo < 2000 ? 2 : 1) : v.toFixed(un === 's' && hi < 20 ? 1 : 0)) + ' ' + un, bx + bw + fs * .5, by + bh - bh * i / 5); }
      ctx.save(); ctx.translate(bx - fs * .9, by + bh / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.letterSpacing = fs * .22 + 'px'; ctx.fillText(nm, 0, 0); ctx.restore();
    }
    if (o.title) { let fs = S * .06; ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.font = `300 ${fs}px ${FONT}`; const w = ctx.measureText(o.title).width; if (w > W * .88) { fs *= W * .88 / w; ctx.font = `300 ${fs}px ${FONT}`; } ctx.fillText(o.title, W / 2, H - S * .065); }
    if (o.credit) { ctx.fillStyle = ink; ctx.globalAlpha = .85; ctx.textAlign = 'right'; ctx.font = `${S * .022}px ${FONTR}`; ctx.fillText(o.credit, W - m, m); ctx.globalAlpha = 1; }
    ctx.restore();
  }
  heat(ctx, x, y, w, h, t, rows, paint, name, o, legend, yl) { // scrolling time picture, now = right edge
    const span = 5.5, cols = Math.round(span / HOP_S), c = this.tmp ||= document.createElement('canvas'), dim = '#ffffff', fs = Math.min(h * .085, w * .034); c.width = cols; c.height = rows;
    const g = c.getContext('2d', { willReadFrequently: true }), im = g.createImageData(cols, rows), f1 = Math.floor(t / HOP_S), A = this.A;
    for (let i = 0; i < cols; i++) { const f = f1 - cols + 1 + i; if (f < 0 || f >= A.nF) continue; for (let r = 0; r < rows; r++) paint(f, r, im.data, ((rows - 1 - r) * cols + i) * 4); }
    g.putImageData(im, 0, 0); const ty = y + fs * 1.6, ph = h - fs * 3.4, sw = w - (yl ? fs * 2.6 : 0);
    ctx.imageSmoothingEnabled = true; ctx.drawImage(c, x, ty, sw, ph); ctx.fillStyle = dim; ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = Math.max(1, fs * .06);
    ctx.beginPath(); ctx.moveTo(x, ty + ph); ctx.lineTo(x + sw, ty + ph); ctx.lineTo(x + sw, ty); ctx.stroke();
    ctx.font = `italic ${fs}px ${FONTR}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillText(name, x, y + fs * .6); ctx.font = `${fs * .85}px ${FONTR}`;
    for (let s = Math.ceil(Math.max(0, t - span)); s <= t; s++) { const px = x + sw * (1 - (t - s) / span); ctx.textAlign = 'center'; if (px > x + fs && px < x + sw - fs) ctx.fillText(s + ' s', px, ty + ph + fs * .95); }
    if (yl) { ctx.textAlign = 'left'; for (const [u, s] of yl) ctx.fillText(s, x + sw + fs * .35, ty + ph * (1 - u)); }
    if (legend) { ctx.textAlign = 'right'; let rx = x + sw; for (const [col, s] of legend) { ctx.fillStyle = dim; ctx.fillText(s, rx, y + fs * .6); rx -= ctx.measureText(s).width + fs * 2.2; ctx.fillStyle = col; ctx.fillRect(rx + fs * .3, y + fs * .3, fs * 1.6, fs * .6); rx -= fs * .5; } }
  }
  drawPanels(ctx, R, t, o, which) {
    const A = this.A, F = A.F; ctx.fillStyle = BG[o.bg][2]; ctx.fillRect(R.x, R.y, R.w, R.h);
    if (which[0] === 'wave') { const p = R.h * .16; drawWaveform(ctx, R.x + p, R.y + p, R.w - 2 * p, R.h - 2 * p, t, A, o, Math.min(R.w, R.h * 8) / 420); return; }
    const cep = (f, r, d, k) => { const v = F.db[f] < A.thr - 6 ? 0 : F.cep[f * NCEP + r] * (.5 + .12 * r) / A.cepMax; d[k] = v > 0 ? 255 : 95; d[k + 1] = v > 0 ? 85 : 95; d[k + 2] = v > 0 ? 85 : 255; d[k + 3] = Math.min(1, Math.abs(v)) * 255; };
    const chr = (f, r, d, k) => { const v = Math.min(1, Math.max(0, (10 * Math.log10(F.chr[f * NCHR + r] / A.chrMax + 1e-9) + 38) / 38)); const q = v < .6 ? [95 + 160 * Math.max(0, v - .3) / .3, 80, 255 - 40 * Math.max(0, v - .3) / .3] : v < .85 ? [255, 80 + 60 * (v - .6) / .25, 215 * (1 - (v - .6) / .25)] : [255 - 180 * (v - .85) / .15, 140 + 115 * (v - .85) / .15, 40]; d[k] = q[0]; d[k + 1] = q[1]; d[k + 2] = q[2]; d[k + 3] = Math.min(1, v * 2.2) * 255; };
    const spec = (f, r, d, k) => { const v = Math.min(1, Math.max(0, (F.spec[f * NSPEC + r] - A.peak + 55) / 55)), q = v < .35 ? [40 + 60 * v / .35, 30 + 30 * v / .35, 120 + 135 * v / .35] : v < .7 ? [100 + 155 * (v - .35) / .35, 60 - 20 * (v - .35) / .35, 255 - 215 * (v - .35) / .35] : [255, 40 + 215 * (v - .7) / .3, 40]; d[k] = q[0]; d[k + 1] = q[1]; d[k + 2] = q[2]; d[k + 3] = Math.min(1, v * 3) * 255; };
    const khz = u => (A.fmin * (A.fmax / A.fmin) ** u / 1000), yl = [.03, .35, .67, .97].map(u => [u, khz(u) < 1 ? khz(u).toFixed(1) + 'k' : khz(u).toFixed(1) + 'k']);
    const items = { cep: [NCEP, cep, 'CEPSTROGRAM', [['#ff5555', 'POSITIVE'], ['#5f5fff', 'NEGATIVE']], null], chr: [NCHR, chr, 'CHROMAGRAM', null, [0, 3, 6, 9].map(i => [(i * 3 + 1.5) / 36, ['A', 'C', 'D#', 'F#'][i / 3]])], spec: [NSPEC, spec, 'SPECTROGRAM', null, yl] };
    const p = Math.min(R.w, R.h) * .08, horiz = which.length > 1 && R.w > R.h * 1.35, n = which.length;
    which.forEach((k, i) => { const w = horiz ? (R.w - p * (n + 1)) / n : R.w - 2 * p, h = horiz ? R.h - 1.5 * p : (R.h - p * (n + .8)) / n; this.heat(ctx, horiz ? R.x + p + i * (w + p) : R.x + p, horiz ? R.y + p * .8 : R.y + p * .8 + i * (h + p), w, h, t, items[k][0], items[k][1], items[k][2], o, items[k][3], items[k][4]); });
  }
  // pic: {img,w,h} original video frame / attached picture, or null
  draw(ctx, W, H, t, o, view, pic) {
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, BG[o.bg][0]); g.addColorStop(1, BG[o.bg][1]); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); if (!this.A) return;
    const wide = W > H * 1.2, side = o.layout === 'side'; let which = { none: [], wave: ['wave'], cepchr: ['cep', 'chr'], spec: ['spec'], all: ['spec', 'cep', 'chr'] }[o.panels] || []; const thin = which[0] === 'wave';
    const image = R => { if (!pic) return; const s = (R.cover ? Math.max : Math.min)(R.w / pic.w, R.h / pic.h), w = pic.w * s, h = pic.h * s; ctx.save(); ctx.beginPath(); ctx.rect(R.x, R.y, R.w, R.h); ctx.clip(); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(pic.img, R.x + (R.w - w) / 2, R.y + (R.h - h) / 2, w, h); ctx.restore(); };
    if (!side) { const h = which.length ? Math.round(H * (thin ? .14 : wide ? .25 : .2)) : 0; this.drawMap(ctx, { x: 0, y: 0, w: W, h: H - h }, t, o, view); if (h) this.drawPanels(ctx, { x: 0, y: H - h, w: W, h }, t, o, which); return; }
    if (thin) { const h = Math.round(H * .13); this.drawPanels(ctx, { x: 0, y: H - h, w: W, h }, t, o, which); H -= h; which = []; } // the wave runs under both sides
    if (!pic && !which.length) which = ['spec']; // sound-only file: its spectrogram takes the place of the video
    if (wide) {
      const x = Math.round(W / 2); this.drawMap(ctx, { x: 0, y: 0, w: x, h: H }, t, o, view);
      const vh = !pic ? 0 : which.length ? Math.round(Math.min(H * .62, x * pic.h / pic.w)) : H; if (pic) image({ x, y: 0, w: W - x, h: vh }); if (vh < H) this.drawPanels(ctx, { x, y: vh, w: W - x, h: H - vh }, t, o, which);
    } else {
      const m = Math.round(H * (which.length ? .57 : .62)), vh = pic ? Math.round(which.length ? H * .245 : H - m) : 0; this.drawMap(ctx, { x: 0, y: 0, w: W, h: m }, t, o, view);
      if (which.length) this.drawPanels(ctx, { x: 0, y: m, w: W, h: H - m - vh }, t, o, which); if (pic) image({ x: 0, y: H - vh, w: W, h: vh, cover: true });
    }
  }
}
