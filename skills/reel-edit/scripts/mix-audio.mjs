#!/usr/bin/env node
// Final audio for a finished picture: voice chain, optional music with real ducking, two-pass loudness
// normalisation, limiter. The picture stream is copied untouched, so changing the music or dropping it NEVER
// needs a re-render. Replaces finish-audio.mjs (which stays for the voice-only case).
//
// Usage: node <SKILL_DIR>/scripts/mix-audio.mjs <picture.mp4> <out.mp4> --voice <voice file>
//          [--music "<library>/music/track.mp3" --music-start 343.3 --music-db -22 --swell-db -17]
//          [--sfx behind-the-scenes/stage3/sfx_plan.json]   sound effects placed on the picture (see below)
//          [--also-no-music final-videos/<slug>_v1_no-music.mp4]
//          [--lufs -14] [--tp -1.5] [--denoise] [--loop] [--work behind-the-scenes/stage3/mix]
//          [--excerpt-start S --excerpt-duration D]   cut a short piece of the voice (an audition); output .m4a/.mp3/.wav is audio only, and
//                                                     <picture.mp4> may then be - (no picture is read)
//
//   <picture.mp4>   the rendered film (its own audio is ignored)
//   --voice FILE    the clean A-roll (behind-the-scenes/stage1/aroll_clean.mp4). It must run in step with the film from t=0,
//                   which holds when the composition keeps the A-roll continuous and only covers it with muted B-roll.
//                   Using the Stage 1 file directly avoids another lossy generation of the voice.
//   --music FILE    optional bed. --music-start is the in-point in the music file (seconds), e.g. from beat-grid.mjs.
//   --music-db      level of the music under speech, relative to the file's own level (default -22)
//   --swell-db      level between speech (B-roll-only stretches, pauses); default -17. Set equal to --music-db for a flat bed.
//   --also-no-music also writes a second file with the same voice and no music (same picture, near-instant)
//   --sfx FILE      JSON list [{ "file": "<library>/sound-effects/hit_punch_medium.wav", "at": 12.4, "gain_db": -9, "why": "..." }]. `at` is the time of the
//                   picture event in the film; the effect's loudest moment lands one frame after it (using peak_at_s from
//                   <library>/sound-effects/manifest.json when the file is listed there). gain_db is relative to the file (pack files peak at -3 dBFS),
//                   default -9. Effects join the voice (and music) before the single loudness pass. Not allowed with --excerpt-*.
//                   Leave --sfx out for the version without effects: the picture is never re-rendered.
//   --denoise       FFT denoise on the voice (afftdn): use for noisy rooms and wind, not by default
// Music fades in over 0.3 s and out over 1.5 s. Ducking follows the measured speech activity of the voice
// (10 ms level envelope, 60 ms attack, 400 ms release), so it is exact and repeatable.
// Prints the measured loudness and true peak of each output. Cross-platform: Node + ffmpeg only.
import { writeFileSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parseArgs, die, ffmpeg, ffmpegGraph, probeFile, decodeMono, ensureDir, ensureParent, round, fwd, readJson } from "./lib/common.mjs";
import { dirname, basename } from "node:path";
import { paths } from "./lib/layout.mjs";
const P = paths();

const args = parseArgs(process.argv.slice(2), ["denoise", "loop", "audio-only"]);
const [picture, outFile] = args.pos;
const voice = args.opt("voice", null);
if (!picture || !outFile || !voice) die("Usage: node mix-audio.mjs <picture.mp4> <out.mp4> --voice <voice file> [--music file --music-start S --music-db -22 --swell-db -17] [--also-no-music out.mp4] [--lufs -14] [--tp -1.5] [--denoise] [--loop]");
for (const f of [picture, voice]) if (f !== "-" && !existsSync(f)) die(`Not found: ${f}`);
const sfxFile = args.opt("sfx", null);
if (sfxFile && !existsSync(sfxFile)) die(`Not found: ${sfxFile}`);
if (sfxFile && args.opt("excerpt-duration", null) !== null) die("--sfx cannot be combined with --excerpt-*: effect times belong to the whole film");
const music = args.opt("music", null);
if (music && !existsSync(music)) die(`Not found: ${music}`);
const LUFS = args.opt("lufs", "-14"), TP = args.opt("tp", "-1.5");
const musicStart = args.num("music-start", 0);
const bedDb = args.num("music-db", -22), swellDb = args.num("swell-db", -17);
const work = args.opt("work", `${P.work}/stage3/mix`);
const SR = 48000;
ensureDir(work);

// audio-only output (an audition or a voice-only file): no picture is read, and --excerpt-start/--excerpt-duration cut a short piece
const audioOnly = args.has("audio-only") || /\.(m4a|aac|mp3|wav)$/i.test(outFile);
const exStart = args.num("excerpt-start", 0);
const exDur = args.opt("excerpt-duration", null) === null ? null : args.num("excerpt-duration");
const filmDur = exDur !== null ? exDur : probeFile(picture).duration_s;
const voiceInfo = probeFile(voice);
if (exDur === null && Math.abs(voiceInfo.duration_s - filmDur) > 0.25) {
  console.error(`warning: voice is ${voiceInfo.duration_s.toFixed(2)} s but the film is ${filmDur.toFixed(2)} s. They must run in step from t=0; check that --voice is the A-roll the composition uses.`);
}

