#!/usr/bin/env node
// Build the HyperFrames overlays composition (stat cards, location stamps, timestamps, steps, prices, ratings...) from a
// spec file and a theme. Replaces hand-written HUD files: every niche's cards are DATA (a spec) plus a THEME, not code.
//
// Usage: node <SKILL_DIR>/scripts/build-overlays.mjs behind-the-scenes/stage3/overlays_spec.json video-series/compositions/overlays.html
//          [--theme bold-hud|clean-card|soft-glass|editorial-light] [--style docs/overlay-theme.json]
//
// overlays_spec.json:
// {
//   "duration": 47.77,                      // film length in seconds
//   "words":    "behind-the-scenes/stage1/aroll_clean.words.json",   // optional: lets stat and price cards be checked against what is said
//   "theme":    "bold-hud",                 // optional name, or an object of theme overrides (same keys as a theme file)
//   "cards": [
//     { "type": "stat", "at": 1.6, "dur": 2.6, "value": "SUB 1:40", "label": "HALF MARATHON", "anchor": "top-left" }
//   ]
// }
// Card types and their fields (dur defaults in brackets; every card takes at, dur, anchor):
//   stat            value, label                          [2.4 s]  a number the speaker says
//   location-stamp  place, sub?                           [2.6 s]  "KYOTO, JAPAN" / "DAY 3"
//   timestamp       time, label?                          [2.0 s]  "6:30 AM" / "WAKE UP"
//   step            n, text                               [2.6 s]  numbered step (recipes, routines, tutorials)
//   list-item       n, text                               [2.8 s]  big number + point (listicles)
//   price           value, label?, was?                   [2.4 s]  "$49" / "was $79"
//   rating          label, value, max? (5)                [2.6 s]  stars + score
//   product-tag     brand?, name, detail?                 [2.6 s]  GRWM / review product callout
//   timer           from, to? (0), label?                 [dur = from - to] counts down (or up if to > from), 1 tick per second
//   lower-third     title, sub?                           [2.8 s]  name / topic strip
//   chapter-title   title, sub?                           [2.2 s]  centred chapter or title card
//   before-after    side ("before"|"after"), label?       [1.6 s]  small pill
// Anchors: top-left, top-center, top-right, mid-left, center, mid-right, low-left, low-center, low-right
//   (defaults: stat/price/timestamp/timer top-left; location-stamp top-center... see DEFAULT_ANCHOR).
// Rule kept from the skill: never invent a number. Cards that carry a number (stat, price) are checked against the words file
// when one is given, and a WARNING is printed for a number the speaker is not heard saying near that time.
// Fonts are limited to the ones HyperFrames bundles (Oswald, Poppins, Nunito, Playfair Display, Lato...): no @font-face needed.
// Output: one composition file (mount it as a graphics host, data-track-kind="graphics"), plus a short report.
// Cross-platform: Node only.
import { writeFileSync } from "node:fs";
import { parseArgs, die, ensureParent, readJson, round } from "./lib/common.mjs";

