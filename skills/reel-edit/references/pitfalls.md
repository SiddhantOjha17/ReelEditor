# Pitfalls from real runs

- **Word times.** Whisper word times can be a second off. Cut from Parakeet (or another aligned engine) and confirm against the measured audio (`analyze-takes.mjs`). Parakeet is English-focused.
- **Parakeet word times can be 0.2 to 0.4 s early or late** at the start of a phrase, especially after a pause or a breath. Never cut from word times alone: check each cut with `analyze-takes.mjs --levels A-B` (the level around that moment) and place it in a quiet frame.
- **ASR drops or invents words** (a lost "Welcome", a stray "where"). Compare engines before captioning. Whisper also invents "Thank you." over silence.
- **Transcript files.** The CLI writes `transcript.json` beside the input. Leaving it in `footage/` pollutes the raw folder: move it to `behind-the-scenes/stage1/` after every run.
- **Phone footage.** Check rotation: a 1024x576 file with a -90 rotation tag is a 576x1024 portrait clip (`probe-media.mjs` reports the displayed size). Raw clips may be low resolution, and messaging-app exports are re-compressed: warn that a 1080x1920 export is an upscale, and that punch-ins soften it further.
- **Variable frame rate** (common on phones): `cut-aroll.mjs` converts to constant frame rate; do not mix VFR clips into the composition directly.
- **Camera ramp-up.** The first seconds of a B-roll clip are often shaky: start inside the clip (`usable_windows`, and at least the rules' trim). Selfie or handheld B-roll can be soft: flag it.
- **Beat grids lie.** A low-confidence or drifting beat grid makes snapped cuts land off the music. Only snap inside `usable_in_points` from `beat-grid.mjs`, and let speech timing win. A real run snapped to a 0.16-confidence grid, pushed one cut-in 0.127 s past its trigger word, then dropped the music anyway.
- **A track can have a steady beat and still not suit the video.** Audition it by ear before building around it.
- **Caption height.** A fixed "safe" height can land on the chin, mic or hand. Check the framing of each take. Over B-roll, move captions above the subject.
- **Text fitting.** A fit-text helper may cap font size at its default base: pass the base size you want (`build-captions.mjs` does).
- **Rule-bending must be said out loud.** When a cut or overlay stretches a rule (a cut-in 0.13 s after the trigger word), say so in the stop report. `qc.mjs` lists these.
- **Re-rendering for audio.** Mixing audio inside the composition means every music change re-renders the picture. Render the picture once and use `mix-audio.mjs`.
- **Style churn.** Showing the caption style only after a full render costs a render per change. Use the style board (`stage3.md`).
- **Generations of lossy audio.** Mix from `aroll_clean.mp4` (the Stage 1 file), not from the rendered file's audio.
- **Never** delete or modify the person's raw files or earlier exports. Never write into `footage/`.
- **Windows.** Use `npx` through the scripts' helper (Windows needs `npx.cmd`), quote every media path, keep filter graphs in files, never put a drive-letter path inside an FFmpeg filter, and expect CRLF in files edited on Windows (the scripts tolerate it).
