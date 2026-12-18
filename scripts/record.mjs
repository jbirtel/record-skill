#!/usr/bin/env node
// Record a proof or demo video of a web app from a scenario file.
// Usage: node record.mjs --mode <bug|e2e|user-testing|feature> --scenario <file> --url <url> [options]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { detectCrop } from './lib/crop.mjs';
import { extractFrames } from './lib/frames.mjs';
import { session } from './lib/pwcli.mjs';
import { serve } from './lib/serve.mjs';
import { writeSoundtrack } from './lib/sound.mjs';
import { tagsFromCommits } from './lib/tags.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.dirname(HERE);
// Air left around the content by --crop, in pixels of a frame 1280 wide. Enough to let the
// component breathe, far less than the empty page around it.
const CROP_MARGIN = 48;
const MODES = ['bug', 'e2e', 'user-testing', 'feature'];

const HELP = `Record a proof or demo video of a web app.

  node record.mjs --mode <mode> --scenario <file> --url <url> [options]
  node record.mjs --mode <mode> --demo            record the bundled demo page (smoke test)

Modes
  bug            reproduce a defect: actions named, targets outlined in red, console errors shown
  e2e            prove a flow works: checks shown as badges, summary card at the end
  user-testing   slow walkthrough a person can follow: cursor only
  feature        showcase for a rollout: smooth 60 fps, camera moves carry the story

Options
  --scenario <file>   JavaScript file holding one function: async (page, kit) => { ... }
  --url <url>         page to open before recording starts
  --out <file>        output video, default recordings/<mode>-<scenario>-<timestamp>.mp4
  --size <WxH>        window and frame size, default 1920x1080
  --fps <n>           frame rate, default depends on the mode
  --lang <de|en>      language of built-in captions, default de
  --state <file>      storage state (login) saved with "playwright-cli state-save"
  --config <file>     playwright-cli config, e.g. to set bypassCSP for apps with a strict CSP
  --headed            show the browser window while recording
  --no-capture        run the scenario without Playwright's video, for an external recorder such as Cap
  --frames <n>        still frames to extract for review, default 6, 0 to skip
  --tags <a,b|auto>   topics shown as tags on the intro; "auto" reads them from the branch's commits
                      (feat(file-upload): ... gives file-upload)
  --teaser <image>    picture shown on the full-screen intro, e.g. a still frame of an earlier run
  --crop              cut the video down to what is shown, for a single component on an empty page
                      (a Storybook story); captions move next to the content. Needs ffmpeg
  --no-trim           keep the frozen tail after the scenario (it is cut by default)
  --no-sound          leave the video silent (by default clicks, key presses and error messages are audible)
  --keep-webm         keep the raw WebM capture next to the MP4
  --gif               also write a GIF

The result is one MP4 (H.264 with AAC sound), which needs ffmpeg on PATH. Without ffmpeg the raw,
silent WebM capture is kept instead.
  --demo              serve the bundled demo page; without --scenario it runs the mode's template.
                      --url may then name another bundled page, e.g. component.html
`;

const { values: arg } = parseArgs({
  options: {
    mode: { type: 'string' }, scenario: { type: 'string' }, url: { type: 'string' }, out: { type: 'string' },
    size: { type: 'string', default: '1920x1080' }, fps: { type: 'string' }, lang: { type: 'string', default: 'de' },
    state: { type: 'string' }, config: { type: 'string' }, headed: { type: 'boolean', default: false },
    'no-capture': { type: 'boolean', default: false }, frames: { type: 'string', default: '6' },
    mp4: { type: 'boolean', default: false }, 'keep-webm': { type: 'boolean', default: false }, gif: { type: 'boolean', default: false },
    sound: { type: 'boolean', default: true }, 'no-sound': { type: 'boolean', default: false },
    trim: { type: 'boolean', default: true }, 'no-trim': { type: 'boolean', default: false },
    tags: { type: 'string' }, teaser: { type: 'string' }, crop: { type: 'boolean', default: false }, demo: { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h', default: false },
  },
});

function fail(message) {
  console.log(JSON.stringify({ ok: false, error: message }, null, 2));
  process.exit(1);
}

if (arg.help) { console.log(HELP); process.exit(0); }
if (!MODES.includes(arg.mode)) fail(`--mode must be one of: ${MODES.join(', ')}`);
if (arg.demo && !arg.scenario) arg.scenario = path.join(SKILL, 'assets', 'templates', `${arg.mode}.js`);
if (!arg.scenario) fail('--scenario <file> is required (or use --demo)');
if (!fs.existsSync(arg.scenario)) fail(`Scenario file not found: ${arg.scenario}`);
const sizeMatch = /^(\d+)x(\d+)$/.exec(arg.size);
if (!sizeMatch) fail('--size must look like 1920x1080');
const size = { width: Number(sizeMatch[1]), height: Number(sizeMatch[2]) };
const capture = !arg['no-capture'];
if (arg.teaser && !fs.existsSync(arg.teaser)) fail(`Teaser image not found: ${arg.teaser}`);
// Tags come from the project the recording is started in, not from the skill's own repository.
const tags = !arg.tags ? [] : arg.tags === 'auto' ? tagsFromCommits(process.cwd())
  : arg.tags.split(',').map(t => t.trim()).filter(Boolean);
const teaser = arg.teaser
  ? `data:image/${/\.jpe?g$/i.test(arg.teaser) ? 'jpeg' : 'png'};base64,${fs.readFileSync(arg.teaser).toString('base64')}` : null;
if (arg['no-trim']) arg.trim = false;
if (arg['no-sound']) arg.sound = false;
const frameCount = Number(arg.frames);

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13);
const scenarioName = path.basename(arg.scenario).replace(/\.[^.]+$/, '');
const asked = path.resolve(arg.out || path.join('recordings', `${arg.mode}-${scenarioName}-${stamp}.mp4`));
// The browser captures WebM. That file is only the raw material: the result is an MP4 of the same
// name, and the WebM is removed once the MP4 exists. Asking for a .webm name keeps the WebM too.
const base = asked.replace(/.(mp4|webm)$/i, '');
const out = `${base}.webm`;
const mp4 = `${base}.mp4`;
const keepWebm = arg['keep-webm'] || /.webm$/i.test(asked);
fs.mkdirSync(path.dirname(out), { recursive: true });
if (capture) { fs.rmSync(out, { force: true }); fs.rmSync(mp4, { force: true }); }

