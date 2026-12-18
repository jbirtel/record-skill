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
    de: { aborted: 'Abbruch', passed: (a, b) => `${a} von ${b} Prüfungen bestanden`, summary: 'Ergebnis', errors: 'Fehler in der Konsole', scenario: 'Szenario', shows: 'Das Video zeigt' },
    en: { aborted: 'Aborted', passed: (a, b) => `${a} of ${b} checks passed`, summary: 'Result', errors: 'Console errors', scenario: 'Scenario', shows: 'This video shows' },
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

  // Captions, badges and cards are placed inside this area. Normally it is the whole frame. With
  // --crop it is a band around the page's content, so that they sit next to the component and the
  // video can afterwards be cut down to what is actually shown (see fitArea below).
  let area = { x: 0, y: 0, w: opts.size.width, h: opts.size.height };
  const px = n => `${Math.round(n)}px`;
  const place = position => {
    const top = px(area.y + 16 * ui), bottom = px(opts.size.height - area.y - area.h + 16 * ui);
    const left = px(area.x + 16 * ui), right = px(opts.size.width - area.x - area.w + 16 * ui);
    const centre = `left:${px(area.x + area.w / 2)};transform:translateX(-50%)`;
    return {
      'top-left': `top:${top};left:${left}`, 'top-right': `top:${top};right:${right}`,
      'bottom-left': `bottom:${bottom};left:${left}`, 'bottom-right': `bottom:${bottom};right:${right}`,
      top: `top:${top};${centre}`,
    }[position] || `bottom:${bottom};${centre}`;
  };
  // A card in the middle of the area. Used with --crop in place of Playwright's full-screen chapter
  // card, which would fill the whole frame and leave nothing to cut away.
  const card = (title, description) =>
    `<div style="position:absolute;left:${px(area.x + area.w / 2)};top:${px(area.y + area.h / 2)};transform:translate(-50%,-50%);` +
    `width:max-content;max-width:${px(area.w * 0.9)};padding:${z(22)} ${z(30)};background:#111827;color:#fff;border-radius:${z(14)};` +
    `${FONT};text-align:center;box-shadow:0 10px 40px rgba(0,0,0,.35)"><div style="font-size:${z(26)};font-weight:650">${esc(title)}</div>` +
    (description ? `<div style="margin-top:${z(8)};font-size:${z(16)};line-height:1.4;opacity:.85">${esc(description)}</div>` : '') + `</div>`;
  // The intro takes the whole frame in the modes that tell a story, e2e and feature: it explains
  // the scenario before anything is shown, so the viewer reads first and then watches. Chapters
  // and the result stay cards over the page, and step captions stay small bubbles, because they
  // accompany what is on screen.
  // Not with --crop, where a full frame would leave nothing to cut away.
  const fullScreen = !opts.crop && (opts.mode === 'e2e' || opts.mode === 'feature');
  const cover = (inner, width = 980) =>
    `<div style="position:absolute;inset:0;background:#0f172a;color:#fff;${FONT};display:flex;align-items:center;justify-content:center">` +
    `<div style="box-sizing:border-box;width:${px(Math.min(opts.size.width * 0.86, width * ui))}">${inner}</div></div>`;
  const showCard = (title, description, ms) => opts.crop
    ? page.screencast.showOverlay(card(title, description), { duration: ms })
    : page.screencast.showChapter(title, { description, duration: ms });
  const badge = (label, tone, position) =>
    `<div style="position:absolute;${place(position)};max-width:${px(area.w * 0.7)};padding:${z(10)} ${z(16)};` +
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
  // Scrolling. Playwright brings an element into view by jumping there, which in a video is a cut
  // without warning: the viewer loses where they are. Here the page glides instead, eased like a
  // camera move, in every scrollable box around the element (a dialog's body, a list, the page).
  // With `force` the element is centred; without it nothing moves if the element is fully in view.
  // Returns the distance scrolled in pixels, 0 if nothing had to move.
  const scroll = async (locator, { ms = null, force = false } = {}) => {
    await locator.waitFor({ state: 'attached', timeout: 5000 });
    const moved = await locator.evaluate((el, o) => new Promise(resolve => {
      // While the camera is zoomed in, positions are scaled; the scenario should zoom out first.
      if (window.__recordCamHost) return resolve(0);
      const page = document.scrollingElement || document.documentElement;
      const boxes = [];
      for (let p = el.parentElement; p; p = p.parentElement) {
        if (p === page || p === document.body && page === document.documentElement && getComputedStyle(p).overflowY === 'visible') continue;
        const s = getComputedStyle(p);
        const canY = /auto|scroll|overlay/.test(s.overflowY) && p.scrollHeight > p.clientHeight + 1;
        const canX = /auto|scroll|overlay/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 1;
        if (canY || canX) boxes.push(p);
      }
      boxes.push(page);
      // Walk outwards from the element, working out how far each box has to scroll, and move the
      // element's expected position along, so that the outer boxes account for the inner ones.
      const r = el.getBoundingClientRect();
      let top = r.top, left = r.left;
      const plan = [];
      const along = (start, size, viewStart, viewSize, at, max) => {
        const edge = Math.min(24, viewSize * 0.08);
        const fits = start >= viewStart + edge && start + size <= viewStart + viewSize - edge;
        if (fits && !o.force) return 0;
        // Centre it; something longer than the view starts at the top instead.
        const want = size > viewSize - 2 * edge ? start - viewStart - edge : start + size / 2 - (viewStart + viewSize / 2);
        return Math.max(-at, Math.min(max - at, want));
      };
      for (const box of boxes) {
        const b = box === page ? null : box.getBoundingClientRect();
        const view = b ? { top: b.top + box.clientTop, left: b.left + box.clientLeft, h: box.clientHeight, w: box.clientWidth }
          : { top: 0, left: 0, h: innerHeight, w: innerWidth };
        const dy = Math.round(along(top, r.height, view.top, view.h, box.scrollTop, box.scrollHeight - box.clientHeight));
        const dx = Math.round(along(left, r.width, view.left, view.w, box.scrollLeft, box.scrollWidth - box.clientWidth));
        top -= dy; left -= dx;
        if (dy || dx) plan.push({ box, dy, dx, y: box.scrollTop, x: box.scrollLeft, behaviour: box.style.scrollBehavior });
      }
      const distance = Math.max(0, ...plan.map(p => Math.max(Math.abs(p.dy), Math.abs(p.dx))));
      if (!distance) return resolve(0);
      // A short hop is quick, a long way takes longer, but never so long that it drags.
      const ms = o.ms || Math.max(500, Math.min(1500, 350 + 0.6 * distance));
      // The page's own smooth scrolling would lag behind every step of this one.
      for (const p of plan) p.box.style.scrollBehavior = 'auto';
      const started = performance.now();
      const step = () => {
        const t = Math.min(1, (performance.now() - started) / ms);
        const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        for (const p of plan) { p.box.scrollTop = p.y + p.dy * e; p.box.scrollLeft = p.x + p.dx * e; }
        if (t < 1) return requestAnimationFrame(step);
        for (const p of plan) p.box.style.scrollBehavior = p.behaviour;
        resolve(distance);
      };
      requestAnimationFrame(step);
    }), { ms, force });
    if (moved) {
      mark('scroll');
      // A breath for the eye to arrive before the next thing happens.
      await page.waitForTimeout(300 * pace);
    }
    return moved;
  };

  const camera = async (locator, { scale = 2, ms = CAMERA_MS, hold = 1200, keepScale = false } = {}) => {
    await locator.waitFor({ state: 'visible', timeout: 5000 });
    await scroll(locator);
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

    /**
     * Opening card that orients the viewer before anything moves. Two short sentences:
     *   scenario: where we are and in what state (and that the data is mocked, if it is)
     *   shows:    what this video is meant to show or prove
     * Either may be left out. In e2e and feature mode it takes the whole frame; in the other modes
     * (and with --crop) it is a card over the dimmed page.
     *   tags:   topics shown as pills, default: the ones given with --tags
     *   teaser: full-screen intro only. A locator or true: screenshot of that element or of the page,
     *           taken now and shown next to the text. Default: the image given with --teaser.
     */
    async intro({ scenario = '', shows = '', tags = opts.tags || [], teaser = null } = {}, ms = null) {
      // Tags name the topic at a glance (file-upload, project); they usually come from the scope
      // of the branch's commits, via --tags.
      const pill = size => tags.map(t => `<span style="display:inline-block;margin:0 ${z(8)} ${z(8)} 0;padding:${z(size * 0.3)} ${z(size * 0.8)};` +
        `border-radius:999px;background:rgba(59,130,246,.22);color:#bfdbfe;font-size:${z(size)};font-weight:600">${esc(t)}</span>`).join('');
      if (fullScreen) {
        // The teaser is a picture of what the video is about, next to the text: a file given with
        // --teaser, or a screenshot taken right now of an element (a locator) or the page (true).
        let image = opts.teaser || null;
        if (teaser) {
          try {
            const shot = teaser === true ? await page.screenshot({ type: 'jpeg', quality: 85 }) : await teaser.screenshot({ type: 'jpeg', quality: 90 });
            image = `data:image/jpeg;base64,${shot.toString('base64')}`;
          } catch {}
        }
        mark('intro');
        const big = (label, value) => (value ? `<div style="margin-top:${z(30)}"><div style="font-size:${z(15)};font-weight:600;letter-spacing:.1em;` +
          `text-transform:uppercase;color:#93c5fd">${esc(label)}</div><div style="margin-top:${z(10)};font-size:${z(image ? 28 : 34)};font-weight:600;line-height:1.3">${esc(value)}</div></div>` : '');
        const words = `<div style="flex:1;min-width:0">${tags.length ? `<div>${pill(15)}</div>` : `<div style="margin-top:${z(-30)}"></div>`}` +
          `${big(text.scenario, scenario)}${big(text.shows, shows)}</div>`;
        const picture = image ? `<img src="${image}" style="flex:none;max-width:46%;max-height:${px(opts.size.height * 0.62)};border-radius:${z(12)};` +
          `border:1px solid rgba(255,255,255,.16);box-shadow:0 18px 60px rgba(0,0,0,.5)">` : '';
        // A picture takes a moment to look at, on top of the time to read.
        const time = ms || readMs(`${scenario} ${shows}`, 4000) + (image ? 1500 : 0);
        await page.screencast.showOverlay(cover(`<div style="display:flex;align-items:center;gap:${z(56)}">${words}${picture}</div>`, image ? 1120 : 980), { duration: time });
        return;
      }
      mark('intro');
      ms = ms || readMs(`${scenario} ${shows}`, 4000);
      const row = (label, value) => (value ? `<div style="margin-top:${z(16)}"><div style="font-size:${z(13)};letter-spacing:.06em;` +
        `text-transform:uppercase;opacity:.65">${esc(label)}</div><div style="margin-top:${z(4)};font-size:${z(20)};line-height:1.4">${esc(value)}</div></div>` : '');
      // With --crop there is no backdrop: it would fill the frame and leave nothing to cut away.
      const backdrop = opts.crop ? '' : '<div style="position:absolute;inset:0;background:rgba(17,24,39,.45)"></div>';
      await page.screencast.showOverlay(backdrop +
        `<div style="position:absolute;left:${px(area.x + area.w / 2)};top:${px(area.y + area.h / 2)};transform:translate(-50%,-50%);` +
        `box-sizing:border-box;width:max-content;max-width:${px(Math.min(area.w * 0.9, 760 * ui))};padding:${z(12)} ${z(34)} ${z(28)};background:#111827;` +
        `color:#fff;border-radius:${z(14)};${FONT};box-shadow:0 10px 40px rgba(0,0,0,.35)">${tags.length ? `<div style="margin-top:${z(18)};margin-bottom:${z(-8)}">${pill(12)}</div>` : ''}${row(text.scenario, scenario)}${row(text.shows, shows)}</div>`, { duration: ms });
    },

    /** Chapter card between sections of the story: the whole frame in e2e and feature mode, else a card over the blurred page. */
    async chapter(title, description = '', ms = readMs(`${title} ${description}`)) {
      mark(`chapter: ${title}`);
      await showCard(title, description, ms);
    },

    /** Small caption at the bottom naming what happens next. It stays up while the next actions run. */
    async step(label, ms = readMs(label)) {
      mark(`step: ${label}`);
      // Captions share one spot, so a new one replaces the one before instead of covering it.
      if (caption) await caption.remove();
      // With --crop the caption sits centred under the content, so the cut-out stays balanced.
      const overlay = await page.screencast.showOverlay(badge(label, 'info', opts.crop ? 'bottom' : 'bottom-left'));
      const mine = { remove: async () => { if (caption === mine) caption = null; await overlay.dispose().catch(() => {}); } };
      caption = mine;
      background(page.waitForTimeout(ms).then(() => (caption === mine ? mine.remove() : null)));
      await page.waitForTimeout(350 * pace);
    },

    /** Pause so a viewer can take in the current state. */
    async hold(ms = 1000) { await page.waitForTimeout(ms * pace); },

    /** Type like a person, at the mode's speed. */
    async type(locator, value, { delay = preset.typeDelay } = {}) {
      await scroll(locator);
      await locator.click();
      await locator.pressSequentially(value, { delay });
    },

    /**
     * Glide to an element and centre it, in whatever scrolls: the page, a dialog's body, a list.
     * Use it to show something that is below the fold. `hold` is the pause after arriving.
     */
    async scrollTo(locator, { ms = null, hold = 600 } = {}) {
      await scroll(locator, { ms, force: true });
      if (hold) await page.waitForTimeout(hold * pace);
    },

    /** Click, gliding there first if the element is out of view. A plain locator.click() jumps. */
    async click(locator, options) {
      await scroll(locator);
      await locator.click(options);
    },

    /** Hover, gliding there first if the element is out of view. */
    async hover(locator, options) {
      await scroll(locator);
      await locator.hover(options);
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
      // An outline around something out of view would be drawn off-screen; go there first.
      await scroll(locator);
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
      // With --crop the badge appears where the caption is, so the caption makes way for it.
      if (opts.crop && caption) await caption.remove();
      if (!ok) sound('error');
      await page.screencast.showOverlay(badge(`${ok ? '✓' : '✗'} ${label}`, ok ? 'good' : 'bad', 'bottom'), { duration: readMs(label) });
      return ok;
    },
  };

  // --crop: find where the page's content is and put the overlay area around it. Only things that
  // show something count (text, images, form controls), not the wrappers around them, which often
  // span the full width. This only decides where captions go; what the video is finally cut to is
  // measured from the recorded picture, so a tooltip that opens later is still inside.
  const fitArea = async () => {
    const box = await page.evaluate(() => {
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      const add = r => {
        if (r.width < 1 || r.height < 1 || r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) return;
        x1 = Math.min(x1, r.left); y1 = Math.min(y1, r.top); x2 = Math.max(x2, r.right); y2 = Math.max(y2, r.bottom);
      };
      const range = document.createRange();
      for (const el of document.body.querySelectorAll('*')) {
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) continue;
        const rect = el.getBoundingClientRect();
        // An empty element counts too (a coloured box, an icon), unless it is a full-width spacer.
        if (/^(IMG|SVG|CANVAS|VIDEO|IFRAME|INPUT|BUTTON|SELECT|TEXTAREA)$/i.test(el.tagName) || (!el.firstChild && rect.width < innerWidth * 0.9)) add(rect);
        for (const node of el.childNodes) {
          if (node.nodeType === 3 && node.textContent.trim()) { range.selectNodeContents(node); add(range.getBoundingClientRect()); }
        }
      }
      return x2 > x1 ? { x1, y1, x2, y2 } : null;
    });
    if (!box) return;
    const W = opts.size.width, H = opts.size.height;
    // Room above and below the content for one row of captions each, and enough width for a
    // caption of ordinary length to stay on one line.
    const w = Math.min(W, Math.max(box.x2 - box.x1 + 96 * ui, 720 * ui));
    const x = Math.max(0, Math.min(W - w, (box.x1 + box.x2) / 2 - w / 2));
    const y = Math.max(0, box.y1 - 76 * ui), bottom = Math.min(H, box.y2 + 76 * ui);
    area = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(bottom - y) };
    report.area = area;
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
    if (opts.crop) await fitArea();
    if (opts.capture) await page.screencast.start({ path: opts.out, size: opts.size, fps: opts.fps || preset.fps });
    t0 = Date.now();
    await page.screencast.showOverlay(PULSE_KEYFRAMES);
    // Playwright pins the action title to a corner of the frame, far from a small component, so
    // with --crop it is left out; the step captions say what happens.
    const actions = opts.crop ? { ...preset.actions, style: { ...preset.actions.style, title: 'display:none' } } : preset.actions;
    await page.screencast.showActions(actions);
    // Open on a second of the untouched page, so a viewer sees where the story starts.
    await page.waitForTimeout(LEAD_MS);
  };

  const finish = async () => {
    if (opts.mode === 'e2e' && report.checks.length) {
      const passed = report.checks.filter(c => c.ok).length;
      mark('summary');
      const line = text.passed(passed, report.checks.length);
      await showCard(text.summary, line, readMs(`${text.summary} ${line}`, 3000));
    }
    const errors = [...report.consoleErrors, ...report.pageErrors];
    if (opts.mode === 'bug' && errors.length) {
      mark('console-errors');
      sound('error');
      const lines = errors.slice(0, 3).map(e => `<div style="margin-top:${z(6)};font-family:ui-monospace,Consolas,monospace;font-size:${z(13)}">${esc(e.text)}</div>`).join('');
      await page.screencast.showOverlay(
        `<div style="position:absolute;left:${px(area.x + 16 * ui)};width:${px(area.w - 32 * ui)};box-sizing:border-box;` +
        `bottom:${px(opts.size.height - area.y - area.h + 16 * ui)};padding:${z(12)} ${z(16)};background:${TONES.bad};color:#fff;` +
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
