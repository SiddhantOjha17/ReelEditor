#!/usr/bin/env node
// Build the HyperFrames captions composition from word times, hand-written chunks and a style.
// Replaces ad-hoc generator scripts: every creator's look is a STYLE (a preset or a JSON file), not code.
//
// Usage: node <SKILL_DIR>/scripts/build-captions.mjs behind-the-scenes/stage3/captions_spec.json video-series/compositions/captions.html
//          [--glossary my-style/glossary.json]   fixes how words are WRITTEN on screen (names, jargon, brands); see below
//          [--preset clean|bold-block|minimal-shadow|lowercase-serif|soft-lowercase|karaoke-word|lyric-sync] [--style docs/caption-style.json]
//
// captions_spec.json:
// {
//   "words":    "behind-the-scenes/stage1/aroll_clean.words.json",        // [{ text|raw|word, start, end }] of the CLEANED A-roll
//   "duration": 47.77,                                         // film length in seconds
//   "chunks":   "Running a half marathon|under one hour|*forty minutes*\nHi, I'm *Alex*",
//                // groups are separated by | (or a new line); *word* = emphasis; leading ! = hero group (bigger)
//                // chunks must cover every word, in order, with the SAME words (punctuation and case may differ)
//   "zones":    [{ "from": 8.7, "to": 14.5, "zone": "top" }],  // optional: where a group sits, by film time (default zone otherwise)
//   "replace":  [["\\b140\\b", "1:40"]],                       // optional: display-only regex replacements (spoken numbers -> digits)
//   "style":    { ... }                                        // optional: overrides, same keys as a style file
// }
// Style keys (all optional; see PRESETS below): font_family, font_weight, uppercase, size, hero_size, min_size, color,
//   stroke_px, stroke_color, shadow, emphasis ("block" | "color" | "none"), accent, accent_text, reveal ("word" | "group"),
//   max_words, zones { low|top|mid: { top, height } }, default_zone, max_width, width, height, lowercase (bool), active_color (karaoke).
// reveal "karaoke": the whole group shows at once and the spoken word lights up (color -> active_color). Presets other than
//   clean, bold-block and minimal-shadow use only fonts HyperFrames bundles; a handwriting font needs its own file and @font-face.
// Output: one composition file (mount it as the captions host, data-track-kind="captions"), plus a short report.
// The caption rules in the hyperframes skill still apply: run `npx hyperframes check` and `snapshot` afterwards.
// Cross-platform: Node only.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { parseArgs, die, ensureParent, readJson, round } from "./lib/common.mjs";

const PRESETS = {
  // neutral default: readable on anything, no decoration beyond an outline
  clean: { font_family: "Poppins", font_weight: 700, uppercase: false, size: 72, hero_size: 92, min_size: 40, color: "#ffffff", stroke_px: 8, stroke_color: "rgba(8,10,14,0.92)", shadow: "0 6px 18px rgba(0,0,0,0.42)", emphasis: "color", accent: "#FFD21F", accent_text: "#0b0d10", reveal: "word" },
  // heavy condensed capitals, key words on a colour block
  "bold-block": { font_family: "Oswald", font_weight: 700, uppercase: true, size: 84, hero_size: 104, min_size: 44, color: "#ffffff", stroke_px: 8, stroke_color: "rgba(8,10,14,0.92)", shadow: "0 6px 18px rgba(0,0,0,0.42)", emphasis: "block", accent: "#FFD21F", accent_text: "#0b0d10", reveal: "word" },
  // calm sentence case, soft shadow, no outline, no emphasis styling
  "minimal-shadow": { font_family: "Lato", font_weight: 500, uppercase: false, size: 60, hero_size: 76, min_size: 36, color: "#ffffff", stroke_px: 0, stroke_color: "transparent", shadow: "0 2px 8px rgba(0,0,0,0.55)", emphasis: "none", accent: "#ffffff", accent_text: "#ffffff", reveal: "group" },
  // Presets below use only fonts HyperFrames bundles (references/format.md of the hyperframes skill), so they resolve with no
  // @font-face. A handwriting face is NOT bundled: for one, ship the font file and pass its name with --style.
  // editorial lowercase serif, soft shadow, group fade: GRWM, aesthetic, slow travel
  "lowercase-serif": { zones: { low: { top: 1030, height: 190 } }, font_family: "Playfair Display", font_weight: 500, uppercase: false, lowercase: true, size: 64, hero_size: 84, min_size: 38, color: "#fff8ee", stroke_px: 0, stroke_color: "transparent", shadow: "0 2px 14px rgba(0,0,0,0.5)", emphasis: "none", accent: "#fff8ee", accent_text: "#fff8ee", reveal: "group" },
  // rounded, friendly lowercase: day-in-the-life, cosy vlogs
  "soft-lowercase": { zones: { low: { top: 1030, height: 190 } }, font_family: "Nunito", font_weight: 700, uppercase: false, lowercase: true, size: 64, hero_size: 82, min_size: 38, color: "#ffffff", stroke_px: 0, stroke_color: "transparent", shadow: "0 3px 12px rgba(0,0,0,0.5)", emphasis: "color", accent: "#ffd9a8", accent_text: "#ffd9a8", reveal: "word" },
  // every word of a group is visible at once and the spoken word lights up: storytime, explainers, lyric-style talk
  "karaoke-word": { zones: { low: { top: 1030, height: 190 } }, max_width: 440, font_family: "Montserrat", font_weight: 800, uppercase: true, size: 72, hero_size: 92, min_size: 40, color: "rgba(255,255,255,0.62)", stroke_px: 8, stroke_color: "rgba(8,10,14,0.92)", shadow: "0 6px 18px rgba(0,0,0,0.42)", emphasis: "none", accent: "#FFFFFF", accent_text: "#FFFFFF", reveal: "karaoke", active_color: "#FFFFFF" },
  // whole line fades in mid-frame, lowercase: captions timed to music or a voiceover rather than a face
  "lyric-sync": { zones: { low: { top: 1030, height: 190 } }, font_family: "Outfit", font_weight: 600, uppercase: false, lowercase: true, size: 70, hero_size: 90, min_size: 40, color: "#ffffff", stroke_px: 0, stroke_color: "transparent", shadow: "0 3px 16px rgba(0,0,0,0.55)", emphasis: "none", accent: "#ffffff", accent_text: "#ffffff", reveal: "group", default_zone: "mid" },
};
const DEFAULTS = {
  width: 1080, height: 1920, max_width: 880, default_zone: "low", max_words: 4,
  zones: { low: { top: 1250, height: 190 }, top: { top: 570, height: 190 }, mid: { top: 900, height: 190 } },
};

