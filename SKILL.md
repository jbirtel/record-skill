---
name: record
description: Record a video of a web app as proof or as a demo, with chapters, action callouts, highlights, zoom and pan. Use whenever the user asks to record, film, capture or screencast something in the browser, or types /record. Typical asks are "/record bug", "/record E2E test", "/record user testing", "/record feature for rollout", "show me a video that this works", "make a demo video of the new feature", "prove the fix with a recording", or attaching a walkthrough video to a pull request. Also use it after finishing a user-facing change when the user wants visual proof of the result rather than a description.
---

# Record

Produce a short video of a web app that either proves something (a bug exists, a flow works) or
shows something (a walkthrough, a feature for rollout). You write a small scenario file; a bundled
script records it with the Playwright CLI, adds the annotations, and hands back the video, a JSON
report and still frames so you can check the result.

`<skill-dir>` below is this skill's base directory.

## Pick the mode

The first word after `/record` usually names it. If the user did not say, infer it from what they
want the viewer to conclude, and ask only when that is unclear.

| Mode | The viewer should conclude | What the video looks like |
| --- | --- | --- |
| `bug` | "This is broken, and here is how to reproduce it" | Numbered steps, every action named, target outlined in red, failed expectation shown, console errors listed at the end |
| `e2e` | "This flow works" | A chapter per part, a green or red badge per check, a summary card with the pass count |
| `user-testing` | "This is how a person gets through the task" | Slow pace, cursor and click pulse only, captions phrased as the task |
| `feature` | "This is new and worth using" | Smooth 60 fps, cursor with click ring, zoom and pan onto the key moments |

## Workflow

### 1. Check the setup once

Run `node <skill-dir>/scripts/setup.mjs --check`. If the Playwright CLI or Chromium is reported
missing, tell the user and offer to run `node <skill-dir>/scripts/setup.mjs`, which installs them
(it downloads a browser, so ask first).

### 2. Know the flow before you film it

A recording of a guess is worthless as proof. Establish the exact steps and locators first:

- If a Playwright spec already covers the flow, reuse its locators and order.
- Otherwise read the relevant component code, or walk the page with the Playwright CLI
  (`open`, `snapshot`, `click` ...) and note what you clicked.
- Make sure the app is running and note its URL. If it needs a login, ask the user for a storage
  state file (`playwright-cli state-save`) and pass it with `--state`; never type real
  credentials into the page yourself.

### 3. Write the scenario

Copy the matching template from `<skill-dir>/assets/templates/<mode>.js` into the project (for
example `recordings/scenarios/<name>.js`) and adapt it. A scenario is one function:

```js
export default async (page, kit) => {
  await kit.chapter('Export', 'CSV mit einem Klick');
  await page.getByRole('button', { name: 'Export' }).click();
  await kit.check('Erfolgsmeldung erscheint', () => page.getByRole('status').waitFor({ timeout: 3000 }));
  await kit.zoomTo(page.getByRole('status'));
  await kit.highlight(page.getByRole('status'), 'Fertig in unter einer Sekunde');
  await kit.zoomOut();
};
```

Every click made through `page` is marked automatically with an animated cursor and a pulse ring
at the click point, in every mode; there is nothing to call for that.

`page` is a normal Playwright page. The file is inlined into a sandbox, so it cannot `import`,
`require` or read files, and Playwright's `expect` is not available: use `kit.check` instead.

The kit:

