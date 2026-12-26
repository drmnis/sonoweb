// Reading sound/video files and writing MP4 files
import * as MB from 'mediabunny';
export const MAXLEN = 900; // seconds read from one file, so that hours-long recordings do not fill the memory
export async function loadSound(file) { // -> {buffer, video:bool, cutoff:bool}
  let video = false, cutoff = false;
  try {
    const inp = new MB.Input({ source: new MB.BlobSource(file), formats: MB.ALL_FORMATS });
    const at = await inp.getPrimaryAudioTrack(), vt = await inp.getPrimaryVideoTrack(); video = !!vt;
    if (!at) throw Object.assign(new Error('This file has no sound track.'), { stop: true });
    if (!(await at.canDecode())) throw new Error('codec');
    const parts = []; let end = 0; for await (const b of new MB.AudioBufferSink(at).buffers()) { parts.push(b); end = Math.max(end, b.timestamp + b.duration); if (end > MAXLEN) { cutoff = true; break; } }
    if (!parts.length) throw new Error('empty');
    const sr = parts[0].buffer.sampleRate, nc = Math.min(2, parts[0].buffer.numberOfChannels), out = new AudioBuffer({ length: Math.max(1, Math.round(end * sr)), numberOfChannels: nc, sampleRate: sr });
    for (const p of parts) { let o = Math.round(p.timestamp * sr); for (let c = 0; c < nc; c++) { let d = p.buffer.getChannelData(Math.min(c, p.buffer.numberOfChannels - 1)); if (o < 0) d = d.subarray(-o); if (d.length) out.copyToChannel(d, c, Math.max(0, o)); } }
    return { buffer: out, video, cutoff };
  } catch (e) {
    if (e.stop) throw e;
    if (file.size > 3e8) throw new Error('This file is too large to read in this format. Convert it to MP3, WAV or MP4 first.');
    const ac = new OfflineAudioContext(2, 1, 48000);
    try { return { buffer: await ac.decodeAudioData(await file.arrayBuffer()), video: video || file.type.startsWith('video/') }; } catch { throw new Error('This file type cannot be read. Try WAV, MP3, M4A, OGG, FLAC, MP4, MOV or WEBM.'); }
  }
}
export function slice(buf, a, b) { const s = Math.floor(a * buf.sampleRate), e = Math.min(buf.length, Math.ceil(b * buf.sampleRate)), o = new AudioBuffer({ length: Math.max(1, e - s), numberOfChannels: buf.numberOfChannels, sampleRate: buf.sampleRate }); for (let c = 0; c < buf.numberOfChannels; c++) o.copyToChannel(buf.getChannelData(c).subarray(s, e), c); return o; }
export function mono(buf) { const x = new Float32Array(buf.length); for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] += d[i] / buf.numberOfChannels; } return x; }

async function frameSource(file, isImage) { // returns async (t)=>pic
  if (isImage) { const b = await createImageBitmap(file); return { get: async () => ({ img: b, w: b.width, h: b.height }), close() { b.close(); } }; }
  try {
    const inp = new MB.Input({ source: new MB.BlobSource(file), formats: MB.ALL_FORMATS }), vt = await inp.getPrimaryVideoTrack();
    if (vt && await vt.canDecode()) {
      const dur = await vt.computeDuration(); let it = null, cur = null, nxt = null, lastT = -1;
      const sink = new MB.CanvasSink(vt, { poolSize: 3 });
      return { get: async t => {
        t = Math.min(t, dur - .001); if (!it || t < lastT) { await it?.return(); it = sink.canvases(t); cur = (await it.next()).value; nxt = (await it.next()).value; }
        lastT = t; while (nxt && nxt.timestamp <= t + 1e-4) { cur = nxt; nxt = (await it.next()).value; }
        return cur && { img: cur.canvas, w: cur.canvas.width, h: cur.canvas.height };
      }, close() { it?.return(); } };
    }
  } catch (e) { console.warn('direct video reading failed, using player', e); }
  const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(file); await new Promise((r, j) => { v.onloadeddata = r; v.onerror = () => j(new Error('The video picture cannot be read by this browser.')); });
  return { get: async t => { await new Promise(r => { v.onseeked = r; v.currentTime = Math.min(t, v.duration - .01); }); return { img: v, w: v.videoWidth, h: v.videoHeight }; }, close() { URL.revokeObjectURL(v.src); } };
}
export { frameSource };

// job: {buffer,(trimmed) t0, scene, o, view, W, H, fps, visual:{file,isImage,follows}|null, handle|null, onProgress, cancelled()}
export async function exportVideo(job) {
  const { buffer, scene, o, view, W, H, fps } = job, dur = buffer.duration;
  const br = Math.round(W * H * fps * .13), vc = await MB.getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1', 'vp8'], { width: W, height: H, bitrate: br });
  const ac = await MB.getFirstEncodableAudioCodec(['aac', 'opus', 'mp3'], { numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate, bitrate: 192000 });
  if (!vc || !ac) throw new Error('This browser cannot write video. Use Google Chrome or Microsoft Edge.');
  let ws = null, target;
  if (job.handle) { ws = await job.handle.createWritable(); target = new MB.StreamTarget(ws, { chunked: true }); } else target = new MB.BufferTarget();
  const out = new MB.Output({ format: new MB.Mp4OutputFormat({ fastStart: job.handle ? false : 'in-memory' }), target });
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d', { alpha: false });
  const vs = new MB.CanvasSource(cv, { codec: vc, bitrate: br, keyFrameInterval: 2 }), as = new MB.AudioBufferSource({ codec: ac, bitrate: 192000 });
  out.addVideoTrack(vs, { frameRate: fps }); out.addAudioTrack(as); out.setMetadataTags({ title: o.title || 'Sound network', comment: 'Made with SonoWeb' });
  let fr = null;
  try {
    await out.start(); if (job.visual) fr = await frameSource(job.visual.file, job.visual.isImage);
    const n = Math.max(1, Math.ceil(dur * fps)); let aT = 0, last = performance.now();
    for (let i = 0; i < n; i++) {
      if (job.cancelled?.()) throw Object.assign(new Error('Stopped.'), { cancelled: true });
      const t = i / fps; if (aT < dur && t >= aT - .5) { await as.add(slice(buffer, aT, Math.min(dur, aT + 1))); aT += 1; }
      const pic = fr ? await fr.get(t + (job.visual.follows ? job.t0 : 0)) : null;
      scene.draw(ctx, W, H, t, o, view, pic); await vs.add(t, 1 / fps);
      if (performance.now() - last > 120) { job.onProgress?.(i / n, cv); await new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }); last = performance.now(); }
    }
    while (aT < dur) { await as.add(slice(buffer, aT, Math.min(dur, aT + 1))); aT += 1; }
    await out.finalize(); job.onProgress?.(1, cv);
    return { blob: target.buffer ? new Blob([target.buffer], { type: 'video/mp4' }) : null, vc, ac };
  } catch (e) { try { await out.cancel(); } catch { } throw e; } finally { fr?.close(); }
}
export async function inspect(blob) { const i = new MB.Input({ source: new MB.BlobSource(blob), formats: MB.ALL_FORMATS }), v = await i.getPrimaryVideoTrack(), a = await i.getPrimaryAudioTrack(); return { dur: await i.computeDuration(), w: v?.displayWidth, h: v?.displayHeight, vc: v?.codec, ac: a?.codec }; }
