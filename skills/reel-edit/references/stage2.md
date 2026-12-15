# Stage 2: B-roll and pacing (then stop 3 before Stage 3)

Load `/hyperframes` first: it owns the composition contract (clips, timelines, `check`, `snapshot`).

## Visuals policy

Read `Visuals:` in `editing-rules.md`.

- **`real-footage-only` (default):** use clips from `b-roll/` only.
- **`real + motion graphics` / `real + generated` / `real + 3D`:** the person opted in. Build those shots with the `hyperframes` skill (3D and motion: its `references/types/3d.md`, `motion.md`, `overlays.md`), in the same style as the rest of the film.
- Whatever is allowed, **label every cutaway in the plan** as `real`, `real-photo`, `motion-graphic`, `3d` or `generated`, so the approval table says plainly what is not footage. Never present a generated shot as real footage of the person, and never put a number, claim or result on screen that was not said or supplied.

## Steps

1. **Index the B-roll** if `b-roll/manifest.json` is missing or `b-roll/` changed: see `broll-indexing.md`.
2. **Scaffold the project once:** `npx hyperframes init video-series --example blank --resolution portrait --non-interactive --skip-skills --skip-transcribe`. Copy `behind-the-scenes/stage1/aroll_clean.mp4`, the B-roll clips you use and (if any) the music into `video-series/assets/` with the file tools; asset paths in HTML are `assets/...`. Scaffold `--resolution landscape` for 16:9.
3. **Choose cutaways** from the transcript and the manifest:
   - Keep the face on emotional beats, key advice, the introduction, numbers that matter, the final takeaway.
   - Each cutaway [1.5 to 3.5 s]; start inside the clip at the steadiest window from `b-roll/manifest.json` (`usable_windows`) and never earlier than [1.0 s]; muted; no clip reused over the same moment; respect the reuse budget.
   - **Grade every match:** `literal` (shows what is said), `loose` (same activity or mood), `mood` (atmosphere only). Say plainly which beats the library cannot illustrate (no clip of walking, no gym footage...) and never fake a literal match. For a gap, offer: (a) a loose match, (b) a generated or motion-graphic fill if the policy allows it, (c) a short shopping list of shots to film.
   - **Photos** (`kind: image` in the manifest) are cutaways too: match them by meaning like clips, label them `real-photo` in the plan, hold each [1.5 to 3 s], and never place more than [2] in a row. A photo has no motion, so give it a slow zoom (100% to at most [106%]) and count it as one visual change, not a moving shot. Do not use a photo for a moment that needs action (a stride, a lift): a photo of the place or the person suits an introduction, a location, a result or a "before" shot. A photo shows only what it shows: never caption or card it with a claim it does not support.
4. **Check the visual rhythm:** list every visual change (A-roll joins from `aroll_clean.timeline.json` count) and confirm none is more than [4 s] apart; add a [105%] punch-in if a face stretch runs longer. Never exceed [5 s] static. If the rules ask for jump-cut disguise, alternate 100% and a small punch-in at the A-roll joins that are not covered by B-roll (a punch-in softens a low-resolution source: keep it small).
5. **Music (only if there is a track and the beat grid is reliable):** snap each cut-in to a grid beat when it does not disturb the speaker. B-roll sits over the voice, so snapping only moves the picture; never move A-roll joins. A cut-in may lead its trigger word by up to 0.15 s and follow it by at most 0.15 s. If no beat fits, keep the cut on the word and say so. Speech timing always wins over the beat.
6. **Build `video-series/index.html`:** the A-roll `<video>` with its own sound, B-roll `<video>` elements with `muted`, any punch-in as a tween on a wrapper (never on the timed video). A photo is an `<img class="clip" data-start data-duration data-track-index>` inside a wrapper `<div>`: tween the wrapper's `scale` for the slow zoom, never the timed `<img>` (see the `hyperframes` skill's `references/motion.md`). Fill the 9:16 frame with `object-fit: cover`; if cropping would cut off the subject of a landscape photo, set `object-position`, or fit it over a blurred copy, and check a snapshot. Record the plan in `behind-the-scenes/stage2/broll_plan.json` (`[{ "id", "start", "end", "clip", "media_start", "kind": "real", "grade": "literal", "line" }]`; `kind` is `real-photo` for a photo) and `behind-the-scenes/stage2/broll-plan.md`.
7. **Verify:** `npx hyperframes check --json`, then `npx hyperframes snapshot --at <times>` on every cut and on a face stretch, and read the frames. Start `npx hyperframes preview --background` and give the person the link.
8. **Sound effects (unless `Sound effects:` is `none`):** read `sfx.md`. Consider a few effects on visible moments and list them as a short proposal under the cutaway table. Do not add any to the build yet.
9. **Stop 3: present** the cutaway table (time, line, source and trim, kind, match grade, beat number and offset if beat-synced), the share of B-roll, the A-roll moments kept, the **library coverage** (which beats had no real footage), honest weak spots (soft or shaky footage, loose matches, tone mismatches), the sound-effects proposal (or "none proposed"), and ask whether to proceed to Stage 3 or change cutaways.

**Optional, when the person wants it built to hold attention (or the pack asks):** write `behind-the-scenes/stage2/retention_plan.json` (hook, re-hooks, payoff, loop, send moment, motion effects) and show it as a short table under the cutaway table. Schema and checks: `retention.md`.

Record progress in `behind-the-scenes/state.json` after stop 3.