// ---- sound effects: each lands one frame after its picture event, so the sound never leads the picture ----
const FRAME = 1 / 30;
const sfx = [];
if (sfxFile) {
  const plan = readJson(sfxFile);
  for (const e of Array.isArray(plan) ? plan : plan.effects || []) {
    if (!existsSync(e.file)) die(`sfx file not found: ${e.file}`);
    let peakAt = 0;
    const mf = join(dirname(e.file), "manifest.json");
    if (existsSync(mf)) { const m = (readJson(mf).sounds || []).find((x) => x.file === basename(e.file)); if (m) peakAt = m.peak_at_s || 0; }
    const start = Number(e.at) + FRAME - peakAt;       // when the file must start in the film (can be slightly negative)
    if (!(Number(e.at) >= 0) || Number(e.at) >= filmDur) die(`sfx "at" outside the film (0 to ${filmDur.toFixed(2)} s): ${JSON.stringify(e)}`);
    sfx.push({ file: e.file, trim: start < 0 ? -start : 0, delay_ms: Math.max(0, Math.round(start * 1000)), gain_db: e.gain_db === undefined ? -9 : Number(e.gain_db) });
  }
}

// ---- ducking curve from the voice's speech activity ----
function gainCurve() {
  const x = decodeMono(voice, 16000, exDur !== null ? exStart : null, exDur !== null ? exDur : null);
  const FR = 160, n = Math.floor(x.length / FR);
  const db = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * FR; j < (i + 1) * FR; j++) s += x[j] * x[j]; db[i] = 10 * Math.log10(s / FR + 1e-12); }
  const sorted = Array.from(db).sort((a, b) => a - b);
  const floor = sorted[Math.floor(0.05 * n)], top = sorted[Math.floor(0.95 * n)];
  const thr = Math.max(floor + 8, top - 28);
  const hold = Math.round(0.25 * 100); // keep ducked 250 ms after speech so word endings are not covered
  const active = new Uint8Array(n);
  let last = -1e9;
  for (let i = 0; i < n; i++) { if (db[i] > thr) last = i; active[i] = i - last <= hold ? 1 : 0; }
  const bed = 10 ** (bedDb / 20), swell = 10 ** (swellDb / 20);
  // one-pole smoothing at 100 Hz: fast down (attack 60 ms), slow up (release 400 ms)
  const g = new Float32Array(n);
  let cur = swell;
  const aA = 1 - Math.exp(-0.01 / 0.06), aR = 1 - Math.exp(-0.01 / 0.4);
  for (let i = 0; i < n; i++) { const target = active[i] ? bed : swell; cur += (target - cur) * (target < cur ? aA : aR); g[i] = cur; }
  // resample to 48 kHz by linear interpolation, padded/trimmed to the film length
  const total = Math.ceil(filmDur * SR);
  const out = new Float32Array(total);
  for (let k = 0; k < total; k++) { const p = (k / SR) * 100, i = Math.min(n - 1, Math.floor(p)), f = p - i; out[k] = g[i] * (1 - f) + g[Math.min(n - 1, i + 1)] * f; }
  const activeShare = active.reduce((a, b) => a + b, 0) / n;
  return { curve: out, activeShare };
}

const VOICE_CHAIN = `highpass=f=70${args.has("denoise") ? ",afftdn=nr=12:nf=-35" : ""},acompressor=threshold=-32dB:ratio=3:attack=6:release=140:makeup=3`;
const NORM = (extra = "") => `loudnorm=I=${LUFS}:TP=${TP}:LRA=9${extra}`;

function buildGraph(withMusic, norm) {
  const parts = [];
  parts.push(`[0:a]aresample=${SR},aformat=channel_layouts=stereo,${VOICE_CHAIN},atrim=0:${filmDur.toFixed(3)},asetpts=PTS-STARTPTS[v]`);
  if (withMusic) {
    const fadeOutStart = Math.max(0, filmDur - 1.5).toFixed(3);
    parts.push(`[1:a]aresample=${SR},aformat=channel_layouts=stereo,atrim=0:${filmDur.toFixed(3)},asetpts=PTS-STARTPTS[m0]`);
    parts.push(`[2:a]aresample=${SR},aformat=channel_layouts=stereo,atrim=0:${filmDur.toFixed(3)},asetpts=PTS-STARTPTS[gc]`);
    parts.push(`[m0][gc]amultiply[m1]`);
    parts.push(`[m1]afade=t=in:d=0.3,afade=t=out:st=${fadeOutStart}:d=1.5[m]`);
  }
  const sfxBase = withMusic ? 3 : 1;
  const labels = ["[v]"].concat(withMusic ? ["[m]"] : []);
  sfx.forEach((e, i) => {
    parts.push(`[${sfxBase + i}:a]aresample=${SR},aformat=channel_layouts=stereo,${e.trim ? `atrim=start=${e.trim.toFixed(3)},asetpts=PTS-STARTPTS,` : ""}volume=${e.gain_db}dB,adelay=${e.delay_ms}|${e.delay_ms}[s${i}]`);
    labels.push(`[s${i}]`);
  });
  if (labels.length > 1) parts.push(`${labels.join("")}amix=inputs=${labels.length}:duration=first:dropout_transition=0:normalize=0[mix]`);
  else parts.push(`[v]anull[mix]`);
  parts.push(`[mix]${norm},alimiter=limit=0.84:level=false[out]`);
  return parts.join(";\n");
}

