#!/usr/bin/env node
// Move an older flat project (raw/ b-roll/ music/ sfx/ references/ exports/ work/ docs/ studio/ editing-rules.md) into the
// current folder layout (see lib/layout.mjs). Run it from the project's top folder. It moves files, it never deletes one.
//
// Usage:
//   node <SKILL_DIR>/scripts/migrate-project.mjs --check [--json]        show the new layout and exactly what would move (changes nothing)
//   node <SKILL_DIR>/scripts/migrate-project.mjs --apply --yes [--name "gym tips"] [--series "Road to sub 140" [--episode 3]] [--date 2026-12-15]
//   node <SKILL_DIR>/scripts/migrate-project.mjs --undo                  put everything back exactly as it was
//   node <SKILL_DIR>/scripts/migrate-project.mjs --decline               "not now": remember it so the prompt does not come back every session
// What happens: the project's current edit becomes ONE reel (or one episode of a series) in its own folder:
//   raw/ -> <reel>/footage/   work/ -> <reel>/behind-the-scenes/   exports/ -> <reel>/final-videos/   studio/ -> <reel>/video-series/
//   b-roll/ music/ sfx/ references/ -> library/   editing-rules.md and docs/ (styleguide, pack, learnings) -> my-style/
// Paths written inside the plans (raw/x.mp4, work/stage1/..., exports/...) are updated only where the file exists at its new place.
// Words in editing-rules.md that name the old folders are updated in the same way; the original is kept in the undo backup.
// Safe by design: every move is logged in .reel-edit-migration/log.json; if one move fails (a file open in another program, which
// Windows does not allow) everything already moved is put back, and nothing is half-done. Works the same on Windows and macOS.
// Cross-platform: Node only.
import { existsSync, mkdirSync, renameSync, readdirSync, readFileSync, writeFileSync, statSync, rmdirSync, rmSync, appendFileSync, copyFileSync } from "node:fs";
import { dirname, join, relative, basename, extname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs, die, SKILL_REL } from "./lib/common.mjs";
import { layout, NAMES, LAYOUT_VERSION, slugify, today, listDirs } from "./lib/layout.mjs";

const args = parseArgs(process.argv.slice(2), ["check", "apply", "yes", "undo", "decline", "json"]);
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = process.cwd();
const LOGDIR = join(ROOT, ".reel-edit-migration"), LOGFILE = join(LOGDIR, "log.json"), BACKUP = join(LOGDIR, "backup");
const DECLINE = join(ROOT, ".reel-edit-layout.json");
const fwd = (p) => String(p).split("\\").join("/");
const R = (p) => resolve(ROOT, p);
const readText = (p) => readFileSync(p, "utf8");
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// ---------- undo ----------
if (args.has("undo")) {
  if (!existsSync(LOGFILE)) die("Nothing to undo: no migration log (.reel-edit-migration/log.json) here.");
  const log = JSON.parse(readText(LOGFILE));
  for (const f of [...log.rewritten].reverse()) { const b = join(BACKUP, f.backup); if (existsSync(b)) copyFileSync(b, R(f.file)); }
  for (const f of [...log.created_files].reverse()) rmSync(R(f), { force: true });
  if (log.gitignore_block) { const g = R(".gitignore"); if (existsSync(g)) { const t = readText(g); const i = t.indexOf(log.gitignore_block); if (i >= 0) writeFileSync(g, t.slice(0, i) + t.slice(i + log.gitignore_block.length)); } }
  for (const m of [...log.moves].reverse()) { if (existsSync(R(m.to))) { mkdirSync(dirname(R(m.from)), { recursive: true }); renameSync(R(m.to), R(m.from)); } }
  for (const d of [...log.created_dirs].reverse()) { try { rmdirSync(R(d)); } catch { /* not empty or already gone: leave it */ } }
  renameSync(LOGDIR, join(ROOT, `.reel-edit-migration-undone-${Date.now()}`));
  console.log("Undone: your folders are back as they were.");
  process.exit(0);
}
if (args.has("decline")) {
  writeFileSync(DECLINE, JSON.stringify({ declined_layout_version: LAYOUT_VERSION, date: today(), note: "The person chose to keep the older folder layout. Delete this file to be offered the new one again." }, null, 2) + "\n");
  console.log("Noted: the older layout stays. You can switch any time with migrate-project.mjs --check.");
  process.exit(0);
}

// ---------- plan ----------
const L = layout();
if (L.kind !== "legacy") {
  console.log(L.kind === "none" ? "This folder is not a reel-edit project (nothing to migrate)." : `Already on the current folder layout (version ${L.version}). Nothing to do.`);
  process.exit(0);
}
if (existsSync(LOGFILE)) die("A migration was already applied here (.reel-edit-migration/log.json). Undo it first with --undo if you want to run it again.");

