---
name: reel-edit
description: Edit phone footage into a finished vertical reel (9:16, or 16:9 if asked) - cut out the dead air, add B-roll, captions, on-screen cards, music and sound effects, and check the result with real measurements. It asks before each big step, remembers the creator's style, and keeps every reel in its own folder, alone or as an episode of a series. Ready-made styles for fitness, travel vlogs, GRWM, day-in-the-life, recipes and explainers. Use when asked to make, edit, cut, caption or export a reel, to add B-roll, music or sound effects, to start another reel or the next episode of a series, to start over, to set up a style or editing rules, to index a B-roll folder, or to move an older project to the new folders. Works the same on Windows and Mac.
---

# reel-edit

## In plain words

You give it phone footage. It gives you back a finished reel and tells you exactly what it did. It stops and asks before the big steps, so nothing surprising ends up in your video.

**What you can say**

| You say | What happens |
|---|---|
| "Edit my reel" / "make a reel from this" | A new folder for the reel. You drop your takes in `footage/`. It cuts, adds B-roll, captions, music and sound effects. |
| "Another reel" / "start a new one" | A fresh folder. Your style carries over, and it asks "same as last time?" |
| "Next episode of <series>" | The next numbered episode. It asks whether the hook plays before the series intro. |
| "Start this one over" | The old attempt moves to `earlier-attempts/`. Your takes and finished videos stay. Nothing is deleted. |
| "Ask me about my style" | A short interview. It writes your rules once and uses them every time. |
| "Make a no-music version" / "make it 4:5" | New files in `final-videos/`. Earlier versions are never overwritten. |

**How a reel goes.** (1) Clean the talking: cut pauses and fumbles. You approve the plan, then the result. (2) Cover it with B-roll and fix the pacing. You approve the cutaway table. (3) Captions, cards and the audio mix, then a measured check. You get a short note: what is in it, the loudness, anything weak, and what you might want to change.

**What it will not do.** Invent a number, name or claim you did not say. Edit or delete your original footage. Overwrite a finished video. Claim it *heard* something: sound is measured, and it says so.

**Where things live.** One `my-style/` (your rules), one `library/` (music, sound effects, B-roll you reuse), and a folder per reel. `START-HERE.md` in your project says where to drop things.

Everything below is for Claude: the exact rules, folders and tools.

## How this skill works

A repeatable pipeline for short vertical videos: usually a person talking to camera (A-roll), cutaways (B-roll), optional music, captions and minimal overlays. It is **style-agnostic**: everything that differs between creators (caption look, pacing, whether generated visuals or music are welcome, loudness, overlay numbers) lives in the project's `editing-rules.md` and `my-style/styleguide.md`, never in this skill.

**Niche packs.** What differs between kinds of reel (fitness, travel, GRWM, recipes...) lives in a pack under `packs/<name>/` (see `packs/README.md`): default rules, styleguide, caption preset, overlay card types, pace and B-roll vocabulary. A project picks one with `init-project.mjs --pack <name>` (`--list-packs` shows them), which records it in `my-style/pack.json`. A pack also carries `hooks.md` (opening patterns for the niche) and `onboarding.md` (its interview questions): read both from `<SKILL_DIR>/packs/<name>/`. If `my-style/pack.json` exists, read it with the rules; a project with none behaves exactly as before (the generic templates). Packs shipped: `fitness`, `travel-vlog`, `grwm-aesthetic`, `day-in-the-life`, `recipe-cooking`, `explainer-listicle`; wherever this skill or its references mention workout cards, running or gym examples, they are that pack's examples, and another pack replaces them with its own `card_types` and `card_triggers`.