| Call | Effect |
| --- | --- |
| `kit.chapter(title, description?, ms?)` | Full-screen card over the blurred page. Between sections. |
| `kit.intro({ scenario, shows, tags, teaser })` | Opening screen with two labelled sentences: the scenario, and what the video shows. Full screen in `e2e` and `feature` mode, a card over the dimmed page otherwise. |
| `kit.step(label, ms?)` | Caption at the bottom left naming what happens next. It stays up while the following actions run. |
| `kit.check(label, fn)` | Runs `fn`, shows a green or red badge, records the result. Passes unless `fn` throws or returns `false`. Returns `true`/`false` and never stops the recording. |
| `kit.zoomTo(locator, { scale, ms, hold })` | Camera zooms onto the element. Scale defaults to 2 and is capped so the element fits. |
| `kit.panTo(locator, { ms, hold })` | Camera moves to another element at the current zoom. |
| `kit.zoomOut({ ms })` | Back to the normal view. |
| `kit.highlight(locator, label?, { ms, color, sticky })` | Outline with optional label. |
| `kit.note(text, { tone, position, ms, sticky })` | Pinned note; tone is `info`, `good` or `bad`. |
| `kit.scrollTo(locator, { ms, hold })` | Glides to the element and centres it, in whatever scrolls: the page, a dialog's body, a list. |
| `kit.click(locator)`, `kit.hover(locator)` | Like the Playwright calls, but glide to the element first if it is out of view. |
| `kit.type(locator, text)` | Types like a person at the mode's speed. |
| `kit.hold(ms)` | Pause so the viewer can take in the state. |

Text stays on screen long enough to read: about a second plus 60 ms per character, and at least
2.5 seconds. Pass `ms` only when a text should stay longer or shorter than that. Keep captions
short all the same; a long sentence holds the video up for as long as it takes to read.

Things that make the difference between a clip and a proof:

- **Say what is expected before showing what happens.** A red total means nothing unless the
  viewer has read "Summe sinkt auf 90,00 €" first. That is what `kit.check` labels are for.
- **End on the evidence.** The last seconds should show the wrong value, the success message or
  the finished feature, held long enough to read.
- **Zoom, then highlight.** A highlight is placed where the element is at that moment and does not
  follow a later camera move.
- **Zoom out before navigating or scrolling**, so the camera and the page do not fight.
- **Never let the view jump.** A plain `locator.click()` on something out of view makes Playwright
  jump there, which in a video is a cut without warning. Use `kit.click` for anything that may be
  below the fold, and `kit.scrollTo` when the point is to show something the viewer has to scroll
  for. `highlight`, `zoomTo` and `type` glide there by themselves. A check on something that is
  out of view proves nothing to the viewer: scroll to it first, then check and highlight it.
- **Open with `kit.intro`.** Before anything moves, the viewer needs two things: where they are,
  and what to watch for. `scenario` sets the scene in one sentence: which screen, in what state.
  When the data is mocked (a Storybook story, MSW, fixtures, a seeded test tenant) say so here,
  including that there is no backend. `shows` states the point of the video in one sentence, as a
  claim the viewer can then verify: "Before the fix the checkbox sits at the end of the summary,
  not in the footer", not "checkbox position". Without it the first seconds are a screen nobody
  can place and a proof of nobody knows what.
- **In `e2e` and `feature` mode the intro fills the frame**, so give it something to look at.
  *Tags* name the topic at a glance: pass `--tags auto` to read them from the scopes of the
  branch's commits (`feat(file-upload): ...` gives `file-upload`, `fix: onbehalf - ...` gives
  `onbehalf`), or `--tags file-upload,project` when the commits name no topic or the wrong one.
  Check the `tags` field of the JSON summary: one or two tags that fit beat four that do not.
  A *teaser* is a picture of what the video is about, shown next to the text. For something that
  is on the page from the start, pass `teaser: locator` (or `true` for the whole page) to
  `kit.intro`. For something that only exists at the end, such as the result of the feature,
  record once, pick the still frame that shows it from `<name>.frames/`, and record again with
  `--teaser <that frame>`. Chapters, the result card and step captions are not full screen: they
  accompany what is on screen.
- **Keep it short.** 15 to 40 seconds is plenty for one point. Cut steps that prove nothing.
- **Do not pad.** `chapter`, `check`, `highlight` and `note` already hold for as long as they are
  shown, so no `kit.hold` is needed after them. Every video opens on one second of the untouched
  page by itself, and the frozen tail after the last step is cut off automatically.
