#!/usr/bin/env node
// Propose sound effects for the moments a viewer SEES: a card landing, a stamp, a speed ramp, a photo. Follows references/sfx.md:
// few not many, the same job gets the same sound, never long under speech, and only the kinds the project's pack names. It
// writes a PROPOSAL; nothing goes into the mix until the person has said yes to each effect.
//
// Usage: node <SKILL_DIR>/scripts/plan-sfx.mjs --overlays behind-the-scenes/stage3/overlays_spec.json [--retention behind-the-scenes/stage2/retention_plan.json]
//          [--timeline behind-the-scenes/stage2/montage.timeline.json]   photos in a montage get a shutter (if the pack allows it)
//          [--words behind-the-scenes/stage1/aroll_clean.words.json]     keeps effects out from under speech
//          [--sfx-dir sfx] [--pack my-style/pack.json] [--duration 47.8]
//          [--max N]                                         at most N effects (default: one per 8 s of film)
//          [--spacing 1.5]                                   minimum seconds between two effects
//          [--out behind-the-scenes/stage3/sfx_plan.proposed.json]
// Sounds (see --list): ui pop, click, button, typing, paper, money, sticker, idea, chime, answer, confirm, camera, swipe, whoosh, hit,
// riser. Each card type has a default (a stat pops, a price rings a till, a rating chimes, a location stamp clicks a shutter, a
// timestamp types, a step clicks, a list item rustles paper, a product tag sticks, a before/after swipes, a chapter title risers);
// the retention plan's send_moment gets the light-bulb ting. A card can choose its own with "sfx": "<class>", or "sfx": "none".
// When the pack's sfx_tags or the sfx folder lacks a sound, a plainer one is used and the reason is written next to it.
// The output is the list mix-audio.mjs / mix-music.mjs take with --sfx: [{ "file", "at", "gain_db", "why" }]. Files come from
// <library>/sound-effects/manifest.json (run index-sfx.mjs first). You cannot hear them: have the person audition (index-sfx.mjs --audition).
// Cross-platform: Node only.
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs, die, readJson, round, ensureParent } from "./lib/common.mjs";
import { paths } from "./lib/layout.mjs";
const P = paths();

const args = parseArgs(process.argv.slice(2), ["list"]);
const LIST = args.has("list");
const sfxDir = args.opt("sfx-dir", P.sfx);
const mf = join(sfxDir, "manifest.json");
if (!LIST && !existsSync(mf)) die(`No ${mf}. Run: node <SKILL_DIR>/scripts/index-sfx.mjs ${sfxDir}`);
const sounds = LIST ? [] : readJson(mf).sounds || [];
const optJson = (n) => (args.opt(n, null) ? (existsSync(args.opt(n)) ? readJson(args.opt(n)) : die(`Not found: ${args.opt(n)}`)) : null);
const ov = optJson("overlays"), rp = optJson("retention"), tl = optJson("timeline");
const pack = args.opt("pack", null) ? optJson("pack") : existsSync(P.packJson) ? readJson(P.packJson) : null;
if (!LIST && !ov && !rp && !tl) die("Give at least one of --overlays, --retention, --timeline.");
const duration = args.opt("duration", null) !== null ? args.num("duration") : ov?.duration ?? tl?.total_s ?? null;
if (!LIST && !duration) die("Give --duration (the film length), or an overlays spec or timeline that has it.");

