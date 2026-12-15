#!/usr/bin/env node
// Music analysis for Stage 2: find where a track has a steady, measurable beat, and say honestly where it does not.
// No beat library needed: onset strength from an FFT, tempo from autocorrelation, then a constant-tempo grid fitted
// per window and scored against random phase ("lift"). Cross-platform: Node + ffmpeg only.
//
// Usage: node <SKILL_DIR>/scripts/beat-grid.mjs "<library>/music/track.mp3" [--out behind-the-scenes/stage1/music_grid.json]
//          [--window 20] [--hop 10] [--bpm-min 70] [--bpm-max 180] [--min-lift 1.8]
//          [--film-length 48]            length of the film, to find an in-point with enough steady music (default: --to minus --from when both are given, else 48)
//          [--from S --to E]             fit ONE grid over this part of the file (use the reliable range you chose)
//          [--skip S]                    with --from/--to: put film t=0 on the first grid beat at or after S and list beats in film time
//
// Output: `usable_in_points`: the ranges of in-points where a --film-length slice of the track has ONE grid that beats
// random phase by --min-lift (default 1.8) and drifts by at most --max-drift-ms (default 60). Plus per-window tempo
// info, and (with --from/--to) the fitted grid, its drift and the beats in film time.
// If nothing is usable, `reliable` is false: place cuts on the words and do not beat-snap.
import { writeFileSync } from "node:fs";
import { parseArgs, die, decodeMono, round, fwd, ensureParent, readJson } from "./lib/common.mjs";

const args = parseArgs(process.argv.slice(2));
const file = args.pos[0];
if (!file) die('Usage: node beat-grid.mjs "<library>/music/track.mp3" [--out file] [--window 20] [--hop 10] [--film-length 48] [--from S --to E --skip S]');
const WIN = args.num("window", 20), HOP = args.num("hop", 10);
const BPM_MIN = args.num("bpm-min", 70), BPM_MAX = args.num("bpm-max", 180);
const MIN_LIFT = args.num("min-lift", 1.8);
// with --from and --to the film is exactly that stretch, so the whole-track reliability scan asks about THAT length, not the 48 s default
const FILM = args.opt("film-length", null) !== null ? args.num("film-length") : args.opt("from", null) !== null && args.opt("to", null) !== null && args.num("to") > args.num("from") ? args.num("to") - args.num("from") : 48;

// ---- onset strength envelope (100 frames per second) ----
const SR = 16000, N = 1024, HOPS = 160, FPS = SR / HOPS, NB = 24;
function fft(re, im) { // in-place radix-2
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
function onsetEnvelope(x) {
  const hann = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const edges = Array.from({ length: NB + 1 }, (_, i) => Math.round(4 + (N / 2 - 4) * (Math.pow(i / NB, 2.0)))); // denser at low freqs
  const frames = Math.max(0, Math.floor((x.length - N) / HOPS));
  const env = new Float32Array(frames);
  let prev = new Float32Array(NB);
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < N; i++) { re[i] = x[f * HOPS + i] * hann[i]; im[i] = 0; }
    fft(re, im);
    let flux = 0;
    const cur = new Float32Array(NB);
    for (let b = 0; b < NB; b++) {
      let s = 0;
      for (let k = edges[b]; k < Math.max(edges[b] + 1, edges[b + 1]); k++) s += Math.hypot(re[k], im[k]);
      cur[b] = Math.log1p(s * 0.05);
      flux += Math.max(0, cur[b] - prev[b]);
    }
    prev = cur; env[f] = flux;
  }
  // remove the slow baseline (local mean over 0.5 s) so only onsets remain
  const out = new Float32Array(frames), w = Math.round(0.5 * FPS);
  let run = 0;
  const cs = new Float64Array(frames + 1);
  for (let i = 0; i < frames; i++) cs[i + 1] = cs[i] + env[i];
  for (let i = 0; i < frames; i++) { const a = Math.max(0, i - w), b = Math.min(frames, i + w); run = (cs[b] - cs[a]) / (b - a); out[i] = Math.max(0, env[i] - run); }
  return out;
}

const at = (env, t) => { const p = t * FPS, i = Math.floor(p); if (i < 0 || i + 1 >= env.length) return 0; const f = p - i; return env[i] * (1 - f) + env[i + 1] * f; };

