// Shared helpers for the reel-edit scripts. Node built-ins only; no shell syntax, so the same code
// runs on Windows (PowerShell, cmd) and macOS/Linux.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve, isAbsolute, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** This skill's folder, as a forward-slash path from the current folder (or absolute if on another drive). For messages. */
export const SKILL_REL = (() => { const abs = resolve(dirname(fileURLToPath(import.meta.url)), "..", ".."); const rel = relative(process.cwd(), abs); return (rel && !rel.startsWith("..") && !isAbsolute(rel) ? rel : abs).split("\\").join("/"); })();

export const VIDEO_EXT = new Set([".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi"]);
export const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".webp", ".bmp"]);
/** Phone photo formats most FFmpeg builds cannot read: reported, never silently skipped. */
export const UNREADABLE_IMAGE_EXT = new Set([".heic", ".heif"]);
export const VISUAL_EXT = new Set([...VIDEO_EXT, ...IMAGE_EXT]);
export const isImage = (file) => IMAGE_EXT.has(extname(String(file)).toLowerCase());
export const AUDIO_EXT = new Set([".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".opus"]);

/** Forward-slash form of a path, for printing and for JSON files. */
export const fwd = (p) => String(p).split("\\").join("/");

/** Parse `--name value` and `--flag` options. Returns { pos: [...], opt(name, default), has(name) }. */
export function parseArgs(argv, flags = []) {
  const pos = [];
  const named = new Map();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const name = a.slice(2);
      if (flags.includes(name)) named.set(name, true);
      else { named.set(name, argv[i + 1]); i++; }
    } else pos.push(a);
  }
  return {
    pos,
    has: (n) => named.has(n),
    opt: (n, d) => (named.has(n) && named.get(n) !== undefined ? named.get(n) : d),
    num: (n, d) => (named.has(n) ? Number(named.get(n)) : d),
  };
}

export function die(msg, code = 1) { console.error(msg); process.exit(code); }

/** Run ffmpeg or ffprobe with an argument array (never a command string). Returns the spawnSync result. */
export function run(bin, args, opts = {}) {
  const r = spawnSync(bin, args, { encoding: opts.binary ? undefined : "utf8", maxBuffer: 512 * 1024 * 1024, ...opts });
  if (r.error && r.error.code === "ENOENT") {
    die(`'${bin}' was not found on PATH. Run: node ${SKILL_REL}/scripts/doctor.mjs`);
  }
  return r;
}
export const ffmpeg = (args, opts) => run("ffmpeg", args, opts);
export const ffprobe = (args, opts) => run("ffprobe", args, opts);

/**
 * Run `npx <args>`. On Windows npx is npx.cmd, and Node refuses to spawn .cmd files without a shell,
 * so use a shell there and quote every argument ourselves.
 */
export function npx(args, opts = {}) {
  if (process.platform === "win32") {
    const q = (a) => `"${String(a).replace(/"/g, '\\"')}"`;
    return spawnSync(`npx ${args.map(q).join(" ")}`, { encoding: "utf8", shell: true, maxBuffer: 512 * 1024 * 1024, ...opts });
  }
  return spawnSync("npx", args, { encoding: "utf8", maxBuffer: 512 * 1024 * 1024, ...opts });
}

/**
 * Run ffmpeg with a filter graph stored in a file (avoids the Windows ~8,191-character command limit).
 * FFmpeg 7+ reads it with "-/filter_complex <file>"; older builds use "-filter_complex_script <file>".
 * `before` = options and -i inputs, `after` = output options and the output path.
 */
export function ffmpegGraph(before, graphPath, after) {
  let r;
  for (const flag of ["-/filter_complex", "-filter_complex_script"]) {
    r = ffmpeg([...before, flag, graphPath, ...after]);
    if (r.status === 0) break;
    if (!/Unrecognized option|Option not found|Invalid option/i.test(r.stderr || "")) break;
  }
  return r;
}

