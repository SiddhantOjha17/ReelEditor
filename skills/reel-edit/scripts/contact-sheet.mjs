#!/usr/bin/env node
// Contact sheet: one image with frames from across a video, so the whole film (or just its opening) can be LOOKED at in a
// single glance. This is what the director's review reads: you cannot watch a video, but you can read a sheet of frames.
//
// Usage: node <SKILL_DIR>/scripts/contact-sheet.mjs <video> --out behind-the-scenes/review/sheet.jpg
//          [--count 24]            frames spread evenly over the film (default 24)
//          [--hook]                the opening instead: 12 frames across the first 3 s (a hook check)
//          [--times 0.5,3,7.25]    exact times in seconds (overrides --count and --hook)
//          [--cuts <timeline.json>] add one frame just after every cut in the timeline (capped by --max, default 40 frames)
//          [--cols 6] [--width 270]  columns and cell width (cell height follows the video's shape)
// Writes the image and <out>.json: the time of every cell in reading order (left to right, top to bottom). There are no
// time labels drawn on the image (drawtext is not in every FFmpeg build), so use the JSON to say "at 12.5 s".
// Frames are taken with fast seeking, so a time can land on the nearest keyframe-adjusted frame (within a frame or two).
// Cross-platform: Node + ffmpeg only.
import { existsSync, writeFileSync } from "node:fs";
import { parseArgs, die, ffmpegGraph, probeFile, readJson, round, ensureParent } from "./lib/common.mjs";

const args = parseArgs(process.argv.slice(2), ["hook"]);
const file = args.pos[0], out = args.opt("out", null);
if (!file || !out) die("Usage: node contact-sheet.mjs <video> --out <sheet.jpg> [--count 24 | --hook | --times a,b,c] [--cuts timeline.json] [--cols 6] [--width 270]");
if (!existsSync(file)) die(`Not found: ${file}`);
const p = probeFile(file);
if (!p.has_video) die(`${file} has no video stream.`);
const dur = p.duration_s;

let times;
if (args.opt("times", null)) {
  times = String(args.opt("times")).split(",").map(Number);
  if (times.some((t) => !Number.isFinite(t) || t < 0 || t >= dur)) die(`--times must all be between 0 and ${round(dur, 2)} s.`);
} else if (args.has("hook")) {
  times = Array.from({ length: 12 }, (_, i) => round(Math.min(dur - 0.05, (i * 3) / 11), 2));
} else {
  const n = Math.max(1, Math.round(args.num("count", 24)));
  times = Array.from({ length: n }, (_, i) => round(((i + 0.5) * dur) / n, 2));
}
if (args.opt("cuts", null)) {
  const tl = readJson(args.opt("cuts"));
  const cuts = (tl.segments || []).slice(1).map((s) => round(Number(s.out_start) + 0.1, 2)).filter((t) => Number.isFinite(t) && t < dur);
  times = [...new Set([...times, ...cuts])].sort((a, b) => a - b);
}
const MAX = args.num("max", 40);
if (times.length > MAX) { const step = times.length / MAX; times = Array.from({ length: MAX }, (_, i) => times[Math.floor(i * step)]); }

const cols = Math.min(args.num("cols", 6), times.length), W = Math.round(args.num("width", 270) / 2) * 2;
const H = Math.round(((W * p.height) / p.width) / 2) * 2;
const rows = Math.ceil(times.length / cols);
// one -ss/-i per frame (fast seek), each scaled into a fixed cell, then xstack into a grid
const before = ["-v", "error", "-y", "-nostdin"];
const g = [];
times.forEach((t, i) => { before.push("-ss", String(t), "-i", file); g.push(`[${i}:v]select=eq(n\\,0),scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x111111,setsar=1[c${i}]`); });
const layout = times.map((_, i) => `${(i % cols) * W}_${Math.floor(i / cols) * H}`).join("|");
let chain;
if (times.length === 1) chain = "[c0]null[sheet]";
else chain = `${times.map((_, i) => `[c${i}]`).join("")}xstack=inputs=${times.length}:layout=${layout}:fill=0x111111[sheet]`;
g.push(chain);
ensureParent(out);
const graph = out.replace(/\.[^.\\/]+$/, "") + ".filter.txt";
writeFileSync(graph, g.join(";\n"));
const r = ffmpegGraph(before, graph, ["-map", "[sheet]", "-frames:v", "1", "-q:v", "3", out]);
if (r.status !== 0) die(r.stderr);
writeFileSync(out.replace(/\.[^.\\/]+$/, "") + ".json", JSON.stringify({ video: file, duration_s: round(dur, 2), sheet: out, columns: cols, rows, cell: { width: W, height: H }, frames: times.map((t, i) => ({ n: i + 1, row: Math.floor(i / cols) + 1, col: (i % cols) + 1, at_s: t })) }, null, 2));
console.log(`wrote ${out}: ${times.length} frame(s), ${cols} x ${rows} cells of ${W}x${H} (${cols * W}x${rows * H}); times in ${out.replace(/\.[^.\\/]+$/, "")}.json`);
