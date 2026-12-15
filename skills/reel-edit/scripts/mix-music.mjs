#!/usr/bin/env node
// Audio for a music-led picture (no voice): the track IS the soundtrack. Fades, optional sound effects placed on picture
// events, two-pass loudness normalisation and a limiter. The picture stream is copied untouched, so changing the music or
// the effects never needs a re-render. The counterpart of mix-audio.mjs (which is built around a voice and ducking).
//
// Usage: node <SKILL_DIR>/scripts/mix-music.mjs <picture.mp4> <out.mp4> --music "<library>/music/track.mp3"
//          [--music-start 343.3]     in-point in the music file (cut-to-beats.mjs prints it as the grid's skip_file_seconds)
//          [--music-db 0]            level of the track before loudness normalisation, relative to the file (default 0)
//          [--sfx behind-the-scenes/stage3/sfx_plan.json]   [{ "file": "<library>/sound-effects/whoosh.wav", "at": 12.4, "gain_db": -9 }] as in mix-audio.mjs
//          [--fade-in 0.3 --fade-out 1.5] [--lufs -14] [--tp -1.5] [--work behind-the-scenes/stage3/mix]
// An effect lands one frame after its picture event (its loudest moment, if <library>/sound-effects/manifest.json lists peak_at_s).
// If the track is shorter than the picture the script stops: pick another in-point or a longer track.
// Prints measured loudness and true peak (measured, not heard). Cross-platform: Node + ffmpeg only.
import { writeFileSync, existsSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { parseArgs, die, ffmpeg, ffmpegGraph, probeFile, ensureDir, ensureParent, round, fwd, readJson } from "./lib/common.mjs";
import { paths } from "./lib/layout.mjs";
const P = paths();

const args = parseArgs(process.argv.slice(2));
const [picture, outFile] = args.pos;
const music = args.opt("music", null);
if (!picture || !outFile || !music) die('Usage: node mix-music.mjs <picture.mp4> <out.mp4> --music "<library>/music/track.mp3" [--music-start S] [--music-db 0] [--sfx plan.json] [--fade-in 0.3 --fade-out 1.5] [--lufs -14] [--tp -1.5]');
for (const f of [picture, music]) if (!existsSync(f)) die(`Not found: ${f}`);
const LUFS = args.opt("lufs", "-14"), TP = args.opt("tp", "-1.5");
const start = args.num("music-start", 0), db = args.num("music-db", 0);
const fin = args.num("fade-in", 0.3), fout = args.num("fade-out", 1.5);
const work = args.opt("work", `${P.work}/stage3/mix`);
const SR = 48000, FRAME = 1 / 30;
ensureDir(work);

const filmDur = probeFile(picture).duration_s;
const mInfo = probeFile(music);
if (!mInfo.has_audio) die(`${music} has no audio stream.`);
if (start + filmDur > mInfo.duration_s + 0.05) die(`The track runs out: ${round(mInfo.duration_s, 1)} s long, but the film needs ${round(filmDur, 1)} s from ${start} s. Use an earlier --music-start or a longer track.`);

const sfx = [];
if (args.opt("sfx", null)) {
  const sf = args.opt("sfx");
  if (!existsSync(sf)) die(`Not found: ${sf}`);
  const plan = readJson(sf);
  for (const e of Array.isArray(plan) ? plan : plan.effects || []) {
    if (!existsSync(e.file)) die(`sfx file not found: ${e.file}`);
    let peakAt = 0;
    const mf = join(dirname(e.file), "manifest.json");
    if (existsSync(mf)) { const m = (readJson(mf).sounds || []).find((x) => x.file === basename(e.file)); if (m) peakAt = m.peak_at_s || 0; }
    if (!(Number(e.at) >= 0) || Number(e.at) >= filmDur) die(`sfx "at" outside the film (0 to ${filmDur.toFixed(2)} s): ${JSON.stringify(e)}`);
    const s = Number(e.at) + FRAME - peakAt;
    sfx.push({ file: e.file, trim: s < 0 ? -s : 0, delay_ms: Math.max(0, Math.round(s * 1000)), gain_db: e.gain_db === undefined ? -9 : Number(e.gain_db) });
  }
}

const NORM = (extra = "") => `loudnorm=I=${LUFS}:TP=${TP}:LRA=9${extra}`;
const graph = (norm) => {
  const p = [`[0:a]aresample=${SR},aformat=channel_layouts=stereo,atrim=0:${filmDur.toFixed(3)},asetpts=PTS-STARTPTS,volume=${db}dB,afade=t=in:d=${fin},afade=t=out:st=${Math.max(0, filmDur - fout).toFixed(3)}:d=${fout}[m]`];
  const labels = ["[m]"];
  sfx.forEach((e, i) => {
    p.push(`[${i + 1}:a]aresample=${SR},aformat=channel_layouts=stereo,${e.trim ? `atrim=start=${e.trim.toFixed(3)},asetpts=PTS-STARTPTS,` : ""}volume=${e.gain_db}dB,adelay=${e.delay_ms}|${e.delay_ms}[s${i}]`);
    labels.push(`[s${i}]`);
  });
  p.push(labels.length > 1 ? `${labels.join("")}amix=inputs=${labels.length}:duration=first:dropout_transition=0:normalize=0[mix]` : "[m]anull[mix]");
  p.push(`[mix]${norm},alimiter=limit=0.84:level=false[out]`);
  return p.join(";\n");
};
const inputs = () => ["-v", "info", "-nostdin", "-y", "-ss", String(start), "-i", music, ...sfx.flatMap((e) => ["-i", e.file])];

// pass 1: measure
const g1 = join(work, "music.measure.filter.txt");
writeFileSync(g1, graph(NORM(":print_format=json")));
let r = ffmpegGraph([...inputs(), "-nostats"], g1, ["-map", "[out]", "-f", "null", "-"]);
const txt = r.stderr || "";
const json = txt.slice(txt.lastIndexOf("{"), txt.lastIndexOf("}") + 1);
if (!json) die(`loudnorm pass 1 produced no JSON:\n${txt.slice(-800)}`);
const s = JSON.parse(json);
// pass 2: render, copying the picture stream
const g2 = join(work, "music.final.filter.txt");
writeFileSync(g2, graph(NORM(`:measured_I=${s.input_i}:measured_TP=${s.input_tp}:measured_LRA=${s.input_lra}:measured_thresh=${s.input_thresh}:offset=${s.target_offset}:linear=false`)));
ensureParent(outFile);
r = ffmpegGraph([...inputs(), "-i", picture], g2, ["-map", `${sfx.length + 1}:v:0`, "-map", "[out]", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-ar", String(SR), "-t", filmDur.toFixed(3), "-movflags", "+faststart", outFile]);
if (r.status !== 0) die(r.stderr.slice(-1500));
const chk = ffmpeg(["-nostats", "-i", outFile, "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"]).stderr;
const sum = chk.slice(chk.lastIndexOf("Summary"));
const grab = (re) => Number((sum.match(re) || [])[1]);
const outI = grab(/I:\s+(-?[\d.]+) LUFS/);
const res = {
  out: fwd(outFile), music: fwd(music), music_start_s: start, sfx: sfx.length,
  input_lufs: Number(s.input_i), output_lufs: outI, lra: grab(/LRA:\s+(-?[\d.]+) LU/), true_peak_dbfs: grab(/Peak:\s+(-?[\d.]+) dBFS/),
};
// very peaky material (sparse clicks, a lone drum) hits the true-peak ceiling before it reaches the loudness target: say so
if (Number.isFinite(outI) && Math.abs(outI - Number(LUFS)) > 0.8) res.warning = `loudness is ${outI} LUFS, not the ${LUFS} target: the track is too peaky to reach it under the ${TP} dBFS true-peak ceiling. Platforms will play it quieter than other reels; consider a denser track`;
res.measured_not_heard = "These numbers were measured, not listened to.";
console.log(JSON.stringify(res, null, 2));
