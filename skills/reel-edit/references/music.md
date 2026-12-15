# Music: policy, fit check, mixing, loudness

Music is **optional and never blocking**. Read `Policy:` in `editing-rules.md`:

- `none`: skip this page except the loudness section.
- `use {{music}} if present`: if the library's `music/` has a track, run the fit check below; if it is empty, say so and continue without.
- `ask each time`: ask once, with the options, before Stage 2.

Mention once, briefly, that popular songs may be muted or flagged by Reels, TikTok and Shorts, and that exporting clean (voice and captions) and adding platform-native audio in the app is a common alternative. The skill can write both versions at once (`--also-no-music`).

## 1. Fit check (before the beat is used for anything)

A steady beat does not mean the track suits the video: one real run dropped its music after the cuts were built around it. So check fit **before** snapping cuts, and let the person hear it.

1. `node <SKILL_DIR>/scripts/beat-grid.mjs "<library>/music/NAME.mp3" --film-length <film seconds> --out behind-the-scenes/stage1/music_grid.json` (the film length is the cleaned A-roll's duration). It fits a constant-tempo grid at every possible in-point and reports `usable_in_points`: ranges where one grid beats random phase and drifts by at most 60 ms. If `reliable` is false, **do not beat-snap**: cut on the words. The track can still be a bed if it sounds right.
2. Make two or three **short audition mixes** (15 s of the cleaned voice over each candidate in-point), audio only:
   `node <SKILL_DIR>/scripts/mix-audio.mjs - behind-the-scenes/stage1/audition_1.m4a --voice behind-the-scenes/stage1/aroll_clean.mp4 --music "<library>/music/NAME.mp3" --music-start <s> --excerpt-start 5 --excerpt-duration 15`
   (`-` stands for "no picture"; a `.m4a`, `.mp3` or `.wav` output is audio only.) Tell the person the file paths, say what you looked at (tempo versus how fast the cuts are, energy against the voice), and let them pick one or none. State plainly when no section fits.
3. Choose the in-point: a grid beat inside `usable_in_points`, ideally on a section boundary. For the chosen range run `beat-grid.mjs ... --from <s> --to <s> --skip <s>` to get `grid.skip_file_seconds` (use it as `--music-start`), the drift, and the beats in film time. State that the downbeat is assumed, and that half or double tempo cannot be told apart.
4. Save the result in `behind-the-scenes/stage1/music_grid.json`.

## 2. Mixing

`mix-audio.mjs` does the whole audio step in one deterministic pass and copies the picture untouched:

- Voice chain: high-pass at 70 Hz, light compression, optional `--denoise`. Phone-mic voice is often about -27 LUFS with peaks near -5 dBFS and needs about +12 dB; compression comes first so the normaliser does not have to limit hard. Do not push the voice gain inside the composition: the composition's audio is ignored.
- **Ducking is real**: the music is held at [-22 dB] while the voice is speaking and rises to [-17 dB] in pauses and B-roll-only stretches, following the measured speech activity (60 ms attack, 400 ms release, 250 ms hold). For a flat bed set `--swell-db` equal to `--music-db`. The music should be audible as a bed, not hidden.
- Fades: 0.3 s in, 1.5 s out. End on a beat or bar line when the grid is reliable.
- The music is not compressed. Mix, then normalise the whole file once.
- `--music-start` is the in-point in the music file; add `--loop` if the track is shorter than the film.
- Sound effects: see `sfx.md`. Proposed at stop 3, added with `mix-audio.mjs --sfx`, one lane, each effect tied to something visible, peak one frame after the picture, under the voice.

## 3. Loudness

- Target [-14 LUFS] integrated (accepted -14.8 to -13.7), true peak at or below [-1.4 dBFS]. `mix-audio.mjs` and `qc.mjs` both print the measured numbers.
- These were **measured, not heard**: say so in the delivery note. The audition mixes are the one place the person actually listens before the final.
