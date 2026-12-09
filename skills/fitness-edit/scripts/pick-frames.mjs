#!/usr/bin/env node
// Thumbnail step 1: shortlist good cover frames from a video. It scores frames for sharpness, steadiness and exposure,
// keeps the best ones apart from each other, writes them at full resolution and builds one contact sheet.
// It CANNOT see faces or expressions: the agent must LOOK at the sheet and choose (eyes open, clear face, no mid-word grimace).
//
// Usage: node <SKILL_DIR>/scripts/pick-frames.mjs <video> [--out work/thumb/cands] [--count 12] [--min-gap 1.5]
//                                                  [--from S] [--to S]
// Use the CLEAN A-roll (work/stage1/aroll_clean.mp4), not the finished export: the export has captions and cards burned in.
// Writes <out>/cand_NN_<seconds>s.jpg, <out>/sheet.jpg (cell k = candidate k, in time order) and <out>/candidates.json.
// Cross-platform: Node + ffmpeg only.
import { writeFileSync, mkdirSync } from "node:fs";
import { join, basename } from "node:path";
import { parseArgs, die, ffmpeg, probeFile, round, fwd } from "./lib/common.mjs";

const args = parseArgs(process.argv.slice(2));
const src = args.pos[0];
if (!src) die("Usage: node pick-frames.mjs <video> [--out dir] [--count 12] [--min-gap 1.5] [--from S] [--to S]");
const out = args.opt("out", "work/thumb/cands");
const COUNT = args.num("count", 12), GAP = args.num("min-gap", 1.5);
const p = probeFile(src);
if (!p.has_video || p.kind === "image") die(`${src} is not a video`);
const from = args.num("from", 0), to = Math.min(args.num("to", p.duration_s), p.duration_s);
const FPS = 8, W = 240, H = Math.max(8, Math.round((W * p.height) / p.width / 2) * 2);

const r = ffmpeg(["-v", "error", "-nostdin", "-ss", String(from), "-t", String(to - from), "-i", src, "-an", "-vf", `fps=${FPS},scale=${W}:${H},format=gray`, "-f", "rawvideo", "-"], { binary: true });
if (r.status !== 0) die(`decode failed: ${r.stderr ? r.stderr.toString() : ""}`);
const buf = r.stdout, n = Math.floor(buf.length / (W * H));
if (n < 4) die("video too short to pick frames from");
const frame = (i) => buf.subarray(i * W * H, (i + 1) * W * H);

function lapVar(f) {
  let s = 0, s2 = 0, c = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, v = 4 * f[i] - f[i - 1] - f[i + 1] - f[i - W] - f[i + W]; s += v; s2 += v * v; c++; }
  return s2 / c - (s / c) ** 2;
}
const rows = [];
for (let i = 0; i < n; i++) {
  const f = frame(i);
  let sum = 0; for (let k = 0; k < f.length; k++) sum += f[k];
  let mot = 0;
  if (i > 0) { const g = frame(i - 1); for (let k = 0; k < f.length; k += 3) mot += Math.abs(f[k] - g[k]); mot /= f.length / 3; }
  rows.push({ t: from + i / FPS, sharp: lapVar(f), luma: sum / f.length, motion: mot });
}
const pct = (a, q) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(q * a.length))];
const sharp90 = pct(rows.map((x) => x.sharp), 0.9) || 1, mot90 = pct(rows.map((x) => x.motion), 0.9) || 1;
for (const x of rows) {
  const expo = x.luma >= 70 && x.luma <= 190 ? 1 : Math.max(0.15, 1 - Math.min(Math.abs(x.luma - 130) - 60, 80) / 90);
  x.score = Math.min(1.2, x.sharp / sharp90) * (1 - 0.6 * Math.min(1, x.motion / mot90)) * expo;
}
// best first, at least GAP seconds apart, and not in the first 0.2 s (often a fade-in)
const chosen = [];
for (const x of [...rows].filter((r0) => r0.t >= from + 0.2).sort((a, b) => b.score - a.score)) {
  if (chosen.length >= COUNT) break;
  if (chosen.every((c) => Math.abs(c.t - x.t) >= GAP)) chosen.push(x);
}
chosen.sort((a, b) => a.t - b.t);

mkdirSync(out, { recursive: true });
const cands = chosen.map((x, k) => {
  const file = join(out, `cand_${String(k + 1).padStart(2, "0")}_${x.t.toFixed(2)}s.jpg`);
  const e = ffmpeg(["-v", "error", "-y", "-nostdin", "-ss", x.t.toFixed(3), "-i", src, "-frames:v", "1", "-q:v", "2", file]);
  if (e.status !== 0) die(e.stderr);
  return { n: k + 1, t: round(x.t, 2), score: round(x.score, 2), sharpness: round(x.sharp, 1), motion: round(x.motion, 2), mean_luma: round(x.luma, 0), file: fwd(file) };
});
// contact sheet: candidate k is cell k (left to right, top to bottom), in time order
const cols = 4, rowsN = Math.ceil(cands.length / cols);
const sheet = join(out, "sheet.jpg");
const nameList = join(out, "sheet_list.txt");
writeFileSync(nameList, cands.map((c) => `file '${basename(c.file).replace(/'/g, "'\\''")}'\n`).join(""));
const s = ffmpeg(["-v", "error", "-y", "-nostdin", "-f", "concat", "-safe", "0", "-i", nameList, "-vf", `scale=270:-2,tile=${cols}x${rowsN}`, "-frames:v", "1", "-q:v", "3", sheet]);
if (s.status !== 0) die(s.stderr);
const warnings = [];
if (Math.min(p.width, p.height) < 720) warnings.push(`source is ${p.width}x${p.height}: a cover at 1080x1920 will be a ${round(1080 / Math.min(p.width, p.height), 1)}x upscale and look soft. Use the original file if there is one.`);
writeFileSync(join(out, "candidates.json"), JSON.stringify({ source: fwd(src), note: "Scores measure sharpness, steadiness and exposure only. Faces and expressions were NOT checked: look at sheet.jpg and choose.", warnings, candidates: cands }, null, 1));
console.log(JSON.stringify({ sheet: fwd(sheet), candidates: cands.length, warnings, note: "sheet cell k = candidate k; open it and choose" }, null, 2));
