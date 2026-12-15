#!/usr/bin/env node
// Start a new reel (or the next episode of a series) in its own folder. Creates folders only: nothing is moved, changed or deleted.
//
// Usage (anywhere inside a reel-edit project):
//   node <SKILL_DIR>/scripts/new-reel.mjs "gym tips" [--pack <name>] [--date YYYY-MM-DD]      a one-off reel: one-off-reels/<date>-gym-tips/
//   node <SKILL_DIR>/scripts/new-reel.mjs --new-series "Road to sub 140" [--episode-label "Ep {n}"]   a series: series/road-to-sub-140/
//   node <SKILL_DIR>/scripts/new-reel.mjs "first long run" --series road-to-sub-140                  its next episode: .../episodes/ep-03-first-long-run/
//   node <SKILL_DIR>/scripts/new-reel.mjs --list                                              every reel and episode with its status and final videos
//   node <SKILL_DIR>/scripts/new-reel.mjs --restart [--slim]                                  (run inside a reel) start this reel over: see "restart" below
//   node <SKILL_DIR>/scripts/new-reel.mjs --restore <attempt>                                 (run inside a reel) bring an earlier attempt back
// Each reel folder holds footage/ b-roll/ final-videos/ behind-the-scenes/ (the editable video, video-series/, is created in Stage 2).
// behind-the-scenes/reel.json records the title, the series and episode number, the pack and the status; state.json (resume point) sits beside it.
// A new reel starts from the choices of the previous reel in the same place ("same as last time?"): they are copied into reel.json as
// defaults_from_last_reel for the agent to offer, never applied silently.
// restart: moves behind-the-scenes/ and video-series/ into earlier-attempts/<time>/ (footage/ and final-videos/ stay) and starts fresh;
// --slim then deletes only the heavy re-creatable media (video, audio, images) inside that earlier attempt. Nothing else is ever deleted.
import { existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync, renameSync, statSync, rmSync } from "node:fs";
import { join, resolve, relative, extname, basename } from "node:path";
import { parseArgs, die, SKILL_REL } from "./lib/common.mjs";
import { layout, findProjectRoot, findReelDir, NAMES, LAYOUT_VERSION, reelFolders, slugify, today, listDirs } from "./lib/layout.mjs";

const args = parseArgs(process.argv.slice(2), ["list", "restart", "slim", "json"]);
const fwd = (p) => String(p).split("\\").join("/");
const root = findProjectRoot();
const L0 = layout();
if (!root) {
  if (L0.kind === "legacy") die(`This is an older flat project (raw/, work/, exports/ ...). New reels need the newer layout: node ${SKILL_REL}/scripts/migrate-project.mjs --check`);
  die(`No reel-edit project here. Set one up first (in the folder you want to use): node ${SKILL_REL}/scripts/init-project.mjs`);
}
const rel = (abs) => fwd(relative(process.cwd(), abs)) || ".";
const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
const writeJson = (p, o) => writeFileSync(p, JSON.stringify(o, null, 2) + "\n");
const at = (...p) => join(root, ...p);
const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };

function allReels() {
  const out = [];
  for (const d of listDirs(at(NAMES.oneOff))) out.push(join(at(NAMES.oneOff), d));
  for (const s of listDirs(at(NAMES.series))) for (const e of listDirs(join(at(NAMES.series), s, NAMES.episodes))) out.push(join(at(NAMES.series), s, NAMES.episodes, e));
  return out.filter((d) => existsSync(join(d, NAMES.work, NAMES.reel)));
}
const finalsOf = (dir) => { const f = join(dir, NAMES.finals); return existsSync(f) ? readdirSync(f).filter((n) => /\.(mp4|mov|m4v)$/i.test(n)) : []; };

// ---------- --list ----------
if (args.has("list")) {
  const rs = allReels();
  if (!rs.length) { console.log("No reels yet. Start one: new-reel.mjs \"<name>\""); process.exit(0); }
  const rows = rs.map((d) => { const r = readJson(join(d, NAMES.work, NAMES.reel)) || {}; return { folder: rel(d), title: r.title || basename(d), series: r.series || null, episode: r.episode ?? null, status: r.status || "unknown", final_videos: finalsOf(d).length, created: r.created || null }; });
  if (args.has("json")) console.log(JSON.stringify(rows, null, 2));
  else for (const r of rows) console.log(`${r.status.padEnd(12)} ${r.folder}  (${r.final_videos} final video${r.final_videos === 1 ? "" : "s"}${r.series ? `, series ${r.series}` : ""})`);
  process.exit(0);
}

