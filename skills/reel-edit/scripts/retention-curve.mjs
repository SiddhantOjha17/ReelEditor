#!/usr/bin/env node
// The analytics loop: read a posted reel's audience-retention curve, find where viewers left, and line each drop up with
// what the edit was doing at that moment. Over several reels it calibrates the retention thresholds from THIS creator's
// own results instead of folklore. Deterministic: it measures the curve and looks up the edit; it never guesses a cause.
//
// Usage: node <SKILL_DIR>/scripts/retention-curve.mjs <curve.csv|curve.json> [--duration 47.8]
//          [--x-percent]                         the curve's x is "% of the video", not seconds (needs --duration)
//          [--min-drop 4]                        report a drop of at least this many percentage points within --window (default 4)
//          [--window 1] [--top 5]
//          [--timeline behind-the-scenes/stage1/aroll_clean.timeline.json | behind-the-scenes/stage2/montage.timeline.json] [--plan behind-the-scenes/stage2/broll_plan.json]
//          [--retention behind-the-scenes/stage2/retention_plan.json] [--overlays behind-the-scenes/stage3/overlays_spec.json] [--words behind-the-scenes/stage1/aroll_clean.words.json]
//          [--max-gap 4 --rehook-max 12]         the thresholds the edit was built to (for the "possible reasons")
//          [--title "road to sub 140 intro v4"]  label for the record
//          [--append my-style/what-worked.md]          add a dated entry (never overwrites); with --record my-style/what-worked.json also keeps the numbers
//          [--record my-style/what-worked.json]
//          [--calibrate my-style/what-worked.json]     with no curve: suggest thresholds from the reels recorded so far (needs 3+)
//          [--json]
// Curve formats: CSV, semicolon (decimal commas such as 97,3) or tab-separated "second,percent" (header optional; extra columns ignored;
// the x column may also be m:ss or h:mm:ss; % signs, quotes and a BOM are fine; values 0-1 are read as shares). Points more than a
// second apart (a curve read off a screenshot) are measured over the point spacing and the report says so. Also: CSV, or JSON [[s,pct],...], [{"t":..,"pct":..}] or
// [pct, pct, ...] (one value per second from 0). A retention-graph SCREENSHOT is read by eye (Claude's vision): type the
// readable points into a CSV and say in the report that they were read from an image and are approximate.
// "Possible reasons" are structural facts (a long hold before the drop, no re-hook for N seconds, a pause in the speech) that
// coincide with a drop. Coincidence in one reel is not cause: the calibration needs several reels and says so.
// Cross-platform: Node only.
import { existsSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { parseArgs, die, readJson, round, ensureParent } from "./lib/common.mjs";

const args = parseArgs(process.argv.slice(2), ["x-percent", "json"]);

// ---- calibrate mode: no curve, only the record ----
if (args.opt("calibrate", null)) {
  const f = args.opt("calibrate");
  if (!existsSync(f)) die(`Not found: ${f}`);
  const rec = readJson(f);
  const reels = Array.isArray(rec) ? rec : rec.reels || [];
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
  const gaps = reels.flatMap((r) => (r.drops || []).map((d) => d.gap_since_change_s).filter(Number.isFinite));
  const rehooks = reels.flatMap((r) => (r.drops || []).map((d) => d.gap_since_rehook_s).filter(Number.isFinite));
  const out = { reels: reels.length, drops: gaps.length, median_hook_retention_3s_pct: med(reels.map((r) => r.retention_at_3s_pct).filter(Number.isFinite)), median_gap_before_drop_s: med(gaps), median_rehook_gap_before_drop_s: med(rehooks) };
  if (reels.length < 3) {
    out.suggestion = `Only ${reels.length} reel(s) recorded. Three or more are needed before a threshold means anything; keep the defaults for now.`;
  } else {
    const g = out.median_gap_before_drop_s;
    out.suggestion = g === null ? "No drops recorded." : `Across ${reels.length} reels, viewers left a median of ${round(g, 1)} s after the last visual change. As a starting point for THIS creator, try --max-gap ${round(Math.max(1.5, g * 0.8), 1)}${out.median_rehook_gap_before_drop_s ? ` and --rehook-max ${round(Math.max(5, out.median_rehook_gap_before_drop_s * 0.8), 1)}` : ""}, then check whether later reels hold better. This is a correlation across ${reels.length} reels, not proof of cause.`;
  }
  console.log(JSON.stringify(out, null, 2));
  process.exit(0);
}

const file = args.pos[0];
if (!file) die("Usage: node retention-curve.mjs <curve.csv|json> [--duration S] [--x-percent] [--min-drop 4] [--timeline f] [--plan f] [--retention f] [--overlays f] [--words f] [--append my-style/what-worked.md] [--record my-style/what-worked.json] | --calibrate my-style/what-worked.json");
if (!existsSync(file)) die(`Not found: ${file}`);

// ---- read the curve into [{ t, pct }] ----
function readCurve(path) {
  const raw = readFileSync(path, "utf8").replace(/^﻿/, "").trim();
  let pts;
  if (/^[\[{]/.test(raw)) {
    const j = JSON.parse(raw);
    const arr = Array.isArray(j) ? j : j.points || j.curve || [];
    pts = arr.map((p, i) => (typeof p === "number" ? { t: i, pct: p } : Array.isArray(p) ? { t: Number(p[0]), pct: Number(p[1]) } : { t: Number(p.t ?? p.time ?? p.second ?? p.s), pct: Number(p.pct ?? p.percent ?? p.retention ?? p.r) }));
  } else {
    // the delimiter is read from the file: a ";" or tab file (spreadsheet exports in many locales) may use a decimal COMMA ("97,3"),
    // which must not be split into two columns
    const lines = raw.split(/\r?\n/), sample = lines.filter((l) => l.trim()).slice(0, 8);
    const seen = (ch) => sample.reduce((n, l) => n + l.split(ch).length - 1, 0);
    const delim = seen(";") > 0 ? ";" : seen("\t") > 0 ? "\t" : ",";
    const clock = (c) => { const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})(\.\d+)?$/.exec(String(c).replace(/^\s*"|"\s*$/g, "").trim()); return m ? Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4] || 0) : null; };
    const cell = (c) => { let x = String(c).replace(/^\s*"|"\s*$/g, "").replace("%", "").trim(); if (delim !== ",") x = x.replace(",", "."); return Number(x); };
    pts = lines.map((l) => l.split(delim).map((c, i) => (i === 0 && clock(c) !== null ? clock(c) : cell(c)))).filter((c) => c.length >= 2 && c.slice(0, 2).every(Number.isFinite)).map((c) => ({ t: c[0], pct: c[1] }));
  }
  pts = pts.filter((p) => Number.isFinite(p.t) && Number.isFinite(p.pct)).sort((a, b) => a.t - b.t);
  if (pts.length < 5) die(`Need at least 5 points to read a curve, found ${pts.length} in ${path}.`);
  return pts;
}
let pts = readCurve(file);
let duration = args.opt("duration", null) !== null ? args.num("duration") : null;
if (args.has("x-percent")) {
  if (!duration) die("--x-percent needs --duration (the film length in seconds).");
  pts = pts.map((p) => ({ t: (p.t / 100) * duration, pct: p.pct }));
}
duration ??= pts[pts.length - 1].t;
// the curve is a share of the audience: accept 0-1 as well as 0-100
if (Math.max(...pts.map((p) => p.pct)) <= 1.0001) pts = pts.map((p) => ({ t: p.t, pct: p.pct * 100 }));
const at = (t) => {
  if (t <= pts[0].t) return pts[0].pct;
  for (let i = 0; i + 1 < pts.length; i++) if (t <= pts[i + 1].t) { const a = pts[i], b = pts[i + 1]; return a.pct + ((b.pct - a.pct) * (t - a.t)) / (b.t - a.t || 1); }
  return pts[pts.length - 1].pct;
};

