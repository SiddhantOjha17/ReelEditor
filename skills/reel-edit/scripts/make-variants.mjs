#!/usr/bin/env node
// Cross-post formats from one finished export: 4:5 and 1:1 for the feed, 16:9 for YouTube, 9:16 from a landscape cut.
// The picture is re-encoded (the frame changes); the audio is copied untouched. Never overwrites a file.
//
// Usage: node <SKILL_DIR>/scripts/make-variants.mjs final-videos/<slug>_v1.mp4 [--formats 4:5,1:1,16:9] [--mode blur|crop]
//          [--crop-y 0.5]        crop mode only: where the window sits vertically (0 = top, 1 = bottom)
//          [--base 1080]         the short side of the output (default 1080); other sizes follow
//          [--out-dir exports]   default: next to the source
//          [--draft]             fast low-quality preview
// Modes: `blur` (default) keeps the WHOLE frame, scaled to fit, on a blurred, darkened copy of itself: nothing is cut off, so
// captions and cards survive, but they shrink with the picture (the script prints by how much). `crop` fills the frame by
// cutting the edges: sharper and bigger, but anything near the cropped edges (usually the caption in the lower third) is
// lost, and the script says how much of the frame was removed.
// Output: <out-dir>/<name>_4x5.mp4, _1x1.mp4, _16x9.mp4, _9x16.mp4. A file that already exists is skipped and reported.
// Re-render from the HyperFrames composition at the new size instead when captions must stay at full size: this is the
// quick route, not the best one. Cross-platform: Node + ffmpeg only.
import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { parseArgs, die, ffmpeg, ensureDir, probeFile, round, fwd } from "./lib/common.mjs";

const args = parseArgs(process.argv.slice(2), ["draft"]);
const src = args.pos[0];
if (!src) die("Usage: node make-variants.mjs <export.mp4> [--formats 4:5,1:1,16:9] [--mode blur|crop] [--crop-y 0.5] [--base 1080] [--out-dir dir] [--draft]");
if (!existsSync(src)) die(`Not found: ${src}`);
const mode = args.opt("mode", "blur");
if (!["blur", "crop"].includes(mode)) die("--mode must be blur or crop.");
const cropY = args.num("crop-y", 0.5);
if (!(cropY >= 0 && cropY <= 1)) die("--crop-y must be between 0 and 1.");
const base = Math.round(args.num("base", 1080) / 2) * 2;
if (!(base >= 120 && base <= 4320)) die("--base must be between 120 and 4320.");
const even = (x) => Math.round(x / 2) * 2;
const SIZES = { "4:5": [base, even((base * 5) / 4)], "1:1": [base, base], "16:9": [even((base * 16) / 9), base], "9:16": [base, even((base * 16) / 9)] };
const formats = args.opt("formats", "4:5,1:1,16:9").split(",").map((s) => s.trim()).filter(Boolean);
for (const f of formats) if (!SIZES[f]) die(`Unknown format '${f}'. Choose: ${Object.keys(SIZES).join(", ")}`);

const p = probeFile(src);
if (!p.has_video) die(`${src} has no video stream.`);
const outDir = args.opt("out-dir", dirname(src));
ensureDir(outDir);
const stem = basename(src).replace(/\.[^.]+$/, "");
const enc = args.has("draft") ? ["-crf", "28", "-preset", "veryfast"] : ["-crf", "16", "-preset", "medium"];
const results = [];
for (const f of formats) {
  const [W, H] = SIZES[f], out = join(outDir, `${stem}_${f.replace(":", "x")}.mp4`);
  if (existsSync(out)) { results.push({ format: f, file: fwd(out), skipped: "already exists (never overwritten)" }); continue; }
  const srcAspect = p.width / p.height, dstAspect = W / H;
  const notes = [];
  let graph;
  if (Math.abs(srcAspect - dstAspect) < 0.01) graph = `[0:v]scale=${W}:${H}:flags=lanczos,setsar=1,format=yuv420p[v]`;
  else if (mode === "crop") {
    // scale to cover, then cut the overflow; cropY moves the window along whichever axis overflows
    const k = Math.max(W / p.width, H / p.height), sw = p.width * k, sh = p.height * k;
    const lost = 1 - Math.min(W / sw, 1) * Math.min(H / sh, 1);
    notes.push(`crop removes ${round(lost * 100, 0)}% of the frame${lost > 0.15 ? ": anything near the cut edges (often the caption) is lost; use --mode blur to keep it" : ""}`);
    graph = `[0:v]scale=${even(sw)}:${even(sh)}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H}:(iw-${W})/2:(ih-${H})*${cropY},setsar=1,format=yuv420p[v]`;
  } else {
    const k = Math.min(W / p.width, H / p.height);
    notes.push(`the picture is scaled to ${round(k * 100, 0)}% of its width in the new frame${k < 0.7 ? `, so captions and cards shrink to that size: check they stay readable` : ""}`);
    // blurred, darkened cover copy behind; the whole frame, fitted, in front
    graph = `[0:v]split[a][b];[a]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=${Math.max(8, Math.round(base / 24))}:2,eq=brightness=-0.08[bg];[b]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p[v]`;
  }
  const r = ffmpeg(["-v", "error", "-y", "-nostdin", "-i", src, "-filter_complex", graph, "-map", "[v]", "-map", "0:a?", "-c:v", "libx264", ...enc, "-c:a", "copy", "-movflags", "+faststart", out]);
  if (r.status !== 0) die(`${f}: ${r.stderr}`);
  results.push({ format: f, file: fwd(out), size: `${W}x${H}`, mode: Math.abs(srcAspect - dstAspect) < 0.01 ? "scaled (same shape)" : mode, notes });
}
for (const x of results) console.log(x.skipped ? `skipped ${x.format}: ${x.file} ${x.skipped}` : `wrote ${x.file}: ${x.format} ${x.size} (${x.mode})${x.notes.length ? "\n  note: " + x.notes.join("\n  note: ") : ""}`);
console.log("Re-render from the composition at the new size when captions must stay full size; this is the quick route.");
