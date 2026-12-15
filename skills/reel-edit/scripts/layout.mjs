#!/usr/bin/env node
// Print where things are for the folder you are in, so nothing has to be guessed: footage, final videos, the working folder, the
// editable video, the shared library, the rules files. All paths are relative to this folder, with forward slashes.
//
// Usage: node <SKILL_DIR>/scripts/layout.mjs [--json]
// kind: "reel" (inside a reel or episode folder: run the pipeline scripts here), "project" (the project root or a folder in it that is
// no reel: start one with new-reel.mjs), "legacy" (the older flat layout, still supported) or "none" (not a reel-edit project).
import { parseArgs } from "./lib/common.mjs";
import { layout } from "./lib/layout.mjs";

const args = parseArgs(process.argv.slice(2), ["json"]);
const L = layout();
const out = { kind: L.kind, layout_version: L.version, project_root: L.root ? L.rel(L.root) : null, reel: L.reelDir ? L.rel(L.reelDir) : null, series: L.reel?.series ?? null, episode: L.reel?.episode ?? null, paths: L.p, rules_files_most_specific_first: L.rulesChain, styleguide_files_most_specific_first: L.styleChain };
if (args.has("json")) console.log(JSON.stringify(out, null, 2));
else {
  console.log(`folder kind: ${out.kind}${out.series ? ` (episode ${out.episode} of series ${out.series})` : ""}`);
  for (const [k, v] of Object.entries(out.paths)) console.log(`  ${k.padEnd(11)} ${v}`);
  if (out.kind === "project") console.log("  (not inside a reel: start one with new-reel.mjs)");
  if (out.kind === "legacy") console.log("  (older flat layout: migrate-project.mjs --check shows the newer one)");
  if (out.kind === "none") console.log("  (not a reel-edit project: run init-project.mjs)");
}
