#!/usr/bin/env node
// Text-behind-subject, step 1: cut the person out of a clip so a caption or title can sit BEHIND them. Writes an alpha matte
// and a transparent "subject" video that the composition stacks above the text (see references/text-behind-subject.md).
//
// This is an OPT-IN add-on. It needs Python and a neural model, so it is not part of the Node-and-FFmpeg core. The model is
// Robust Video Matting (Lin et al., GPL-3.0). This skill does not contain it: `--setup` downloads it from its authors' own
// release onto your machine, into a folder outside your project, after you say yes.
//
// Usage:
//   node <SKILL_DIR>/scripts/matte-subject.mjs --check                       is the add-on installed? (JSON; exit 0 either way)
//   node <SKILL_DIR>/scripts/matte-subject.mjs --setup --yes [--model resnet50|mobilenetv3]
//   node <SKILL_DIR>/scripts/matte-subject.mjs <clip.mp4> [--out-dir behind-the-scenes/matte] [--model resnet50|mobilenetv3]
//          [--lo 0.04 --hi 0.96]      tighten the matte: alpha under --lo becomes 0, over --hi becomes 1 (default 0.04/0.96)
//          [--seconds N]              only the first N seconds (a quick look before the full run)
//          [--ratio 0.5]              model downsample ratio (default: longer side about 512 px)
//          [--no-subject]             write only the matte, not the transparent subject video
// Writes <out-dir>/<name>_matte.mp4 (white = person), <name>_subject.webm (the clip with that matte as alpha),
// <name>_matte.json (measurements) and <name>_matte_preview.jpg (frames beside their mattes, to LOOK at).
// Run it on ONE continuous clip, not on a finished edit with cuts: the model carries state from frame to frame.
// resnet50 is the default: on bright, low-contrast footage the small mobilenetv3 model leaked the wall into the matte.
import { existsSync, mkdirSync, writeFileSync, readFileSync, createWriteStream, rmSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir, platform } from "node:os";
import { join, basename, extname, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parseArgs, die, ffmpeg, ensureDir, round, fwd } from "./lib/common.mjs";
import { paths } from "./lib/layout.mjs";
const P = paths();

const HERE = dirname(fileURLToPath(import.meta.url));
const RUNNER = join(HERE, "matting", "rvm_runner.py");
const args = parseArgs(process.argv.slice(2), ["check", "setup", "yes", "no-subject"]);
const HOME_DIR = process.env.REEL_EDIT_MATTING_DIR ? resolve(process.env.REEL_EDIT_MATTING_DIR) : join(homedir(), ".reel-edit", "matting");
const WIN = platform() === "win32";
const VENV_PY = join(HOME_DIR, "venv", WIN ? "Scripts" : "bin", WIN ? "python.exe" : "python");

// The official release files and the SHA-256 of each as downloaded on 2026-12-12 (pinned so a changed file is refused).
const REL = "https://github.com/PeterL1n/RobustVideoMatting/releases/download/v1.0.0";
const MODELS = {
  resnet50: { file: "rvm_resnet50_fp32.onnx", mb: 102, sha256: "25db300fcb6ee27f941a1b52c97856e8d1f13c7f35817f81a612f89af0e8a85c" },
  mobilenetv3: { file: "rvm_mobilenetv3_fp32.onnx", mb: 14, sha256: "88d4531297118f595bf2fd60f6f566aec2e559393802d1f436c380f0cbbd2828" },
};
const modelName = args.opt("model", "resnet50");
if (!MODELS[modelName]) die(`--model must be one of: ${Object.keys(MODELS).join(", ")}`);
const modelPath = (n) => join(HOME_DIR, "models", MODELS[n].file);

