import { analyse, demoSound } from './analysis.js';
import { SonoScene, drawWaveform } from './scene.js';
import { MAXLEN, loadSound, slice, mono, exportVideo, frameSource, inspect } from './media.js';
const $ = id => document.getElementById(id), KEY = 'sonoweb1', VERSION = '1.0.0';
const DEF = { layout: 'map', shape: '16:9', res: '1080', fps: '60', panels: 'wave', style: 'network', preset: 'bird', colorBy: 'spr', colors: 'soft', bg: 'dark', spin: 12, size: 1, memory: 7, lines: true, labels: true, bar2: true, space: 'pca', detail: 1, sens: 10, colorMax: '', credit: '' };
const BAND = { bird: [900, 14000], voice: [70, 9000], full: [40, 20000] };
let S = { ...DEF }; try { S = { ...DEF, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { }
const items = []; let cur = null, playing = null, pos = 0, busy = false, stopFlag = false, scene, dirty = true, jobNo = 0;
const view = { yaw: 25, pitch: 14, zoom: 1 }, cv = $('cv'), ctx = cv.getContext('2d', { alpha: false });
let ac = null; const audio = () => ac ||= new AudioContext();
const say = (m, err) => { $('msg').textContent = m; $('msg').className = err ? 'err' : ''; };
const num = v => +v || 0, dims = () => { const r = +S.res; return S.shape === '16:9' ? [r * 16 / 9, r] : S.shape === '9:16' ? [r, r * 16 / 9] : [r, r]; };
const opts = it => ({ style: S.style, layout: S.layout, panels: S.panels, bg: S.bg, colorBy: S.colorBy, colors: S.colors, spin: num(S.spin), size: num(S.size), memory: num(S.memory), lines: S.lines, labels: S.labels, bar: S.bar2, colorMax: num(S.colorMax), credit: S.credit, title: it.title });
const clean = s => s.replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, ' ').replace(/ +/g, ' ').trim() || 'Sound';

function syncUI() { for (const k in DEF) { const e = $(k); if (e.type === 'checkbox') { S[k] = !!S[k]; e.checked = S[k]; } else { e.value = S[k]; if (e.value !== String(S[k])) { S[k] = DEF[k]; e.value = DEF[k]; } } } } // unknown saved values fall back to the default
function store() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { } }
function buttons() { const ok = cur?.A && !busy; for (const k of ['save', 'png', 'csv', 'play']) $(k).disabled = !ok; $('saveAll').disabled = busy || items.length < 2; $('attach').disabled = !cur || busy; for (const k of ['add', 'rec', 'demo', 'title', 't0', 't1', 'layout', 'shape', 'res', 'fps', 'panels', 'preset', 'space', 'detail', 'sens']) $(k).disabled = busy; $('busy').hidden = !busy; $('empty').hidden = !!items.length; cv.hidden = !items.length; }
function list() { $('list').replaceChildren(...items.map(it => { const li = document.createElement('li'); li.className = it === cur ? 'on' : ''; const b = document.createElement('button'); b.className = 'n'; b.textContent = it.name; b.title = it.name; b.onclick = () => !busy && select(it); const s = document.createElement('small'); s.textContent = (it.video ? 'video ' : '') + it.buffer.duration.toFixed(0) + ' s'; const x = document.createElement('button'); x.textContent = '×'; x.setAttribute('aria-label', 'Remove ' + it.name); x.onclick = () => { if (busy) return; pause(); items.splice(items.indexOf(it), 1); if (it.el?.src) URL.revokeObjectURL(it.el.src); if (cur === it) { cur = null; if (items.length) select(items[0]); else { say(''); $('time').textContent = '0.0 / 0.0 s'; $('title').value = ''; const w = $('wave'); w.getContext('2d').clearRect(0, 0, w.width, w.height); } } list(); buttons(); }; li.append(b, s, x); return li; })); }