const state = existsSync("work/state.json") ? (() => { try { return JSON.parse(readText("work/state.json")); } catch { return null; } })() : null;
const exportsList = existsSync("exports") ? readdirSync("exports").filter((n) => /\.(mp4|mov|m4v)$/i.test(n)) : [];
const nameGuess = args.opt("name", null) || state?.slug || (exportsList[0] ? exportsList[0].replace(/_v\d+.*$/i, "").replace(/\.\w+$/, "") : null) || basename(ROOT);
const slug = slugify(nameGuess) || "my-reel";
const seriesName = args.opt("series", null);
let reelRel, episode = null, seriesSlug = null;
if (seriesName) {
  seriesSlug = slugify(seriesName);
  const sdir = join("series", seriesSlug);
  const eps = listDirs(join(sdir, NAMES.episodes)).map((d) => /^ep-(\d+)/.exec(d)).filter(Boolean).map((m) => Number(m[1]));
  episode = args.opt("episode", null) ? args.num("episode") : (eps.length ? Math.max(...eps) : 0) + 1;
  reelRel = fwd(join(sdir, NAMES.episodes, `ep-${String(episode).padStart(2, "0")}-${slug}`));
} else {
  const date = args.opt("date", today());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) die("--date must look like 2026-12-15.");
  reelRel = fwd(join(NAMES.oneOff, `${date}-${slug}`));
}
const upFromReel = relative(R(reelRel), ROOT) || ".";                    // from the reel folder back to the project root
const fromReel = (p) => fwd(join(upFromReel, p));
const MOVES = [
  ["raw", `${reelRel}/${NAMES.footage}`], ["work", `${reelRel}/${NAMES.work}`], ["exports", `${reelRel}/${NAMES.finals}`], ["studio", `${reelRel}/${NAMES.video}`],
  ["b-roll", `${NAMES.library}/${NAMES.libBroll}`], ["music", `${NAMES.library}/${NAMES.libMusic}`], ["sfx", `${NAMES.library}/${NAMES.libSfx}`], ["references", `${NAMES.library}/${NAMES.libRefs}`],
  ["editing-rules.md", `${NAMES.myStyle}/${NAMES.rules}`],
];
// docs/: known files get friendly names, anything else keeps its name inside my-style/
const DOCS_MAP = { "learnings.md": NAMES.whatWorked, "learnings.json": "what-worked.json", frames: "style-frames" };
if (existsSync("docs")) for (const n of readdirSync("docs")) MOVES.push([`docs/${n}`, `${NAMES.myStyle}/${DOCS_MAP[n] || n}`]);
const moves = MOVES.filter(([from]) => existsSync(from));
const problems = [];
for (const [from, to] of moves) if (existsSync(to) && !(statSync(to).isDirectory() && readdirSync(to).length === 0)) problems.push(`${to} already exists (needed for ${from})`);
if (!moves.length) problems.push("No old folders found to move.");
if (existsSync(reelRel)) problems.push(`${reelRel} already exists`);

