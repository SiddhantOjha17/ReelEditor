#!/usr/bin/env node
// Text-behind-subject, step 2: build the title that sits BEHIND the person. Needs the matte from matte-subject.mjs.
// The stack, bottom to top: the clip, THIS text, then the transparent "subject" video (the person) on top of it.
//
// Usage: node <SKILL_DIR>/scripts/build-text-behind.mjs <out.html> --text "STAY HARD" --matte behind-the-scenes/matte/clip_matte.mp4
//          --clip behind-the-scenes/matte/clip.mp4  [--from 0.3 --to 3.3] [--duration <clip seconds>]
//          [--overlap 0.35]      share of the text's height that sits behind the head (default 0.35: readable, with the head clearly in front)
//          [--y 0.30]            centre of the text as a fraction of the frame height (overrides --overlap)
//          [--size 300] [--wide] [--color "#ffffff"] [--font Oswald] [--weight 700] [--animate rise|fade|pop]
//          [--clip-start 0 --pic assets/clip.mp4 --subject assets/clip_subject.webm]   only to print the three lines for index.html
// Several lines: --text "STAY|HARD". The text size is fitted to the width that stays clear of the platform buttons unless --size is given (--wide: use the full 696 px). With no
// --color the colour is chosen from the picture behind the text: dark text on a bright background, white on a dark one.
// Prints JSON: where the head starts, the colour and why, and the lines to mount in index.html.
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs, die, ffmpeg, ensureParent, round } from "./lib/common.mjs";

const args = parseArgs(process.argv.slice(2), ["wide"]);
const out = args.pos[0];
const text = args.opt("text", null);
if (!out || !text) die("Usage: build-text-behind.mjs <out.html> --text \"STAY HARD\" --matte <matte.mp4> --clip <clip.mp4> [--from 0.3 --to 3.3] [--y 0.30] [--size 300]");
const W = 1080, H = 1920;
const FROM = args.num("from", 0.3), TO = args.num("to", FROM + 3);
if (!(TO > FROM)) die("--to must be greater than --from.");
const DUR = args.num("duration", Math.ceil((TO + 0.5) * 10) / 10);
const lines = String(text).split("|").map((s) => s.trim()).filter(Boolean);
if (!lines.length) die("--text is empty.");
const font = args.opt("font", "Oswald"), weight = args.num("weight", 700), animate = args.opt("animate", "rise");
if (!["rise", "fade", "pop"].includes(animate)) die("--animate must be rise, fade or pop.");

// one 108x192 gray frame at time t from a file: rows of 108 bytes
function grayFrame(file, t) {
  const r = ffmpeg(["-nostdin", "-v", "error", "-ss", String(t), "-i", file, "-frames:v", "1", "-vf", "scale=108:192,format=gray", "-f", "rawvideo", "-"], { binary: true });
  if (r.status !== 0 || !r.stdout || r.stdout.length < 108 * 192) die(`Could not read a frame from ${file} at ${t} s.`);
  return r.stdout;
}
const mid = (FROM + TO) / 2;
const info = {};
// where the head starts: the first row where the matte holds at least 4% of the row, at the start, middle and end of the
// window; the highest of the three is used so the person moving up does not cover more of the text than intended
let headTop = null;
if (args.opt("matte", null)) {
  for (const t of [FROM, mid, Math.max(FROM, TO - 0.1)]) {
    const m = grayFrame(args.opt("matte"), t);
    let found = null;
    for (let y = 0; y < 192 && found === null; y++) { let n = 0; for (let x = 0; x < 108; x++) if (m[y * 108 + x] > 128) n++; if (n >= 108 * 0.04) found = y / 192; }
    if (found !== null) headTop = headTop === null ? found : Math.min(headTop, found);
  }
  info.head_top_fraction = headTop === null ? null : round(headTop, 3);
  if (headTop === null) console.error("Warning: no person found in the matte at the middle of the window: the text would not be hidden by anything.");
} else console.error("Warning: no --matte given, so the text is placed at --y (default 0.30) without checking where the head is.");
const FS_MAX = 340;
const widest = Math.max(...lines.map((l) => l.length));
const overlap = args.num("overlap", 0.35);
if (!(overlap >= 0 && overlap <= 1)) die("--overlap is a share between 0 and 1.");
// The text is centred on the frame, so its box may reach 540 +/- (safe edge - 540). The right safe edge is x 888, but below
// y 840 TikTok's button rail narrows it to 780, so a tall block that crosses y 840 gets the narrower box (or --wide, which
// keeps 696 px and marks the text as deliberately outside the platform-safe area).
const wide = args.has("wide");
function layout(boxW) {
  // size fitted to the box (a condensed bold face is about 0.6 em per capital, measured in a render) and no taller than about 560 px in all
  const tallCap = Math.floor(560 / (1.02 * lines.length));
  const size = args.opt("size", null) ? args.num("size") : Math.min(FS_MAX, Math.floor(boxW / Math.max(1, widest * 0.6)), tallCap);
  const lineH = Math.round(size * 1.02), blockH = lineH * lines.length;
  // centre of the block: --overlap of its height reaches below the top of the head, the rest sits above it
  const yc = round(args.opt("y", null) ? args.num("y") : headTop !== null ? headTop - (0.5 - overlap) * blockH / H : 0.3, 3);
  let top = Math.round(yc * H - blockH / 2);
  if (top + blockH > 1248 && top > 288) top = Math.max(288, 1248 - blockH);
  if (top < 288) top = 288;
  return { size, lineH, blockH, yc, top, boxW };
}
let L = layout(696);
if (!wide && L.top + L.blockH > 840) L = layout(480);
const { size, lineH, blockH, yc, top, boxW } = L;
const warns = [];
if (top + blockH > 1248) warns.push(`The text reaches y ${top + blockH}, below the safe area (1248): use a smaller --size or a higher --y.`);
if (args.opt("size", null) && widest * size * 0.5 > boxW * 1.02) warns.push(`At size ${size} the longest line is about ${Math.round(widest * size * 0.5)} px wide, wider than the ${boxW} px that stays clear of the platform buttons: shorten it, use a smaller --size, or pass --wide to accept that.`);
if (wide && top + blockH > 840) warns.push("--wide: part of the text is where TikTok's buttons sit on the right (below y 840); hyperframes check will report it unless it is allowed.");

