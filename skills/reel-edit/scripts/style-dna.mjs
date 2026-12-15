#!/usr/bin/env node
// Reference DNA: measure the style of a video as NUMBERS, then compare your edit against a reference. "Make it feel like this
// one" becomes a checkable gap in pace, rhythm, brightness, colour and loudness instead of an impression.
//
// Usage: node <SKILL_DIR>/scripts/style-dna.mjs <video> [--out behind-the-scenes/style/ref1.json] [--scene 0.3] [--json]
//        node <SKILL_DIR>/scripts/style-dna.mjs <your export.mp4> --ref references/a.mp4[,references/b.mp4] [--tol 30]
//
// Measures (all from the file): duration, size, fps; CUTS (scene-change detection): count, cuts per 10 s, time to the first cut,
// shot length median / p10 / p90 / longest, share of shots under 1 s; PICTURE: mean brightness, contrast spread, saturation,
// warmth (red against blue in the chroma planes), motion (mean frame-to-frame change); SOUND: integrated loudness, loudness
// range, true peak, share of the film that is near-silent. A pace label (calm / balanced / fast) comes from the cuts per 10 s.
// With --ref it measures each reference (several: comma-separated; the median is the target) and prints, for every metric,
// yours, the target, the difference and a verdict. --tol is the allowed percentage difference for the pace and picture numbers
// (default 30); loudness is judged in LU (2) and brightness/saturation in points.
// Cuts are found by scene-change detection (--scene 0.3): a gentle cut between two similar shots can score below it and be missed;
// lower it (0.2) for soft footage and check the count against what you see.
// WHAT THIS CANNOT SEE: on-screen text and caption style, fonts, what is in the frame, how it sounds, whether a cut is
// motivated. Slow cross-dissolves and fast camera moves can hide or fake a cut. Say so; it measures pace and look, not taste.
// Cross-platform: Node + ffmpeg only.
import { existsSync, writeFileSync } from "node:fs";
import { parseArgs, die, ffmpeg, probeFile, round, ensureParent } from "./lib/common.mjs";

const args = parseArgs(process.argv.slice(2), ["json"]);
const target = args.pos[0];
if (!target) die("Usage: node style-dna.mjs <video> [--out file.json] [--scene 0.3] | <your.mp4> --ref a.mp4[,b.mp4] [--tol 30]");
const SCENE = args.num("scene", 0.3);

const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); if (!s.length) return null; const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const num = (m) => (m ? Number(m[1]) : null);

function measure(file) {
  if (!existsSync(file)) die(`Not found: ${file}`);
  const p = probeFile(file);
  if (!p.has_video) die(`${file} has no video stream.`);
  const dur = p.duration_s;
  // pass 1: picture stats at 4 fps, scene cuts at full rate, and a motion score per sampled frame
  const vf = `split=3[a][b][c];[a]select='gt(scene,${SCENE})',showinfo[cuts];[b]fps=4,signalstats,metadata=print:file=-[stats];[c]fps=4,select='gte(scene,0)',metadata=print:key=lavfi.scene_score:file=-[motion]`;
  const r1 = ffmpeg(["-nostats", "-hide_banner", "-i", file, "-an", "-filter_complex", vf, "-map", "[cuts]", "-f", "null", "-", "-map", "[stats]", "-f", "null", "-", "-map", "[motion]", "-f", "null", "-"]);
  const log = (r1.stdout || "") + (r1.stderr || "");
  const cuts = [...log.matchAll(/showinfo[^\n]*?pts_time:([\d.]+)/g)].map((m) => Number(m[1])).filter((t) => t > 0.05 && t < dur - 0.05);
  const field = (k) => [...log.matchAll(new RegExp(`lavfi\\.signalstats\\.${k}=([\\d.]+)`, "g"))].map((m) => Number(m[1]));
  const yavg = field("YAVG"), ylow = field("YLOW"), yhigh = field("YHIGH"), sat = field("SATAVG"), u = field("UAVG"), v = field("VAVG");
  const scene = [...log.matchAll(/lavfi\.scene_score=([\d.]+)/g)].map((m) => Number(m[1]));
  const bounds = [0, ...cuts, dur], shots = [];
  for (let i = 0; i + 1 < bounds.length; i++) shots.push(bounds[i + 1] - bounds[i]);
  const out = {
    file, duration_s: round(dur, 2), width: p.width, height: p.height, fps: p.fps ? round(p.fps, 2) : null,
    cuts: cuts.length, cuts_per_10s: round((cuts.length / dur) * 10, 2), first_cut_s: cuts.length ? round(cuts[0], 2) : null,
    shot_median_s: round(pct(shots, 0.5), 2), shot_p10_s: round(pct(shots, 0.1), 2), shot_p90_s: round(pct(shots, 0.9), 2), shot_longest_s: round(Math.max(...shots), 2),
    short_shots_share_pct: round((100 * shots.filter((s) => s < 1).length) / shots.length, 0),
    brightness: round(mean(yavg), 1), contrast_spread: round(mean(yhigh) - mean(ylow), 1), saturation: round(mean(sat), 1),
    warmth: round(mean(v) - 128 - (mean(u) - 128), 1), motion: round(mean(scene) * 100, 2),
  };
  out.pace_label = out.cuts_per_10s < 2 ? "calm" : out.cuts_per_10s <= 4.5 ? "balanced" : "fast";
  if (p.has_audio) {
    const r2 = ffmpeg(["-nostats", "-hide_banner", "-i", file, "-vn", "-af", "silencedetect=noise=-45dB:d=0.4,ebur128=peak=true", "-f", "null", "-"]);
    const l2 = r2.stderr || "", sum = l2.slice(l2.lastIndexOf("Summary"));
    const sS = [...l2.matchAll(/silence_start:\s*(-?[\d.]+)/g)].map((m) => Math.max(0, Number(m[1]))), sE = [...l2.matchAll(/silence_end:\s*([\d.]+)/g)].map((m) => Number(m[1]));
    const silent = sS.reduce((a, s, i) => a + ((sE[i] ?? dur) - s), 0);
    Object.assign(out, { loudness_lufs: num(sum.match(/I:\s+(-?[\d.]+) LUFS/)), loudness_range_lu: num(sum.match(/LRA:\s+(-?[\d.]+) LU/)), true_peak_dbfs: num(sum.match(/Peak:\s+(-?[\d.]+) dBFS/)), near_silent_share_pct: round((100 * silent) / dur, 0) });
  } else out.audio = "none";
  return out;
}

