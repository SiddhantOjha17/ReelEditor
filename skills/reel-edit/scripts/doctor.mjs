#!/usr/bin/env node
// Preflight: checks the tools the reel-edit pipeline needs and prints install hints for Windows and Mac.
// Usage (from the project root): node <SKILL_DIR>/scripts/doctor.mjs [--json]
// Exit code 0 when every REQUIRED check passes, 1 otherwise. Never installs anything.
import { existsSync, statfsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { npx, parseArgs, SKILL_REL } from "./lib/common.mjs";
import { homedir } from "node:os";
import { layout, paths, LAYOUT_VERSION } from "./lib/layout.mjs";
const LP = paths();

const args = parseArgs(process.argv.slice(2), ["json"]);
const win = process.platform === "win32";
const checks = [];
const add = (name, ok, detail, hint, required = true) => checks.push({ name, ok, required, detail, hint: ok ? undefined : hint });

// Node
const major = Number(process.versions.node.split(".")[0]);
add("node >= 18", major >= 18, `v${process.versions.node}`, "Install Node.js LTS from https://nodejs.org");

// ffmpeg / ffprobe
const ffHint = win ? "Windows: winget install Gyan.FFmpeg (then open a new terminal)" : "Mac: brew install ffmpeg";
for (const bin of ["ffmpeg", "ffprobe"]) {
  const r = spawnSync(bin, ["-version"], { encoding: "utf8" });
  const ok = !r.error && r.status === 0;
  add(bin, ok, ok ? r.stdout.split("\n")[0] : "not found on PATH", ffHint);
}

// ffmpeg filters the scripts rely on
const f = spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" });
if (!f.error && f.status === 0) {
  const have = (n) => new RegExp(`\\s${n}\\s`).test(f.stdout);
  for (const n of ["loudnorm", "alimiter", "acompressor", "sidechaincompress", "concat", "scale", "unsharp"]) {
    add(`ffmpeg filter: ${n}`, have(n), have(n) ? "ok" : "missing", "Install a full FFmpeg build (not a minimal one): " + ffHint);
  }
  // mix-audio.mjs uses amix with normalize=0, an option only newer FFmpeg builds have: test it for real instead of guessing a version.
  const mixOk = spawnSync("ffmpeg", ["-hide_banner", "-v", "error", "-f", "lavfi", "-i", "anullsrc", "-f", "lavfi", "-i", "anullsrc", "-filter_complex", "amix=inputs=2:normalize=0", "-t", "0.1", "-f", "null", "-"], { encoding: "utf8" }).status === 0;
  add("ffmpeg filter: amix normalize=0 (music mixing)", mixOk, mixOk ? "ok" : "this FFmpeg is too old", "Update FFmpeg (a recent release): " + ffHint);
  for (const n of ["arnndn", "afftdn"]) add(`ffmpeg filter: ${n} (optional denoise)`, have(n), have(n) ? "ok" : "missing", "Optional: only needed for --denoise", false);
}

// npx + hyperframes
const nv = npx(["--version"]);
add("npx", nv.status === 0, nv.status === 0 ? String(nv.stdout).trim() : "not found", "npx ships with Node.js: reinstall Node from https://nodejs.org");
// The hyperframes skill (the render engine) can be installed per project, globally, or as a plugin next to this skill.
const hfCandidates = [".claude/skills/hyperframes", ".agents/skills/hyperframes", join(homedir(), ".claude", "skills", "hyperframes"), join(SKILL_REL, "..", "hyperframes")];
const hfFound = hfCandidates.find((d) => existsSync(join(d, "SKILL.md")));
add("hyperframes skill present", Boolean(hfFound), hfFound ? hfFound.split("\\").join("/") : "not found in the usual places", "Install it: npx skills add heygen-com/hyperframes (reel-edit renders with it; cutting, mixing and QC work without it)", false);
add(`${LP.video}/ project`, existsSync(`${LP.video}/index.html`), `${LP.video}/index.html`, `Created in Stage 2: npx hyperframes init ${LP.video} --example blank --resolution portrait --non-interactive --skip-skills --skip-transcribe`, false);

// Disk
try {
  const s = statfsSync(".");
  const freeGb = (s.bavail * s.bsize) / 1e9;
  add("free disk space >= 5 GB", freeGb >= 5, `${freeGb.toFixed(1)} GB free`, "Renders and intermediates are large. Free space, or run clean-work.mjs.", false);
} catch { /* statfs not available */ }

// Project layout
// Project layout: which of the two layouts this folder is, and whether a newer one is on offer
const LAY = layout();
const layoutInfo = { kind: LAY.kind, layout_version: LAY.version, latest_layout_version: LAYOUT_VERSION, update_available: LAY.kind === "legacy", update_declined: LAY.kind === "legacy" && existsSync(".reel-edit-layout.json"), prompt_the_user: LAY.kind === "legacy" && !existsSync(".reel-edit-layout.json"), project_root: LAY.root ? LAY.rel(LAY.root) : null };
if (LAY.kind === "legacy") {
  add("folder layout", false, "older flat layout (raw/, work/, exports/ ...): still works", `A newer layout (a folder per reel, a series level, friendlier names) is available. Show it with: node ${SKILL_REL}/scripts/migrate-project.mjs --check`, false);
  for (const d of ["raw", "b-roll", "music", "sfx", "exports", "work", "docs"]) add(`folder ${d}/`, existsSync(d), existsSync(d) ? "present" : "missing", `Run: node ${SKILL_REL}/scripts/init-project.mjs`, false);
} else if (LAY.kind === "none") {
  add("folder layout", false, "not inside a reel-edit project", `Run: node ${SKILL_REL}/scripts/init-project.mjs (in the folder you want as the project)`, false);
} else {
  add("folder layout", true, LAY.kind === "reel" ? `reel folder${LAY.reel?.series ? ` (episode ${LAY.reel.episode} of ${LAY.reel.series})` : ""}` : "project folder (not inside a reel: start one with new-reel.mjs)", "", false);
  const need = LAY.kind === "reel" ? [LP.footage, LP.finals, LP.work, LP.music, LP.sfx] : [LP.music, LP.sfx, LP.libBroll];
  for (const d of need) add(`folder ${d}/`, existsSync(d), existsSync(d) ? "present" : "missing", `Run: node ${SKILL_REL}/scripts/init-project.mjs${LAY.kind === "reel" ? " (library) or new-reel.mjs (reel)" : ""}`, false);
}
// optional add-on: text behind the subject (Python + a downloaded matting model). Never required.
{
  const m = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "matte-subject.mjs"), "--check"], { encoding: "utf8" });
  let st = null; try { st = JSON.parse(m.stdout); } catch { /* reported below */ }
  add("text-behind-subject add-on (optional)", !!(st && st.installed), st ? (st.installed ? `installed in ${st.folder}` : `not installed (Python for it: ${st.python_available ?? "none found, 3.10 to 3.13 needed"})`) : "could not check", "Optional: only for titles that sit behind the person. Install with: node " + SKILL_REL + "/scripts/matte-subject.mjs --setup --yes", false);
}
add("editing rules", existsSync(LP.rules), LP.rules, "Missing: the skill will run first-run onboarding and create it from the template", false);

const failedRequired = checks.filter((c) => c.required && !c.ok);
if (args.has("json")) console.log(JSON.stringify({ ok: failedRequired.length === 0, platform: process.platform, layout: layoutInfo, checks }, null, 2));
else {
  console.log(`reel-edit doctor (${process.platform})`);
  for (const c of checks) {
    const mark = c.ok ? "ok  " : c.required ? "FAIL" : "note";
    console.log(`${mark}  ${c.name}: ${c.detail}`);
    if (c.hint) console.log(`      -> ${c.hint}`);
  }
  console.log(failedRequired.length ? `\n${failedRequired.length} required check(s) failed.` : "\nAll required checks passed.");
}
process.exit(failedRequired.length ? 1 : 0);
