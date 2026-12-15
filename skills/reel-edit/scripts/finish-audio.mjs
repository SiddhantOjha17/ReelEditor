#!/usr/bin/env node
// OLDER SCRIPT: prefer mix-audio.mjs, which also handles music (with real ducking), a no-music variant and audio-only
// auditions, and mixes from the Stage 1 A-roll instead of re-encoding the rendered audio. Kept for voice-only use.
// Final audio pass: voice compression + two-pass loudness normalisation, video stream copied untouched.
// Usage: node <SKILL_DIR>/scripts/finish-audio.mjs behind-the-scenes/render_raw.mp4 final-videos/name_v1.mp4 [--lufs -14] [--tp -1.5]
// Cross-platform: Node + ffmpeg only, no shell.
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const args = process.argv.slice(2);
const [inFile, outFile] = args;
if (!inFile || !outFile) { console.error("Usage: node finish-audio.mjs <in.mp4> <out.mp4> [--lufs -14] [--tp -1.5]"); process.exit(1); }
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const I = opt("--lufs", "-14"), TP = opt("--tp", "-1.5");

// Voice from a phone mic is often very quiet (about -27 LUFS) with peaks near -5 dBFS: compress first so
// the normaliser does not have to limit hard.
const PRE = "highpass=f=70,acompressor=threshold=-32dB:ratio=3:attack=6:release=140:makeup=3";
const run = (a) => spawnSync("ffmpeg", a, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

const p1 = run(["-nostats", "-v", "info", "-i", inFile, "-vn", "-af", `${PRE},loudnorm=I=${I}:TP=${TP}:LRA=9:print_format=json`, "-f", "null", "-"]);
const txt = p1.stderr || "";
const m = txt.slice(txt.lastIndexOf("{"), txt.lastIndexOf("}") + 1);
if (!m) { console.error("loudnorm pass 1 printed no JSON:\n" + txt.slice(-600)); process.exit(1); }
const s = JSON.parse(m);

const af = `${PRE},loudnorm=I=${I}:TP=${TP}:LRA=9:measured_I=${s.input_i}:measured_TP=${s.input_tp}:measured_LRA=${s.input_lra}:measured_thresh=${s.input_thresh}:offset=${s.target_offset}:linear=false,alimiter=limit=0.84:level=false`;
mkdirSync(dirname(outFile), { recursive: true });
const p2 = run(["-v", "error", "-y", "-i", inFile, "-c:v", "copy", "-af", af, "-ar", "48000", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", outFile]);
if (p2.status !== 0) { console.error(p2.stderr); process.exit(1); }

const chk = run(["-nostats", "-i", outFile, "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"]).stderr;
const sum = chk.slice(chk.lastIndexOf("Summary"));
const grab = (re) => (sum.match(re) || [])[1];
console.log(JSON.stringify({
  out: outFile,
  input_lufs: Number(s.input_i),
  output_lufs: Number(grab(/I:\s+(-?[\d.]+) LUFS/)),
  lra: Number(grab(/LRA:\s+(-?[\d.]+) LU/)),
  true_peak_dbfs: Number(grab(/Peak:\s+(-?[\d.]+) dBFS/)),
}, null, 2));
