# B-roll indexing (builds `b-roll/manifest.json`)

Run before Stage 2, and whenever `b-roll/` changes. If `b-roll/` is empty, say so and continue: Stage 2 then uses only what the visuals policy allows (see `stage2.md`).

`b-roll/` may hold videos (mp4, mov, m4v, webm, mkv, avi) and photos (jpg, png, webp). Photos are indexed with the same steps. **Photos in `footage/` count too** (the person may drop pictures in either folder): add `--photos-from raw` to `analyze-broll.mjs` and `extract-frames.mjs` so they are indexed with `b-roll/`'s clips, and give them their real path (`footage/NAME.jpg`) in `filename`. Never move, copy into, or write inside `footage/`. A HEIC/HEIF photo (iPhone default) is reported as `unreadable`: ask the person to export it as JPG, and do not skip it silently.

1. **Probe:** `node <SKILL_DIR>/scripts/probe-media.mjs b-roll`. Phone clips are often stored landscape with a rotation tag; the script reports the displayed shape, and warns about low resolution and re-compressed exports.
2. **Quality scan:** `node <SKILL_DIR>/scripts/analyze-broll.mjs b-roll --out behind-the-scenes/stage2/broll_quality.json` (plus `--photos-from raw` when `footage/` has photos). For each clip it reports sharpness, camera shake (jerk), `soft` and `shaky` flags relative to the other clips, and up to three `best_windows` (the steadiest, sharpest 2.5 s stretches). This measures image quality only; it does not know what the clip shows. A photo (`kind: image`) gets sharpness and a `soft` flag against the other photos, and no windows.
3. **Look:** `node <SKILL_DIR>/scripts/extract-frames.mjs b-roll --out behind-the-scenes/broll-frames` (plus `--photos-from raw`) writes two frames per clip (25% and 65%), or one preview per photo,, plus, for clips longer than 6 s, a one-frame-per-second contact sheet (cell k is at t = k seconds). Open every frame and sheet. Describe what you see, not what the filename suggests. Two frames can miss a change of angle or subject: use the sheet.
4. **Write `b-roll/manifest.json`**, an array with one object per clip:
   - `filename`, `duration_s`, `width_px`, `orientation` (`"v"` or `"h"`)
   - `shot_type`: camera angle and distance, and any change of angle
   - `action_desc`: what happens, who, where, lighting, anything notable
   - `tags`: lowercase, hyphenated, consistent (activity, camera, setting, light, clothing)
   - `usable_windows`: `[{ "start": 3.2, "end": 5.7, "note": "steady, sharp" }]` from step 2, adjusted by what you saw
   - `quality`: `"ok"`, `"soft"` or `"shaky"`, with a short note
   - for a photo: `"kind": "image"`, no `duration_s` and no `usable_windows`; in `shot_type` say what it frames and whether the subject sits in the centre (a landscape photo is cropped to portrait)
5. **Clean up:** `node <SKILL_DIR>/scripts/extract-frames.mjs --clean --out behind-the-scenes/broll-frames` (it only deletes folders inside `behind-the-scenes/`). Confirm the manifest parses as JSON.
6. **Say what the descriptions cannot know:** moments between the sampled frames, and anything the scan cannot judge.

When matching in Stage 2, note literally which beats the library cannot illustrate and match by loose meaning instead of faking it. `usable_windows` never override the rules' trim: start at the later of the window start and [1.0 s].
