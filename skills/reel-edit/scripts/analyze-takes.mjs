#!/usr/bin/env node
// Stage 1 analysis: measure the audio of each take and propose cut candidates. Replaces the throwaway
// "level envelope" scripts. It only measures and proposes: the editor (you) decides what to cut.
//
// Usage: node <SKILL_DIR>/scripts/analyze-takes.mjs raw [--words behind-the-scenes/stage1] [--out behind-the-scenes/stage1/takes.json]
//          [--min-pause 0.2] [--pad 0.06]
//   raw             a folder or file(s) of A-roll takes
//   --words DIR     optional: a folder holding <take basename>.words.json (or .json) from the transcriber, so
//                   pauses, fillers and repeated lines are reported with the words around them.
//                   Accepted shapes: [{word|text, start, end}], {words:[...]}, {segments:[{words:[...]}]}
//   --min-pause S   pauses longer than this are cut candidates (default 0.2 s)
//   --pad S         silence kept either side of speech at a cut (default 0.06 s)
//   --lang en|es|fr|de|hi   which hesitation sounds count as fillers (default en). Only sounds like "um" and "äh", never real words
//                   ("so", "este", "also" are words in some language), so nothing meaningful is proposed for removal.
//   --filler a,b,c  add your own fillers (the speaker's tics) to the list: use it for words you have heard them overuse
//   --levels A-B    inspect instead of analyse: print the level (dB, every 30 ms) of the FIRST file between A and B seconds,
//                   with the noise floor and speech threshold, to check a cut point by eye. Example: --levels 14.3-16.2
//
// Per take it reports: speech regions from a 10 ms level envelope (adaptive noise floor), pauses with exact
// cut-in/cut-out times that sit in quiet frames, filler words, sentences, and which sentences repeat across
// (or inside) takes. Cross-platform: Node + ffmpeg only.
import { existsSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { parseArgs, die, walkMedia, decodeMono, readJson, round, fwd, ensureParent, IMAGE_EXT } from "./lib/common.mjs";

const args = parseArgs(process.argv.slice(2));
if (args.pos.length === 0) die("Usage: node analyze-takes.mjs <raw folder|file> [...] [--words dir] [--out file] [--min-pause 0.2] [--pad 0.06]");
const minPause = args.num("min-pause", 0.2);
const pad = args.num("pad", 0.06);
const wordsDir = args.opt("words", null);
const SR = 16000, FR = 160, FPS = SR / FR; // 10 ms frames

function envelopeDb(x) {
  const n = Math.floor(x.length / FR);
  const db = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = i * FR; j < (i + 1) * FR; j++) s += x[j] * x[j];
    db[i] = 10 * Math.log10(s / FR + 1e-12);
  }
  return db;
}
const pct = (arr, p) => { const a = Array.from(arr).sort((u, v) => u - v); return a[Math.min(a.length - 1, Math.floor(p * a.length))]; };

function speechRegions(db) {
  const floor = pct(db, 0.05), top = pct(db, 0.95);
  const thr = Math.max(floor + 8, top - 28);
  const voiced = Array.from(db, (v) => v > thr);
  // close gaps shorter than 120 ms (consonant closures, breaths) and drop blips shorter than 60 ms
  const regions = [];
  let i = 0;
  while (i < voiced.length) {
    if (!voiced[i]) { i++; continue; }
    let j = i;
    while (j < voiced.length && voiced[j]) j++;
    regions.push([i, j]); i = j;
  }
  const merged = [];
  for (const r of regions) {
    const last = merged[merged.length - 1];
    if (last && r[0] - last[1] < 0.12 * FPS) last[1] = r[1]; else merged.push([...r]);
  }
  // hysteresis: soft consonants (f, s, h, trailing breaths) start below the main threshold, so grow each edge
  // outward (at most 100 ms) while the level is still clearly above the noise floor
  const low = floor + 5, maxGrow = Math.round(0.1 * FPS);
  for (const r of merged) {
    let g = 0; while (g < maxGrow && r[0] > 0 && db[r[0] - 1] > low) { r[0]--; g++; }
    g = 0; while (g < maxGrow && r[1] < db.length && db[r[1]] > low) { r[1]++; g++; }
  }
  return { thr: round(thr, 1), floor: round(floor, 1), regions: merged.filter((r) => r[1] - r[0] >= 0.06 * FPS).map(([a, b]) => ({ start: a / FPS, end: b / FPS })) };
}