const THEMES = {
  // the look of the original workout HUD: dark panel, accent bar on the left, condensed capitals
  "bold-hud": { font_family: "Oswald", label_font: "Oswald", panel: "rgba(10,12,16,0.8)", text: "#ffffff", muted: "#c9ced4", accent: "#FFD21F", accent_text: "#0b0d10", radius: 10, border: "left", value_size: 58, label_size: 28, upper: true, enter: "drop" },
  // white rounded card, dark text: explainers, products, recipes
  "clean-card": { font_family: "Poppins", label_font: "Poppins", panel: "rgba(255,255,255,0.94)", text: "#14161a", muted: "#5d6470", accent: "#ff5a3c", accent_text: "#ffffff", radius: 22, border: "none", value_size: 52, label_size: 28, upper: false, enter: "rise" },
  // frosted translucent pill, rounded type: travel, GRWM, day in the life
  "soft-glass": { font_family: "Nunito", label_font: "Nunito", panel: "rgba(26,22,32,0.38)", text: "#ffffff", muted: "rgba(255,255,255,0.92)", accent: "#ffd9a8", accent_text: "#2b1d10", radius: 999, border: "none", value_size: 50, label_size: 28, upper: false, enter: "rise", blur: 14, shadow: "0 1px 10px rgba(0,0,0,0.45)" },
  // light editorial serif, thin rule: aesthetic and quiet vlogs
  "editorial-light": { font_family: "Playfair Display", label_font: "Lato", panel: "rgba(255,248,238,0.0)", text: "#fff8ee", muted: "rgba(255,248,238,0.82)", accent: "#fff8ee", accent_text: "#1b1713", radius: 0, border: "bottom", value_size: 56, label_size: 28, upper: false, enter: "fade", shadow: "0 2px 14px rgba(0,0,0,0.55)" },
};
const DEFAULT_ANCHOR = {
  stat: "top-left", price: "top-left", timestamp: "top-left", timer: "top-right", rating: "top-left", "product-tag": "low-left",
  "location-stamp": "top-center", step: "low-center", "list-item": "top-center", "lower-third": "low-left", "chapter-title": "center", "before-after": "top-right",
};
// where each anchor sits, as fractions of the frame. They keep inside the area TikTok, Reels and Shorts all leave clear, which
// `hyperframes check` enforces on 1080x1920: y 288 to 1248 and x 120 to 888, narrowing to 780 on the right below y 840 (the action
// rail). Rows: top at 300, mid at 634 (above the narrowing, so it may reach x 910), centre at 864, low at 902 (a card is up to
// about 200 px tall, and the captions' low zone starts at 1030, so a low card clears them), right anchors from the low row down at 810.
const ANCHORS = {
  "top-left": { x: 0.0926, y: 0.1563, w: 0.5, ta: "left" }, "top-center": { x: 0.5, y: 0.1563, w: 0.84, ta: "center" }, "top-right": { x: 0.8426, y: 0.1563, w: 0.5, ta: "right" },
  "mid-left": { x: 0.0926, y: 0.33, w: 0.5, ta: "left" }, center: { x: 0.5, y: 0.45, w: 0.84, ta: "center" }, "mid-right": { x: 0.8426, y: 0.33, w: 0.5, ta: "right" },
  "low-left": { x: 0.0926, y: 0.47, w: 0.6, ta: "left" }, "low-center": { x: 0.5, y: 0.47, w: 0.84, ta: "center" }, "low-right": { x: 0.75, y: 0.47, w: 0.6, ta: "right" },
};
const DEFAULT_DUR = { stat: 2.4, "location-stamp": 2.6, timestamp: 2.0, step: 2.6, "list-item": 2.8, price: 2.4, rating: 2.6, "product-tag": 2.6, "lower-third": 2.8, "chapter-title": 2.2, "before-after": 1.6 };
const REQUIRED = { stat: ["value"], "location-stamp": ["place"], timestamp: ["time"], step: ["n", "text"], "list-item": ["n", "text"], price: ["value"], rating: ["label", "value"], "product-tag": ["name"], timer: ["from"], "lower-third": ["title"], "chapter-title": ["title"], "before-after": ["side"] };

const args = parseArgs(process.argv.slice(2));
const [specFile, outFile] = args.pos;
if (!specFile || !outFile) die(`Usage: node build-overlays.mjs <overlays_spec.json> <out.html> [--theme ${Object.keys(THEMES).join("|")}] [--style theme.json]`);
const spec = readJson(specFile);
// precedence: --theme flag, then the spec's theme name, then bold-hud
const themeName = args.opt("theme", null) ?? (typeof spec.theme === "string" ? spec.theme : "bold-hud");
if (!THEMES[themeName]) die(`Unknown theme '${themeName}'. Choose: ${Object.keys(THEMES).join(", ")}`);
const fileTheme = args.opt("style", null) ? readJson(args.opt("style")) : {};
const FLOOR = 28; // reading text below this is flagged unreadable on a phone at 1080 wide
const T = { ...THEMES[themeName], ...fileTheme, ...(spec.theme && typeof spec.theme === "object" ? spec.theme : {}) };
const W = Number(spec.width ?? 1080), H = Number(spec.height ?? 1920);
const DUR = Number(spec.duration);
if (!Number.isFinite(DUR) || DUR <= 0) die("The spec needs a positive 'duration' (film length in seconds).");
if (!Array.isArray(spec.cards) || !spec.cards.length) die("The spec needs a non-empty 'cards' array.");

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
const up = (s) => (T.upper ? String(s).toUpperCase() : String(s));
const warnings = [];
if (T.label_size < FLOOR) { warnings.push(`label_size ${T.label_size} is under ${FLOOR} px, which a phone cannot read: raised to ${FLOOR}.`); T.label_size = FLOOR; }

