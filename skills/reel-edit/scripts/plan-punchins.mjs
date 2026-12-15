#!/usr/bin/env node
// Emphasis-driven punch-ins: a slow push on the speaker lands on the words the captions already emphasise, so the motion
// follows the meaning instead of a timer. Plans a few, respects the motion budget, keeps clear of cuts and cutaways, and writes
// both the effect list for the retention plan and a GSAP snippet for the A-roll element in video-series/index.html.
//
// Usage: node <SKILL_DIR>/scripts/plan-punchins.mjs --spec behind-the-scenes/stage3/captions_spec.json
//          [--plan behind-the-scenes/stage2/broll_plan.json]            cutaways: [{ start, end }] (no punch-in is placed over one)
//          [--timeline behind-the-scenes/stage1/aroll_clean.timeline.json]   A-roll joins (a cut already changes the picture: keep 0.5 s clear)
//          [--selector "#aroll-zoom"] [--scale 1.06] [--hold 1.6]  the WRAPPER element to scale, peak scale (1.03 to 1.10), seconds held
//                                                            HyperFrames rejects tweens on a timed <video>: put the A-roll video inside a plain
//                                                            <div id="aroll-zoom" style="position:absolute;inset:0"> and tween the div
//          [--budget 2] [--spacing 3.5]                     most punch-ins per 10 s (default 2), minimum seconds between two
//          [--out behind-the-scenes/stage2/punchins]                     writes <out>.json and <out>.gsap.js
// Emphasis comes from the *starred* words in the captions spec's chunks (the same marks build-captions.mjs uses), at each
// word's spoken onset from the words file the spec names. If there are no starred words, nothing is planned: add emphasis first.
// The scale stays inside the rules' punch-in range (default 105 to 110%). A punch-in is a motion effect for the budget in
// references/retention.md: copy the "effects" into retention_plan.json. Cross-platform: Node only.
import { existsSync, writeFileSync } from "node:fs";
import { parseArgs, die, readJson, round, ensureParent } from "./lib/common.mjs";
import { paths } from "./lib/layout.mjs";
const P = paths();

const args = parseArgs(process.argv.slice(2));
const specFile = args.opt("spec", null);
if (!specFile) die("Usage: node plan-punchins.mjs --spec <captions_spec.json> [--plan broll_plan.json] [--timeline t.json] [--selector '#aroll'] [--scale 1.06] [--hold 1.6] [--budget 2] [--spacing 3.5] [--out base]");
if (!existsSync(specFile)) die(`Not found: ${specFile}`);
const spec = readJson(specFile);
const scale = args.num("scale", 1.06);
if (!(scale >= 1.03 && scale <= 1.1)) die("--scale must be between 1.03 and 1.10 (the rules keep punch-ins at or under 110%).");
const hold = args.num("hold", 1.6), budget = args.num("budget", 2), spacing = args.num("spacing", 3.5);
const selector = args.opt("selector", "#aroll-zoom");
const out = args.opt("out", `${P.work}/stage2/punchins`);

// ---- the words and which of them are emphasised (the same chunk syntax as build-captions.mjs) ----
if (!spec.words || !existsSync(spec.words)) die(`The spec's words file was not found: ${spec.words}`);
const raw = readJson(spec.words);
const words = (Array.isArray(raw) ? raw : raw.words || []).map((w) => ({ t: String(w.raw ?? w.text ?? w.word ?? "").trim(), s: Number(w.start), e: Number(w.end) })).filter((w) => w.t);
const lines = Array.isArray(spec.chunks) ? spec.chunks : String(spec.chunks || "").split(/\r?\n/);
const emphasised = [];
let idx = 0;
for (const line of lines) for (const chunk of line.split("|")) {
  const c = chunk.trim();
  if (!c) continue;
  let em = false;
  for (let tk of c.replace(/^!/, "").split(/\s+/)) {
    if (tk.startsWith("*")) { em = true; tk = tk.slice(1); }
    const isEm = em;
    if (tk.endsWith("*")) { em = false; tk = tk.slice(0, -1); }
    if (!tk) continue;
    if (isEm && words[idx]) emphasised.push({ idx, word: words[idx].t, at: words[idx].s });
    idx++;
  }
}
if (!emphasised.length) { console.log("No starred (*emphasised*) words in the captions spec: nothing to plan. Add emphasis to the chunks first."); process.exit(0); }
// of a run of neighbouring emphasised words, only the first one pushes
const heads = emphasised.filter((e, i) => !(i > 0 && emphasised[i - 1].idx === e.idx - 1));

