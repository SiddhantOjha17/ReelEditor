#!/usr/bin/env node
// Scaffold a fitness-edit project in the current folder. Safe to run again: it only adds what is missing and
// NEVER overwrites a file or touches footage.
//
// Usage (from the project root): node <SKILL_DIR>/scripts/init-project.mjs [--no-rules] [--no-sfx]
// Creates: raw/ b-roll/ music/ sfx/ references/ exports/ work/ docs/ (if missing), editing-rules.md and docs/styleguide.md from the templates
// (if missing; skip with --no-rules), and a .gitignore that keeps media and intermediates out of git (if missing).
// Cross-platform: Node only.
import { existsSync, mkdirSync, copyFileSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, SKILL_REL } from "./lib/common.mjs";

const args = parseArgs(process.argv.slice(2), ["no-rules", "no-sfx"]);
const here = dirname(fileURLToPath(import.meta.url));
const made = [];
for (const d of ["raw", "b-roll", "music", "sfx", "references", "exports", "work", "docs"]) {
  if (!existsSync(d)) { mkdirSync(d, { recursive: true }); made.push(`${d}/`); }
}
if (!args.has("no-rules") && !existsSync("editing-rules.md")) {
  copyFileSync(join(here, "..", "assets", "editing-rules.template.md"), "editing-rules.md");
  made.push("editing-rules.md (from the template)");
}
if (!args.has("no-rules") && !existsSync(join("docs", "styleguide.md"))) {
  copyFileSync(join(here, "..", "assets", "styleguide.template.md"), join("docs", "styleguide.md"));
  made.push("docs/styleguide.md (from the template)");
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
console.log(`next: node ${SKILL_REL}/scripts/doctor.mjs`);
