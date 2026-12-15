#!/usr/bin/env node
// Quality check of a finished export against the project's rules. Measures, then prints a pass/fail table to paste
// into the stop report. Everything here is MEASURED from the file; nothing is listened to.
//
// Usage: node <SKILL_DIR>/scripts/qc.mjs final-videos/<slug>_v1.mp4
//          [--width 1080 --height 1920 --fps 30]
//          [--lufs -14 --lufs-low 0.8 --tp -1.4]    target, accepted shortfall below it (LU), true-peak ceiling (dBFS)
//          [--max-gap 4 --max-static 5]              longest gap between visual changes / longest frozen hold (s)
//          [--plan behind-the-scenes/stage2/broll_plan.json]      cutaways: [{ id, start, end }] in film seconds
//          [--timeline behind-the-scenes/stage1/aroll_clean.timeline.json]   A-roll joins written by cut-aroll.mjs
//          [--words behind-the-scenes/stage1/aroll_clean.words.json]         word times: each cut-in's offset from the nearest word onset
//          [--broll-min 1.5 --broll-max 3.5 --cut-window 0.15]
//          [--retention behind-the-scenes/stage2/retention_plan.json]       retention + motion-budget checks (schema in references/retention.md)
//          [--first-change 2.5 --rehook-max 12 --motion-budget 4]   thresholds; defaults come from my-style/pack.json, then these numbers
//          [--json]
// Visual changes = scene-cut detection + the plan + the timeline. Gentle punch-ins and zooms are NOT detected, so a
// gap that only a punch-in breaks is reported as WARN with that caveat, never silently passed.
// Exit code 1 when any check FAILs. Cross-platform: Node + ffmpeg/ffprobe only.
import { existsSync } from "node:fs";
import { parseArgs, die, ffmpeg, ffprobe, probeFile, readJson, round } from "./lib/common.mjs";
import { paths } from "./lib/layout.mjs";
const P = paths();

const args = parseArgs(process.argv.slice(2), ["json"]);
const file = args.pos[0];
if (!file) die("Usage: node qc.mjs <export.mp4> [--width 1080 --height 1920 --fps 30] [--lufs -14 --lufs-low 0.8 --tp -1.4] [--max-gap 4 --max-static 5] [--plan f] [--timeline f] [--words f]");
if (!existsSync(file)) die(`Not found: ${file}`);

const want = { w: args.num("width", 1080), h: args.num("height", 1920), fps: args.num("fps", 30) };
const lufsT = args.num("lufs", -14), lufsLow = args.num("lufs-low", 0.8), tpMax = args.num("tp", -1.4);
const maxGap = args.num("max-gap", 4), maxStatic = args.num("max-static", 5);
const bMin = args.num("broll-min", 1.5), bMax = args.num("broll-max", 3.5), cutWin = args.num("cut-window", 0.15);

// thresholds for the retention checks: flag > my-style/pack.json > built-in default. They are starting hypotheses, not laws.
let packCfg = {};
if (existsSync(P.packJson)) { try { packCfg = readJson(P.packJson); } catch { /* a broken pack file must not stop QC */ } }
const firstChangeMax = args.num("first-change", packCfg.retention?.first_change_max ?? 2.5);
const rehookMax = args.num("rehook-max", packCfg.retention?.rehook_every_max ?? 12);
const motionBudget = args.num("motion-budget", packCfg.motion_budget?.per_10s ?? 4);

const rows = [];
const add = (name, status, detail) => rows.push({ name, status, detail });
const p = probeFile(file);

