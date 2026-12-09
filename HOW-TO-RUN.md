# How to run ReelEditor

A short walkthrough from install to a finished reel.

## 1. One-time setup

1. Install **Node.js 22+** and **FFmpeg**.
   - Mac: `brew install ffmpeg`
   - Windows: `winget install Gyan.FFmpeg`, then open a new terminal
2. Install the render engine skill: `npx skills add heygen-com/hyperframes`
3. Install this skill, by one of:
   - `git clone https://github.com/SiddhantOjha17/ReelEditor.git`, then start Claude Code with `claude --plugin-dir ./ReelEditor`
   - `npx skills add SiddhantOjha17/ReelEditor`
   - copy `skills/fitness-edit/` into your project as `.claude/skills/fitness-edit/`

## 2. Set up a project

Make an empty folder, open Claude Code in it, and put your files in place:

```
raw/        your talking-head takes
b-roll/     cutaway clips
music/      optional track
```

Then ask: *"Set up this project for fitness-edit."* Claude runs the preflight check (`doctor.mjs`) and creates the folders (`init-project.mjs`). On a first run it also asks a few questions about your style (captions, pace, music, overlays) and fills in `editing-rules.md` and `docs/styleguide.md` from generic templates.

### Change your rules or style any time

`editing-rules.md` and `docs/styleguide.md` start as generic templates. To tailor them:

- *"Ask me questions and update my editing rules."* Claude asks only what you want to change, shows the edits, and saves on your yes.
- Put videos you like in `references/`, then say *"Build my style guide from the references."* Claude studies their pacing, captions, colours and overlays, writes them into `docs/styleguide.md`, and suggests matching rule changes.

## 3. Edit

Ask: *"Edit the footage in raw/ into a reel using my b-roll."*

Claude works in three stages and stops after each one. Reply with a clear **yes** to continue. A question or a comment is not approval, so it will wait.

| Stage | You review |
|---|---|
| 1. Clean A-roll | The cut plan and a draft preview, then the cleaned cut |
| 2. B-roll and pacing | The table of where each cutaway goes |
| 3. Captions, overlays, audio | The final export and the delivery note |

The result lands in `exports/` as `<name>_v1.mp4`. New versions get a new number. Nothing in `raw/` is ever changed.

## 4. Useful follow-ups

- *"Give me this without music."* Only the audio is remixed, with no re-render.
- *"Make the captions bigger on key words."* Claude re-renders as the next version.
- *"Let me hear the sound effects."* Claude builds one audition file (`work/sfx_audition.wav`, with a list of start times). Listen, then say which to avoid.
- *"No sound effects."* Or *"suggest some effects"*. At the B-roll stop Claude proposes a few; you approve each.
- *"Make a cover image."* Claude shortlists frames, you choose one, and it builds the cover. Ask for specific touches: *"add a red arrow at the number"*, *"put 'Day 1' in the corner"*, *"hook text: 'Sub 1:40?'"*.
- *"Index my b-roll folder."* Writes `b-roll/manifest.json` without creating rules.
- *"Check the last export."* Runs `qc.mjs` for loudness and rhythm checks.
- Close the session any time. Progress is saved in `work/state.json` and picked up next time.

## 5. Updating

Your own files (`editing-rules.md`, `docs/styleguide.md`, `raw/`, `b-roll/`, `exports/`) live in your project, not in the skill, so updating the skill never touches them.

| You installed with | Update with |
|---|---|
| `git clone` + `--plugin-dir` | `git pull` inside the cloned `ReelEditor` folder, then restart Claude Code |
| `npx skills add` | `npx skills update`, or run `npx skills add SiddhantOjha17/ReelEditor` again |
| Copied the folder by hand | Download the repo again and replace `.claude/skills/fitness-edit/` with the new `skills/fitness-edit/` |
| `claude plugin marketplace add` (earlier README) | That route was removed. Run `claude plugin marketplace remove reel-editor`, then use one of the options above |

New versions are listed in `.claude-plugin/plugin.json` (`version`). Your existing `editing-rules.md` keeps working after an update. New settings, such as photo B-roll, use the skill default until you add the line, or ask Claude to *"update my editing rules"*.

## 6. If something fails

- Run `node <skill folder>/scripts/doctor.mjs`. It lists what is missing and how to install it.
- Check the skill's own tests: `node skills/fitness-edit/scripts/test/smoke.mjs`
- Known traps are in `skills/fitness-edit/references/pitfalls.md`.