// where each old path prefix lives afterwards, as seen FROM the reel folder (that is where scripts run)
const REWRITE = [
  ["raw/", `${NAMES.footage}/`], ["work/", `${NAMES.work}/`], ["exports/", `${NAMES.finals}/`], ["studio/", `${NAMES.video}/`],
  ["b-roll/", fromReel(`${NAMES.library}/${NAMES.libBroll}/`)], ["music/", fromReel(`${NAMES.library}/${NAMES.libMusic}/`)], ["sfx/", fromReel(`${NAMES.library}/${NAMES.libSfx}/`)], ["references/", fromReel(`${NAMES.library}/${NAMES.libRefs}/`)],
  ["docs/styleguide.md", fromReel(`${NAMES.myStyle}/${NAMES.styleguide}`)], ["docs/pack.json", fromReel(`${NAMES.myStyle}/${NAMES.pack}`)], ["docs/learnings.md", fromReel(`${NAMES.myStyle}/${NAMES.whatWorked}`)], ["docs/learnings.json", fromReel(`${NAMES.myStyle}/what-worked.json`)],
  ["editing-rules.md", fromReel(`${NAMES.myStyle}/${NAMES.rules}`)],
];
// a path has a slash (a bare word such as "music" or "work" in a transcript must never match) or is the rules file itself
const PATH_LIKE = /^(?:(?:raw|work|exports|b-roll|music|sfx|studio|references|docs)\/[^\n"\\]*|editing-rules\.md)$/;
function newPathFor(s) {
  if (!PATH_LIKE.test(s)) return null;
  for (const [oldP, newP] of REWRITE) {
    if (s.startsWith(oldP)) return newP + s.slice(oldP.length);
  }
  return null;
}
// the file or folder a path string names must exist today (before the move) or at its new place (after it), or it is left alone
const existedBefore = (s) => existsSync(R(s));

// JSON files whose path strings can need updating (the working folder and the video project)
function* jsonFiles(dir) {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* jsonFiles(p);
    else if (extname(e.name).toLowerCase() === ".json" && statSync(p).size < 40 * 1024 * 1024) yield p;
  }
}
function rewriteJson(text, exists) {
  let n = 0;
  const walk = (v) => {
    if (typeof v === "string") { const np = newPathFor(v); if (np && exists(v)) { n++; return np; } return v; }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = walk(x); return o; }
    return v;
  };
  let parsed; try { parsed = JSON.parse(text.replace(/^\uFEFF/, "")); } catch { return { text, n: 0 }; }
  const out = walk(parsed);
  return { text: n ? JSON.stringify(out, null, 2) + "\n" : text, n };
}
// folder words in the person's rules file
const RULE_EDITS = [["`raw/`", `\`${NAMES.footage}/\``], ["`exports/`", `\`${NAMES.finals}/\``], ["`docs/styleguide.md`", `\`${NAMES.myStyle}/${NAMES.styleguide}\``], ["`studio/`", `\`${NAMES.video}/\``], ["`work/`", `\`${NAMES.work}/\``], ["`music/`", `\`${NAMES.library}/${NAMES.libMusic}/\``], ["`sfx/`", `\`${NAMES.library}/${NAMES.libSfx}/\``]];
const countRuleEdits = (t) => RULE_EDITS.reduce((n, [a]) => n + (t.split(a).length - 1), 0);

// dry-run numbers
let jsonToUpdate = 0, jsonFilesTouched = 0;
for (const dir of ["work", "studio"]) for (const f of jsonFiles(dir)) { const r = rewriteJson(readText(f), existedBefore); if (r.n) { jsonFilesTouched++; jsonToUpdate += r.n; } }
const rulesText = existsSync("editing-rules.md") ? readText("editing-rules.md") : "";
const ruleEdits = countRuleEdits(rulesText);
const longest = Math.max(0, ...moves.map(([f, t]) => (resolve(ROOT, t).length + 90)));
const warnings = [];
if (process.platform === "win32" && longest > 240) warnings.push("Some paths will be long (over 240 characters). Windows may refuse them: pick a shorter --name, or move the project closer to the drive root.");
const tree = [
  "my-style/            rules, styleguide, pack, what worked",
  "library/             b-roll, music, sound-effects, style-references",
  `${reelRel}/`, "  footage/ b-roll/ final-videos/ video-series/ behind-the-scenes/",
];

if (args.has("check") || !args.has("apply")) {
  const report = { update_available: true, layout_version_now: 1, layout_version_new: LAYOUT_VERSION, reel: reelRel, series: seriesSlug, episode, moves: moves.map(([from, to]) => ({ from, to })), path_strings_to_update: jsonToUpdate, json_files_touched: jsonFilesTouched, folder_words_to_update_in_rules: ruleEdits, new_layout: tree, problems, warnings,
    declined_earlier: existsSync(DECLINE), nothing_deleted: true, undo: `node ${SKILL_REL}/scripts/migrate-project.mjs --undo` };
  if (args.has("json")) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`The newer folder layout (version ${LAYOUT_VERSION}) puts each reel in its own folder, with your style and shared library beside them:\n`);
    for (const t of tree) console.log("  " + t);
    console.log(`\nWhat would move (nothing is deleted; every move can be undone):`);
    for (const [f, t] of moves) console.log(`  ${f}  ->  ${t}`);
    console.log(`\nPaths inside plans to update: ${jsonToUpdate} in ${jsonFilesTouched} file(s). Folder words in editing-rules.md: ${ruleEdits}.`);
    for (const w of warnings) console.log(`warning: ${w}`);
    for (const p of problems) console.log(`PROBLEM: ${p}`);
    console.log(`\nClose any program that has files from this project open (a video preview, the HyperFrames studio, a Finder or Explorer window inside raw/ or studio/); Windows will not move open files.`);
    console.log(`To go ahead: node ${SKILL_REL}/scripts/migrate-project.mjs --apply --yes [--name "<reel name>"] [--series "<series name>"]`);
  }
  process.exit(problems.length ? 1 : 0);
}

