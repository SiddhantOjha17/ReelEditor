# ReelEditor

A [Claude Code](https://claude.com/claude-code) skill that edits raw phone footage into a finished vertical reel. Niche **packs** tune it for a kind of reel: `fitness`, `travel-vlog`, `grwm-aesthetic`, `day-in-the-life`, `recipe-cooking` and `explainer-listicle`. Talking-head reels are cut from the speech; music-led reels (travel, GRWM, food) are cut to the beat of a track. It works in three stages and stops for your approval after each one, so nothing is cut, placed or rendered behind your back. It runs the same on **Windows and Mac**.

This repository holds the [`reel-edit`](skills/reel-edit) skill (formerly `fitness-edit`, which remains as a thin alias), laid out like the other public skill repositories (`skills/<name>/SKILL.md`, a `.claude-plugin/` manifest, CI under `.github/`).

## What it does

| Stage | What happens | You approve |
|---|---|---|
| **1. Clean A-roll** | Probes the footage, transcribes, measures pauses from the audio, plans the cuts, renders a small draft you can listen to, then cuts | The cut plan and draft, then the cleaned cut |
| **2. B-roll and pacing** | Indexes your cutaway clips, matches them to what you say, checks the rhythm | The cutaway table, with an honest coverage line |
| **3. Captions, overlays, audio** | Caption style board, workout number cards, one picture render, audio mix (optional music, ducking, -14 LUFS), measured QC | The delivery note |

**What makes it different from template editors.** It works in two axes: a *reel mode* (talking head, voiceover, music-led) and a *niche pack* (fitness, travel-vlog, grwm-aesthetic, day-in-the-life, recipe-cooking, explainer-listicle), so a travel montage is cut to the beat and a talking-head explainer is cut to the words. On top of that:

- **Measured retention architecture**: a hook, re-hooks, a payoff and a loop are planned, and `qc.mjs` checks what can be measured (time to first change, longest static stretch, motion budget) and labels what is only declared.
- **Learning from your own analytics**: `retention-curve.mjs` maps a published reel's drop-offs to the edit decisions at those times and, after three or more reels, suggests thresholds from *your* data.
- **Hook lab**: ranked cold-open lines from what was actually said, and A to D variants of the first three seconds.
- **Reference DNA**: `style-dna.mjs` turns a reference video into numbers (pace, look, loudness) and compares your export against it.
- **A director's review** before delivery that reads contact sheets and says what was measured, what was only looked at, and that sound was not heard.
- **Overlay cards, looks, sound-effect and punch-in proposals**, all restrained by a per-pack budget and all needing your approval. Runs locally, with no credits.

It is style-agnostic. Everything that differs between creators (caption look, pace, whether music or generated and 3D visuals are welcome, overlay numbers, language) lives in your own `editing-rules.md`. On a first run with no rules file, the skill interviews you and writes one.

Rules it always keeps: it never writes into `footage/`, never overwrites an export, never puts a number on screen that you did not say, and labels anything that is not real footage.

New here? See [HOW-TO-RUN.md](HOW-TO-RUN.md) for a short walkthrough.

## Install

Requirements: [Node.js](https://nodejs.org) 22 or newer and FFmpeg (Mac `brew install ffmpeg`, Windows `winget install Gyan.FFmpeg`). The scripts are plain Node with no packages to install.

The skill renders with the [HyperFrames](https://github.com/heygen-com/hyperframes) skill, so install that too:

```bash
npx skills add heygen-com/hyperframes
```

Then install this skill, using whichever way you prefer.

**Clone and load it as a plugin** (try it without installing anything)

```bash
git clone https://github.com/SiddhantOjha17/ReelEditor.git
claude --plugin-dir ./ReelEditor
```

Run that from your project folder, or point `--plugin-dir` at wherever you cloned it.

**With the skills installer**

```bash
npx skills add SiddhantOjha17/ReelEditor
```

**By hand** (works for any project)

Copy `skills/reel-edit/` into your project as `.claude/skills/reel-edit/` (or into `~/.claude/skills/reel-edit/` for every project).

## First use

1. In an empty folder run `node <skill folder>/scripts/doctor.mjs` to check FFmpeg and Node, then `node <skill folder>/scripts/init-project.mjs` to create the project. Claude does both for you when you ask it to edit.
2. Ask Claude: *"Start a new reel called gym tips."* It makes a folder for that reel and tells you where to drop things: your takes in its `footage/`, shared music and sounds in `library/`.
3. Ask Claude: *"Edit the footage into a reel using my b-roll."*

```
my-style/                      your rules, caption and card style, niche pack, what worked
library/                       shared: b-roll/ music/ sound-effects/ style-references/
one-off-reels/2026-12-15-gym-tips/
series/road-to-sub-140/        a recurring show: series.json, series-style/, brand/, episodes/
START-HERE.md                  where to drop things

(every reel or episode folder)
  footage/              your takes (never modified)
  b-roll/               cutaways for this reel
  final-videos/         finished videos only
  video-series/         the editable video
  behind-the-scenes/    plans, transcripts, previews: safe to ignore
```

**One folder per reel.** Starting another reel never touches the last one. "Start this reel over" moves the working files into `earlier-attempts/` (nothing is deleted) and keeps your footage and final videos. **Series:** *"Make a series called Road to sub 140"*, then *"next episode: first long run"*. Episodes share the series' rules, intro and outro (`add-series-bumpers.mjs`), and `series-check.mjs` compares an episode with the others in pace, look and loudness.

**Updating from an older version.** Projects made before this layout (`raw/`, `work/`, `exports/`, `studio/` in one folder) keep working. After you update the skill, Claude offers the new layout once, shows exactly what would move, and changes nothing until you say yes. It only moves files (never deletes), rolls everything back if a file is in use (close any preview or File Explorer or Finder window inside the project first), and `migrate-project.mjs --undo` puts it all back. Same on Windows and Mac.

**Your rules and style guide.** `my-style/editing-rules.md` and `my-style/styleguide.md` start from generic templates. To make them yours, ask Claude: *"Ask me questions and update my editing rules."* It asks only what you want to change, edits those values, shows you what changed, and saves once you say yes. If you add reference videos to `references/`, ask it to *"build my style guide from the references"* and it fills the style guide from what it sees in them, then suggests matching changes to your rules.

**Photos work as B-roll too.** Put JPG, PNG or WebP files in `b-roll/` next to the clips, or in `footage/` if that is where you dropped them: a photo in `footage/` is never cut or transcribed, it is just picked up as a B-roll still. They are indexed, matched by meaning and held 1.5 to 3 s with a slow zoom. iPhone HEIC photos must be exported as JPG first, and the skill tells you if it finds one.

**Sound effects.** A starter set of 55 short effects (ticks, pops, dings, hits, whooshes, risers, a camera shutter, weight clanks, a heartbeat, countdown beeps) is copied into `library/sound-effects/` when you set up a project, and you can add your own files. At the B-roll stop the agent may propose a few effects on moments you can see, such as a stat card appearing or a title landing, and adds only the ones you approve. It aims for few, not many. It cannot hear audio, so run the audition once (`index-sfx.mjs --audition`) and tell it which sounds to avoid. Switch it off with `Sound effects: none` in `editing-rules.md`. The starter files are CC0 (Kenney) or MIT; see `skills/reel-edit/assets/sfx/SOURCES.md`.

Phone and messaging-app footage is fine, but the skill will tell you when a source is low resolution (a 576 px wide clip is soft at 1080x1920) or re-compressed, and offers the original files, an upscale, or a smaller export.

## Updating

Your own files (`editing-rules.md`, `my-style/styleguide.md`, `footage/`, `b-roll/`, `final-videos/`) live in your project, not in the skill, so updating the skill never touches them.

| You installed with | Update with |
|---|---|
| `git clone` + `--plugin-dir` | `git pull` inside the cloned `ReelEditor` folder, then restart Claude Code |
| `npx skills add` | `npx skills update` (add `-y` to skip the questions), or run `npx skills add SiddhantOjha17/ReelEditor` again. Installed as `fitness-edit`? Run `npx skills update --discover` to get `reel-edit` too (details in HOW-TO-RUN.md) |
| Copied the folder by hand | Download the repo again and replace `.claude/skills/reel-edit/` with the new `skills/reel-edit/` |
| `claude plugin marketplace add` (earlier README) | That route was removed. Run `claude plugin marketplace remove reel-editor`, then use one of the options above |

New versions are listed in `.claude-plugin/plugin.json` (`version`). Your existing `editing-rules.md` keeps working after an update. New settings, such as photo B-roll, use the skill default until you add the line, or ask Claude to *"update my editing rules"*.

## Layout

```
.claude-plugin/        plugin.json
.github/workflows/     smoke tests on Windows, macOS and Linux
skills/reel-edit/
  SKILL.md             entry point: rules, precedence, the three stops
  references/          stage 1 to 3, B-roll indexing, music, onboarding, pitfalls
  scripts/             Node scripts, and scripts/test/smoke.mjs
  assets/              editing-rules.template.md, styleguide.template.md
  packs/               one folder per niche (pack.json, default rules and styleguide); see packs/README.md
  evals/evals.json     prompts for checking the skill
```

## Tests

```bash
node skills/reel-edit/scripts/test/smoke.mjs
```

It generates its own clips with FFmpeg (including a file name with spaces and parentheses, a rotated clip and a clip with no audio) and runs every script. The workflow in `.github/workflows/smoke.yml` runs it on Windows, macOS and Linux for every push. Windows is verified by that workflow, not by hand.

## What is not built yet

Stated plainly so nothing here is oversold:

- **Text behind the subject** is an opt-in add-on, not part of the Node-and-FFmpeg core: `matte-subject.mjs --setup --yes` installs Python packages and the Robust Video Matting model (GPL-3.0, downloaded from its authors, not included in this repo) into `~/.reel-edit/matting`; `build-text-behind.mjs` then builds the title. Tested on one talking-head clip (the `resnet50` model gave a clean, steady matte; the small `mobilenetv3` model failed on a pale wall). Two people, a moving camera and a busy background are untested. See `references/text-behind-subject.md`.
- **Series running numbers** (last episode's value offered for the next card) are not built; the person supplies every number.
- **Best-of-takes splicing and mining several reels from one long recording** are not built; `analyze-takes.mjs` only proposes cuts within takes.
- **Face-aware reframing** of horizontal footage is not built; `make-variants.mjs` blur-fills or centre-crops.
- **Eye-contact correction** is out of scope (only commercial tools offer it).
- **Real footage.** A synthetic 14 s project (captions, three overlay cards, punch-ins) has been through `hyperframes check`, `snapshot` and `render`, and the frames were read; no real footage and only one caption preset (`soft-lowercase`) and three card types were rendered. Render one sample per pack and look at it before relying on a look.
- **Sound is measured, never heard**, and retention numbers are hypotheses until calibrated from your own reels.

## Status

- Version 0.4.0 (work in progress on `feature/reel-edit-multi-niche`). The smoke tests pass in CI on Windows, macOS and Linux. They check the scripts, not whether Claude follows the skill on each system.
- Tested with English speech. Other languages are supported through the transcription settings, but untested.
- Mixing needs an FFmpeg recent enough for `amix normalize=0`; `doctor.mjs` tests for it directly.