// ---- spoken numbers, for the "never invent a number" check ----
let spoken = null;
if (spec.words) {
  const raw = readJson(spec.words);
  spoken = (Array.isArray(raw) ? raw : raw.words || []).map((w) => ({ t: String(w.raw ?? w.text ?? w.word ?? "").toLowerCase(), s: Number(w.start) }));
}
const NUMWORD = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
function heardNear(at, dur) {
  // digits and number words said from 3 s before the card to the end of it
  const bag = new Set();
  for (const w of spoken) if (w.s >= at - 3 && w.s <= at + dur) {
    for (const m of w.t.match(/\d+/g) || []) bag.add(String(Number(m)));
    const bare = w.t.replace(/[^a-z]/g, "");
    if (bare in NUMWORD) bag.add(String(NUMWORD[bare]));
  }
  return bag;
}
const numbersIn = (s) => (String(s).match(/\d+/g) || []).map((m) => String(Number(m)));

// ---- normalise and validate the cards ----
const cards = spec.cards.map((c, i) => {
  const where = `card ${i + 1}${c && c.type ? ` (${c.type})` : ""}`;
  if (!c || !REQUIRED[c.type] && c.type !== "timer") die(`${where}: unknown or missing 'type'. Choose: ${Object.keys(REQUIRED).join(", ")}`);
  for (const k of REQUIRED[c.type]) if (c[k] === undefined || c[k] === "") die(`${where}: missing '${k}'.`);
  const at = Number(c.at);
  if (!Number.isFinite(at) || at < 0) die(`${where}: 'at' must be a time in seconds, 0 or more.`);
  let dur = c.type === "timer" ? Math.max(1, Math.abs(Number(c.from) - Number(c.to ?? 0))) : Number(c.dur ?? DEFAULT_DUR[c.type]);
  if (c.type === "timer" && c.dur !== undefined) dur = Number(c.dur);
  if (!Number.isFinite(dur) || dur <= 0) die(`${where}: 'dur' must be positive.`);
  if (at >= DUR) die(`${where}: starts at ${at} s, after the film ends (${DUR} s).`);
  if (at + dur > DUR) { warnings.push(`${where}: runs past the end of the film; shortened to ${round(DUR - at, 2)} s`); dur = DUR - at; }
  const anchor = c.anchor || DEFAULT_ANCHOR[c.type];
  if (!ANCHORS[anchor]) die(`${where}: unknown anchor '${anchor}'. Choose: ${Object.keys(ANCHORS).join(", ")}`);
  if (dur < 1.0) warnings.push(`${where}: only ${round(dur, 2)} s on screen; a card under 1 s is hard to read`);
  if (spoken && (c.type === "stat" || c.type === "price")) {
    const need = numbersIn(c.value), heard = heardNear(at, dur);
    const missing = need.filter((n) => !heard.has(n));
    if (need.length && missing.length) warnings.push(`${where}: "${c.value}" shows ${missing.join(", ")} but the speaker is not heard saying it within 3 s of ${at} s. Show only numbers the speaker says or supplied`);
  }
  return { ...c, at, dur, anchor, id: `ov${String(i + 1).padStart(2, "0")}` };
}).sort((a, b) => a.at - b.at);

// cards that overlap in time go on different tracks; cards that also share an anchor are reported
const trackEnd = [];
for (const c of cards) {
  let t = trackEnd.findIndex((end) => end <= c.at + 1e-6);
  if (t < 0) { t = trackEnd.length; trackEnd.push(0); }
  trackEnd[t] = c.at + c.dur; c.track = t;
}
for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) {
  const a = cards[i], b = cards[j];
  if (a.anchor === b.anchor && b.at < a.at + a.dur) warnings.push(`${a.id} and ${b.id} overlap at the same anchor (${a.anchor}) from ${round(b.at, 2)} s: move one or shorten the first`);
}