function pythonOk(cmd, pre = []) {
  const r = spawnSync(cmd, [...pre, "-c", "import sys;print('%d.%d'%sys.version_info[:2])"], { encoding: "utf8" });
  if (r.error || r.status !== 0) return null;
  const [maj, min] = String(r.stdout).trim().split(".").map(Number);
  // onnxruntime ships wheels for these versions; newer Pythons often have none yet
  return maj === 3 && min >= 10 && min <= 13 ? { cmd, pre, version: `${maj}.${min}` } : null;
}
function findPython() {
  const names = WIN ? [["py", ["-3.13"]], ["py", ["-3.12"]], ["py", ["-3.11"]], ["py", ["-3.10"]], ["python", []]]
    : [["python3.13", []], ["python3.12", []], ["python3.11", []], ["python3.10", []], ["python3", []], ["python", []]];
  const extra = WIN ? [] : ["/opt/homebrew/bin", "/usr/local/bin"].flatMap((d) => ["3.13", "3.12", "3.11", "3.10"].map((v) => [join(d, `python${v}`), []]));
  for (const [c, p] of [...names, ...extra]) { const ok = pythonOk(c, p); if (ok) return ok; }
  return null;
}
function status() {
  const venvOk = existsSync(VENV_PY);
  let libs = false;
  if (venvOk) libs = spawnSync(VENV_PY, ["-I", "-c", "import onnxruntime, numpy"], { encoding: "utf8" }).status === 0;
  const models = Object.fromEntries(Object.keys(MODELS).map((n) => [n, existsSync(modelPath(n)) && statSync(modelPath(n)).size > 1e6]));
  return { installed: venvOk && libs && Object.values(models).some(Boolean), folder: fwd(HOME_DIR), python_env: venvOk, libraries: libs, models, python_available: findPython()?.version ?? null };
}

if (args.has("check")) {
  const s = status();
  console.log(JSON.stringify(s, null, 2));
  if (!s.installed) console.error(`Not installed. To add it: node ${fwd(process.argv[1])} --setup --yes   (downloads about ${MODELS.resnet50.mb + 150} MB; read the licence note it prints first)`);
  process.exit(0);
}

async function download(url, dest, sha) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok || !res.body) die(`Download failed (${res.status}): ${url}`);
  const tmp = dest + ".part";
  await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
  const got = createHash("sha256").update(readFileSync(tmp)).digest("hex");
  if (got !== sha) { rmSync(tmp, { force: true }); die(`The downloaded file does not match the expected checksum (got ${got}). It was deleted. Nothing was installed.`); }
  writeFileSync(dest, readFileSync(tmp)); rmSync(tmp, { force: true });
}

if (args.has("setup")) {
  console.log(`Text-behind-subject add-on, one-time setup.
  - Python packages: onnxruntime and numpy, into a private environment at ${fwd(HOME_DIR)}/venv (about 150 MB). Nothing is installed globally.
  - The model: Robust Video Matting "${modelName}" (about ${MODELS[modelName].mb} MB), downloaded from its authors' release at
    ${REL}/${MODELS[modelName].file}
  - Robust Video Matting is licensed GPL-3.0 (https://github.com/PeterL1n/RobustVideoMatting). This skill does not include it; you download
    it yourself, and it lives outside your project. If you build something that redistributes the model, read that licence first.`);
  if (!args.has("yes")) die("\nNothing was downloaded. Say yes (run again with --yes) to install.", 2);
  const py = findPython();
  if (!py) die("No Python 3.10 to 3.13 found. onnxruntime has no wheel for newer Pythons yet. Install Python 3.13 (https://www.python.org/downloads/) and run this again.");
  ensureDir(join(HOME_DIR, "models"));
  if (!existsSync(VENV_PY)) {
    console.log(`Creating the environment with Python ${py.version} ...`);
    const v = spawnSync(py.cmd, [...py.pre, "-m", "venv", join(HOME_DIR, "venv")], { stdio: "inherit" });
    if (v.status !== 0) die("Could not create the Python environment.");
  }
  console.log("Installing onnxruntime and numpy ...");
  const p = spawnSync(VENV_PY, ["-m", "pip", "install", "--quiet", "--disable-pip-version-check", "onnxruntime", "numpy"], { stdio: "inherit" });
  if (p.status !== 0) die("pip could not install onnxruntime/numpy.");
  if (!existsSync(modelPath(modelName))) {
    console.log(`Downloading ${MODELS[modelName].file} ...`);
    await download(`${REL}/${MODELS[modelName].file}`, modelPath(modelName), MODELS[modelName].sha256);
  }
  console.log(`Installed. Check: node ${fwd(process.argv[1])} --check`);
  process.exit(0);
}