export function probeFile(file) {
  const r = ffprobe(["-v", "error", "-show_format", "-show_streams", "-of", "json", file]);
  if (r.status !== 0) die(`ffprobe failed on ${file}\n${r.stderr}`);
  const j = JSON.parse(r.stdout);
  const v = j.streams.find((s) => s.codec_type === "video");
  const a = j.streams.find((s) => s.codec_type === "audio");
  let rot = 0;
  if (v) {
    for (const sd of v.side_data_list || []) if (sd.rotation !== undefined) rot = Number(sd.rotation);
    if (v.tags && v.tags.rotate) rot = Number(v.tags.rotate);
  }
  const swap = Math.abs(rot) % 180 === 90;
  const sw = v ? Number(v.width) : 0, sh = v ? Number(v.height) : 0;
  const [n, d] = String((v && (v.avg_frame_rate || v.r_frame_rate)) || "0/1").split("/").map(Number);
  const [rn, rd] = String((v && v.r_frame_rate) || "0/1").split("/").map(Number);
  const avg = d ? n / d : null, nominal = rd ? rn / rd : null;
  return {
    file: fwd(file),
    kind: v && IMAGE_EXT.has(extname(String(file)).toLowerCase()) ? "image" : "video",
    duration_s: IMAGE_EXT.has(extname(String(file)).toLowerCase()) ? 0 : Number(j.format.duration),
    has_video: Boolean(v),
    has_audio: Boolean(a),
    width: swap ? sh : sw,
    height: swap ? sw : sh,
    rotation: rot,
    fps: avg,
    nominal_fps: nominal,
    // r_frame_rate != avg_frame_rate is the usual sign of variable frame rate (phone and WhatsApp clips)
    vfr: avg && nominal ? Math.abs(avg - nominal) / nominal > 0.02 : false,
    video_bitrate: v && v.bit_rate ? Number(v.bit_rate) : (j.format.bit_rate ? Number(j.format.bit_rate) : null),
    audio_sample_rate: a ? Number(a.sample_rate) : null,
    codec: v ? v.codec_name : null,
  };
}

/** Recursively list media files with the given extensions, sorted, under a folder (or the file itself). */
export function walkMedia(path, exts = VIDEO_EXT) {
  if (!existsSync(path)) die(`Not found: ${path}`);
  if (statSync(path).isFile()) return [path];
  let out = [];
  for (const name of readdirSync(path).sort()) {
    const p = join(path, name);
    if (statSync(p).isDirectory()) out = out.concat(walkMedia(p, exts));
    else if (exts.has(extname(name).toLowerCase())) out.push(p);
  }
  return out;
}

/** Write mono float samples (-1..1) as a 16-bit PCM WAV file. Node only. */
export function writeWav(file, samples, sr = 48000) {
  const n = samples.length, buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVE", 8); buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  ensureParent(file);
  writeFileSync(file, buf);
}

/** Photo files in a folder that FFmpeg usually cannot read (HEIC/HEIF), so callers can tell the person to convert them. */
export function unreadablePhotos(path) { return walkMedia(path, UNREADABLE_IMAGE_EXT).filter((f) => UNREADABLE_IMAGE_EXT.has(extname(f).toLowerCase())); }

export const readJson = (p) => JSON.parse(readFileSync(p, "utf8").replace(/^\uFEFF/, ""));

/** The niche packs shipped with this skill (see packs/README.md). */
export const PACKS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "packs");

/** Names of the available packs: every folder under packs/ that holds a pack.json. */
export function listPacks() {
  if (!existsSync(PACKS_DIR)) return [];
  return readdirSync(PACKS_DIR).sort().filter((n) => existsSync(join(PACKS_DIR, n, "pack.json")));
}

/** Load a pack by name: its pack.json plus `dir` (its folder). Dies with the list of valid names if it does not exist. */
export function loadPack(name) {
  // the name becomes a path segment, so only plain names are accepted (no "..", no separators)
  if (!/^[a-z0-9][a-z0-9-]*$/.test(String(name)) || !listPacks().includes(name)) {
    die(`Unknown pack "${name}". Available: ${listPacks().join(", ") || "none"}`);
  }
  const dir = join(PACKS_DIR, name);
  return { ...readJson(join(dir, "pack.json")), dir };
}

export function ensureDir(p) { mkdirSync(p, { recursive: true }); }
export function ensureParent(file) { ensureDir(dirname(file)); }

/** True when `p` resolves to a location strictly inside `root` (default: ./work). Guards destructive helpers. */
export function isInside(p, root = "work") {
  const rel = relative(resolve(root), resolve(p));
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel) && !rel.split(sep).includes("..");
}

export const round = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

/** Decode any media file's audio to mono float32 PCM at `sr` Hz. Returns Float32Array. */
export function decodeMono(file, sr = 16000, startS = null, durS = null) {
  const args = ["-v", "error", "-nostdin"];
  if (startS != null) args.push("-ss", String(startS));
  if (durS != null) args.push("-t", String(durS));
  args.push("-i", file, "-vn", "-ac", "1", "-ar", String(sr), "-f", "f32le", "-");
  const r = ffmpeg(args, { binary: true });
  if (r.status !== 0) die(`ffmpeg decode failed for ${file}\n${r.stderr ? r.stderr.toString() : ""}`);
  const buf = r.stdout;
  const n = Math.floor(buf.byteLength / 4);
  // copy: a Buffer's byteOffset may not be 4-byte aligned
  return new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + n * 4));
}
