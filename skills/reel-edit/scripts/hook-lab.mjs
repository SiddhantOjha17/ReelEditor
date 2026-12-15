#!/usr/bin/env node
// Hook lab: the first seconds decide most of a reel's fate, so make them a choice and not a default.
// Three jobs, all deterministic (Claude makes the editorial call):
//   --suggest   rank the lines in the transcript as cold-open candidates, with the reasons shown
//   --pull      build the COLD-OPEN variant: the chosen line plays first, then the film from the start; writes the new cut list and
//               the new word times (so captions rebuild), and the shift every other time-based file needs
//   --shift-plan  move a B-roll plan, overlay spec, retention plan or SFX plan by that shift
//
// Usage:
//   node <SKILL_DIR>/scripts/hook-lab.mjs --words behind-the-scenes/stage1/aroll_clean.words.json --suggest [--top 6]
//   node <SKILL_DIR>/scripts/hook-lab.mjs --words behind-the-scenes/stage1/aroll_clean.words.json --source behind-the-scenes/stage1/aroll_clean.mp4 \
//          --pull 31.2,35.0 --out behind-the-scenes/stage2/hook_cold [--question "Do you make this mistake?"] [--text-card "3 mistakes that cost runners races"]
//   node <SKILL_DIR>/scripts/hook-lab.mjs --shift-plan behind-the-scenes/stage2/broll_plan.json --kind broll|overlays|retention|sfx --by 3.9 --out behind-the-scenes/stage2/hook_cold.broll_plan.json
//
// --pull start,end   seconds in the cleaned A-roll; snapped OUTWARD to word edges (so no word is clipped) and the ends are kept
//                    sentence-like. The line is repeated later in the film, as in any cold open: do not remove it from the body.
// --out base         writes <base>.segments.json (feed it to cut-aroll.mjs), <base>.words.json, <base>.json (the summary and the
//                    variants: A as recorded, B cold open, C text-first, D question if --question is given)
// --text-card / --question   TEXT YOU SUPPLY: the lab never writes a claim or a number for the speaker. Variant C and D reuse the
//                    same cut as A and add a card at 0.2 s (an overlays_spec card you can paste into build-overlays.mjs).
// A cold open shifts everything after it by the pulled length: rebuild captions from <base>.words.json, shift the other plans with
// --shift-plan, then re-run qc.mjs. Heuristics are cues, not evidence of what will hold viewers: the retention curve is the test.
// Cross-platform: Node only.
import { existsSync, writeFileSync } from "node:fs";
import { parseArgs, die, ensureParent, readJson, round, probeFile } from "./lib/common.mjs";

const args = parseArgs(process.argv.slice(2), ["suggest"]);

// ---- shift a plan file ----
if (args.opt("shift-plan", null)) {
  const f = args.opt("shift-plan"), kind = args.opt("kind", null), by = args.num("by", NaN), out = args.opt("out", null);
  if (!existsSync(f)) die(`Not found: ${f}`);
  if (!["broll", "overlays", "retention", "sfx"].includes(kind)) die("--kind must be broll, overlays, retention or sfx.");
  if (!Number.isFinite(by) || by < 0) die("--by must be the shift in seconds (0 or more).");
  if (!out) die("--out is required (the original file is never overwritten).");
  const p = readJson(f), sh = (x) => (Number.isFinite(Number(x)) ? round(Number(x) + by) : x);
  let res;
  if (kind === "broll") res = p.map((c) => ({ ...c, start: sh(c.start), end: sh(c.end) }));
  else if (kind === "overlays") res = { ...p, duration: sh(p.duration), cards: p.cards.map((c) => ({ ...c, at: sh(c.at) })) };
  else if (kind === "sfx") { const arr = Array.isArray(p) ? p : p.effects || []; const m = arr.map((e) => ({ ...e, at: sh(e.at) })); res = Array.isArray(p) ? m : { ...p, effects: m }; }
  else res = { ...p, hook: p.hook ? { ...p.hook, end: sh(p.hook.end), text_on_screen_at: p.hook.text_on_screen_at === undefined ? undefined : sh(p.hook.text_on_screen_at) } : p.hook, rehooks: (p.rehooks || []).map((x) => ({ ...x, at: sh(x.at) })), payoff: p.payoff ? { ...p.payoff, at: sh(p.payoff.at) } : p.payoff, send_moment: p.send_moment ? { ...p.send_moment, at: sh(p.send_moment.at) } : p.send_moment, effects: (p.effects || []).map((e) => ({ ...e, at: sh(e.at) })) };
  ensureParent(out);
  writeFileSync(out, JSON.stringify(res, null, 2));
  console.log(`wrote ${out}: ${kind} plan shifted by ${by} s`);
  process.exit(0);
}

