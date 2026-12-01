// Recording kit. This file is NOT a module: record.mjs reads it as text and inlines it into the
// script that `playwright-cli run-code` executes. That sandbox has no require/import/process,
// so everything here must be self-contained and only use `page` plus plain JavaScript.
(page, opts) => {
  // Captions, labels and the click pulse are drawn in page pixels. They are designed for a frame
  // 1280 px wide and scaled with the frame, so they look the same size in a 1920 px recording.
  const ui = opts.size.width / 1280;
  const z = n => `${Math.round(n * ui * 10) / 10}px`;

  // Every click gets a pulse ring: a dot at the click point with a ring that grows and fades.
  // It starts a moment late so that it appears when the animated cursor arrives, not before.
  // The white edge keeps the ring visible on buttons of the same colour.
  const PULSE_DELAY = 200;
  const pulse = (color, duration) =>
    `box-sizing:border-box;border:${z(3)} solid ${color};border-radius:50%;` +
    `background:radial-gradient(circle,${color} 0 ${z(4)},transparent ${z(5)});` +
    `box-shadow:0 0 0 ${z(2)} rgba(255,255,255,.85),inset 0 0 0 ${z(2)} rgba(255,255,255,.85);` +
    `animation:record-pulse ${Math.max(400, duration - PULSE_DELAY)}ms ease-out ${PULSE_DELAY}ms both`;
  // The animation itself has to be defined in a stylesheet. An overlay that holds only a <style>
  // element puts it into the same layer Playwright draws the click point in.
  const PULSE_KEYFRAMES = `<style>@keyframes record-pulse{0%{width:${z(8)};height:${z(8)};opacity:0}15%{opacity:1}` +
    `70%{opacity:.9}100%{width:${z(64)};height:${z(64)};opacity:0}}</style>`;

  const PRESETS = {
    // Proof of a defect: every action is named and its target outlined in red.
    bug: {
      fps: 60, typeDelay: 50, pace: 1,
      actions: {
        duration: 750, position: 'top-right',
        style: { point: pulse('#e11d48', 750), highlight: 'outline:2px solid #e11d48;background:rgba(225,29,72,.08)', title: `font-size:${z(15)}` },
      },
    },
    // Proof that a flow works: brisk, actions named, checks shown as badges.
    e2e: {
      fps: 60, typeDelay: 30, pace: 0.8,
      actions: {
        duration: 650, position: 'top-right',
        style: { point: pulse('#2563eb', 650), highlight: 'outline:2px solid #2563eb;background:rgba(37,99,235,.08)', title: `font-size:${z(15)}` },
      },
    },
    // A person should be able to follow along: slow, no callouts, only cursor and click pulse.
    'user-testing': {
      fps: 60, typeDelay: 110, pace: 1.5,
      actions: { duration: 1100, style: { point: pulse('#1f2937', 1100), title: 'display:none' } },
    },
    // Showcase: smooth, cursor with click pulse, camera moves carry the story.
    feature: {
      fps: 60, typeDelay: 60, pace: 1,
      actions: { duration: 850, style: { point: pulse('#2563eb', 850), title: 'display:none' } },
    },
  };

  const TEXT = {
    de: { aborted: 'Abbruch', passed: (a, b) => `${a} von ${b} Prüfungen bestanden`, summary: 'Ergebnis', errors: 'Fehler in der Konsole' },
    en: { aborted: 'Aborted', passed: (a, b) => `${a} of ${b} checks passed`, summary: 'Result', errors: 'Console errors' },
  };

  const preset = PRESETS[opts.mode];
  if (!preset) throw new Error(`Unknown mode "${opts.mode}". Use bug, e2e, user-testing or feature.`);
  const text = TEXT[opts.lang] || TEXT.de;
  const pace = preset.pace;
  const FONT = 'font-family:system-ui,-apple-system,Segoe UI,sans-serif';
  const TONES = { info: '#1f2937', good: '#15803d', bad: '#be123c' };

  const report = { mode: opts.mode, marks: [], sounds: [], checks: [], consoleErrors: [], pageErrors: [], error: null };
  let t0 = Date.now();
  const now = () => Date.now() - t0;
  const mark = label => report.marks.push({ t: now(), label });
  // The capture is silent. Moments that should be heard (click, key, error) are noted here and
  // record.mjs builds the soundtrack from them afterwards.
  const sound = (kind, early = 0) => report.sounds.push({ t: Math.max(0, now() - early), kind });
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const firstLine = e => String((e && e.message) || e).split('\n')[0].slice(0, 200);

  page.on('console', m => { if (m.type() === 'error') report.consoleErrors.push({ t: now(), text: m.text().slice(0, 300) }); });
  page.on('pageerror', e => report.pageErrors.push({ t: now(), text: firstLine(e) }));

  const POSITIONS = {
    'top-left': `top:${z(16)};left:${z(16)}`, 'top-right': `top:${z(16)};right:${z(16)}`,
    'bottom-left': `bottom:${z(16)};left:${z(16)}`, 'bottom-right': `bottom:${z(16)};right:${z(16)}`,
    bottom: `bottom:${z(24)};left:50%;transform:translateX(-50%)`, top: `top:${z(16)};left:50%;transform:translateX(-50%)`,
  };
  const badge = (label, tone, position) =>
    `<div style="position:absolute;${POSITIONS[position] || POSITIONS.bottom};max-width:70%;padding:${z(10)} ${z(16)};` +
    `background:${TONES[tone] || TONES.info};color:#fff;border-radius:${z(10)};${FONT};font-size:${z(16)};line-height:1.35;` +
    `box-shadow:0 6px 24px rgba(0,0,0,.25)">${esc(label)}</div>`;

  // Camera. Zoom scales the page itself, so text stays sharp (the page is scaled, not the video).
  // Normally the "host" that gets scaled is <html>. A modal <dialog> or an open popover lives in
  // the browser's top layer, which a transform on <html> does not reach, so for a target inside
  // one of those the host is that top-layer element instead.
  // State lives on window and on the host element, so a navigation resets it with the page.
  //
  // A move takes a full second and eases in and out symmetrically (ease-in-out cubic). Shorter or
  // front-loaded moves read as a jump once the video is played back.
  const CAMERA_MS = 1000;
  const CAMERA_EASE = 'cubic-bezier(.65,0,.35,1)';
  const camera = async (locator, { scale = 2, ms = CAMERA_MS, hold = 1200, keepScale = false } = {}) => {
    await locator.waitFor({ state: 'visible', timeout: 5000 });
    const applied = await locator.evaluate((el, o) => {
      const root = document.documentElement;
      const host = el.closest('dialog:modal, :popover-open') || root;
      const active = window.__recordCamHost;
      if (active && active !== host && active.__recordCam) {
        // The camera was on another layer (say the page, and now a dialog opened): let go of it.
        Object.assign(active.style, active.__recordCam.saved);
        delete active.__recordCam;
      }
      window.__recordCamHost = host;
      const ease = o.ease;
      const vw = innerWidth, vh = innerHeight, b = el.getBoundingClientRect();

      if (host === root) {
        const cam = root.__recordCam || (root.__recordCam = {
          s: 1, tx: 0, ty: 0, docW: root.scrollWidth, docH: root.scrollHeight,
          saved: { transform: root.style.transform, transformOrigin: root.style.transformOrigin, transition: root.style.transition },
        });
        // Undo the current transform to get the element's place in the unscaled document.
        const w = b.width / cam.s, h = b.height / cam.s;
        const x = (b.left + scrollX - cam.tx) / cam.s, y = (b.top + scrollY - cam.ty) / cam.s;
        let s = o.keepScale && cam.s > 1 ? cam.s : o.scale;
        // Never zoom further than the element fits, otherwise the thing being shown is cropped.
        s = Math.max(1, Math.min(s, 0.86 * vw / w, 0.86 * vh / h));
        let tx = scrollX + vw / 2 - s * (x + w / 2), ty = scrollY + vh / 2 - s * (y + h / 2);
        // Keep the frame inside the document so no blank area slides into view.
        tx = Math.min(scrollX, Math.max(scrollX + vw - s * cam.docW, tx));
        ty = Math.min(scrollY, Math.max(scrollY + vh - s * cam.docH, ty));
        root.style.transformOrigin = '0 0';
        root.style.transition = `transform ${o.ms}ms ${ease}`;
        root.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
        Object.assign(cam, { s, tx, ty });
        return s;
      }

      // Top-layer host. The `scale` and `translate` properties are used instead of `transform`,
      // because the element may already use `transform` to centre itself. Both act around the
      // element's centre, which is where the maths below starts from.
      const cam = host.__recordCam || (host.__recordCam = {
        s: 1, tx: 0, ty: 0,
        saved: { scale: host.style.scale, translate: host.style.translate, transition: host.style.transition },
      });
      const hb = host.getBoundingClientRect();
      const ox = hb.left + hb.width / 2 - cam.tx, oy = hb.top + hb.height / 2 - cam.ty;
      // The target's centre and size as they are without the camera.
      const cx = ox + (b.left + b.width / 2 - ox - cam.tx) / cam.s, cy = oy + (b.top + b.height / 2 - oy - cam.ty) / cam.s;
      const w = b.width / cam.s, h = b.height / cam.s;
      let s = o.keepScale && cam.s > 1 ? cam.s : o.scale;
      s = Math.max(1, Math.min(s, 0.86 * vw / w, 0.86 * vh / h));
      const tx = vw / 2 - ox - s * (cx - ox), ty = vh / 2 - oy - s * (cy - oy);
      host.style.transition = `scale ${o.ms}ms ${ease}, translate ${o.ms}ms ${ease}`;
      host.style.scale = String(s);
      host.style.translate = `${tx}px ${ty}px`;
      Object.assign(cam, { s, tx, ty });
      return s;
    }, { scale, ms, keepScale, ease: CAMERA_EASE });
    await page.waitForTimeout(ms + 80);
    mark(keepScale ? 'pan' : 'zoom');
    if (hold) await page.waitForTimeout(hold * pace);
    return applied;
  };

  // How long text stays on screen. A viewer needs time to find the text and then to read it, so
  // the time grows with its length: a second to notice it plus 60 ms per character (about 17
  // characters a second, the usual pace for subtitles), and never less than `min`. The mode's pace
  // may lengthen this but never shortens it; a brisk mode must still be readable.
  const readMs = (shown, min = 2500) => Math.max(min, 1000 + 60 * String(shown).length) * Math.max(1, pace);

  // A timed overlay call returns only once its overlay has expired, so the helpers below need no
  // extra pause after one. For a caption that should stay up while the scenario carries on, the
  // call is left running in the background and collected here, to be settled before capture ends.
  const pending = new Set();
  let caption = null;
  const background = promise => {
    const tracked = promise.catch(() => {}).finally(() => pending.delete(tracked));
    pending.add(tracked);
  };

  const kit = {
    report,
    mode: opts.mode,

    /** Full-screen chapter card over a blurred page. Use between sections of the story. */
    async chapter(title, description = '', ms = readMs(`${title} ${description}`)) {
      mark(`chapter: ${title}`);
      await page.screencast.showChapter(title, { description, duration: ms });
    },

    /** Small caption at the bottom naming what happens next. It stays up while the next actions run. */
    async step(label, ms = readMs(label)) {
      mark(`step: ${label}`);
      // Captions share one spot, so a new one replaces the one before instead of covering it.
      if (caption) await caption.remove();
      const overlay = await page.screencast.showOverlay(badge(label, 'info', 'bottom-left'));
      const mine = { remove: async () => { if (caption === mine) caption = null; await overlay.dispose().catch(() => {}); } };
      caption = mine;
      background(page.waitForTimeout(ms).then(() => (caption === mine ? mine.remove() : null)));
      await page.waitForTimeout(350 * pace);
    },

    /** Pause so a viewer can take in the current state. */
    async hold(ms = 1000) { await page.waitForTimeout(ms * pace); },

    /** Type like a person, at the mode's speed. */
    async type(locator, value, { delay = preset.typeDelay } = {}) {
      await locator.click();
      await locator.pressSequentially(value, { delay });
    },

    /** Zoom the camera onto an element. The scale is capped so the element always fits. */
    zoomTo: (locator, o) => camera(locator, o),

    /** Move the camera to another element at the current zoom level. */
    panTo: (locator, o) => camera(locator, { ...o, keepScale: true }),

    /** Return to the normal, unzoomed view and restore the page's own styles. */
    async zoomOut({ ms = CAMERA_MS } = {}) {
      const was = await page.evaluate(([d, ease]) => {
        const host = window.__recordCamHost;
        if (!host || !host.__recordCam) return false;
        if (host === document.documentElement) {
          host.style.transition = `transform ${d}ms ${ease}`;
          host.style.transform = 'translate(0px, 0px) scale(1)';
        } else {
          host.style.transition = `scale ${d}ms ${ease}, translate ${d}ms ${ease}`;
          host.style.scale = '1';
          host.style.translate = '0px 0px';
        }
        return true;
      }, [ms, CAMERA_EASE]);
      if (!was) return;
      await page.waitForTimeout(ms + 80);
      await page.evaluate(() => {
        const host = window.__recordCamHost;
        if (host && host.__recordCam) {
          Object.assign(host.style, host.__recordCam.saved);
          delete host.__recordCam;
        }
        delete window.__recordCamHost;
      });
      mark('zoom-out');
    },

    /**
     * Outline an element and optionally label it. Call it after a camera move, not before:
     * the box is placed where the element is right now and does not follow a later zoom.
     * With { sticky: true } it stays until you call dispose() on the returned object.
     */
    async highlight(locator, label = '', { ms = label ? readMs(label) : 1500, color = '#2563eb', sticky = false } = {}) {
      await locator.waitFor({ state: 'visible', timeout: 5000 });
      const b = await locator.boundingBox();
      const vp = page.viewportSize();
      const below = b.y + b.height + 52 * ui < vp.height;
      const html =
        `<div style="position:absolute;left:${b.x - 4}px;top:${b.y - 4}px;width:${b.width + 8}px;height:${b.height + 8}px;` +
        `outline:${z(3)} solid ${color};border-radius:8px;box-shadow:0 0 0 ${z(6)} ${color}22"></div>` +
        (label ? `<div style="position:absolute;left:${Math.max(8, Math.min(vp.width - 8, b.x + b.width / 2))}px;` +
          `top:${below ? b.y + b.height + 14 * ui : b.y - 50 * ui}px;transform:translateX(-50%);padding:${z(8)} ${z(14)};background:${color};` +
          `color:#fff;border-radius:${z(8)};${FONT};font-size:${z(15)};white-space:nowrap">${esc(label)}</div>` : '');
      mark(`highlight${label ? ': ' + label : ''}`);
      const overlay = await page.screencast.showOverlay(html, sticky ? {} : { duration: ms });
      if (sticky) return overlay;
    },

    /** A note pinned to a corner. tone: info | good | bad. Sticky notes return a disposable. */
    async note(label, { tone = 'info', position = 'top-left', ms = readMs(label), sticky = false } = {}) {
      mark(`note: ${label}`);
      if (tone === 'bad') sound('error');
      const overlay = await page.screencast.showOverlay(badge(label, tone, position), sticky ? {} : { duration: ms });
      if (sticky) return overlay;
    },

    /**
     * Run a check and show the outcome in the video. It passes unless fn throws or returns false,
     * so both styles work:  () => locator.waitFor({ timeout: 3000 })
     *                       async () => (await locator.textContent()).includes('90,00')
     * A failed check does not stop the recording; the result is returned and lands in the report.
     */
    async check(label, fn) {
      let ok = false, detail = '';
      try { ok = (await fn()) !== false; } catch (e) { detail = firstLine(e); }
      report.checks.push({ t: now(), label, ok, detail });
      mark(`${ok ? 'pass' : 'fail'}: ${label}`);
      if (!ok) sound('error');
      await page.screencast.showOverlay(badge(`${ok ? '✓' : '✗'} ${label}`, ok ? 'good' : 'bad', 'bottom'), { duration: readMs(label) });
      return ok;
    },
  };

  const LEAD_MS = 1000;
  // Clicks and key presses are heard where they really happen: the page reports each mouse-down
  // and key-down itself. That also covers actions the scenario makes with plain Playwright calls
  // and pages inside iframes, and it survives navigation.
  const listen = () => {
    if (window.__recordListening) return;
    window.__recordListening = true;
    const tell = kind => { if (typeof window.__recordSound === 'function') window.__recordSound(kind); };
    addEventListener('mousedown', e => { if (e.isTrusted) tell('click'); }, true);
    addEventListener('keydown', e => {
      if (e.isTrusted && !e.repeat && !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) tell('key');
    }, true);
  };

  const start = async () => {
    // Playwright shows the click point first and presses the button once the callout is over. The
    // viewer sees the pulse ring as the click, so the click is heard when the ring appears.
    const clickLead = Math.max(0, preset.actions.duration - PULSE_DELAY);
    await page.exposeBinding('__recordSound', (source, kind) => { sound(kind, kind === 'click' ? clickLead : 0); });
    await page.addInitScript(listen);
    await page.setViewportSize(opts.size);
    // Load before capture starts, so the video opens on the app and not on a blank page.
    if (opts.url) {
      await page.goto(opts.url);
      // Give late requests a moment to settle, so the first seconds are not a half-loaded page.
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    } else {
      // No navigation, so the page that is already open has to be told directly.
      await Promise.all(page.frames().map(f => f.evaluate(listen).catch(() => {})));
    }
    if (opts.capture) await page.screencast.start({ path: opts.out, size: opts.size, fps: opts.fps || preset.fps });
    t0 = Date.now();
    await page.screencast.showOverlay(PULSE_KEYFRAMES);
    await page.screencast.showActions(preset.actions);
    // Open on a second of the untouched page, so a viewer sees where the story starts.
    await page.waitForTimeout(LEAD_MS);
  };

  const finish = async () => {
    if (opts.mode === 'e2e' && report.checks.length) {
      const passed = report.checks.filter(c => c.ok).length;
      mark('summary');
      const line = text.passed(passed, report.checks.length);
      await page.screencast.showChapter(text.summary, { description: line, duration: readMs(`${text.summary} ${line}`, 3000) });
    }
    const errors = [...report.consoleErrors, ...report.pageErrors];
    if (opts.mode === 'bug' && errors.length) {
      mark('console-errors');
      sound('error');
      const lines = errors.slice(0, 3).map(e => `<div style="margin-top:${z(6)};font-family:ui-monospace,Consolas,monospace;font-size:${z(13)}">${esc(e.text)}</div>`).join('');
      await page.screencast.showOverlay(
        `<div style="position:absolute;left:${z(16)};right:${z(16)};bottom:${z(16)};padding:${z(12)} ${z(16)};background:${TONES.bad};color:#fff;` +
        `border-radius:${z(10)};${FONT};font-size:${z(15)}"><strong>${text.errors} (${errors.length})</strong>${lines}</div>`, { duration: readMs(errors.slice(0, 3).map(e => e.text).join(' '), 4000) });
    }
  };

  kit.run = async scenario => {
    // If the page cannot even be opened there is nothing to record; report that plainly.
    try { await start(); } catch (e) { report.error = `Could not start: ${firstLine(e)}`; report.durationMs = 0; return report; }
    try {
      await scenario(page, kit);
    } catch (e) {
      report.error = firstLine(e);
      mark('aborted');
      sound('error');
      // Show the failure in the video itself: a recording that just ends looks like a success.
      try {
        await page.screencast.showOverlay(badge(`${text.aborted}: ${report.error}`, 'bad', 'bottom'), { duration: readMs(report.error, 3500) });
      } catch {}
    }
    // Let a caption that is still on screen run out, so the video does not end mid-fade.
    await Promise.all([...pending]);
    try { if (!report.error) await finish(); } catch (e) { report.error = firstLine(e); }
    // Everything after this moment is dead time; record.mjs cuts the video here.
    report.durationMs = now();
    try { await page.screencast.hideActions(); } catch {}
    if (opts.capture) await page.screencast.stop();
    return report;
  };

  return kit;
}
