import fs from 'node:fs';
import path from 'node:path';
import { session } from './pwcli.mjs';
import { serve } from './serve.mjs';

const PLAYER = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#000">
<video src="/__VIDEO__" muted preload="auto" style="display:block;width:100vw;height:100vh;object-fit:contain"></video>`;

// Runs inside playwright-cli run-code: plays the recording back and screenshots chosen moments.
const GRAB = `async page => {
  const cfg = __CFG__;
  await page.setViewportSize(cfg.size);
  await page.goto(cfg.url);
  const duration = await page.evaluate(() => new Promise((resolve, reject) => {
    const v = document.querySelector('video');
    const ready = () => {
      if (Number.isFinite(v.duration)) return resolve(v.duration);
      // Some WebM files only report their length after a seek to the far end.
      v.ondurationchange = () => { if (Number.isFinite(v.duration)) { v.ondurationchange = null; v.currentTime = 0; resolve(v.duration); } };
      v.currentTime = 1e9;
    };
    v.onerror = () => reject(new Error('The recording could not be played back'));
    if (v.readyState >= 1) ready(); else v.onloadedmetadata = ready;
  }));
  const last = Math.max(0, duration - 0.25);
  // An overlay appears shortly after its mark, so sample a little later than the mark itself.
  let picks = cfg.marks.map(m => ({ t: m.t / 1000 + 0.45, label: m.label })).filter(m => m.t < last);
  if (!picks.length) picks = Array.from({ length: Math.max(0, cfg.count - 1) }, (_, i) => ({ t: last * (i + 1) / cfg.count, label: 'frame' }));
  const room = Math.max(0, cfg.count - 1);
  if (picks.length > room) picks = Array.from({ length: room }, (_, i) => picks[Math.round(i * (picks.length - 1) / Math.max(1, room - 1))]);
  picks.push({ t: last, label: 'end' });
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'frame';
  const files = [];
  for (const [i, p] of picks.entries()) {
    await page.evaluate(t => new Promise(resolve => {
      const v = document.querySelector('video');
      v.onseeked = () => requestAnimationFrame(() => requestAnimationFrame(resolve));
      v.currentTime = t;
    }), p.t);
    const s = Math.floor(p.t);
    const file = cfg.outDir + '/' + String(i + 1).padStart(2, '0') + '-' + String(Math.floor(s / 60)) + 'm' + String(s % 60).padStart(2, '0') + 's-' + slug(p.label) + '.png';
    // With --crop the frames show the same cut-out as the finished video.
    if (cfg.clip) await page.screenshot({ path: file, clip: { x: cfg.clip.x, y: cfg.clip.y, width: cfg.clip.w, height: cfg.clip.h } });
    else await page.locator('video').screenshot({ path: file });
    files.push(file);
  }
  return { duration, files };
}`;

/**
 * Pull still frames out of a recording by playing it in the browser. This needs no ffmpeg,
 * so the agent can always look at what was actually recorded before calling the video done.
 * Frames are taken at the recording's marks (chapters, checks, camera moves) plus the last frame.
 */
export async function extractFrames({ video, marks = [], count = 6, size = { width: 1920, height: 1080 }, workDir, clip = null }) {
  const outDir = video.replace(/\.[^.]+$/, '') + '.frames';
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const name = path.basename(video);
  const server = await serve(path.dirname(video), { '/__player': PLAYER.replace('__VIDEO__', encodeURIComponent(name)) });
  const pw = session(`record-frames-${Date.now().toString(36)}`, workDir);
  try {
    const script = path.join(workDir, 'grab-frames.js');
    const cfg = { size, url: `${server.url}/__player`, marks, count, clip, outDir: outDir.replaceAll('\\', '/') };
    fs.writeFileSync(script, GRAB.replace('__CFG__', JSON.stringify(cfg)));
    const opened = await pw.run(['open']);
    if (!opened.ok) throw new Error(`Could not open a browser for frame extraction: ${opened.err || opened.out}`);
    const r = await pw.run(['run-code', `--filename=${script}`, '--raw']);
    try {
      return JSON.parse(r.out);
    } catch {
      throw new Error(`Frame extraction failed: ${(r.out || r.err).slice(0, 400)}`);
    }
  } finally {
    await pw.close();
    await server.close();
  }
}