// ---- what must stay clear: cutaways and cuts ----
const cutaways = existsSync(args.opt("plan", "")) ? readJson(args.opt("plan")).map((c) => [Number(c.start), Number(c.end)]) : [];
const joins = existsSync(args.opt("timeline", "")) ? (readJson(args.opt("timeline")).segments || []).slice(1).map((s) => Number(s.out_start)) : [];
const nextBlock = (t) => Math.min(...[...cutaways.map((c) => c[0]), ...joins].filter((x) => x > t + 0.2), Infinity);
const skipped = [];
const chosen = [];
for (const e of heads) {
  const why = [];
  if (e.at < 0.6) why.push("too close to the start");
  if (cutaways.some(([a, b]) => e.at >= a - 0.1 && e.at <= b)) why.push("over a cutaway");
  if (joins.some((j) => Math.abs(j - e.at) < 0.5)) why.push("within 0.5 s of a cut");
  if (chosen.some((c) => Math.abs(c.at - e.at) < spacing)) why.push(`within ${spacing} s of another punch-in`);
  if (chosen.filter((c) => c.at > e.at - 10 && c.at <= e.at).length >= budget) why.push(`over the budget of ${budget} per 10 s`);
  if (why.length) skipped.push({ at: round(e.at, 2), word: e.word, reason: why.join("; ") }); else chosen.push(e);
}
const effects = chosen.map((e) => ({ type: "punch-in", at: round(e.at, 2), word: e.word }));
// the push starts 20 ms before the word and eases back at the hold's end, or just before the next cut or cutaway
const gsap = chosen.map((e) => {
  const end = Math.min(e.at + hold, nextBlock(e.at) - 0.05);
  const back = Math.max(e.at + 0.4, end);
  return `      tl.fromTo("${selector}", { scale: 1 }, { scale: ${scale}, duration: 0.18, ease: "power2.out", immediateRender: false }, ${round(e.at - 0.02)});\n      tl.to("${selector}", { scale: 1, duration: 0.3, ease: "power2.inOut" }, ${round(back)});`;
});
ensureParent(out + ".x");
// a baseline set keeps the wrapper at scale 1 from time 0 (the linter wants every animated property to have a starting state)
const baseline = `      tl.set("${selector}", { scale: 1, transformOrigin: "50% 40%" }, 0);`;
writeFileSync(out + ".json", JSON.stringify({ scale, hold, selector, effects, skipped, note: "Copy `effects` into retention_plan.json so qc.mjs counts them against the motion budget." }, null, 2));
writeFileSync(out + ".gsap.js", `// punch-ins planned by plan-punchins.mjs: paste inside the timeline script of studio/index.html.\n// The target must be a plain wrapper <div id="${selector.replace(/^#/, "")}" style="position:absolute;inset:0"> around the A-roll <video>: HyperFrames rejects tweens on a timed media element.\n${baseline}\n${gsap.join("\n")}\n`);
console.log(`wrote ${out}.json and ${out}.gsap.js: ${effects.length} punch-in(s) of ${Math.round(scale * 100)}% from ${emphasised.length} emphasised word(s) (${heads.length} separate), ${skipped.length} skipped`);
for (const e of effects) console.log(`  ${String(e.at).padStart(6)} s  on "${e.word}"`);
for (const s of skipped) console.log(`  skipped "${s.word}" at ${s.at} s: ${s.reason}`);