**Reel mode** says how footage is cut. Read it from the rules' `Reel mode:` line if there is one, else from `my-style/pack.json` (`mode`), else it is `talking-head`:
- `talking-head`: the pipeline below, unchanged (cut a person's speech, cover it with B-roll).
- `music-led`: no talking head. The track is the spine and clips are laid on its beat grid: **read `references/music-led.md` instead of Stage 1 and the cutting part of Stage 2** (`beat-grid.mjs`, `cut-to-beats.mjs`, `apply-look.mjs`, `mix-music.mjs`). Captions, cards, retention checks and QC still apply.
- `voiceover`: a spoken track over B-roll. Stage 1 cleans the voice as usual; Stage 2 covers 100% of the picture with B-roll (no face stretches), so every cut is a cutaway.

**Load `/hyperframes` first.** It holds the render contract (clips, timelines, fonts, `check`, `snapshot`, `render`). This skill decides *what* to build and *when to stop*; that skill decides *how the composition is written*. Cutting, probing, audio and checks use FFmpeg through the Node scripts below.

## 1. Cross-platform rules (Windows and Mac): follow all of them

- **`<SKILL_DIR>` is this skill's own folder:** the directory that contains this SKILL.md (Claude Code shows it as the skill's base directory when it loads the skill). In a project install it is `.claude/skills/reel-edit`; installed globally or as a plugin it may be an absolute path. Use it exactly as shown wherever `<SKILL_DIR>` appears below.
- **Project paths are relative, with forward slashes:** `footage/`, `b-roll/`, `final-videos/`, `behind-the-scenes/`, `video-series/` inside the reel folder, and `<library>/` (the shared `library/` folder, at whatever relative path `layout.mjs` prints) for music, sound effects and style references. Never write `/Users/...`, `C:\...` or `~` for project files. Windows accepts forward slashes in every tool used here.
- **Intermediate files go in `behind-the-scenes/`** (`behind-the-scenes/stage1/`, `behind-the-scenes/stage2/`, `behind-the-scenes/stage3/`). Never use a system temp folder.
- **Run commands from the reel folder (the one holding `footage/`), one command per call.** No `&&`, `;`, heredocs, `$(...)`, backslash continuations or single quotes around paths: they differ between PowerShell, cmd and bash.
- **Scripted work is a Node script, in `scripts/`.** Do not write Python or shell scripts; do not use `sed`, `grep`, `awk`, `cat`, `ls`, `cp`, `mv`, `rm`, `open`, `pbcopy` or `brew`. Use the file tools to read, write and edit files, and `node -e "require('fs').mkdirSync('behind-the-scenes/stage1',{recursive:true})"` (double quotes outside, single inside) for a folder or a move. If a step has no script, write a small Node script into `behind-the-scenes/`, not a shell one-liner.
- **Quote every media path with double quotes.** Phone exports have spaces and parentheses (`WhatsApp Video 2026-12-05 at 20.37.11 (1).mp4`). Inside Node pass paths as array arguments.
- **Long FFmpeg filter graphs go in a file** (the scripts do this: Windows limits a command to about 8,000 characters). Do not use `drawtext` (not in every build): look at frames as JPEGs.
- **Preflight once per session:** `node <SKILL_DIR>/scripts/doctor.mjs`. If something is missing it prints the install hint (Mac `brew install ffmpeg`; Windows `winget install Gyan.FFmpeg`; Node from nodejs.org). Do not run installers yourself. The `hyperframes` skill (the render engine) is installed with `npx skills add heygen-com/hyperframes`: cutting, mixing and QC work without it, rendering does not.
- **HyperFrames CLI:** `npx hyperframes <command>`, or the launcher the `/hyperframes` skill names.

**Talking to the person.** Plain words, no folder jargon unless they use it. Say what you are about to do before a long step, and what you found after it. Keep each message to what they need to decide. Put the one question you need answered last, in a paragraph of its own. Report measured numbers as measured and looked-at things as looked at. When something is a choice (a look, a caption style, a sound), offer two or three concrete options, not an open question.

## 2. Project layout: a folder per reel

A project holds the creator's style, a shared library and one folder per reel. A series is a recurring show whose episodes share a look.

```
my-style/        the creator's rules (editing-rules.md), styleguide.md, pack.json, what-worked.md, project.json
library/         shared: b-roll/ music/ sound-effects/ style-references/
one-off-reels/<date>-<name>/        one folder per standalone reel
series/<name>/                      series.json, series-style/ (its own rules and styleguide), brand/ (intro, outro, sting),
                                    what-worked.md, episodes/ep-NN-<name>/
START-HERE.md    one page for the person: where to drop things
```

Every reel or episode folder holds:

```
footage/             the takes (never modify, delete, or write into). Photos dropped here are used as B-roll stills.
b-roll/              cutaways just for this reel (optional; <library>/b-roll is used too) + manifest.json (index)
video-series/        the HyperFrames project (index.html, compositions/, assets/), created in Stage 2
final-videos/        final deliverables only
behind-the-scenes/   everything intermediate: transcripts, plans, renders, state.json, reel.json
earlier-attempts/    only after a restart
```

**Where am I?** `node <SKILL_DIR>/scripts/layout.mjs` prints every path for the folder you are in (relative, forward slashes), whether it is a reel, an episode, the project root or an older flat project, and which rules files apply. Run the pipeline scripts **from inside the reel folder**: their defaults (the working folder, the sound-effects folder, the pack file) come from the layout. `<library>` below means the path `layout.mjs` prints for the library (`../../library` in a one-off reel, `../../../../library` in an episode).

**New project:** `node <SKILL_DIR>/scripts/init-project.mjs [--pack <name>]` creates `my-style/`, `library/` (with a starter set of sound effects, `--no-sfx` skips it), `one-off-reels/`, `series/`, `START-HERE.md` and a `.gitignore`. It never overwrites anything. For a task that is not an edit (only indexing B-roll, only re-mixing audio) pass `--no-rules`: do not create rules the person has not been interviewed for.

**New reel:** `node <SKILL_DIR>/scripts/new-reel.mjs "<name>"` (or `--series <slug>` for the next episode; `--new-series "<name>"` creates a series). Tell the person to put the takes in the printed `footage/` folder, then work from inside the reel folder. The script offers the previous reel's choices in `reel.json` (`defaults_from_last_reel`): ask "same as last time?" about the pack, caption preset and look; never apply them silently. Ask at most three things for a new reel: which takes, music or none, any text they want on screen (never invent it).