const args = parseArgs(process.argv.slice(2));
const [specFile, outFile] = args.pos;
if (!specFile || !outFile) die(`Usage: node build-captions.mjs <captions_spec.json> <out.html> [--preset ${Object.keys(PRESETS).join("|")}] [--style style.json]`);
const spec = readJson(specFile);
const presetName = args.opt("preset", "clean");
if (!PRESETS[presetName]) die(`Unknown preset '${presetName}'. Choose: ${Object.keys(PRESETS).join(", ")}`);
const fileStyle = args.opt("style", null) ? readJson(args.opt("style")) : {};
const style = { ...DEFAULTS, ...PRESETS[presetName], ...fileStyle, ...(spec.style || {}) };
style.zones = { ...DEFAULTS.zones, ...(PRESETS[presetName].zones || {}), ...(fileStyle.zones || {}), ...((spec.style && spec.style.zones) || {}) };
const W = style.width, H = style.height;

// ---- words ----
const raw = readJson(spec.words);
const list = Array.isArray(raw) ? raw : raw.words || [];
const words = list.map((w) => ({ t: String(w.raw ?? w.text ?? w.word ?? "").trim(), s: Number(w.start), e: Number(w.end) })).filter((w) => w.t);
const DUR = Number(spec.duration ?? (words.length ? words[words.length - 1].e + 0.5 : 0));
const norm = (x) => x.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");

// ---- chunks -> groups ----
const lines = Array.isArray(spec.chunks) ? spec.chunks : String(spec.chunks).split(/\r?\n/);
const groups = [];
let idx = 0;
const warnings = [];
for (const line of lines) for (const chunk of line.split("|")) {
  const c = chunk.trim();
  if (!c) continue;
  const hero = c.startsWith("!");
  const toks = [];
  let em = false;
  for (let tk of c.replace(/^!/, "").split(/\s+/)) {
    if (tk.startsWith("*")) { em = true; tk = tk.slice(1); }
    const isEm = em;
    if (tk.endsWith("*")) { em = false; tk = tk.slice(0, -1); }
    if (tk) toks.push({ text: tk, em: isEm });
  }
  const g = words.slice(idx, idx + toks.length);
  const got = g.map((w) => norm(w.t)).join(" "), want = toks.map((t) => norm(t.text)).join(" ");
  if (g.length !== toks.length || got !== want) die(`Chunk does not match the transcript at word ${idx + 1}:\n  chunk : ${toks.map((t) => t.text).join(" ")}\n  words : ${g.map((w) => w.t).join(" ")}\nFix the chunk text or the words file (same words, in order).`);
  if (toks.length > style.max_words) warnings.push(`group "${toks.map((t) => t.text).join(" ")}" has ${toks.length} words (style max ${style.max_words})`);
  groups.push({ toks, hero, w: g });
  idx += toks.length;
}
if (idx !== words.length) die(`Chunks cover ${idx} of ${words.length} words. Next uncovered word: "${words[idx] && words[idx].t}". Every spoken word must be in a chunk.`);

