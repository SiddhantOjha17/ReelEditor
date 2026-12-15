#!/usr/bin/env node
// B-roll quality scan: for every clip (and photo: sharpness only), find the steadiest and sharpest stretches so Stage 2 can pick a good
// in-point instead of just "skip the first second". Adds numbers to the visual description you write by eye.
//
// Usage: node <SKILL_DIR>/scripts/analyze-broll.mjs b-roll [--len 2.5] [--out behind-the-scenes/stage2/broll_quality.json] [--photos-from raw]
//   --photos-from DIR  also scan the photos (only) in DIR, for example photos dropped into footage/
//   --len S   length of the stretch to look for (default 2.5 s, the middle of the usual 1.5 to 3.5 s cutaway)
// Per clip: width/height (displayed), duration, `sharpness` (Laplacian variance at a fixed 240 px width, so clips are
// comparable), `shake` (camera jerk: how much the frame-to-frame motion changes, in pixels at 240 px width; a steady
// tracking shot is low, a handheld wobble is high), `soft` / `shaky` flags relative to the other clips in the folder,
// and the `best_windows` (up to 3, not overlapping): { start, end, shake, sharpness }.
// Measures image quality only: it does not know what the clip SHOWS. Look at the frames for that.
// Cross-platform: Node + ffmpeg only.
import { writeFileSync } from "node:fs";
import { parseArgs, die, ffmpeg, probeFile, walkMedia, round, fwd, ensureParent, VISUAL_EXT, IMAGE_EXT } from "./lib/common.mjs";

const args = parseArgs(process.argv.slice(2));
const src = args.pos[0];
if (!src) die("Usage: node analyze-broll.mjs <b-roll folder> [--len 2.5] [--out file]");
const LEN = args.num("len", 2.5);
const FPS = 10, W = 240;

function frames(file, h) {
  const r = ffmpeg(["-v", "error", "-nostdin", "-i", file, "-an", "-vf", `fps=${FPS},scale=${W}:${h},format=gray`, "-f", "rawvideo", "-"], { binary: true });
  if (r.status !== 0) die(`decode failed: ${file}\n${r.stderr ? r.stderr.toString() : ""}`);
  const buf = r.stdout, n = Math.floor(buf.length / (W * h));
  return Array.from({ length: n }, (_, i) => buf.subarray(i * W * h, (i + 1) * W * h));
}
function laplacianVar(f, h) {
  let s = 0, s2 = 0, c = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x, v = 4 * f[i] - f[i - 1] - f[i + 1] - f[i - W] - f[i + W];
    s += v; s2 += v * v; c++;
  }
  return s2 / c - (s / c) ** 2;
}
// integer global translation between two frames by SAD over a central crop (search +-R px)
function shift(a, b, h, R = 6) {
  const x0 = R + 4, x1 = W - R - 4, y0 = R + 4, y1 = h - R - 4, step = 2;
  let best = Infinity, bx = 0, by = 0;
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    let sad = 0;
    for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) sad += Math.abs(a[y * W + x] - b[(y + dy) * W + x + dx]);
    if (sad < best) { best = sad; bx = dx; by = dy; }
  }
  return [bx, by];
}