// Fit a constant-tempo grid to env[a..b] (frames). Returns period, phase (seconds from a), score and lift over random phase.
function fitGrid(env, aS, bS) {
  const a = Math.floor(aS * FPS), b = Math.min(env.length, Math.floor(bS * FPS));
  const seg = env.subarray(a, b), L = seg.length;
  if (L < 5 * FPS) return null;
  // coarse tempo from autocorrelation, weighted toward 90 to 150 bpm
  const lagMin = Math.floor((60 / BPM_MAX) * FPS), lagMax = Math.ceil((60 / BPM_MIN) * FPS);
  let bestLag = lagMin, bestR = -1;
  for (let lag = lagMin; lag <= lagMax; lag++) {
    let r = 0; for (let i = lag; i < L; i++) r += seg[i] * seg[i - lag];
    r /= L - lag;
    const bpm = (60 * FPS) / lag;
    r *= Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.9, 2));
    if (r > bestR) { bestR = r; bestLag = lag; }
  }
  const p0 = bestLag / FPS;
  // refine period (+-3%) and phase against the onset envelope
  let best = { score: -1 };
  for (let k = -30; k <= 30; k++) {
    const per = p0 * (1 + k * 0.001);
    const nPh = Math.round(per / 0.005);
    const scores = new Float64Array(nPh);
    for (let j = 0; j < nPh; j++) {
      const ph = (j * per) / nPh;
      let s = 0, c = 0;
      for (let t = ph; t < L / FPS - 0.05; t += per) { s += at(seg, t); c++; }
      scores[j] = c ? s / c : 0;
    }
    let mx = 0, mi = 0, mean = 0;
    for (let j = 0; j < nPh; j++) { mean += scores[j]; if (scores[j] > mx) { mx = scores[j]; mi = j; } }
    mean /= nPh;
    const lift = mean > 0 ? mx / mean : 0;
    if (lift > (best.lift ?? -1)) best = { period: per, phase: (mi * per) / nPh, score: mx, lift };
  }
  return { bpm: 60 / best.period, period: best.period, phase: best.phase, lift: best.lift };
}

// Half and double time are indistinguishable to the grid: report the tempo with the doubling folded into 80-160.
const fold = (bpm) => { let v = bpm; while (v < 80) v *= 2; while (v > 160) v /= 2; return v; };

console.error("decoding and analysing (about 10 to 30 s for a full track)...");
const x = decodeMono(file, SR);
const dur = x.length / SR;
const env = onsetEnvelope(x);

const windows = [];
for (let s = 0; s + WIN <= dur; s += HOP) {
  const g = fitGrid(env, s, s + WIN);
  if (!g) continue;
  windows.push({ start: round(s, 1), end: round(s + WIN, 1), bpm: round(g.bpm, 2), bpm_folded: round(fold(g.bpm), 1), period_s: round(g.period, 4), phase_s: round(g.phase, 3), lift: round(g.lift, 2), strong: g.lift >= MIN_LIFT });
}
// How far the beat drifts away from ONE constant-tempo grid, measured in 12 s chunks (ms). A grid that drifts by
// more than the tolerance would put snapped cuts visibly off the beat, however strong the onsets look.
function driftOf(g, from, to) {
  const drift = [];
  for (let s = from; s + 12 <= to; s += 12) {
    let bj = 0, bs = -1;
    const nPh = Math.round(g.period / 0.005);
    for (let j = 0; j < nPh; j++) {
      const ph = (j * g.period) / nPh; let sum = 0, c = 0;
      for (let t = s + ph; t < s + 12; t += g.period) { sum += at(env, t); c++; }
      if (c && sum / c > bs) { bs = sum / c; bj = ph; }
    }
    // offset of the local grid from the global grid at the same absolute time, folded into +-half a beat
    let d = ((s + bj) - (from + g.phase)) % g.period;
    if (d > g.period / 2) d -= g.period; else if (d < -g.period / 2) d += g.period;
    drift.push({ at_s: round(s, 1), offset_ms: Math.round(d * 1000) });
  }
  return drift;
}

