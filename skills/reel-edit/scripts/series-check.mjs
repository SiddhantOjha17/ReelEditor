#!/usr/bin/env node
// Does this episode still feel like the rest of its series? Measures the episode's pace, look and loudness against the
// MEDIAN of the series' other finished episodes (style-dna.mjs does the measuring), so "keep it consistent" is a number, not a feeling.
//
// Usage (inside an episode folder): node <SKILL_DIR>/scripts/series-check.mjs final-videos/<episode>.mp4 [--refs a.mp4,b.mp4] [--tol 30] [--json]
// The other episodes' newest finished video is used (the highest _v<N> without a variant suffix such as _no-music or _4x5); --refs
// replaces that choice. One earlier episode is a weak norm and the report says so; none is an error.
// It measures pace (cuts, shot lengths), picture (brightness, saturation, warmth, motion) and loudness. It cannot see captions, fonts,
// what is in the frame or how it sounds: see style-dna.mjs.
// Cross-platform: Node only.
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, die } from "./lib/common.mjs";
import { layout, NAMES, listDirs } from "./lib/layout.mjs";

const args = parseArgs(process.argv.slice(2), ["json"]);
const file = args.pos[0];
if (!file || !existsSync(file)) die("Usage: series-check.mjs <this episode's video.mp4> [--refs a.mp4,b.mp4] [--tol 30] [--json]");
const L = layout();
if (!L.seriesDir) die("This is not an episode of a series. Run it inside series/<name>/episodes/<episode>/.");
let refs;
if (args.opt("refs", null)) refs = String(args.opt("refs")).split(",").map((s) => s.trim()).filter(Boolean);
else {
  refs = [];
  const epsDir = join(L.seriesDir, NAMES.episodes);
  for (const ep of listDirs(epsDir)) {
    const dir = join(epsDir, ep);
    if (resolve(dir) === resolve(L.reelDir)) continue;
    const fin = join(dir, NAMES.finals);
    if (!existsSync(fin)) continue;
    // base versions only: <slug>_v<N>.mp4, newest N
    const vs = readdirSync(fin).map((n) => /^(.*)_v(\d+)\.(mp4|mov|m4v)$/i.exec(n)).filter(Boolean).sort((a, b) => Number(b[2]) - Number(a[2]));
    if (vs.length) refs.push(join(fin, vs[0][0]));
  }
}
if (!refs.length) die("The series has no other finished episode to compare with yet (it needs at least one video in another episode's final-videos/). Pass --refs to name some.");
const r = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "style-dna.mjs"), file, "--ref", refs.join(","), "--tol", String(args.opt("tol", "30")), ...(args.has("json") ? ["--json"] : [])], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
if (r.status !== 0) { process.stdout.write(r.stdout || ""); process.stderr.write(r.stderr || ""); process.exit(r.status || 1); }
const fwd = (p) => p.split("\\").join("/");
const weak = refs.length === 1 ? "One episode is a weak norm: treat the gaps as a hint, not a rule." : null;
if (args.has("json")) {
  const j = JSON.parse(r.stdout);
  console.log(JSON.stringify({ ...j, compared_with_episodes: refs.length, series_videos_used: refs.map(fwd), weak_norm: weak }, null, 2));
  process.exit(0);
}
process.stdout.write(r.stdout || "");
console.log(`\nCompared with ${refs.length} other episode(s) of the series.${weak ? " " + weak : ""}\nSeries videos used: ${refs.map(fwd).join(", ")}`);
