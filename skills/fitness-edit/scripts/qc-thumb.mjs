#!/usr/bin/env node
// Thumbnail step 3: measure a rendered cover, write the upload file, and build a preview sheet.
// It compares the finished cover with the PLAIN render (same frame and grade, no text or shapes) to find exactly where
// the added elements are, so it can measure the safe area and the contrast without guessing.
//
// Usage: node <SKILL_DIR>/scripts/qc-thumb.mjs <cover.png> --plain <plain.png> [--size portrait|landscape]
//          [--jpg exports/<slug>_thumb_v1.jpg] [--sheet work/thumb/sheet_v1.jpg]
// Measured: size, where the added elements sit (inside the safe area?), contrast of the elements against the picture
// behind them (median WCAG ratio of the changed pixels), how much of the frame they cover.
// NOT measured (look at the sheet): face covered by text, readability at small size, expression, whether the hook is good.
// --jpg writes the upload file: portrait 1080x1920; landscape scaled to 1280x720 and kept under 2 MB (YouTube's limit).
// --sheet: one row = full cover | the 3:4 grid crop | the 1:1 crop | 160 px wide (a profile-grid thumbnail).
// Safe areas: portrait content must sit in the central 1080x1350 (y 285 to 1635, the part Instagram's grid keeps) and
// preferably above y 1248 (below it Reels, Shorts and TikTok put their buttons); landscape keeps 5% margins and the
// bottom-right corner free for YouTube's duration badge.
// Cross-platform: Node + ffmpeg only.
import { statSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { parseArgs, die, ffmpeg, ffmpegGraph, probeFile, ensureParent, round, fwd } from "./lib/common.mjs";

const args = parseArgs(process.argv.slice(2));
const cover = args.pos[0], plain = args.opt("plain", null);
if (!cover || !plain) die("Usage: node qc-thumb.mjs <cover.png> --plain <plain.png> [--size portrait|landscape] [--jpg out.jpg] [--sheet out.jpg]");
const landscape = args.opt("size", "portrait") === "landscape";
const W = landscape ? 1920 : 1080, H = landscape ? 1080 : 1920;
const checks = [];
const add = (name, status, detail) => checks.push({ name, status, detail });

const pc = probeFile(cover), pp = probeFile(plain);
add("size", pc.width === W && pc.height === H ? "pass" : "fail", `${pc.width}x${pc.height} (expected ${W}x${H})`);
if (pc.width !== pp.width || pc.height !== pp.height) die("cover and plain render differ in size");

const raw = (f) => { const r = ffmpeg(["-v", "error", "-nostdin", "-i", f, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { binary: true }); if (r.status !== 0) die(`decode failed: ${f}`); return r.stdout; };
const A = raw(cover), B = raw(plain);
const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = (buf, i) => 0.2126 * lin(buf[i]) + 0.7152 * lin(buf[i + 1]) + 0.0722 * lin(buf[i + 2]);
let minX = W, minY = H, maxX = -1, maxY = -1, count = 0;
const ratios = [];
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = (y * W + x) * 3;
  const d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2]));
  if (d <= 40) continue;
  count++;
  if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
  if (count % 7 === 0) { const l1 = lum(A, i), l2 = lum(B, i); ratios.push((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)); }
}
if (count === 0) {
  add("elements", "fail", "the cover is identical to the plain render: no text or shapes were found");
} else {
  const box = { left: minX, top: minY, right: maxX + 1, bottom: maxY + 1 };
  const share = count / (W * H);
  ratios.sort((a, b) => a - b);
  const contrast = ratios[Math.floor(ratios.length / 2)];
  add("elements box", "info", `x ${box.left}-${box.right}, y ${box.top}-${box.bottom} (${round(share * 100, 1)}% of the frame)`);
  if (!landscape) {
    const m = 60;
    add("grid-safe area", box.left >= m && box.right <= W - m && box.top >= 285 && box.bottom <= 1635 ? "pass" : "fail", "everything must sit inside x 60-1020, y 285-1635 or the profile grid will cut it");
    add("above the button zone", box.bottom <= 1248 ? "pass" : "warn", `lowest element edge y ${box.bottom} (Reels, Shorts and TikTok keep their buttons below y 1248)`);
  } else {
    const m = Math.round(W * 0.05), mv = Math.round(H * 0.05);
    add("margins", box.left >= m && box.right <= W - m && box.top >= mv && box.bottom <= H - mv ? "pass" : "fail", `5% margins: x ${m}-${W - m}, y ${mv}-${H - mv}`);
    add("duration-badge corner", box.right > W - 330 && box.bottom > H - 140 ? "warn" : "pass", "the bottom-right corner is covered by YouTube's duration badge");
  }
  add("contrast", contrast >= 3 ? "pass" : contrast >= 2 ? "warn" : "fail", `median ratio ${round(contrast, 1)}:1 of the added elements against the picture behind them (3:1 or more for big text)`);
  add("how much is covered", share <= 0.3 ? "pass" : "warn", `${round(share * 100, 1)}% of the frame is text or shapes (a cover reads best when it is mostly picture)`);
}

