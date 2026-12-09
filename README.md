# ReelEditor

A [Claude Code](https://claude.com/claude-code) skill that edits fitness talking-head footage (running, gym, yoga, nutrition) into a finished vertical reel. It works in three stages and stops for your approval after each one, so nothing is cut, placed or rendered behind your back. It runs the same on **Windows and Mac**.

This repository holds one skill, [`fitness-edit`](skills/fitness-edit), laid out like the other public skill repositories (`skills/<name>/SKILL.md`, a `.claude-plugin/` manifest, CI under `.github/`).

## What it does

| Stage | What happens | You approve |
|---|---|---|
| **1. Clean A-roll** | Probes the footage, transcribes, measures pauses from the audio, plans the cuts, renders a small draft you can listen to, then cuts | The cut plan and draft, then the cleaned cut |
| **2. B-roll and pacing** | Indexes your cutaway clips, matches them to what you say, checks the rhythm | The cutaway table, with an honest coverage line |
| **3. Captions, overlays, audio** | Caption style board, workout number cards, one picture render, audio mix (optional music, ducking, -14 LUFS), measured QC | The delivery note |

It is style-agnostic. Everything that differs between creators (caption look, pace, whether music or generated and 3D visuals are welcome, overlay numbers, language) lives in your own `editing-rules.md`. On a first run with no rules file, the skill interviews you and writes one.

Rules it always keeps: it never writes into `raw/`, never overwrites an export, never puts a number on screen that you did not say, and labels anything that is not real footage.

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

Copy `skills/fitness-edit/` into your project as `.claude/skills/fitness-edit/` (or into `~/.claude/skills/fitness-edit/` for every project).

## First use

1. In an empty project folder run `node <skill folder>/scripts/doctor.mjs` to check FFmpeg and Node, then `node <skill folder>/scripts/init-project.mjs` to create the folders. Claude does both for you when you ask it to edit.
2. Put your takes in `raw/`, cutaway clips in `b-roll/`, and an optional track in `music/`.
3. Ask Claude: *"Edit the footage in raw/ into a reel using my b-roll."*

```
raw/          your takes (never modified)
b-roll/       cutaway clips and their index
music/        optional music
sfx/          optional sound effects
exports/      finished videos only
work/         everything intermediate
editing-rules.md   your rules (written for you on first run)
```

**Your rules and style guide.** `editing-rules.md` and `docs/styleguide.md` start from generic templates. To make them yours, ask Claude: *"Ask me questions and update my editing rules."* It asks only what you want to change, edits those values, shows you what changed, and saves once you say yes. If you add reference videos to `references/`, ask it to *"build my style guide from the references"* and it fills the style guide from what it sees in them, then suggests matching changes to your rules.

**Photos work as B-roll too.** Put JPG, PNG or WebP files in `b-roll/` next to the clips, or in `raw/` if that is where you dropped them: a photo in `raw/` is never cut or transcribed, it is just picked up as a B-roll still. They are indexed, matched by meaning and held 1.5 to 3 s with a slow zoom. iPhone HEIC photos must be exported as JPG first, and the skill tells you if it finds one.

**Sound effects.** A starter set of 42 short effects (ticks, pops, dings, hits, whooshes, risers, a camera shutter, weight clanks, a heartbeat, countdown beeps) is copied into `sfx/` when you set up a project, and you can add your own files. At the B-roll stop the agent may propose a few effects on moments you can see, such as a stat card appearing or a title landing, and adds only the ones you approve. It aims for few, not many. It cannot hear audio, so run the audition once (`index-sfx.mjs --audition`) and tell it which sounds to avoid. Switch it off with `Sound effects: none` in `editing-rules.md`. The starter files are CC0 (Kenney) or MIT; see `skills/fitness-edit/assets/sfx/SOURCES.md`.

**Cover images.** After a video is delivered, the agent can offer a cover (thumbnail). It shortlists sharp frames from your clean A-roll, you pick one, and it adds only editing elements on top: a zoom and colour grade, a dark gradient, 2 to 4 words in your caption style, and simple shapes such as an arrow, circle, badge or bar (ask for the ones you want). No AI imagery, no cut-outs. The words must come from the video, its title, or you, and a number only if it was said. You get a 1080x1920 JPG for Instagram, checked against the profile grid's crop, and a preview sheet showing the grid crops and the tiny size. A 16:9 version for YouTube is made only if you ask. Switch it off with `Thumbnail: never`.

Phone and messaging-app footage is fine, but the skill will tell you when a source is low resolution (a 576 px wide clip is soft at 1080x1920) or re-compressed, and offers the original files, an upscale, or a smaller export.

## Updating

Your own files (`editing-rules.md`, `docs/styleguide.md`, `raw/`, `b-roll/`, `exports/`) live in your project, not in the skill, so updating the skill never touches them.

| You installed with | Update with |
|---|---|
| `git clone` + `--plugin-dir` | `git pull` inside the cloned `ReelEditor` folder, then restart Claude Code |
| `npx skills add` | `npx skills update`, or run `npx skills add SiddhantOjha17/ReelEditor` again |
| Copied the folder by hand | Download the repo again and replace `.claude/skills/fitness-edit/` with the new `skills/fitness-edit/` |
| `claude plugin marketplace add` (earlier README) | That route was removed. Run `claude plugin marketplace remove reel-editor`, then use one of the options above |

New versions are listed in `.claude-plugin/plugin.json` (`version`). Your existing `editing-rules.md` keeps working after an update. New settings, such as photo B-roll, use the skill default until you add the line, or ask Claude to *"update my editing rules"*.

## Layout

```
.claude-plugin/        plugin.json
.github/workflows/     smoke tests on Windows, macOS and Linux
skills/fitness-edit/
  SKILL.md             entry point: rules, precedence, the three stops
  references/          stage 1 to 3, B-roll indexing, music, onboarding, pitfalls
  scripts/             Node scripts, and scripts/test/smoke.mjs
  assets/              editing-rules.template.md, styleguide.template.md
  evals/evals.json     prompts for checking the skill
```

## Tests

```bash
node skills/fitness-edit/scripts/test/smoke.mjs
```

It generates its own clips with FFmpeg (including a file name with spaces and parentheses, a rotated clip and a clip with no audio) and runs every script. The workflow in `.github/workflows/smoke.yml` runs it on Windows, macOS and Linux for every push. Windows is verified by that workflow, not by hand.

## Status

- Version 0.4.0. The smoke tests pass in CI on Windows, macOS and Linux. They check the scripts, not whether Claude follows the skill on each system.
- Tested with English speech. Other languages are supported through the transcription settings, but untested.
- Mixing needs an FFmpeg recent enough for `amix normalize=0`; `doctor.mjs` tests for it directly.
- Licensed under the MIT License (see `LICENSE`).
