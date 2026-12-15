#!/usr/bin/env node
// Set up a reel-edit project. Safe to run again: it only adds what is missing and NEVER overwrites a file or touches footage.
//
// Usage (from the folder that should become the project): node <SKILL_DIR>/scripts/init-project.mjs [--pack <name>] [--no-rules] [--no-sfx] [--list-packs] [--legacy]
// Creates the project (layout 2, see lib/layout.mjs):
//   my-style/ (editing-rules.md, styleguide.md, pack.json, project.json), library/ (b-roll, music, sound-effects with a starter set,
//   style-references), one-off-reels/, series/, START-HERE.md and a .gitignore that keeps media out of git.
// Reels live in their own folders: start one with new-reel.mjs.
// --pack <name> starts from that niche pack's rules and styleguide instead of the generic templates and copies its settings to
// my-style/pack.json (see packs/README.md). --list-packs prints the available packs and exits.
// In an OLD flat project (raw/ work/ exports/ ...) it adds only what is missing, in the old layout, and says a newer layout is
// available (migrate-project.mjs). --legacy forces the old flat layout in a new folder.
// Cross-platform: Node only.
import { existsSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, SKILL_REL, listPacks, loadPack } from "./lib/common.mjs";
import { layout, NAMES, LAYOUT_VERSION, projectFolders, fillTemplate, today } from "./lib/layout.mjs";

const args = parseArgs(process.argv.slice(2), ["no-rules", "no-sfx", "list-packs", "legacy"]);
const here = dirname(fileURLToPath(import.meta.url));

if (args.has("list-packs")) {
  for (const n of listPacks()) { const p = loadPack(n); console.log(`${n}\t${p.mode}\t${p.description || p.title || ""}`); }
  process.exit(0);
}
// validate the pack before creating anything, so a typo leaves the folder untouched
const pack = args.opt("pack") ? loadPack(args.opt("pack")) : null;
const packFile = (name, fallback) => (pack && existsSync(join(pack.dir, name)) ? join(pack.dir, name) : join(here, "..", "assets", fallback));
const L = layout();
const legacy = args.has("legacy") || L.kind === "legacy";
const made = [];
const mk = (d) => { if (!existsSync(d)) { mkdirSync(d, { recursive: true }); made.push(`${relative(process.cwd(), d).split("\\").join("/") || d}/`); } };
const copyFilled = (from, to, label, kind) => { writeFileSync(to, fillTemplate(readFileSync(from, "utf8"), kind)); made.push(label); };
const starter = join(here, "..", "assets", "sfx");
const hasSounds = (d) => existsSync(d) && readdirSync(d).some((f) => /\.(wav|mp3|ogg|m4a|flac)$/i.test(f));
const copyStarter = (dest) => {
  if (args.has("no-sfx") || !existsSync(starter) || hasSounds(dest)) return;
  for (const f of readdirSync(starter)) if (!existsSync(join(dest, f))) copyFileSync(join(starter, f), join(dest, f));
  made.push(`${relative(process.cwd(), dest).split("\\").join("/")}/ (starter sound effects)`);
};

