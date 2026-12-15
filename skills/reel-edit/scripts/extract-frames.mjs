#!/usr/bin/env node
// B-roll indexing helper: grab representative frames of every clip so you can LOOK at them.
// Usage: node <SKILL_DIR>/scripts/extract-frames.mjs b-roll [--out behind-the-scenes/broll-frames] [--at 25,65] [--width 540] [--sheet-over 6] [--photos-from raw]
//        node <SKILL_DIR>/scripts/extract-frames.mjs --clean [--out behind-the-scenes/broll-frames]   (delete the temp frames)
// Writes <out>/clipNN_<pct>.jpg and <out>/index.json. For clips longer than --sheet-over seconds (default 6) it also
// writes <out>/clipNN_sheet.jpg: one frame per second in a grid, so a change of angle between the sampled frames is visible.
// --clean only deletes folders INSIDE behind-the-scenes/ (a mistyped --out can never wipe the project).
// Cross-platform: Node + ffmpeg/ffprobe only.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, basename } from "node:path";
import { parseArgs, die, ffmpeg, probeFile, walkMedia, fwd, isInside, round, VISUAL_EXT, IMAGE_EXT } from "./lib/common.mjs";
import { paths } from "./lib/layout.mjs";
const P = paths();

const args = parseArgs(process.argv.slice(2), ["clean"]);
const out = args.opt("out", `${P.work}/broll-frames`);

if (args.has("clean")) {
  if (!isInside(out, P.work)) die(`Refusing to delete '${out}': --clean only removes folders inside ${P.work}/`);
  rmSync(out, { recursive: true, force: true });
  console.log(`removed ${fwd(out)}`);
  process.exit(0);
}

const src = args.pos[0];
if (!src) die("Usage: node extract-frames.mjs <folder> [--out dir] [--at 25,65] [--width 540] [--sheet-over 6] | --clean");
const pcts = String(args.opt("at", "25,65")).split(",").map(Number);
const width = args.opt("width", "540");
const sheetOver = args.num("sheet-over", 6);

// --photos-from raw: also preview the PHOTOS (only) in another folder, such as photos dropped into footage/
const photoDir = args.opt("photos-from", null);
const extra = photoDir ? walkMedia(photoDir, IMAGE_EXT).filter((f) => IMAGE_EXT.has(f.slice(f.lastIndexOf(".")).toLowerCase())) : [];
const clips = [...walkMedia(src, VISUAL_EXT), ...extra];
mkdirSync(out, { recursive: true });
const index = [];
clips.forEach((file, i) => {
  const p = probeFile(file);
  const dur = p.duration_s;
  const tag = `clip${String(i + 1).padStart(2, "0")}`;
  const frames = [];
  if (p.kind === "image") {
    // a photo: one preview, no sampling and no contact sheet
    const jpg = join(out, `${tag}_photo.jpg`);
    const r = ffmpeg(["-v", "error", "-y", "-nostdin", "-i", file, "-frames:v", "1", "-vf", `scale=${width}:-2`, "-q:v", "3", jpg]);
    if (r.status !== 0) die(r.stderr);
    frames.push({ pct: null, t: 0, image: fwd(jpg) });
    index.push({ file: fwd(file), name: basename(file), kind: "image", width: p.width, height: p.height, frames, sheet: null, sheet_note: null });
    return;
  }
  for (const pc of pcts) {
    const t = (dur * pc) / 100;
    const jpg = join(out, `${tag}_${pc}.jpg`);
    // ffmpeg applies the rotation tag on decode, so frames come out the way the clip plays.
    const r = ffmpeg(["-v", "error", "-y", "-nostdin", "-ss", t.toFixed(3), "-i", file, "-frames:v", "1", "-vf", `scale=${width}:-2`, "-q:v", "3", jpg]);
    if (r.status !== 0) die(r.stderr);
    frames.push({ pct: pc, t: round(t, 2), image: fwd(jpg) });
  }
  let sheet = null;
  if (dur > sheetOver) {
    const cols = 6, rows = Math.min(6, Math.ceil(Math.min(dur, 36) / cols));
    sheet = join(out, `${tag}_sheet.jpg`);
    // timestamps are not burned in (drawtext is not in every build): frame k of the grid is at t = k seconds
    const r = ffmpeg(["-v", "error", "-y", "-nostdin", "-i", file, "-vf", `fps=1,scale=170:-2,tile=${cols}x${rows}`, "-frames:v", "1", "-q:v", "3", sheet]);
    if (r.status !== 0) die(r.stderr);
  }
  index.push({
    file: fwd(file), name: basename(file), kind: "video", duration_s: round(dur, 2), width: p.width, height: p.height,
    frames, sheet: sheet ? fwd(sheet) : null, sheet_note: sheet ? "grid is read left to right, top to bottom; cell k is at t = k seconds" : null,
  });
});
writeFileSync(join(out, "index.json"), JSON.stringify(index, null, 2));
console.log(JSON.stringify(index, null, 2));