const clips = [];
// --photos-from raw: also take the PHOTOS (never the videos, those are A-roll takes) from another folder
const photoDir = args.opt("photos-from", null);
const extra = photoDir ? walkMedia(photoDir, IMAGE_EXT).filter((f) => IMAGE_EXT.has(f.slice(f.lastIndexOf(".")).toLowerCase())) : [];
for (const file of [...walkMedia(src, VISUAL_EXT), ...extra]) {
  const p = probeFile(file);
  const h = Math.max(8, Math.round((W * p.height) / p.width / 2) * 2);
  if (p.kind === "image") {
    // a photo: sharpness only (no motion, no windows)
    const r = ffmpeg(["-v", "error", "-nostdin", "-i", file, "-frames:v", "1", "-vf", `scale=${W}:${h},format=gray`, "-f", "rawvideo", "-"], { binary: true });
    if (r.status !== 0 || r.stdout.length < W * h) die(`decode failed: ${file}\n${r.stderr ? r.stderr.toString() : ""}`);
    clips.push({ file: fwd(file), kind: "image", width: p.width, height: p.height, sharpness: round(laplacianVar(r.stdout.subarray(0, W * h), h), 1) });
    continue;
  }
  const fr = frames(file, h);
  if (fr.length < 6) { clips.push({ file: fwd(file), width: p.width, height: p.height, duration_s: round(p.duration_s, 2), note: "too short to analyse" }); continue; }
  const sharp = fr.map((f) => laplacianVar(f, h));
  const t = [[0, 0]];
  for (let i = 1; i < fr.length; i++) { const [dx, dy] = shift(fr[i - 1], fr[i], h); t.push([dx, dy]); }
  // jerk = change of motion between consecutive frame pairs
  const jerk = t.map((_, i) => (i < 2 ? null : Math.hypot(t[i][0] - 2 * t[i - 1][0] + t[i - 2][0], t[i][1] - 2 * t[i - 1][1] + t[i - 2][1])));
  const med = [...sharp].sort((a, b) => a - b)[Math.floor(sharp.length / 2)];
  const nWin = Math.min(fr.length, Math.round(LEN * FPS));
  const wins = [];
  for (let i = 2; i + nWin <= fr.length; i++) {
    let j = 0, s = 0;
    for (let k = i; k < i + nWin; k++) { j += jerk[k]; s += sharp[k]; }
    wins.push({ i, shake: j / nWin, sharp: s / nWin });
  }
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  clips.push({
    file: fwd(file), kind: "video", width: p.width, height: p.height, duration_s: round(p.duration_s, 2),
    sharpness: round(mean(sharp), 1), shake: round(mean(jerk.filter((x) => x !== null)), 2),
    _wins: wins, _med: med, _nWin: nWin,
  });
}
// relative flags across the folder: videos against videos, photos against photos (a photo is always sharper than a frame of video)
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const ok = clips.filter((c) => c.sharpness !== undefined && c.kind !== "image");
const photos = clips.filter((c) => c.kind === "image");
const photoSharpMed = photos.length ? med(photos.map((c) => c.sharpness)) : 0;
for (const c of photos) c.soft = photos.length > 1 && c.sharpness < 0.6 * photoSharpMed;
const sharpMed = ok.length ? med(ok.map((c) => c.sharpness)) : 0, shakeMed = ok.length ? med(ok.map((c) => c.shake)) : 0;
for (const c of ok) {
  c.soft = ok.length > 1 && c.sharpness < 0.6 * sharpMed;
  c.shaky = ok.length > 1 && c.shake > 1.5 * shakeMed;
  // best windows: lowest shake among windows whose sharpness is not far below the clip's median, greedy, non-overlapping
  const cand = c._wins.filter((w) => w.sharp >= 0.7 * c._med).sort((a, b) => a.shake - b.shake);
  const chosen = [];
  for (const w of cand) { if (chosen.length >= 3) break; if (chosen.every((x) => Math.abs(x.i - w.i) >= c._nWin)) chosen.push(w); }
  c.best_windows = chosen.map((w) => ({ start: round(w.i / FPS, 1), end: round((w.i + c._nWin) / FPS, 1), shake: round(w.shake, 2), sharpness: round(w.sharp, 1) })).sort((a, b) => a.start - b.start);
  delete c._wins; delete c._med; delete c._nWin;
}
const report = { note: "Image quality only (sharpness at 240 px width, camera jerk in px at 240 px width). Flags are relative to the other clips in the folder. Photos (kind: image) get sharpness only.", len_s: LEN, clips };
if (args.opt("out", null)) { ensureParent(args.opt("out")); writeFileSync(args.opt("out"), JSON.stringify(report, null, 1)); console.log(`wrote ${args.opt("out")}`); }
console.log(JSON.stringify(report, null, 2));
