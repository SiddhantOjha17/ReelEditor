#!/usr/bin/env node
// Put a series' intro, outro and sting around a finished episode. The brand pieces are used exactly as they are (never
// regenerated); the episode is not re-edited. Run it LAST, on the finished episode, so captions and overlays stay in the episode's
// own timing and nothing in the plans has to shift.
//
// Usage (inside an episode folder):
//   node <SKILL_DIR>/scripts/add-series-bumpers.mjs final-videos/<episode>_v1.mp4 [--out final-videos/<episode>_v1_series.mp4]
//          [--cold-open S]      play the first S seconds of the episode (the hook), THEN the intro, then the rest
//          [--no-intro] [--no-outro] [--lufs -14] [--tp -1.5]
// The series file series.json (next to series-style/ and brand/) names the pieces:
//   "intro": { "file": "brand/intro.mp4" }, "outro": { "file": "brand/outro.mp4" }      (paths are relative to the series folder)
// Without --cold-open the intro comes first. Whether the hook goes before the intro is the person's choice, asked per episode
// (reel.json: cold_open_before_intro); this script never decides it. Every piece is scaled to 1080x1920 at 30 fps (pillarboxed,
// never stretched), a piece with no sound gets silence, and the whole is loudness-normalised in two passes so the intro does not
// jump out. Prints where each piece starts and the measured loudness; sound is measured, not heard.
// Cross-platform: Node + ffmpeg only.
import { existsSync, mkdirSync, readFileSync, rmSync, mkdtempSync } from "node:fs";
import { dirname, join, resolve, basename, extname } from "node:path";
import { tmpdir } from "node:os";
import { parseArgs, die, ffmpeg, ffprobe, round } from "./lib/common.mjs";
import { layout, NAMES } from "./lib/layout.mjs";

const args = parseArgs(process.argv.slice(2), ["no-intro", "no-outro"]);
const inFile = args.pos[0];
if (!inFile) die("Usage: add-series-bumpers.mjs <episode.mp4> [--out file] [--cold-open S] [--no-intro] [--no-outro]");
if (!existsSync(inFile)) die(`Not found: ${inFile}`);
const L = layout();
const seriesDir = L.seriesDir || (args.opt("series-dir", null) ? resolve(args.opt("series-dir")) : null);
if (!seriesDir || !existsSync(join(seriesDir, NAMES.seriesFile))) die("This is not an episode of a series (no series.json found). Run it inside series/<name>/episodes/<episode>/.");
const series = JSON.parse(readFileSync(join(seriesDir, NAMES.seriesFile), "utf8").replace(/^\uFEFF/, ""));
const piece = (key) => {
  if (!series[key] || !series[key].file) return null;
  const f = resolve(seriesDir, series[key].file);
  if (!existsSync(f)) die(`series.json names ${key} as ${series[key].file}, but that file is not there (${f}).`);
  return f;
};
const intro = args.has("no-intro") ? null : piece("intro"), outro = args.has("no-outro") ? null : piece("outro");
if (!intro && !outro) die("Nothing to add: series.json has no intro or outro with a file (put them in brand/ and name them in series.json).");
const cold = args.opt("cold-open", null) ? args.num("cold-open") : null;
if (L.reel && L.reel.cold_open_before_intro === true && cold === null && intro) die("This episode is set to open with the hook before the intro (cold_open_before_intro): give the hook's length with --cold-open <seconds>.");
if (cold !== null && !intro) die("--cold-open needs an intro to put after the hook.");

const probe = (f) => {
  const r = ffprobe(["-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", f]);
  const j = JSON.parse(r.stdout || "{}");
  return { duration: Number(j.format?.duration || 0), audio: (j.streams || []).some((s) => s.codec_type === "audio") };
};
const ep = probe(inFile);
if (!ep.duration) die(`Could not read the duration of ${inFile}.`);
if (cold !== null && !(cold > 0 && cold < ep.duration - 0.5)) die(`--cold-open must be between 0 and the episode's length (${round(ep.duration, 1)} s).`);