**Session start.** Run `doctor.mjs --json` and `layout.mjs`, then:
- Inside a reel folder: read `behind-the-scenes/state.json` and continue from it. Resume applies only to the reel you are in; a new request for another reel ("another reel", "next episode", "start over") is `new-reel.mjs`, never a resume of an old state.
- At the project root, or the request names a new reel: `new-reel.mjs --list` if useful, then `new-reel.mjs` (ask: a one-off, or the next episode of which series?).
- **Start this reel over:** `new-reel.mjs --restart` inside the reel (moves `behind-the-scenes/` and `video-series/` into `earlier-attempts/`, keeps `footage/` and `final-videos/`; `--slim` drops only heavy media from the old attempt; `--restore <attempt>` brings one back). Nothing is deleted.
- **Series episode** (`references/series.md`): ask once per episode whether the hook plays before the series intro (record the answer in `reel.json` as `cold_open_before_intro` true or false). Build the episode on its own timing; `add-series-bumpers.mjs` puts the intro and outro around the finished film (`--cold-open <hook seconds>` when the hook goes first). `series-check.mjs` compares the finished episode with the series' other episodes before delivery. Retention findings go to the series' `what-worked.md` (only with the person's yes).

**An older flat project** (`raw/`, `work/`, `exports/`, `studio/`, `editing-rules.md` in one folder) still works unchanged. Read the names in this skill like this: `footage/` = `raw/`, `behind-the-scenes/` = `work/`, `final-videos/` = `exports/`, `video-series/` = `studio/`, `<library>/music` = `music/`, `<library>/sound-effects` = `sfx/`, `my-style/` = `docs/` (and `editing-rules.md` at the top).

**After the skill was updated: offer the new layout, once.** `doctor.mjs --json` reports `layout.prompt_the_user: true` for an older flat project that has not said no. When it does, before doing the task:
1. Run `node <SKILL_DIR>/scripts/migrate-project.mjs --check` and tell the person, in plain words, what changed: each reel gets its own folder; their style and shared library sit beside the reels; series are supported. Show the before and after from its output.
2. Ask one question, last in your message, in a paragraph of its own: move the folders to the new layout now (nothing is deleted, every move can be undone), not now, or never. Ask whether this project is one reel or an episode of a series, and what to call it.
3. Yes: tell them to close any video preview or File Explorer or Finder window open inside the project, then `migrate-project.mjs --apply --yes [--name ...] [--series ...]`; continue the task from the reel folder it prints. If it reports a file in use, nothing was changed: relay that. `--undo` puts everything back. Not now: carry on in the old layout (ask again next session). Never: `migrate-project.mjs --decline` (ask again only if they bring it up).
Never run `--apply` without a clear yes in the conversation.

## 3. Rules and precedence (source of truth)

Read the rules first (`layout.mjs` lists the rules files, most specific first: an episode's `series-style/editing-rules.md`, then `my-style/editing-rules.md`; an older flat project has `editing-rules.md` at the top), and the styleguide (`my-style/styleguide.md`, with the series' `series-style/styleguide.md` first for an episode) if present. **The person can ask at any time to be interviewed again** ("ask me questions and update my rules"): run `references/onboarding.md` against the existing file, change only the values they answer, and show the diff before saving. Precedence, highest first:

1. A direct instruction from the person in chat.
2. The series' rules (`series-style/editing-rules.md`, episodes only), then the creator's `editing-rules.md`. A setting a series file leaves out falls through to the creator's.
3. The chosen caption style, then the styleguide (the series' first, then `my-style/styleguide.md`; observations from reference videos: a reference never overrides a rule).
4. The project's pack settings, `my-style/pack.json` (if any).
5. The defaults in `assets/editing-rules.template.md`.

**No rules file? Run first-run onboarding** (`references/onboarding.md`) and create it before an edit. Never overwrite an existing one. For a utility task (indexing B-roll, re-mixing audio) use the template defaults, say so, and do not write the file. Values written `[like this]` in the references come from the rules file.

**Rules every project keeps** (not creator style choices):

- Never write into `footage/`, delete the person's files, or overwrite an export: new versions are `final-videos/<slug>_v<N>[_variant].mp4`.
- **Never invent a number, claim or result on screen** that the speaker did not say or supply. A workout card appears only for a spoken number.
- **Anything that is not real footage is labelled as such** in the plan (`motion-graphic`, `3d`, `generated`), and is allowed only if the rules' `Visuals:` setting allows it.
- Say plainly when a cut or overlay stretches a rule, and what was **measured** versus only **looked at**. Sound is measured, never claimed as heard.

## 4. Tools (`scripts/`, plain Node, run as `node <SKILL_DIR>/scripts/<name>.mjs`)

| Script | Use |
|---|---|
| `doctor.mjs [--json]` | Preflight: ffmpeg, node, npx, filters, hyperframes skill, folders, disk, and the folder layout (`layout.prompt_the_user` says an older project should be offered the new layout) |
| `init-project.mjs [--pack <name>]` | Scaffold the project: `my-style/`, `library/`, `one-off-reels/`, `series/`, `START-HERE.md`, `.gitignore` (idempotent, never overwrites); `--pack` starts from a niche pack, `--list-packs` lists them, `--legacy` makes the older flat layout |
| `layout.mjs [--json]` | Where everything is for the folder you are in (reel, episode, project root or older flat project) |
| `new-reel.mjs "<name>"` | A new reel in its own folder; `--series <slug>` the next episode, `--new-series "<name>"`, `--list`, `--restart [--slim]`, `--restore <attempt>` |
| `migrate-project.mjs --check` | Move an older flat project to the new layout: `--check` (dry run), `--apply --yes`, `--undo`, `--decline`; moves only, logged, rolled back on any failure |
| `add-series-bumpers.mjs <episode.mp4>` | Series intro, outro (and the hook before the intro with `--cold-open S`) around a finished episode, loudness normalised |
| `series-check.mjs <episode.mp4>` | The episode's pace, look and loudness against the median of the series' other episodes |
| `probe-media.mjs <folder...>` | Duration, displayed size, fps, VFR, plus a source-quality report |
| `analyze-takes.mjs <raw...>` | Audio-measured pauses, cut points in quiet frames, fillers, repeated lines (`--lang en/es/fr/de/hi`, `--filler` for the speaker's own tics) |
| `cut-aroll.mjs <segments.json> <out.mp4>` | Render the cut list (frame-snapped, normalised; `--draft` for a fast preview) |
| `analyze-broll.mjs <b-roll>` | Sharpness, shake and best stretches per clip |
| `extract-frames.mjs <folder>` / `--clean` | B-roll frames and contact sheets; `--clean` only inside `behind-the-scenes/` |
| `beat-grid.mjs <music file>` | Where the track has a steady, non-drifting beat; says when there is none |
| `cut-to-beats.mjs <plan.json> <out.mp4>` | Music-led: lay clips and photos on the beat grid (rhythm presets, slow motion, speed ramps) and render the muted montage |
| `apply-look.mjs <in> <out> --look <name>` | Colour look (film-warm, clean-bright, moody, mono-soft, golden) with strength, grain, vignette; FFmpeg built-ins only |
| `mix-music.mjs <picture> <out> --music <file>` | Music-led audio: the track as the soundtrack, optional effects, loudness and limiter (no voice needed) |
| `build-captions.mjs <spec.json> <out.html>` | Captions composition from words, chunks and a style preset; `--glossary my-style/glossary.json` fixes how names and jargon are written |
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
| `clean-work.mjs` | List or delete heavy intermediates inside `behind-the-scenes/` |
| `index-sfx.mjs [sfx]` | Measure the sound effects, write `sfx/manifest.json`, build an audition file (`--audition`) so the person can listen |
| `synth-sfx.mjs` | Regenerates the original whoosh, riser and sub-hit starter files (rarely needed) |
| `finish-audio.mjs` | Older voice-only loudness pass (use `mix-audio.mjs`) |

## 5. The pipeline and its approval stops

Three approvals gate the work in `gated` mode (the rules' `Mode:`). After each stop **wait for a clear yes**; a question, a hold or a loose idea is not approval. Ask the approval question last, in a paragraph of its own. In `express` mode work through all stages and review once at the end, still reporting every number and open choice.

| Stage | What happens | Stop |
|---|---|---|
| **1. Clean A-roll** `references/stage1.md` | Probe, transcribe, measure audio, plan cuts, draft preview, cut, re-transcribe | **Stop 1** before cutting (plan + audible draft); **stop 2** after (report + music finding) |
| **2. B-roll and pacing** `references/stage2.md` | Index B-roll (`references/broll-indexing.md`), match cutaways, check rhythm, build `video-series/index.html` | **Stop 3** (cutaway table, coverage, weak spots) |
| **3. Captions, overlays, audio, render** `references/stage3.md` | Caption style board, HUD cards, render the picture once, mix audio (`references/music.md`), `qc.mjs`, deliver | Delivery note |

Before delivery, run the director's review: `references/review.md`. A retention plan and a motion budget are optional: `references/retention.md`. Music is optional (rules' `Policy:`): `references/music.md`. Sound effects are optional and proposed, never assumed (rules' `Sound effects:`): `references/sfx.md`. Style references: `references/style-reference.md`. Known traps: `references/pitfalls.md`.

**Resumable state.** After every stop write `behind-the-scenes/state.json` with the file tools: `{ "slug": "...", "stage": 2, "status": "in_progress", "approved": ["stop1", "stop2"], "files": { "segments": "behind-the-scenes/stage1/segments.json", "aroll": "behind-the-scenes/stage1/aroll_clean.mp4", "words": "behind-the-scenes/stage1/aroll_clean.words.json" }, "version": 0 }`. At the start of a session, read it and continue from there instead of starting over. **Record only what actually happened:** `approved` lists the stops the person clearly approved in the conversation, never ones you assume. If the project has exports but no `state.json`, write one with `"approved": []` and `"approvals_unknown": true` instead of inventing the history. At delivery set `status` to `delivered` in `state.json` and in `reel.json`, and tell the person how to start the next one ("say: start a new reel", or "next episode of <series>").

## 6. Delivery note (end of Stage 3)

Reply with: the export path, duration and format; what is in it (cuts, B-roll share and kinds, captions style, cards, music or none, and the no-music file if one was made); loudness and true peak from `qc.mjs`; the checks run and any warnings kept on purpose; the weakest parts; and the one or two things the person is most likely to change. Say the sound was measured, not heard. Keep earlier exports.
