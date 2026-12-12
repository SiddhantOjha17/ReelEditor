---
name: reel-edit
description: Edit raw phone footage into a finished vertical reel (9:16, or 16:9 if asked) in three approval-gated stages - clean A-roll, B-roll and pacing, then captions, overlays and the audio mix. Niche packs tune it for a type of reel (fitness today; more are added under packs/). Use when asked to edit, cut, caption, add B-roll or music to, or export footage in raw/ (with b-roll/, music/, sfx/, exports/), to index a b-roll folder, to set up a project's editing rules, caption style or niche pack, or to apply editing-rules.md. Works the same on Windows and Mac. Not for changing a finished export's pixels without the project.
---

# reel-edit

A repeatable pipeline for short vertical videos: usually a person talking to camera (A-roll), cutaways (B-roll), optional music, captions and minimal overlays. It is **style-agnostic**: everything that differs between creators (caption look, pacing, whether generated visuals or music are welcome, loudness, overlay numbers) lives in the project's `editing-rules.md` and `docs/styleguide.md`, never in this skill.

**Niche packs.** What differs between kinds of reel (fitness, travel, GRWM, recipes...) lives in a pack under `packs/<name>/` (see `packs/README.md`): default rules, styleguide, caption preset, overlay card types, pace and B-roll vocabulary. A project picks one with `init-project.mjs --pack <name>` (`--list-packs` shows them), which records it in `docs/pack.json`. A pack also carries `hooks.md` (opening patterns for the niche) and `onboarding.md` (its interview questions): read both from `<SKILL_DIR>/packs/<name>/`. If `docs/pack.json` exists, read it with the rules; a project with none behaves exactly as before (the generic templates). Packs shipped: `fitness`, `travel-vlog`, `grwm-aesthetic`, `day-in-the-life`, `recipe-cooking`, `explainer-listicle`; wherever this skill or its references mention workout cards, running or gym examples, they are that pack's examples, and another pack replaces them with its own `card_types` and `card_triggers`.

**Reel mode** says how footage is cut. Read it from the rules' `Reel mode:` line if there is one, else from `docs/pack.json` (`mode`), else it is `talking-head`:
- `talking-head`: the pipeline below, unchanged (cut a person's speech, cover it with B-roll).
- `music-led`: no talking head. The track is the spine and clips are laid on its beat grid: **read `references/music-led.md` instead of Stage 1 and the cutting part of Stage 2** (`beat-grid.mjs`, `cut-to-beats.mjs`, `apply-look.mjs`, `mix-music.mjs`). Captions, cards, retention checks and QC still apply.
- `voiceover`: a spoken track over B-roll. Stage 1 cleans the voice as usual; Stage 2 covers 100% of the picture with B-roll (no face stretches), so every cut is a cutaway.

**Load `/hyperframes` first.** It holds the render contract (clips, timelines, fonts, `check`, `snapshot`, `render`). This skill decides *what* to build and *when to stop*; that skill decides *how the composition is written*. Cutting, probing, audio and checks use FFmpeg through the Node scripts below.

## 1. Cross-platform rules (Windows and Mac): follow all of them

- **`<SKILL_DIR>` is this skill's own folder:** the directory that contains this SKILL.md (Claude Code shows it as the skill's base directory when it loads the skill). In a project install it is `.claude/skills/reel-edit`; installed globally or as a plugin it may be an absolute path. Use it exactly as shown wherever `<SKILL_DIR>` appears below.
- **Project paths are relative, with forward slashes:** `raw/`, `b-roll/`, `music/`, `sfx/`, `exports/`, `work/`, `docs/`, `studio/`. Never write `/Users/...`, `C:\...` or `~` for project files. Windows accepts forward slashes in every tool used here.
- **Intermediate files go in `work/`** (`work/stage1/`, `work/stage2/`, `work/stage3/`). Never use a system temp folder.
- **Run commands from the project root, one command per call.** No `&&`, `;`, heredocs, `$(...)`, backslash continuations or single quotes around paths: they differ between PowerShell, cmd and bash.
- **Scripted work is a Node script, in `scripts/`.** Do not write Python or shell scripts; do not use `sed`, `grep`, `awk`, `cat`, `ls`, `cp`, `mv`, `rm`, `open`, `pbcopy` or `brew`. Use the file tools to read, write and edit files, and `node -e "require('fs').mkdirSync('work/stage1',{recursive:true})"` (double quotes outside, single inside) for a folder or a move. If a step has no script, write a small Node script into `work/`, not a shell one-liner.
- **Quote every media path with double quotes.** Phone exports have spaces and parentheses (`WhatsApp Video 2026-12-05 at 20.37.11 (1).mp4`). Inside Node pass paths as array arguments.
- **Long FFmpeg filter graphs go in a file** (the scripts do this: Windows limits a command to about 8,000 characters). Do not use `drawtext` (not in every build): look at frames as JPEGs.
- **Preflight once per session:** `node <SKILL_DIR>/scripts/doctor.mjs`. If something is missing it prints the install hint (Mac `brew install ffmpeg`; Windows `winget install Gyan.FFmpeg`; Node from nodejs.org). Do not run installers yourself. The `hyperframes` skill (the render engine) is installed with `npx skills add heygen-com/hyperframes`: cutting, mixing and QC work without it, rendering does not.
- **HyperFrames CLI:** `npx hyperframes <command>`, or the launcher the `/hyperframes` skill names.