// ---- container ----
add("resolution", p.width === want.w && p.height === want.h ? "PASS" : "FAIL", `${p.width}x${p.height} (want ${want.w}x${want.h})`);
add("frame rate", p.fps && Math.abs(p.fps - want.fps) < 0.1 && !p.vfr ? "PASS" : "WARN", `${p.fps ? round(p.fps, 2) : "?"} fps${p.vfr ? ", variable" : ""} (want ${want.fps})`);
add("audio stream", p.has_audio ? "PASS" : "FAIL", p.has_audio ? "present" : "missing");
{
  const r = ffprobe(["-v", "error", "-show_entries", "stream=codec_type,duration", "-of", "json", file]);
  const d = {};
  for (const s of JSON.parse(r.stdout).streams) d[s.codec_type] = Number(s.duration);
  if (d.video && d.audio) add("A/V durations", Math.abs(d.video - d.audio) <= 0.1 ? "PASS" : "FAIL", `video ${round(d.video, 2)} s, audio ${round(d.audio, 2)} s`);
}
const dur = p.duration_s;

// ---- one decode pass: black frames, frozen frames, scene cuts, silence, loudness ----
const vf = "blackdetect=d=0.2:pix_th=0.1,freezedetect=n=-60dB:d=2,select='gt(scene,0.25)',showinfo";
const af = "silencedetect=noise=-50dB:d=1,ebur128=peak=true";
const args2 = ["-nostats", "-hide_banner", "-i", file, "-vf", vf];
if (p.has_audio) args2.push("-af", af);
args2.push("-f", "null", "-");
const r = ffmpeg(args2);
const log = r.stderr || "";