// ---- display text ----
// A glossary is the creator's standing list of how things are written: { "words": { "hyperframes": "HyperFrames", "vo2": "VO2" },
// "replace": [["\\bzone two\\b", "Zone 2"]] }. "words" maps one spoken word (case and punctuation ignored) to its display form and
// keeps the punctuation around it; "replace" is the same display-only regex list as the spec's. It changes only what is drawn,
// never the timing or the words file. --glossary FILE, or "glossary": "my-style/glossary.json" in the spec.
const glossFile = args.opt("glossary", null) ?? spec.glossary ?? null;
if (glossFile && !existsSync(glossFile)) die(`Glossary not found: ${glossFile}`);
const gloss = glossFile ? readJson(glossFile) : {};
const glossWords = new Map(Object.entries(gloss.words || {}).map(([k, v]) => [norm(k), String(v)]));
const reps = [...(gloss.replace || []), ...(spec.replace || [])].map(([re, to]) => [new RegExp(re, "g"), to]);
const disp = (t) => {
  const m = t.match(/^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u);
  const hit = m && glossWords.get(norm(m[2]));
  const base = hit !== undefined ? m[1] + hit + m[3] : t;
  return reps.reduce((s, [re, to]) => s.replace(re, to), base);
};
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");

// ---- timing ----
const REVEAL_LEAD = 0.03;
groups.forEach((g, k) => {
  let s = g.w[0].s;
  if (k === 0) s = Math.max(s, 0.2); // a caption at exactly 0 s looks pre-existing
  const nextS = k + 1 < groups.length ? groups[k + 1].w[0].s : DUR;
  const lastE = g.w[g.w.length - 1].e;
  let e = nextS - lastE >= 0.25 ? Math.min(nextS, lastE + 0.15) : nextS;
  e = Math.min(e, DUR);
  e = Math.max(e, Math.min(s + 0.4, nextS));
  g.id = `cap${String(k + 1).padStart(2, "0")}`; g.start = s; g.end = e;
  const mid = (s + e) / 2;
  const z = (spec.zones || []).find((r) => mid >= r.from && mid < r.to);
  g.zone = z ? z.zone : style.default_zone;
  if (!style.zones[g.zone]) die(`Unknown zone '${g.zone}'. Defined: ${Object.keys(style.zones).join(", ")}`);
  let tokens = g.toks.map((t, i) => ({ text: disp(t.text), em: t.em && style.emphasis !== "none", at: Math.max(g.w[i].s - REVEAL_LEAD, s) }));
  // a comma or full stop at the very end of a group looks like clutter on screen (? and ! are kept)
  if (style.strip_end_punct !== false) { const L = tokens[tokens.length - 1]; L.text = L.text.replace(/[.,;:]+$/, "") || L.text; }
  // neighbouring emphasised words share ONE marker block, revealed at the first word's time
  if (style.emphasis === "block") {
    tokens = tokens.reduce((acc, t) => { const p = acc[acc.length - 1]; if (p && p.em && t.em) p.text += " " + t.text; else acc.push({ ...t }); return acc; }, []);
  }
  g.tokens = tokens;
});

// ---- html ----
const zoneCss = Object.entries(style.zones).map(([n, z]) => `.cap-${n} { top: ${z.top}px; height: ${z.height}px; }`).join("\n    ");
const emCss = style.emphasis === "block"
  ? `.emb { display: inline-block; font-size: 1.04em; color: ${style.accent_text}; -webkit-text-stroke: 0; background: ${style.accent}; padding: 0 0.17em 0.06em; border-radius: 0.16em; box-shadow: 0 6px 18px rgba(0,0,0,0.35); margin: 0 0 0 -0.04em; text-shadow: none; }
    .cap.hero .emb { font-size: 1em; }`
  : style.emphasis === "color" ? `.emb { display: inline-block; color: ${style.accent}; }` : "";
const stroke = style.stroke_px > 0 ? `-webkit-text-stroke: ${style.stroke_px}px ${style.stroke_color}; paint-order: stroke fill; stroke-linejoin: round;` : "";
const spanOf = (g) => g.tokens.map((t) => `<span class="${t.em ? "emb" : "w"}">${esc(t.text)}</span>`).join(" ");
const items = groups.map((g) => `    <div id="${g.id}" class="clip cap cap-${g.zone}${g.hero ? " hero" : ""}" data-start="${round(g.start)}" data-duration="${round(g.end - g.start)}" data-track-index="0"><span class="cap-in">${spanOf(g)}</span></div>`).join("\n");

