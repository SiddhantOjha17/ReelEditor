#!/usr/bin/env node
// Probe every video in one or more folders (or files): duration, display size (rotation-aware), orientation,
// fps, variable frame rate, audio, plus a source-quality report. Cross-platform: Node + ffprobe only.
// Usage: node <SKILL_DIR>/scripts/probe-media.mjs raw b-roll [--target-width 1080]
// Prints JSON: one object per video. `quality.warnings` lists things to tell the person (never blocks).
import { basename } from "node:path";
import { parseArgs, probeFile, walkMedia, round, die } from "./lib/common.mjs";

const args = parseArgs(process.argv.slice(2));
if (args.pos.length === 0) die("Usage: node probe-media.mjs <folder|file> [...] [--target-width 1080]");
const targetW = args.num("target-width", 1080);

const rows = [];
for (const src of args.pos) {
  for (const f of walkMedia(src)) {
    const p = probeFile(f);
    if (!p.has_video) continue;
    const shortSide = Math.min(p.width, p.height);
    const targetShort = Math.min(targetW, 1080);
    const upscale = shortSide ? round(targetShort / shortSide, 2) : null;
    // bits per pixel per frame: very low values mean heavy compression (messaging-app exports)
    const bpp = p.video_bitrate && p.fps ? p.video_bitrate / (p.width * p.height * p.fps) : null;
    const messaging = /^whatsapp|^signal|^telegram|^IMG_\d+\s*\(compressed\)/i.test(basename(f));
    const warnings = [];
    if (upscale && upscale > 1.5) warnings.push(`output is a ${upscale}x upscale of this source: expect softness, and keep punch-ins small`);
    if (messaging) warnings.push("filename looks like a messaging-app export (re-compressed): use the original file from the phone if one exists");
    if (bpp !== null && bpp < 0.05) warnings.push(`low bitrate (${round(bpp, 3)} bits/pixel): blocking and mush are likely`);
    if (p.vfr) warnings.push("variable frame rate: the cut step converts to constant frame rate");
    rows.push({
      file: p.file,
      duration_s: round(p.duration_s, 2),
      width: p.width,
      height: p.height,
      rotation: p.rotation,
      orientation: p.height >= p.width ? "v" : "h",
      fps: p.fps ? round(p.fps, 2) : null,
      vfr: p.vfr,
      has_audio: p.has_audio,
      quality: { upscale_to_target: upscale, bits_per_pixel: bpp === null ? null : round(bpp, 3), messaging_export: messaging, warnings },
    });
  }
}
console.log(JSON.stringify(rows, null, 2));