if (legacy) {
  // ---- layout 1: flat, as before ----
  for (const d of ["raw", "b-roll", "music", "sfx", "references", "exports", "work", "docs"]) mk(d);
  if (!args.has("no-rules") && !existsSync("editing-rules.md")) copyFilled(packFile("editing-rules.md", "editing-rules.template.md"), "editing-rules.md", pack ? `editing-rules.md (from the ${pack.name} pack)` : "editing-rules.md (from the template)", "legacy");
  if (!args.has("no-rules") && !existsSync(join("docs", "styleguide.md"))) copyFilled(packFile("styleguide.md", "styleguide.template.md"), join("docs", "styleguide.md"), pack ? `docs/styleguide.md (from the ${pack.name} pack)` : "docs/styleguide.md (from the template)", "legacy");
  if (pack && !existsSync(join("docs", "pack.json"))) { copyFileSync(join(pack.dir, "pack.json"), join("docs", "pack.json")); made.push(`docs/pack.json (${pack.name})`); }
  copyStarter("sfx");
  if (!existsSync(".gitignore")) {
    writeFileSync(".gitignore", [
      "# media and intermediates stay out of git; decisions (rules, plans, studio sources) stay in",
      ".DS_Store", "Thumbs.db",
      "raw/", "b-roll/*.mp4", "b-roll/*.mov", "music/", "sfx/", "exports/", "references/",
      "work/**/*.mp4", "work/**/*.mov", "work/**/*.wav", "work/**/*.jpg", "work/**/*.png", "work/broll-frames/",
      "studio/assets/", "studio/node_modules/", "studio/.thumbnails/", "studio/.transcode-cache/", "studio/.waveform-cache/", "studio/.hyperframes/",
      "",
    ].join("\n"));
    made.push(".gitignore");
  }
  console.log(made.length ? `created: ${made.join(", ")}` : "nothing to create: the project is already set up");
  if (L.kind === "legacy" && !args.has("legacy")) console.log(`note: this project uses the older flat folder layout. A newer, friendlier one (a folder per reel, a series level) is available: node ${SKILL_REL}/scripts/migrate-project.mjs --check`);
} else {
  // ---- layout 2: a project with my-style/, library/, one-off-reels/, series/ ----
  const root = L.root || process.cwd();
  const at = (...p) => join(root, ...p);
  for (const d of projectFolders()) mk(at(d));
  const style = at(NAMES.myStyle);
  if (!args.has("no-rules") && !existsSync(join(style, NAMES.rules))) copyFilled(packFile("editing-rules.md", "editing-rules.template.md"), join(style, NAMES.rules), pack ? `${NAMES.myStyle}/${NAMES.rules} (from the ${pack.name} pack)` : `${NAMES.myStyle}/${NAMES.rules} (from the template)`, "reel");
  if (!args.has("no-rules") && !existsSync(join(style, NAMES.styleguide))) copyFilled(packFile("styleguide.md", "styleguide.template.md"), join(style, NAMES.styleguide), pack ? `${NAMES.myStyle}/${NAMES.styleguide} (from the ${pack.name} pack)` : `${NAMES.myStyle}/${NAMES.styleguide} (from the template)`, "reel");
  if (pack && !existsSync(join(style, NAMES.pack))) { copyFileSync(join(pack.dir, "pack.json"), join(style, NAMES.pack)); made.push(`${NAMES.myStyle}/${NAMES.pack} (${pack.name})`); }
  if (!existsSync(join(style, NAMES.project))) {
    writeFileSync(join(style, NAMES.project), JSON.stringify({ layout_version: LAYOUT_VERSION, created: today(), pack: pack ? pack.name : null, note: "Marks this folder as a reel-edit project. Safe to leave alone." }, null, 2) + "\n");
    made.push(`${NAMES.myStyle}/${NAMES.project}`);
  }
  copyStarter(at(NAMES.library, NAMES.libSfx));
  if (!existsSync(at(NAMES.startHere))) {
    writeFileSync(at(NAMES.startHere), `# Start here

This folder is your reel-edit project. Where things go:

- **my-style/**: how you like your reels edited (rules, caption and card style, the niche pack, and what worked). Claude reads it every time.
- **library/**: things you reuse across reels: \`b-roll/\`, \`music/\`, \`sound-effects/\`, \`style-references/\`.
- **one-off-reels/**: one folder per reel.
- **series/**: one folder per series (a recurring show), with an \`episodes/\` folder inside.

Inside every reel folder:

- **footage/**: drop your takes here. They are never changed or deleted.
- **b-roll/**: cutaways just for this reel (optional; the shared \`library/b-roll\` is used too).
- **final-videos/**: the finished reels (v1, v2, no-music, other formats).
- **video-series/**: the editable video itself.
- **behind-the-scenes/**: plans, transcripts and previews. Safe to ignore.

To start a new reel, tell Claude "start a new reel called <name>". To make the next episode of a series, say "next episode of <series>".
`);
    made.push(NAMES.startHere);
  }
  if (!existsSync(at(".gitignore"))) {
    writeFileSync(at(".gitignore"), [
      "# media and intermediates stay out of git; decisions (rules, plans, video sources) stay in",
      ".DS_Store", "Thumbs.db",
      `${NAMES.library}/${NAMES.libBroll}/`, `${NAMES.library}/${NAMES.libMusic}/`, `${NAMES.library}/${NAMES.libSfx}/`, `${NAMES.library}/${NAMES.libRefs}/`,
      `**/${NAMES.footage}/`, `**/${NAMES.finals}/`, `**/${NAMES.broll}/*.mp4`, `**/${NAMES.broll}/*.mov`, `**/${NAMES.attempts}/`, `**/${NAMES.work}/broll-frames/`,
      `**/${NAMES.work}/**/*.mp4`, `**/${NAMES.work}/**/*.mov`, `**/${NAMES.work}/**/*.wav`, `**/${NAMES.work}/**/*.jpg`, `**/${NAMES.work}/**/*.png`,
      `**/${NAMES.video}/assets/`, `**/${NAMES.video}/node_modules/`, `**/${NAMES.video}/.thumbnails/`, `**/${NAMES.video}/.transcode-cache/`, `**/${NAMES.video}/.waveform-cache/`, `**/${NAMES.video}/.hyperframes/`,
      "",
    ].join("\n"));
    made.push(".gitignore");
  }
  console.log(made.length ? `created: ${made.join(", ")}` : "nothing to create: the project is already set up");
  console.log(`next: start a reel with  node ${SKILL_REL}/scripts/new-reel.mjs "<name>"   (or --series "<series name>")`);
}
if (!pack && listPacks().length) console.log(`tip: start from a niche pack with --pack <name> (available: ${listPacks().join(", ")})`);
console.log(`check: node ${SKILL_REL}/scripts/doctor.mjs`);