- **Sound comes by itself.** Every click and key press is audible, and a soft plop marks each error
  message (a failed check, a `note` with tone `bad`, the console-error panel, an abort). Nothing
  to do in the scenario; `--no-sound` turns it off.
- **A single component on an empty page gets `--crop`.** A Storybook story, or any page where the
  thing to show is small and the rest is blank, would otherwise be a small component lost in a
  1920x1080 frame. With `--crop` the video is cut down to everything that was ever shown (the
  component, a tooltip or dropdown that opens, the captions) plus a margin, and captions sit
  centred under the component. For a story, record its own page (`iframe.html?id=<story-id>&viewMode=story`),
  not the Storybook shell with sidebar and toolbar. Leave out `zoomTo` and `panTo` in such a
  scenario: a zoom fills the frame and leaves nothing to cut. It needs a plain, single-colour
  background; the JSON summary's `crop` field shows the cut-out, or a warning says why none was made.
- **Write captions in the language the user writes in**, and pass `--lang en` if that is English
  (it controls the built-in texts such as the summary card).
- In `bug` mode a failing check is the goal, not a problem. Do not "fix" the scenario until it passes.

### 4. Record

```bash
node <skill-dir>/scripts/record.mjs --mode <mode> --scenario <file> --url <app-url> --out recordings/<name>.mp4
```

Recordings are 1920x1080 by default (`--size` overrides that when a flow needs another shape).
Useful options: `--state <file>` for a saved login, `--config <file>` for a
playwright-cli config (set `bypassCSP` there if a strict Content Security Policy hides the
overlays), `--headed` to watch, `--tags` and `--teaser` for the intro, `--crop` for a single component (see above), `--gif` for an extra GIF, `--no-sound` for a silent video. Run with
`--help` for the full list.

The script prints a JSON summary. Exit code 0 means recorded, 2 means recorded but at least one
check failed, 1 means the scenario aborted or the tooling failed.

### 5. Look at what you recorded

The summary lists still frames taken at every chapter, check and camera move, plus the last frame.
Read them before you say anything about the video. Look for: the right page and state, overlays
that sit on the element they describe, text that is readable, nothing important cropped by a zoom,
and an ending that shows the evidence. If something is off, fix the scenario and record again.
Two or three rounds are normal.

If the scenario aborted, the video still exists and ends with a red "Abbruch" note. That is
usually a wrong locator or a missing wait, not a finding about the app. Fix it and rerun, unless
the abort itself is the bug the user asked about.

### 6. Hand it over

Report plainly, and match the claim to the evidence:

- where the video, the report and the frames are, with length and size
- what it shows, in one or two sentences
- for `e2e`: how many checks passed, and each failed check by name
- for `bug`: whether the defect reproduced, the observed versus the expected value, any console errors
- anything you could not record or verify

A video proves only what was on screen during that run. Say "the recording shows X", not "X is
fixed everywhere".

Sharing is the user's call. Offer, and do it only after a yes:

- Pull request or issue: `gh pr comment <n> --body "..." --attach <video>` needs GitHub CLI 2.99
  or newer; `setup.mjs --check` tells you whether it is there. GitHub takes MP4 as is; the limit
  is 10 MB on free plans, and the script warns above that.
- Cap share link, Studio export or a recording of a real person: read `references/cap.md`.

## Limits worth knowing

- Web apps in Chromium only. Native apps and other browsers are out of scope.
- The zoom scales the page itself, which keeps text sharp, but the animated cursor stays where the
  last click happened while the camera moves. Avoid clicking while zoomed in.
- Elements with `position: fixed` move with the page during a zoom.
- A target inside a modal `<dialog>` or an open popover zooms that dialog or popover only; the page
  behind it stays as it is. Content inside an iframe zooms with the page, and is addressed with
  `page.locator('iframe').contentFrame()`.
- The page's own audio is not recorded; the sound in the video is added from the noted clicks,
  key presses and error messages.
