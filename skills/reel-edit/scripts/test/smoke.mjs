#!/usr/bin/env node
// Smoke tests for the reel-edit scripts. Generates tiny synthetic clips with FFmpeg (no footage needed), runs every
// script in a throw-away project folder and checks the results. Used by CI on Windows and macOS.
// Usage: node <SKILL_DIR>/scripts/test/smoke.mjs
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, existsSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fillTemplate } from "../lib/layout.mjs";

const SCRIPTS = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = mkdtempSync(join(tmpdir(), "reel-edit-smoke-"));
let passed = 0, failed = 0;
const ok = (name, cond, extra = "") => { if (cond) { passed++; console.log(`ok    ${name}`); } else { failed++; console.log(`FAIL  ${name} ${extra}`); } };
const ff = (a) => spawnSync("ffmpeg", ["-v", "error", "-nostdin", "-y", ...a], { encoding: "utf8" });
const script = (name, args, cwd = root) => spawnSync(process.execPath, [join(SCRIPTS, name), ...args], { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
const json = (r) => JSON.parse(r.stdout);
// container duration in seconds
const probe = (file) => Number(JSON.parse(spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "json", file], { encoding: "utf8" }).stdout).format.duration);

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

  // analyze-takes: hesitation sounds per language and the speaker's own tics (never real words by default)
  mkdirSync(join(root, "work", "fw"), { recursive: true });
  writeFileSync(join(root, "work", "fw", "take one (1).words.json"), JSON.stringify([["so", 0.2], ["äh", 0.6], ["basically", 1.0], ["um", 1.4], ["euh", 1.8], ["right", 2.2]].map(([text, start]) => ({ text, start, end: start + 0.2 }))));
  const fl = (a) => { const x = script("analyze-takes.mjs", ["raw/take one (1).mp4", "--words", "work/fw", ...a]); return x.status === 0 ? json(x).takes[0].fillers.map((q) => q.word) : x.stderr; };
  ok("analyze-takes default (en) counts only um-type sounds, not words like 'so' or 'basically'", JSON.stringify(fl([])) === '["um"]', JSON.stringify(fl([])));
  ok("analyze-takes --lang de counts äh and --lang fr counts euh", JSON.stringify(fl(["--lang", "de"])) === '["äh"]' && JSON.stringify(fl(["--lang", "fr"])) === '["euh"]', JSON.stringify([fl(["--lang", "de"]), fl(["--lang", "fr"])]));
  ok("analyze-takes --filler adds the speaker's own tics on top of the language list", JSON.stringify(fl(["--filler", "basically,SO"])) === '["so","basically","um"]', JSON.stringify(fl(["--filler", "basically,SO"])));
  r = script("analyze-takes.mjs", ["raw/take one (1).mp4", "--lang", "xx"]);
  ok("analyze-takes names the languages when given an unknown one", r.status !== 0 && /en, es, fr, de, hi/.test(r.stderr), r.stderr);

  // build-captions glossary: how names and jargon are written, display only
  writeFileSync(join(root, "work", "gloss_words.json"), JSON.stringify([["Try", 0.1, 0.3], ["hyperframes,", 0.3, 0.8], ["for", 0.8, 0.9], ["vo2", 0.9, 1.3], ["max.", 1.3, 1.7]].map(([text, start, end]) => ({ text, start, end }))));
  writeFileSync(join(root, "work", "gloss_spec.json"), JSON.stringify({ words: "work/gloss_words.json", duration: 3, chunks: "Try hyperframes, for|vo2 max." }));
  writeFileSync(join(root, "work", "glossary.json"), JSON.stringify({ words: { hyperframes: "HyperFrames", vo2: "VO2" }, replace: [["\\bmax\\b", "MAX"]] }));
  r = script("build-captions.mjs", ["work/gloss_spec.json", "work/gloss.html", "--glossary", "work/glossary.json"]);
  const gh = r.status === 0 ? readFileSync(join(root, "work/gloss.html"), "utf8") : "";
  ok("build-captions glossary rewrites display words, keeps punctuation, and applies its replace list", r.status === 0 && gh.includes("HyperFrames,") && gh.includes(">VO2<") && gh.includes(">MAX<") && !gh.includes(">hyperframes,<"), r.stderr + gh.slice(0, 300));
  r = script("build-captions.mjs", ["work/gloss_spec.json", "work/gloss_plain.html"]);
  ok("build-captions without a glossary leaves the words as spoken", r.status === 0 && readFileSync(join(root, "work/gloss_plain.html"), "utf8").includes("hyperframes,"), r.stderr);
  r = script("build-captions.mjs", ["work/gloss_spec.json", "work/gloss_x.html", "--glossary", "work/none.json"]);
  ok("build-captions names a missing glossary", r.status !== 0 && /Glossary not found/.test(r.stderr), r.stderr);

  // plan-punchins: emphasis-driven, spaced, clear of cutaways and cuts
  const pw = [["this", 1], ["is", 1.4], ["huge", 2.0], ["and", 2.6], ["really", 6.0], ["big", 6.4], ["right", 7.0], ["here", 7.4], ["oh", 11.5], ["wow", 12.0], ["end", 12.5]].map(([text, start]) => ({ text, start, end: start + 0.3 }));
  writeFileSync(join(root, "work", "pw.json"), JSON.stringify(pw));
  writeFileSync(join(root, "work", "pspec.json"), JSON.stringify({ words: "work/pw.json", duration: 14, chunks: "this is *huge*|and *really big*|right *here*|oh *wow* end" }));
  const pj = (a, base) => { const x = script("plan-punchins.mjs", ["--spec", "work/pspec.json", "--out", "work/" + base, ...a]); return { x, d: x.status === 0 ? JSON.parse(readFileSync(join(root, "work", base + ".json"), "utf8")) : null }; };
  let pp = pj([], "pp1");
  ok("plan-punchins lands on emphasised words, one per run, spaced apart", pp.d && pp.d.effects.map((e) => e.word).join() === "huge,really,wow" && pp.d.skipped.some((s) => s.word === "here" && /within 3.5 s/.test(s.reason)), pp.x.stderr + JSON.stringify(pp.d));
  ok("plan-punchins writes a GSAP snippet that scales the A-roll element to the chosen peak", (() => { const g = readFileSync(join(root, "work/pp1.gsap.js"), "utf8"); return /tl\.fromTo\("#aroll-zoom", \{ scale: 1 \}, \{ scale: 1\.06/.test(g) && /tl\.set\("#aroll-zoom", \{ scale: 1, transformOrigin: "50% 40%" \}, 0\)/.test(g) && /wrapper <div/.test(g) && !/#aroll"/.test(g); })() && pp.d.effects.every((e) => e.type === "punch-in"));
  writeFileSync(join(root, "work", "ppb.json"), JSON.stringify([{ start: 5, end: 7 }]));
  writeFileSync(join(root, "work", "ppt.json"), JSON.stringify({ segments: [{ out_start: 0 }, { out_start: 12.2 }] }));
  pp = pj(["--plan", "work/ppb.json", "--timeline", "work/ppt.json"], "pp2");
  ok("plan-punchins keeps clear of cutaways and of A-roll cuts", pp.d && pp.d.effects.map((e) => e.word).join() === "huge,here" && pp.d.skipped.some((s) => /over a cutaway/.test(s.reason)) && pp.d.skipped.some((s) => /within 0.5 s of a cut/.test(s.reason)), JSON.stringify(pp.d));
  pp = pj(["--budget", "1", "--spacing", "0.5"], "pp3");
  ok("plan-punchins respects the budget per 10 s", pp.d && pp.d.effects.length === 2 && pp.d.skipped.some((s) => /over the budget of 1/.test(s.reason)), JSON.stringify(pp.d));
  r = script("plan-punchins.mjs", ["--spec", "work/pspec.json", "--scale", "1.3"]);
  ok("plan-punchins refuses a scale past the rules' 110%", r.status !== 0 && /1\.03 and 1\.10/.test(r.stderr), r.stderr);
  writeFileSync(join(root, "work", "pspec2.json"), JSON.stringify({ words: "work/pw.json", duration: 14, chunks: "this is huge" }));
  r = script("plan-punchins.mjs", ["--spec", "work/pspec2.json", "--out", "work/pp4"]);
  ok("plan-punchins plans nothing, and says why, when no words are emphasised", r.status === 0 && /nothing to plan/.test(r.stdout) && !existsSync(join(root, "work/pp4.json")), r.stdout);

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

  // qc retention + motion budget: a good plan passes, a bad one is caught, and nothing changes without --retention
  const baseArgs = ["exports/mix.mp4", "--width", "360", "--height", "640", "--fps", "30", "--timeline", "work/out/aroll.timeline.json", "--json"];
  ok("qc without --retention adds no retention rows", q && !q.rows.some((x) => /re-hook|motion effects|hook text/.test(x.name)));
  const goodPlan = { hook: { end: 2, text_on_screen_at: 0.4 }, rehooks: [{ at: 5 }], payoff: { at: 7 }, loop: true, send_moment: { at: 4, line: "send this to a friend" }, effects: [{ type: "punch-in", at: 1 }, { type: "whoosh", at: 1.1 }, { type: "punch-in", at: 6 }] };
  writeFileSync(join(root, "work", "retention_good.json"), JSON.stringify(goodPlan));
  r = script("qc.mjs", [...baseArgs, "--retention", "work/retention_good.json"]);
  const qg = r.stdout ? json(r) : null;
  const row = (qq, re) => qq && qq.rows.find((x) => re.test(x.name));
  ok("qc retention: a good plan passes every retention check", qg && ["first visual", "hook text", "re-hook", "motion effects"].every((n) => row(qg, new RegExp(n)) && row(qg, new RegExp(n)).status === "PASS"), JSON.stringify(qg && qg.rows.filter((x) => /first visual|hook text|re-hook|motion/.test(x.name))));
  ok("qc retention: loop and send moment are reported as declared, not measured", row(qg, /loop ending/).status === "INFO" && /send this to a friend/.test(row(qg, /send-worthy/).detail));
  const badPlan = { hook: { end: 2 }, rehooks: [], effects: Array.from({ length: 6 }, (_, i) => ({ type: i % 2 ? "shake" : "speed-ramp", at: 4 + i * 0.5 })) };
  writeFileSync(join(root, "work", "retention_bad.json"), JSON.stringify(badPlan));
  r = script("qc.mjs", [...baseArgs, "--retention", "work/retention_bad.json", "--first-change", "0.5", "--rehook-max", "3"]);
  const qb = r.stdout ? json(r) : null;
  ok("qc retention: an effect pile-up FAILS the motion budget and exits 1", r.status === 1 && row(qb, /motion effects/).status === "FAIL" && /6 from 4/.test(row(qb, /motion effects/).detail), JSON.stringify(row(qb, /motion effects/)));
  ok("qc retention: missing hook text and a long re-hook gap WARN (hypotheses never hard-fail)", row(qb, /hook text/).status === "WARN" && row(qb, /re-hook/).status === "WARN", JSON.stringify(qb && qb.rows.filter((x) => /hook/.test(x.name))));
  r = script("qc.mjs", [...baseArgs, "--retention", "work/retention_bad.json", "--motion-budget", "8"]);
  ok("qc retention: --motion-budget raises the cap", r.stdout && row(json(r), /motion effects/).status === "PASS");

  // build-overlays: every card type, tracks, timers, validation and the "never invent a number" check
  const allCards = [
    { type: "stat", at: 0.2, value: "10K", label: "first race" },
    { type: "location-stamp", at: 3, place: "Kyoto, Japan", sub: "day 3" },
    { type: "timestamp", at: 5.5, time: "6:30 AM", label: "wake up" },
    { type: "step", at: 8, n: 2, text: "whisk the eggs" },
    { type: "list-item", at: 11, n: 1, text: "the first mistake" },
    { type: "price", at: 14, value: "$49", was: "$79", label: "today" },
    { type: "rating", at: 17, label: "comfort", value: 4, max: 5 },
    { type: "product-tag", at: 20, brand: "Acme", name: "Daily Serum", detail: "30 ml" },
    { type: "timer", at: 23, from: 3, label: "rest" },
    { type: "lower-third", at: 27, title: "Sam Rivera", sub: "trail runner" },
    { type: "chapter-title", at: 30, title: "Part two" },
    { type: "before-after", at: 33, side: "after" },
  ];
  writeFileSync(join(root, "work", "ov_all.json"), JSON.stringify({ duration: 40, theme: "clean-card", cards: allCards }));
  r = script("build-overlays.mjs", ["work/ov_all.json", "work/overlays_all.html"]);
  const oh = r.status === 0 ? readFileSync(join(root, "work", "overlays_all.html"), "utf8") : "";
  ok("build-overlays builds every card type", r.status === 0 && allCards.every((c, i) => oh.includes(`id="ov${String(i + 1).padStart(2, "0")}"`) && oh.includes(`t-${c.type}`)) && oh.includes('window.__timelines["overlays"]'), r.stderr);
  ok("build-overlays timer ticks down once per second", ["02", "01", "00"].every((n, k) => oh.includes(`textContent: "00:${n}" }, ${23 + k + 1}`)), "ticks missing");
  ok("build-overlays draws rating stars with CSS, 4 of 5 filled", (oh.match(/<i class="st on"><\/i>/g) || []).length === 4 && (oh.match(/<i class="st"><\/i>/g) || []).length === 1);
  ok("build-overlays escapes text", (() => { writeFileSync(join(root, "work", "ov_x.json"), JSON.stringify({ duration: 5, cards: [{ type: "stat", at: 0.5, value: "<b>&", label: "x" }] })); const rr = script("build-overlays.mjs", ["work/ov_x.json", "work/ov_x.html"]); return rr.status === 0 && readFileSync(join(root, "work", "ov_x.html"), "utf8").includes("&lt;B&gt;&amp;"); })());
  writeFileSync(join(root, "work", "ov_over.json"), JSON.stringify({ duration: 10, cards: [{ type: "stat", at: 1, dur: 3, value: "1", label: "a", anchor: "top-left" }, { type: "stat", at: 2, dur: 3, value: "2", label: "b", anchor: "top-left" }, { type: "lower-third", at: 2.5, title: "Sam" }] }));
  r = script("build-overlays.mjs", ["work/ov_over.json", "work/ov_over.html"]);
  const ovh = readFileSync(join(root, "work", "ov_over.html"), "utf8");
  ok("build-overlays puts overlapping cards on separate tracks and warns about a shared anchor", r.status === 0 && /3 card\(s\) on 3 track\(s\)/.test(r.stdout) && /overlap at the same anchor \(top-left\)/.test(r.stdout) && ovh.includes('data-track-index="2"'), r.stdout + r.stderr);
  for (const [name, bad, re] of [
    ["an unknown card type", { type: "banner", at: 1 }, /unknown or missing 'type'/],
    ["a card missing a required field", { type: "stat", at: 1, label: "x" }, /missing 'value'/],
    ["a card after the film ends", { type: "stat", at: 99, value: "1" }, /after the film ends/],
    ["an unknown anchor", { type: "stat", at: 1, value: "1", anchor: "nowhere" }, /unknown anchor/],
  ]) {
    writeFileSync(join(root, "work", "ov_bad.json"), JSON.stringify({ duration: 10, cards: [bad] }));
    r = script("build-overlays.mjs", ["work/ov_bad.json", "work/ov_bad.html"]);
    ok(`build-overlays rejects ${name}`, r.status !== 0 && re.test(r.stderr), r.stderr);
  }
  // words said: "run ... ten ... k" near 1 s, so a "10K" card is fine and a "15 KM" card is not
  writeFileSync(join(root, "work", "ov_words.json"), JSON.stringify([{ text: "my", start: 0.2, end: 0.4 }, { text: "first", start: 0.4, end: 0.7 }, { text: "ten", start: 0.7, end: 0.9 }, { text: "k", start: 0.9, end: 1.2 }]));
  writeFileSync(join(root, "work", "ov_num.json"), JSON.stringify({ duration: 10, words: "work/ov_words.json", cards: [{ type: "stat", at: 1, dur: 2, value: "10K", label: "ok" }, { type: "stat", at: 5, dur: 2, value: "15 KM", label: "invented" }] }));
  r = script("build-overlays.mjs", ["work/ov_num.json", "work/ov_num.html"]);
  ok("build-overlays warns about a number the speaker never says, and not about one they do", r.status === 0 && /"15 KM" shows 15/.test(r.stdout) && !/"10K" shows/.test(r.stdout), r.stdout);
  r = script("build-overlays.mjs", ["work/ov_all.json", "work/ov_th.html", "--theme", "nope"]);
  ok("build-overlays names every theme when given an unknown one", r.status !== 0 && /bold-hud/.test(r.stderr) && /soft-glass/.test(r.stderr), r.stderr);
  const BUNDLED2 = ["Oswald", "Poppins", "Nunito", "Playfair Display", "Lato"];
  for (const th of ["bold-hud", "clean-card", "soft-glass", "editorial-light"]) {
    writeFileSync(join(root, "work", "ov_t.json"), JSON.stringify({ duration: 10, theme: th, cards: [{ type: "stat", at: 1, value: "5", label: "x" }] }));
    r = script("build-overlays.mjs", ["work/ov_t.json", "work/ov_t.html"]);
    const fam = (readFileSync(join(root, "work", "ov_t.html"), "utf8").match(/\.ov-in \{[^}]*font-family: "([^"]+)"/) || [])[1];
    ok(`build-overlays theme ${th} uses a bundled font`, r.status === 0 && BUNDLED2.includes(fam), `font=${fam} ${r.stderr}`);
  }

  // overlay text never goes under the 28 px phone-legibility floor (found by a real HyperFrames check)
  writeFileSync(join(root, "work", "floor_spec.json"), JSON.stringify({ duration: 10, cards: [{ type: "location-stamp", at: 1, place: "Lisbon", sub: "day 1" }, { type: "price", at: 4, value: "9", label: "x" }, { type: "lower-third", at: 6, title: "Name", sub: "role" }, { type: "product-tag", at: 8, name: "Serum", detail: "d" }] }));
  for (const th of ["bold-hud", "clean-card", "soft-glass", "editorial-light"]) {
    r = script("build-overlays.mjs", ["work/floor_spec.json", `work/floor_${th}.html`, "--theme", th]);
    const sizes = r.status === 0 ? [...readFileSync(join(root, `work/floor_${th}.html`), "utf8").matchAll(/(\.l|\.v\.sm|\.v\.pill) \{[^}]*?font-size: (\d+)px/g)].map((m) => Number(m[2])) : [0];
    ok(`build-overlays theme ${th}: label and small value text are at least 28 px`, r.status === 0 && sizes.length >= 2 && Math.min(...sizes) >= 28, JSON.stringify(sizes) + r.stderr);
  }
  // every anchor keeps cards inside the band the platforms leave clear on 1080x1920 (y 288-1248, x 120-888, right edge 780 below y 840)
  const allAnchors = ["top-left", "top-center", "top-right", "mid-left", "center", "mid-right", "low-left", "low-center", "low-right"];
  writeFileSync(join(root, "work", "anchor_spec.json"), JSON.stringify({ duration: 30, cards: allAnchors.map((a, i) => ({ type: "stat", at: 1 + i * 3, value: "1", label: "l", anchor: a })) }));
  r = script("build-overlays.mjs", ["work/anchor_spec.json", "work/anchors.html"]);
  const anchorHtml = r.status === 0 ? readFileSync(join(root, "work/anchors.html"), "utf8") : "";
  const geo = Object.fromEntries([...anchorHtml.matchAll(/\.ov-([a-z-]+) \{ left: (\d+)px; top: (\d+)px; width: (\d+)px; text-align: (\w+)/g)].map((m) => [m[1], { left: +m[2], top: +m[3], width: +m[4], ta: m[5] }]));
  const offBand = allAnchors.filter((a) => { const g = geo[a]; if (!g) return true; const right = g.left + g.width, tall = 200; return g.top < 288 || g.top + tall > 1248 || (g.ta === "right" && right > (g.top + tall > 840 ? 810 : 910)) || (g.ta === "left" && g.left < 100); });
  ok("build-overlays: all nine anchors keep cards inside the platform-safe band", r.status === 0 && Object.keys(geo).length === 9 && offBand.length === 0, JSON.stringify(offBand) + JSON.stringify(geo));
  const lowTop = geo["low-center"] ? geo["low-center"].top : 0;
  ok("build-overlays: a low-row card clears the newer caption presets' low zone (which starts at y 1030)", lowTop > 0 && lowTop + 120 <= 1030, String(lowTop));
  writeFileSync(join(root, "work", "tiny_theme.json"), JSON.stringify({ label_size: 18 }));
  r = script("build-overlays.mjs", ["work/floor_spec.json", "work/floor_tiny.html", "--style", "work/tiny_theme.json"]);
  ok("build-overlays raises a custom theme's too-small label size and says so", r.status === 0 && /label_size 18 is under 28/.test(r.stdout + r.stderr) && /\.l \{[^}]*font-size: 28px/.test(readFileSync(join(root, "work/floor_tiny.html"), "utf8")), r.stdout + r.stderr);

  // build-captions
  const words = [["Hello", 0.3, 0.6], ["and", 0.6, 0.8], ["welcome", 0.8, 1.2], ["to", 1.2, 1.3], ["the", 1.3, 1.4], ["run", 1.4, 1.9]].map(([text, start, end]) => ({ text, start, end }));
  writeFileSync(join(root, "work", "words.json"), JSON.stringify(words));
  writeFileSync(join(root, "work", "captions_spec.json"), JSON.stringify({ words: "work/words.json", duration: 3, chunks: "Hello and *welcome*|to the !run" }));
  r = script("build-captions.mjs", ["work/captions_spec.json", "work/captions.html", "--preset", "bold-block"]);
  const html = existsSync(join(root, "work/captions.html")) ? readFileSync(join(root, "work/captions.html"), "utf8") : "";
  ok("build-captions writes a composition with every group", r.status === 0 && html.includes('id="cap01"') && html.includes('id="cap02"') && html.includes('window.__timelines["captions"]'), r.stderr);
  // the newer presets build, use only bundled fonts, and the karaoke reveal lights words one by one
  const BUNDLED = ["Inter", "Montserrat", "Outfit", "Nunito", "Oswald", "League Gothic", "Archivo Black", "EB Garamond", "Playfair Display", "Roboto", "Open Sans", "Lato", "Poppins"];
  for (const preset of ["lowercase-serif", "soft-lowercase", "karaoke-word", "lyric-sync"]) {
    r = script("build-captions.mjs", ["work/captions_spec.json", `work/captions_${preset}.html`, "--preset", preset]);
    const h = r.status === 0 ? readFileSync(join(root, "work", `captions_${preset}.html`), "utf8") : "";
    const fam = (h.match(/font-family: "([^"]+)"/) || [])[1];
    ok(`build-captions --preset ${preset} builds with a bundled font`, r.status === 0 && h.includes('id="cap02"') && BUNDLED.includes(fam), `${r.stderr} font=${fam}`);
  }
  r = script("build-captions.mjs", ["work/captions_spec.json", "work/captions_karaoke.html", "--preset", "karaoke-word"]);
  const kh = readFileSync(join(root, "work", "captions_karaoke.html"), "utf8");
  ok("karaoke reveal lights each word and dims it again", (kh.match(/color: "#FFFFFF", scale: 1.06/g) || []).length === 6 && (kh.match(/scale: 1, duration: 0.07/g) || []).length === 6, "expected 6 on/off tweens for 6 words");
  r = script("build-captions.mjs", ["work/captions_spec.json", "work/captions_lyric.html", "--preset", "lyric-sync"]);
  ok("lyric-sync defaults to the middle zone", /class="clip cap cap-mid"/.test(readFileSync(join(root, "work", "captions_lyric.html"), "utf8")));
  r = script("build-captions.mjs", ["work/captions_spec.json", "work/x.html", "--preset", "nope"]);
  ok("build-captions names every preset when given an unknown one", r.status !== 0 && /karaoke-word/.test(r.stderr) && /clean/.test(r.stderr), r.stderr);
  // the four newer caption presets sit inside the band; karaoke-word is narrow enough for TikTok's right rail
  for (const p of ["lowercase-serif", "soft-lowercase", "karaoke-word", "lyric-sync"]) {
    r = script("build-captions.mjs", ["work/captions_spec.json", `work/zone_${p}.html`, "--preset", p]);
    const zh = r.status === 0 ? readFileSync(join(root, `work/zone_${p}.html`), "utf8") : "";
    const tops = [...zh.matchAll(/top: (\d+)px; height: (\d+)px/g)].map((m) => +m[1] + +m[2]);
    ok(`build-captions ${p}: its caption zone ends by y 1248`, r.status === 0 && tops.length > 0 && Math.max(...tops) <= 1248, JSON.stringify(tops) + r.stderr);
  }
  r = script("build-captions.mjs", ["work/captions_spec.json", "work/zone_old.html", "--preset", "bold-block"]);
  ok("build-captions: the older presets keep their 1250 to 1440 zone (unchanged, on purpose)", r.status === 0 && /top: 1250px; height: 190px/.test(readFileSync(join(root, "work/zone_old.html"), "utf8")), r.stderr);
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
  const fresh = mkdtempSync(join(tmpdir(), "reel-edit-init-"));
  r = script("init-project.mjs", ["--legacy"], fresh);
  ok("init-project scaffolds folders and the rules file", r.status === 0 && existsSync(join(fresh, "raw")) && existsSync(join(fresh, "editing-rules.md")) && existsSync(join(fresh, ".gitignore")) && existsSync(join(fresh, "docs", "styleguide.md")), r.stderr);
  writeFileSync(join(fresh, "editing-rules.md"), "mine");
  script("init-project.mjs", ["--legacy"], fresh);
  ok("init-project copies the starter sound effects and their index", existsSync(join(fresh, "sfx", "manifest.json")) && existsSync(join(fresh, "sfx", "SOURCES.md")) && existsSync(join(fresh, "sfx", "hit_punch_medium.wav")));
  ok("init-project never overwrites an existing rules file", readFileSync(join(fresh, "editing-rules.md"), "utf8") === "mine");
  rmSync(fresh, { recursive: true, force: true });

  // music-led mode: beat grid -> cut-to-beats -> apply-look -> mix-music, on a synthetic 120 bpm click track
  const ml = mkdtempSync(join(tmpdir(), "reel-edit-musicled-"));
  for (const d of ["b-roll", "music", "work"]) mkdirSync(join(ml, d), { recursive: true });
  const mlr = (name, a) => script(name, a, ml);
  r = ff(["-f", "lavfi", "-i", "aevalsrc='0.8*sin(2*PI*1000*t)*exp(-60*mod(t,0.5))':s=44100:d=30", "-c:a", "libmp3lame", join(ml, "music", "click.mp3")]);
  ok("generate a 120 bpm click track", r.status === 0, r.stderr);
  ff(["-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=8", "-pix_fmt", "yuv420p", join(ml, "b-roll", "a.mp4")]);
  ff(["-f", "lavfi", "-i", "testsrc2=size=360x640:rate=60:duration=6", "-pix_fmt", "yuv420p", join(ml, "b-roll", "b60.mp4")]);
  ff(["-f", "lavfi", "-i", "smptebars=size=720x1280:rate=30:duration=5", "-pix_fmt", "yuv420p", join(ml, "b-roll", "c.mp4")]);
  ff(["-f", "lavfi", "-i", "testsrc2=size=720x1280:rate=1", "-frames:v", "1", join(ml, "b-roll", "p.jpg")]);
  r = mlr("beat-grid.mjs", ["music/click.mp3", "--from", "0", "--to", "28", "--skip", "0", "--out", "work/grid_default_len.json"]);
  ok("beat-grid with --from/--to and no --film-length scans for that stretch's length, not a 48 s default", r.status === 0 && JSON.parse(readFileSync(join(ml, "work/grid_default_len.json"), "utf8")).params.film_length_s === 28, r.stderr);
  r = mlr("beat-grid.mjs", ["music/click.mp3", "--from", "0", "--to", "28", "--skip", "0", "--film-length", "20", "--out", "work/grid.json"]);
  const grid = existsSync(join(ml, "work", "grid.json")) ? JSON.parse(readFileSync(join(ml, "work", "grid.json"), "utf8")) : null;
  ok("beat-grid finds 120 bpm on the click track", grid && grid.grid && Math.abs(grid.grid.bpm - 120) < 0.5 && grid.grid.max_abs_drift_ms <= 20, r.stderr);
  const mplan = { grid: "work/grid.json", rhythm: "build", size: "540x960", clips: [
    { file: "b-roll/a.mp4", start: 0.5, chapter: "arrive" },
    { file: "b-roll/b60.mp4", start: 0.2, beats: 4, speed: 0.5 },
    { file: "b-roll/p.jpg", beats: 2 },
    { file: "b-roll/c.mp4", start: 1, beats: 4, ramp: { to: 0.35, from_frac: 0.5, steps: 5 } },
    { file: "b-roll/a.mp4", start: 4 },
    { file: "b-roll/b60.mp4", start: 3 },
  ] };
  writeFileSync(join(ml, "work", "plan.json"), JSON.stringify(mplan));
  r = mlr("cut-to-beats.mjs", ["work/plan.json", "work/montage.mp4"]);
  ok("cut-to-beats renders a montage", r.status === 0 && existsSync(join(ml, "work", "montage.mp4")), r.stderr);
  const tl = existsSync(join(ml, "work", "montage.timeline.json")) ? JSON.parse(readFileSync(join(ml, "work", "montage.timeline.json"), "utf8")) : null;
  ok("cut-to-beats: rhythm 'build' gives 4,4,2,2,2,1 beats and each cut lands on a beat time", tl && tl.segments.map((s) => s.beats).join() === "4,4,2,4,2,1" && tl.segments.every((s) => Math.abs(s.out_start - grid.grid.film_beats_s[s.beat_start]) <= 1 / 60 + 1e-6), JSON.stringify(tl && tl.segments.map((s) => [s.beats, s.out_start])));
  r = spawnSync("ffprobe", ["-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames,width,height:stream_tags=:format=duration", "-of", "json", join(ml, "work", "montage.mp4")], { encoding: "utf8" });
  const mv = JSON.parse(r.stdout).streams[0];
  ok("cut-to-beats: exactly the frame count of the beat grid (no drift), one frame size, no audio", Number(mv.nb_read_frames) === Math.round(grid.grid.film_beats_s[17] * 30) && mv.width === 540 && mv.height === 960 && !JSON.parse(spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type", "-of", "json", join(ml, "work", "montage.mp4")], { encoding: "utf8" }).stdout).streams.some((s) => s.codec_type === "audio"), JSON.stringify(mv));
  ok("cut-to-beats warns about slow motion from a 30 fps source and reports bar alignment", /slowed to 0.35x from a 30 fps source/.test(r.stdout + (mlr("cut-to-beats.mjs", ["work/plan.json", "work/m2.mp4", "--no-render"]).stdout)));
  r = mlr("cut-to-beats.mjs", ["work/plan.json", "work/m3.mp4", "--no-render"]);
  ok("cut-to-beats --no-render plans without rendering", r.status === 0 && !existsSync(join(ml, "work", "m3.mp4")) && existsSync(join(ml, "work", "m3.timeline.json")), r.stderr);
  ok("cut-to-beats prints where to start the music", /start the track at \d/.test(r.stdout));
  const withClip = (patch) => { const p = JSON.parse(JSON.stringify(mplan)); patch(p); writeFileSync(join(ml, "work", "p_bad.json"), JSON.stringify(p)); return mlr("cut-to-beats.mjs", ["work/p_bad.json", "work/bad.mp4", "--no-render"]); };
  r = withClip((p) => { p.clips[0].start = 7.5; p.clips[0].beats = 4; });
  ok("cut-to-beats stops when a clip has too little footage and says how many beats fit", r.status !== 0 && /needs 2 s of footage from 7.5 s/.test(r.stderr) && /beat\(s\) fit/.test(r.stderr), r.stderr);
  r = withClip((p) => { p.rhythm = "nonsense"; delete p.clips[1].beats; });
  ok("cut-to-beats rejects an unknown rhythm and names the valid ones", r.status !== 0 && /steady/.test(r.stderr) && /breathe/.test(r.stderr), r.stderr);
  r = withClip((p) => { p.clips = Array.from({ length: 40 }, () => ({ file: "b-roll/a.mp4", beats: 4 })); });
  ok("cut-to-beats stops when the plan is longer than the music grid", r.status !== 0 && /grid has \d+ beats/.test(r.stderr), r.stderr);
  r = withClip((p) => { delete p.grid; });
  ok("cut-to-beats needs a grid or a bpm", r.status !== 0 && /either 'grid'/.test(r.stderr), r.stderr);
  r = withClip((p) => { delete p.grid; p.bpm = 100; });
  ok("cut-to-beats with an assumed bpm says it is assumed", r.status === 0 && /ASSUMED/.test(r.stdout), r.stdout + r.stderr);
  r = withClip((p) => { p.clips[2].file = "b-roll/missing.jpg"; });
  ok("cut-to-beats names a missing source file", r.status !== 0 && /not found: b-roll\/missing.jpg/.test(r.stderr), r.stderr);

  // apply-look: warm look moves red up and blue down; strength 0 changes nothing; bad input is refused
  ff(["-f", "lavfi", "-i", "color=c=0x808080:s=64x64:r=30:d=1", "-pix_fmt", "yuv420p", join(ml, "work", "gray.mp4")]);
  const meanRgb = (file) => { const rr = spawnSync("ffmpeg", ["-v", "error", "-nostdin", "-i", file, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 24 }); const b = rr.stdout; let R = 0, G = 0, B = 0; const n = b.length / 3; for (let i = 0; i < b.length; i += 3) { R += b[i]; G += b[i + 1]; B += b[i + 2]; } return { R: R / n, G: G / n, B: B / n }; };
  r = mlr("apply-look.mjs", ["work/gray.mp4", "work/warm.mp4", "--look", "film-warm"]);
  const warm = meanRgb(join(ml, "work", "warm.mp4"));
  ok("apply-look film-warm makes grey warmer (red up, blue down)", r.status === 0 && warm.R > warm.B + 8, JSON.stringify(warm) + r.stderr);
  r = mlr("apply-look.mjs", ["work/gray.mp4", "work/cool.mp4", "--look", "moody"]);
  const moody = meanRgb(join(ml, "work", "cool.mp4"));
  ok("apply-look moody darkens and cools", r.status === 0 && moody.R < 125 && moody.B > moody.R - 20 && moody.R < warm.R, JSON.stringify(moody));
  r = mlr("apply-look.mjs", ["work/gray.mp4", "work/zero.mp4", "--look", "film-warm", "--strength", "0"]);
  const zero = meanRgb(join(ml, "work", "zero.mp4"));
  ok("apply-look --strength 0 leaves the picture unchanged", r.status === 0 && Math.abs(zero.R - 128) <= 2 && Math.abs(zero.B - 128) <= 2, JSON.stringify(zero));
  r = mlr("apply-look.mjs", ["work/gray.mp4", "work/half.mp4", "--look", "film-warm", "--strength", "0.5"]);
  const half = meanRgb(join(ml, "work", "half.mp4"));
  ok("apply-look --strength 0.5 lands between the original and the full look", r.status === 0 && half.R > 128 && half.R < warm.R && half.B < 128 && half.B > warm.B, JSON.stringify(half));
  r = mlr("apply-look.mjs", ["work/montage.mp4", "work/graded.mp4", "--look", "golden", "--grain", "8", "--vignette", "0.5", "--draft"]);
  ok("apply-look keeps the montage length with grain and vignette", r.status === 0 && Math.abs(probe(join(ml, "work", "graded.mp4")) - probe(join(ml, "work", "montage.mp4"))) < 0.05, r.stderr);
  r = mlr("apply-look.mjs", ["work/gray.mp4", "work/x.mp4", "--look", "nope"]);
  ok("apply-look rejects an unknown look and lists the valid ones", r.status !== 0 && /film-warm/.test(r.stderr) && /golden/.test(r.stderr), r.stderr);
  r = mlr("apply-look.mjs", ["work/gray.mp4", "work/x.mp4", "--look", "moody", "--grain", "99"]);
  ok("apply-look rejects an out-of-range grain", r.status !== 0 && /--grain must be between/.test(r.stderr), r.stderr);
  r = mlr("apply-look.mjs", ["--list"]);
  ok("apply-look --list prints the looks", r.status === 0 && /^film-warm\t/m.test(r.stdout) && /^none\t/m.test(r.stdout));

  // mix-music: the track is the soundtrack; picture copied; effects placed; honest about an unreachable loudness target
  writeFileSync(join(ml, "work", "sfx.json"), JSON.stringify([{ file: join(SCRIPTS, "..", "assets", "sfx", "hit_punch_medium.wav"), at: 2, gain_db: -9 }]));
  r = mlr("mix-music.mjs", ["work/graded.mp4", "work/final.mp4", "--music", "music/click.mp3", "--music-start", String(grid ? grid.grid.skip_file_seconds : 0), "--sfx", "work/sfx.json"]);
  const mres = r.status === 0 ? json(r) : null;
  ok("mix-music writes audio + the untouched picture and reports loudness", mres && mres.sfx === 1 && Number.isFinite(mres.output_lufs) && mres.true_peak_dbfs <= -1.4 && Math.abs(probe(join(ml, "work", "final.mp4")) - probe(join(ml, "work", "graded.mp4"))) < 0.05, r.stderr + r.stdout);
  ok("mix-music warns when a peaky track cannot reach the loudness target", mres && /too peaky/.test(mres.warning || ""), JSON.stringify(mres));
  r = mlr("mix-music.mjs", ["work/graded.mp4", "work/x.mp4", "--music", "music/click.mp3", "--music-start", "25"]);
  ok("mix-music stops when the track runs out", r.status !== 0 && /track runs out/.test(r.stderr), r.stderr);
  rmSync(ml, { recursive: true, force: true });

  // reference DNA: measure pace and look, compare an edit against a reference
  const dna = mkdtempSync(join(tmpdir(), "reel-edit-dna-"));
  const shots = (out, d, n) => { const inp = [], fc = []; for (let i = 0; i < n; i++) { inp.push("-f", "lavfi", "-i", `color=c=${i % 2 ? "white" : "black"}:s=270x480:r=30:d=${d}`); fc.push(`[${i}:v]`); } return ff([...inp, "-filter_complex", `${fc.join("")}concat=n=${n}:v=1:a=0[v]`, "-map", "[v]", "-pix_fmt", "yuv420p", join(dna, out)]); };
  shots("fast.mp4", 1, 12); shots("slow.mp4", 4, 3);
  const dn = (a) => script("style-dna.mjs", a, dna);
  r = dn(["fast.mp4", "--json"]);
  const fastDna = r.status === 0 ? json(r) : null;
  ok("style-dna counts the cuts of a fast video exactly and labels it fast", fastDna && fastDna.cuts === 11 && fastDna.shot_median_s === 1 && fastDna.pace_label === "fast" && fastDna.first_cut_s === 1 && fastDna.audio === "none", r.stderr + JSON.stringify(fastDna));
  r = dn(["slow.mp4", "--json"]);
  const slowDna = r.status === 0 ? json(r) : null;
  ok("style-dna counts the cuts of a slow video exactly and labels it calm", slowDna && slowDna.cuts === 2 && slowDna.shot_median_s === 4 && slowDna.pace_label === "calm" && slowDna.shot_longest_s === 4, JSON.stringify(slowDna));
  r = dn(["slow.mp4", "--ref", "fast.mp4", "--json"]);
  const cmp = r.status === 0 ? json(r) : null;
  const row2 = (m) => cmp && cmp.rows.find((x) => x.metric.startsWith(m));
  ok("style-dna --ref reports a calm edit as slower than a fast reference, and says what it cannot see", cmp && row2("cuts per 10 s").verdict === "lower than the reference" && row2("median shot").verdict === "higher than the reference" && /calm/.test(cmp.pace.yours) && /Cannot see|cannot see|On-screen text/.test(cmp.cannot_see), JSON.stringify(cmp && cmp.rows.slice(0, 3)));
  r = dn(["fast.mp4", "--ref", "fast.mp4,fast.mp4", "--json"]);
  ok("style-dna matches a video against itself on every number (several refs use the median)", r.status === 0 && json(r).rows.length >= 6 && json(r).rows.every((x) => x.verdict === "match"), r.stdout.slice(0, 300));
  r = script("style-dna.mjs", ["raw/take one (1).mp4", "--json"]);
  ok("style-dna measures loudness and near-silence when there is audio", r.status === 0 && Number.isFinite(json(r).loudness_lufs) && Number.isFinite(json(r).near_silent_share_pct), r.stderr);
  r = dn(["nope.mp4"]);
  ok("style-dna names a missing file", r.status !== 0 && /Not found: nope.mp4/.test(r.stderr), r.stderr);
  // contact sheet: the cell at each stated time must show that time's frame (black on even seconds, white on odd)
  const sheetDims = (f) => { const o = JSON.parse(spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "json", f], { encoding: "utf8" }).stdout).streams[0]; return [o.width, o.height]; };
  const cellMeans = (f, W, H, cols, n) => { const raw = spawnSync("ffmpeg", ["-v", "error", "-nostdin", "-i", f, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "-"], { maxBuffer: 1 << 26 }).stdout, SW = sheetDims(f)[0], out = []; for (let i = 0; i < n; i++) { const x0 = (i % cols) * W + 20, y0 = Math.floor(i / cols) * H + 20; let s = 0, c = 0; for (let y = y0; y < y0 + H - 40; y += 8) for (let x = x0; x < x0 + W - 40; x += 8) { s += raw[y * SW + x]; c++; } out.push(s / c); } return out; };
  r = script("contact-sheet.mjs", ["fast.mp4", "--out", join(dna, "all.jpg"), "--times", "0.5,1.5,2.5,3.5,4.5,5.5,6.5,7.5", "--cols", "4"], dna);
  const sheetJson = JSON.parse(readFileSync(join(dna, "all.json"), "utf8"));
  const means = r.status === 0 ? cellMeans(join(dna, "all.jpg"), 270, 480, 4, 8) : [];
  ok("contact-sheet writes a grid of the right size and a JSON of cell times in reading order", r.status === 0 && JSON.stringify(sheetDims(join(dna, "all.jpg"))) === "[1080,960]" && sheetJson.frames.length === 8 && sheetJson.frames[5].row === 2 && sheetJson.frames[5].col === 2 && sheetJson.frames[5].at_s === 5.5, r.stderr);
  ok("contact-sheet cells show the frame of their stated time (black, white, black, white...)", means.length === 8 && means.every((m, i) => (i % 2 === 0 ? m < 40 : m > 215)), JSON.stringify(means.map(Math.round)));
  r = script("contact-sheet.mjs", ["fast.mp4", "--out", join(dna, "hook.jpg"), "--hook"], dna);
  const hk = JSON.parse(readFileSync(join(dna, "hook.json"), "utf8"));
  ok("contact-sheet --hook takes 12 frames across the first 3 seconds", r.status === 0 && hk.frames.length === 12 && hk.frames[0].at_s === 0 && hk.frames[11].at_s === 3 && hk.columns === 6 && hk.rows === 2, r.stderr);
  r = script("contact-sheet.mjs", ["fast.mp4", "--out", join(dna, "bad.jpg"), "--times", "99"], dna);
  ok("contact-sheet refuses a time outside the film", r.status !== 0 && /between 0 and 12/.test(r.stderr), r.stderr);
  writeFileSync(join(dna, "tl.json"), JSON.stringify({ segments: [0, 3, 6, 9].map((s, i) => ({ n: i + 1, out_start: s })) }));
  r = script("contact-sheet.mjs", ["fast.mp4", "--out", join(dna, "cuts.jpg"), "--count", "4", "--cuts", "tl.json"], dna);
  const cj = JSON.parse(readFileSync(join(dna, "cuts.json"), "utf8"));
  ok("contact-sheet --cuts adds a frame just after every cut", r.status === 0 && [3.1, 6.1, 9.1].every((t2) => cj.frames.some((f) => Math.abs(f.at_s - t2) < 0.001)) && cj.frames.length === 7, JSON.stringify(cj.frames.map((f) => f.at_s)));
  rmSync(dna, { recursive: true, force: true });

  // make-variants: other shapes from one export, nothing cropped in blur mode, never overwriting
  const vr = mkdtempSync(join(tmpdir(), "reel-edit-var-"));
  ff(["-f", "lavfi", "-i", "testsrc2=size=360x640:rate=30:duration=3", "-f", "lavfi", "-i", "sine=f=440:d=3", "-shortest", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-c:a", "aac", join(vr, "src.mp4")]);
  const vs = (a) => script("make-variants.mjs", a, vr);
  r = vs(["src.mp4", "--formats", "4:5,1:1,16:9", "--base", "360", "--draft"]);
  const dimsOf = (n) => { const o = JSON.parse(spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height", "-of", "json", join(vr, n)], { encoding: "utf8" }).stdout).streams; const v = o.find((s) => s.codec_type === "video"); return { size: v.width + "x" + v.height, audio: o.some((s) => s.codec_type === "audio") }; };
  ok("make-variants writes 4:5, 1:1 and 16:9 at the right sizes with the audio kept", r.status === 0 && dimsOf("src_4x5.mp4").size === "360x450" && dimsOf("src_1x1.mp4").size === "360x360" && dimsOf("src_16x9.mp4").size === "640x360" && ["src_4x5.mp4", "src_1x1.mp4", "src_16x9.mp4"].every((n) => dimsOf(n).audio) && Math.abs(probe(join(vr, "src_1x1.mp4")) - probe(join(vr, "src.mp4"))) < 0.2, r.stderr + r.stdout);
  ok("make-variants warns how far the picture shrinks in the blur-fill frame", /scaled to 56% of its width/.test(r.stdout) && /shrink to that size/.test(r.stdout), r.stdout);
  const lum = (file, x0, y0, w, h) => { const o = spawnSync("ffmpeg", ["-v", "error", "-nostdin", "-i", file, "-frames:v", "1", "-vf", `crop=${w}:${h}:${x0}:${y0},scale=1:1`, "-f", "rawvideo", "-pix_fmt", "gray", "-"], { maxBuffer: 1 << 20 }).stdout; return o[0]; };
  ok("make-variants blur mode fills the side bars with a blurred copy, not black", lum(join(vr, "src_16x9.mp4"), 4, 100, 60, 120) > 12, String(lum(join(vr, "src_16x9.mp4"), 4, 100, 60, 120)));
  r = vs(["src.mp4", "--formats", "1:1", "--base", "360", "--draft"]);
  ok("make-variants never overwrites an existing variant", r.status === 0 && /skipped 1:1/.test(r.stdout) && /never overwritten/.test(r.stdout), r.stdout);
  r = vs(["src.mp4", "--formats", "1:1", "--mode", "crop", "--base", "360", "--draft", "--out-dir", "crop"]);
  ok("make-variants crop mode says how much of the frame it removes and that the caption area may go", r.status === 0 && /removes 44%/.test(r.stdout) && /caption/.test(r.stdout) && dimsOf("crop/src_1x1.mp4").size === "360x360", r.stdout + r.stderr);
  r = vs(["src.mp4", "--formats", "9:16", "--base", "360", "--draft", "--out-dir", "same"]);
  ok("make-variants only rescales when the shape already matches", r.status === 0 && /scaled \(same shape\)/.test(r.stdout) && dimsOf("same/src_9x16.mp4").size === "360x640", r.stdout + r.stderr);
  r = vs(["src.mp4", "--formats", "3:2"]);
  ok("make-variants names the valid formats when given an unknown one", r.status !== 0 && /4:5/.test(r.stderr) && /16:9/.test(r.stderr), r.stderr);
  r = vs(["src.mp4", "--mode", "stretch"]);
  ok("make-variants rejects an unknown mode", r.status !== 0 && /--mode must be/.test(r.stderr));
  rmSync(vr, { recursive: true, force: true });

  // plan-sfx: a restrained, consistent proposal that respects the pack, speech and a cap
  const px = mkdtempSync(join(tmpdir(), "reel-edit-sfx-"));
  const SFXDIR = join(SCRIPTS, "..", "assets", "sfx");
  const cardsSpec = { duration: 40, cards: [["stat", 2], ["stat", 6], ["price", 10], ["location-stamp", 14], ["step", 18], ["step", 22], ["chapter-title", 26]].map(([type, at]) => ({ type, at, value: "1", title: "t", n: 1, text: "x", place: "p" })) };
  writeFileSync(join(px, "ov.json"), JSON.stringify(cardsSpec));
  const sx = (a) => script("plan-sfx.mjs", ["--sfx-dir", SFXDIR, ...a], px);
  r = sx(["--overlays", "ov.json", "--out", "plan.json"]);
  const sp = r.status === 0 ? JSON.parse(readFileSync(join(px, "plan.json"), "utf8")) : null;
  ok("plan-sfx keeps to one effect per 8 s, strongest moments first", sp && sp.effects.length === 5 && sp.effects.map((e) => e.at).join() === "2,6,10,14,18" && sp.skipped.length === 2 && /over the limit of 5/.test(sp.skipped[0].reason), r.stderr + JSON.stringify(sp && sp.skipped));
  ok("plan-sfx gives the same job the same sound (both stat cards use one file) and a different kind for a stamp", sp && sp.effects[0].file === sp.effects[1].file && /pop\.wav$/.test(sp.effects[0].file) && /shutter_single\.wav$/.test(sp.effects[3].file) && sp.effects.every((e) => e.why && Number.isFinite(e.gain_db)), JSON.stringify(sp && sp.effects));
  ok("plan-sfx says it is a proposal that needs approval", sp && /PROPOSAL/.test(sp.note) && /approve/.test(sp.note));
  writeFileSync(join(px, "pack.json"), JSON.stringify({ sfx_tags: ["tick"] }));
  r = sx(["--overlays", "ov.json", "--pack", "pack.json", "--out", "plan2.json"]);
  const sp2 = JSON.parse(readFileSync(join(px, "plan2.json"), "utf8"));
  ok("plan-sfx only uses the kinds the pack names", r.status === 0 && sp2.effects.every((e) => /pop\.wav$/.test(e.file)) && sp2.skipped.some((s) => /does not use/.test(s.reason)), JSON.stringify(sp2.effects.map((e) => e.file)));
  writeFileSync(join(px, "words.json"), JSON.stringify([{ text: "talking", start: 24.5, end: 28.5 }]));
  r = sx(["--overlays", "ov.json", "--words", "words.json", "--max", "7", "--out", "plan3.json"]);
  const sp3 = JSON.parse(readFileSync(join(px, "plan3.json"), "utf8"));
  ok("plan-sfx keeps a long effect out from under speech", r.status === 0 && sp3.skipped.some((s) => /would play under speech \(24\.4 to 26 s, 1\.6 s long/.test(s.reason)) && !sp3.effects.some((e) => e.at === 26), JSON.stringify(sp3.skipped));
  writeFileSync(join(px, "words_gap.json"), JSON.stringify([{ text: "before", start: 20, end: 23 }, { text: "after", start: 26.2, end: 28 }]));
  r = sx(["--overlays", "ov.json", "--words", "words_gap.json", "--max", "7", "--out", "plan3b.json"]);
  const sp3b = JSON.parse(readFileSync(join(px, "plan3b.json"), "utf8")), rz = sp3b.effects.find((e) => /riser/.test(e.file));
  ok("plan-sfx starts a riser early so it ends on its card, and keeps it when that span is in a gap", r.status === 0 && rz && rz.at === 24.4 && /builds up to the card at 26 s/.test(rz.why), JSON.stringify(sp3b.effects.filter((e) => /riser/.test(e.file))));
  r = sx(["--overlays", "ov.json", "--max", "7", "--out", "plan3c.json"]);
  ok("plan-sfx warns when no words file was given so speech was not checked", r.status === 0 && /nothing was checked against speech/.test(r.stderr), r.stderr);
  writeFileSync(join(px, "words2.json"), JSON.stringify([{ text: "talking", start: 5.0, end: 9.0 }]));
  r = sx(["--overlays", "ov.json", "--words", "words2.json", "--out", "plan4.json"]);
  const sp4 = JSON.parse(readFileSync(join(px, "plan4.json"), "utf8"));
  ok("plan-sfx makes a short effect under speech quieter instead of dropping it", r.status === 0 && sp4.effects.find((e) => e.at === 6) && sp4.effects.find((e) => e.at === 6).gain_db === -20 && /quieter/.test(sp4.effects.find((e) => e.at === 6).why), JSON.stringify(sp4.effects));
  writeFileSync(join(px, "ov2.json"), JSON.stringify({ duration: 40, cards: [{ type: "stat", at: 5, value: "1" }, { type: "stat", at: 5.5, value: "2" }] }));
  r = sx(["--overlays", "ov2.json", "--out", "plan5.json"]);
  ok("plan-sfx drops an effect that crowds a stronger one", JSON.parse(readFileSync(join(px, "plan5.json"), "utf8")).effects.length === 1 && /within 1\.5 s/.test(JSON.parse(readFileSync(join(px, "plan5.json"), "utf8")).skipped[0].reason));
  writeFileSync(join(px, "tl.json"), JSON.stringify({ total_s: 30, segments: [{ kind: "video", out_start: 0 }, { kind: "image", out_start: 8 }] }));
  r = sx(["--timeline", "tl.json", "--out", "plan6.json"]);
  ok("plan-sfx puts a shutter on a photo cutaway", r.status === 0 && /shutter_single\.wav$/.test(JSON.parse(readFileSync(join(px, "plan6.json"), "utf8")).effects[0].file), r.stderr);
  // the everyday sound set: every card type has its own sound, a pack falls back to a plainer one, a card can choose
  writeFileSync(join(px, "all.json"), JSON.stringify({ duration: 120, cards: [["stat", 2], ["price", 12], ["rating", 22], ["location-stamp", 32], ["timestamp", 42], ["step", 52], ["list-item", 62], ["product-tag", 72], ["before-after", 82]].map(([type, at]) => ({ type, at, value: "1", label: "l", title: "t", n: 1, text: "x", place: "p", time: "09:00", name: "n", before: "b", after: "a" })) }));
  r = sx(["--overlays", "all.json", "--max", "20", "--spacing", "1", "--out", "all_plan.json"]);
  const ap = JSON.parse(readFileSync(join(px, "all_plan.json"), "utf8")), byAt = (at) => ap.effects.find((e) => e.at === at).file.split("/").pop();
  ok("plan-sfx gives each card type its own everyday sound", r.status === 0 && [byAt(2), byAt(12), byAt(22), byAt(32), byAt(42), byAt(52), byAt(62), byAt(72), byAt(82)].join() === "pop.wav,cash_register.wav,correct_chime.wav,shutter_single.wav,keyboard_typing.wav,mouse_click.wav,paper_rustle.wav,sticker_paste.wav,swipe_wind.wav", r.stderr + JSON.stringify(ap.effects.map((e) => e.file.split("/").pop())));
  writeFileSync(join(px, "plain_pack.json"), JSON.stringify({ sfx_tags: ["tick", "pop", "ding"] }));
  r = sx(["--overlays", "all.json", "--pack", "plain_pack.json", "--max", "20", "--spacing", "1", "--out", "plain_plan.json"]);
  const pp2 = JSON.parse(readFileSync(join(px, "plain_plan.json"), "utf8")), at2 = (at) => pp2.effects.find((e) => e.at === at);
  ok("plan-sfx falls back to a plainer sound when the pack lacks the tag, and says so", r.status === 0 && /confirm_1\.wav$/.test(at2(12).file) && /not available here, so the confirm one is used/.test(at2(12).why) && /correct_chime\.wav$/.test(at2(22).file) && /pop\.wav$/.test(at2(42).file) && pp2.skipped.some((x) => x.at === 32), JSON.stringify(pp2.effects.map((e) => [e.at, e.file.split("/").pop(), e.why])) + JSON.stringify(pp2.skipped));
  writeFileSync(join(px, "ovr.json"), JSON.stringify({ duration: 40, cards: [{ type: "stat", at: 4, value: "1", sfx: "idea" }, { type: "stat", at: 12, value: "2", sfx: "none" }, { type: "stat", at: 20, value: "3", sfx: "answer" }] }));
  r = sx(["--overlays", "ovr.json", "--out", "ovr_plan.json"]);
  const op = JSON.parse(readFileSync(join(px, "ovr_plan.json"), "utf8"));
  ok("plan-sfx lets a card choose its sound or none", r.status === 0 && op.effects.length === 2 && /idea_ding\.wav$/.test(op.effects[0].file) && /answer_right\.wav$/.test(op.effects[1].file) && /you asked for the idea sound/.test(op.effects[0].why), JSON.stringify(op.effects));
  writeFileSync(join(px, "ovr_bad.json"), JSON.stringify({ duration: 40, cards: [{ type: "stat", at: 4, value: "1", sfx: "kaboom" }] }));
  r = sx(["--overlays", "ovr_bad.json", "--out", "ovr_bad_plan.json"]);
  ok("plan-sfx names the classes when a card asks for an unknown sound", r.status !== 0 && /Unknown sfx class 'kaboom'/.test(r.stderr) && /idea/.test(r.stderr), r.stderr);
  writeFileSync(join(px, "rp.json"), JSON.stringify({ send_moment: { at: 14, line: "the one mistake" } }));
  r = sx(["--retention", "rp.json", "--duration", "30", "--out", "rp_plan.json"]);
  ok("plan-sfx puts the light-bulb ting on the send-this moment", r.status === 0 && /idea_ding\.wav$/.test(JSON.parse(readFileSync(join(px, "rp_plan.json"), "utf8")).effects[0].file), r.stderr);
  // consistency: every class names a kind the sfx folder has, preferred files exist, and every pack tag is one a class can use
  r = script("plan-sfx.mjs", ["--list"], px);
  const classes = JSON.parse(r.stdout), manifestKinds = new Set(JSON.parse(readFileSync(join(SFXDIR, "manifest.json"), "utf8")).sounds.map((x) => x.kind));
  const vocabulary = new Set(Object.values(classes).flatMap((c) => c.tags));
  ok("every sound class has a kind in the manifest and a preferred file that exists", Object.entries(classes).every(([n, c]) => manifestKinds.has(c.kind) && c.prefer.some((p) => existsSync(join(SFXDIR, p))) && (c.fallback || []).every((k) => classes[k])), JSON.stringify(Object.entries(classes).filter(([n, c]) => !manifestKinds.has(c.kind) || !c.prefer.some((p) => existsSync(join(SFXDIR, p)))).map(([n]) => n)));
  const packTags = readdirSync(join(SCRIPTS, "..", "packs"), { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => JSON.parse(readFileSync(join(SCRIPTS, "..", "packs", d.name, "pack.json"), "utf8")).sfx_tags.map((tag) => [d.name, tag]));
  const stray = packTags.filter(([, tag]) => !vocabulary.has(tag) && !["clank", "hit", "riser", "whoosh"].includes(tag));
  ok("every pack sfx tag is one the planner understands", stray.length === 0, JSON.stringify(stray));
  // the synthesized starter sounds in assets/sfx are exactly what synth-sfx.mjs makes (the repo's own sounds cannot drift)
  const synthOut = mkdtempSync(join(tmpdir(), "reel-edit-synth-"));
  r = script("synth-sfx.mjs", ["--out", synthOut]);
  const made = readdirSync(synthOut).filter((n) => n.endsWith(".wav"));
  const same = made.filter((n) => existsSync(join(SFXDIR, n)) && readFileSync(join(SFXDIR, n)).equals(readFileSync(join(synthOut, n))));
  ok("assets/sfx holds exactly what synth-sfx.mjs writes, all 14 generated files", r.status === 0 && made.length === 14 && same.length === 14, `${made.length} made, ${same.length} identical`);
  const sfxInfo = Object.fromEntries(JSON.parse(readFileSync(join(SFXDIR, "manifest.json"), "utf8")).sounds.map((x) => [x.file, x]));
  const want = { "shutter_single.wav": "camera", "idea_ding.wav": "idea", "keyboard_typing.wav": "typing", "key_click.wav": "typing", "bubble_pop.wav": "ui", "sticker_paste.wav": "sticker", "soft_button.wav": "ui", "paper_rustle.wav": "paper", "cash_register.wav": "money", "mouse_click.wav": "ui", "answer_right.wav": "confirm", "correct_chime.wav": "confirm", "swipe_wind.wav": "whoosh" };
  const sources = readFileSync(join(SFXDIR, "SOURCES.md"), "utf8");
  ok("every Mixkit file is listed in SOURCES.md with its Mixkit id and the licence is not called MIT or CC0", Object.keys(want).every((n) => sources.includes("`" + n + "`")) && /Mixkit Sound Effects Free License/.test(sources) && /not CC0 and not this repository/.test(sources), "");
  ok("the everyday sounds are indexed with the right kind, none silent, none clipping, and marked heard (the owner listened)", Object.entries(want).every(([n, k]) => sfxInfo[n] && sfxInfo[n].kind === k && sfxInfo[n].duration_s > 0.1 && sfxInfo[n].peak_db <= -2.9 && sfxInfo[n].peak_db >= -3.1 && sfxInfo[n].heard === true && sfxInfo[n].duration_s < 1.6), JSON.stringify(Object.entries(want).filter(([n, k]) => !sfxInfo[n] || sfxInfo[n].kind !== k).map(([n]) => n)));
  rmSync(synthOut, { recursive: true, force: true });
  r = script("plan-sfx.mjs", ["--sfx-dir", "nowhere", "--overlays", "ov.json"], px);
  ok("plan-sfx tells you to index the sfx folder first", r.status !== 0 && /index-sfx/.test(r.stderr), r.stderr);
  r = sx([]);
  ok("plan-sfx needs something to plan from", r.status !== 0 && /at least one of/.test(r.stderr), r.stderr);
  rmSync(px, { recursive: true, force: true });

  // retention-curve: the same curve in the formats people actually end up with must read the same
  const rcDir = mkdtempSync(join(tmpdir(), "reel-edit-rc-"));
  const rcCurve = Array.from({ length: 41 }, (_, s) => { let v = 100 - s * 0.9; if (s >= 12) v -= 14 * Math.min(1, (s - 11.5) / 1.5); if (s >= 25) v -= 6 * Math.min(1, (s - 24.5) / 1.5); return +v.toFixed(2); });
  const rcRows = rcCurve.map((p, s) => [s, p]);
  const rcFiles = {
    "plain.csv": "Seconds,Retention %\n" + rcRows.map(([s, p]) => s + "," + p).join("\n") + "\n",
    "percent_strings.csv": "Time (s),Audience retention\n" + rcRows.map(([s, p]) => s + "," + p + "%").join("\n"),
    "tabs.tsv": "second\tpercent\n" + rcRows.map(([s, p]) => s + "\t" + p).join("\n"),
    "fractions.csv": "second,retention\n" + rcRows.map(([s, p]) => s + "," + (p / 100).toFixed(4)).join("\n"),
    "european.csv": "Sekunde;Bindung\n" + rcRows.map(([s, p]) => s + ";" + String(p).replace(".", ",")).join("\n"),
    "bom_crlf_quoted.csv": "\uFEFF\"Second\",\"Retention (%)\",\"Views\"\r\n" + rcRows.map(([s, p]) => s + "," + p + "," + Math.round(p * 120)).join("\r\n"),
    "clock.csv": "Time,Retention\n" + rcRows.map(([s, p]) => Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") + "," + p).join("\n"),
    "array.json": JSON.stringify(rcCurve),
    "objects.json": JSON.stringify(rcRows.map(([t2, p]) => ({ t: t2, pct: p }))),
  };
  for (const [n, body] of Object.entries(rcFiles)) writeFileSync(join(rcDir, n), body);
  const rcRun = (file, extra = []) => { const x = script("retention-curve.mjs", [join(rcDir, file), "--duration", "40", "--json", ...extra]); try { return x.status === 0 ? json(x) : { error: x.stderr }; } catch { return { error: x.stdout + x.stderr }; } };
  const refCurve = rcRun("plain.csv");
  ok("retention-curve finds the two planted drops (12.5 s and 25.5 s) in a plain CSV", refCurve.drops && refCurve.drops.map((d) => d.at_s).join() === "12.5,25.5" && refCurve.retention_at_3s_pct === 97.3, JSON.stringify(refCurve).slice(0, 300));
  for (const n of Object.keys(rcFiles).filter((x) => x !== "plain.csv")) {
    const g = rcRun(n);
    ok(`retention-curve reads ${n} the same as the plain CSV (same drops, same retention at 3 s)`, g.drops && JSON.stringify(g.drops.map((d) => [d.at_s, d.loss_pts])) === JSON.stringify(refCurve.drops.map((d) => [d.at_s, d.loss_pts])) && g.retention_at_3s_pct === 97.3, JSON.stringify(g).slice(0, 300));
  }
  writeFileSync(join(rcDir, "pct_of_video.csv"), "Video position (%),Absolute audience retention (%)\n" + rcRows.map(([s, p]) => (s / 40 * 100).toFixed(1) + "," + p).join("\n"));
  const pv = rcRun("pct_of_video.csv", ["--x-percent"]);
  ok("retention-curve reads x as a percent of the video with --x-percent", pv.drops && pv.drops.map((d) => d.at_s).join() === "12.5,25.5", JSON.stringify(pv).slice(0, 200));
  // sparse points (typical of a curve read off a screenshot): a drop between samples 2.5 s apart must not be missed
  const sparse = []; for (let s2 = 0; s2 <= 60; s2 += 2.5) { let v = 100 - s2 * 0.7; if (s2 >= 20) v -= 12 * Math.min(1, (s2 - 19.5) / 1.5); sparse.push([s2, +v.toFixed(1)]); }
  writeFileSync(join(rcDir, "sparse.csv"), "second,percent\n" + sparse.map(([a, b]) => a + "," + b).join("\n"));
  const sp5 = JSON.parse(script("retention-curve.mjs", [join(rcDir, "sparse.csv"), "--json"]).stdout);
  ok("retention-curve does not miss a drop in sparse points, and says its resolution is coarser", sp5.drops.length === 1 && sp5.drops[0].at_s >= 19 && sp5.drops[0].at_s <= 23 && /2\.5 s apart/.test(sp5.sampling_note), JSON.stringify(sp5.drops) + sp5.sampling_note);
  r = script("retention-curve.mjs", [join(rcDir, "plain.csv"), "--duration", "40", "--json"]);
  ok("retention-curve gives no sampling note for per-second points", !("sampling_note" in json(r)));
  rmSync(rcDir, { recursive: true, force: true });

  // hook lab: suggest cold-open lines, build the variant with the real cut-aroll, shift the other plans
  const hw = [];
  const hsent = ["Hello and welcome to running.", "Never skip the warm up!", "I ran 21 kilometres in under 100 minutes.", "Thanks for watching, follow me."].map((x) => x.split(" "));
  { let k = 0; for (const s of hsent) for (const w of s) { hw.push({ text: w, start: Math.round((0.2 + k * 0.4) * 100) / 100, end: Math.round((0.5 + k * 0.4) * 100) / 100 }); k++; } }
  writeFileSync(join(root, "work", "hook_words.json"), JSON.stringify(hw));
  r = script("hook-lab.mjs", ["--words", "work/hook_words.json", "--suggest", "--top", "4"]);
  const sug = r.status === 0 ? json(r).candidates : [];
  ok("hook-lab --suggest ranks the numeric line first and the call to action last, with reasons", sug.length === 4 && /21 kilometres/.test(sug[0].text) && sug[0].why.some((w) => /number/.test(w)) && /follow me/.test(sug[3].text) && sug[3].why.some((w) => /call to action/.test(w)), JSON.stringify(sug.map((s) => [s.text, s.score])));
  r = script("hook-lab.mjs", ["--words", "work/hook_words.json", "--source", "raw/take one (1).mp4", "--pull", "4.2,6.8", "--out", "work/hook/cold", "--text-card", "21 km in under 100 minutes", "--question", "Why skip the warm up?"]);
  ok("hook-lab --pull writes the cold-open cut list, shifted words and variants", r.status === 0 && existsSync(join(root, "work/hook/cold.segments.json")) && existsSync(join(root, "work/hook/cold.words.json")), r.stderr);
  const hs = JSON.parse(readFileSync(join(root, "work/hook/cold.segments.json"), "utf8")), hwds = JSON.parse(readFileSync(join(root, "work/hook/cold.words.json"), "utf8")), hsum = JSON.parse(readFileSync(join(root, "work/hook/cold.json"), "utf8"));
  const hlen = hs[0].end - hs[0].start;
  ok("hook-lab snaps the pulled line outward to word edges and shifts the original words by its length", Math.abs(hs[0].start - 4.16) < 0.011 && Math.abs(hs[0].end - 6.98) < 0.011 && hs[1].start === 0 && Math.abs(hwds[hwds.length - 1].start - (hw[hw.length - 1].start + hlen)) < 0.011 && hwds[0].text === "I" && hwds[0].start < 0.1, JSON.stringify([hs, hwds[0]]));
  ok("hook-lab lists variants A to D with the text you supplied and never writes its own", hsum.variants.map((v) => v.id).join() === "A-as-recorded,B-cold-open,C-text-first,D-question" && hsum.variants[2].card.title === "21 km in under 100 minutes" && hsum.variants[3].card.title === "Why skip the warm up?");
  r = script("cut-aroll.mjs", ["work/hook/cold.segments.json", "work/hook/cold.mp4"]);
  ok("the cold-open cut list renders with cut-aroll.mjs to the pulled line plus the whole film", r.status === 0 && Math.abs(probe(join(root, "work/hook/cold.mp4")) - (hlen + probe(join(root, "raw", "take one (1).mp4")))) < 0.1, r.stderr);
  r = script("hook-lab.mjs", ["--words", "work/hook_words.json", "--source", "raw/take one (1).mp4", "--pull", "4.2,5.0", "--out", "work/hook/short"]);
  ok("hook-lab refuses a pulled line that is too short for a cold open", r.status !== 0 && /1\.2 to 6 s/.test(r.stderr), r.stderr);
  const shiftCase = (kind, plan, check) => { writeFileSync(join(root, "work", `plan_${kind}.json`), JSON.stringify(plan)); const rr = script("hook-lab.mjs", ["--shift-plan", `work/plan_${kind}.json`, "--kind", kind, "--by", "2.8", "--out", `work/plan_${kind}.cold.json`]); ok(`hook-lab --shift-plan shifts a ${kind} plan by the cold-open length`, rr.status === 0 && check(JSON.parse(readFileSync(join(root, `work/plan_${kind}.cold.json`), "utf8"))), rr.stderr); };
  shiftCase("broll", [{ id: "b1", start: 3, end: 5 }], (p) => p[0].start === 5.8 && p[0].end === 7.8);
  shiftCase("overlays", { duration: 30, cards: [{ type: "stat", at: 1, value: "1" }] }, (p) => p.duration === 32.8 && p.cards[0].at === 3.8);
  shiftCase("sfx", [{ file: "a.wav", at: 2 }], (p) => p[0].at === 4.8);
  shiftCase("retention", { hook: { end: 3, text_on_screen_at: 0.4 }, rehooks: [{ at: 9 }], payoff: { at: 26 }, send_moment: { at: 12 }, effects: [{ type: "punch-in", at: 5 }] }, (p) => p.hook.end === 5.8 && p.hook.text_on_screen_at === 3.2 && p.rehooks[0].at === 11.8 && p.payoff.at === 28.8 && p.send_moment.at === 14.8 && p.effects[0].at === 7.8);
  r = script("hook-lab.mjs", ["--shift-plan", "work/plan_broll.json", "--kind", "nope", "--by", "1", "--out", "work/x.json"]);
  ok("hook-lab --shift-plan rejects an unknown kind and never overwrites without --out", r.status !== 0 && /--kind must be/.test(r.stderr) && script("hook-lab.mjs", ["--shift-plan", "work/plan_broll.json", "--kind", "broll", "--by", "1"]).status !== 0);

  // analytics loop: a curve with one drop after a long hold, explained from the edit's own files, recorded and calibrated
  const rc = mkdtempSync(join(tmpdir(), "reel-edit-rc-"));
  const curve = [];
  for (let t = 0; t <= 30; t++) { let v = 100; if (t > 0) v = 100 - Math.min(t, 3) * 2.5; if (t > 3) v = 92.5 - (t - 3) * 0.8; if (t >= 12) v = 92.5 - 9 * 0.8 - (Math.min(t, 15) - 12) * 5 - (t > 15 ? (t - 15) * 0.8 : 0); if (t >= 22) v += Math.min(t - 22, 2) * 2; curve.push(`${t},${v.toFixed(1)}`); }
  writeFileSync(join(rc, "curve.csv"), "second,percent\n" + curve.join("\n"));
  writeFileSync(join(rc, "timeline.json"), JSON.stringify({ segments: [0, 2.5, 5, 8, 16, 20, 25].map((s, i) => ({ n: i + 1, out_start: s })) }));
  writeFileSync(join(rc, "ret.json"), JSON.stringify({ hook: { end: 3, text_on_screen_at: 0.4 }, rehooks: [{ at: 9 }], payoff: { at: 26 }, effects: [{ type: "punch-in", at: 5 }] }));
  const rcr = (a) => script("retention-curve.mjs", a, rc);
  r = rcr(["curve.csv", "--json", "--timeline", "timeline.json", "--retention", "ret.json"]);
  const rres = r.status === 0 ? JSON.parse(r.stdout) : null;
  const d0 = rres && rres.drops[0];
  ok("retention-curve finds the one big drop at the right time", rres && rres.drops.length === 1 && d0.at_s >= 12 && d0.at_s <= 13 && d0.loss_pts >= 12, r.stderr + JSON.stringify(rres && rres.drops));
  ok("retention-curve measures the hold before the drop from the timeline and says so as a possible reason", d0 && Math.abs(d0.gap_since_change_s - (d0.at_s - 8)) < 0.1 && /no visual change for 4\.5 s/.test(d0.possible_reasons.join(";")), JSON.stringify(d0));
  ok("retention-curve reports the curve's shape and the re-watch bump", rres && rres.retention_at_3s_pct === 92.5 && rres.replay_bumps_s.some((x) => x >= 22 && x <= 24), JSON.stringify(rres && [rres.retention_at_3s_pct, rres.replay_bumps_s]));
  r = rcr(["curve.csv", "--json"]);
  ok("retention-curve without edit files locates the drop but explains nothing", r.status === 0 && typeof JSON.parse(r.stdout).edit_context === "string" && JSON.parse(r.stdout).drops[0].possible_reasons.length === 0, r.stderr);
  r = rcr(["curve.csv", "--json", "--min-drop", "40"]);
  ok("retention-curve finds no drop on a steady-enough threshold", r.status === 0 && JSON.parse(r.stdout).drops.length === 0);
  r = rcr(["curve.csv", "--title", "ep1", "--timeline", "timeline.json", "--append", "docs/learnings.md", "--record", "docs/learnings.json"]);
  rcr(["curve.csv", "--title", "ep2", "--timeline", "timeline.json", "--append", "docs/learnings.md", "--record", "docs/learnings.json"]);
  const lm = readFileSync(join(rc, "docs", "learnings.md"), "utf8");
  ok("retention-curve --append adds dated entries and never repeats the header or overwrites", (lm.match(/# Learnings from posted reels/g) || []).length === 1 && /### ep1/.test(lm) && /### ep2/.test(lm), lm.slice(0, 200));
  r = rcr(["--calibrate", "docs/learnings.json"]);
  ok("retention-curve --calibrate refuses to suggest from fewer than 3 reels", r.status === 0 && JSON.parse(r.stdout).reels === 2 && /Three or more/.test(JSON.parse(r.stdout).suggestion), r.stdout);
  rcr(["curve.csv", "--title", "ep3", "--timeline", "timeline.json", "--record", "docs/learnings.json"]);
  r = rcr(["--calibrate", "docs/learnings.json"]);
  const cal = JSON.parse(r.stdout);
  ok("retention-curve --calibrate suggests a max-gap from the creator's own drops once there are 3 reels", cal.reels === 3 && /--max-gap 3\.6/.test(cal.suggestion) && /not proof of cause/.test(cal.suggestion), r.stdout);
  writeFileSync(join(rc, "curve01.json"), JSON.stringify(curve.map((c) => Number(c.split(",")[1]) / 100)));
  r = rcr(["curve01.json", "--json"]);
  ok("retention-curve reads a JSON list of shares (0-1, one per second)", r.status === 0 && JSON.parse(r.stdout).retention_at_3s_pct === 92.5, r.stderr);
  writeFileSync(join(rc, "pct.csv"), curve.map((c, i) => `${(i / 30) * 100},${c.split(",")[1]}`).join("\n"));
  r = rcr(["pct.csv", "--x-percent", "--duration", "30", "--json"]);
  ok("retention-curve reads an x axis given as % of the video", r.status === 0 && Math.abs(JSON.parse(r.stdout).retention_at_3s_pct - 92.5) < 0.2, r.stderr);
  r = rcr(["pct.csv", "--x-percent", "--json"]);
  ok("retention-curve --x-percent without --duration is refused", r.status !== 0 && /needs --duration/.test(r.stderr));
  writeFileSync(join(rc, "short.csv"), "0,100\n1,90\n2,80");
  r = rcr(["short.csv"]);
  ok("retention-curve refuses a curve with too few points", r.status !== 0 && /at least 5 points/.test(r.stderr), r.stderr);
  rmSync(rc, { recursive: true, force: true });

  // packs: the fitness pack must reproduce the generic templates byte for byte (no output change for existing users)
  const ASSETS = join(SCRIPTS, "..", "assets");
  const withPack = mkdtempSync(join(tmpdir(), "reel-edit-pack-"));
  r = script("init-project.mjs", ["--list-packs"], withPack);
  ok("init-project --list-packs lists the fitness pack and creates nothing", r.status === 0 && /^fitness\t/m.test(r.stdout) && !existsSync(join(withPack, "raw")), r.stderr);
  r = script("init-project.mjs", ["--legacy", "--pack", "fitness", "--no-sfx"], withPack);
  ok("init-project --pack fitness scaffolds the project and records the pack", r.status === 0 && existsSync(join(withPack, "docs", "pack.json")) && JSON.parse(readFileSync(join(withPack, "docs", "pack.json"), "utf8")).name === "fitness", r.stderr);
  ok("fitness pack rules are identical to the generic rules template", existsSync(join(withPack, "editing-rules.md")) && readFileSync(join(withPack, "editing-rules.md"), "utf8") === fillTemplate(readFileSync(join(ASSETS, "editing-rules.template.md"), "utf8"), "legacy"));
  ok("fitness pack styleguide is identical to the generic styleguide template", existsSync(join(withPack, "docs", "styleguide.md")) && readFileSync(join(withPack, "docs", "styleguide.md"), "utf8") === fillTemplate(readFileSync(join(ASSETS, "styleguide.template.md"), "utf8"), "legacy"));
  rmSync(withPack, { recursive: true, force: true });

  // every pack must be internally consistent and agree with the scripts it configures
  const listed = (text, re) => (text.match(re) || [, ""])[1].split("|").map((x) => x.trim()).filter(Boolean);
  const presets = listed(script("build-captions.mjs", []).stderr, /\[--preset ([^\]]+)\]/);
  const themes = listed(script("build-overlays.mjs", []).stderr, /\[--theme ([^\]]+)\]/);
  const looks = script("apply-look.mjs", ["--list"]).stdout.split("\n").map((l) => l.split("\t")[0]).filter(Boolean);
  const CARD_TYPES = ["stat", "location-stamp", "timestamp", "step", "list-item", "price", "rating", "product-tag", "timer", "lower-third", "chapter-title", "before-after"];
  const RHYTHMS = ["steady", "build", "breathe", "drop"];
  const ruleKeys = (md) => [...md.matchAll(/^- \*\*([^*]+?):\*\*/gm)].map((m) => m[1]);
  const tmplRules = readFileSync(join(ASSETS, "editing-rules.template.md"), "utf8");
  const section = (md, n) => md.split(/^## /m).find((x) => x.startsWith(n + ".")) || "";
  const stage1Keys = ruleKeys(section(tmplRules, 3));
  const overlayKeys = ruleKeys(section(tmplRules, 6)); // niche-specific by design (each pack rewrites its card rules)
  const packNames = readdirSync(join(ASSETS, "..", "packs")).filter((n) => existsSync(join(ASSETS, "..", "packs", n, "pack.json")));
  ok("there are at least six packs and the lists the scripts print are readable", packNames.length >= 6 && presets.length >= 7 && themes.length === 4 && looks.length >= 5, JSON.stringify({ packNames, presets, themes, looks }));
  for (const name of packNames) {
    const dir = join(ASSETS, "..", "packs", name);
    const pj = JSON.parse(readFileSync(join(dir, "pack.json"), "utf8"));
    const rules = readFileSync(join(dir, "editing-rules.md"), "utf8");
    const probs = [];
    if (pj.name !== name) probs.push("name differs from the folder");
    if (!["talking-head", "voiceover", "music-led"].includes(pj.mode)) probs.push(`mode ${pj.mode}`);
    if (!presets.includes(pj.caption_preset)) probs.push(`caption_preset ${pj.caption_preset}`);
    if (pj.overlay_theme && !themes.includes(pj.overlay_theme)) probs.push(`overlay_theme ${pj.overlay_theme}`);
    if (pj.look && !looks.includes(pj.look)) probs.push(`look ${pj.look}`);
    if (pj.rhythm && !RHYTHMS.includes(pj.rhythm)) probs.push(`rhythm ${pj.rhythm}`);
    if (pj.mode === "music-led" && !pj.rhythm) probs.push("a music-led pack needs a rhythm");
    for (const c of pj.card_types || []) if (!CARD_TYPES.includes(c)) probs.push(`card type ${c}`);
    if (!Array.isArray(pj.beat_bpm_range) || pj.beat_bpm_range.length !== 2 || !(pj.beat_bpm_range[0] < pj.beat_bpm_range[1])) probs.push("beat_bpm_range");
    if (pj.retention && !(pj.retention.first_change_max > 0 && pj.retention.rehook_every_max > 0)) probs.push("retention");
    if (pj.motion_budget && !(pj.motion_budget.per_10s > 0)) probs.push("motion_budget");
    if (!(pj.description || "").length) probs.push("no description");
    for (const f of ["styleguide.md", "hooks.md", "onboarding.md"]) if (!existsSync(join(dir, f)) || readFileSync(join(dir, f), "utf8").trim().length < 200) probs.push(`${f} missing or empty`);
    // rules: same sections and keys as the template (section 3 is the Stage 1 section a music-led pack replaces)
    const have = new Set(ruleKeys(rules)), want = ruleKeys(tmplRules).filter((k) => !overlayKeys.includes(k) && (pj.mode === "music-led" ? !stage1Keys.includes(k) : true));
    // whatever a pack puts on screen, the never-invent rule must survive in its overlay section
    if (!/never invent/i.test(section(rules, 6))) probs.push("section 6 lost the 'never invent' rule");
    for (const k of want) if (!have.has(k)) probs.push(`rules lack "${k}"`);
    if ((rules.match(/^## /gm) || []).length !== 9) probs.push("rules do not have 9 sections");
    const rm = (rules.match(/^- \*\*Reel mode:\*\* (\S+)/m) || [])[1];
    if (pj.mode === "music-led" && rm !== "music-led") probs.push("rules do not say 'Reel mode: music-led'");
    if (pj.mode === "talking-head" && rm && rm !== "talking-head") probs.push(`rules say Reel mode ${rm}`);
    ok(`pack ${name} is consistent with the scripts and the rules template`, probs.length === 0, probs.join("; "));
    const pd = mkdtempSync(join(tmpdir(), "reel-edit-pk-"));
    r = script("init-project.mjs", ["--legacy", "--pack", name, "--no-sfx"], pd);
    ok(`init-project --pack ${name} works`, r.status === 0 && readFileSync(join(pd, "editing-rules.md"), "utf8") === fillTemplate(rules, "legacy") && existsSync(join(pd, "docs", "pack.json")), r.stderr);
    rmSync(pd, { recursive: true, force: true });
  }
  const bad = mkdtempSync(join(tmpdir(), "reel-edit-badpack-"));
  r = script("init-project.mjs", ["--pack", "nope"], bad);
  ok("init-project rejects an unknown pack and leaves the folder untouched", r.status !== 0 && /Unknown pack/.test(r.stderr) && !existsSync(join(bad, "raw")), r.stderr);
  r = script("init-project.mjs", ["--pack", "../x"], bad);
  ok("init-project rejects a pack name that tries to leave packs/", r.status !== 0 && /Unknown pack/.test(r.stderr) && !existsSync(join(bad, "raw")), r.stderr);
  rmSync(bad, { recursive: true, force: true });
} catch (e) {
  failed++; console.log("FAIL  unexpected error:", e && e.stack ? e.stack : e);
} finally {
  rmSync(root, { recursive: true, force: true });
}
// ---- text-behind-subject add-on (opt-in; the model itself is never in CI, so only the parts around it are tested) ----
{
  const tbsDir = mkdtempSync(join(tmpdir(), "reel-edit-tbs-"));
  const noAddon = join(tbsDir, "no-addon");
  const envRun = (name, argv, env = {}) => spawnSync(process.execPath, [join(SCRIPTS, name), ...argv], { cwd: tbsDir, encoding: "utf8", env: { ...process.env, REEL_EDIT_MATTING_DIR: noAddon, ...env } });
  let q = envRun("matte-subject.mjs", ["--check"]);
  ok("matte-subject --check reports 'not installed' as JSON and exits 0 when the add-on is absent", q.status === 0 && JSON.parse(q.stdout).installed === false, q.stdout + q.stderr);
  q = envRun("matte-subject.mjs", ["--setup"]);
  ok("matte-subject --setup without --yes downloads nothing, prints the licence note and exits 2", q.status === 2 && /GPL-3\.0/.test(q.stdout) && /does not include it/.test(q.stdout) && !existsSync(join(noAddon, "models")) && !existsSync(join(noAddon, "venv")), q.stdout + q.stderr);
  const clip = join(tbsDir, "clip.mp4");
  spawnSync("ffmpeg", ["-nostdin", "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=0xd8d2c8:s=270x480:r=30:d=2", "-pix_fmt", "yuv420p", clip]);
  q = envRun("matte-subject.mjs", [clip, "--out-dir", join(tbsDir, "m")]);
  ok("matte-subject on a clip without the add-on explains how to install it and exits 3", q.status === 3 && /--setup --yes/.test(q.stderr), q.stderr);
  q = envRun("matte-subject.mjs", [clip, "--model", "bogus"]);
  ok("matte-subject refuses an unknown --model", q.status !== 0 && /resnet50/.test(q.stderr), q.stderr);

  // licence hygiene: the repo carries our own runner but never the model or any torch/GPL code
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === "node_modules" || e.name === ".git" ? [] : e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
  const all = walk(join(SCRIPTS, "..", "..", ".."));
  ok("no model weights are committed (.onnx/.pth/.pt/.torchscript/.mlmodel)", !all.some((f) => /\.(onnx|pth|pt|torchscript|mlmodel|safetensors)$/i.test(f)), all.filter((f) => /\.(onnx|pth|pt|torchscript|mlmodel)$/i.test(f)).join(", "));
  const runnerSrc = readFileSync(join(SCRIPTS, "matting", "rvm_runner.py"), "utf8");
  ok("rvm_runner.py is our own code over onnxruntime: no torch, and it says the model is downloaded, not included", !/import torch|from torch/.test(runnerSrc) && /does NOT contain/.test(runnerSrc));
  const setupSrc = readFileSync(join(SCRIPTS, "matte-subject.mjs"), "utf8");
  ok("matte-subject pins a SHA-256 for each downloadable model and verifies it", (setupSrc.match(/sha256: "[0-9a-f]{64}"/g) || []).length === 2 && /does not match the expected checksum/.test(setupSrc));

  // build-text-behind: a synthetic matte (a white "head" block starting at a known row) and a dark and a bright picture
  const matte = join(tbsDir, "matte.mp4");
  spawnSync("ffmpeg", ["-nostdin", "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=black:s=270x480:r=30:d=2", "-vf", "drawbox=x=70:y=190:w=130:h=290:color=white:t=fill", "-pix_fmt", "yuv420p", matte]);
  const dark = join(tbsDir, "dark.mp4");
  spawnSync("ffmpeg", ["-nostdin", "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=0x202428:s=270x480:r=30:d=2", "-pix_fmt", "yuv420p", dark]);
  const tb = (argv) => spawnSync(process.execPath, [join(SCRIPTS, "build-text-behind.mjs"), ...argv], { cwd: tbsDir, encoding: "utf8" });
  let r2 = tb([join(tbsDir, "c", "tbs.html"), "--text", "STAY|HARD", "--matte", matte, "--clip", clip, "--from", "0.3", "--to", "1.8", "--duration", "2"]);
  const j2 = r2.status === 0 ? JSON.parse(r2.stdout) : {};
  ok("build-text-behind measures where the head starts from the matte (row 190 of 480 = 0.396)", Math.abs(j2.head_top_fraction - 0.396) < 0.02, r2.stdout + r2.stderr);
  ok("build-text-behind keeps the block inside y 288 to 1248 and reaches below the top of the head", j2.top >= 288 && j2.top + j2.block_height <= 1248 && j2.top < 0.396 * 1920 && j2.top + j2.block_height > 0.396 * 1920, JSON.stringify(j2));
  ok("build-text-behind picks dark text on a bright picture and says why", /dark text/.test(j2.color_reason || "") && /color: #0b0d10/.test(readFileSync(join(tbsDir, "c", "tbs.html"), "utf8")), j2.color_reason);
  r2 = tb([join(tbsDir, "c", "tbs2.html"), "--text", "WAKE UP", "--matte", matte, "--clip", dark, "--from", "0.3", "--to", "1.8"]);
  ok("build-text-behind picks white text on a dark picture", r2.status === 0 && /color: #ffffff/.test(readFileSync(join(tbsDir, "c", "tbs2.html"), "utf8")), r2.stderr);
  const html2 = readFileSync(join(tbsDir, "c", "tbs.html"), "utf8");
  const boxW = Number((/#tbs-text \{[^}]*width: (\d+)px/.exec(html2) || [])[1]);
  ok("build-text-behind: a tall block that crosses y 840 gets the narrow box that clears TikTok's buttons (left + width <= 780 when centred, so <= 480 wide)", boxW > 0 && boxW <= 480, String(boxW));
  r2 = tb([join(tbsDir, "c", "tbs3.html"), "--text", "STAY|HARD", "--matte", matte, "--clip", clip, "--from", "0.3", "--to", "1.8", "--wide"]);
  ok("build-text-behind --wide marks the text as deliberately outside the platform-safe area", r2.status === 0 && /data-layout-allow-safe-zone/.test(readFileSync(join(tbsDir, "c", "tbs3.html"), "utf8")), r2.stderr);
  r2 = tb(["compositions/tbs.html", "--text", "STAY|HARD", "--matte", matte, "--clip", clip, "--from", "0.3", "--to", "1.8", "--duration", "2"]);
  const j3 = r2.status === 0 ? JSON.parse(r2.stdout) : {};
  ok("build-text-behind prints the three layers in stacking order: picture, text, then the subject on top", (() => { const m = j3.mount_in_index_html || []; return m.length === 3 && /<video id="pic"/.test(m[0]) && /data-composition-src="compositions\/tbs\.html"/.test(m[1]) && /<video id="subject"/.test(m[2]) && /data-track-index="0"/.test(m[0]) && /data-track-index="2"/.test(m[1]) && /data-track-index="3"/.test(m[2]); })(), JSON.stringify(j3.mount_in_index_html) + r2.stderr);
  r2 = tb([join(tbsDir, "c", "x.html"), "--text", "X", "--animate", "spin"]);
  ok("build-text-behind refuses an unknown --animate", r2.status !== 0 && /rise, fade or pop/.test(r2.stderr), r2.stderr);
  r2 = tb([join(tbsDir, "c", "x.html")]);
  ok("build-text-behind needs --text", r2.status !== 0 && /Usage/.test(r2.stderr), r2.stderr);
  rmSync(tbsDir, { recursive: true, force: true });
}

// ---- folder layout 2: init-project, new-reel, layout, migrate-project (old flat -> new), on any OS ----
{
  const { createHash } = await import("node:crypto");
  const lay = mkdtempSync(join(tmpdir(), "reel-edit-lay-"));
  const run = (name, argv, cwd, env = {}) => spawnSync(process.execPath, [join(SCRIPTS, name), ...argv], { cwd, encoding: "utf8", env: { ...process.env, ...env } });
  const exists = (...p) => existsSync(join(lay, ...p));
  // init-project: the new layout by default
  let q = run("init-project.mjs", ["--pack", "travel-vlog"], lay);
  ok("init-project (default) creates my-style, library, one-off-reels, series, START-HERE and the project marker", q.status === 0 && exists("my-style", "editing-rules.md") && exists("my-style", "styleguide.md") && exists("my-style", "pack.json") && exists("my-style", "project.json") && exists("library", "b-roll") && exists("library", "music") && exists("library", "sound-effects", "manifest.json") && exists("library", "style-references") && exists("one-off-reels") && exists("series") && exists("START-HERE.md") && !exists("raw") && !exists("work"), q.stdout + q.stderr);
  ok("init-project prints only project-relative folder names", !q.stdout.includes(lay), q.stdout.slice(0, 200));
  ok("init-project in the new layout fills the folder tokens ({{finals}} becomes final-videos/, nothing is left in braces)", /final-videos\//.test(readFileSync(join(lay, "my-style", "editing-rules.md"), "utf8")) && !/\{\{/.test(readFileSync(join(lay, "my-style", "editing-rules.md"), "utf8")));
  ok("init-project in the new layout never leaves absolute paths in .gitignore and ignores footage and final videos", /\*\*\/footage\//.test(readFileSync(join(lay, ".gitignore"), "utf8")) && /\*\*\/final-videos\//.test(readFileSync(join(lay, ".gitignore"), "utf8")));
  writeFileSync(join(lay, "my-style", "editing-rules.md"), "mine");
  run("init-project.mjs", [], lay);
  ok("init-project is safe to run again and never overwrites the rules", readFileSync(join(lay, "my-style", "editing-rules.md"), "utf8") === "mine");

  // new-reel: one-off
  q = run("new-reel.mjs", ["Gym tips!", "--date", "2026-12-15"], lay);
  const one = q.status === 0 ? JSON.parse(q.stdout) : {};
  ok("new-reel makes a dated one-off folder with footage, b-roll, final-videos and behind-the-scenes", one.created === "one-off-reels/2026-12-15-gym-tips" && ["footage", "b-roll", "final-videos", "behind-the-scenes"].every((d) => exists("one-off-reels", "2026-12-15-gym-tips", d)), q.stdout + q.stderr);
  const reelJson = (...p) => JSON.parse(readFileSync(join(lay, ...p, "behind-the-scenes", "reel.json"), "utf8"));
  ok("new-reel records the title, status and pack (taken from my-style) in reel.json, and a resume state", reelJson("one-off-reels", "2026-12-15-gym-tips").status === "in_progress" && reelJson("one-off-reels", "2026-12-15-gym-tips").pack === "travel-vlog" && JSON.parse(readFileSync(join(lay, "one-off-reels", "2026-12-15-gym-tips", "behind-the-scenes", "state.json"), "utf8")).approved.length === 0);
  ok("new-reel refuses a reel that already exists", run("new-reel.mjs", ["Gym tips", "--date", "2026-12-15"], lay).status !== 0);
  // layout from inside the reel
  const reelDir = join(lay, "one-off-reels", "2026-12-15-gym-tips");
  const lj = JSON.parse(run("layout.mjs", ["--json"], reelDir).stdout);
  ok("layout.mjs inside a reel: footage, final-videos, behind-the-scenes, video-series and the shared library and rules are found", lj.kind === "reel" && lj.paths.footage === "footage" && lj.paths.finals === "final-videos" && lj.paths.work === "behind-the-scenes" && lj.paths.video === "video-series" && lj.paths.music === "../../library/music" && lj.paths.sfx === "../../library/sound-effects" && lj.paths.rules === "../../my-style/editing-rules.md", JSON.stringify(lj.paths));
  ok("layout.mjs at the project root says it is a project, not a reel", JSON.parse(run("layout.mjs", ["--json"], lay).stdout).kind === "project");
  // scripts take their defaults from the layout
  mkdirSync(join(reelDir, "behind-the-scenes", "stage1"), { recursive: true }); writeFileSync(join(reelDir, "behind-the-scenes", "stage1", "x.wav"), "x");
  q = run("clean-work.mjs", [], reelDir);
  ok("clean-work looks in behind-the-scenes/ inside a new-layout reel", q.status === 0 && /behind-the-scenes/.test(q.stdout) && /x\.wav/.test(q.stdout), q.stdout + q.stderr);
  q = run("doctor.mjs", ["--json"], reelDir);
  const dj = JSON.parse(q.stdout);
  ok("doctor --json reports the layout, and no update to offer on the current layout", dj.layout.kind === "reel" && dj.layout.update_available === false && dj.layout.prompt_the_user === false, JSON.stringify(dj.layout));

  // series
  q = run("new-reel.mjs", ["--new-series", "Road to sub 140"], lay);
  ok("new-reel --new-series creates series.json, series-style, brand, what-worked.md and episodes", q.status === 0 && exists("series", "road-to-sub-140", "series.json") && exists("series", "road-to-sub-140", "series-style", "editing-rules.md") && exists("series", "road-to-sub-140", "brand") && exists("series", "road-to-sub-140", "what-worked.md") && exists("series", "road-to-sub-140", "episodes"), q.stdout + q.stderr);
  ok("new-reel --new-series refuses an existing series", run("new-reel.mjs", ["--new-series", "Road to sub 140"], lay).status !== 0);
  q = run("new-reel.mjs", ["Intro", "--series", "road-to-sub-140"], lay);
  const ep1 = JSON.parse(q.stdout);
  q = run("new-reel.mjs", ["First long run", "--series", "road-to-sub-140"], lay);
  const ep2 = JSON.parse(q.stdout);
  ok("new-reel --series numbers episodes in order (ep-01, ep-02)", /episodes\/ep-01-intro$/.test(ep1.created) && /episodes\/ep-02-first-long-run$/.test(ep2.created) && ep2.episode === 2, JSON.stringify([ep1.created, ep2.created]));
  ok("a new episode offers the previous episode's choices as defaults (never applies them)", ep2.defaults_from_last_reel && /ep-01-intro$/.test(ep2.defaults_from_last_reel.from) && ep1.defaults_from_last_reel === null);
  ok("new-reel refuses an unknown series and says what exists", (() => { const x = run("new-reel.mjs", ["X", "--series", "nope"], lay); return x.status !== 0 && /road-to-sub-140/.test(x.stderr); })());
  const epDir = join(lay, ep2.created);
  const ej = JSON.parse(run("layout.mjs", ["--json"], epDir).stdout);
  ok("layout.mjs inside an episode finds the series, the series rules before the general ones, and the series' what-worked.md", ej.series === "road-to-sub-140" && ej.episode === 2 && ej.paths.learnings === "../../what-worked.md" && ej.rules_files_most_specific_first[0] === "../../series-style/editing-rules.md" && ej.rules_files_most_specific_first.length === 2, JSON.stringify(ej));
  q = run("new-reel.mjs", ["--list"], lay);
  ok("new-reel --list shows every reel and episode with its status", /one-off-reels\/2026-12-15-gym-tips/.test(q.stdout) && /ep-01-intro/.test(q.stdout) && /ep-02-first-long-run/.test(q.stdout) && /in_progress/.test(q.stdout), q.stdout);

  // restart / restore: nothing is deleted
  writeFileSync(join(epDir, "footage", "take1.mp4"), "T"); writeFileSync(join(epDir, "final-videos", "v1.mp4"), "F");
  mkdirSync(join(epDir, "video-series", "assets"), { recursive: true }); writeFileSync(join(epDir, "video-series", "index.html"), "<html>"); writeFileSync(join(epDir, "video-series", "assets", "big.mp4"), "BIG");
  mkdirSync(join(epDir, "behind-the-scenes", "stage1"), { recursive: true }); writeFileSync(join(epDir, "behind-the-scenes", "plan.json"), "{\"a\":1}"); writeFileSync(join(epDir, "behind-the-scenes", "stage1", "draft.mp4"), "D");
  q = run("new-reel.mjs", ["--restart"], epDir);
  const rs = q.status === 0 ? JSON.parse(q.stdout) : {};
  const att = rs.moved_to ? join(epDir, rs.moved_to) : "";
  function basenameOf(p) { return p.split("/").pop(); }
  ok("restart keeps footage/ and final-videos/, and moves behind-the-scenes/ and video-series/ into earlier-attempts/ (nothing deleted)", existsSync(join(epDir, "footage", "take1.mp4")) && existsSync(join(epDir, "final-videos", "v1.mp4")) && existsSync(join(att, "behind-the-scenes", "plan.json")) && existsSync(join(att, "video-series", "assets", "big.mp4")) && !existsSync(join(epDir, "video-series")) && !existsSync(join(epDir, "behind-the-scenes", "plan.json")), q.stdout + q.stderr);
  ok("restart gives a fresh reel.json (same identity, one more attempt) and an empty resume state", reelJsonAt(epDir).attempts === 1 && reelJsonAt(epDir).episode === 2 && JSON.parse(readFileSync(join(epDir, "behind-the-scenes", "state.json"), "utf8")).approved.length === 0);
  function reelJsonAt(d) { return JSON.parse(readFileSync(join(d, "behind-the-scenes", "reel.json"), "utf8")); }
  q = run("new-reel.mjs", ["--restore", basenameOf(rs.moved_to || "x")], epDir);
  ok("restore brings the earlier attempt back and saves the current work as another attempt first", q.status === 0 && existsSync(join(epDir, "behind-the-scenes", "plan.json")) && existsSync(join(epDir, "video-series", "assets", "big.mp4")) && /before-restore/.test(q.stdout), q.stdout + q.stderr);
  q = run("new-reel.mjs", ["--restart", "--slim"], epDir);
  const rs2 = JSON.parse(q.stdout), att2 = join(epDir, rs2.moved_to);
  ok("restart --slim removes only heavy media (video, audio, images) from the earlier attempt and keeps the plans", !existsSync(join(att2, "video-series", "assets", "big.mp4")) && !existsSync(join(att2, "behind-the-scenes", "stage1", "draft.mp4")) && existsSync(join(att2, "behind-the-scenes", "plan.json")) && existsSync(join(att2, "video-series", "index.html")) && existsSync(join(epDir, "footage", "take1.mp4")), q.stdout + q.stderr);
  ok("new-reel --restore names the available attempts when given a wrong one", (() => { const x = run("new-reel.mjs", ["--restore", "nope"], epDir); return x.status !== 0 && /Available/.test(x.stderr); })());
  ok("a reel started in a folder that is not a project explains how to set one up", (() => { const e = mkdtempSync(join(tmpdir(), "reel-edit-nop-")); const x = run("new-reel.mjs", ["A"], e); rmSync(e, { recursive: true, force: true }); return x.status !== 0 && /init-project/.test(x.stderr); })());
  rmSync(lay, { recursive: true, force: true });

  // ---- migrate-project: an old flat project ----
  const old = mkdtempSync(join(tmpdir(), "reel-edit-old-"));
  const w = (p, c) => { mkdirSync(dirname(join(old, p)), { recursive: true }); writeFileSync(join(old, p), c); };
  w("raw/a.mp4", "take"); w("b-roll/c1.mp4", "clip"); w("music/song.mp3", "m"); w("sfx/pop.wav", "s"); w("references/ref.mp4", "r");
  w("exports/road-to-sub-140-intro_v1.mp4", "v1"); w("studio/index.html", "<html>"); w("studio/assets/a.mp4", "x");
  w("work/stage2/broll_plan.json", JSON.stringify([{ file: "b-roll/c1.mp4" }, { file: "b-roll/gone.mp4" }]));
  w("work/stage1/segments.json", JSON.stringify([{ file: "raw/a.mp4", start: 1 }]));
  w("work/stage1/aroll.words.json", JSON.stringify({ words: [{ word: "music" }, { word: "work/life" }, { word: "raw/footage" }], out: "work/stage1" }));
  w("work/state.json", JSON.stringify({ slug: "road_to_sub_140_intro", stage: 2, approved: ["stop1"], files: { segments: "work/stage1/segments.json", aroll: "work/stage1/aroll_clean.mp4" } }));
  w("editing-rules.md", "# rules\n- **Export path:** `exports/`\n- Transcribe `raw/`\n- guide in `docs/styleguide.md`\n- the word exports/ in prose stays\n");
  w("docs/styleguide.md", "sg"); w("docs/pack.json", "{\"name\":\"fitness\"}"); w("docs/learnings.md", "# l"); w("docs/frames/f.jpg", "j"); w(".gitignore", "node_modules/\n# third-party\ndocs/frames/\nwork/skill-backup/\nwork/**/*.mp4\n"); w("skills-lock.json", "{}"); w("CHANGELOG.md", "# c");
  const snap = () => { const h = createHash("sha256"); const walk = (d) => readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).forEach((e) => { const p = join(d, e.name); if (e.name.startsWith(".reel-edit-migration")) return; if (e.isDirectory()) { h.update("D:" + p.slice(old.length)); walk(p); } else h.update("F:" + p.slice(old.length) + readFileSync(p)); }); walk(old); return h.digest("hex"); };
  const before = snap();
  ok("doctor on an old flat project says a newer layout is available and the person should be asked", (() => { const x = JSON.parse(run("doctor.mjs", ["--json"], old).stdout); return x.layout.kind === "legacy" && x.layout.update_available && x.layout.prompt_the_user; })());
  q = run("migrate-project.mjs", ["--check", "--json"], old);
  const ck = JSON.parse(q.stdout);
  ok("migrate --check changes nothing and lists the moves, the plan paths to update and the rules words", snap() === before && ck.moves.length >= 12 && ck.path_strings_to_update === 4 && ck.folder_words_to_update_in_rules === 3 && ck.nothing_deleted === true && !readdirSync(old).includes(".reel-edit-migration"), q.stdout.slice(0, 400) + q.stderr);
  ok("migrate --apply without --yes changes nothing and exits 2", (() => { const x = run("migrate-project.mjs", ["--apply"], old); return x.status === 2 && snap() === before; })());
  // a move that fails part-way (a folder open in another program) must put everything back
  q = run("migrate-project.mjs", ["--apply", "--yes"], old, { REEL_EDIT_MIGRATE_FAIL: "studio" });
  ok("a failed move rolls everything back: the project is byte-identical to before and the person is told to close open programs", q.status !== 0 && snap() === before && /Close any program/.test(q.stderr) && !existsSync(join(old, ".reel-edit-migration")), q.stderr + q.stdout);
  q = run("migrate-project.mjs", ["--apply", "--yes", "--series", "Road to sub 140", "--episode", "1"], old);
  const ap = q.status === 0 ? JSON.parse(q.stdout) : {};
  const E = "series/road-to-sub-140/episodes/ep-01-road-to-sub-140-intro";
  const oj = (p) => JSON.parse(readFileSync(join(old, p), "utf8"));
  ok("migrate --apply: footage, final videos, working files and the video project land in the episode folder", ap.migrated === true && ["footage/a.mp4", "final-videos/road-to-sub-140-intro_v1.mp4", "video-series/index.html", "video-series/assets/a.mp4", "behind-the-scenes/state.json", "behind-the-scenes/reel.json"].every((f) => existsSync(join(old, E, f))), q.stdout + q.stderr);
  ok("migrate --apply: library and my-style get b-roll, music, sound effects, references, rules, styleguide, pack, learnings and frames", ["library/b-roll/c1.mp4", "library/music/song.mp3", "library/sound-effects/pop.wav", "library/style-references/ref.mp4", "my-style/editing-rules.md", "my-style/styleguide.md", "my-style/pack.json", "my-style/what-worked.md", "my-style/style-frames/f.jpg", "my-style/project.json", "START-HERE.md"].every((f) => existsSync(join(old, f))) && !existsSync(join(old, "raw")) && !existsSync(join(old, "docs")), "");
  ok("migrate --apply: unrelated files (skills-lock.json, CHANGELOG.md) are left alone", existsSync(join(old, "skills-lock.json")) && existsSync(join(old, "CHANGELOG.md")));
  ok("migrate --apply: plan paths are rewritten where the file exists at its new place (and only there)", oj(E + "/behind-the-scenes/stage1/segments.json")[0].file === "footage/a.mp4" && oj(E + "/behind-the-scenes/stage2/broll_plan.json")[0].file === "../../../../library/b-roll/c1.mp4" && oj(E + "/behind-the-scenes/stage2/broll_plan.json")[1].file === "b-roll/gone.mp4" && oj(E + "/behind-the-scenes/state.json").files.segments === "behind-the-scenes/stage1/segments.json" && oj(E + "/behind-the-scenes/state.json").files.aroll === "work/stage1/aroll_clean.mp4", "");
  ok("migrate --apply: spoken words in a transcript are never rewritten ('music', 'work/life', 'raw/footage')", (() => { const x = oj(E + "/behind-the-scenes/stage1/aroll.words.json"); return x.words[0].word === "music" && x.words[1].word === "work/life" && x.words[2].word === "raw/footage" && x.out === "behind-the-scenes/stage1"; })());
  const newRules = readFileSync(join(old, "my-style", "editing-rules.md"), "utf8");
  ok("migrate --apply: folder words in the rules are updated (backticked names only)", /`final-videos\/`/.test(newRules) && /`footage\/`/.test(newRules) && /`my-style\/styleguide\.md`/.test(newRules) && /the word exports\/ in prose stays/.test(newRules), newRules);
  ok("migrate --apply: the person's own ignore rules follow their files (docs/frames/ to my-style/style-frames/, work/skill-backup/ to behind-the-scenes), once each", (() => { const g = readFileSync(join(old, ".gitignore"), "utf8"); const n = (x) => g.split("\n").filter((l) => l === x).length; return n("my-style/style-frames/") === 1 && n("**/behind-the-scenes/skill-backup/") === 1 && n("**/behind-the-scenes/**/*.mp4") === 1 && /^docs\/frames\/$/m.test(g); })());
  ok("migrate --apply: the series scaffold, the episode's reel.json and the .gitignore block exist", existsSync(join(old, "series", "road-to-sub-140", "series.json")) && JSON.parse(readFileSync(join(old, E, "behind-the-scenes", "reel.json"), "utf8")).episode === 1 && /reel-edit layout 2/.test(readFileSync(join(old, ".gitignore"), "utf8")) && /^node_modules\//.test(readFileSync(join(old, ".gitignore"), "utf8")));
  ok("after migrating, the new episode folder is recognised and doctor offers no update", (() => { const x = JSON.parse(run("doctor.mjs", ["--json"], join(old, E)).stdout); return x.layout.kind === "reel" && x.layout.update_available === false; })());
  ok("running migrate again after it was applied does nothing (the project is no longer the old layout)", (() => { const x = run("migrate-project.mjs", ["--apply", "--yes"], old); return x.status === 0 && /Already on the current folder layout|not a reel-edit project/.test(x.stdout); })());
  q = run("migrate-project.mjs", ["--undo"], old);
  ok("migrate --undo restores the old project exactly (every file and folder, byte for byte), rules and .gitignore included", q.status === 0 && snap() === before, q.stdout + q.stderr);
  // one-off migration and decline
  q = run("migrate-project.mjs", ["--apply", "--yes", "--name", "Gym tips", "--date", "2026-12-15"], old);
  ok("migrate --apply with no series makes one dated one-off reel", q.status === 0 && existsSync(join(old, "one-off-reels", "2026-12-15-gym-tips", "footage", "a.mp4")), q.stdout + q.stderr);
  run("migrate-project.mjs", ["--undo"], old);
  run("migrate-project.mjs", ["--decline"], old);
  ok("migrate --decline is remembered: doctor stops asking, and --check still works", (() => { const x = JSON.parse(run("doctor.mjs", ["--json"], old).stdout); return x.layout.update_declined === true && x.layout.prompt_the_user === false && run("migrate-project.mjs", ["--check"], old).status === 0; })());
  ok("migrating a project that is already on the new layout does nothing", (() => { const l2 = mkdtempSync(join(tmpdir(), "reel-edit-new-")); run("init-project.mjs", ["--no-sfx"], l2); const x = run("migrate-project.mjs", ["--check"], l2); rmSync(l2, { recursive: true, force: true }); return x.status === 0 && /Already on the current folder layout/.test(x.stdout); })());
  rmSync(old, { recursive: true, force: true });
}

// ---- series: bumpers around an episode, and the consistency check ----
{
  const sr = mkdtempSync(join(tmpdir(), "reel-edit-ser-"));
  const run = (name, argv, cwd) => spawnSync(process.execPath, [join(SCRIPTS, name), ...argv], { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const ff = (a) => spawnSync("ffmpeg", ["-nostdin", "-y", "-v", "error", ...a], { encoding: "utf8" });
  run("init-project.mjs", ["--no-sfx"], sr); run("new-reel.mjs", ["--new-series", "Road"], sr);
  for (const n of ["a", "b", "c"]) run("new-reel.mjs", [n, "--series", "road"], sr);
  const S = join(sr, "series", "road");
  ff(["-f", "lavfi", "-i", "color=c=blue:s=720x1280:r=24:d=1", "-pix_fmt", "yuv420p", join(S, "brand", "intro.mp4")]);
  ff(["-f", "lavfi", "-i", "color=c=red:s=1080x1920:r=30:d=1", "-f", "lavfi", "-i", "sine=f=440:d=1", "-shortest", "-pix_fmt", "yuv420p", join(S, "brand", "outro.mp4")]);
  const ep = (n) => join(S, "episodes", n);
  const mkEp = (dir, name, extra = []) => ff(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=30:d=6", "-f", "lavfi", "-i", "sine=f=300:d=6", "-shortest", ...extra, "-pix_fmt", "yuv420p", join(dir, "final-videos", name)]);
  const e1 = ep("ep-01-a");
  mkEp(e1, "x_v1.mp4");
  let q = run("add-series-bumpers.mjs", [join("final-videos", "x_v1.mp4")], e1);
  ok("add-series-bumpers refuses when series.json names no intro or outro", q.status !== 0 && /Nothing to add/.test(q.stderr), q.stderr);
  const sj = JSON.parse(readFileSync(join(S, "series.json"), "utf8")); sj.intro = { file: "brand/intro.mp4" }; sj.outro = { file: "brand/outro.mp4" }; writeFileSync(join(S, "series.json"), JSON.stringify(sj));
  q = run("add-series-bumpers.mjs", [join("final-videos", "x_v1.mp4")], e1);
  const bj = q.status === 0 ? JSON.parse(q.stdout) : {};
  ok("add-series-bumpers puts the intro first and the outro last: intro 1 s + episode 6 s + outro 1 s, in order", bj.timeline && bj.timeline.map((p) => p.piece).join() === "intro,episode,outro" && Math.abs(bj.duration_s - 8) < 0.15 && bj.timeline[1].starts_at_s === 1 && bj.timeline[2].starts_at_s === 7, q.stdout + q.stderr);
  const pr = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height,r_frame_rate", "-of", "csv=p=0", join(e1, "final-videos", "x_v1_series.mp4")], { encoding: "utf8" }).stdout;
  ok("the joined film is 1080x1920 at 30 fps with sound, even though the intro was 720x1280 at 24 fps with none", /video,1080,1920,30\/1/.test(pr) && /audio/.test(pr), pr);
  ok("add-series-bumpers never overwrites: running it again names the file and stops", (() => { const x = run("add-series-bumpers.mjs", [join("final-videos", "x_v1.mp4")], e1); return x.status !== 0 && /Refusing to overwrite/.test(x.stderr); })());
  q = run("add-series-bumpers.mjs", [join("final-videos", "x_v1.mp4"), "--cold-open", "2", "--no-outro", "--out", join("final-videos", "cold.mp4")], e1);
  const cj = q.status === 0 ? JSON.parse(q.stdout) : {};
  ok("--cold-open 2 plays the hook, then the intro, then the rest (hook 0-2, intro 2-3, episode 3-7) and --no-outro leaves the outro off", cj.timeline && cj.timeline.map((p) => p.piece).join() === "hook,intro,episode" && cj.timeline[1].starts_at_s === 2 && cj.timeline[2].starts_at_s === 3 && Math.abs(cj.duration_s - 7) < 0.15, q.stdout + q.stderr);
  ok("--cold-open outside the episode is refused", run("add-series-bumpers.mjs", [join("final-videos", "x_v1.mp4"), "--cold-open", "99", "--out", join("final-videos", "z.mp4")], e1).status !== 0);
  // an episode flagged "hook before intro" must be given the hook length, never guessed
  const rj = JSON.parse(readFileSync(join(e1, "behind-the-scenes", "reel.json"), "utf8")); rj.cold_open_before_intro = true; writeFileSync(join(e1, "behind-the-scenes", "reel.json"), JSON.stringify(rj));
  q = run("add-series-bumpers.mjs", [join("final-videos", "x_v1.mp4"), "--out", join("final-videos", "w.mp4")], e1);
  ok("an episode set to open with the hook refuses to guess its length and asks for --cold-open", q.status !== 0 && /--cold-open/.test(q.stderr), q.stderr);
  // consistency
  mkEp(ep("ep-02-b"), "x_v1.mp4"); mkEp(ep("ep-02-b"), "x_v1_no-music.mp4", ["-af", "volume=-20dB"]);
  mkEp(ep("ep-03-c"), "c_v1.mp4");
  q = run("series-check.mjs", [join("final-videos", "c_v1.mp4"), "--json"], ep("ep-03-c"));
  const sc = q.status === 0 ? JSON.parse(q.stdout) : null;
  ok("series-check compares an episode with the median of the other episodes' newest base videos (variants like _no-music are skipped)", q.status === 0 && sc && !/no-music/.test(q.stdout) && /within the allowance|match/i.test(JSON.stringify(sc)), q.stdout.slice(0, 300) + q.stderr);
  mkEp(ep("ep-03-c"), "loud_v1.mp4", ["-af", "volume=+14dB"]);
  q = run("series-check.mjs", [join("final-videos", "loud_v1.mp4")], ep("ep-03-c"));
  ok("series-check flags an episode whose loudness is far from the series (and says what it cannot see)", /DIFF\s+loudness/.test(q.stdout) && /Cannot see/.test(q.stdout), q.stdout.slice(-500));
  ok("series-check refuses outside a series", (() => { const x = run("series-check.mjs", [join(e1, "final-videos", "x_v1.mp4")], sr); return x.status !== 0 && /not an episode/.test(x.stderr); })());
  ok("series-check needs another finished episode to compare with", (() => { const only = mkdtempSync(join(tmpdir(), "reel-edit-ser1-")); run("init-project.mjs", ["--no-sfx"], only); run("new-reel.mjs", ["--new-series", "Solo"], only); run("new-reel.mjs", ["one", "--series", "solo"], only); const d = join(only, "series", "solo", "episodes", "ep-01-one"); mkEp(d, "o_v1.mp4"); const x = run("series-check.mjs", [join("final-videos", "o_v1.mp4")], d); rmSync(only, { recursive: true, force: true }); return x.status !== 0 && /no other finished episode/.test(x.stderr); })());
  rmSync(sr, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
