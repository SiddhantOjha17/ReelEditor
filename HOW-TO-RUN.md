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
   - copy `skills/reel-edit/` into your project as `.claude/skills/reel-edit/`

## 2. Set up a project

Make an empty folder and open Claude Code in it. Ask: *"Set up this project for reel-edit."* Claude runs the preflight check (`doctor.mjs`) and creates the project (`init-project.mjs`): `my-style/` (your rules and style), `library/` (shared b-roll, music, sound effects) and folders for your reels and series. Then ask: *"Start a new reel called <name>."* It makes that reel's folder and tells you where to put your takes (`footage/`), and any cutaways just for it (`b-roll/`). On a first run it also asks a few questions about your style (captions, pace, music, overlays) and fills in `editing-rules.md` and `my-style/styleguide.md` from generic templates.

### Change your rules or style any time

`my-style/editing-rules.md` and `my-style/styleguide.md` start as generic templates. To tailor them:

- *"Ask me questions and update my editing rules."* Claude asks only what you want to change, shows the edits, and saves on your yes.
- Put videos you like in `library/style-references/`, then say *"Build my style guide from the references."* Claude studies their pacing, captions, colours and overlays, writes them into `my-style/styleguide.md`, and suggests matching rule changes.

## 3. Edit

Ask: *"Edit the footage in footage/ into a reel using my b-roll."*

Claude works in three stages and stops after each one. Reply with a clear **yes** to continue. A question or a comment is not approval, so it will wait.

| Stage | You review |
|---|---|
| 1. Clean A-roll | The cut plan and a draft preview, then the cleaned cut |
| 2. B-roll and pacing | The table of where each cutaway goes |
| 3. Captions, overlays, audio | The final export and the delivery note |

The result lands in `final-videos/` as `<name>_v1.mp4`. New versions get a new number. Nothing in `footage/` is ever changed.

## 4. Useful follow-ups

- *"Give me this without music."* Only the audio is remixed, with no re-render.
- *"Make the captions bigger on key words."* Claude re-renders as the next version.
- *"Let me hear the sound effects."* Claude builds one audition file (`behind-the-scenes/sfx_audition.wav`, with a list of start times). Listen, then say which to avoid.
- *"No sound effects."* Or *"suggest some effects"*. At the B-roll stop Claude proposes a few; you approve each.
- *"Index my b-roll folder."* Writes `b-roll/manifest.json` without creating rules.
- *"Check the last export."* Runs `qc.mjs` for loudness and rhythm checks.
- Close the session any time. Progress is saved in `behind-the-scenes/state.json` and picked up next time.

## 5. Updating

Your own files (`my-style/`, `library/`, your reels' `footage/`, `b-roll/` and `final-videos/`) live in your project, not in the skill, so updating the skill never touches them.

| You installed with | Update with |
|---|---|
| `git clone` + `--plugin-dir` | `git pull` inside the cloned `ReelEditor` folder, then restart Claude Code |
| `npx skills add` | `npx skills update` (add `-y` to skip the questions), then restart Claude Code. Or run `npx skills add SiddhantOjha17/ReelEditor` again |
| Copied the folder by hand | Download the repo again and replace `.claude/skills/reel-edit/` with the new `skills/reel-edit/` |
| `claude plugin marketplace add` (earlier README) | That route was removed. Run `claude plugin marketplace remove reel-editor`, then use one of the options above |

**Installed it as `fitness-edit` (the old name)?** The skill is now called `reel-edit`, and `fitness-edit` stays only as a small pointer to it. Run `npx skills update --discover` to also install `reel-edit`, or `npx skills add SiddhantOjha17/ReelEditor` again and pick `reel-edit`. Once `reel-edit` works for you, remove the old one with `npx skills remove fitness-edit`. Two copies side by side can both answer to your request, and the old one does not know the new folders.

**Check it worked.** `npx skills list` shows `reel-edit`. In Claude Code, ask *"Run the reel-edit preflight check."* If it prints a layout line, the new version is the one running.

**If the update changes the folder layout,** Claude tells you the next time you use the project: it explains what the new folders are, shows exactly what would move, and asks. Nothing moves until you say yes; you can say *not now* (it asks again next session) or *never*. Close any video preview, the HyperFrames studio and any File Explorer or Finder window inside the project first: Windows will not move files that are open, and if one is, nothing is changed. After it runs, `node <skill folder>/scripts/migrate-project.mjs --undo` puts every folder back. It works the same on Windows and Mac.

New versions are listed in `.claude-plugin/plugin.json` (`version`). Your existing rules keep working after an update. New settings, such as photo B-roll, use the skill default until you add the line, or ask Claude to *"update my editing rules"*.

## 6. If something fails

- Run `node <skill folder>/scripts/doctor.mjs` (or ask Claude: *"Run the reel-edit preflight check."*). It lists what is missing and how to install it.
- Check the skill's own tests: `node skills/reel-edit/scripts/test/smoke.mjs`
- Known traps are in `skills/reel-edit/references/pitfalls.md`.