// playwright-cli writes snapshots and logs into its working directory; keep those out of the project.
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'record-skill-'));
const warnings = [];
let demoServer = null;
let pw = null;

try {
  if (arg.demo) {
    demoServer = await serve(path.join(SKILL, 'assets', 'demo'));
    arg.url = `${demoServer.url}/${/^[\w.-]+\.html$/.test(arg.url || '') ? arg.url : ''}`;
  }

  // The scenario file holds a single function. Accept "export default" in front of it and a
  // trailing semicolon, so it can be written like a normal module and still be inlined.
  const scenario = fs.readFileSync(arg.scenario, 'utf8').replace(/^﻿/, '')
    .replace(/^[ \t]*export\s+default\s+/m, '').replace(/[;\s]+$/, '');
  const kit = fs.readFileSync(path.join(HERE, 'kit.js'), 'utf8');
  const opts = {
    mode: arg.mode, out: out.replaceAll('\\', '/'), size, url: arg.url || null, capture,
    lang: arg.lang, fps: arg.fps ? Number(arg.fps) : null, crop: arg.crop, tags, teaser,
  };
  const script = path.join(workDir, 'recording.js');
  fs.writeFileSync(script, `async page => {\n  const kit = (\n${kit}\n  )(page, ${JSON.stringify(opts)});\n  const scenario = (\n${scenario}\n  );\n  return await kit.run(scenario);\n}\n`);

  pw = session(`record-${Date.now().toString(36)}`, workDir);
  const openArgs = ['open'];
  if (arg.headed) openArgs.push('--headed');
  if (arg.config) openArgs.push(`--config=${path.resolve(arg.config)}`);
  const opened = await pw.run(openArgs);
  if (!opened.ok) throw new Error(`Could not open the browser: ${opened.err || opened.out}`);
  if (arg.state) {
    const loaded = await pw.run(['state-load', path.resolve(arg.state)]);
    if (!loaded.ok) throw new Error(`Could not load storage state: ${loaded.err || loaded.out}`);
  }

  const ran = await pw.run(['run-code', `--filename=${script}`, '--raw'], { timeout: 900_000 });
  await pw.close();
  pw = null;

  let report;
  try {
    report = JSON.parse(ran.out);
  } catch {
    // The kit catches scenario errors itself, so reaching this means the script did not run at
    // all: usually a syntax error in the scenario file.
    throw new Error(`The recording script did not run. ${(ran.out || ran.err).slice(0, 600)}`);
  }

  const result = {
    ok: !report.error, mode: arg.mode, video: null, sizeMB: null, durationS: Math.round(report.durationMs / 100) / 10,
    checks: { passed: report.checks.filter(c => c.ok).length, failed: report.checks.filter(c => !c.ok).map(c => ({ label: c.label, detail: c.detail })) },
    consoleErrors: report.consoleErrors.length + report.pageErrors.length,
    error: report.error, report: null, frames: [], warnings,
    ...(arg.tags ? { tags } : {}),
  };

  if (capture) {
    if (!fs.existsSync(out) || fs.statSync(out).size === 0) throw new Error(report.error || `No video was written to ${out}`);
    result.video = out;

    // The capture keeps running for a moment after the scenario is over, which shows as a frozen
    // tail. Cutting the end needs no re-encoding, so it is quick and lossless, but it needs ffmpeg.
    const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).status === 0;
    if (hasFfmpeg && arg.trim && !report.error) {
      const end = report.durationMs / 1000 + 0.2;
      const probed = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out], { encoding: 'utf8' });
      const length = Number((probed.stdout || '').trim());
      if (length - end > 0.2) {
        const cut = out.replace(/(\.[^.]+)$/, '.cut$1');
        const r = spawnSync('ffmpeg', ['-y', '-i', out, '-t', end.toFixed(3), '-c', 'copy', cut], { encoding: 'utf8' });
        if (r.status === 0 && fs.existsSync(cut) && fs.statSync(cut).size > 0) {
          fs.renameSync(cut, out);
          result.trimmedS = Math.round((length - end) * 10) / 10;
        } else {
          fs.rmSync(cut, { force: true });
          warnings.push('ffmpeg could not trim the end of the video; it was left as recorded.');
        }
      }
    }
    // --crop: the capture is always the full window. What it is cut down to is measured from the
    // picture itself, and the same rectangle is applied to the frames, the GIF and the MP4.
    let crop = null;
    if (arg.crop && !hasFfmpeg) warnings.push('--crop needs ffmpeg, so the video was left at full size.');
    if (arg.crop && hasFfmpeg) {
      const found = detectCrop(out, size, Math.round(CROP_MARGIN * size.width / 1280));
      crop = found.rect;
      if (crop) result.crop = { ...crop, from: `${size.width}x${size.height}` };
      else warnings.push(`--crop left the video at full size: ${found.reason}.`);
    }
    const cropFilter = crop ? `crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}` : null;

    // Still frames come from the WebM: the browser used for that cannot play H.264.
    if (frameCount > 0) {
      try {
        const frames = await extractFrames({ video: out, marks: report.marks, count: frameCount, size, workDir, clip: crop });
        result.frames = frames.files.map(f => path.resolve(f));
      } catch (e) {
        warnings.push(`Still frames could not be extracted: ${e.message}`);
      }
    }

    if (hasFfmpeg && arg.gif) {
      const filter = `${cropFilter ? cropFilter + ',' : ''}fps=12,scale='min(960,iw)':-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse`;
      const r = spawnSync('ffmpeg', ['-y', '-i', out, '-vf', filter, `${base}.gif`], { encoding: 'utf8' });
      if (r.status === 0) result.gif = `${base}.gif`; else warnings.push('ffmpeg could not create the GIF.');
    }

    if (hasFfmpeg) {
      // The capture is silent; the soundtrack is built from the moments the kit noted.
      const audio = [];
      if (arg.sound && report.sounds?.length) {
        const wav = path.join(workDir, 'soundtrack.wav');
        result.sounds = writeSoundtrack(wav, report.sounds, report.durationMs / 1000 + 0.2);
        audio.push('-i', wav, '-map', '0:v:0', '-map', '1:a:0', '-c:a', 'aac', '-b:a', '128k');
      } else {
        audio.push('-an');
      }
      const r = spawnSync('ffmpeg', ['-y', '-i', out, ...audio, ...(cropFilter ? ['-vf', cropFilter] : []), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4], { encoding: 'utf8' });
      if (r.status === 0 && fs.existsSync(mp4) && fs.statSync(mp4).size > 0) {
        result.video = mp4;
        if (keepWebm) result.webm = out; else fs.rmSync(out, { force: true });
      } else {
        fs.rmSync(mp4, { force: true });
        warnings.push('ffmpeg could not create the MP4, so the raw WebM capture (no sound) was kept.');
      }
    } else {
      warnings.push('ffmpeg was not found on PATH, so the raw WebM capture was kept: no MP4, no sound, and about a second of frozen picture at the end. Install it with: node scripts/setup.mjs --with-ffmpeg');
    }
    result.sizeMB = Math.round(fs.statSync(result.video).size / 1024 / 1024 * 100) / 100;
    if (result.sizeMB > 10) warnings.push('Video is over 10 MB, the GitHub attachment limit on free plans. Shorten the scenario or lower --size / --fps.');
  }

  const reportFile = out.replace(/\.[^.]+$/, '') + '.report.json';
  fs.writeFileSync(reportFile, JSON.stringify({ ...report, scenario: path.resolve(arg.scenario), url: arg.url || null, video: result.video }, null, 2));
  result.report = reportFile;

  console.log(JSON.stringify(result, null, 2));
  // 0: recorded. 1: the scenario aborted or the tooling failed. 2: recorded, but checks failed.
  process.exitCode = report.error ? 1 : result.checks.failed.length ? 2 : 0;
} catch (e) {
  // Report failures in the same JSON shape as successes, then let finally clean up.
  console.log(JSON.stringify({ ok: false, error: e.message, warnings }, null, 2));
  process.exitCode = 1;
} finally {
  if (pw) await pw.close();
  if (demoServer) await demoServer.close();
  fs.rmSync(workDir, { recursive: true, force: true });
}
