#!/usr/bin/env node
// Thumbnail step 2: build the cover as a HyperFrames composition from a frame and a small spec, in the video's own look.
// Only EDITING elements are used: a graded frame, a dark gradient, text, and simple shapes. Nothing is generated or invented.
//
// Usage: node <SKILL_DIR>/scripts/build-thumbnail.mjs <spec.json> [--project work/thumb/project] [--plain]
//          [--preset clean|bold-block|minimal-shadow] [--style docs/caption-style.json] [--words work/stage1/aroll_clean.words.final.json]
//   --plain   write the same cover WITHOUT text and shapes (frame, grade, gradient only). qc-thumb.mjs compares the two renders
//             to measure where the text sits and how well it contrasts.
//
// spec.json:
// { "frame": "work/thumb/cands/cand_03_12.40s.jpg",
//   "size": "portrait" | "landscape",          // portrait 1080x1920 (Instagram, default) or landscape 1920x1080 (YouTube)
//   "layout": "headline" | "number",
//   "text": "SUB 1:40?",                       // the hook: 2 to 4 words
//   "sub": "HALF MARATHON",                    // optional small line
//   "number": "1:40",                          // layout "number": the big figure; "text" is then the label under it
//   "emphasis": ["1:40"],                      // words styled with the look's emphasis (block or colour)
//   "position": "bottom" | "top" | "center",   // portrait only; default bottom
//   "source": "said" | "title" | "user",       // where the words come from (see the honesty rule)
//   "numbers_confirmed": true,                 // required when the text has a digit and source is "said": you checked the speaker said it
//   "size_px": 150, "focus": "50% 30%", "zoom": 1.0, "offset": [0, 0],   // zoom and shift the frame: to lift a face above the text use focus "50% 0%", zoom 1.25, offset [0, -480]
//   "grade": { "brightness": 1.05, "contrast": 1.1, "saturate": 1.1 },
//   "scrim": 0.55, "vignette": 0.3,
//   "extras": [ { "type": "arrow", "x": 540, "y": 900, "rotate": 200, "size": 220 }, { "type": "circle", "x": 540, "y": 700, "r": 160 },
//               { "type": "badge", "x": 120, "y": 420, "text": "DAY 1" }, { "type": "bar", "x": 90, "y": 1500, "w": 420, "h": 14 } ],
//   "style": { } }                              // optional overrides of the look (font_family, color, accent, ...)
//
// HONESTY RULE: the words must be said in the video (source "said"), be its title ("title"), or be given by the person ("user").
// With --words, every non-numeric word of a "said" text must occur in the transcript, and a digit needs numbers_confirmed.
// Cross-platform: Node only.
import { writeFileSync, copyFileSync, mkdirSync, existsSync } from "node:fs";
import { join, extname } from "node:path";
import { parseArgs, die, readJson, fwd } from "./lib/common.mjs";
import { PRESETS } from "./lib/styles.mjs";

const args = parseArgs(process.argv.slice(2), ["plain"]);
const specFile = args.pos[0];
if (!specFile) die("Usage: node build-thumbnail.mjs <spec.json> [--project dir] [--plain] [--preset name] [--style file] [--words transcript.json]");
const spec = readJson(specFile);
const projectDir = args.opt("project", "work/thumb/project");
const plain = args.has("plain");
const preset = args.opt("preset", "bold-block");
if (!PRESETS[preset]) die(`Unknown preset '${preset}'. Choose: ${Object.keys(PRESETS).join(", ")}`);
const style = { ...PRESETS[preset], ...(args.opt("style", null) ? readJson(args.opt("style")) : {}), ...(spec.style || {}) };
if (!spec.frame || !existsSync(spec.frame)) die(`spec.frame not found: ${spec.frame}`);