// the classes of effect: which manifest kind, which pack tags allow it, how loud, which files to prefer (the same job gets the same
// sound), and what to fall back to when the pack or the sfx folder does not have it. Any card can name its own class with "sfx".
const CLASSES = {
  ui: { kind: "ui", tags: ["tick", "pop"], gain: -14, prefer: ["pop.wav", "ui_pluck.wav", "ui_select.wav"] },
  click: { kind: "ui", tags: ["click"], gain: -14, prefer: ["mouse_click.wav", "ui_click.wav"], fallback: ["ui"] },
  button: { kind: "ui", tags: ["click", "tick"], gain: -15, prefer: ["soft_button.wav", "ui_select.wav"], fallback: ["ui"] },
  key: { kind: "typing", tags: ["typing"], gain: -15, prefer: ["key_click.wav"], fallback: ["typing", "click", "ui"] },
  typing: { kind: "typing", tags: ["typing"], gain: -16, prefer: ["keyboard_typing.wav"], fallback: ["click", "ui"] },
  paper: { kind: "paper", tags: ["paper"], gain: -15, prefer: ["paper_rustle.wav"], fallback: ["button", "ui"] },
  money: { kind: "money", tags: ["money"], gain: -13, prefer: ["cash_register.wav"], fallback: ["confirm"] },
  sticker: { kind: "sticker", tags: ["sticker"], gain: -14, prefer: ["sticker_paste.wav"], fallback: ["ui"] },
  idea: { kind: "idea", tags: ["idea"], gain: -13, prefer: ["idea_ding.wav"], fallback: ["confirm"] },
  chime: { kind: "confirm", tags: ["chime", "ding"], gain: -13, prefer: ["correct_chime.wav", "confirm_1.wav"], fallback: ["confirm"] },
  answer: { kind: "confirm", tags: ["chime", "ding"], gain: -13, prefer: ["answer_right.wav", "confirm_2.wav"], fallback: ["confirm"] },
  confirm: { kind: "confirm", tags: ["ding"], gain: -12, prefer: ["confirm_1.wav", "ding.wav"] },
  camera: { kind: "camera", tags: ["shutter"], gain: -10, prefer: ["shutter_single.wav", "shutter.wav"] },
  swipe: { kind: "whoosh", tags: ["swipe", "whoosh"], gain: -17, prefer: ["swipe_wind.wav", "whoosh_short.wav"], fallback: ["whoosh"] },
  whoosh: { kind: "whoosh", tags: ["whoosh"], gain: -16, prefer: ["whoosh_fast.wav", "sweep_up.wav"] },
  hit: { kind: "hit", tags: ["hit"], gain: -12, prefer: ["hit_light.wav", "hit_plate.wav"] },
  riser: { kind: "riser", tags: ["riser"], gain: -16, prefer: ["riser.wav"] },
};
if (args.has("list")) { console.log(JSON.stringify(CLASSES, null, 1)); process.exit(0); }
// card type -> [class, priority]. Priority decides who survives when there are more moments than the film can carry.
const CARD = { stat: ["ui", 5], price: ["money", 5], rating: ["chime", 5], "location-stamp": ["camera", 5], timestamp: ["typing", 4], step: ["click", 4], "list-item": ["paper", 4], "product-tag": ["sticker", 4], "chapter-title": ["riser", 3], "before-after": ["swipe", 3], "lower-third": ["whoosh", 1] };
const EFFECT = { "speed-ramp": ["whoosh", 4], transition: ["whoosh", 3], "punch-in": ["whoosh", 2], shake: ["hit", 3] };
const fileFor = (cls) => {
  const c = CLASSES[cls], pool = sounds.filter((s) => s.kind === c.kind);
  if (!pool.length) return null;
  for (const name of c.prefer) { const f = pool.find((s) => s.file === name); if (f) return f; }
  return [...pool].sort((a, b) => a.duration_s - b.duration_s)[0];
};
const allowed = (cls) => !pack || !Array.isArray(pack.sfx_tags) || CLASSES[cls].tags.some((t) => pack.sfx_tags.includes(t));
// the first class in [wanted, its fallbacks...] that the pack allows and the sfx folder can supply
const resolve = (cls) => {
  const seen = new Set(), queue = [cls];
  while (queue.length) { const c = queue.shift(); if (seen.has(c)) continue; seen.add(c); if (allowed(c) && fileFor(c)) return c; queue.push(...(CLASSES[c].fallback || [])); }
  return null;
};

