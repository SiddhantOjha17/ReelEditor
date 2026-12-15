#!/usr/bin/env node
// Music-led montage cutter: lay B-roll clips and photos on a track's beat grid and render one muted picture.
// The counterpart of cut-aroll.mjs for reels with no talking head (travel, GRWM, aesthetic, day in the life, recipes).
//
// Usage: node <SKILL_DIR>/scripts/cut-to-beats.mjs behind-the-scenes/stage2/montage_plan.json behind-the-scenes/stage2/montage.mp4 [--draft] [--no-render]
//
// montage_plan.json:
// {
//   "grid":   "behind-the-scenes/stage2/music_grid.json",   // from: beat-grid.mjs "<library>/music/track.mp3" --from S --to E --skip S --out <this file>
//   "bpm":    120,                              // ...or, with no grid file, an ASSUMED tempo (beats at k*60/bpm from film t=0; say so)
//   "rhythm": "build",                          // default beats per clip: steady | build | breathe | drop | [4,2,2,1] (see RHYTHMS)
//   "fps": 30, "size": "1080x1920", "tail_beats": 0,
//   "manifest": "b-roll/manifest.json",         // optional: warns on soft/shaky clips and on windows outside usable_windows
//   "clips": [
//     { "file": "b-roll/a.mp4", "start": 1.0, "beats": 4, "chapter": "arrive" },
//     { "file": "b-roll/b.mp4", "start": 0.5, "speed": 0.5 },                                // slow motion, whole clip
//     { "file": "b-roll/c.mp4", "start": 2.0, "beats": 4, "ramp": { "to": 0.35, "from_frac": 0.5, "steps": 5 } },  // speed ramp
//     { "file": "b-roll/p.jpg", "beats": 2 }                                                 // photo: slow push-in
//   ]
// }
// Every cut lands on a beat of the grid, snapped to a whole frame. Each clip's duration is the difference of two snapped
// beat times, so rounding never accumulates: the picture stays on the grid for the whole film.
// `start` is the in-point in the source (default 0); the clip must have enough footage after it for beats x speed, else the
// script stops and says how many beats fit. `beats` falls back to `dur` (seconds, rounded to whole beats), then to the rhythm.
// Writes <out>, <out>.timeline.json (same shape as cut-aroll's: qc.mjs reads segments[].out_start) and prints a summary.
// The music itself is not in the picture: mix it with mix-music.mjs at the grid's skip_file_seconds. Downbeat (beat 1 of a
// bar) is not estimated, so "bar_aligned" assumes film t=0 is a downbeat; trust it only if you listened.
// Cross-platform: Node + ffmpeg only.
import { existsSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { parseArgs, die, ensureParent, ffmpegGraph, probeFile, readJson, round, fwd, isImage } from "./lib/common.mjs";

// beats per clip when a clip does not say. "cycle" repeats the pattern, "hold" keeps the last value once it is reached.
const RHYTHMS = {
  steady: { seq: [2], mode: "cycle" },
  build: { seq: [4, 4, 2, 2, 2, 1, 1, 1], mode: "hold" },     // slow open, speeds up, stays quick
  breathe: { seq: [4, 2, 2, 4, 2, 1, 1, 2], mode: "cycle" },  // long-short phrasing
  drop: { seq: [1, 1, 1, 1, 4], mode: "cycle" },              // a burst of quick cuts, then a long hold
};
const rhythmBeats = (rhythm, i) => {
  const r = Array.isArray(rhythm) ? { seq: rhythm, mode: "cycle" } : RHYTHMS[rhythm];
  if (!r) die(`Unknown rhythm '${rhythm}'. Choose: ${Object.keys(RHYTHMS).join(", ")} or an array like [4,2,2,1]`);
  return r.mode === "hold" ? r.seq[Math.min(i, r.seq.length - 1)] : r.seq[i % r.seq.length];
};
const smooth = (x) => x * x * (3 - 2 * x); // ease for speed ramps

const args = parseArgs(process.argv.slice(2), ["draft", "no-render"]);
const [planFile, outFile] = args.pos;
if (!planFile || !outFile) die("Usage: node cut-to-beats.mjs <montage_plan.json> <out.mp4> [--draft] [--no-render]");
const plan = readJson(planFile);
if (!Array.isArray(plan.clips) || !plan.clips.length) die("The plan needs a non-empty 'clips' array.");
const fps = Number(plan.fps ?? 30);
const draft = args.has("draft");
let [W, H] = String(plan.size ?? "1080x1920").toLowerCase().split("x").map(Number);
if (!(W > 0 && H > 0)) die(`Bad size '${plan.size}'. Use WxH, e.g. 1080x1920.`);
if (draft) { const k = 540 / W; W = 540; H = Math.round((H * k) / 2) * 2; }
W = Math.round(W / 2) * 2; H = Math.round(H / 2) * 2;

// ---- the beat grid ----
const notes = [];
let beats, bpm, musicStart = 0;
if (plan.grid) {
  if (!existsSync(plan.grid)) die(`Grid file not found: ${plan.grid}`);
  const g = readJson(plan.grid);
  if (!g.grid || !Array.isArray(g.grid.film_beats_s)) die(`${plan.grid} has no fitted grid. Run beat-grid.mjs with --from S --to E (and --skip S) and --out ${plan.grid}.`);
  if (g.reliable === false) notes.push("beat-grid said this track has NO steady beat in the whole-film scan; cuts snapped to its fitted grid may feel off. Audition before approving");
  if (g.grid.max_abs_drift_ms > 60) notes.push(`the fitted grid drifts by up to ${g.grid.max_abs_drift_ms} ms, so late cuts may sit visibly off the beat`);
  beats = g.grid.film_beats_s; bpm = g.grid.bpm; musicStart = g.grid.skip_file_seconds;
} else if (plan.bpm) {
  bpm = Number(plan.bpm);
  if (!(bpm > 30 && bpm < 300)) die(`Implausible bpm ${plan.bpm}.`);
  beats = Array.from({ length: 2000 }, (_, k) => round((k * 60) / bpm, 4));
  notes.push(`tempo ${bpm} bpm is ASSUMED from the plan, not measured from a track: run beat-grid.mjs and use its grid when the music is chosen`);
} else die("The plan needs either 'grid' (a beat-grid.mjs output with a fitted grid) or 'bpm'.");
const period = 60 / bpm;

// ---- manifest, for quality warnings ----
const manifest = plan.manifest && existsSync(plan.manifest) ? readJson(plan.manifest) : null;
const entryOf = (file) => (manifest ? (Array.isArray(manifest) ? manifest : manifest.clips || []).find((m) => m.filename === basename(file)) : null);

// ---- lay the clips on the grid ----
const info = {};
for (const c of plan.clips) {
  if (!c.file || !existsSync(c.file)) die(`Source file not found: ${c.file}`);
  info[c.file] ??= probeFile(c.file);
}
const cuts = [];
let k = 0;
plan.clips.forEach((c, i) => {
  const src = info[c.file], photo = isImage(c.file);
  let n = c.beats ?? (c.dur !== undefined ? Math.max(1, Math.round(Number(c.dur) / period)) : rhythmBeats(plan.rhythm ?? "steady", i));
  if (!Number.isInteger(n) || n < 1) die(`clip ${i + 1} (${c.file}): 'beats' must be a whole number, 1 or more.`);
  if (k + n >= beats.length) die(`The music grid has ${beats.length} beats (${round(beats[beats.length - 1], 1)} s) but clip ${i + 1} needs beat ${k + n}. Use a longer grid range, fewer beats or fewer clips.`);
  const f0 = Math.round(beats[k] * fps), f1 = Math.round(beats[k + n] * fps), nf = f1 - f0;
  if (nf < 2) die(`clip ${i + 1}: only ${nf} frame(s) between beats ${k} and ${k + n}; the tempo is too fast for ${fps} fps with ${n} beat(s).`);
  // pieces: [{ frames, speed }]; one piece for a constant speed, several for a ramp
  let pieces;
  if (c.ramp && !photo) {
    const to = Number(c.ramp.to), steps = Math.max(2, Math.round(Number(c.ramp.steps ?? 5))), ff = Math.min(0.9, Math.max(0, Number(c.ramp.from_frac ?? 0.5)));
    if (!(to > 0.1 && to <= 4)) die(`clip ${i + 1}: ramp.to must be between 0.1 and 4.`);
    const lead = Math.round(nf * ff), rest = nf - lead;
    pieces = lead ? [{ frames: lead, speed: 1 }] : [];
    let used = 0;
    for (let s = 1; s <= steps; s++) { const fr = s === steps ? rest - used : Math.round((rest * s) / steps) - used; used += fr; if (fr > 0) pieces.push({ frames: fr, speed: round(1 + (to - 1) * smooth(s / steps), 4) }); }
  } else pieces = [{ frames: nf, speed: photo ? 1 : Number(c.speed ?? 1) }];
  const need = pieces.reduce((a, p) => a + (p.frames / fps) * p.speed, 0);
  const start = Number(c.start ?? 0);
  if (!photo) {
    if (!(pieces.every((p) => p.speed > 0.1 && p.speed <= 4))) die(`clip ${i + 1}: speed must be between 0.1 and 4.`);
    if (start + need > src.duration_s + 1e-6) {
      const per = (nf / fps / n) * pieces[0].speed;
      die(`clip ${i + 1} (${c.file}): needs ${round(need, 2)} s of footage from ${start} s but the file is ${round(src.duration_s, 2)} s long. About ${Math.max(0, Math.floor((src.duration_s - start) / per))} beat(s) fit; use fewer beats, an earlier start or a different speed.`);
    }
    if (pieces.some((p) => p.speed < 0.75) && src.fps && src.fps < 45) notes.push(`clip ${i + 1} is slowed to ${Math.min(...pieces.map((p) => p.speed))}x from a ${round(src.fps, 0)} fps source: frames are repeated, so it will look steppy. Shoot 60 fps for slow motion`);
    const e = entryOf(c.file);
    if (e && e.quality && e.quality !== "ok") notes.push(`clip ${i + 1} (${basename(c.file)}) is marked '${e.quality}' in the manifest${e.quality_note ? ": " + e.quality_note : ""}`);
    if (e && Array.isArray(e.usable_windows) && e.usable_windows.length && !e.usable_windows.some((w) => start >= w.start - 0.05 && start + need <= w.end + 0.05)) notes.push(`clip ${i + 1} (${basename(c.file)}) ${round(start, 2)}-${round(start + need, 2)} s is outside its usable_windows`);
  }
  cuts.push({ n: i + 1, file: fwd(c.file), kind: photo ? "image" : "video", chapter: c.chapter ?? null, beat_start: k, beat_end: k + n, beats: n, f0, frames: nf, pieces, start, need });
  k += n;
});
// the same clip too often or back to back
const uses = {};
cuts.forEach((c, i) => { uses[c.file] = (uses[c.file] || 0) + 1; if (i && cuts[i - 1].file === c.file) notes.push(`clips ${i} and ${i + 1} are the same file back to back`); });
for (const [f, n] of Object.entries(uses)) if (n > 2) notes.push(`${f} is used ${n} times (the usual budget is 2)`);
const tail = Number(plan.tail_beats ?? 0);
const lastBeat = k + tail;
if (lastBeat >= beats.length) die(`tail_beats runs past the grid (${beats.length} beats).`);
const filmFrames = Math.round(beats[lastBeat] * fps);
const totalS = filmFrames / fps;

// ---- render ----
const timeline = [];
for (const c of cuts) timeline.push({
  n: c.n, file: c.file, kind: c.kind, chapter: c.chapter, source_in: c.kind === "video" ? round(c.start) : null, source_out: c.kind === "video" ? round(c.start + c.need) : null,
  duration: round(c.frames / fps), out_start: round(c.f0 / fps), beat_start: c.beat_start, beat_end: c.beat_end, beats: c.beats,
  speed: c.kind === "video" ? (c.pieces.length > 1 ? `ramp ${c.pieces[0].speed}x to ${c.pieces[c.pieces.length - 1].speed}x` : c.pieces[0].speed) : null,
  bar_aligned: c.beat_start % 4 === 0,
});
const timelinePath = outFile.replace(/\.[^.\\/]+$/, "") + ".timeline.json";
const holds = cuts.map((c) => c.frames / fps);
const summary = {
  output: fwd(outFile), fps, width: W, height: H, total_s: round(totalS), bpm: round(bpm, 2), music_start_s: musicStart,
  clips: cuts.length, shortest_hold_s: round(Math.min(...holds)), longest_hold_s: round(Math.max(...holds)),
  bar_aligned_cuts: `${timeline.filter((t) => t.bar_aligned).length} of ${timeline.length} (assumes film t=0 is a downbeat; not estimated)`,
};
ensureParent(outFile);
writeFileSync(timelinePath, JSON.stringify({ ...summary, music_start_s: musicStart, segments: timeline, notes }, null, 2));

if (!args.has("no-render")) {
  const inputs = [], parts = [];
  let labels = "";
  const fmt = (t) => t.toFixed(5);
  cuts.forEach((c, n) => {
    inputs.push("-i", c.file);
    if (c.kind === "image") {
      // a slow push-in on a still: scale up first so the zoom steps are sub-pixel smooth, then zoompan
      parts.push(`[${n}:v]scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W * 2}:${H * 2},zoompan=z='min(1+0.06*on/${c.frames},1.06)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${c.frames}:s=${W}x${H}:fps=${fps},setsar=1,format=yuv420p[v${n}]`);
    } else {
      const src = info[c.file], scale = src.width !== W || src.height !== H ? `scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},` : "";
      let off = c.start;
      c.pieces.forEach((p, j) => {
        const len = (p.frames / fps) * p.speed;
        parts.push(`[${n}:v]trim=start=${fmt(off)}:end=${fmt(off + len)},setpts=(PTS-STARTPTS)/${p.speed},fps=${fps},tpad=stop_mode=clone:stop=3,trim=end_frame=${p.frames},setpts=PTS-STARTPTS,${scale}setsar=1,format=yuv420p[p${n}_${j}]`);
        off += len;
      });
      parts.push(`${c.pieces.map((_, j) => `[p${n}_${j}]`).join("")}concat=n=${c.pieces.length}:v=1:a=0[v${n}]`);
    }
    labels += `[v${n}]`;
  });
  parts.push(`${labels}concat=n=${cuts.length}:v=1:a=0[v]`);
  const graphPath = outFile.replace(/\.[^.\\/]+$/, "") + ".filter.txt";
  writeFileSync(graphPath, parts.join(";\n"));
  const enc = draft ? ["-crf", "28", "-preset", "veryfast"] : ["-crf", "14", "-preset", "slow"];
  const r = ffmpegGraph(["-v", "error", "-y", "-nostdin", ...inputs], graphPath, ["-map", "[v]", "-an", "-c:v", "libx264", ...enc, "-r", String(fps), "-movflags", "+faststart", outFile]);
  if (r.status !== 0) die(r.stderr);
}

console.log(`${args.has("no-render") ? "planned" : "wrote"} ${outFile}: ${cuts.length} clip(s), ${round(totalS, 2)} s at ${round(bpm, 1)} bpm, holds ${summary.shortest_hold_s} to ${summary.longest_hold_s} s, ${W}x${H} @ ${fps} fps${draft ? " (DRAFT, not for editing)" : ""}`);
console.log(`timeline: ${timelinePath}`);
console.log(`music: start the track at ${musicStart} s in the file (mix-music.mjs --music-start ${musicStart})`);
console.log(`bar alignment: ${summary.bar_aligned_cuts}`);
for (const n of notes) console.log(`note: ${n}`);