const print = (o) => {
  console.log(`${o.file}  (${o.duration_s} s, ${o.width}x${o.height}${o.fps ? ` @ ${o.fps} fps` : ""})`);
  console.log(`  pace: ${o.pace_label}; ${o.cuts} cuts, ${o.cuts_per_10s} per 10 s, first cut at ${o.first_cut_s ?? "none"} s`);
  console.log(`  shots: median ${o.shot_median_s} s (p10 ${o.shot_p10_s}, p90 ${o.shot_p90_s}), longest ${o.shot_longest_s} s, ${o.short_shots_share_pct}% under 1 s`);
  console.log(`  picture: brightness ${o.brightness}/255, contrast spread ${o.contrast_spread}, saturation ${o.saturation}, warmth ${o.warmth}, motion ${o.motion}`);
  if (o.audio !== "none") console.log(`  sound: ${o.loudness_lufs} LUFS, range ${o.loudness_range_lu} LU, peak ${o.true_peak_dbfs} dBFS, ${o.near_silent_share_pct}% near-silent`);
};

const mine = measure(target);
if (args.opt("out", null)) { ensureParent(args.opt("out")); writeFileSync(args.opt("out"), JSON.stringify(mine, null, 2)); }

if (!args.opt("ref", null)) {
  if (args.has("json")) console.log(JSON.stringify(mine, null, 2)); else print(mine);
  process.exit(0);
}

// ---- compare against the reference(s) ----
const refs = args.opt("ref").split(",").map((s) => s.trim()).filter(Boolean).map(measure);
const tol = args.num("tol", 30);
const med = (k) => { const v = refs.map((r) => r[k]).filter((x) => typeof x === "number"); return v.length ? round(pct(v, 0.5), 2) : null; };
// [key, label, kind, how much to allow]: "rel" = percent of the target; "abs" = absolute units
const METRICS = [
  ["cuts_per_10s", "cuts per 10 s", "rel", tol], ["shot_median_s", "median shot length (s)", "rel", tol], ["shot_longest_s", "longest shot (s)", "rel", tol * 1.5],
  ["short_shots_share_pct", "shots under 1 s (%)", "abs", 15], ["first_cut_s", "first cut at (s)", "abs", 1.5],
  ["brightness", "brightness", "abs", 18], ["contrast_spread", "contrast spread", "abs", 25], ["saturation", "saturation", "abs", 15], ["warmth", "warmth", "abs", 10], ["motion", "motion", "rel", tol * 1.5],
  ["loudness_lufs", "loudness (LUFS)", "abs", 2], ["loudness_range_lu", "loudness range (LU)", "abs", 4], ["near_silent_share_pct", "near-silent (%)", "abs", 15],
];
const rows = [];
for (const [k, label, kind, allow] of METRICS) {
  const t = med(k), y = mine[k];
  if (typeof t !== "number" || typeof y !== "number") continue;
  const diff = y - t, within = kind === "rel" ? Math.abs(diff) <= Math.abs(t) * (allow / 100) + 1e-9 : Math.abs(diff) <= allow;
  rows.push({ metric: label, yours: y, target: t, difference: round(diff, 2), allowed: kind === "rel" ? `${allow}%` : `${allow}`, verdict: within ? "match" : diff > 0 ? "higher than the reference" : "lower than the reference" });
}
const off = rows.filter((r) => r.verdict !== "match");
const result = { yours: target, references: refs.map((r) => r.file), pace: { yours: mine.pace_label, reference: refs.map((r) => r.pace_label).join(", ") }, rows, summary: off.length ? `${off.length} of ${rows.length} measured numbers differ from the reference by more than the allowance.` : `All ${rows.length} measured numbers are within the allowance of the reference.`, cannot_see: "On-screen text and caption style, fonts, what is in the frame, how it sounds, and whether a cut is motivated. This compares pace and look, not taste." };
if (args.has("json")) console.log(JSON.stringify(result, null, 2));
else {
  console.log(`style match: ${target} against ${refs.length} reference(s): pace ${mine.pace_label} vs ${result.pace.reference}`);
  for (const r of rows) console.log(`${r.verdict === "match" ? "match" : "DIFF "}  ${r.metric.padEnd(26)} yours ${String(r.yours).padStart(7)}  target ${String(r.target).padStart(7)}  (${r.difference >= 0 ? "+" : ""}${r.difference}; allowed ${r.allowed})${r.verdict === "match" ? "" : "  " + r.verdict}`);
  console.log(`\n${result.summary}\nCannot see: ${result.cannot_see}`);
}