// ---- honesty rule ----
const text = String(spec.text || ""), sub = String(spec.sub || ""), number = String(spec.number || "");
const all = [text, sub, number].join(" ");
const source = spec.source || "said";
if (!["said", "title", "user"].includes(source)) die(`spec.source must be "said", "title" or "user", not '${source}'`);
if (source === "said") {
  const hasDigit = /\d/.test(all);
  if (hasDigit && !spec.numbers_confirmed) die(`The text has a number (${all.match(/\S*\d\S*/g).join(", ")}). Only a number the speaker said may go on a cover: check the transcript, then set "numbers_confirmed": true (or "source": "user" if the person gave it).`);
  const wf = args.opt("words", null);
  if (wf) {
    const j = readJson(wf);
    const list = Array.isArray(j) ? j : j.words || j.segments?.flatMap((s) => s.words || []) || [];
    const heard = new Set(list.map((w) => String(w.text ?? w.word ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")).filter(Boolean));
    const missing = all.split(/\s+/).map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")).filter((w) => w && !/\d/.test(w) && !heard.has(w));
    if (missing.length) die(`These words were not said in the video: ${missing.join(", ")}. A cover may only use words from the video, its title, or words the person gave. Change the text, or set "source": "user" or "title" if that is where they come from.`);
  }
}

const landscape = spec.size === "landscape";
const W = landscape ? 1920 : 1080, H = landscape ? 1080 : 1920;
const accent = style.accent, ext = extname(spec.frame).toLowerCase() || ".jpg";
mkdirSync(join(projectDir, "assets"), { recursive: true });
copyFileSync(spec.frame, join(projectDir, "assets", `frame${ext}`));

// ---- geometry: keep everything inside the safe area ----
// portrait: Instagram's grid shows a centre crop (3:4 or similar), so the content lives in the central 1080x1350 (y 285 to 1635),
// and text stays above y 1248, the lowest edge every 9:16 safe area allows (Reels, Shorts and TikTok put their buttons below it).
// landscape: 5% margins, and the bottom-right corner stays free for YouTube's duration badge.
const layout = spec.layout || "headline";
const pos = spec.position || "bottom";
const size = spec.size_px || (layout === "number" ? 110 : (landscape ? 150 : 150));
const textCss = landscape
  ? `left: 110px; top: 110px; width: 1000px; align-items: flex-start; text-align: left;`
  : pos === "top" ? `left: 140px; top: 340px; width: 800px; align-items: center; text-align: center;`
  : pos === "center" ? `left: 140px; top: 760px; width: 800px; align-items: center; text-align: center;`
  : `left: 140px; bottom: ${H - 1230}px; width: 800px; align-items: center; text-align: center;`;
const stroke = style.stroke_px > 0 ? `-webkit-text-stroke: ${style.stroke_px}px ${style.stroke_color}; paint-order: stroke fill; stroke-linejoin: round;` : "";
const empSet = new Set((spec.emphasis || []).map((w) => String(w).toLowerCase()));
const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const words = (t) => esc(t).split(/\s+/).filter(Boolean).map((w) => {
  const key = w.toLowerCase().replace(/[^\p{L}\p{N}:]+/gu, "");
  return empSet.has(key) || empSet.has(w.toLowerCase()) ? `<span class="emb">${w}</span>` : `<span class="w">${w}</span>`;
}).join(" ");
const emCss = style.emphasis === "block"
  ? `.emb { display: inline-block; color: ${style.accent_text}; -webkit-text-stroke: 0; background: ${style.accent}; padding: 0.02em 0.16em 0.06em; line-height: 1.14; border-radius: 0.14em; box-shadow: 0 8px 22px rgba(0,0,0,0.4); text-shadow: none; }`
  : style.emphasis === "color" ? `.emb { color: ${style.accent}; }` : "";

// ---- frame placement: fill the canvas, or (when the shapes differ a lot) a sharp frame over a blurred copy of itself ----
const fr = spec.frame_size || null; // optional [w, h] of the frame, only needed for the blurred layout
const containBlur = Boolean(fr) && Math.abs(fr[0] / fr[1] - W / H) > 0.25;
const g = spec.grade || {};
const filter = `brightness(${g.brightness ?? 1}) contrast(${g.contrast ?? 1.05}) saturate(${g.saturate ?? 1.05})`;
const focus = spec.focus || "50% 30%", zoom = spec.zoom || 1, off = spec.offset || [0, 0];
// the frame must still cover the canvas after the shift: zoom >= 1 + |offset_y| / height (for focus 50% 0%)
if (!containBlur && Math.abs(off[1]) > (zoom - 1) * H * (focus.includes("0%") && !focus.includes("100%") ? 1 : 0.5) + 1) console.error(`warning: offset ${off[1]} px with zoom ${zoom} may leave an empty strip at the edge: raise zoom (about ${(1 + Math.abs(off[1]) / H).toFixed(2)} for focus "50% 0%") and look at the render`);
const bg = containBlur
  ? `<img class="clip bgblur" src="assets/frame${ext}" data-start="0" data-duration="1" data-track-index="0" alt="" />
     <img class="clip fg" src="assets/frame${ext}" data-start="0" data-duration="1" data-track-index="1" alt="" />`
  : `<img class="clip bgimg" src="assets/frame${ext}" data-start="0" data-duration="1" data-track-index="0" alt="" />`;
const scrimOpacity = spec.scrim ?? 0.55, vig = spec.vignette ?? 0.3;
const scrimDir = landscape ? "to right" : pos === "top" ? "to bottom" : "to top";
const scrimBox = landscape ? "left:0; top:0; width:62%; height:100%;" : pos === "center" ? "left:0; top:0; width:100%; height:100%; opacity:0.35;" : `left:0; ${pos === "top" ? "top" : "bottom"}:0; width:100%; height:75%;`;

// ---- text and shapes (omitted with --plain) ----
let textHtml = "", extrasHtml = "";
if (!plain) {
  if (layout === "number") {
    textHtml = `<div class="t">${spec.number ? `<div class="num">${words(spec.number)}</div>` : ""}<div class="lab">${words(text)}</div>${sub ? `<div class="sub">${esc(sub)}</div>` : ""}</div>`;
  } else {
    textHtml = `<div class="t">${sub ? `<div class="sub top">${esc(sub)}</div>` : ""}<div class="hook">${words(text)}</div></div>`;
  }
  for (const e of spec.extras || []) {
    const col = e.color || accent;
    if (e.type === "arrow") {
      const s = e.size || 220;
      extrasHtml += `<svg class="x" style="left:${e.x - s / 2}px; top:${e.y - s / 2}px; width:${s}px; height:${s}px; transform: rotate(${e.rotate || 0}deg);" viewBox="0 0 100 100"><path d="M10 50 H70 M48 24 L76 50 L48 76" fill="none" stroke="${col}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    } else if (e.type === "circle") {
      const r = e.r || 150;
      extrasHtml += `<div class="x" style="left:${e.x - r}px; top:${e.y - r}px; width:${2 * r}px; height:${2 * r}px; border:${e.stroke || 12}px solid ${col}; border-radius:50%; box-shadow: 0 0 0 3px rgba(0,0,0,0.35);"></div>`;
    } else if (e.type === "badge") {
      extrasHtml += `<div class="x badge" style="left:${e.x}px; top:${e.y}px; background:${col}; color:${style.accent_text};">${esc(e.text || "")}</div>`;
    } else if (e.type === "bar") {
      extrasHtml += `<div class="x" style="left:${e.x}px; top:${e.y}px; width:${e.w || 400}px; height:${e.h || 14}px; background:${col}; border-radius:8px;"></div>`;
    } else die(`unknown extra type '${e.type}' (use arrow, circle, badge, bar)`);
  }
}

const html = `<!doctype html>
<html lang="en" data-resolution="${landscape ? "landscape" : "portrait"}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; background: #000; }
      #root { position: relative; width: ${W}px; height: ${H}px; overflow: hidden; background: #000; font-family: "${style.font_family}", sans-serif; }
      .bgimg { position: absolute; left: 0; top: 0; width: ${W}px; height: ${H}px; object-fit: cover; object-position: ${focus}; transform: translate(${off[0]}px, ${off[1]}px) scale(${zoom}); transform-origin: ${focus}; filter: ${filter}; }
      .bgblur { position: absolute; left: -60px; top: -60px; width: ${W + 120}px; height: ${H + 120}px; object-fit: cover; filter: blur(34px) brightness(0.55) saturate(1.2); }
      .fg { position: absolute; ${landscape ? `right: 110px; top: 0; height: ${H}px; width: auto;` : `left: 0; top: 0; width: ${W}px; height: auto;`} filter: ${filter}; ${landscape ? "" : "object-fit: contain;"} }
      .scrim { position: absolute; ${scrimBox} background: linear-gradient(${scrimDir}, rgba(4,6,10,${scrimOpacity}) 0%, rgba(4,6,10,${scrimOpacity * 0.7}) 50%, rgba(4,6,10,0) 100%); }
      .vig { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 45%, rgba(0,0,0,0) 55%, rgba(0,0,0,${vig}) 100%); }
      .t { position: absolute; ${textCss} display: flex; flex-direction: column; gap: 14px; color: ${style.color}; font-weight: ${style.font_weight}; ${style.uppercase ? "text-transform: uppercase;" : ""} line-height: 1.02; letter-spacing: 0.01em; ${stroke} text-shadow: ${style.shadow}; }
      .hook { font-size: ${size}px; text-wrap: balance; }
      .num { font-size: ${size * 3.1}px; line-height: 0.95; }
      .lab { font-size: ${size * 0.72}px; }
      .sub { font-size: ${Math.round(size * 0.34)}px; font-weight: 500; letter-spacing: 0.12em; color: ${style.color}; opacity: 0.92; -webkit-text-stroke: 0; text-shadow: 0 3px 10px rgba(0,0,0,0.6); }
      .w { display: inline-block; }
      ${emCss}
      .x { position: absolute; filter: drop-shadow(0 6px 14px rgba(0,0,0,0.5)); }
      .badge { padding: 10px 26px 12px; border-radius: 14px; font-weight: 700; font-size: 56px; letter-spacing: 0.06em; text-transform: uppercase; font-family: "${style.font_family}", sans-serif; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="1" data-width="${W}" data-height="${H}">
      ${bg}
      <div class="scrim"></div>
      <div class="vig"></div>
      ${textHtml}
      ${extrasHtml}
    </div>
    <script>
      const tl = gsap.timeline({ paused: true });
      // fit the hook inside the safe width (HyperFrames' text fitter, as the captions do)
      const fit = window.__hyperframes && window.__hyperframes.fitTextFontSize;
      document.querySelectorAll(".hook, .lab").forEach((el) => {
        if (!fit) return;
        const r = fit(el.textContent${style.uppercase ? ".toUpperCase()" : ""}, { fontFamily: "${style.font_family}", fontWeight: ${style.font_weight}, baseFontSize: parseFloat(getComputedStyle(el).fontSize), minFontSize: 60, maxWidth: ${landscape ? 1000 : 800} * 1.9 });
        if (r && r.fontSize) el.style.fontSize = Math.min(parseFloat(getComputedStyle(el).fontSize), r.fontSize) + "px";
      });
      window.__timelines["main"] = tl;
      tl.seek(0);
    </script>
  </body>
</html>
`;
writeFileSync(join(projectDir, "index.html"), html);
console.log(`wrote ${fwd(join(projectDir, "index.html"))} (${W}x${H}, ${plain ? "plain backdrop" : `${layout}, look '${preset}'`}). Next: npx hyperframes check, then snapshot --at 0.1 --no-end`);