// upload file
const jpg = args.opt("jpg", null);
if (jpg) {
  ensureParent(jpg);
  const OUT_W = landscape ? 1280 : 1080, OUT_H = landscape ? 720 : 1920, LIMIT = 2 * 1024 * 1024;
  let q = 2, size = 0;
  for (; q <= 12; q += 2) {
    const r = ffmpeg(["-v", "error", "-y", "-nostdin", "-i", cover, "-vf", `scale=${OUT_W}:${OUT_H}:flags=lanczos`, "-frames:v", "1", "-q:v", String(q), jpg]);
    if (r.status !== 0) die(r.stderr);
    size = statSync(jpg).size;
    if (!landscape || size < LIMIT) break;
  }
  add("upload file", landscape ? (size < LIMIT ? "pass" : "fail") : "pass", `${fwd(jpg)} ${OUT_W}x${OUT_H}, ${round(size / 1024, 0)} KB${landscape ? " (YouTube: under 2 MB)" : ""}`);
}

// preview sheet
const sheet = args.opt("sheet", null);
if (sheet) {
  ensureParent(sheet);
  const g = join(dirname(sheet), "sheet.filter.txt");
  const wrap = (label, crop, w, h) => `[0:v]${crop}scale=${w}:${h}:flags=lanczos,pad=${landscape ? 640 : 360 + 480 + 640 + 160}:${h}:0:0:color=0x15181d[${label}]`;
  let graph;
  if (!landscape) {
    graph = [
      "[0:v]split=4[a][b][c][d]",
      "[a]scale=360:640:flags=lanczos[f1]",
      "[b]crop=1080:1440:0:240,scale=480:640:flags=lanczos[f2]",
      "[c]crop=1080:1080:0:420,scale=640:640:flags=lanczos[f3]",
      "[d]scale=160:284:flags=lanczos,pad=160:640:0:0:color=0x15181d[f4]",
      "[f1][f2][f3][f4]hstack=inputs=4[out]",
    ].join(";\n");
  } else {
    graph = ["[0:v]split=2[a][b]", "[a]scale=960:540:flags=lanczos,pad=960:540[f1]", "[b]scale=168:94:flags=lanczos,pad=360:540:0:0:color=0x15181d[f2]", "[f1][f2]hstack=inputs=2[out]"].join(";\n");
  }
  writeFileSync(g, graph);
  const r = ffmpegGraph(["-v", "error", "-y", "-nostdin", "-i", cover], g, ["-map", "[out]", "-frames:v", "1", "-q:v", "3", sheet]);
  if (r.status !== 0) die(r.stderr);
  add("preview sheet", "info", `${fwd(sheet)}: ${landscape ? "full | 168 px wide" : "full | 3:4 grid crop | 1:1 crop | 160 px wide"}. Open it and look.`);
}

const bad = checks.filter((c) => c.status === "fail").length, warn = checks.filter((c) => c.status === "warn").length;
console.log(JSON.stringify({ cover: fwd(cover), checks, summary: `${bad} fail, ${warn} warn`, not_measured: "face covered by text, readability at small size, expression, hook quality: look at the preview sheet" }, null, 2));
process.exit(bad ? 1 : 0);