// ---------- apply ----------
if (!args.has("yes")) die("Nothing was changed. Run again with --apply --yes once you have said yes.", 2);
if (problems.length) die(`Not applied:\n- ${problems.join("\n- ")}`);
mkdirSync(BACKUP, { recursive: true });
const log = { from_version: 1, to_version: LAYOUT_VERSION, date: today(), moves: [], created_dirs: [], created_files: [], rewritten: [], gitignore_block: null };
const saveLog = () => writeFileSync(LOGFILE, JSON.stringify(log, null, 2) + "\n");
const mkdirLogged = (d) => { const parts = fwd(d).split("/"); let cur = ""; for (const p of parts) { cur = cur ? `${cur}/${p}` : p; if (!existsSync(R(cur))) { mkdirSync(R(cur)); log.created_dirs.push(cur); } } };
function mv(from, to) {
  // test hook: pretend this folder is open in another program (what Windows reports as EBUSY)
  if (process.env.REEL_EDIT_MIGRATE_FAIL === from) { const e = new Error("simulated: in use"); e.code = "EBUSY"; throw e; }
  for (let i = 0; ; i++) {
    try { renameSync(R(from), R(to)); return; }
    catch (e) { if (["EBUSY", "EPERM", "EACCES", "ENOTEMPTY"].includes(e.code) && i < 3) { sleepSync(500); continue; } throw e; }
  }
}
function rollback(why) {
  console.error(`A move failed (${why}). Putting everything back ...`);
  for (const m of [...log.moves].reverse()) { try { if (existsSync(R(m.to))) renameSync(R(m.to), R(m.from)); } catch (e) { console.error(`  could not restore ${m.from}: ${e.message}`); } }
  for (const d of [...log.created_dirs].reverse()) { try { rmdirSync(R(d)); } catch { /* leave */ } }
  rmSync(LOGDIR, { recursive: true, force: true });
}
try {
  saveLog();
  for (const [from, to] of moves) {
    mkdirLogged(dirname(to));
    if (existsSync(R(to))) rmdirSync(R(to)); // an empty folder in the way (checked above)
    mv(from, to); log.moves.push({ from, to }); saveLog();
  }
} catch (e) {
  rollback(e.code ? `${e.code} on a file or folder that is in use` : e.message);
  die(e.code === "EBUSY" || e.code === "EPERM" || e.code === "EACCES" ? "Nothing was changed. Close any program that has files from this project open (video preview, the HyperFrames studio, a File Explorer or Finder window inside the project) and run it again." : `Nothing was changed. ${e.message}`);
}
// from here on nothing can strand the project: the moves are done and logged
for (const d of [`${reelRel}/${NAMES.footage}`, `${reelRel}/${NAMES.broll}`, `${reelRel}/${NAMES.finals}`, `${reelRel}/${NAMES.work}`, `${NAMES.library}/${NAMES.libBroll}`, `${NAMES.library}/${NAMES.libMusic}`, `${NAMES.library}/${NAMES.libSfx}`, `${NAMES.library}/${NAMES.libRefs}`, NAMES.oneOff, NAMES.series]) mkdirLogged(d);
try { if (existsSync("docs") && !readdirSync("docs").length) rmdirSync("docs"); } catch { /* leave it */ }
// the reel's own record
const reelJson = `${reelRel}/${NAMES.work}/${NAMES.reel}`;
writeFileSync(R(reelJson), JSON.stringify({ title: nameGuess, slug, created: today(), kind: seriesSlug ? "episode" : "one-off", series: seriesSlug, episode, pack: (() => { try { return JSON.parse(readText(R(`${NAMES.myStyle}/${NAMES.pack}`))).name; } catch { return null; } })(), status: state?.approved?.length ? "in_progress" : "in_progress", layout_version: LAYOUT_VERSION, cold_open_before_intro: null, choices: {}, defaults_from_last_reel: null, migrated_from_layout: 1 }, null, 2) + "\n");
log.created_files.push(reelJson);
if (seriesSlug) {
  // the series scaffold, through the same code path as new-reel
  const sd = join("series", seriesSlug);
  if (!existsSync(R(join(sd, NAMES.seriesFile)))) {
    for (const d of [NAMES.seriesStyle, NAMES.brand]) mkdirLogged(fwd(join(sd, d)));
    const files = { [join(sd, NAMES.seriesFile)]: JSON.stringify({ name: seriesName, slug: seriesSlug, created: today(), layout_version: LAYOUT_VERSION, episode_label: "Ep {n}", intro: null, outro: null, sting: null, cold_open_before_intro: "ask" }, null, 2) + "\n",
      [join(sd, NAMES.seriesStyle, NAMES.rules)]: `# ${seriesName}: rules for this series\n\nOnly the lines you put here override my-style/${NAMES.rules}.\n`,
      [join(sd, NAMES.brand, "README.txt")]: "Put this series' intro, outro, sting and logo here. They are used as they are, never regenerated.\n",
      [join(sd, NAMES.whatWorked)]: `# What worked in ${seriesName}\n\nRetention findings across the episodes are added here (only after you agree).\n` };
    for (const [f, c] of Object.entries(files)) { writeFileSync(R(f), c); log.created_files.push(fwd(f)); }
  }
}
// plans: update path strings that name a file that is now at its new place
const backupFile = (file) => { const b = fwd(file).replace(/[/:]/g, "__"); copyFileSync(R(file), join(BACKUP, b)); log.rewritten.push({ file: fwd(file), backup: b }); };
const afterExists = (s) => { const np = newPathFor(s); return np ? existsSync(resolve(R(reelRel), np)) : false; };
let updated = 0;
for (const dir of [`${reelRel}/${NAMES.work}`, `${reelRel}/${NAMES.video}`]) for (const f of jsonFiles(R(dir))) {
  const file = fwd(relative(ROOT, f));
  const r = rewriteJson(readText(f), afterExists);
  if (r.n) { backupFile(file); writeFileSync(f, r.text); updated += r.n; }
}
// the person's rules: folder words
const rulesPath = `${NAMES.myStyle}/${NAMES.rules}`;
let ruleChanged = 0;
if (existsSync(R(rulesPath))) {
  let t = readText(R(rulesPath));
  const before = t;
  for (const [a, b] of RULE_EDITS) { ruleChanged += t.split(a).length - 1; t = t.split(a).join(b); }
  if (t !== before) { backupFile(rulesPath); writeFileSync(R(rulesPath), t); }
}
// the project marker, START-HERE and .gitignore, through init-project (it never overwrites)
const init = spawnSync(process.execPath, [join(HERE, "init-project.mjs"), "--no-sfx", "--no-rules"], { cwd: ROOT, encoding: "utf8" });
for (const f of [`${NAMES.myStyle}/${NAMES.project}`, NAMES.startHere]) if (existsSync(R(f)) && !log.created_files.includes(f)) log.created_files.push(f);
if (existsSync(R(".gitignore"))) {
  const g = readText(R(".gitignore"));
  if (!g.includes(`**/${NAMES.footage}/`)) {
    // the person's own ignore rules for old paths (third-party frames, backups ...) follow the files to where they now are
    const carried = [];
    for (const raw of g.split(/\r?\n/)) {
      const ln = raw.trim(); let m;
      if (!ln || ln.startsWith("#") || ln.startsWith("!")) continue;
      if ((m = /^(?:\/)?work\/(.+)$/.exec(ln))) carried.push(`**/${NAMES.work}/${m[1]}`);
      else if ((m = /^(?:\/)?studio\/(.+)$/.exec(ln))) carried.push(`**/${NAMES.video}/${m[1]}`);
      else if ((m = /^(?:\/)?docs\/(.+)$/.exec(ln))) carried.push(`${NAMES.myStyle}/${DOCS_MAP[m[1].replace(/\/$/, "")] ? DOCS_MAP[m[1].replace(/\/$/, "")] + (m[1].endsWith("/") ? "/" : "") : m[1]}`);
    }
    const block = `\n# reel-edit layout ${LAYOUT_VERSION}\n${[...new Set([...carried, `${NAMES.library}/${NAMES.libBroll}/`, `${NAMES.library}/${NAMES.libMusic}/`, `${NAMES.library}/${NAMES.libSfx}/`, `**/${NAMES.footage}/`, `**/${NAMES.finals}/`, `**/${NAMES.attempts}/`, `**/${NAMES.video}/assets/`, `**/${NAMES.video}/node_modules/`, `**/${NAMES.work}/**/*.mp4`, `**/${NAMES.work}/**/*.wav`])].join("\n")}\n`;
    appendFileSync(R(".gitignore"), block); log.gitignore_block = block;
  }
}
saveLog();
rmSync(DECLINE, { force: true });
const out = { migrated: true, reel: reelRel, series: seriesSlug, episode, moved: log.moves.length, path_strings_updated: updated, folder_words_updated_in_rules: ruleChanged,
  run_scripts_from: reelRel, next: `cd ${reelRel}` + "  (run every script from inside the reel folder)", undo: `node ${SKILL_REL}/scripts/migrate-project.mjs --undo`, init_note: init.status === 0 ? null : (init.stderr || "").split("\n")[0] };
console.log(JSON.stringify(out, null, 2));