// ---------- restart / restore: inside a reel ----------
if (args.has("restart") || args.opt("restore", null)) {
  const reelDir = findReelDir(process.cwd(), root);
  if (!reelDir) die("Run this inside a reel folder (one that has behind-the-scenes/reel.json).");
  const attemptsDir = join(reelDir, NAMES.attempts);
  const HEAVY = new Set([".mp4", ".mov", ".mkv", ".wav", ".f32", ".jpg", ".jpeg", ".png", ".webm"]);
  const slim = (dir) => { let n = 0; const walk = (d) => { for (const name of readdirSync(d)) { const p = join(d, name), st = statSync(p); if (st.isDirectory()) { if (name === "node_modules") { rmSync(p, { recursive: true, force: true }); n++; } else walk(p); } else if (HEAVY.has(extname(name).toLowerCase())) { rmSync(p, { force: true }); n++; } } }; walk(dir); return n; };
  if (args.has("restart")) {
    const moves = [NAMES.work, NAMES.video].filter((n) => existsSync(join(reelDir, n)));
    const dest = join(attemptsDir, stamp());
    mkdirSync(dest, { recursive: true });
    const reelJson = readJson(join(reelDir, NAMES.work, NAMES.reel)) || {};
    for (const n of moves) renameSync(join(reelDir, n), join(dest, n));
    mkdirSync(join(reelDir, NAMES.work), { recursive: true });
    // the reel keeps its identity; the work starts empty
    writeJson(join(reelDir, NAMES.work, NAMES.reel), { ...reelJson, status: "in_progress", restarted: stamp(), attempts: (reelJson.attempts || 0) + 1 });
    writeJson(join(reelDir, NAMES.work, "state.json"), { slug: reelJson.slug, stage: 0, approved: [], files: {}, version: 0, status: "in_progress", layout_version: LAYOUT_VERSION });
    let freed = 0; if (args.has("slim")) freed = slim(dest);
    console.log(JSON.stringify({ restarted: rel(reelDir), moved_to: rel(dest), moved: moves, kept: [NAMES.footage, NAMES.finals, NAMES.broll].filter((n) => existsSync(join(reelDir, n))), slimmed_files: args.has("slim") ? freed : null, note: "Nothing was deleted" + (args.has("slim") ? " except heavy media inside the earlier attempt." : ".") + ` Bring it back with: new-reel.mjs --restore ${basename(dest)}` }, null, 2));
  } else {
    const name = args.opt("restore");
    const src = join(attemptsDir, name);
    if (!existsSync(src)) die(`No earlier attempt '${name}'. Available: ${listDirs(attemptsDir).join(", ") || "none"}`);
    // the current work goes to a new attempt first, so restoring never loses anything
    const dest = join(attemptsDir, stamp() + "_before-restore");
    mkdirSync(dest, { recursive: true });
    for (const n of [NAMES.work, NAMES.video]) if (existsSync(join(reelDir, n))) renameSync(join(reelDir, n), join(dest, n));
    for (const n of [NAMES.work, NAMES.video]) if (existsSync(join(src, n))) renameSync(join(src, n), join(reelDir, n));
    console.log(JSON.stringify({ restored: name, into: rel(reelDir), previous_work_saved_as: rel(dest), note: "Heavy media removed by --slim is not restored; re-create it by re-running the stage that made it." }, null, 2));
  }
  process.exit(0);
}