const black = [...log.matchAll(/black_start:([\d.]+)\s+black_end:([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
add("black frames", black.length === 0 ? "PASS" : "FAIL", black.length ? black.map((b) => `${b[0]}-${b[1]} s`).join(", ") : "none");

const fStart = [...log.matchAll(/freeze_start:\s*([\d.]+)/g)].map((m) => Number(m[1]));
const fEnd = [...log.matchAll(/freeze_end:\s*([\d.]+)/g)].map((m) => Number(m[1]));
const freezes = fStart.map((s, i) => [s, fEnd[i] ?? dur]);
const longFreeze = freezes.filter(([a, b]) => b - a > maxStatic);
add(`frozen picture > ${maxStatic} s`, longFreeze.length === 0 ? "PASS" : "FAIL", longFreeze.length ? longFreeze.map((f) => `${round(f[0], 1)}-${round(f[1], 1)} s`).join(", ") : freezes.length ? `${freezes.length} short hold(s) of 2 s or more (ok)` : "none");

if (p.has_audio) {
  const sS = [...log.matchAll(/silence_start:\s*(-?[\d.]+)/g)].map((m) => Number(m[1]));
  const sE = [...log.matchAll(/silence_end:\s*([\d.]+)/g)].map((m) => Number(m[1]));
  const sil = sS.map((s, i) => [Math.max(0, s), sE[i] ?? dur]);
  add("silence >= 1 s", sil.length === 0 ? "PASS" : "WARN", sil.length ? sil.map((s) => `${round(s[0], 1)}-${round(s[1], 1)} s`).join(", ") : "none");
  const sum = log.slice(log.lastIndexOf("Summary"));
  const I = Number((sum.match(/I:\s+(-?[\d.]+) LUFS/) || [])[1]);
  const TP = Number((sum.match(/Peak:\s+(-?[\d.]+) dBFS/) || [])[1]);
  const LRA = Number((sum.match(/LRA:\s+(-?[\d.]+) LU/) || [])[1]);
  if (Number.isFinite(I)) add("integrated loudness", I <= lufsT + 0.3 && I >= lufsT - lufsLow ? "PASS" : "FAIL", `${I} LUFS (target ${lufsT}, accepted ${lufsT - lufsLow} to ${lufsT + 0.3}); LRA ${LRA} LU`);
  if (Number.isFinite(TP)) add("true peak", TP <= tpMax ? "PASS" : "FAIL", `${TP} dBFS (ceiling ${tpMax})`);
}

// ---- visual rhythm ----
const scene = [...log.matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1]));
const changes = new Set(scene.map((t) => round(t, 2)));
let plan = null, timeline = null, words = null;
if (args.opt("plan", null)) { plan = readJson(args.opt("plan")); for (const c of plan) { changes.add(round(c.start, 2)); changes.add(round(c.end, 2)); } }
if (args.opt("timeline", null)) { timeline = readJson(args.opt("timeline")); for (const s of timeline.segments.slice(1)) changes.add(round(s.out_start, 2)); }
const ts = [0, ...[...changes].filter((t) => t > 0 && t < dur).sort((a, b) => a - b), dur];
let worst = { gap: 0, at: 0 };
for (let i = 0; i + 1 < ts.length; i++) if (ts[i + 1] - ts[i] > worst.gap) worst = { gap: ts[i + 1] - ts[i], at: ts[i] };
// Without the plan and the A-roll timeline, same-framing jump cuts are invisible to scene detection, so a long gap may be
// a measurement gap and not a real one: never a hard FAIL in that case.
const judged = Boolean(plan || timeline);
add(`longest gap between visual changes (<= ${maxGap} s)`, worst.gap <= maxGap ? "PASS" : !judged || worst.gap <= maxStatic ? "WARN" : "FAIL",
  `${round(worst.gap, 2)} s starting at ${round(worst.at, 2)} s (${scene.length} scene cut(s) detected${plan ? ", plan" : ""}${timeline ? ", A-roll joins" : ""} counted; punch-ins/zooms are not detected, so a gap broken only by one shows here)${judged ? "" : ". NOT JUDGED: pass --plan and --timeline, or A-roll jump cuts on one framing look like a long gap"}`);

// ---- cutaways ----
if (plan) {
  const bad = plan.filter((c) => c.end - c.start < bMin - 0.02 || c.end - c.start > bMax + 0.02);
  add(`cutaway length ${bMin} to ${bMax} s`, bad.length === 0 ? "PASS" : "FAIL", bad.length ? bad.map((c) => `${c.id ?? ""} ${round(c.end - c.start, 2)} s`).join(", ") : `${plan.length} cutaway(s)`);
  const total = plan.reduce((a, c) => a + (c.end - c.start), 0);
  add("B-roll share", "INFO", `${round(total, 1)} s of ${round(dur, 1)} s (${round((100 * total) / dur, 0)}%)`);
  if (args.opt("words", null)) {
    const j = readJson(args.opt("words"));
    const w = (Array.isArray(j) ? j : j.words || []).map((x) => Number(x.start)).filter(Number.isFinite);
    const offs = plan.map((c) => { let best = Infinity; for (const t of w) if (Math.abs(t - c.start) < Math.abs(best)) best = t - c.start; return { id: c.id, offset: -best }; });
    const out = offs.filter((o) => Math.abs(o.offset) > cutWin);
    add(`cut-in within ${cutWin} s of a word onset`, out.length === 0 ? "PASS" : "WARN", out.length ? out.map((o) => `${o.id ?? ""} ${o.offset >= 0 ? "+" : ""}${round(o.offset, 3)} s`).join(", ") + " (say so in the stop report)" : `${offs.length} cut-in(s), worst ${round(Math.max(...offs.map((o) => Math.abs(o.offset))), 3)} s`);
  }
}

// ---- retention plan and motion budget (only with --retention) ----
// MEASURED: visual changes come from the file (scene cuts, plan, timeline). DECLARED: whatever the plan says (hook text on
// screen, re-hooks, loop, send moment, effects) is what the edit intended; this script cannot see text or hear a hook.
if (args.opt("retention", null)) {
  const rp = readJson(args.opt("retention"));
  const effects = Array.isArray(rp.effects) ? rp.effects.filter((e) => Number.isFinite(Number(e.at))) : [];
  const motion = new Set(["punch-in", "shake", "speed-ramp", "transition", "zoom"]);
  // the first visual change: scene cuts, cutaways and A-roll joins (measured) plus declared motion effects (punch-ins are invisible to scene detection)
  const declared = effects.filter((e) => motion.has(e.type)).map((e) => Number(e.at));
  const firstMeasured = ts.find((t) => t > 0.05 && t < dur);
  const firstAny = Math.min(...[firstMeasured, ...declared.filter((t) => t > 0.05)].filter((t) => t !== undefined && Number.isFinite(t)), dur);
  add(`first visual change within ${firstChangeMax} s`, firstAny <= firstChangeMax ? "PASS" : "WARN",
    `${round(firstAny, 2)} s (${firstMeasured !== undefined ? "measured first cut/cutaway at " + round(firstMeasured, 2) + " s" : "no cut measured"}${declared.length ? "; declared effects counted" : ""}). Threshold is a hypothesis; calibrate it from the creator's own retention graph`);
  const h = rp.hook || {};
  const textAt = Number(h.text_on_screen_at);
  add("hook text on screen by 1 s (declared)", Number.isFinite(textAt) ? (textAt <= 1 ? "PASS" : "WARN") : "WARN",
    Number.isFinite(textAt) ? `plan says ${round(textAt, 2)} s; not measured from pixels` : "the plan does not say when the hook text appears");
  const marks = [Number(h.end ?? 3), ...(rp.rehooks || []).map((x) => Number(x.at)), ...(rp.payoff && Number.isFinite(Number(rp.payoff.at)) ? [Number(rp.payoff.at)] : [])].filter(Number.isFinite).sort((a, b) => a - b);
  let wGap = { gap: 0, from: 0 };
  const edges = [...marks, dur];
  for (let i = 0; i + 1 < edges.length; i++) if (edges[i + 1] - edges[i] > wGap.gap) wGap = { gap: edges[i + 1] - edges[i], from: edges[i] };
  add(`re-hook at least every ${rehookMax} s (declared)`, wGap.gap <= rehookMax ? "PASS" : "WARN",
    `longest stretch with no re-hook or payoff: ${round(wGap.gap, 1)} s from ${round(wGap.from, 1)} s (${(rp.rehooks || []).length} re-hook(s) planned)`);
  add("loop ending (declared)", "INFO", rp.loop ? "plan says the ending calls back to the opening" : "none planned");
  add("send-worthy moment (declared)", "INFO", rp.send_moment && Number.isFinite(Number(rp.send_moment.at)) ? `planned at ${round(Number(rp.send_moment.at), 1)} s${rp.send_moment.line ? ': "' + rp.send_moment.line + '"' : ""}` : "none planned");
  // motion budget: no more than N declared motion effects in any 10 s window. A taste rule, so it can FAIL.
  const times = effects.filter((e) => motion.has(e.type)).map((e) => Number(e.at)).sort((a, b) => a - b);
  let worstWin = { n: 0, at: 0 };
  for (const t0 of times) { const n = times.filter((t) => t >= t0 && t < t0 + 10).length; if (n > worstWin.n) worstWin = { n, at: t0 }; }
  add(`motion effects <= ${motionBudget} per 10 s`, worstWin.n <= motionBudget ? "PASS" : "FAIL",
    times.length ? `busiest window has ${worstWin.n} from ${round(worstWin.at, 1)} s (${times.length} declared in total)` : "no motion effects declared");
}

const failed = rows.filter((x) => x.status === "FAIL").length;
if (args.has("json")) console.log(JSON.stringify({ file, duration_s: round(dur, 2), failed, rows, note: "Measured from the file. The sound was not listened to." }, null, 2));
else {
  console.log(`qc: ${file}  (${round(dur, 2)} s)`);
  for (const x of rows) console.log(`${x.status.padEnd(4)}  ${x.name}: ${x.detail}`);
  console.log(`\n${failed ? `${failed} check(s) FAILED.` : "No failures."} Measured from the file; the sound was not listened to.`);
}
process.exit(failed ? 1 : 0);