// A film-length slice of the track is USABLE when one grid beats random phase (lift) AND does not drift.
// Scan every possible in-point (5 s steps) so the answer is directly "where can the track start".
const MAX_DRIFT = args.num("max-drift-ms", 60);
const scan = [];
for (let s = 0; s + FILM <= dur; s += 5) {
  const g = fitGrid(env, s, s + FILM);
  if (!g) continue;
  const dr = driftOf(g, s, s + FILM);
  const maxd = dr.length ? Math.max(...dr.map((d) => Math.abs(d.offset_ms))) : null;
  scan.push({ in_point_s: s, bpm: round(g.bpm, 1), lift: round(g.lift, 2), max_drift_ms: maxd, ok: g.lift >= MIN_LIFT && maxd !== null && maxd <= MAX_DRIFT });
}
const in_point_ranges = [];
for (const c of scan) {
  if (!c.ok) continue;
  const last = in_point_ranges[in_point_ranges.length - 1];
  if (last && c.in_point_s - last.latest_in_point_s <= 5.01) { last.latest_in_point_s = c.in_point_s; last.count++; last.bpm_values.push(c.bpm); last.worst_drift_ms = Math.max(last.worst_drift_ms, c.max_drift_ms); }
  else in_point_ranges.push({ earliest_in_point_s: c.in_point_s, latest_in_point_s: c.in_point_s, count: 1, bpm_values: [c.bpm], worst_drift_ms: c.max_drift_ms });
}
// a real grid is also valid for slightly shifted starts: isolated hits are noise, so need 3+ consecutive in-points
const usable = in_point_ranges.filter((r) => r.count >= 3).map((r) => ({ earliest_in_point_s: r.earliest_in_point_s, latest_in_point_s: r.latest_in_point_s, bpm: round(r.bpm_values.reduce((a, b) => a + b, 0) / r.bpm_values.length, 1), worst_drift_ms: r.worst_drift_ms }));
const reliable = usable.length > 0;

const report = {
  file: fwd(file), duration_s: round(dur, 1),
  params: { film_length_s: FILM, min_lift: MIN_LIFT, max_drift_ms: MAX_DRIFT, bpm_range: [BPM_MIN, BPM_MAX] },
  reliable,
  usable_in_points: usable,
  advice: reliable
    ? `A steady grid exists for a ${FILM} s film starting inside the usable_in_points. Beat-snap only if the music starts there; speech timing still wins over the beat. Audition before committing: a steady grid says nothing about whether the track suits the video.`
    : `No ${FILM} s stretch has a steady, non-drifting beat. Do NOT beat-snap: cut on the words. The track can still serve as a bed if it sounds right (audition it).`,
  caveat: "Downbeat (which beat is beat 1) is not estimated. Half/double tempo cannot be told apart by the grid.",
  windows, scan,
};

// optional: one grid over a chosen range, with drift
if (args.has("from") && args.has("to")) {
  const from = args.num("from"), to = args.num("to");
  const g = fitGrid(env, from, to);
  if (!g) die("range too short to fit a grid");
  const drift = driftOf(g, from, to);
  const skip = args.has("skip") ? args.num("skip") : from;
  const k0 = Math.ceil((skip - (from + g.phase)) / g.period);
  const zero = from + g.phase + k0 * g.period;
  const beats = [];
  for (let t = zero; t <= to; t += g.period) beats.push(round(t - zero, 3));
  report.grid = {
    from, to, bpm: round(g.bpm, 2), beat_period_s: round(g.period, 4), lift: round(g.lift, 2),
    skip_file_seconds: round(zero, 3),
    drift_ms: drift, max_abs_drift_ms: drift.length ? Math.max(...drift.map((d) => Math.abs(d.offset_ms))) : null,
    downbeat: "assumed at film t=0 (not estimated)",
    film_beats_s: beats,
  };
}

if (args.opt("out", null)) { ensureParent(args.opt("out")); writeFileSync(args.opt("out"), JSON.stringify(report, null, 1)); console.log(`wrote ${args.opt("out")}`); }
console.log(JSON.stringify({ reliable: report.reliable, usable_in_points: report.usable_in_points, advice: report.advice, caveat: report.caveat, grid: report.grid ? { ...report.grid, film_beats_s: `[${report.grid.film_beats_s.length} beats]` } : undefined }, null, 2));
