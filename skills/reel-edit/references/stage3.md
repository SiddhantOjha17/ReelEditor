# Stage 3: captions, overlays, audio, render

Values in `[brackets]` come from `editing-rules.md`.

## 1. Captions and the style board

1. Write `behind-the-scenes/stage3/captions_spec.json` (format in the header of `scripts/build-captions.mjs`): the cleaned words file, the film length, hand-written chunks (a group ends at a sentence end, a pause of 150 ms or more, or [4] words; phrases must read naturally; `*key words*` get emphasis, rarely; a leading `!` makes a hero line), zones by film time, and display replacements so spoken numbers read as digits (`["\\b140\\b", "1:40"]`).
2. **Placement.** Look at where the face, chin, mic and hands sit in every framing before choosing a zone. On a 1080x1920 talking head the shirt area below the chin is often around y 1250 to 1440. Over B-roll put captions above the subject's head (about y 570 to 760) unless the shot is a face close-up. The `check` text-over-face notice must not fire. A platform bottom safe-zone warning may be kept on purpose only when the only fix would cover the mouth: record it.
3. **Style board (before the render).** If the style is not settled in the rules, or the person asked to see options, build the captions three ways, mount each in turn, `snapshot` the same frame, and show the three stills side by side:
   - `node <SKILL_DIR>/scripts/build-captions.mjs behind-the-scenes/stage3/captions_spec.json video-series/compositions/captions.html --preset clean` (then `bold-block`, `minimal-shadow`, or `--style docs/caption-style.json`). Other presets for other kinds of reel: `lowercase-serif` (editorial, group fade), `soft-lowercase` (rounded, friendly), `karaoke-word` (the whole line shows and the spoken word lights up), `lyric-sync` (mid-frame lowercase, for music or voiceover). They use only fonts HyperFrames bundles; a handwriting font is not bundled, so it needs its own font file and `@font-face`
   - `npx hyperframes snapshot --at <t> ` after each build.
   Ask which. This is cheap; a full render per style is not. In `express` mode use the style from the rules.
