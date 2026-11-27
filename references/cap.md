# Recording with Cap instead of Playwright

Status: experimental. The commands below come from Cap's documentation (cap.so/docs/agents); this
path has not been run end to end with this skill yet. Tell the user that when you use it.

## When Cap is the better recorder

Playwright's own video is the default because it runs headless, needs no display and produces a
file you can attach to a pull request. Reach for Cap when the user wants what only Cap offers:

- a share link with timestamped comments, transcript and summary (user testing, stakeholder review)
- Cap's Studio look (backgrounds, its own zoom editor) or 4K export for a rollout video
- a recording of a real person clicking through, rather than a scripted run

Cap records a screen or a window. It does not drive the app, so the scenario still runs through
`record.mjs`; Cap only replaces the capture.

## Prerequisites

- Cap CLI installed and signed in: `cap doctor --json` must report a healthy setup.
- A machine with a display. Cap cannot capture in CI or other headless environments.
- Skill and MCP server for Claude, if wanted: `cap agents install --target claude --component all --dry-run --json`
  to preview, the same with `--yes` instead of `--dry-run` to apply.

## Flow

Cap requires explicit user confirmation before every recording and every upload. Ask first, and
name what will be captured (which screen or window) and where an upload would go.

1. Find the capture target: `cap targets --json`.
2. Start Cap, detached, with a duration a little longer than the scenario:
   `cap record start --mode studio --duration 40 --json` (use `--mode instant` for a share link right away).
3. Run the scenario in a visible browser without Playwright's own video:
   `node <skill-dir>/scripts/record.mjs --mode feature --scenario <file> --url <url> --headed --no-capture`
4. Stop: `cap record stop`.
5. Studio mode only: export with `cap export ./recording.cap --quality 4k`.
6. Only after the user agrees: `cap upload ./recording.mp4 --json`, then pass on the link.

Run `cap guide --json` or `cap <command> --help` for the exact flags of the installed version;
they are the authority, not this file.

## Known gaps

- With `--no-capture` there are no still frames and no size check, because there is no Playwright
  video to inspect. Review the Cap recording itself before reporting it as done.
- It is not verified that chapter cards, callouts and highlights drawn by the kit appear in a Cap
  recording of the browser window. Check the first recording for them.
- Whether Cap's own zooms can be set without its editor is not documented. Use the kit's
  `zoomTo` / `panTo`, which are part of the page and therefore visible to any recorder.