// ---- card content ----
const fmtClock = (s) => { const m = Math.floor(s / 60), r = Math.round(s % 60); return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`; };
function inner(c) {
  switch (c.type) {
    case "stat": return `<div class="v">${esc(up(c.value))}</div>${c.label ? `<div class="l">${esc(up(c.label))}</div>` : ""}`;
    case "location-stamp": return `<div class="pin"></div><div class="tx"><div class="v">${esc(up(c.place))}</div>${c.sub ? `<div class="l">${esc(up(c.sub))}</div>` : ""}</div>`;
    case "timestamp": return `<div class="v">${esc(up(c.time))}</div>${c.label ? `<div class="l">${esc(up(c.label))}</div>` : ""}`;
    case "step": return `<div class="num">${esc(c.n)}</div><div class="tx"><div class="v sm">${esc(up(c.text))}</div></div>`;
    case "list-item": return `<div class="num big">${esc(c.n)}</div><div class="tx"><div class="v sm">${esc(up(c.text))}</div></div>`;
    case "price": return `<div class="v">${esc(c.value)}</div>${c.was ? `<div class="l was">${esc(c.was)}</div>` : ""}${c.label ? `<div class="l">${esc(up(c.label))}</div>` : ""}`;
    case "rating": {
      const max = Number(c.max ?? 5), val = Math.max(0, Math.min(max, Number(c.value)));
      if (!Number.isFinite(val) || !(max > 0)) die(`${c.id}: rating needs a numeric 'value' and 'max'.`);
      // five CSS-drawn stars (no font glyphs, so cloud renders match), filled to the nearest whole star
      const on = Math.round((val / max) * 5);
      const stars = Array.from({ length: 5 }, (_, k) => `<i class="st${k < on ? " on" : ""}"></i>`).join("");
      return `<div class="l">${esc(up(c.label))}</div><div class="v stars">${stars}<span class="sc">${esc(val)}/${esc(max)}</span></div>`;
    }
    case "product-tag": return `${c.brand ? `<div class="l brand">${esc(up(c.brand))}</div>` : ""}<div class="v sm">${esc(up(c.name))}</div>${c.detail ? `<div class="l">${esc(up(c.detail))}</div>` : ""}`;
    case "timer": return `<div class="v tick">${esc(fmtClock(Number(c.from)))}</div>${c.label ? `<div class="l">${esc(up(c.label))}</div>` : ""}`;
    case "lower-third": return `<div class="v sm">${esc(up(c.title))}</div>${c.sub ? `<div class="l">${esc(up(c.sub))}</div>` : ""}`;
    case "chapter-title": return `<div class="v xl">${esc(up(c.title))}</div>${c.sub ? `<div class="l">${esc(up(c.sub))}</div>` : ""}`;
    case "before-after": return `<div class="v pill">${esc(up(c.label || (c.side === "after" ? "after" : "before")))}</div>`;
  }
}

// ---- html ----
const A = (name) => ANCHORS[name];
const anchorCss = Object.keys(ANCHORS).filter((n) => cards.some((c) => c.anchor === n)).map((n) => {
  const a = A(n), w = Math.round(a.w * W), left = a.ta === "left" ? Math.round(a.x * W) : a.ta === "right" ? Math.round(a.x * W) - w : Math.round(a.x * W) - Math.round(w / 2);
  return `.ov-${n} { left: ${left}px; top: ${Math.round(a.y * H)}px; width: ${w}px; text-align: ${a.ta}; display: flex; justify-content: ${a.ta === "left" ? "flex-start" : a.ta === "right" ? "flex-end" : "center"}; }`;
}).join("\n    ");
const border = T.border === "left" ? `border-left: 7px solid ${T.accent};` : T.border === "bottom" ? `border-bottom: 2px solid ${T.accent}; padding-bottom: 14px;` : "";
const blur = T.blur ? `backdrop-filter: blur(${T.blur}px); -webkit-backdrop-filter: blur(${T.blur}px);` : "";
const shadow = T.shadow ? `text-shadow: ${T.shadow};` : "";
const pad = T.radius >= 999 ? "14px 34px 16px" : "10px 22px 12px";
const items = cards.map((c) => `    <div id="${c.id}" class="clip ov ov-${c.anchor}" data-start="${round(c.at)}" data-duration="${round(c.dur)}" data-track-index="${c.track}"><div class="ov-in t-${c.type}${c.type === "before-after" ? " " + (c.side === "after" ? "after" : "before") : ""}">${inner(c)}</div></div>`).join("\n");

const ENTER = {
  drop: (s, at) => `      tl.fromTo("${s}", { opacity: 0, y: -14 }, { opacity: 1, y: 0, duration: 0.25, ease: "power2.out" }, ${round(at)});`,
  rise: (s, at) => `      tl.fromTo("${s}", { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.3, ease: "power2.out" }, ${round(at)});`,
  fade: (s, at) => `      tl.fromTo("${s}", { opacity: 0 }, { opacity: 1, duration: 0.45, ease: "power1.out" }, ${round(at)});`,
};
const anim = [];
for (const c of cards) {
  const sel = `#${c.id} .ov-in`;
  // a stamp lands with a tiny scale, everything else uses the theme's entrance
  if (c.type === "location-stamp") anim.push(`      tl.fromTo("${sel}", { opacity: 0, scale: 1.18, rotate: -2 }, { opacity: 1, scale: 1, rotate: 0, duration: 0.28, ease: "back.out(1.6)" }, ${round(c.at)});`);
  else anim.push((ENTER[T.enter] || ENTER.rise)(sel, c.at));
  if (c.type === "timer") {
    const from = Number(c.from), to = Number(c.to ?? 0), steps = Math.round(Math.abs(from - to)), dir = to >= from ? 1 : -1;
    for (let k = 1; k <= steps; k++) anim.push(`      tl.set("#${c.id} .tick", { textContent: "${fmtClock(from + dir * k)}" }, ${round(c.at + k)});`);
  }
  anim.push(`      tl.to("${sel}", { opacity: 0, duration: 0.2, ease: "power2.in" }, ${round(Math.max(c.at, c.at + c.dur - 0.2))});`);
  anim.push(`      tl.set("#${c.id}", { opacity: 0 }, ${round(c.at + c.dur)});`);
}