// ---- the moments ----
const events = [];
// a riser is a build-up: it ends where the card lands, so it starts one riser-length earlier
const LEAD = new Set(["riser"]);
for (const c of ov?.cards || []) {
  if (c.sfx === "none") continue;
  if (c.sfx !== undefined && !CLASSES[c.sfx]) die(`Unknown sfx class '${c.sfx}' on the ${c.type} card at ${c.at} s. Choose: ${Object.keys(CLASSES).join(", ")}, or none.`);
  const m = CARD[c.type] || (c.sfx ? [c.sfx, 3] : null);
  if (m) events.push({ at: Number(c.at), cls: c.sfx || m[0], pri: m[1], why: `a ${c.type} card appears${c.value ? ` ("${c.value}")` : c.title ? ` ("${c.title}")` : ""}${c.sfx ? `; you asked for the ${c.sfx} sound` : ""}` });
}
if (rp?.send_moment && Number.isFinite(Number(rp.send_moment.at))) events.push({ at: Number(rp.send_moment.at), cls: "idea", pri: 4, why: `the send-this moment${rp.send_moment.line ? ` ("${rp.send_moment.line}")` : ""}` });
for (const e of rp?.effects || []) { const m = EFFECT[e.type]; if (m) events.push({ at: Number(e.at), cls: m[0], pri: m[1], why: `a ${e.type} on screen` }); }
for (const s of tl?.segments || []) if (s.kind === "image") events.push({ at: Number(s.out_start), cls: "camera", pri: 4, why: "a photo appears as a cutaway" });
const skipped = [];
let pool = events.filter((e) => Number.isFinite(e.at) && e.at >= 0 && e.at < duration);
pool = pool.filter((e) => {
  const got = resolve(e.cls);
  if (!got) { skipped.push({ at: e.at, why: e.why, reason: !allowed(e.cls) ? `the pack does not use ${CLASSES[e.cls].tags.join("/")} sounds (and no fallback fits)` : `no ${CLASSES[e.cls].kind} file in ${sfxDir}/manifest.json` }); return false; }
  if (got !== e.cls) { e.why += `; the ${e.cls} sound is not available here, so the ${got} one is used`; e.cls = got; }
  return true;
});

// ---- keep them out from under speech ----
const wd = optJson("words");
const speech = wd ? (Array.isArray(wd) ? wd : wd.words || []).map((w) => [Number(w.start), Number(w.end)]).filter((r) => r.every(Number.isFinite)) : [];
if (!speech.length) console.warn("note: no --words given, so nothing was checked against speech. Pass the cleaned words file before approving these.");
// does any part of [a, b] sit inside a spoken word (a 0.15 s margin each side is forgiven)?
const overlapsSpeech = (a, b) => speech.some(([s, e]) => a < e - 0.15 && b > s + 0.15);
pool = pool.filter((e) => {
  const f = fileFor(e.cls);
  e.start = LEAD.has(e.cls) ? Math.max(0, e.at - f.duration_s) : e.at;
  e.end = e.start + f.duration_s;
  if (speech.length && overlapsSpeech(e.start, e.end) && f.duration_s > 0.3) { skipped.push({ at: e.at, why: e.why, reason: `would play under speech (${round(e.start, 2)} to ${round(e.end, 2)} s, ${f.duration_s} s long; over 0.3 s)` }); return false; }
  e.quiet = speech.length && overlapsSpeech(e.start, e.end);
  return true;
});

// ---- restraint: priority first, minimum spacing, a cap ----
const max = args.opt("max", null) !== null ? args.num("max") : Math.max(1, Math.floor(duration / 8));
const spacing = args.num("spacing", 1.5);
const chosen = [];
for (const e of [...pool].sort((a, b) => b.pri - a.pri || a.at - b.at)) {
  if (chosen.length >= max) { skipped.push({ at: e.at, why: e.why, reason: `over the limit of ${max} effects for a ${round(duration, 0)} s film` }); continue; }
  if (chosen.some((c) => Math.abs(c.at - e.at) < spacing)) { skipped.push({ at: e.at, why: e.why, reason: `within ${spacing} s of a stronger effect` }); continue; }
  chosen.push(e);
}
chosen.sort((a, b) => a.at - b.at);
const effects = chosen.map((e) => { const f = fileFor(e.cls), c = CLASSES[e.cls]; return { file: `${sfxDir}/${f.file}`.split("\\").join("/"), at: round(e.start, 2), gain_db: c.gain + (e.quiet ? -6 : 0), why: e.why + (e.start !== e.at ? `; builds up to the card at ${round(e.at, 2)} s` : "") + (e.quiet ? "; under speech, so quieter" : "") }; });
const out = args.opt("out", `${P.work}/stage3/sfx_plan.proposed.json`);
ensureParent(out);
const plan = { note: "A PROPOSAL. Show it to the person and keep only the effects they approve (see references/sfx.md). Sound is measured, never heard: have them audition with index-sfx.mjs --audition.", effects, skipped };
writeFileSync(out, JSON.stringify(plan, null, 2));
console.log(`wrote ${out}: ${effects.length} effect(s) proposed for a ${round(duration, 1)} s film (limit ${max}), ${skipped.length} considered and skipped`);
for (const e of effects) console.log(`  ${String(e.at).padStart(6)} s  ${e.file}  ${e.gain_db} dB  ${e.why}`);
for (const s of skipped) console.log(`  skipped at ${round(s.at, 2)} s: ${s.why}: ${s.reason}`);