// ---- the shape of the curve ----
const base = at(0) || 100;
const rel = (t) => round((at(t) / base) * 100, 1);          // retention relative to the start, so a curve that opens at 90% still reads
const MIN = args.num("min-drop", 4), TOP = args.num("top", 5);
// A drop between two samples 3 s apart is spread over 3 s by interpolation, so a 1 s window would miss it. When the points are
// sparser than the window (screenshot readings usually are), measure over the sampling interval instead, and say so.
const gaps = pts.slice(1).map((p, i) => p.t - pts[i].t).filter((g) => g > 0).sort((a, b) => a - b);
const spacing = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 1;
const WIN_ASKED = args.num("window", 1), WIN = spacing > WIN_ASKED * 1.2 ? round(spacing, 2) : WIN_ASKED;
const sparse = WIN !== WIN_ASKED;
const grid = [];
for (let t = 0; t + WIN <= duration + 1e-9; t += 0.5) grid.push({ t, loss: rel(t) - rel(t + WIN) });
// merge neighbouring windows over the threshold into one drop, keep the steepest point and the total loss across it
const drops = [];
for (const g of grid) {
  if (g.loss < MIN) continue;
  const last = drops[drops.length - 1];
  if (last && g.t <= last.end + 0.001) { last.end = g.t + WIN; last.max_loss = Math.max(last.max_loss, g.loss); if (g.loss > last.peak_loss) { last.peak_loss = g.loss; last.at = g.t; } }
  else drops.push({ start: g.t, end: g.t + WIN, at: g.t, peak_loss: g.loss, max_loss: g.loss });
}
for (const d of drops) d.total_loss = round(rel(d.start) - rel(d.end), 1);
const worst = drops.sort((a, b) => b.total_loss - a.total_loss).slice(0, TOP).sort((a, b) => a.start - b.start);
const rises = [];
for (let t = 0; t + 2 <= duration; t += 1) if (rel(t + 2) - rel(t) >= 2) rises.push(round(t + 1, 1));
const bumps = rises.filter((t, i) => i === 0 || t - rises[i - 1] > 2);

