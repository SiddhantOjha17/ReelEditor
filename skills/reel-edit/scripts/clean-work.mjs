#!/usr/bin/env node
// Free disk space: list (default) or delete (--apply) the heavy, re-creatable files inside work/.
// Keeps everything that records decisions: plans, JSON, Markdown, HTML, scripts, and the rendered files
// listed by --keep. NEVER touches anything outside work/ (exports/, raw/, b-roll/, music/ are safe).
//
// Usage: node <SKILL_DIR>/scripts/clean-work.mjs            (dry run: shows what would go)
//        node <SKILL_DIR>/scripts/clean-work.mjs --apply [--keep work/stage1/aroll_clean.mp4,work/stage3/v1]
// Removed: video/audio/image intermediates (.mp4 .mov .mkv .wav .f32 .jpg .png), ffmpeg filter scripts (*.filter.txt),
// and the folders work/broll-frames and work/test. Cross-platform: Node only.
import { readdirSync, statSync, rmSync, existsSync } from "node:fs";
import { join, extname, resolve } from "node:path";
import { parseArgs, isInside, fwd } from "./lib/common.mjs";

const args = parseArgs(process.argv.slice(2), ["apply"]);
const keep = String(args.opt("keep", "")).split(",").filter(Boolean).map((p) => resolve(p));
const HEAVY = new Set([".mp4", ".mov", ".mkv", ".wav", ".f32", ".jpg", ".jpeg", ".png"]);
const DROP_DIRS = ["work/broll-frames", "work/test"];

if (!existsSync("work")) { console.log("no work/ folder: nothing to clean"); process.exit(0); }
const found = [];
const kept = (p) => keep.some((k) => resolve(p) === k || resolve(p).startsWith(k + (process.platform === "win32" ? "\\" : "/")));
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) { walk(p); continue; }
    const heavy = HEAVY.has(extname(name).toLowerCase()) || name.endsWith(".filter.txt");
    if (heavy && !kept(p)) found.push({ path: p, bytes: st.size });
  }
}
walk("work");
const total = found.reduce((a, f) => a + f.bytes, 0);
for (const f of found.sort((a, b) => b.bytes - a.bytes)) console.log(`${(f.bytes / 1e6).toFixed(1).padStart(8)} MB  ${fwd(f.path)}`);
console.log(`${found.length} file(s), ${(total / 1e6).toFixed(1)} MB`);

if (args.has("apply")) {
  for (const f of found) if (isInside(f.path, "work")) rmSync(f.path, { force: true });
  for (const d of DROP_DIRS) if (existsSync(d) && isInside(d, "work")) rmSync(d, { recursive: true, force: true });
  console.log("removed. Plans, JSON, Markdown and HTML were kept.");
} else console.log("dry run: add --apply to delete");
