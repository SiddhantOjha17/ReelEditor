#!/usr/bin/env node
// Stage 1 renderer: turn an approved cut list into one cleaned A-roll file.
// Usage: node <SKILL_DIR>/scripts/cut-aroll.mjs behind-the-scenes/stage1/segments.json behind-the-scenes/stage1/aroll_clean.mp4
//          [--fps 30] [--size 1080x1920] [--upscale] [--draft] [--no-snap]
// segments.json: [{ "file": "footage/clip1.mp4", "start": 1.22, "end": 5.58 }, ...]  (seconds, in play order)
//
// - Every in/out point is snapped to a whole frame first, so audio and video have identical lengths at every
//   join (no drift). Disable with --no-snap.
// - Mixed-resolution or mixed-orientation takes are scaled and cropped to one size (default: the first take's
//   displayed size; --size WxH to choose). --upscale uses lanczos plus a mild unsharp when scaling up.
// - A take with no audio track gets silence, so the concat never fails.
// - Variable-frame-rate phone clips are converted to constant frame rate.
// - --draft writes a small, fast 540-wide preview for the Stage 1 approval (not for editing).
// The filter graph goes in a file, so long cut lists never hit the Windows ~8,191-character command limit.
// Also writes <out>.timeline.json with the output start time of each segment.
import { existsSync, writeFileSync } from "node:fs";
import { parseArgs, die, ensureParent, ffmpeg, probeFile, readJson, round, fwd } from "./lib/common.mjs";

const args = parseArgs(process.argv.slice(2), ["upscale", "draft", "no-snap"]);
const [segFile, outFile] = args.pos;
if (!segFile || !outFile) die("Usage: node cut-aroll.mjs <segments.json> <out.mp4> [--fps 30] [--size WxH] [--upscale] [--draft] [--no-snap]");
const fps = args.num("fps", 30);
const draft = args.has("draft");
const segs = readJson(segFile);
if (!Array.isArray(segs) || segs.length === 0) die("segments.json must be a non-empty array");

const files = [...new Set(segs.map((s) => s.file))];
for (const f of files) if (!existsSync(f)) die(`Source file not found: ${f}`);
const info = Object.fromEntries(files.map((f) => [f, probeFile(f)]));

let W, H;
const sizeOpt = args.opt("size", null);
if (sizeOpt) [W, H] = sizeOpt.toLowerCase().split("x").map(Number);
else { W = info[files[0]].width; H = info[files[0]].height; }
if (draft) { const k = 540 / W; W = 540; H = Math.round((H * k) / 2) * 2; }
W = Math.round(W / 2) * 2; H = Math.round(H / 2) * 2;
const mixedSizes = files.some((f) => info[f].width !== info[files[0]].width || info[f].height !== info[files[0]].height);

const frame = 1 / fps;
const snap = (t) => (args.has("no-snap") ? t : Math.round(t / frame) * frame);
const fmt = (t) => t.toFixed(5);

const parts = [];
let labels = "";
let outStart = 0;
const timeline = [];
segs.forEach((s, n) => {
  const i = files.indexOf(s.file);
  const a = snap(s.start);
  let b = snap(s.end);
  if (!(b > a)) b = a + frame;
  const d = b - a;
  const src = info[s.file];
  let scale = "";
  if (src.width !== W || src.height !== H) {
    scale = `scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},`;
    if (args.has("upscale") && W > src.width) scale += "unsharp=5:5:0.6:5:5:0.0,";
  }
  parts.push(`[${i}:v]trim=start=${fmt(a)}:end=${fmt(b)},setpts=PTS-STARTPTS,fps=${fps},${scale}setsar=1,format=yuv420p[v${n}]`);
  const fades = `afade=t=in:d=0.008,afade=t=out:st=${Math.max(0, d - 0.008).toFixed(3)}:d=0.008`; // 8 ms: stops clicks at joins
  if (src.has_audio) parts.push(`[${i}:a]atrim=start=${fmt(a)}:end=${fmt(b)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,${fades}[a${n}]`);
  else parts.push(`anullsrc=r=48000:cl=stereo,atrim=0:${fmt(d)},asetpts=PTS-STARTPTS[a${n}]`);
  labels += `[v${n}][a${n}]`;
  timeline.push({ n: n + 1, file: fwd(s.file), source_in: round(a), source_out: round(b), duration: round(d), out_start: round(outStart) });
  outStart += d;
});
parts.push(`${labels}concat=n=${segs.length}:v=1:a=1[v][a]`);

ensureParent(outFile);
const scriptPath = outFile.replace(/\.[^.\\/]+$/, "") + ".filter.txt";
writeFileSync(scriptPath, parts.join(";\n"));

const base = ["-v", "error", "-y", "-nostdin"];
for (const f of files) base.push("-i", f); // ffmpeg autorotates phone clips that carry a rotation tag
const tail = draft
  ? ["-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-crf", "28", "-preset", "veryfast", "-r", String(fps), "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", outFile]
  : ["-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-crf", "14", "-preset", "slow", "-r", String(fps), "-c:a", "aac", "-b:a", "320k", "-movflags", "+faststart", outFile];
// FFmpeg 7+ reads a graph file with "-/filter_complex <file>"; older builds use "-filter_complex_script <file>".
let r;
for (const flag of ["-/filter_complex", "-filter_complex_script"]) {
  r = ffmpeg([...base, flag, scriptPath, ...tail]);
  if (r.status === 0) break;
  if (!/Unrecognized option|Option not found|Invalid option/i.test(r.stderr || "")) break;
}
if (r.status !== 0) die(r.stderr);

const timelinePath = outFile.replace(/\.[^.\\/]+$/, "") + ".timeline.json";
writeFileSync(timelinePath, JSON.stringify({ output: fwd(outFile), fps, width: W, height: H, total_s: round(outStart), segments: timeline }, null, 2));
const notes = [];
if (mixedSizes) notes.push("sources differ in size; all were scaled and cropped to one frame, so check framing at the joins");
console.log(`wrote ${outFile}: ${segs.length} segments, ${files.length} source file(s), ${W}x${H} @ ${fps} fps, ${round(outStart, 2)} s${draft ? " (DRAFT, not for editing)" : ""}`);
console.log(`timeline: ${timelinePath}`);
for (const n of notes) console.log(`note: ${n}`);