const html = `<template>
  <style>
    #root { position: absolute; inset: 0; }
    .ov { position: absolute; }
    ${anchorCss}
    .ov-in { display: inline-flex; align-items: center; gap: 18px; padding: ${pad}; border-radius: ${T.radius}px; background: ${T.panel}; ${blur} ${border} color: ${T.text}; font-family: "${T.font_family}", sans-serif; ${shadow} }
    .ov-in.t-stat, .ov-in.t-price, .ov-in.t-timestamp, .ov-in.t-rating, .ov-in.t-product-tag, .ov-in.t-timer, .ov-in.t-lower-third, .ov-in.t-chapter-title { flex-direction: column; align-items: flex-start; gap: 4px; }
    .ov-in.t-chapter-title { align-items: center; padding: 28px 44px; }
    .v { font-weight: 700; font-size: ${T.value_size}px; line-height: 1.0; letter-spacing: 0.02em; }
    .v.sm { font-size: ${Math.max(FLOOR, Math.round(T.value_size * 0.62))}px; line-height: 1.1; }
    .v.xl { font-size: ${Math.round(T.value_size * 1.5)}px; text-align: center; }
    .l { font-family: "${T.label_font}", sans-serif; font-weight: 500; font-size: ${T.label_size}px; letter-spacing: 0.08em; color: ${T.muted}; }
    .l.was { text-decoration: line-through; }
    .l.brand { color: ${T.accent}; }
    .num { flex: none; width: 74px; height: 74px; border-radius: 50%; background: ${T.accent}; color: ${T.accent_text}; font-weight: 700; font-size: 42px; line-height: 74px; text-align: center; }
    .num.big { width: 96px; height: 96px; font-size: 60px; line-height: 96px; }
    .pin { flex: none; width: 22px; height: 22px; border-radius: 50% 50% 50% 0; transform: rotate(-45deg); background: ${T.accent}; }
    .tx { display: flex; flex-direction: column; gap: 4px; }
    .stars { display: flex; align-items: center; gap: 6px; }
    .st { display: inline-block; width: 40px; height: 40px; background: rgba(128,128,128,0.45); clip-path: polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%); }
    .st.on { background: ${T.accent}; }
    .stars .sc { color: ${T.text}; font-size: 0.6em; letter-spacing: 0.02em; margin-left: 10px; }
    .tick { font-variant-numeric: tabular-nums; }
    .t-before-after { padding: 6px 26px 8px; background: ${T.panel}; }
    .t-before-after.after { background: ${T.accent}; color: ${T.accent_text}; }
    .v.pill { font-size: ${Math.max(FLOOR, Math.round(T.value_size * 0.55))}px; }
  </style>
  <div id="root" data-composition-id="overlays" data-width="${W}" data-height="${H}">
${items}
  </div>
  <script>
    const tl = gsap.timeline({ paused: true });
${anim.join("\n")}
    window.__timelines["overlays"] = tl;
  </script>
</template>
`;
ensureParent(outFile);
writeFileSync(outFile, html);

console.log(`wrote ${outFile}: ${cards.length} card(s) on ${trackEnd.length} track(s), theme '${themeName}' (${T.font_family}), ${W}x${H}`);
console.log(`types: ${[...new Set(cards.map((c) => c.type))].join(", ")}; anchors: ${[...new Set(cards.map((c) => c.anchor))].join(", ")}`);
for (const w of warnings) console.log(`warning: ${w}`);
console.log('next: mount it as a graphics host (data-track-kind="graphics"), then npx hyperframes check and snapshot at each card');
