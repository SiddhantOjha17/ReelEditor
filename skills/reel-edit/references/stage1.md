# Stage 1: clean A-roll (stop 1 before cutting; stop 2 before Stage 2)

Run everything from the project root, one command per call, with relative paths. Values in `[brackets]` come from `editing-rules.md` (defaults in the template).

1. **Read** `editing-rules.md`, `my-style/styleguide.md` if present, `b-roll/manifest.json` if present. Run `node <SKILL_DIR>/scripts/doctor.mjs` once per session.
   **Photos in `footage/`** are allowed. A photo is not a take: it has no speech, so it is never cut or transcribed. `probe-media.mjs` lists it as `kind: image` and `analyze-takes.mjs` skips it with a note. Tell the person which photos you found and that they will be used as B-roll stills in Stage 2 (see `broll-indexing.md`, `--photos-from raw`). If `footage/` holds only photos and no video, there is nothing to clean: say so and go to Stage 2 only if there is another video to speak over.
2. **Probe the footage:** `node <SKILL_DIR>/scripts/probe-media.mjs raw`. Tell the person any `quality.warnings` in plain words (a low-resolution source will look soft at 1080x1920; a messaging-app export is re-compressed and the original is better if they have it; variable frame rate is converted automatically). Never block on these. Offer `--upscale` for the cut (lanczos plus a mild sharpen) and a lower export size if the source is small.
3. **Transcribe** every raw take with word timestamps.
   - English: `npx hyperframes models install parakeet` once, then `npx hyperframes transcribe "footage/NAME.mp4" --engine parakeet --json`.
   - Other languages: Parakeet is English-focused, and the default Whisper model translates to English. Use the model and language flags the `hyperframes` skill's `references/captions.md` gives (for example `--model small --language <code>`), and say which engine you used.
   - The CLI writes `transcript.json` beside the input: move it into `behind-the-scenes/stage1/` after every run (name it `<take>.words.json`). Never leave files in `footage/`.
   - Whisper smears word times by up to a second at pauses: do not cut from it. Use it only as a second opinion on the words.
4. **Measure the audio:** `node <SKILL_DIR>/scripts/analyze-takes.mjs raw --words behind-the-scenes/stage1 --out behind-the-scenes/stage1/takes.json`. It reports speech regions from a 10 ms level envelope, pauses with cut points that already sit in quiet frames, filler words and repeated lines across takes. Use its numbers instead of writing a throwaway envelope script. Flags: `--min-pause` and `--pad` if the rules differ from the defaults. To check one cut point by eye, `--levels A-B` prints the level between A and B seconds of a take (`node <SKILL_DIR>/scripts/analyze-takes.mjs "footage/NAME.mp4" --levels 14.3-16.2`) instead of writing a throwaway script.
5. **Decide the cuts** (this is your judgement, the script only proposes):
   - Cut every pause longer than [0.2 s], false starts, stumbles, trailing half-sentences, filler words, and repeated takes (choose one take per beat and say which, with the alternative).
   - Leave natural pauses of [0.2 s] or less. Merge fragments shorter than 0.5 s into a neighbour.
   - Cross-check the transcript with a second engine for dropped or invented words, and correct mishearings in the plan (numbers, names, units).
   - A dip inside a word or a trailing breath is not a pause: read each candidate against the words.
6. **Write the plan:** `behind-the-scenes/stage1/segments.json` (`[{ "file": "footage/x.mp4", "start": 1.22, "end": 5.58 }]`, play order) and `behind-the-scenes/stage1/cut-plan.md` (a table of segments: source, in, out, duration, line; what was removed and why; open choices such as which take, keep or cut a closing line, pause length; footage notes such as resolution, framing changes between takes, a hand or mic near the mouth).
7. **Draft preview for stop 1:** `node <SKILL_DIR>/scripts/cut-aroll.mjs behind-the-scenes/stage1/segments.json behind-the-scenes/stage1/aroll_draft.mp4 --draft` renders a small, fast 540-wide cut in seconds. The person can **listen** to the pauses and the jump cuts before approving. Tell them the file path. It is a preview, not the edit.
8. **Stop 1: show the plan and the draft.** Ask for a clear yes.
9. **On approval:** `node <SKILL_DIR>/scripts/cut-aroll.mjs behind-the-scenes/stage1/segments.json behind-the-scenes/stage1/aroll_clean.mp4` (add `--upscale` or `--size WxH` if agreed). Every in and out is snapped to a whole frame, so audio and video stay the same length. It also writes `behind-the-scenes/stage1/aroll_clean.timeline.json` with each segment's output start time.
10. **Re-transcribe the cleaned file** (same engine), fix mishearings, save `behind-the-scenes/stage1/aroll_clean.words.json` (`[{ "text", "start", "end" }]`). Everything after this locks to this file's timing.
11. **Music:** follow `music.md` only if the rules allow music. Decide whether there is music before you build the plan around its beat.
12. **Stop 2: report** the cleaned cut (duration, joins, transcript, corrections) and the music finding, propose the Stage 2 approach, and ask whether to proceed.

Record progress in `behind-the-scenes/state.json` (see `SKILL.md`) after stops 1 and 2.
