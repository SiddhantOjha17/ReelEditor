#!/usr/bin/env node
// Index a sound-effects folder: measure every file and write <library>/sound-effects/manifest.json, and optionally build ONE audition
// file so the person can listen to the whole library (the agent cannot hear audio).
//
// Usage: node <SKILL_DIR>/scripts/index-sfx.mjs [sfx] [--audition behind-the-scenes/sfx_audition.wav] [--kind hit]
//   Measures per file: duration_s, peak_db (dBFS), peak_at_s (where the loudest sample is, used to land the
//   effect on the picture), and guesses `kind` from the file name (ui | confirm | hit | whoosh | riser | accent | camera | body | timer | foley | idea | typing | paper | money | sticker).
//   Re-running keeps what a person set (kind, tags, note, heard) and updates only the measurements.
//   Files whose kind cannot be told from the name are listed under needs_tag: ask the person to listen and say what they are.
//   --audition FILE   one WAV with every file in the manifest (or only --kind K), each after a 0.6 s gap, plus FILE.txt
//                     with the start time of each ("0.60  hit_punch_medium"). Play it and note which ones to avoid.
// Cross-platform: Node + ffmpeg only.
import { writeFileSync, existsSync, readFileSync } from "node:fs";
import { join, basename, extname } from "node:path";
import { parseArgs, walkMedia, decodeMono, writeWav, AUDIO_EXT, round, fwd, die } from "./lib/common.mjs";
import { paths } from "./lib/layout.mjs";
const P = paths();

const args = parseArgs(process.argv.slice(2));
const dir = args.pos[0] || P.sfx;
if (!existsSync(dir)) die(`Not found: ${dir}`);
const SR = 48000;

const GUESS = [
  [/(shutter|camera)/i, "camera"],
  [/heart/i, "body"],
  [/^(beep|countdown|timer)/i, "timer"],
  [/^(clank|footstep|foley)/i, "foley"],
  [/glitch/i, "whoosh"],
  [/^idea|bulb/i, "idea"],
  [/(keyboard|typing|^key_)/i, "typing"],
  [/(paper|rustle|crinkle)/i, "paper"],
  [/(cash|money|coin|till|register)/i, "money"],
  [/(sticker|paste|seal)/i, "sticker"],
  [/^(answer|correct|right|chime_ok)/i, "confirm"],
  [/^(bubble|soft_button|button|mouse)/i, "ui"],
  [/^pop/i, "ui"],
  [/^ding/i, "confirm"],
  [/^clap/i, "accent"],
  [/^(ui|tick|click|select|toggle|pluck|open|switch|scroll)/i, "ui"],
  [/^(confirm|success|ding|complete)/i, "confirm"],
  [/(whoosh|swish|swoosh|sweep|swipe)/i, "whoosh"],
  [/(riser|rise|build|swell)/i, "riser"],
  [/^(hit|impact|punch|thud|slam|boom|drop|sub|bass)/i, "hit"],
  [/^(accent|bell|bong|chime|glass)/i, "accent"],
];
const guess = (name) => (GUESS.find(([re]) => re.test(name)) || [null, null])[1];

const manifestPath = join(dir, "manifest.json");
const old = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8").replace(/^﻿/, "")) : { sounds: [] };
const prev = new Map((old.sounds || []).map((s) => [s.file, s]));

const sounds = [];
const samples = new Map();
for (const f of walkMedia(dir, AUDIO_EXT)) {
  const file = basename(f);
  const x = decodeMono(f, SR);
  let peak = 0, at = 0;
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > peak) { peak = a; at = i; } }
  const name = file.slice(0, file.length - extname(file).length);
  const before = prev.get(file) || {};
  const g = guess(name);
  sounds.push({
    file,
    kind: before.kind ?? g,
    kind_from: before.kind ? (before.kind_from || "person") : g ? "name" : null,
    duration_s: round(x.length / SR, 2),
    peak_db: peak ? round(20 * Math.log10(peak), 1) : null,
    peak_at_s: round(at / SR, 3),
    tags: before.tags || [],
    heard: before.heard || false,
    note: before.note || "",
  });
  samples.set(file, x);
}
const needsTag = sounds.filter((s) => !s.kind).map((s) => s.file);
writeFileSync(manifestPath, JSON.stringify({ note: "Measured by index-sfx.mjs. `heard: true` means a person has listened to the file. Edit kind, tags and note freely: re-running keeps them.", sounds, needs_tag: needsTag }, null, 1));
console.log(`wrote ${fwd(manifestPath)}: ${sounds.length} sounds`);
const byKind = {};
for (const s of sounds) byKind[s.kind || "untagged"] = (byKind[s.kind || "untagged"] || 0) + 1;
console.log(JSON.stringify({ by_kind: byKind, needs_tag: needsTag }, null, 1));

const aud = args.opt("audition", null);
if (aud) {
  const only = args.opt("kind", null);
  const pick = sounds.filter((s) => !only || s.kind === only);
  if (!pick.length) die(`no sounds${only ? ` of kind '${only}'` : ""} to audition`);
  const gap = Math.round(0.6 * SR);
  const total = pick.reduce((n, s) => n + gap + samples.get(s.file).length, 0) + gap;
  const mix = new Float32Array(total), lines = [];
  let pos = 0;
  for (const s of pick) {
    pos += gap;
    mix.set(samples.get(s.file), pos);
    lines.push(`${(pos / SR).toFixed(2).padStart(6)}  ${s.file}  [${s.kind || "untagged"}]`);
    pos += samples.get(s.file).length;
  }
  writeWav(aud, mix, SR);
  writeFileSync(aud.replace(/\.wav$/i, "") + ".txt", lines.join("\n") + "\n");
  console.log(`wrote ${fwd(aud)} (${round(total / SR, 1)} s) and its list: play it and say which sounds to avoid`);
}