function loadWords(file) {
  if (!wordsDir) return null;
  const stem = basename(file, extname(file));
  for (const name of [`${stem}.words.json`, `${stem}.json`, `${stem}.transcript.json`]) {
    const p = join(wordsDir, name);
    if (!existsSync(p)) continue;
    const j = readJson(p);
    const list = Array.isArray(j) ? j : j.words ? j.words : j.segments ? j.segments.flatMap((s) => s.words || []) : [];
    return list.map((w) => ({ t: String(w.word ?? w.text ?? w.raw ?? "").trim(), s: Number(w.start), e: Number(w.end) })).filter((w) => w.t && Number.isFinite(w.s));
  }
  return null;
}

// hesitation sounds per language (romanised for Hindi). Sounds only: a word that means something is never listed here.
const HESITATION = {
  en: ["um", "umm", "uh", "uhh", "er", "erm", "ah", "ahh", "hmm", "mm", "mmm"],
  es: ["eh", "ehh", "em", "emm", "mm", "mmm", "hmm"],
  fr: ["euh", "heu", "hum", "hmm", "mm"],
  de: ["äh", "ähm", "öhm", "hm", "hmm", "mm"],
  hi: ["umm", "um", "hmm", "uh", "aa", "aaa", "mm"],
};
const lang = args.opt("lang", "en");
if (!HESITATION[lang]) die(`Unknown --lang '${lang}'. Choose: ${Object.keys(HESITATION).join(", ")}`);
const FILLER = new Set([...HESITATION[lang], ...String(args.opt("filler", "")).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)]);
const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, "").trim();

function sentencesFrom(words) {
  const out = [];
  let cur = [];
  words.forEach((w, i) => {
    cur.push(w);
    const next = words[i + 1];
    const end = /[.?!]$/.test(w.t) || !next || next.s - w.e >= 0.5;
    if (end) { out.push({ start: cur[0].s, end: cur[cur.length - 1].e, text: cur.map((x) => x.t).join(" ") }); cur = []; }
  });
  return out;
}
// Overlap coefficient (shared words / words in the shorter line): a retake is often the same sentence plus
// or minus a clause, which plain Jaccard scores far too low.
const overlap = (a, b) => {
  const A = new Set(norm(a).split(/\s+/)), B = new Set(norm(b).split(/\s+/));
  let inter = 0; for (const x of A) if (B.has(x)) inter++;
  return inter >= 4 ? inter / Math.min(A.size, B.size) : 0;
};

