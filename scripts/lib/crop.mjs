import { spawnSync } from 'node:child_process';

/**
 * Find the part of a recording that ever shows something, for --crop.
 *
 * It is measured from the recorded picture and not from the page's DOM, because the picture is
 * the truth: a tooltip, a dropdown, the click pulse and the kit's own captions all count, wherever
 * they come from. Everything that differs from the background colour in any frame is inside the
 * returned rectangle, plus `pad` pixels of air around it.
 *
 * Returns { x, y, w, h } with even numbers (H.264 needs them), or null with a reason when cutting
 * would gain nothing or the background is not one flat colour.
 */
export function detectCrop(video, size, pad) {
  const W = size.width, H = size.height;
  // The background is whatever the top-left corner shows; nothing of the page or the kit is there
  // on a page that is worth cropping.
  const corner = spawnSync('ffmpeg', ['-v', 'error', '-ss', '0.3', '-i', video, '-frames:v', '1',
    '-vf', 'crop=8:8:2:2,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  if (corner.status !== 0 || !corner.stdout || corner.stdout.length < 3) return { rect: null, reason: 'the background colour could not be read' };
  const colour = [...corner.stdout.subarray(0, 3)].map(v => v.toString(16).padStart(2, '0')).join('');

  // Difference to a plain frame of that colour, summed over the colour channels, then the bounding
  // box of what is left. Ten frames a second are plenty: nothing worth showing is up for less.
  const graph = `[0:v]fps=10,format=gbrp[a];[1:v]format=gbrp[b];[a][b]blend=all_mode=difference:shortest=1,` +
    `format=rgb24,colorchannelmixer=rr=1:rg=1:rb=1:gr=1:gg=1:gb=1:br=1:bg=1:bb=1,format=gray,bbox=min_val=${MIN_DIFFERENCE}`;
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', video, '-f', 'lavfi', '-i', `color=c=0x${colour}:s=${W}x${H}:r=10`,
    '-filter_complex', graph, '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) return { rect: null, reason: 'ffmpeg could not measure the picture' };
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const m of r.stderr.matchAll(/x1:(\d+) x2:(\d+) y1:(\d+) y2:(\d+)/g)) {
    x1 = Math.min(x1, Number(m[1])); x2 = Math.max(x2, Number(m[2]));
    y1 = Math.min(y1, Number(m[3])); y2 = Math.max(y2, Number(m[4]));
  }
  if (!(x2 > x1 && y2 > y1)) return { rect: null, reason: 'nothing but background was found' };

  const even = (n, up) => (up ? Math.ceil(n / 2) : Math.floor(n / 2)) * 2;
  const x = even(Math.max(0, x1 - pad)), y = even(Math.max(0, y1 - pad));
  const w = even(Math.min(W, x2 + 1 + pad) - x), h = even(Math.min(H, y2 + 1 + pad) - y);
  if (w * h > 0.85 * W * H) return { rect: null, reason: 'the content already fills the frame' };
  return { rect: { x, y, w, h }, background: `#${colour}` };
}

// How far a pixel has to be from the background to count. High enough to ignore the noise of the
// video compression, low enough for a light grey border on white.
const MIN_DIFFERENCE = 40;