// ---- words and sentences ----
if (!args.opt("words", null)) die("Usage: hook-lab.mjs --words <words.json> --suggest | --pull S,E --source <aroll.mp4> --out <base> | --shift-plan <file> --kind <k> --by S --out <file>");
if (!existsSync(args.opt("words"))) die(`Not found: ${args.opt("words")}`);
const raw = readJson(args.opt("words"));
const words = (Array.isArray(raw) ? raw : raw.words || []).map((w) => ({ t: String(w.raw ?? w.text ?? w.word ?? "").trim(), s: Number(w.start), e: Number(w.end) })).filter((w) => w.t && Number.isFinite(w.s) && Number.isFinite(w.e));
if (words.length < 5) die("The words file has too few words to work with.");
const filmEnd = words[words.length - 1].e;
const sentences = [];
{ let cur = []; words.forEach((w, i) => { cur.push(w); const nx = words[i + 1]; if (/[.?!]$/.test(w.t) || !nx || nx.s - w.e >= 0.5) { sentences.push({ s: cur[0].s, e: cur[cur.length - 1].e, text: cur.map((x) => x.t).join(" "), n: cur.length }); cur = []; } }); }

// ---- suggest ----
const CUES = /\b(but|never|always|mistake|mistakes|secret|actually|only|nobody|everyone|best|worst|stop|why|how|without|instead|truth|myth|biggest|first|last)\b/i;
const CTA = /\b(subscribe|follow|like and|link in|comment below|see you|thanks for watching|bye)\b/i;
const FILL_ONLY = /^(um+|uh+|er+|ah+|hmm+|so|and|okay|ok|yeah)[.,!?]*$/i;
function score(se, idx) {
  let sc = 0; const why = [];
  if (se.n >= 4 && se.n <= 14) { sc += 1; why.push(`${se.n} words (short enough to land in 2 to 4 s)`); } else if (se.n > 20) { sc -= 1.5; why.push(`${se.n} words: too long for a hook`); } else if (se.n < 4) { sc -= 1; why.push("very short"); }
  if (/\d/.test(se.text) || /\b(one|two|three|four|five|six|seven|eight|nine|ten|twenty|hundred|thousand|million|percent)\b/i.test(se.text)) { sc += 2; why.push("contains a number"); }
  if (/\?/.test(se.text)) { sc += 1.5; why.push("is a question"); }
  const cues = [...new Set((se.text.match(new RegExp(CUES, "gi")) || []).map((c) => c.toLowerCase()))].slice(0, 2);
  if (cues.length) { sc += cues.length; why.push(`cue word${cues.length > 1 ? "s" : ""}: ${cues.join(", ")}`); }
  if (se.s / filmEnd > 0.2) { sc += 1; why.push("comes from later in the film, so it adds a promise the opening does not"); }
  if (/[.?!]$/.test(se.text)) { sc += 0.5; why.push("ends on a clean stop"); }
  if (CTA.test(se.text)) { sc -= 3; why.push("sounds like a call to action"); }
  if (idx === 0) { sc -= 2; why.push("already the opening line"); }
  if (se.text.split(/\s+/).every((w) => FILL_ONLY.test(w))) sc -= 3;
  return { sc, why };
}
if (args.has("suggest")) {
  const ranked = sentences.map((se, i) => ({ ...se, ...score(se, i) })).sort((a, b) => b.sc - a.sc).slice(0, args.num("top", 6));
  console.log(JSON.stringify({
    candidates: ranked.map((c) => ({ start: round(c.s - 0.04), end: round(c.e + 0.08), text: c.text, score: round(c.sc, 1), why: c.why })),
    note: "Cues, not evidence: pick the line that makes a stranger want the rest, and one the speaker can stand behind. The retention curve (retention-curve.mjs) is the real test.",
  }, null, 2));
  process.exit(0);
}

