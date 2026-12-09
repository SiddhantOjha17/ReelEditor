#!/usr/bin/env node
// Smoke tests for the fitness-edit scripts. Generates tiny synthetic clips with FFmpeg (no footage needed), runs every
// script in a throw-away project folder and checks the results. Used by CI on Windows and macOS.
// Usage: node <SKILL_DIR>/scripts/test/smoke.mjs
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, existsSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPTS = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = mkdtempSync(join(tmpdir(), "fitness-edit-smoke-"));
let passed = 0, failed = 0;
const ok = (name, cond, extra = "") => { if (cond) { passed++; console.log(`ok    ${name}`); } else { failed++; console.log(`FAIL  ${name} ${extra}`); } };
const ff = (a) => spawnSync("ffmpeg", ["-v", "error", "-nostdin", "-y", ...a], { encoding: "utf8" });
const script = (name, args, cwd = root) => spawnSync(process.execPath, [join(SCRIPTS, name), ...args], { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
const json = (r) => JSON.parse(r.stdout);

try {
  for (const d of ["raw", "b-roll", "music", "work"]) mkdirSync(join(root, d), { recursive: true });

  // synthetic "speech": 0.9 s tone bursts with 0.6 s gaps (so there are pauses to find), 9:16, with audio
  const speech = "aevalsrc='sin(2*PI*220*t)*0.3*lt(mod(t,1.5),0.9)':s=48000:d=9";
  let r = ff(["-f", "lavfi", "-i", "testsrc2=size=360x640:rate=30:duration=9", "-f", "lavfi", "-i", speech, "-shortest", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-c:a", "aac", join(root, "raw", "take one (1).mp4")]);
  ok("generate clip with spaces and parentheses in its name", r.status === 0, r.stderr);
  // a second take: different size, no audio at all
  r = ff(["-f", "lavfi", "-i", "testsrc2=size=480x854:rate=25:duration=6", "-pix_fmt", "yuv420p", "-c:v", "libx264", join(root, "raw", "take two silent.mp4")]);
  ok("generate clip without audio and with another size and fps", r.status === 0, r.stderr);
  // a landscape clip carrying a 90 degree rotation tag (phone style); skipped if this FFmpeg cannot set it
  r = ff(["-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=4", "-pix_fmt", "yuv420p", "-c:v", "libx264", join(root, "work", "land.mp4")]);
  const rot = ff(["-display_rotation", "90", "-i", join(root, "work", "land.mp4"), "-c", "copy", join(root, "b-roll", "rotated clip.mp4")]);
  const hasRot = r.status === 0 && rot.status === 0;

  // thumbnails: pick frames, build a cover composition (with its honesty rule), and measure a cover against its plain render
  r = script("pick-frames.mjs", ["raw/take one (1).mp4", "--out", "work/thumb/cands", "--count", "4", "--min-gap", "1"]);
  const cj = existsSync(join(root, "work/thumb/cands/candidates.json")) ? JSON.parse(readFileSync(join(root, "work/thumb/cands/candidates.json"), "utf8")) : { candidates: [] };
  ok("pick-frames shortlists frames and builds a contact sheet", r.status === 0 && cj.candidates.length >= 2 && existsSync(join(root, "work/thumb/cands/sheet.jpg")) && existsSync(join(root, cj.candidates[0].file)), r.stderr);
  const fr = cj.candidates.length ? cj.candidates[0].file : "";
  const spec = (o) => { writeFileSync(join(root, "work/thumb/spec.json"), JSON.stringify({ frame: fr, text: "RUN FAST", source: "user", emphasis: ["fast"], extras: [{ type: "arrow", x: 500, y: 900, rotate: 200 }, { type: "badge", x: 150, y: 380, text: "Day 1" }], ...o })); };
  spec({});
  r = script("build-thumbnail.mjs", ["work/thumb/spec.json", "--project", "work/thumb/project"]);
  const thumbHtml = existsSync(join(root, "work/thumb/project/index.html")) ? readFileSync(join(root, "work/thumb/project/index.html"), "utf8") : "";
  ok("build-thumbnail writes a composition with the text, an emphasis block and shapes", r.status === 0 && thumbHtml.includes("RUN") && thumbHtml.includes("class=\"emb\"") && thumbHtml.includes("<svg") && thumbHtml.includes("Day 1") && existsSync(join(root, "work/thumb/project/assets/frame.jpg")), r.stderr);
  r = script("build-thumbnail.mjs", ["work/thumb/spec.json", "--project", "work/thumb/project", "--plain"]);
  const plainHtml = readFileSync(join(root, "work/thumb/project/index.html"), "utf8");
  ok("build-thumbnail --plain leaves out the text and shapes", r.status === 0 && !plainHtml.includes("RUN FAST") && !plainHtml.includes("<svg") && plainHtml.includes("bgimg"), r.stderr);
  spec({ text: "SUB 1:40", source: "said" });
  r = script("build-thumbnail.mjs", ["work/thumb/spec.json", "--project", "work/thumb/project"]);
  ok("build-thumbnail refuses an unconfirmed number from the video", r.status !== 0 && /numbers_confirmed/.test(r.stderr));
  writeFileSync(join(root, "work/thumb/words.json"), JSON.stringify([{ text: "run" }, { text: "slowly" }]));
  spec({ text: "RUN FAST", source: "said" });
  r = script("build-thumbnail.mjs", ["work/thumb/spec.json", "--project", "work/thumb/project", "--words", "work/thumb/words.json"]);
  ok("build-thumbnail refuses words that were not said", r.status !== 0 && /not said/.test(r.stderr) && /fast/i.test(r.stderr));
  spec({ extras: [{ type: "sticker" }] });
  r = script("build-thumbnail.mjs", ["work/thumb/spec.json", "--project", "work/thumb/project"]);
  ok("build-thumbnail rejects an unknown element type", r.status !== 0 && /unknown extra/.test(r.stderr));
  // qc-thumb: a plain 1080x1920 picture, and a cover with a white block added inside / outside the safe area
  ff(["-f", "lavfi", "-i", "color=c=0x202020:size=1080x1920:rate=1", "-frames:v", "1", join(root, "work/thumb/plain.png")]);
  ff(["-f", "lavfi", "-i", "color=c=0xc0c0c0:size=1080x1920:rate=1", "-frames:v", "1", join(root, "work/thumb/plain_light.png")]);
  ff(["-i", join(root, "work/thumb/plain_light.png"), "-vf", "drawbox=x=200:y=900:w=600:h=200:color=white@1:t=fill", join(root, "work/thumb/cover_weak.png")]);
  ff(["-i", join(root, "work/thumb/plain.png"), "-vf", "drawbox=x=200:y=900:w=600:h=200:color=white@1:t=fill", join(root, "work/thumb/cover_ok.png")]);
  ff(["-i", join(root, "work/thumb/plain.png"), "-vf", "drawbox=x=200:y=1700:w=600:h=150:color=white@1:t=fill", join(root, "work/thumb/cover_low.png")]);
  r = script("qc-thumb.mjs", ["work/thumb/cover_ok.png", "--plain", "work/thumb/plain.png", "--jpg", "exports/thumb_ok.jpg", "--sheet", "work/thumb/sheet_ok.jpg"]);
  const qj = r.stdout ? JSON.parse(r.stdout) : { checks: [] };
  const qst = (n) => (qj.checks.find((c) => c.name === n) || {}).status;
  ok("qc-thumb passes a cover inside the safe area and writes the upload file and preview sheet", r.status === 0 && qst("grid-safe area") === "pass" && qst("above the button zone") === "pass" && existsSync(join(root, "exports/thumb_ok.jpg")) && existsSync(join(root, "work/thumb/sheet_ok.jpg")), r.stderr + r.stdout);
  r = script("qc-thumb.mjs", ["work/thumb/cover_weak.png", "--plain", "work/thumb/plain_light.png"]);
  ok("qc-thumb fails a low-contrast cover", r.status !== 0 && JSON.parse(r.stdout).checks.some((c) => c.name === "contrast" && c.status === "fail"), r.stderr);
  r = script("qc-thumb.mjs", ["work/thumb/cover_low.png", "--plain", "work/thumb/plain.png"]);
  ok("qc-thumb fails elements outside the grid-safe area", r.status !== 0 && JSON.parse(r.stdout).checks.some((c) => c.name === "grid-safe area" && c.status === "fail"), r.stderr);
  r = script("qc-thumb.mjs", ["work/thumb/plain.png", "--plain", "work/thumb/plain.png"]);
  ok("qc-thumb fails a cover with no text or shapes", r.status !== 0 && JSON.parse(r.stdout).checks.some((c) => c.name === "elements" && c.status === "fail"), r.stderr);

  // photos in b-roll: a JPG and a (fake) HEIC
  r = ff(["-f", "lavfi", "-i", "testsrc2=size=720x1280:rate=1", "-frames:v", "1", join(root, "b-roll", "photo one.jpg")]);
  ok("generate a photo with a space in its name", r.status === 0, r.stderr);
  writeFileSync(join(root, "b-roll", "phone photo.heic"), "not really a heic");

  // doctor
  r = script("doctor.mjs", ["--json"]);
  ok("doctor runs and reports ffmpeg", r.stdout && json(r).checks.some((c) => c.name === "ffmpeg" && c.ok), r.stderr);

  // probe-media
  r = script("probe-media.mjs", ["raw", "b-roll"]);
  const probed = r.status === 0 ? json(r) : [];
  ok("probe-media lists all clips", probed.filter((x) => x.kind === "video").length === (hasRot ? 3 : 2), r.stderr);
  if (hasRot) { const p = probed.find((x) => x.file.includes("rotated")); ok("probe-media reads the rotation tag (displayed as portrait)", p && p.orientation === "v" && p.width === 360 && p.height === 640, JSON.stringify(p)); }

  // cut-aroll across mixed sizes, fps and a silent take
  writeFileSync(join(root, "work", "segments.json"), JSON.stringify([
    { file: "raw/take one (1).mp4", start: 0.0, end: 3.01 },
    { file: "raw/take two silent.mp4", start: 1.0, end: 3.3 },
    { file: "raw/take one (1).mp4", start: 4.0, end: 6.5 },
  ]));
  r = script("cut-aroll.mjs", ["work/segments.json", "work/out/aroll.mp4"]);
  ok("cut-aroll succeeds on mixed sizes, mixed fps and a take with no audio", r.status === 0 && existsSync(join(root, "work/out/aroll.mp4")), r.stderr);
  r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,duration,width,height", "-of", "json", join(root, "work/out/aroll.mp4")], { encoding: "utf8" });
  const st = JSON.parse(r.stdout).streams;
  const v = st.find((s) => s.codec_type === "video"), a = st.find((s) => s.codec_type === "audio");
  ok("cut-aroll: one frame size for every segment", v && v.width === 360 && v.height === 640, JSON.stringify(v));
  ok("cut-aroll: audio and video are the same length (<= 1 frame apart)", v && a && Math.abs(Number(v.duration) - Number(a.duration)) < 0.04, `${v && v.duration} vs ${a && a.duration}`);
  r = script("cut-aroll.mjs", ["work/segments.json", "work/out/draft.mp4", "--draft"]);
  ok("cut-aroll --draft", r.status === 0 && existsSync(join(root, "work/out/draft.mp4")), r.stderr);

  // analyze-takes
  r = script("analyze-takes.mjs", ["raw/take one (1).mp4"]);
  const at = r.status === 0 ? json(r) : null;
  ok("analyze-takes finds the pauses between tone bursts", at && at.takes[0].pauses.filter((p) => p.kind === "between").length >= 4, r.stderr + (at ? JSON.stringify(at.takes[0].pauses) : ""));

  // beat-grid on a 120 bpm click track
  r = ff(["-f", "lavfi", "-i", "aevalsrc='sin(2*PI*90*t)*exp(-25*mod(t,0.5))*0.8':s=44100:d=70", "-c:a", "libmp3lame", join(root, "music", "clicks 120bpm.mp3")]);
  ok("generate 120 bpm click track", r.status === 0, r.stderr);
  r = script("beat-grid.mjs", ["music/clicks 120bpm.mp3", "--film-length", "20"]);
  const bg = r.status === 0 ? JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))) : null;
  ok("beat-grid reports a steady grid for a click track", bg && bg.reliable === true, r.stderr + r.stdout.slice(0, 300));
  r = script("beat-grid.mjs", ["music/clicks 120bpm.mp3", "--from", "5", "--to", "45", "--skip", "5"]);
  const bg2 = r.status === 0 ? JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))) : null;
  ok("beat-grid fits about 120 bpm (or its double or half)", bg2 && bg2.grid && [60, 120, 240].some((x) => Math.abs(bg2.grid.bpm - x) < 2), JSON.stringify(bg2 && bg2.grid));

  // mix-audio: with music and without, from the same picture
  r = script("mix-audio.mjs", ["work/out/aroll.mp4", "exports/mix.mp4", "--voice", "work/out/aroll.mp4", "--music", "music/clicks 120bpm.mp3", "--music-start", "5", "--also-no-music", "exports/mix_no-music.mp4", "--work", "work/mix"]);
  const mx = r.status === 0 ? json(r) : null;
  ok("mix-audio writes both mixes", mx && mx.results.length === 2 && existsSync(join(root, "exports/mix.mp4")) && existsSync(join(root, "exports/mix_no-music.mp4")), r.stderr);
  ok("mix-audio lands near -14 LUFS with true peak at or below -1 dBFS", mx && mx.results.every((x) => Math.abs(x.output_lufs + 14) < 1.2 && x.true_peak_dbfs <= -1), JSON.stringify(mx && mx.results));

  // sfx: index a tiny library, then mix an effect into a pause of the voice and check it is really there, one frame after its cue
  mkdirSync(join(root, "sfx"), { recursive: true });
  r = ff(["-f", "lavfi", "-i", "aevalsrc='sin(2*PI*880*t)*0.8*exp(-t*30)':s=48000:d=0.4", join(root, "sfx", "hit_test.wav")]);
  r = script("index-sfx.mjs", ["sfx", "--audition", "work/aud.wav"]);
  const sm = existsSync(join(root, "sfx/manifest.json")) ? JSON.parse(readFileSync(join(root, "sfx/manifest.json"), "utf8")) : { sounds: [] };
  ok("index-sfx measures a file and guesses its kind", r.status === 0 && sm.sounds.length === 1 && sm.sounds[0].kind === "hit" && sm.sounds[0].duration_s > 0.35, r.stderr);
  ok("index-sfx builds an audition file and its list", existsSync(join(root, "work/aud.wav")) && existsSync(join(root, "work/aud.txt")));
  writeFileSync(join(root, "work/sfx_plan.json"), JSON.stringify([{ file: "sfx/hit_test.wav", at: 1.0, gain_db: -6, why: "smoke test" }]));
  const rs = script("mix-audio.mjs", ["raw/take one (1).mp4", "exports/with_sfx.mp4", "--voice", "raw/take one (1).mp4", "--sfx", "work/sfx_plan.json", "--work", "work/mix2"]);
  r = script("mix-audio.mjs", ["raw/take one (1).mp4", "exports/base.mp4", "--voice", "raw/take one (1).mp4", "--work", "work/mix4"]);
  const win = (file) => { const x = spawnSync("ffmpeg", ["-v", "error", "-nostdin", "-ss", "0.95", "-t", "0.5", "-i", join(root, file), "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], { maxBuffer: 1 << 26 }); const f = new Float32Array(x.stdout.buffer.slice(x.stdout.byteOffset, x.stdout.byteOffset + (x.stdout.length >> 2 << 2))); let m = 0; for (const v of f) m += v * v; return Math.sqrt(m / Math.max(1, f.length)); };
  ok("mix-audio --sfx puts an effect into a pause of the voice", rs.status === 0 && existsSync(join(root, "exports/with_sfx.mp4")) && win("exports/with_sfx.mp4") > 4 * win("exports/base.mp4"), rs.stderr);
  r = script("mix-audio.mjs", ["raw/take one (1).mp4", "exports/x.mp4", "--voice", "raw/take one (1).mp4", "--sfx", "work/sfx_plan.json", "--excerpt-start", "0", "--excerpt-duration", "2", "--work", "work/mix3"]);
  ok("mix-audio --sfx refuses an excerpt", r.status !== 0 && /excerpt/.test(r.stderr));


  // qc
  r = script("qc.mjs", ["exports/mix.mp4", "--width", "360", "--height", "640", "--fps", "30", "--timeline", "work/out/aroll.timeline.json", "--json"]);
  const q = r.stdout ? json(r) : null;
  ok("qc runs and reports no failures on the mix", q && q.failed === 0, JSON.stringify(q && q.rows.filter((x) => x.status === "FAIL")));

  // build-captions
  const words = [["Hello", 0.3, 0.6], ["and", 0.6, 0.8], ["welcome", 0.8, 1.2], ["to", 1.2, 1.3], ["the", 1.3, 1.4], ["run", 1.4, 1.9]].map(([text, start, end]) => ({ text, start, end }));
  writeFileSync(join(root, "work", "words.json"), JSON.stringify(words));
  writeFileSync(join(root, "work", "captions_spec.json"), JSON.stringify({ words: "work/words.json", duration: 3, chunks: "Hello and *welcome*|to the !run" }));
  r = script("build-captions.mjs", ["work/captions_spec.json", "work/captions.html", "--preset", "bold-block"]);
  const html = existsSync(join(root, "work/captions.html")) ? readFileSync(join(root, "work/captions.html"), "utf8") : "";
  ok("build-captions writes a composition with every group", r.status === 0 && html.includes('id="cap01"') && html.includes('id="cap02"') && html.includes('window.__timelines["captions"]'), r.stderr);
  writeFileSync(join(root, "work", "bad_spec.json"), JSON.stringify({ words: "work/words.json", duration: 3, chunks: "Hello and *welcome*|to a run" }));
  r = script("build-captions.mjs", ["work/bad_spec.json", "work/bad.html"]);
  ok("build-captions rejects chunks that do not match the transcript", r.status !== 0 && /does not match/.test(r.stderr));

  // photos are probed, scanned and previewed; HEIC is reported, not skipped silently
  r = script("probe-media.mjs", ["b-roll"]);
  const bp = r.status === 0 ? json(r) : [];
  ok("probe-media lists a photo as kind image with no duration", bp.some((x) => x.kind === "image" && x.duration_s === 0 && x.width === 720), r.stderr);
  ok("probe-media reports a HEIC photo it cannot read", bp.some((x) => x.kind === "unreadable" && /HEIC/.test(x.warnings[0])));
  r = script("analyze-broll.mjs", ["b-roll"]);
  ok("analyze-broll gives a photo sharpness and no windows", r.status === 0 && json(r).clips.some((c) => c.kind === "image" && c.sharpness > 0 && !c.best_windows), r.stderr);
  r = script("extract-frames.mjs", ["b-roll", "--out", "work/photoframes"]);
  ok("extract-frames writes one preview for a photo", r.status === 0 && json(r).some((c) => c.kind === "image" && c.frames.length === 1 && existsSync(join(root, c.frames[0].image))), r.stderr);
  script("extract-frames.mjs", ["--clean", "--out", "work/photoframes"]);

  // a photo dropped into raw/: not a take, but still usable as B-roll
  r = ff(["-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=1", "-frames:v", "1", join(root, "raw", "photo in raw.jpg")]);
  mkdirSync(join(root, "work", "rawmix"), { recursive: true });
  ff(["-i", join(root, "raw", "take one (1).mp4"), "-t", "3", "-c", "copy", join(root, "work", "rawmix", "take.mp4")]);
  ff(["-i", join(root, "raw", "photo in raw.jpg"), join(root, "work", "rawmix", "photo.jpg")]);
  r = script("analyze-takes.mjs", ["work/rawmix", "--out", "work/takes_with_photo.json"]);
  ok("analyze-takes skips a photo in raw/ with a note", r.status === 0 && /1 photo/.test(r.stderr) && existsSync(join(root, "work/takes_with_photo.json")) && !readFileSync(join(root, "work/takes_with_photo.json"), "utf8").includes("photo.jpg"), r.stderr);
  r = script("analyze-broll.mjs", ["b-roll", "--photos-from", "raw"]);
  ok("analyze-broll --photos-from raw includes the photo, and no raw videos", r.status === 0 && json(r).clips.some((c) => /raw\/photo in raw\.jpg$/.test(c.file) && c.kind === "image") && !json(r).clips.some((c) => /raw\/take/.test(c.file)), r.stderr);
  r = script("extract-frames.mjs", ["b-roll", "--photos-from", "raw", "--out", "work/rawphotoframes"]);
  ok("extract-frames --photos-from raw previews the photo", r.status === 0 && json(r).some((c) => /photo in raw/.test(c.name) && c.kind === "image"), r.stderr);
  script("extract-frames.mjs", ["--clean", "--out", "work/rawphotoframes"]);

  // extract-frames and its delete guard
  r = script("extract-frames.mjs", ["b-roll", "--out", "work/frames"]);
  ok("extract-frames writes frames", r.status === 0 && existsSync(join(root, "work/frames/index.json")) || !hasRot, r.stderr);
  r = script("extract-frames.mjs", ["--clean", "--out", "raw"]);
  ok("extract-frames --clean refuses a folder outside work/", r.status !== 0 && existsSync(join(root, "raw")), r.stderr);
  r = script("extract-frames.mjs", ["--clean", "--out", "work/frames"]);
  ok("extract-frames --clean removes a folder inside work/", r.status === 0 && !existsSync(join(root, "work/frames")), r.stderr);

  // analyze-broll, clean-work, init-project
  if (hasRot) { r = script("analyze-broll.mjs", ["b-roll"]); ok("analyze-broll runs", r.status === 0 && json(r).clips.filter((c) => c.kind === "video").length === 1, r.stderr); }
  r = script("clean-work.mjs", []);
  ok("clean-work dry run lists files and deletes nothing", r.status === 0 && existsSync(join(root, "work/out/aroll.mp4")), r.stderr);
  const fresh = mkdtempSync(join(tmpdir(), "fitness-edit-init-"));
  r = script("init-project.mjs", [], fresh);
  ok("init-project scaffolds folders and the rules file", r.status === 0 && existsSync(join(fresh, "raw")) && existsSync(join(fresh, "editing-rules.md")) && existsSync(join(fresh, ".gitignore")) && existsSync(join(fresh, "docs", "styleguide.md")), r.stderr);
  writeFileSync(join(fresh, "editing-rules.md"), "mine");
  script("init-project.mjs", [], fresh);
  ok("init-project copies the starter sound effects and their index", existsSync(join(fresh, "sfx", "manifest.json")) && existsSync(join(fresh, "sfx", "SOURCES.md")) && existsSync(join(fresh, "sfx", "hit_punch_medium.wav")));
  ok("init-project never overwrites an existing rules file", readFileSync(join(fresh, "editing-rules.md"), "utf8") === "mine");
  rmSync(fresh, { recursive: true, force: true });
} catch (e) {
  failed++; console.log("FAIL  unexpected error:", e && e.stack ? e.stack : e);
} finally {
  rmSync(root, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