## 2. Project layout

```
raw/          A-roll takes (never modify, delete, or write into). Photos dropped here are used as B-roll stills.
b-roll/       cutaway videos and photos + manifest.json (index)
music/        music beds (optional)
sfx/          sound effects (a starter set is copied in; add your own)
references/   videos whose style to copy (optional)
docs/         styleguide.md (generic by default, built from references on request), docs/frames/
work/         everything intermediate: transcripts, plans, renders, state.json
studio/       the HyperFrames project (index.html, compositions/, assets/)
exports/      final deliverables only
editing-rules.md   this project's house rules
```

New or empty project: `node <SKILL_DIR>/scripts/init-project.mjs` creates the folders, a starter set of sound effects in `sfx/` (only if it is empty; `--no-sfx` skips it), `editing-rules.md` from `assets/editing-rules.template.md`, `docs/styleguide.md` from `assets/styleguide.template.md`, and a `.gitignore`. It never overwrites anything. For a task that is not an edit (only indexing B-roll, only re-mixing audio) pass `--no-rules`: do not create a rules file the person has not been interviewed for.

## 3. Rules and precedence (source of truth)

Read `editing-rules.md` first, and `docs/styleguide.md` if present. **The person can ask at any time to be interviewed again** ("ask me questions and update my rules"): run `references/onboarding.md` against the existing file, change only the values they answer, and show the diff before saving. Precedence, highest first:

1. A direct instruction from the person in chat.
2. `editing-rules.md`.
3. The chosen caption style, then `docs/styleguide.md` (observations from reference videos: a reference never overrides a rule).
4. The project's pack settings, `docs/pack.json` (if any).
5. The defaults in `assets/editing-rules.template.md`.

**No `editing-rules.md`? Run first-run onboarding** (`references/onboarding.md`) and create it before an edit. Never overwrite an existing one. For a utility task (indexing B-roll, re-mixing audio) use the template defaults, say so, and do not write the file. Values written `[like this]` in the references come from the rules file.

**Rules every project keeps** (not creator style choices):

- Never write into `raw/`, delete the person's files, or overwrite an export: new versions are `exports/<slug>_v<N>[_variant].mp4`.
- **Never invent a number, claim or result on screen** that the speaker did not say or supply. A workout card appears only for a spoken number.
- **Anything that is not real footage is labelled as such** in the plan (`motion-graphic`, `3d`, `generated`), and is allowed only if the rules' `Visuals:` setting allows it.
- Say plainly when a cut or overlay stretches a rule, and what was **measured** versus only **looked at**. Sound is measured, never claimed as heard.

## 4. Tools (`scripts/`, plain Node, run as `node <SKILL_DIR>/scripts/<name>.mjs`)