function inputs(withMusic, curvePath) {
  const a = ["-v", "info", "-nostdin", "-y", ...(exDur !== null ? ["-ss", String(exStart), "-t", String(exDur)] : []), "-i", voice];
  if (withMusic) {
    a.push(...(args.has("loop") ? ["-stream_loop", "-1"] : []), "-ss", String(musicStart), "-i", music);
    // the gain curve is mono 48 kHz float32; stereo-ised in the graph
    a.push("-f", "f32le", "-ar", String(SR), "-ac", "1", "-i", curvePath);
  }
  for (const e of sfx) a.push("-i", e.file);
  return a;
}

function measure(withMusic, curvePath, tag) {
  const g = join(work, `${tag}.measure.filter.txt`);
  writeFileSync(g, buildGraph(withMusic, NORM(":print_format=json")));
  const r = ffmpegGraph(inputs(withMusic, curvePath).concat(["-nostats"]), g, ["-map", "[out]", "-f", "null", "-"]);
  const txt = r.stderr || "";
  const m = txt.slice(txt.lastIndexOf("{"), txt.lastIndexOf("}") + 1);
  if (!m) die(`loudnorm pass 1 produced no JSON:\n${txt.slice(-800)}`);
  return JSON.parse(m);
}

function render(target, withMusic, curvePath, tag) {
  const s = measure(withMusic, curvePath, tag);
  const g = join(work, `${tag}.final.filter.txt`);
  const nrm = NORM(`:measured_I=${s.input_i}:measured_TP=${s.input_tp}:measured_LRA=${s.input_lra}:measured_thresh=${s.input_thresh}:offset=${s.target_offset}:linear=false`);
  writeFileSync(g, buildGraph(withMusic, nrm));
  ensureParent(target);
  const before = inputs(withMusic, curvePath).concat(audioOnly ? [] : ["-i", picture]);
  const pictureIdx = (withMusic ? 3 : 1) + sfx.length;
  const codec = /\.wav$/i.test(target) ? ["-c:a", "pcm_s16le"] : /\.mp3$/i.test(target) ? ["-c:a", "libmp3lame", "-b:a", "256k"] : ["-c:a", "aac", "-b:a", "256k"];
  const r = ffmpegGraph(before, g, audioOnly
    ? ["-map", "[out]", ...codec, "-ar", String(SR), "-t", filmDur.toFixed(3), target]
    : ["-map", `${pictureIdx}:v:0`, "-map", "[out]", "-c:v", "copy", ...codec, "-ar", String(SR), "-t", filmDur.toFixed(3), "-movflags", "+faststart", target]);
  if (r.status !== 0) die(r.stderr.slice(-1500));
  const chk = ffmpeg(["-nostats", "-i", target, "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"]).stderr;
  const sum = chk.slice(chk.lastIndexOf("Summary"));
  const grab = (re) => (sum.match(re) || [])[1];
  return {
    out: fwd(target), music: withMusic ? fwd(music) : null, sfx: sfx.length,
    input_lufs: Number(s.input_i), output_lufs: Number(grab(/I:\s+(-?[\d.]+) LUFS/)), lra: Number(grab(/LRA:\s+(-?[\d.]+) LU/)),
    true_peak_dbfs: Number(grab(/Peak:\s+(-?[\d.]+) dBFS/)),
  };
}

const results = [];
let curvePath = null;
let note = null;
if (music) {
  const { curve, activeShare } = gainCurve();
  curvePath = join(work, "duck.f32");
  writeFileSync(curvePath, Buffer.from(curve.buffer, curve.byteOffset, curve.byteLength));
  note = `music ducking: ${bedDb} dB under speech, ${swellDb} dB between speech; speech present ${round(activeShare * 100, 0)}% of the film`;
}
results.push(render(outFile, Boolean(music), curvePath, "main"));
if (music && args.opt("also-no-music", null)) results.push(render(args.opt("also-no-music"), false, null, "nomusic"));
for (const f of ["duck.f32"]) { try { rmSync(join(work, f), { force: true }); } catch { /* ignore */ } }
console.log(JSON.stringify({ results, note, measured_not_heard: "These numbers were measured, not listened to." }, null, 2));
