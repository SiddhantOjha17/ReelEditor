#!/usr/bin/env node
// Colour look for a finished picture: warm film, bright and clean, moody, soft mono, golden hour. FFmpeg built-in
// filters only (eq, colorbalance, curves, noise, vignette, blend), so there are no LUT files to ship or lose.
//
// Usage: node <SKILL_DIR>/scripts/apply-look.mjs <in.mp4> <out.mp4> --look film-warm
//          [--strength 0.8]       0 to 1: blend between the original and the full look (default 1)
//          [--grain 8]            film grain, 0 to 30 (default 0; 6 to 10 reads as film, above 15 as noise)
//          [--vignette 0.5]       0 to 1 edge darkening (default 0)
//          [--fade 0.04]          lifted blacks, 0 to 0.1 (a matte, faded feel; default: the look's own)
//          [--draft]              fast low-quality preview (CRF 28, veryfast) instead of delivery quality
// Looks: film-warm, clean-bright, moody, mono-soft, golden, none (grain/vignette only). `--list` prints them.
// Grade the BASE picture (the montage or the cut A-roll) BEFORE text and cards are composited, so captions and overlays
// keep their own colours. Audio is copied untouched. Cross-platform: Node + ffmpeg only.
import { existsSync } from "node:fs";
import { parseArgs, die, ensureParent, ffmpeg, round } from "./lib/common.mjs";

const LOOKS = {
  // faded blacks, warm shadows and highlights, slightly muted: GRWM, aesthetic, slow travel
  "film-warm": { desc: "faded blacks, warm tones, slightly muted", chain: "eq=contrast=1.06:saturation=0.9:gamma=1.02,colorbalance=rs=0.05:bs=-0.04:rm=0.04:bm=-0.04:rh=0.03:bh=-0.06", fade: 0.03 },
  // lifted exposure, vivid but clean, a touch cool: product, recipes, daytime vlogs
  "clean-bright": { desc: "brighter, vivid and clean, slightly cool", chain: "eq=brightness=0.03:contrast=1.06:saturation=1.12,colorbalance=bm=0.02:bh=0.02", fade: 0 },
  // deeper contrast, cooler shadows, desaturated: night, city, dramatic
  moody: { desc: "deep contrast, cool shadows, desaturated", chain: "eq=contrast=1.14:saturation=0.82:brightness=-0.03,colorbalance=rs=-0.03:bs=0.05:bm=0.03:rh=0.03:bh=-0.02", fade: 0.01 },
  // nearly black and white with a soft roll-off: quiet, editorial
  "mono-soft": { desc: "almost monochrome with a soft roll-off", chain: "hue=s=0.12,eq=contrast=1.08:gamma=1.04", fade: 0.04 },
  // saturated warm highlights: sunsets, beaches, golden-hour travel
  golden: { desc: "saturated, warm highlights, golden hour", chain: "eq=saturation=1.2:contrast=1.04,colorbalance=rm=0.06:gm=0.02:bm=-0.06:rh=0.07:bh=-0.08", fade: 0 },
  none: { desc: "no colour change (use with --grain / --vignette)", chain: "", fade: 0 },
};

const args = parseArgs(process.argv.slice(2), ["draft", "list"]);
if (args.has("list")) { for (const [n, l] of Object.entries(LOOKS)) console.log(`${n}\t${l.desc}`); process.exit(0); }
const [inFile, outFile] = args.pos;
if (!inFile || !outFile) die(`Usage: node apply-look.mjs <in.mp4> <out.mp4> --look ${Object.keys(LOOKS).join("|")} [--strength 1] [--grain 0] [--vignette 0] [--fade N] [--draft]`);
if (!existsSync(inFile)) die(`Not found: ${inFile}`);
const lookName = args.opt("look", "none");
const look = LOOKS[lookName];
if (!look) die(`Unknown look '${lookName}'. Choose: ${Object.keys(LOOKS).join(", ")}`);
const clamp = (v, lo, hi, name) => { if (!Number.isFinite(v) || v < lo || v > hi) die(`--${name} must be between ${lo} and ${hi}.`); return v; };
const strength = clamp(args.num("strength", 1), 0, 1, "strength");
const grain = clamp(args.num("grain", 0), 0, 30, "grain");
const vig = clamp(args.num("vignette", 0), 0, 1, "vignette");
const fade = clamp(args.num("fade", look.fade), 0, 0.1, "fade");

// look chain (+ lifted blacks), blended with the original by --strength; grain and vignette go on top of the blend
const colour = [look.chain, fade > 0 ? `curves=all='0/${fade} 1/1'` : ""].filter(Boolean).join(",");
const g = [];
let tail = "[0:v]";
if (colour) {
  if (strength < 1) g.push(`[0:v]split[a][b]`, `[b]${colour}[c]`, `[c][a]blend=all_opacity=${strength}[look]`);
  else g.push(`[0:v]${colour}[look]`);
  tail = "[look]";
}
const post = [];
if (grain > 0) post.push(`noise=alls=${round(grain, 1)}:allf=t`);
if (vig > 0) post.push(`vignette=angle=${round((Math.PI / 5) * (0.5 + vig), 4)}`);
post.push("format=yuv420p");
g.push(`${tail}${post.join(",")}[v]`);

const enc = args.has("draft") ? ["-crf", "28", "-preset", "veryfast"] : ["-crf", "14", "-preset", "slow"];
ensureParent(outFile);
const r = ffmpeg(["-v", "error", "-y", "-nostdin", "-i", inFile, "-filter_complex", g.join(";"), "-map", "[v]", "-map", "0:a?", "-c:v", "libx264", ...enc, "-c:a", "copy", "-movflags", "+faststart", outFile]);
if (r.status !== 0) die(r.stderr);
console.log(`wrote ${outFile}: look '${lookName}' at strength ${strength}${grain ? `, grain ${grain}` : ""}${vig ? `, vignette ${vig}` : ""}${fade ? `, blacks lifted ${fade}` : ""}${args.has("draft") ? " (DRAFT)" : ""}`);
