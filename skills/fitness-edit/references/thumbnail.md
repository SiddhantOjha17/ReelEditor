# Thumbnail (cover): optional, offered after delivery

A cover is a real frame of the person with a few **editing elements** on top: a graded and zoomed frame, a dark gradient behind the text, 2 to 4 words, and simple shapes (arrow, circle, badge, bar). Nothing is generated and nothing is invented: no AI imagery, no cut-outs, no faked results. Instagram is the main target.

## When to offer it

Read `Thumbnail:` in `editing-rules.md`: `ask` (default) | `always` | `never`. After the delivery note, if it is `ask`, ask once: *"Want a cover image for this one?"* If `never`, say nothing. A person can also ask for one at any time, and can ask for specific elements ("a red arrow at the number", "put 'Day 1' in the corner").

## Where it goes

- **Instagram Reels:** accepts a frame or an uploaded image. Make a 1080x1920 master. The profile grid shows a centre crop (3:4 per most sources; some say 1:1 or 4:5), so everything important sits in the central 1080x1350 and the text above y 1248.
- **YouTube Shorts and TikTok:** custom uploads are not reliably available (sources conflict). Still give the person the exact time of the chosen frame so they can pick it in the app.
- **YouTube long-form (16:9)** only if the rules say 16:9: 1280x720, JPG or PNG, under 2 MB. For a vertical film, make the 16:9 version only when asked: the portrait frame sits sharp over a blurred copy of itself.

## Steps

1. **Pick candidates** from the CLEAN A-roll, never the finished export (it has captions and cards burned in):
   `node <SKILL_DIR>/scripts/pick-frames.mjs work/stage1/aroll_clean.mp4 --out work/thumb/cands`
   It scores sharpness, steadiness and exposure only. **It cannot see faces.** Open `work/thumb/cands/sheet.jpg` (cell k = candidate k) and choose 2 or 3: eyes open, clear face, a natural expression, no hand or mic over the mouth, nothing mid-blink. Tell the person you looked, not measured. If the source is soft (`warnings`), say so: a cover is a big upscale of a small clip.
2. **Decide the hook.** 2 to 4 words that are **said in the video**, are its title, or **given by the person**. Never a promise the video does not keep, never a number the speaker did not say. Set `source` accordingly. A different hook than the first caption works better than repeating it.
3. **Write a spec** (`work/thumb/spec_v1.json`, fields in the header of `build-thumbnail.mjs`) and build it in the video's own look: `--preset` from the rules' caption style, or `--style docs/caption-style.json`. Pass `--words work/stage1/aroll_clean.words.final.json` so the said-words check runs. A digit needs `"numbers_confirmed": true` after you checked the transcript.
   `node <SKILL_DIR>/scripts/build-thumbnail.mjs work/thumb/spec_v1.json --project work/thumb/project --preset bold-block --words work/stage1/aroll_clean.words.final.json`
4. **Render it** (scaffold the project once: `npx hyperframes init work/thumb/project --example blank --resolution portrait --non-interactive --skip-skills --skip-transcribe`, then run the build, which replaces its `index.html`):
   - `npx hyperframes check --json` in `work/thumb/project`: fix errors (text overflow); `outside_safe_zone` and `line_unread` warnings do not matter for a still.
   - `npx hyperframes snapshot --at 0.1 --no-end -o ../snap_v1` in `work/thumb/project` writes `frame-00-at-0.1s.png`. `snapshot` clears its output folder, so use one folder per variant.
   - Build again with `--plain` and snapshot to `../plain_v1`: the same cover without text and shapes, for the checker.
5. **Fix the framing by looking.** In a selfie frame the face fills the middle, so the text lands on the mouth. Lift the face: `"focus": "50% 0%", "zoom": 1.25, "offset": [0, -480]` puts the eyes at about a third of the height with room under the chin. Raise `zoom` if an empty strip appears at an edge. Use `"position": "top"` if the lower half is busy.
6. **Make 2 or 3 variants** (a different frame, hook, layout or position) and check each:
   `node <SKILL_DIR>/scripts/qc-thumb.mjs work/thumb/snap_v1/frame-00-at-0.1s.png --plain work/thumb/plain_v1/frame-00-at-0.1s.png --jpg exports/<slug>_thumb_v1.jpg --sheet work/thumb/sheet_v1.jpg`
   It measures size, whether the elements sit inside the grid-safe area and above y 1248, contrast, and how much of the frame they cover. It does **not** judge the face, the hook or readability at small size: open the sheet (full | 3:4 crop | 1:1 crop | 160 px wide) and look at all four.
7. **Show the variants** with the sheets and ask which, or what to change. Revisions are new versions (`_thumb_v2`). Never overwrite an export.
8. **Deliver:** the `.jpg` in `exports/`, the time of the frame in the video (for apps that pick a frame), what was measured and what was only looked at, and that the 1:1 crop (the strictest) was shown. For 16:9, add `--size landscape` to the spec, scaffold a second project with `--resolution landscape`, and add `--size landscape` to `qc-thumb.mjs`.

## What a good cover does

- **One subject.** A sharp face, big in the frame, in the top half. Two or three elements at most.
- **Few words, big.** The text reads on the 160 px preview. If it does not, shorten it or enlarge it.
- **One accent colour,** the video's own, used for the key word only.
- **Elements earn their place.** An arrow or circle points at something that is really in the frame; a badge ("Day 1", "Part 2") only when it is true; no stickers for decoration.
- **Same look across covers,** so the profile grid looks like one account.

## Things to say plainly

- The frame comes from the clean A-roll, so it carries no captions; if the source is low resolution the cover will be soft.
- A hook that overpromises is worse than none: do not use words the video does not back.
- Instagram's grid crop is reported differently by different sources; the preview shows the strict versions.