// ---- what the edit was doing ----
const changes = new Set();
const ctx = { cutaways: [], cards: [], effects: [], rehooks: [], hookEnd: null, textAt: null };
const optJson = (name) => (args.opt(name, null) && existsSync(args.opt(name)) ? readJson(args.opt(name)) : null);
const tl = optJson("timeline"), plan = optJson("plan"), rp = optJson("retention"), ov = optJson("overlays"), wd = optJson("words");
if (tl && tl.segments) for (const s of tl.segments.slice(1)) changes.add(Number(s.out_start));
if (Array.isArray(plan)) for (const c of plan) { changes.add(Number(c.start)); changes.add(Number(c.end)); }
if (rp) {
  ctx.hookEnd = Number(rp.hook?.end ?? 3); ctx.textAt = rp.hook?.text_on_screen_at ?? null;
  ctx.rehooks = [ctx.hookEnd, ...(rp.rehooks || []).map((x) => Number(x.at)), ...(rp.payoff?.at !== undefined ? [Number(rp.payoff.at)] : [])].filter(Number.isFinite).sort((a, b) => a - b);
  ctx.effects = (rp.effects || []).map((e) => ({ type: e.type, at: Number(e.at) })).filter((e) => Number.isFinite(e.at));
  for (const e of ctx.effects) if (["punch-in", "shake", "speed-ramp", "transition", "zoom"].includes(e.type)) changes.add(e.at);
}
if (ov && Array.isArray(ov.cards)) ctx.cards = ov.cards.map((c) => ({ type: c.type, at: Number(c.at), end: Number(c.at) + Number(c.dur ?? 2.4) }));
const cs = [...changes].filter(Number.isFinite).sort((a, b) => a - b);
const lastBefore = (arr, t) => { let r = null; for (const x of arr) if (x <= t + 1e-9) r = x; return r; };
const words = wd ? (Array.isArray(wd) ? wd : wd.words || []).map((w) => ({ t: String(w.raw ?? w.text ?? w.word ?? "").trim(), s: Number(w.start), e: Number(w.end) })).filter((w) => w.t && Number.isFinite(w.s)) : [];
const maxGap = args.num("max-gap", 4), rehookMax = args.num("rehook-max", 12);
const haveEdit = Boolean(tl || plan || rp || ov || words.length);