if (args.opt("levels", null)) {
  const [a, b] = String(args.opt("levels")).split("-").map(Number);
  const file = walkMedia(args.pos[0])[0];
  const db = envelopeDb(decodeMono(file, SR));
  const { thr, floor } = speechRegions(db);
  console.log(`${fwd(file)}  noise floor ${floor} dB, speech threshold ${thr} dB`);
  let line = "";
  for (let i = Math.floor(a * FPS); i < Math.min(db.length, Math.floor(b * FPS)); i += 3) line += `${(i / FPS).toFixed(2)}:${db[i].toFixed(0)}${db[i] > thr ? "*" : ""} `;
  console.log(line.trim() + "\n(* = above the speech threshold)");
  process.exit(0);
}
const takes = [];
for (const src of args.pos) {
  const photos = walkMedia(src, IMAGE_EXT).filter((f) => IMAGE_EXT.has(f.slice(f.lastIndexOf(".")).toLowerCase()));
  if (photos.length) console.error(`note: ${photos.length} photo(s) in ${fwd(src)} are not takes and were skipped here (they are used as B-roll stills): ${photos.map(fwd).join(", ")}`);
}
for (const src of args.pos) for (const file of walkMedia(src)) {
  const x = decodeMono(file, SR);
  const dur = x.length / SR;
  const db = envelopeDb(x);
  const { thr, floor, regions } = speechRegions(db);
  const words = loadWords(file);
  const pauses = [];
  const edges = [{ kind: "head", a: 0, b: regions.length ? regions[0].start : dur }];
  for (let k = 0; k + 1 < regions.length; k++) edges.push({ kind: "between", a: regions[k].end, b: regions[k + 1].start });
  if (regions.length) edges.push({ kind: "tail", a: regions[regions.length - 1].end, b: dur });
  for (const e of edges) {
    const len = e.b - e.a;
    if (len <= minPause) continue;
    // keep `pad` of silence beside the speech on each side; the rest is removable
    const cutFrom = e.kind === "head" ? 0 : e.a + pad;
    const cutTo = e.kind === "tail" ? dur : e.b - pad;
    pauses.push({
      kind: e.kind, start: round(e.a), end: round(e.b), duration: round(len, 2),
      removable: cutTo - cutFrom > 0.02, cut_out_of_previous: round(cutFrom), cut_into_next: round(cutTo),
      leaves_s: round(e.kind === "between" ? 2 * pad : pad, 2),
    });
  }
  let fillers = [], sentences = [];
  if (words) {
    fillers = words.filter((w) => FILLER.has(norm(w.t))).map((w) => ({ word: w.t, start: round(w.s), end: round(w.e) }));
    sentences = sentencesFrom(words).map((s) => ({ ...s, start: round(s.start), end: round(s.end) }));
  }
  takes.push({
    file: fwd(file), duration_s: round(dur, 2),
    level: { noise_floor_db: floor, speech_threshold_db: thr },
    speech_regions: regions.map((r) => ({ start: round(r.start), end: round(r.end) })),
    pauses, fillers, sentences,
    speech_s: round(regions.reduce((a, r) => a + r.end - r.start, 0), 2),
  });
}

// Repeated lines: sentences that say (nearly) the same thing in different takes, or twice in one take.
const repeats = [];
const all = takes.flatMap((t, ti) => t.sentences.map((s, si) => ({ ...s, take: ti, idx: si, file: t.file })));
for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
  const a = all[i], b = all[j];
  if (norm(a.text).split(/\s+/).length < 3 || norm(b.text).split(/\s+/).length < 3) continue;
  const sim = overlap(a.text, b.text);
  if (sim >= 0.6) repeats.push({ similarity: round(sim, 2), a: { file: a.file, start: a.start, end: a.end, text: a.text }, b: { file: b.file, start: b.start, end: b.end, text: b.text } });
}

const report = {
  params: { min_pause_s: minPause, pad_s: pad },
  takes,
  repeated_lines: repeats,
  notes: [
    "Pauses are measured from the audio, not the transcript. cut_out_of_previous / cut_into_next already include the pad, so they land in quiet frames.",
    "Check each removable pause against the words: a dip inside a word or a trailing breath is not a pause to cut.",
    "repeated_lines are candidates for 'pick one take': say which you chose and keep the alternative in the plan.",
  ],
};
if (args.opt("out", null)) { ensureParent(args.opt("out")); writeFileSync(args.opt("out"), JSON.stringify(report, null, 1)); console.log(`wrote ${args.opt("out")}: ${takes.length} take(s), ${takes.reduce((a, t) => a + t.pauses.length, 0)} pause(s), ${repeats.length} repeated-line candidate(s)`); }
else console.log(JSON.stringify(report, null, 1));
