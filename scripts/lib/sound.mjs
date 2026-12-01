import fs from 'node:fs';

// The browser capture has no audio, so the soundtrack is built here from the moments the kit
// noted (clicks, key presses, error messages) and mixed into the MP4 afterwards. The sounds are
// synthesised, which keeps the skill free of audio files and their licences.
const RATE = 48000;

// A fixed seed, so the same recording always gets the same soundtrack.
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One short tick: a burst of noise for the contact plus a quickly fading tone for the body.
function tick(rand, { hz, noiseMs, toneMs, lengthMs, noise = 0.5, tone = 0.6 }) {
  const n = Math.round(RATE * lengthMs / 1000);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    out[i] = noise * (rand() * 2 - 1) * Math.exp(-t / (noiseMs / 1000)) + tone * Math.sin(2 * Math.PI * hz * t) * Math.exp(-t / (toneMs / 1000));
  }
  return out;
}

const SOUNDS = {
  // Mouse click: the button going down and, a moment later and quieter, coming back up.
  click(rand) {
    const down = tick(rand, { hz: 1900, noiseMs: 1.5, toneMs: 5, lengthMs: 30 });
    const up = tick(rand, { hz: 2500, noiseMs: 1, toneMs: 4, lengthMs: 25 });
    const gap = Math.round(RATE * 0.065);
    const out = new Float32Array(gap + up.length);
    out.set(down);
    for (let i = 0; i < up.length; i++) out[gap + i] += 0.45 * up[i];
    return { samples: out, gain: 0.3 };
  },
  // Key press: duller and much quieter than a click, and every key sounds a little different.
  key(rand) {
    const raw = tick(rand, { hz: 420 + 260 * rand(), noiseMs: 6, toneMs: 10, lengthMs: 45, noise: 0.7, tone: 0.5 });
    // A one-pole low-pass takes the hiss off the noise.
    let last = 0;
    for (let i = 0; i < raw.length; i++) { last += 0.35 * (raw[i] - last); raw[i] = last; }
    return { samples: raw, gain: 0.14 + 0.04 * rand() };
  },
  // Soft "plop" for an error message: a short tone that slides upwards, like a drop of water.
  error() {
    const n = Math.round(RATE * 0.16);
    const out = new Float32Array(n);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      const hz = 290 + 360 * Math.min(1, t / 0.07);
      phase += 2 * Math.PI * hz / RATE;
      out[i] = Math.sin(phase) * Math.min(1, t / 0.004) * Math.exp(-t / 0.04);
    }
    return { samples: out, gain: 0.32 };
  },
};

/**
 * Write a mono 16-bit WAV of `seconds` length with one sound per event.
 * events: [{ t: milliseconds from the start of the video, kind: 'click' | 'key' | 'error' }]
 * Returns how many sounds of each kind were placed.
 */
export function writeSoundtrack(file, events, seconds) {
  const total = Math.max(1, Math.round(RATE * seconds));
  const mix = new Float32Array(total);
  const rand = random(20260);
  const placed = {};
  for (const e of events) {
    const make = SOUNDS[e.kind];
    if (!make || !(e.t >= 0)) continue;
    const start = Math.round(RATE * e.t / 1000);
    if (start >= total) continue;
    const { samples, gain } = make(rand);
    for (let i = 0; i < samples.length && start + i < total; i++) mix[start + i] += gain * samples[i];
    placed[e.kind] = (placed[e.kind] || 0) + 1;
  }
  const pcm = Buffer.alloc(44 + total * 2);
  pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + total * 2, 4); pcm.write('WAVEfmt ', 8);
  pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(RATE, 24); pcm.writeUInt32LE(RATE * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34);
  pcm.write('data', 36); pcm.writeUInt32LE(total * 2, 40);
  for (let i = 0; i < total; i++) pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, mix[i])) * 32767), 44 + i * 2);
  fs.writeFileSync(file, pcm);
  return placed;
}
