#!/usr/bin/env node
// Install and verify everything the record skill needs.
//   node scripts/setup.mjs          install dependencies and the browser, then verify
//   node scripts/setup.mjs --with-ffmpeg  also install ffmpeg (winget on Windows, Homebrew on macOS)
//   node scripts/setup.mjs --check        only report what is there, change nothing
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const checkOnly = process.argv.includes('--check');
const withFfmpeg = process.argv.includes('--with-ffmpeg');
const isWindows = process.platform === 'win32';

// Package managers are .cmd shims on Windows, which need a shell to start. All arguments here are
// fixed words, so joining them into one command line is safe.
const run = (cmd, args, opts = {}) => isWindows
  ? spawnSync([cmd, ...args].join(' '), { cwd: SKILL, encoding: 'utf8', shell: true, ...opts })
  : spawnSync(cmd, args, { cwd: SKILL, encoding: 'utf8', ...opts });
const has = cmd => run(cmd, ['--version']).status === 0;
const version = (cmd, args = ['--version']) => {
  const r = run(cmd, args);
  return r.status === 0 ? (r.stdout || r.stderr).split('\n')[0].trim() : null;
};

const rows = [];
const row = (name, ok, detail, required = true) => rows.push({ name, ok, detail, required });

// 1. Node
const major = Number(process.versions.node.split('.')[0]);
row('Node.js 20+', major >= 20, `found ${process.versions.node}`);
if (major < 20) {
  print();
  process.exit(1);
}

// 2. Playwright CLI, installed into this skill's own node_modules so it never touches a project.
const pm = has('pnpm') ? 'pnpm' : 'npm';
if (!checkOnly) {
  console.log(`Installing dependencies with ${pm} ...`);
  const r = run(pm, ['install'], { stdio: 'inherit' });
  if (r.status !== 0) {
    row('Playwright CLI', false, `${pm} install failed`);
    print();
    process.exit(1);
  }
}
let cli = null;
try {
  const { resolveCli } = await import('./lib/pwcli.mjs');
  cli = resolveCli();
} catch {}
const cliVersion = cli ? spawnSync(process.execPath, [cli, '--version'], { encoding: 'utf8' }).stdout.trim() : null;
row('Playwright CLI', Boolean(cliVersion), cliVersion ? `version ${cliVersion}` : 'missing, run: node scripts/setup.mjs');

// 3. Chromium for Playwright (shared per user, downloaded once).
if (cli) {
  if (!checkOnly) {
    console.log('Installing Chromium for Playwright (skipped if already present) ...');
    spawnSync(process.execPath, [cli, 'install-browser', 'chromium'], { cwd: SKILL, stdio: 'inherit' });
  }
  // The dry run prints where each browser part belongs; they are installed when those folders exist.
  const dry = spawnSync(process.execPath, [cli, 'install-browser', 'chromium', '--dry-run'], { cwd: SKILL, encoding: 'utf8' });
  const places = [...(dry.stdout || '').matchAll(/Install location:\s+(.+)/g)].map(m => m[1].trim()).filter(p => /chromium/i.test(p));
  const found = places.length > 0 && places.every(p => fs.existsSync(p));
  row('Chromium', found, found ? 'installed' : 'missing, run: node scripts/setup.mjs');
}

// 4. Optional tools. The skill records and verifies without them.
let ffmpeg = version('ffmpeg', ['-version']);
let ffmpegNote = 'without it there is no MP4 and no sound, only the raw WebM. Install it with: node scripts/setup.mjs --with-ffmpeg';
if (!ffmpeg && withFfmpeg && !checkOnly) {
  // Use the platform's own package manager, so ffmpeg is updated and removed the usual way.
  const installer = isWindows
    ? has('winget') && ['winget', ['install', '--id', 'Gyan.FFmpeg', '-e', '--accept-source-agreements', '--accept-package-agreements']]
    : process.platform === 'darwin' && has('brew') && ['brew', ['install', 'ffmpeg']];
  if (!installer) {
    ffmpegNote = isWindows ? 'winget not found; install ffmpeg manually from ffmpeg.org'
      : process.platform === 'darwin' ? 'Homebrew not found; install it from brew.sh, then rerun'
        : 'needs root on Linux; run: sudo apt install ffmpeg (or your distribution\'s equivalent)';
  } else {
    console.log(`Installing ffmpeg with ${installer[0]} ...`);
    const r = run(installer[0], installer[1], { stdio: 'inherit' });
    ffmpeg = version('ffmpeg', ['-version']);
    // A fresh install lands on PATH only for terminals opened afterwards.
    if (!ffmpeg) ffmpegNote = r.status === 0 ? 'installed just now; open a new terminal so it is on PATH' : `${installer[0]} could not install it`;
  }
}
row('ffmpeg (MP4 and sound)', Boolean(ffmpeg), ffmpeg ? ffmpeg.slice(0, 40) : ffmpegNote, false);

const gh = version('gh');
const ghMatch = /(\d+)\.(\d+)/.exec(gh || '');
const ghAttach = ghMatch && (Number(ghMatch[1]) > 2 || (Number(ghMatch[1]) === 2 && Number(ghMatch[2]) >= 99));
row('GitHub CLI 2.99+ (optional)', Boolean(ghAttach), gh ? `${gh}${ghAttach ? '' : ', too old for --attach'}` : 'needed only to attach videos to pull requests', false);

const cap = version('cap', ['version']);
row('Cap CLI (optional)', Boolean(cap), cap || 'needed only for the Cap path, see references/cap.md', false);

print();
const missing = rows.filter(r => r.required && !r.ok);
if (missing.length) process.exit(1);
if (!checkOnly) console.log('\nReady. Try it:  node scripts/record.mjs --demo --mode feature');

function print() {
  console.log('');
  for (const r of rows) console.log(`  ${r.ok ? '[ok]     ' : r.required ? '[missing]' : '[--]     '} ${r.name.padEnd(28)} ${r.detail}`);
}