// ---------- a new series ----------
const prefs = (dir) => readJson(join(dir, NAMES.work, NAMES.reel))?.choices || {};
if (args.opt("new-series", null)) {
  const name = String(args.opt("new-series")), slug = slugify(name);
  if (!slug) die("Give the series a name with letters or digits.");
  const sd = at(NAMES.series, slug);
  if (existsSync(sd)) die(`A series folder already exists: ${rel(sd)}`);
  for (const d of [NAMES.seriesStyle, NAMES.brand, NAMES.episodes]) mkdirSync(join(sd, d), { recursive: true });
  writeJson(join(sd, NAMES.seriesFile), { name, slug, created: today(), layout_version: LAYOUT_VERSION, episode_label: args.opt("episode-label", "Ep {n}"), intro: null, outro: null, sting: null,
    cold_open_before_intro: "ask", notes: "Put the intro, outro and sting in brand/ and set their file and duration here. cold_open_before_intro: 'ask' (default) asks each episode; true puts the hook before the intro; false puts the intro first." });
  writeFileSync(join(sd, NAMES.seriesStyle, NAMES.rules), `# ${name}: rules for this series\n\nOnly the lines you put here override my-style/${NAMES.rules}. Leave a setting out to keep your general one.\n`);
  writeFileSync(join(sd, NAMES.brand, "README.txt"), "Put this series' intro, outro, sting and logo here. They are used as they are, never regenerated.\n");
  writeFileSync(join(sd, NAMES.whatWorked), `# What worked in ${name}\n\nRetention findings across the episodes are added here (only after you agree).\n`);
  console.log(JSON.stringify({ created_series: rel(sd), next: `node ${SKILL_REL}/scripts/new-reel.mjs "<episode title>" --series ${slug}` }, null, 2));
  process.exit(0);
}

// ---------- a new reel or episode ----------
const title = args.pos[0];
if (!title) die(`Usage: new-reel.mjs "<name>" [--series <slug>] | --new-series "<name>" | --list | --restart | --restore <attempt>`);
const slug = slugify(title);
if (!slug) die("Give the reel a name with letters or digits.");
const seriesSlug = args.opt("series", null);
let dir, episode = null, kind = "one-off", seriesDir = null;
if (seriesSlug) {
  seriesDir = at(NAMES.series, slugify(seriesSlug));
  if (!existsSync(join(seriesDir, NAMES.seriesFile))) die(`No series '${seriesSlug}'. Existing: ${listDirs(at(NAMES.series)).join(", ") || "none"}. Create it: new-reel.mjs --new-series "<name>"`);
  const eps = listDirs(join(seriesDir, NAMES.episodes)).map((d) => /^ep-(\d+)/.exec(d)).filter(Boolean).map((m) => Number(m[1]));
  episode = (eps.length ? Math.max(...eps) : 0) + 1;
  kind = "episode";
  dir = join(seriesDir, NAMES.episodes, `ep-${String(episode).padStart(2, "0")}-${slug}`);
} else {
  const date = args.opt("date", today());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) die("--date must look like 2026-12-15.");
  dir = join(at(NAMES.oneOff), `${date}-${slug}`);
}
if (existsSync(dir)) die(`That reel already exists: ${rel(dir)}`);
// the previous reel in the same place, for "same as last time"
const peers = (seriesDir ? listDirs(join(seriesDir, NAMES.episodes)).map((d) => join(seriesDir, NAMES.episodes, d)) : listDirs(at(NAMES.oneOff)).map((d) => join(at(NAMES.oneOff), d)))
  .filter((d) => existsSync(join(d, NAMES.work, NAMES.reel))).sort();
const last = peers.length ? peers[peers.length - 1] : null;
for (const f of reelFolders()) mkdirSync(join(dir, f), { recursive: true });
const myPack = readJson(at(NAMES.myStyle, NAMES.pack));
const reel = { title, slug, created: today(), kind, series: seriesSlug ? slugify(seriesSlug) : null, episode, pack: args.opt("pack", myPack ? myPack.name : null), status: "in_progress", layout_version: LAYOUT_VERSION,
  cold_open_before_intro: null, choices: {}, defaults_from_last_reel: last ? { from: rel(last), ...prefs(last), pack: readJson(join(last, NAMES.work, NAMES.reel))?.pack ?? null } : null };
writeJson(join(dir, NAMES.work, NAMES.reel), reel);
writeJson(join(dir, NAMES.work, "state.json"), { slug: seriesSlug ? `${slugify(seriesSlug)}_ep${String(episode).padStart(2, "0")}_${slug}` : slug, stage: 0, approved: [], files: {}, version: 0, status: "in_progress", layout_version: LAYOUT_VERSION });
console.log(JSON.stringify({ created: rel(dir), kind, series: reel.series, episode, pack: reel.pack, drop_your_takes_in: rel(join(dir, NAMES.footage)), run_scripts_from: rel(dir), defaults_from_last_reel: reel.defaults_from_last_reel,
  next: "Put the takes in footage/, then tell Claude to edit it. Run every script from inside the reel folder." }, null, 2));