export async function addItem(name, buffer, file, isVideo) {
  const it = { name, title: '', buffer, t0: 0, t1: Math.min(buffer.duration, 60), video: isVideo, visual: isVideo ? { file, isImage: false, follows: true } : null };
  if (buffer.duration > 60) it.note = 'Long sound: the first 60 s are used. Change “From” and “To” to choose another part.';
  await prepVisual(it); items.push(it); return it;
}
async function prepVisual(it) { // for the live preview
  it.el = null; if (!it.visual) return;
  if (it.visual.isImage) { const b = await createImageBitmap(it.visual.file); it.el = { img: b, w: b.width, h: b.height, still: true }; return; }
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = URL.createObjectURL(it.visual.file); v.onseeked = v.onloadeddata = () => dirty = true; it.el = v;
}
const visTime = (it, t) => t + (it.visual?.follows ? it.t0 : 0);
const preview = it => { const e = it.el; if (!e) return null; if (e.still) return e; return e.readyState >= 2 ? { img: e, w: e.videoWidth, h: e.videoHeight } : null; };
async function addFiles(files) {
  let first = null; for (const f of files) { say('Reading ' + f.name + '…'); try { const { buffer, video, cutoff } = await loadSound(f); const it = await addItem(f.name, buffer, f, video); if (cutoff) it.note = `Only the first ${MAXLEN / 60} minutes of this file were read; the first 60 s are used. Change “From” and “To” to choose another part.`; first ||= it; list(); buttons(); } catch (e) { say(f.name + ': ' + e.message, 1); await new Promise(r => setTimeout(r, 1500)); } }
  if (first) await select(first);
}
async function prepare(it) { // analyse if settings changed
  const [fmin, fmax] = BAND[S.preset], a = { fmin, fmax, sens: num(S.sens), detail: num(S.detail), space: S.space }, key = JSON.stringify([a, it.t0, it.t1]);
  if (it.key === key && it.A) return; const cut = slice(it.buffer, it.t0, it.t1), my = ++jobNo;
  const A = await analyse(mono(cut), cut.sampleRate, a, p => { if (my === jobNo) say('Analyzing ' + Math.round(p * 100) + '%'); }); if (my !== jobNo && !busy) return; it.cut = cut; it.A = A; it.key = key;
}
async function select(it) {
  pause(); cur = it; pos = 0; $('title').value = it.title; $('t0').value = +it.t0.toFixed(2); $('t1').value = +it.t1.toFixed(2); list(); buttons(); await refresh();
}
async function refresh() {
  const it = cur; if (!it) return; pause(); await prepare(it); if (cur !== it || !it.A) return; scene.setData(it.A); pos = Math.min(pos, it.A.dur); if (!pos) { pos = Math.min(it.A.dur * .6, 8); it.intro = true; } seekVis(); dirty = true; buttons();
  say(it.A.nodes.length ? `${it.A.nodes.length} sound points in ${it.A.dur.toFixed(1)} s. Drag the network to turn it, scroll or pinch to zoom. ${it.note || ''}` : 'No clear sound found in this part. Try “Everything” as sound type, or lower “Ignore noise”.', !it.A.nodes.length);
}
function seekVis() { const v = cur?.el; if (v && !v.still) v.currentTime = Math.min(visTime(cur, pos), (v.duration || 1e9) - .01); }
function play() { const c = audio(); c.resume(); if (cur.intro || pos >= cur.A.dur - .05) pos = 0; cur.intro = false; const s = c.createBufferSource(); s.buffer = cur.cut; s.connect(c.destination); s.start(0, pos); playing = { s, c0: c.currentTime, p0: pos, k: pos, w: performance.now() }; seekVis(); if (cur.el && !cur.el.still) cur.el.play().catch(() => { }); $('play').textContent = 'Pause'; }
function pause() { if (!playing) return; pos = now(); playing.s.stop(); playing = null; if (cur?.el && !cur.el.still) cur.el.pause(); $('play').textContent = 'Play'; dirty = true; }
const now = () => { if (!playing) return pos; const a = playing.p0 + ac.currentTime - playing.c0, w = performance.now(); playing.k += (w - playing.w) / 1000; playing.w = w; const e = a - playing.k; playing.k += Math.abs(e) > .15 ? e : e * .04; return Math.max(0, Math.min(cur.A.dur, playing.k)); }; // steady clock: audio time comes in small jumps, so follow the screen clock and correct gently
const stageFit = () => { const s = $('stage'), [W, H] = dims(), k = Math.min((s.clientWidth - 32) / W, (s.clientHeight - 32) / H), w = Math.max(40, W * k), h = Math.max(40, H * k), q = Math.min(devicePixelRatio, 1920 / Math.max(w, h)); return [w, h, Math.round(w * q), Math.round(h * q)]; };
function fitCanvas() { const [a, b, w, h] = stageFit(); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } if (cv.style.width !== a + 'px') cv.style.width = a + 'px'; if (cv.style.height !== b + 'px') cv.style.height = b + 'px'; return [w, h]; }
function drawWave(t) { const c = $('wave'), D = devicePixelRatio, w = Math.round(c.clientWidth * D), h = Math.round(46 * D), g = c.getContext('2d'); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } g.clearRect(0, 0, w, h); g.fillStyle = '#343941'; g.fillRect(0, h / 2 - D / 2, w, D); drawWaveform(g, 0, 2 * D, w, h - 4 * D, t, cur.A, opts(cur), 2.2 * D); g.fillStyle = '#ffd21f'; g.fillRect(t / cur.A.dur * (w - 2 * D), 0, 2 * D, h); }
function loop() {
  requestAnimationFrame(loop); if (busy || !cur?.A || (!playing && !dirty)) return; dirty = false; const t = now();
  const [w, h] = fitCanvas(); scene.draw(ctx, w, h, t, opts(cur), view, S.layout === 'side' ? preview(cur) : null); $('time').textContent = `${t.toFixed(1)} / ${cur.A.dur.toFixed(1)} s`; drawWave(t);
  if (playing && t >= cur.A.dur - .01) { pause(); pos = cur.A.dur; }
}
async function runExport(it, handle, label = '') {
  await prepare(it); if (!it.A.nodes.length) throw new Error('no clear sound found, so there is nothing to save.'); scene.setData(it.A); const [W, H] = dims(), t0 = performance.now(); $('empty').hidden = true;
  return exportVideo({ buffer: it.cut, t0: it.t0, scene, o: opts(it), view: { ...view }, W, H, fps: +S.fps, visual: S.layout === 'side' ? it.visual : null, handle, cancelled: () => stopFlag, onProgress: (p, c) => { $('prog').firstChild.style.width = p * 100 + '%'; const el = (performance.now() - t0) / 1000; say(`${label}Saving “${it.title || base(it)}” ${Math.round(p * 100)}%${p > .04 && p < 1 ? `, about ${Math.ceil(el / p - el)} s left` : ''}`); if (c) { const [w, h] = fitCanvas(); ctx.drawImage(c, 0, 0, w, h); } } });
}
const base = it => it.name.replace(/\.[a-z0-9]{2,5}$/i, '');
const outName = it => `${clean(it.title || base(it))} - ${S.layout === 'map' ? 'network' : 'side by side'} ${S.shape.replace(':', 'x')}.mp4`;
const dl = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
const codecNote = r => r.vc !== 'avc' || r.ac !== 'aac' ? ` (${r.vc} + ${r.ac}: opens in Chrome, Edge and VLC)` : '';
async function begin(fn) { pause(); busy = true; stopFlag = false; $('prog').firstChild.style.width = 0; buttons(); try { await fn(); } catch (e) { console.error(e); say(e.cancelled ? 'Stopped. The unfinished video was not kept.' : 'Could not save: ' + e.message, !e.cancelled); } busy = false; if (cur) { await prepare(cur); scene.setData(cur.A); } dirty = true; buttons(); }
async function saveOne() {
  const it = cur; let h = null; pause();
  if (window.showSaveFilePicker) try { h = await showSaveFilePicker({ id: 'sonoweb', startIn: 'videos', suggestedName: outName(it), types: [{ description: 'MP4 video', accept: { 'video/mp4': ['.mp4'] } }] }); } catch (e) { if (e.name === 'AbortError') return; }
  begin(async () => { const r = await runExport(it, h); if (r.blob) dl(r.blob, outName(it)); say(`Saved: ${h ? h.name : outName(it) + ' (Downloads folder)'}${codecNote(r)}`); });
}
async function saveAll() {
  let dir = null; pause(); if (window.showDirectoryPicker) try { dir = await showDirectoryPicker({ id: 'sonowebAll', startIn: 'videos', mode: 'readwrite' }); } catch (e) { if (e.name === 'AbortError') return; }
  begin(async () => {
    let n = 0; const bad = [], used = new Set(); for (const it of items) {
      let nm = outName(it), k = 2, h = null; const taken = async n => used.has(n) || (dir && await dir.getFileHandle(n).then(() => true, e => e.name !== 'NotFoundError')); while (await taken(nm)) nm = outName(it).replace(/\.mp4$/, ` ${k++}.mp4`); used.add(nm); // existing files are never replaced
      try { h = dir ? await dir.getFileHandle(nm, { create: true }) : null; const r = await runExport(it, h, `${n + bad.length + 1} of ${items.length}: `); if (r.blob) dl(r.blob, nm); n++; } catch (e) { if (h) await dir.removeEntry(nm).catch(() => { }); if (e.cancelled) throw e; bad.push(it.name + ': ' + e.message); }
    } say(`${n} of ${items.length} videos saved.${bad.length ? ' Not saved: ' + bad.join('; ') : ''}`, bad.length);
  });
}
// ---------- controls
for (const k in DEF) $(k).addEventListener('input', e => { const el = e.target; S[k] = el.type === 'checkbox' ? el.checked : el.value; if (k === 'style') { [S.colors, S.bg] = S.style === 'spheres' ? ['bright', 'gray'] : ['soft', 'dark']; syncUI(); } store(); dirty = true; if (['preset', 'space', 'detail', 'sens'].includes(k)) { clearTimeout(refresh.t); refresh.t = setTimeout(refresh, 250); } });
$('title').oninput = e => { if (cur) { cur.title = e.target.value; dirty = true; } };
for (const k of ['t0', 't1']) $(k).onchange = () => { if (!cur) return; const D = cur.buffer.duration, a = Math.min(Math.max(0, num($('t0').value)), Math.max(0, D - .5)), b = Math.min(D, Math.max(a + .5, num($('t1').value) || D)); cur.t0 = a; cur.t1 = b; cur.note = ''; $('t0').value = +a.toFixed(2); $('t1').value = +b.toFixed(2); pos = 0; refresh(); };
$('add').onclick = () => $('file').click(); $('file').onchange = async e => { const f = [...e.target.files]; e.target.value = ''; await addFiles(f); };
$('attach').onclick = () => $('pic').click(); $('pic').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f || !cur) return; const old = cur.visual; cur.visual = { file: f, isImage: f.type.startsWith('image/'), follows: false }; try { await prepVisual(cur); S.layout = 'side'; syncUI(); store(); seekVis(); dirty = true; say(f.name + ' will be shown beside the network.'); } catch { cur.visual = old; await prepVisual(cur); say('That picture cannot be read.', 1); } };
$('demo').onclick = $('demo2').onclick = async () => { if (!busy) select(await makeDemo()); }; $('add2').onclick = () => $('file').click();
$('ver').textContent = VERSION; $('help').onclick = () => $('about').showModal(); $('closeHelp').onclick = () => $('about').close(); $('about').onclick = e => { if (e.target === $('about')) $('about').close(); };
cv.addEventListener('keydown', e => { const k = { ArrowLeft: ['yaw', 5], ArrowRight: ['yaw', -5], ArrowUp: ['pitch', 5], ArrowDown: ['pitch', -5] }[e.key]; if (k) { view[k[0]] += k[1]; view.pitch = Math.max(-85, Math.min(85, view.pitch)); } else if (e.key === '+' || e.key === '=') view.zoom = Math.min(3, view.zoom * 1.1); else if (e.key === '-') view.zoom = Math.max(.4, view.zoom / 1.1); else return; e.preventDefault(); dirty = true; });
async function makeDemo() { const { x, sr } = demoSound(), b = new AudioBuffer({ length: x.length, numberOfChannels: 1, sampleRate: sr }); b.copyToChannel(x, 0); return addItem('Demo bird (synthetic)', b, null, false); }
let rec = null; $('rec').onclick = async () => {
  if (rec) { rec.stop(); return; } try {
    const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }), ch = []; pause(); rec = new MediaRecorder(st, { audioBitsPerSecond: 256000 }); rec.ondataavailable = e => ch.push(e.data);
    rec.onstop = () => { st.getTracks().forEach(t => t.stop()); const n = new Date(), nm = `Recording ${n.toISOString().slice(0, 10)} ${String(n.getHours()).padStart(2, '0')}${String(n.getMinutes()).padStart(2, '0')}.webm`; rec = null; $('rec').textContent = 'Record'; const f = new File(ch, nm, { type: 'audio/webm' }); dl(f, nm); addFiles([f]); }; rec.start(); $('rec').textContent = 'Stop recording'; say('Recording… The recording is also saved in Downloads.');
  } catch { rec = null; say('The microphone is not available or was not allowed.', 1); }
};
$('play').onclick = () => playing ? pause() : play(); $('save').onclick = saveOne; $('saveAll').onclick = saveAll; $('stop').onclick = () => stopFlag = true; $('reset').onclick = () => { S = { ...DEF }; Object.assign(view, { yaw: 25, pitch: 14, zoom: 1 }); syncUI(); store(); refresh(); };
$('png').onclick = async () => { pause(); const [W, H] = dims(), c = document.createElement('canvas'); c.width = W; c.height = H; let p = null; if (S.layout === 'side' && cur.visual) { const f = await frameSource(cur.visual.file, cur.visual.isImage); p = await f.get(visTime(cur, pos)); scene.draw(c.getContext('2d'), W, H, pos, opts(cur), view, p); f.close(); } else scene.draw(c.getContext('2d'), W, H, pos, opts(cur), view, null); c.toBlob(b => { dl(b, clean(cur.title || base(cur)) + ' - SonoWeb.png'); say('Picture saved in Downloads.'); }); dirty = true; };
$('csv').onclick = () => { const r = ['time_s,duration_s,loudness_dB,centroid_Hz,spread_Hz,flatness,crest_dB,dominant_Hz,x,y,z', ...cur.A.nodes.map(d => [(d.t + cur.t0).toFixed(3), d.dur.toFixed(3), d.db.toFixed(2), d.cen.toFixed(1), d.spr.toFixed(1), d.fla.toFixed(5), d.cre.toFixed(2), d.pk.toFixed(1), ...d.p.map(v => v.toFixed(4))].join(','))]; dl(new Blob([r.join('\r\n')], { type: 'text/csv' }), clean(cur.title || base(cur)) + ' - sound points.csv'); say('Data saved in Downloads.'); };
$('wave').onpointerdown = e => { if (!cur?.A || busy) return; const was = playing; pause(); cur.intro = false; pos = e.offsetX / $('wave').clientWidth * cur.A.dur; seekVis(); dirty = true; if (was) play(); };
let dr = null, pinch = 0; const touch = new Map(), gap = () => { const [a, b] = [...touch.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
cv.onpointerdown = e => { touch.set(e.pointerId, [e.clientX, e.clientY]); cv.setPointerCapture(e.pointerId); if (touch.size === 2) { pinch = gap(); dr = null; } else dr = [e.clientX, e.clientY]; }; cv.onpointermove = e => { if (touch.has(e.pointerId)) touch.set(e.pointerId, [e.clientX, e.clientY]); if (touch.size === 2 && pinch) { const g = gap(); view.zoom = Math.max(.4, Math.min(3, view.zoom * g / pinch)); pinch = g; dirty = true; return; } if (!dr) return; view.yaw -= (e.clientX - dr[0]) * .35; view.pitch = Math.max(-85, Math.min(85, view.pitch + (e.clientY - dr[1]) * .3)); dr = [e.clientX, e.clientY]; dirty = true; }; cv.onpointerup = cv.onpointercancel = e => { touch.delete(e.pointerId); pinch = 0; dr = null; }; cv.addEventListener('wheel', e => { e.preventDefault(); view.zoom = Math.max(.4, Math.min(3, view.zoom * Math.exp(-e.deltaY * .001))); dirty = true; }, { passive: false });
addEventListener('keydown', e => { if (e.code === 'Space' && !/INPUT|SELECT|BUTTON|SUMMARY/.test(e.target.tagName) && cur?.A && !busy) { e.preventDefault(); playing ? pause() : play(); } }); addEventListener('resize', () => { dirty = true; });
addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drag'); }); addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drag'); }); addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drag'); if (!busy) addFiles([...e.dataTransfer.files]); }); addEventListener('beforeunload', e => { if (busy) e.preventDefault(); });