// ---- run on a clip ----
const clip = args.pos[0];
if (!clip) die("Usage: matte-subject.mjs <clip.mp4> [--out-dir behind-the-scenes/matte] [--model resnet50|mobilenetv3]   (or --check / --setup --yes)");
if (!existsSync(clip)) die(`Not found: ${clip}`);
const st = status();
if (!st.installed || !st.models[modelName]) {
  die(`The text-behind-subject add-on is not installed${st.installed ? ` (no ${modelName} model)` : ""}. It is opt-in: it needs Python and a downloaded model.
Install it once: node ${fwd(process.argv[1])} --setup --yes${modelName !== "resnet50" ? ` --model ${modelName}` : ""}
(That prints the licence note and what it downloads before it does anything.) Without it, use normal captions.`, 3);
}
const outDir = args.opt("out-dir", `${P.work}/matte`);
ensureDir(outDir);
const name = basename(clip, extname(clip));
const matte = join(outDir, `${name}_matte.mp4`), report = join(outDir, `${name}_matte.json`), preview = join(outDir, `${name}_matte_preview.jpg`), subject = join(outDir, `${name}_subject.webm`);
const lo = args.num("lo", 0.04), hi = args.num("hi", 0.96);
const a = ["-I", RUNNER, "--model", modelPath(modelName), "--input", clip, "--output", matte, "--report", report, "--lo", String(lo), "--hi", String(hi)];
if (args.opt("seconds", null)) a.push("--max-seconds", String(args.num("seconds")));
if (args.opt("ratio", null)) a.push("--ratio", String(args.num("ratio")));
console.log(`Matting ${clip} with ${modelName} (this takes a while; about ${modelName === "resnet50" ? "8" : "13"} frames per second on a recent laptop) ...`);
const r = spawnSync(VENV_PY, a, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
if (r.status !== 0) die(`The matting run failed:\n${r.stderr || r.stdout}`);
const rep = JSON.parse(readFileSync(report, "utf8"));

if (!args.has("no-subject")) {
  // clip + matte -> a transparent video. The matte is full-range gray; alphamerge reads it as the alpha plane.
  const s = ffmpeg(["-nostdin", "-y", "-v", "error", "-i", clip, "-i", matte, ...(args.opt("seconds", null) ? ["-t", String(args.num("seconds"))] : []),
    "-filter_complex", "[1:v]format=gray[m];[0:v][m]alphamerge", "-an", "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-crf", "16", "-b:v", "0", "-auto-alt-ref", "0", subject]);
  if (s.status !== 0) die(`Could not write the transparent subject video:\n${s.stderr}`);
}
// preview: four frames from the clip, each above its matte, to look at
{
  const n = rep.frames, picks = [0, 0.33, 0.66, 0.97].map((f) => Math.min(n - 1, Math.floor(f * n)));
  const sel = picks.map((i) => `eq(n\\,${i})`).join("+");
  const p = ffmpeg(["-nostdin", "-y", "-v", "error", "-i", clip, "-i", matte, "-filter_complex",
    `[0:v]select='${sel}',scale=270:-2,format=rgb24[a];[1:v]select='${sel}',scale=270:-2,format=rgb24[b];[a]tile=4x1[ta];[b]tile=4x1[tb];[ta][tb]vstack`, "-frames:v", "1", "-update", "1", preview]);
  if (p.status !== 0) console.error("(could not write the preview image: " + String(p.stderr).split("\n")[0] + ")");
}

const warns = [];
if (rep.soft_edge_share_mean > 0.12) warns.push(`${round(rep.soft_edge_share_mean * 100, 1)}% of pixels are semi-transparent: the model is unsure what is person and what is background (bright wall, a busy or similar-coloured background, a second person). LOOK at the preview before using it${modelName === "mobilenetv3" ? "; the resnet50 model is the more robust one" : ""}.`);
if (rep.subject_area_share_max - rep.subject_area_share_min > 0.15) warns.push(`The person's area swings from ${round(rep.subject_area_share_min * 100)}% to ${round(rep.subject_area_share_max * 100)}% of the frame: either they move a lot, or the matte is unstable. Check the preview.`);
if (rep.frame_to_frame_change_mean > 0.004) warns.push(`The matte changes by ${rep.frame_to_frame_change_mean} per frame on average (steady is under 0.002): expect edge shimmer.`);
if (rep.subject_area_share_mean < 0.03) warns.push("Almost nothing was found: is there a person in this clip?");
const out = {
  input: fwd(clip), model: modelName, matte: fwd(matte), subject_video: args.has("no-subject") ? null : fwd(subject), preview: fwd(preview), measurements: rep, warnings: warns,
  measured_not_seen: "These numbers describe the matte. Whether the edges look right was judged from still frames in the preview, not from watching it move.",
};
writeFileSync(report, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
