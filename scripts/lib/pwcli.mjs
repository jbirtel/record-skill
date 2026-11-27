import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);

/** Absolute path of the playwright-cli entry point installed next to this skill. */
export function resolveCli() {
  let pkgPath;
  try {
    pkgPath = require.resolve('@playwright/cli/package.json');
  } catch {
    throw new Error('Playwright CLI is not installed for this skill. Run: node scripts/setup.mjs');
  }
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin['playwright-cli'];
  return path.join(path.dirname(pkgPath), bin);
}

/**
 * A playwright-cli browser session. Commands run through node directly (no shell), which keeps
 * quoting identical on Windows, macOS and Linux.
 */
export function session(name, cwd) {
  const cli = resolveCli();
  // Asynchronous on purpose: the demo and playback servers live in this same process, and a
  // blocking spawn would stop them from answering the browser.
  const run = (args, { timeout = 180_000 } = {}) => new Promise(resolve => {
    const child = spawn(process.execPath, [cli, `-s=${name}`, ...args], { cwd, windowsHide: true });
    let out = '', err = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    const timer = setTimeout(() => { err += ` Timed out after ${timeout} ms.`; child.kill(); }, timeout);
    child.on('error', e => { err += String(e); });
    child.on('close', code => { clearTimeout(timer); resolve({ ok: code === 0, out: out.trim(), err: err.trim() }); });
  });
  return { run, close: () => run(['close'], { timeout: 30_000 }) };
}