| Script | Use |
|---|---|
| `doctor.mjs` | Preflight: ffmpeg, node, npx, filters, hyperframes skill, folders, disk |
| `init-project.mjs [--pack <name>]` | Scaffold folders, rules file, `.gitignore` (idempotent); `--pack` starts from a niche pack, `--list-packs` lists them |
| `probe-media.mjs <folder...>` | Duration, displayed size, fps, VFR, plus a source-quality report |
| `analyze-takes.mjs <raw...>` | Audio-measured pauses, cut points in quiet frames, fillers, repeated lines (`--lang en/es/fr/de/hi`, `--filler` for the speaker's own tics) |
| `cut-aroll.mjs <segments.json> <out.mp4>` | Render the cut list (frame-snapped, normalised; `--draft` for a fast preview) |
| `analyze-broll.mjs <b-roll>` | Sharpness, shake and best stretches per clip |
| `extract-frames.mjs <folder>` / `--clean` | B-roll frames and contact sheets; `--clean` only inside `work/` |
| `beat-grid.mjs <music file>` | Where the track has a steady, non-drifting beat; says when there is none |
| `cut-to-beats.mjs <plan.json> <out.mp4>` | Music-led: lay clips and photos on the beat grid (rhythm presets, slow motion, speed ramps) and render the muted montage |
| `apply-look.mjs <in> <out> --look <name>` | Colour look (film-warm, clean-bright, moody, mono-soft, golden) with strength, grain, vignette; FFmpeg built-ins only |
| `mix-music.mjs <picture> <out> --music <file>` | Music-led audio: the track as the soundtrack, optional effects, loudness and limiter (no voice needed) |
| `build-captions.mjs <spec.json> <out.html>` | Captions composition from words, chunks and a style preset; `--glossary docs/glossary.json` fixes how names and jargon are written |
| `plan-punchins.mjs --spec <captions_spec>` | Plan a few punch-ins on the emphasised words (spaced, clear of cutaways and cuts, within budget); writes effects for the retention plan and a GSAP snippet |
| `hook-lab.mjs --suggest` / `--pull S,E` | Rank cold-open lines; build the cold-open variant and its shifted words; shift other plans (`references/hook-lab.md`) |
| `retention-curve.mjs <curve>` | After posting: where viewers left and what the edit was doing there; records learnings and calibrates thresholds (`references/analytics-loop.md`) |
| `contact-sheet.mjs <video> --out <jpg>` | One image of frames across a film (or `--hook` for the first 3 s) with a JSON of cell times: what the director's review reads (`references/review.md`) |
| `style-dna.mjs <video> [--ref a.mp4]` | Measure a video's pace, look and loudness as numbers; compare your export to a reference (`references/style-reference.md`) |
| `plan-sfx.mjs --overlays <spec>` | Propose a few sound effects on visible moments, restrained and consistent (a proposal for approval; `references/sfx.md`) |
| `make-variants.mjs <export>` | Cross-post formats (4:5, 1:1, 16:9, 9:16) from one export, blur-fill or crop, never overwriting |
| `matte-subject.mjs <clip>` / `build-text-behind.mjs <out.html>` | Opt-in: a title that sits behind the person (needs `--setup --yes` once: Python and a downloaded matting model; `references/text-behind-subject.md`) |
| `build-overlays.mjs <spec.json> <out.html>` | Overlay cards (stat, location stamp, timestamp, step, price, rating, timer...) from a spec and a theme (`references/overlays.md`) |
| `mix-audio.mjs <picture> <out> --voice <file>` | Voice chain, real ducking, loudness; no-music variant; audio-only auditions |
| `qc.mjs <export.mp4>` | Measured pass/fail table against the rules; `--retention <plan>` adds the retention and motion-budget checks (`references/retention.md`) |
| `clean-work.mjs` | List or delete heavy intermediates inside `work/` |
| `index-sfx.mjs [sfx]` | Measure the sound effects, write `sfx/manifest.json`, build an audition file (`--audition`) so the person can listen |
| `synth-sfx.mjs` | Regenerates the original whoosh, riser and sub-hit starter files (rarely needed) |
| `finish-audio.mjs` | Older voice-only loudness pass (use `mix-audio.mjs`) |

## 5. The pipeline and its approval stops

Three approvals gate the work in `gated` mode (the rules' `Mode:`). After each stop **wait for a clear yes**; a question, a hold or a loose idea is not approval. Ask the approval question last, in a paragraph of its own. In `express` mode work through all stages and review once at the end, still reporting every number and open choice.

| Stage | What happens | Stop |
|---|---|---|
| **1. Clean A-roll** `references/stage1.md` | Probe, transcribe, measure audio, plan cuts, draft preview, cut, re-transcribe | **Stop 1** before cutting (plan + audible draft); **stop 2** after (report + music finding) |
| **2. B-roll and pacing** `references/stage2.md` | Index B-roll (`references/broll-indexing.md`), match cutaways, check rhythm, build `studio/index.html` | **Stop 3** (cutaway table, coverage, weak spots) |
| **3. Captions, overlays, audio, render** `references/stage3.md` | Caption style board, HUD cards, render the picture once, mix audio (`references/music.md`), `qc.mjs`, deliver | Delivery note |

Before delivery, run the director's review: `references/review.md`. A retention plan and a motion budget are optional: `references/retention.md`. Music is optional (rules' `Policy:`): `references/music.md`. Sound effects are optional and proposed, never assumed (rules' `Sound effects:`): `references/sfx.md`. Style references: `references/style-reference.md`. Known traps: `references/pitfalls.md`.

**Resumable state.** After every stop write `work/state.json` with the file tools: `{ "slug": "...", "stage": 2, "approved": ["stop1", "stop2"], "files": { "segments": "work/stage1/segments.json", "aroll": "work/stage1/aroll_clean.mp4", "words": "work/stage1/aroll_clean.words.json" }, "version": 0 }`. At the start of a session, read it and continue from there instead of starting over. **Record only what actually happened:** `approved` lists the stops the person clearly approved in the conversation, never ones you assume. If the project has exports but no `state.json`, write one with `"approved": []` and `"approvals_unknown": true` instead of inventing the history.

## 6. Delivery note (end of Stage 3)

Reply with: the export path, duration and format; what is in it (cuts, B-roll share and kinds, captions style, cards, music or none, and the no-music file if one was made); loudness and true peak from `qc.mjs`; the checks run and any warnings kept on purpose; the weakest parts; and the one or two things the person is most likely to change. Say the sound was measured, not heard. Keep earlier exports.