async function selftest() { // open the page with #selftest at the end of its address
  const res = [], ok = (n, c, x = '') => { res.push([n, !!c]); console.log('SELFTEST', c ? 'OK  ' : 'FAIL', n, x); }; const keep = S; S = { ...DEF, res: '720' };
  try {
    const it = await makeDemo(); it.t1 = 3; await select(it); ok('analysis finds sound points', it.A.nodes.length > 10, it.A.nodes.length); ok('positions are numbers', it.A.nodes.every(d => d.q.every(Number.isFinite)) && it.A.track.flat().every(Number.isFinite)); ok('no name on the video', it.title === '');
    const sr = 44100, tb = new AudioBuffer({ length: sr, numberOfChannels: 1, sampleRate: sr }); tb.copyToChannel(Float32Array.from({ length: sr }, (_, i) => .5 * Math.sin(2 * Math.PI * 3000 * i / sr)), 0); const T = await analyse(mono(tb), sr, { fmin: 900, fmax: 14000, sens: 10, detail: 1, space: 'pca' }); ok('3 kHz test tone measured as 3 kHz', T.nodes.length && Math.abs(T.nodes[2].cen - 3000) < 30, T.nodes[2]?.cen);
    let src; for (const [lay, sh, pan, sty = 'network'] of [['map', '16:9', 'none', 'spheres'], ['map', '16:9', 'none'], ['side', '16:9', 'cepchr'], ['side', '9:16', 'all'], ['map', '1:1', 'wave']]) { S.layout = lay; S.shape = sh; S.panels = pan; S.style = sty; if (lay === 'side') { it.visual = { file: src, isImage: false, follows: false }; } const r = await runExport(it, null), q = await inspect(r.blob), [W, H] = dims(); src ||= new File([r.blob], 'a.mp4', { type: 'video/mp4' }); ok(`video ${lay} ${sh} ${sty}`, Math.abs(q.dur - 3) < .15 && q.w === W && q.h === H && q.ac, JSON.stringify(q)); (window.__blobs ||= []).push(r.blob); }
    const back = await loadSound(src); ok('saved video opens again with sound', back.video && Math.abs(back.buffer.duration - 3) < .15, back.buffer.duration); await prepVisual(it);
  } catch (e) { console.error(e); ok('no errors: ' + e.message, false); }
  S = keep; syncUI(); buttons(); dirty = true; const all = res.every(r => r[1]); window.__selftest = all; say((all ? 'ALL OK: ' : 'FAILED: ') + res.map(r => (r[1] ? '✓ ' : '✗ ') + r[0]).join(', '), !all);
}
syncUI(); buttons(); try { scene = new SonoScene(); if (/debug|selftest/.test(location.hash)) window.__app = { S, view, items, scene, addFiles, select, opts, get cur() { return cur; }, seek(t) { pos = t; seekVis(); dirty = true; } }; loop(); if (!('VideoEncoder' in window)) say('This browser cannot save videos. Open this page in a recent Chrome or Edge.', 1); if (location.hash === '#selftest') selftest(); } catch (e) { say('The network cannot be drawn in this browser: ' + e.message, 1); }
