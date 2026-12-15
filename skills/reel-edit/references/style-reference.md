# Style: building `my-style/styleguide.md` from reference videos (optional)

Use this when the person has videos in `library/style-references/` they like, or asks for "a look like this". A style guide describes **what was observed** in someone else's video; `editing-rules.md` and the caption style are **what this project chose**. Keep the two apart: observations never override the rules.

## Precedence (restated)

A direct instruction in chat > `editing-rules.md` > the chosen caption style > `my-style/styleguide.md` > skill defaults. When the guide and the rules disagree (a reference changes the picture every second, the rules say every 4 s), follow the rules, and say the guide's value is a reference only.

## Method

1. Make the frame folders (`node -e "require('fs').mkdirSync('my-style/style-frames/a',{recursive:true})"`).
2. For each video: `ffmpeg -i "references/NAME.mp4" -vf fps=2,scale=360:-2 -q:v 3 "my-style/style-frames/a/f_%03d.jpg"` (frame `f_N` is at `t = (N-1) x 0.5 s`). Make contact sheets with `tile` if there are many frames, and look at them plus a few full-size frames.
3. **Measure the reference** (pace, look, loudness as numbers, so the guide can say "about 6 cuts per 10 s, median shot 1.4 s" and not "fast"): `node <SKILL_DIR>/scripts/style-dna.mjs "references/NAME.mp4" --out behind-the-scenes/style/NAME.json`. It cannot see text, fonts or content; those still come from the frames. Cut detection is a cross-check, and a hand check follows:
3b. Detect cuts by hand as a second look: `ffmpeg -i "references/NAME.mp4" -vf "select='gt(scene,0.3)',showinfo" -f null -` and read the `pts_time` values.
4. Write into `my-style/styleguide.md` (it starts as the generic template from `assets/styleguide.template.md`: replace its part B with the observations, and update part A to the look this project adopts) with, per video: format, length, shape (hook, body, wrap-up); pacing (segment lengths, how often something changes); typography (role, look, weight, case); caption placement (as a percentage of frame height); colour and contrast; overlay style; transitions; audio notes (observed from streams only).
5. **State what the method cannot see**: entrance and exit animations (sampling at 0.5 s misses fades, pops and slides), exact fonts (identified by eye), and timings accurate only to about 0.5 s.
6. **Close the loop after the edit:** `node <SKILL_DIR>/scripts/style-dna.mjs final-videos/<slug>_v1.mp4 --ref references/NAME.mp4` (several references: comma-separated, the median is the target) lists every measured number against the reference with a verdict. Report the differences and say which ones are deliberate. Matching the numbers is not matching the style: what it cannot see (text, fonts, the content of the frame, how it sounds) is still a judgment.
7. End with a short "what we chose" section that points to the rules and the caption style, and says where this project deliberately differs from the references.

## Caption style as data

The caption look is built by `scripts/build-captions.mjs` from a preset or a style JSON (`font_family`, `font_weight`, `uppercase`, `size`, `hero_size`, `color`, `stroke_px`, `shadow`, `emphasis` = `block` | `color` | `none`, `accent`, `reveal` = `word` | `group`, `zones`). To capture a custom look, write it as `docs/caption-style.json` and build with `--style docs/caption-style.json`. Match fonts to ones the `hyperframes` skill can load (check its `references/captions.md`), and write the chosen style down in `my-style/styleguide.md` so the next video reuses it.