// colour from the picture behind the text
let color = args.opt("color", null);
if (!color) {
  if (args.opt("clip", null)) {
    const g = grayFrame(args.opt("clip"), mid);
    const y0 = Math.max(0, Math.floor((top / H) * 192)), y1 = Math.min(192, Math.ceil(((top + blockH) / H) * 192));
    let s = 0, c = 0; for (let y = y0; y < y1; y++) for (let x = 14; x < 94; x++) { s += g[y * 108 + x]; c++; }
    const lum = c ? s / c / 255 : 0.5;
    info.background_luminance = round(lum, 2);
    color = lum > 0.5 ? "#0b0d10" : "#ffffff";
    info.color_reason = `the picture behind the text averages ${round(lum * 100)}% brightness, so ${lum > 0.5 ? "dark" : "white"} text`;
  } else { color = "#ffffff"; info.color_reason = "no --clip given to measure, white by default"; }
} else info.color_reason = "given";
const shadow = color.toLowerCase() === "#ffffff" ? "0 6px 28px rgba(0,0,0,0.55)" : "0 6px 28px rgba(255,255,255,0.35)";

const tweenIn = animate === "fade" ? `tl.fromTo("#tbs-text", { opacity: 0 }, { opacity: 1, duration: 0.5, ease: "power2.out" }, ${FROM});`
  : animate === "pop" ? `tl.fromTo("#tbs-text", { opacity: 0, scale: 0.86, transformOrigin: "50% 50%" }, { opacity: 1, scale: 1, duration: 0.45, ease: "back.out(1.6)" }, ${FROM});`
    : `tl.fromTo("#tbs-text", { opacity: 0, y: 70 }, { opacity: 1, y: 0, duration: 0.6, ease: "power3.out" }, ${FROM});`;
const html = `<template>
  <style>
    #root { position: absolute; inset: 0; }
    #tbs-text { position: absolute; left: ${(W - boxW) / 2}px; top: ${top}px; width: ${boxW}px; text-align: center; opacity: 0;
      font-family: "${font}", sans-serif; font-weight: ${weight}; font-size: ${size}px; line-height: ${lineH}px; letter-spacing: 0.01em;
      color: ${color}; text-shadow: ${shadow}; white-space: nowrap; text-transform: uppercase; }
  </style>
  <div id="root" data-composition-id="text-behind" data-width="${W}" data-height="${H}">
    <div id="tbs-text" class="clip"${wide ? " data-layout-allow-safe-zone" : ""} data-start="${FROM}" data-duration="${round(TO - FROM, 2)}" data-track-index="0">${lines.map((l) => l.replace(/&/g, "&amp;").replace(/</g, "&lt;")).join("<br>")}</div>
  </div>
  <script>
    const tl = gsap.timeline({ paused: true });
    tl.set("#tbs-text", { opacity: 0 }, 0);
    ${tweenIn}
    tl.to("#tbs-text", { opacity: 0, duration: 0.3, ease: "power2.in" }, ${round(TO - 0.3, 2)});
    window.__timelines["text-behind"] = tl;
  </script>
</template>
`;
ensureParent(out);
writeFileSync(out, html);
const cs = args.num("clip-start", 0);
const mount = [
  `<video id="pic" class="clip" src="${args.opt("pic", "assets/clip.mp4")}" data-start="${cs}" data-duration="${DUR}" data-track-index="0" muted playsinline></video>`,
  `<div id="tbs" class="clip" data-composition-id="text-behind" data-composition-src="${out.replace(/^.*?(compositions\/)/, "$1")}" data-start="${cs}" data-duration="${DUR}" data-track-index="2"></div>`,
  `<video id="subject" class="clip" src="${args.opt("subject", "assets/clip_subject.webm")}" data-start="${cs}" data-duration="${DUR}" data-track-index="3" muted playsinline></video>`,
];
console.log(JSON.stringify({ wrote: out, text: lines, size, top, block_height: blockH, centre_fraction: yc, ...info, warnings: warns,
  mount_in_index_html: mount, note: "The text is covered where the person overlaps it. Check a frame: it only reads as 'behind' if part of the person crosses the letters." }, null, 2));