// the pieces in order: { file, from, to }
const parts = [];
if (intro && cold === null) parts.push({ name: "intro", file: intro });
if (cold !== null) { parts.push({ name: "hook", file: inFile, from: 0, to: cold }); parts.push({ name: "intro", file: intro }); parts.push({ name: "episode", file: inFile, from: cold, to: ep.duration }); }
else parts.push({ name: "episode", file: inFile });
if (outro) parts.push({ name: "outro", file: outro });
for (const p of parts) { const pr = probe(p.file); p.audio = pr.audio; p.len = (p.to ?? pr.duration) - (p.from ?? 0); }

const out = args.opt("out", join(dirname(inFile), `${basename(inFile, extname(inFile))}_series.mp4`));
if (existsSync(out)) die(`Refusing to overwrite ${out}: choose another --out.`);
mkdirSync(dirname(resolve(out)), { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), "reel-edit-bump-"));
const mid = join(tmp, "joined.mkv");
const VF = "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=30,format=yuv420p";
try {
  const inputs = [], chains = [];
  parts.forEach((p, i) => {
    inputs.push("-i", p.file);
    const trimV = p.from !== undefined ? `trim=start=${p.from}:end=${p.to},setpts=PTS-STARTPTS,` : "";
    chains.push(`[${i}:v]${trimV}${VF}[v${i}]`);
    if (p.audio) { const trimA = p.from !== undefined ? `atrim=start=${p.from}:end=${p.to},asetpts=PTS-STARTPTS,` : ""; chains.push(`[${i}:a]${trimA}aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`); }
    else chains.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${p.len},asetpts=PTS-STARTPTS[a${i}]`);
  });
  const cat = parts.map((_, i) => `[v${i}][a${i}]`).join("") + `concat=n=${parts.length}:v=1:a=1[v][a]`;
  const a = ffmpeg(["-nostdin", "-y", "-v", "error", ...inputs, "-filter_complex", [...chains, cat].join(";"), "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-crf", "16", "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", mid]);
  if (a.status !== 0) die(`Joining failed:\n${a.stderr}`);
  // two-pass loudness on the whole, so a loud intro and a quiet episode (or the reverse) end up level
  const I = args.opt("lufs", "-14"), TP = args.opt("tp", "-1.5");
  const p1 = ffmpeg(["-nostats", "-v", "info", "-i", mid, "-vn", "-af", `loudnorm=I=${I}:TP=${TP}:LRA=9:print_format=json`, "-f", "null", "-"]);
  const txt = p1.stderr || "";
  const js = txt.slice(txt.lastIndexOf("{"), txt.lastIndexOf("}") + 1);
  if (!js) die(`loudnorm pass 1 printed no JSON:\n${txt.slice(-600)}`);
  const m = JSON.parse(js);
  const af = `loudnorm=I=${I}:TP=${TP}:LRA=9:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
  const b = ffmpeg(["-nostdin", "-y", "-v", "error", "-i", mid, "-c:v", "copy", "-af", af, "-ar", "48000", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out]);
  if (b.status !== 0) die(`Final encode failed:\n${b.stderr}`);
  let t = 0;
  const timeline = parts.map((p) => { const o = { piece: p.name, starts_at_s: round(t, 2), length_s: round(p.len, 2), had_sound: p.audio }; t += p.len; return o; });
  const fin = probe(out);
  console.log(JSON.stringify({ wrote: out.split("\\").join("/"), series: series.slug, duration_s: round(fin.duration, 2), timeline, loudness_before_normalising_lufs: Number(m.input_i), target_lufs: Number(I),
    note: "The episode's own timing is unchanged inside this file, but everything after the intro starts later: a retention reading of this version needs the timeline above. Sound was measured, not heard: listen to the join points." }, null, 2));
} finally { rmSync(tmp, { recursive: true, force: true }); }