// ---- pull: build the cold-open variant ----
const pull = args.opt("pull", null), source = args.opt("source", null), base = args.opt("out", null);
if (!pull || !source || !base) die("--pull S,E needs --source <aroll.mp4> and --out <base>. (Or use --suggest, or --shift-plan.)");
if (!existsSync(source)) die(`Not found: ${source}`);
const [ps, pe] = pull.split(",").map(Number);
if (!(Number.isFinite(ps) && Number.isFinite(pe) && pe > ps)) die("--pull must be START,END in seconds, END after START.");
// snap outward to word edges: the first word whose end is after ps, the last word whose start is before pe
const inRange = words.filter((w) => w.e > ps && w.s < pe);
if (inRange.length < 2) die(`No words found between ${ps} and ${pe} s.`);
const a = Math.max(0, inRange[0].s - 0.04), b = Math.min(filmEnd + 0.3, inRange[inRange.length - 1].e + 0.08);
const len = b - a;
if (len < 1.2 || len > 6) die(`The pulled line is ${round(len, 1)} s. A cold open works at 1.2 to 6 s: choose a shorter or longer line.`);
const dur = probeFile(source).duration_s;
const segments = [{ file: source.split("\\").join("/"), start: round(a), end: round(b) }, { file: source.split("\\").join("/"), start: 0, end: round(dur) }];
const shifted = [
  ...inRange.map((w) => ({ text: w.t, start: round(w.s - a), end: round(w.e - a) })),
  ...words.map((w) => ({ text: w.t, start: round(w.s + len), end: round(w.e + len) })),
];
ensureParent(base + ".x");
writeFileSync(base + ".segments.json", JSON.stringify(segments, null, 2));
writeFileSync(base + ".words.json", JSON.stringify(shifted, null, 2));
const asRecorded = { id: "A-as-recorded", description: "the cut as it stands", shift_s: 0, hook_line: sentences[0] ? sentences[0].text : null };
const variants = [
  asRecorded,
  { id: "B-cold-open", description: `"${inRange.map((w) => w.t).join(" ")}" plays first (${round(len, 2)} s), then the film from the start`, shift_s: round(len), segments: base + ".segments.json", words: base + ".words.json", next: ["node <SKILL_DIR>/scripts/cut-aroll.mjs " + base + ".segments.json " + base + ".mp4", "rebuild captions from " + base + ".words.json", "node <SKILL_DIR>/scripts/hook-lab.mjs --shift-plan <plan> --kind broll|overlays|retention|sfx --by " + round(len) + " --out <shifted plan>", "re-run qc.mjs with the shifted plans"] },
];
if (args.opt("text-card", null)) variants.push({ id: "C-text-first", description: "the cut as recorded, with the hook as text from 0.2 s", shift_s: 0, card: { type: "chapter-title", at: 0.2, dur: 2.2, title: args.opt("text-card"), anchor: "center" }, note: "paste the card into overlays_spec.json; the text is yours, not generated" });
if (args.opt("question", null)) variants.push({ id: "D-question", description: "the cut as recorded, opening on a question card", shift_s: 0, card: { type: "chapter-title", at: 0.2, dur: 2.2, title: args.opt("question"), anchor: "center" }, note: "only use a question the speaker answers in the film" });
writeFileSync(base + ".json", JSON.stringify({ pulled: { start: round(a), end: round(b), seconds: round(len), text: inRange.map((w) => w.t).join(" ") }, source, variants }, null, 2));
console.log(`wrote ${base}.segments.json, ${base}.words.json, ${base}.json: cold open of ${round(len, 2)} s ("${inRange.map((w) => w.t).join(" ")}"); everything after shifts by ${round(len)} s`);
console.log(`next: node <SKILL_DIR>/scripts/cut-aroll.mjs ${base}.segments.json ${base}.mp4  (then rebuild captions from ${base}.words.json and shift the other plans with --shift-plan)`);