const anim = [];
for (const g of groups) {
  const sel = `#${g.id} .cap-in`;
  if (style.reveal === "karaoke") {
    // the whole group appears at once in the dim colour; each word lights up at its spoken time and dims again at the next one
    anim.push(`      tl.fromTo("${sel}", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.14, ease: "power2.out" }, ${round(g.start)});`);
    g.tokens.forEach((t, i) => {
      const child = `${sel} > :nth-child(${i + 1})`;
      const off = i + 1 < g.tokens.length ? g.tokens[i + 1].at : g.end - 0.06;
      anim.push(`      tl.to("${child}", { color: "${style.active_color}", scale: 1.06, duration: 0.07, ease: "power2.out" }, ${round(t.at)});`);
      anim.push(`      tl.to("${child}", { color: "${style.color}", scale: 1, duration: 0.07, ease: "power2.in" }, ${round(Math.max(off, t.at + 0.08))});`);
    });
  } else if (style.reveal === "group") {
    anim.push(`      tl.fromTo("${sel}", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.14, ease: "power2.out" }, ${round(g.start)});`);
  } else {
    g.tokens.forEach((t, i) => {
      const child = `${sel} > :nth-child(${i + 1})`;
      if (t.em && style.emphasis === "block") anim.push(`      tl.fromTo("${child}", { opacity: 0, scale: 1.28, y: 8 }, { opacity: 1, scale: 1, y: 0, duration: 0.17, ease: "power3.out" }, ${round(t.at)});`);
      else anim.push(`      tl.fromTo("${child}", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.11, ease: "power2.out" }, ${round(t.at)});`);
    });
  }
  anim.push(`      tl.to("${sel}", { opacity: 0, duration: 0.06, ease: "power2.in" }, ${round(g.end - 0.06)});`);
  anim.push(`      tl.set("#${g.id}", { opacity: 0 }, ${round(g.end)});`);
}

const html = `<template>
  <style>
    #root { position: absolute; inset: 0; }
    .cap { position: absolute; left: 0; width: ${W}px; display: flex; align-items: flex-end; justify-content: center; font-family: "${style.font_family}", sans-serif; }
    ${zoneCss}
    .cap-in { display: inline-block; font-weight: ${style.font_weight}; ${style.uppercase ? "text-transform: uppercase;" : style.lowercase ? "text-transform: lowercase;" : ""} font-size: ${style.size}px; line-height: 1.04; white-space: nowrap; color: ${style.color}; letter-spacing: 0.012em; word-spacing: 0.1em;
      ${stroke} text-shadow: ${style.shadow}; }
    .cap.hero .cap-in { font-size: ${style.hero_size}px; }
    .w { display: inline-block; }
    ${emCss}
  </style>
  <div id="root" data-composition-id="captions" data-width="${W}" data-height="${H}">
${items}
  </div>
  <script>
    const tl = gsap.timeline({ paused: true });
    // fit each group inside ${style.max_width} px, counting emphasised words at their larger size
    document.querySelectorAll(".cap").forEach((el) => {
      const inner = el.querySelector(".cap-in");
      const words = [...inner.querySelectorAll(".w, .emb")];
      const hero = el.classList.contains("hero");
      const base = hero ? ${style.hero_size} : ${style.size}, em = ${style.emphasis === "block" ? 1.28 : 1};
      const total = words.reduce((n, w) => n + w.textContent.length, 0);
      const weighted = words.reduce((n, w) => n + w.textContent.length * (w.classList.contains("emb") ? em : 1), 0);
      const fit = window.__hyperframes && window.__hyperframes.fitTextFontSize;
      if (fit) {
        const r = fit(inner.textContent${style.uppercase ? ".toUpperCase()" : ""}, { fontFamily: "${style.font_family}", fontWeight: ${style.font_weight}, baseFontSize: base, minFontSize: ${style.min_size}, maxWidth: ${style.max_width} * total / weighted });
        if (r && r.fontSize) inner.style.fontSize = Math.min(base, r.fontSize) + "px";
      }
    });
${anim.join("\n")}
    window.__timelines["captions"] = tl;
  </script>
</template>
`;
ensureParent(outFile);
writeFileSync(outFile, html);

const short = groups.filter((g) => g.end - g.start < 0.4).map((g) => g.id);
if (short.length) warnings.push(`very short groups (< 0.4 s): ${short.join(", ")}`);
console.log(`wrote ${outFile}: ${groups.length} groups, preset '${presetName}' (${style.font_family} ${style.font_weight}, ${style.size}px, emphasis ${style.emphasis}, reveal ${style.reveal}), ${W}x${H}`);
console.log(`zones used: ${[...new Set(groups.map((g) => g.zone))].join(", ")}`);
for (const w of warnings) console.log(`warning: ${w}`);
console.log("next: mount it as the captions host (data-track-kind=\"captions\"), then npx hyperframes check and snapshot");
