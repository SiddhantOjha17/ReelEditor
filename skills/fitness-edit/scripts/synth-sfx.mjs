#!/usr/bin/env node
// Makes the few starter sound effects that are original to this repo (whooshes, a riser, a sub hit), in pure Node,
// so they carry no third-party licence. Deterministic: the same command always writes the same files.
// Usage: node <SKILL_DIR>/scripts/synth-sfx.mjs [--out sfx]
// Writes mono 48 kHz 16-bit WAV files, each peaking at -3 dBFS: whoosh_short, whoosh_long, whoosh_down, riser, sub_hit.
import { join } from "node:path";
import { parseArgs, writeWav, fwd } from "./lib/common.mjs";

const SR = 48000;
const args = parseArgs(process.argv.slice(2));
const out = args.opt("out", "sfx");

// small seeded noise source so the output never changes between runs
let seed = 0x9e3779b9;
const noise = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return ((seed >>> 0) / 0xffffffff) * 2 - 1; };

/** Noise through a state-variable band-pass whose centre frequency sweeps from f0 to f1 (log), shaped by an envelope. */
function sweep(dur, f0, f1, q, env) {
  const n = Math.round(dur * SR), y = new Float32Array(n);
  let low = 0, band = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n, f = f0 * Math.pow(f1 / f0, t), g = 2 * Math.sin(Math.PI * f / SR);
    const x = noise();
    low += g * band; const high = x - low - band / q; band += g * high;
    y[i] = band * env(t);
  }
  return y;
}
const bell = (t) => Math.sin(Math.PI * t) ** 2;                       // rises and falls
const swell = (t) => Math.pow(t, 2.2) * (t > 0.92 ? (1 - t) / 0.08 : 1); // builds, cuts off at the end

function normalise(x, peakDb = -3) {
  let m = 0; for (const v of x) m = Math.max(m, Math.abs(v));
  const k = m ? 10 ** (peakDb / 20) / m : 1;
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = x[i] * k;
  const f = Math.round(0.004 * SR); for (let i = 0; i < f && i < y.length; i++) { y[i] *= i / f; y[y.length - 1 - i] *= i / f; } // 4 ms edges: no clicks
  return y;
}

const files = {
  whoosh_short: sweep(0.55, 400, 3600, 1.4, bell),
  whoosh_long: sweep(1.1, 300, 4200, 1.2, bell),
  whoosh_down: sweep(0.7, 4200, 350, 1.3, bell),
  riser: (() => {                                                      // filtered noise and a rising tone, building to the end
    const d = 1.6, a = sweep(d, 250, 5000, 1.6, swell), n = a.length, y = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) { const t = i / n, f = 180 * Math.pow(7, t); ph += 2 * Math.PI * f / SR; y[i] = a[i] * 0.8 + Math.sin(ph) * 0.35 * swell(t); }
    return y;
  })(),
  sub_hit: (() => {                                                    // low thump with a short noise click on the front
    const n = Math.round(0.9 * SR), y = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, f = 38 + 70 * Math.exp(-t * 18); ph += 2 * Math.PI * f / SR;
      y[i] = Math.sin(ph) * Math.exp(-t * 5.5) + noise() * 0.5 * Math.exp(-t * 90);
    }
    return y;
  })(),
};
for (const [name, x] of Object.entries(files)) { const f = join(out, `${name}.wav`); writeWav(f, normalise(x), SR); console.log(`wrote ${fwd(f)}`); }