const described = worst.map((d) => {
  const t = d.at + WIN / 2; // viewers leave somewhere inside the steepest window: judge the hold at its middle
  const lc = cs.length ? lastBefore(cs, t) : null, gap = lc === null ? (cs.length ? t : null) : t - lc;
  const lr = ctx.rehooks.length ? lastBefore(ctx.rehooks, t) : null, rgap = ctx.rehooks.length ? t - (lr ?? 0) : null;
  const near = words.filter((w) => w.s >= t - 1 && w.s <= t + 0.6).map((w) => w.t).join(" ");
  let pause = null;
  for (let i = 0; i + 1 < words.length; i++) if (words[i + 1].s - words[i].e >= 0.45 && words[i].e >= t - 1.5 && words[i].e <= t + 0.5) pause = round(words[i + 1].s - words[i].e, 2);
  const reasons = [];
  if (haveEdit) {
    if (t < 3) reasons.push(`inside the hook (first 3 s)${ctx.textAt !== null ? `; hook text declared at ${ctx.textAt} s` : "; no hook text time on record"}${cs.length && cs[0] > 2.5 ? `; first visual change only at ${round(cs[0], 1)} s` : ""}`);
    if (gap !== null && gap > maxGap) reasons.push(`no visual change for ${round(gap, 1)} s before the drop (the edit was built to ${maxGap} s)`);
    if (rgap !== null && rgap > rehookMax) reasons.push(`no re-hook or payoff for ${round(rgap, 1)} s (the edit was built to ${rehookMax} s)`);
    if (pause !== null) reasons.push(`a ${pause} s pause in the speech just before`);
    const card = ctx.cards.find((c) => t >= c.at - 0.2 && t <= c.end + 0.2), eff = ctx.effects.find((e) => Math.abs(e.at - t) <= 0.6);
    if (card) reasons.push(`a ${card.type} card was on screen (declared)`);
    if (eff) reasons.push(`a ${eff.type} effect at ${eff.at} s (declared)`);
    if (!reasons.length) reasons.push("no structural cause on record: look at what was said and shown at this moment");
  }
  return { at_s: round(t, 1), from_s: round(d.start, 1), to_s: round(d.end, 1), loss_pts: d.total_loss, steepest_1s_pts: round(d.peak_loss, 1), retention_before_pct: rel(d.start), retention_after_pct: rel(d.end),
    said_near: near || null, gap_since_change_s: gap === null ? null : round(gap, 2), gap_since_rehook_s: rgap === null ? null : round(rgap, 2), possible_reasons: reasons };
});

const result = {
  title: args.opt("title", file), date: new Date().toISOString().slice(0, 10), duration_s: round(duration, 1), points: pts.length,
  retention_at_1s_pct: rel(1), retention_at_3s_pct: rel(3), retention_at_half_pct: rel(duration / 2), retention_at_end_pct: rel(duration),
  drops: described, replay_bumps_s: bumps,
  edit_context: haveEdit ? { first_visual_change_s: cs.length ? round(cs[0], 2) : null, visual_changes: cs.length, rehooks: ctx.rehooks.length, thresholds_used: { max_gap: maxGap, rehook_max: rehookMax } } : "no edit files given: drops are located but not explained",
  ...(sparse ? { sampling_note: `The points are about ${WIN} s apart, so drops are measured over ${WIN} s windows instead of ${WIN_ASKED} s: a drop is located only to within about ${WIN} s.` } : {}),
  caveat: "A drop that lines up with an edit feature is a coincidence in one reel, not a cause. Several reels are needed (--calibrate). Retention read from a screenshot is approximate.",
};

// ---- output ----
const md = [
  `### ${result.title} (${result.date})`,
  `- Retention (relative to the start): ${result.retention_at_1s_pct}% at 1 s, ${result.retention_at_3s_pct}% at 3 s, ${result.retention_at_half_pct}% at the halfway point, ${result.retention_at_end_pct}% at the end (${result.duration_s} s).`,
  ...(described.length ? described.map((d) => `- Drop of ${d.loss_pts} points at ${d.at_s} s (${d.from_s} to ${d.to_s} s)${d.said_near ? `, around "${d.said_near}"` : ""}. Possible reasons: ${d.possible_reasons.join("; ") || "no edit files given"}.`) : [`- No drop of ${MIN}+ points within ${WIN} s: a steady curve.`]),
  ...(bumps.length ? [`- Re-watch bumps (the curve rises) near ${bumps.join(", ")} s: something there was worth a second look.`] : []),
  `- Read as coincidences, not causes. Use the pattern across reels before changing a rule.`,
].join("\n");

if (args.opt("append", null)) {
  const f = args.opt("append");
  ensureParent(f);
  const head = existsSync(f) ? "" : "# Learnings from posted reels\n\nWritten by `retention-curve.mjs`. Each entry is what a retention curve showed against what the edit was doing. Patterns across several reels matter; one reel is an anecdote.\n\n";
  appendFileSync(f, `${head}${md}\n\n`);
}
if (args.opt("record", null)) {
  const f = args.opt("record");
  ensureParent(f);
  const rec = existsSync(f) ? readJson(f) : { reels: [] };
  (rec.reels ??= []).push({ title: result.title, date: result.date, duration_s: result.duration_s, retention_at_3s_pct: result.retention_at_3s_pct, retention_at_end_pct: result.retention_at_end_pct, drops: described.map(({ at_s, loss_pts, gap_since_change_s, gap_since_rehook_s }) => ({ at_s, loss_pts, gap_since_change_s, gap_since_rehook_s })) });
  writeFileSync(f, JSON.stringify(rec, null, 2));
}
if (args.has("json")) console.log(JSON.stringify(result, null, 2));
else console.log(md + `\n\n${result.caveat}`);
