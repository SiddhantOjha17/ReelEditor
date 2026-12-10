#!/usr/bin/env node
// Scaffold a reel-edit project in the current folder. Safe to run again: it only adds what is missing and
// NEVER overwrites a file or touches footage.
//
// Usage (from the project root): node <SKILL_DIR>/scripts/init-project.mjs [--pack <name>] [--no-rules] [--no-sfx] [--list-packs]
// Creates: raw/ b-roll/ music/ sfx/ references/ exports/ work/ docs/ (if missing), editing-rules.md and docs/styleguide.md from the templates
// (if missing; skip with --no-rules), and a .gitignore that keeps media and intermediates out of git (if missing).
// --pack <name> starts from that niche pack's rules and styleguide instead of the generic templates and copies its
// settings to docs/pack.json (see packs/README.md). --list-packs prints the available packs and exits.
// Cross-platform: Node only.
import { existsSync, mkdirSync, copyFileSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, SKILL_REL, listPacks, loadPack } from "./lib/common.mjs";

const args = parseArgs(process.argv.slice(2), ["no-rules", "no-sfx", "list-packs"]);
const here = dirname(fileURLToPath(import.meta.url));

if (args.has("list-packs")) {
  for (const n of listPacks()) { const p = loadPack(n); console.log(`${n}\t${p.mode}\t${p.description || p.title || ""}`); }
  process.exit(0);
}
// validate the pack before creating anything, so a typo leaves the folder untouched
const pack = args.opt("pack") ? loadPack(args.opt("pack")) : null;
const packFile = (name, fallback) => (pack && existsSync(join(pack.dir, name)) ? join(pack.dir, name) : join(here, "..", "assets", fallback));

const made = [];
for (const d of ["raw", "b-roll", "music", "sfx", "references", "exports", "work", "docs"]) {
  if (!existsSync(d)) { mkdirSync(d, { recursive: true }); made.push(`${d}/`); }
}
if (!args.has("no-rules") && !existsSync("editing-rules.md")) {
  copyFileSync(packFile("editing-rules.md", "editing-rules.template.md"), "editing-rules.md");
  made.push(pack ? `editing-rules.md (from the ${pack.name} pack)` : "editing-rules.md (from the template)");
}
if (!args.has("no-rules") && !existsSync(join("docs", "styleguide.md"))) {
  copyFileSync(packFile("styleguide.md", "styleguide.template.md"), join("docs", "styleguide.md"));
  made.push(pack ? `docs/styleguide.md (from the ${pack.name} pack)` : "docs/styleguide.md (from the template)");
}
if (pack && !existsSync(join("docs", "pack.json"))) {
  copyFileSync(join(pack.dir, "pack.json"), join("docs", "pack.json"));
  made.push(`docs/pack.json (${pack.name})`);
}
// starter sound effects: copied only into an EMPTY sfx/ folder, and never over a file
const starter = join(here, "..", "assets", "sfx");
if (!args.has("no-sfx") && existsSync(starter) && !readdirSync("sfx").some((f) => /\.(wav|mp3|ogg|m4a|flac)$/i.test(f))) {
  for (const f of readdirSync(starter)) if (!existsSync(join("sfx", f))) copyFileSync(join(starter, f), join("sfx", f));
  made.push("sfx/ (starter sound effects)");
}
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
if (!pack && listPacks().length) console.log(`tip: start from a niche pack with --pack <name> (available: ${listPacks().join(", ")})`);
console.log(`next: node ${SKILL_REL}/scripts/doctor.mjs`);