**Safe area.** `hyperframes check` warns (`outside_safe_zone`) for text outside what TikTok, Reels and Shorts all leave clear on 1080x1920: y 288 to 1248, x 120 to 888, narrowing to 780 on the right below y 840 (TikTok's action rail). The four newer caption presets put their `low` zone at y 1030 to 1220 for that reason (the three older presets keep their 1250 to 1440 zone: keep that warning on purpose or move the zone, and say which). Text is centred at 540, so below y 840 a line wider than about 480 px crosses the 780 limit: `karaoke-word` is capped at 440 px for this; for a long line, shorten the chunk or lower `max_words`. Overlay anchors already stay inside the band (a card on the `low` row ends by y 1248).
4. Mount the file as one captions host (`data-track-kind="captions"`), as the `hyperframes` skill's `references/captions.md` describes.

## 2. Workout overlays (HUD cards)

Only where the speaker says a number that is in the rules' trigger list ([distance, pace, heart rate, sets x reps, weight, calories, target time]). One graphics host, a top corner, 1.5 to 2.6 s each, text at least 28 px. Do not add a card whose number only repeats the caption. Never invent a number.

Build the cards from a spec with `build-overlays.mjs` (12 card types, 4 themes, a check of each number against what is said): `overlays.md`. A pack other than fitness replaces this trigger list with its own `card_triggers` and `card_types`.

## 2b. Other shapes (optional)

For a feed post or YouTube, `node <SKILL_DIR>/scripts/make-variants.mjs final-videos/<slug>_v1.mp4 --formats 4:5,1:1,16:9` makes the other shapes from the finished export (blur-fill keeps the whole frame; `--mode crop` fills it and cuts the edges, and the script says how much). For captions at full size, re-render the composition at the new size instead.

## 3. Render the picture once

- Draft while iterating: `npx hyperframes render -q draft -f 30 -o behind-the-scenes/stage3/render_draft.mp4` (add `--start` and `--end` to render a stretch).
- Final picture: `npx hyperframes render -q delivery -f 30 --max-bitrate 10M -o behind-the-scenes/stage3/render_raw.mp4`. Without the cap a 30 s reel with film grain came out at 157 MB (the mix step copies the picture untouched); with it, 36 MB, SSIM 0.974 against the uncapped render on that test clip. Measured on synthetic grainy video only: check a frame of your own export if fine texture matters. Its audio is ignored: the sound is mixed separately, so changing or dropping the music never needs another render.
- Before rendering: `npx hyperframes check --json` (fix every error, weigh every warning), `snapshot --at` on several captions and every card, read them, and check one frame sequence across a caption group to confirm the reveal timing.

## 4. Audio

Follow `music.md`. In short:

`node <SKILL_DIR>/scripts/mix-audio.mjs behind-the-scenes/stage3/render_raw.mp4 final-videos/<slug>_v<N>.mp4 --voice behind-the-scenes/stage1/aroll_clean.mp4 [--sfx behind-the-scenes/stage3/sfx_plan.json] [--music "music/NAME.mp3" --music-start <s> --also-no-music final-videos/<slug>_v<N>_no-music.mp4]`

With music, writing the no-music variant too is nearly free: say so and offer both. Without music, omit `--music`.

## 5. Check the export

`node <SKILL_DIR>/scripts/qc.mjs final-videos/<slug>_v<N>.mp4 --plan behind-the-scenes/stage2/broll_plan.json --timeline behind-the-scenes/stage1/aroll_clean.timeline.json --words behind-the-scenes/stage1/aroll_clean.words.json` (add the rule values that differ from the defaults: `--width --height --fps --lufs --max-gap`). It measures resolution, frame rate, A/V length, black frames, frozen picture, silence, loudness, true peak, the longest gap between visual changes, cutaway lengths, and how close each cut-in is to a word onset. Fix every FAIL; report every WARN. Then make a contact sheet of frames from the final file and look at it.

## 6. Record and deliver

- Write `final-videos/<slug>_v<N>.review.md`: creative calls, what was measured versus only looked at, weakest shot, warnings kept on purpose. Add a line to `CHANGELOG.md` in the project root. Say plainly that the sound was **measured, not heard**.
- Optional extras if useful: a cover frame (`snapshot` of the strongest moment), an `.srt` sidecar (`npx hyperframes transcribe` supports `--to srt`), and two or three caption-and-hashtag suggestions.
- Deliver as in `SKILL.md` ("Delivery note"). Mention that editing continues in the preview link or the HyperFrames desktop app.

## Revisions after delivery ("without music", "different caption style")

Keep earlier exports. Save the earlier sources under `behind-the-scenes/stage3/v<N>/` before regenerating (copy `captions_spec.json`, the caption and HUD compositions, `index.html`). Change only what was asked. A change to music or loudness needs only `mix-audio.mjs`; a caption change needs a render; export a new version number either way.

## Glossary and punch-ins (optional)

- **Glossary.** Names, brands and jargon the transcriber gets wrong are fixed on screen with a standing list: `my-style/glossary.json` = `{ "words": { "vo2": "VO2" }, "replace": [["\\bzone two\\b", "Zone 2"]] }`, applied with `build-captions.mjs ... --glossary docs/glossary.json` (or `"glossary": "docs/glossary.json"` in the spec). It changes only what is drawn, never the timing or the words file. Add an entry whenever the person corrects a word, so it stays fixed in every later reel.
- **Punch-ins.** `node <SKILL_DIR>/scripts/plan-punchins.mjs --spec behind-the-scenes/stage3/captions_spec.json [--plan behind-the-scenes/stage2/broll_plan.json] [--timeline ...]` puts a slow push (default 106%, at most 110%) on the words the captions already star, one per run of starred words, at most two per 10 s and 3.5 s apart, never over a cutaway or within 0.5 s of a cut. It writes `behind-the-scenes/stage2/punchins.json` (copy `effects` into `retention_plan.json` so the motion budget counts them) and `punchins.gsap.js` for the A-roll wrapper div (not the timed video; see the script header). Show the list to the person like any other proposal. Not a substitute for judgment: if a word does not deserve a push, drop it.
