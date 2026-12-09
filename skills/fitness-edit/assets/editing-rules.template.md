# Editing rules

These are this project's house rules. The `fitness-edit` skill reads them before every stage and follows them.
Edit any value. Keep the headings and the **bold key:** names, so the skill can find each setting.
A direct instruction in chat always wins over this file. Delete a line to fall back to the skill default.

## 1. Format and output
- **Frame:** 9:16, 1080x1920
- **Frame rate:** 30 fps (use 60 only if the raw footage is 60)
- **Platforms:** Reels, Shorts, TikTok
- **Spoken language:** English
- **Export path:** `exports/`, named `<slug>_v<N>[_variant].mp4`. Earlier exports are never overwritten.

## 2. Approval mode
- **Mode:** gated
  (`gated` = stop for approval after the cut plan, after the cleaned A-roll, and after the B-roll plan. `express` = work through all three stages and review once at the end.)

## 3. Stage 1: clean A-roll
- **Cut pauses longer than:** 0.2 s
- **Silence kept beside speech at each cut:** 0.06 s
- **Remove:** false starts, stumbles, filler words (um, uh), repeated takes
- **Leave alone:** natural pauses of 0.2 s or less

## 4. Stage 2: B-roll and pacing
- **Visuals:** real-footage-only
  (`real-footage-only` | `real + motion graphics` | `real + generated` | `real + 3D`. Anything that is not footage is labelled as such in the plan.)
- **B-roll length:** 1.5 to 3.5 s
- **Trim into each clip:** skip the first 1.0 s (or start at the steadiest window in `b-roll/manifest.json`)
- **B-roll audio:** muted
- **Photos as B-roll:** allowed (JPG, PNG, WebP), each held 1.5 to 3 s with a slow zoom of at most 106%, never more than 2 photos in a row. Say `no photos` to switch this off.
- **Visual change at least every:** 4 s
- **Never hold a static frame longer than:** 5 s
- **Punch-ins:** 105% allowed to break up a long face stretch; never above 110%
- **Open on:** the A-roll, or a 1.5 s high-energy B-roll hook
- **Stay on the speaker's face for:** emotional beats, key advice, the final takeaway
- **Transitions:** hard cuts
- **Reuse budget:** each B-roll clip at most 2 times, never back to back

## 5. Stage 3: captions
- **Style:** clean
  (`clean` | `bold-block` | `minimal-shadow` | `custom`, defined in `docs/styleguide.md`. Candidates are shown as stills before the final render.)
- **Words per group:** 2 to 4
- **Position:** lower third, below the face and inside the platform safe zone. Over B-roll, above the subject's head.
- **Numbers:** written as digits ("4:15 /km", not "four fifteen")
- **Emphasis:** rare: only key phrases

## 6. Overlays (workout cards)
- **Show a card only when the speaker says a concrete number:** distance, pace, heart rate, sets x reps, weight, calories, target time. Delete the types you do not want.
- **Placement:** small, high contrast, anchored to a top corner
- **Never invent a number the speaker did not say.**

## 7. Music
- **Policy:** ask each time
  (`none` | `use music/ if present` | `ask each time`)
- **Level under speech:** -22 dB (relative to the track's own level)
- **Level between speech:** -17 dB (pauses and B-roll-only stretches)
- **Beat-sync cuts:** only when `beat-grid.mjs` reports a steady grid; speech timing always wins
- **Fades:** 0.3 s in, 1.5 s out
- **Sound effects:** suggest
  (`none` | `suggest` | `auto`. `suggest` = the agent proposes a few effects at the B-roll stop and adds only the ones you approve. See `references/sfx.md`.)

## 8. Loudness
- **Target:** -14 LUFS integrated (accepted -14.8 to -13.7), true peak at or below -1.4 dBFS

## 9. Thumbnail (cover image)
- **Thumbnail:** ask
  (`ask` = offer one after the video is delivered | `always` | `never`. See `references/thumbnail.md`.)
- **Look:** same as the captions (the caption style above)
- **Hook words:** 2 to 4, from the video, its title, or words you give. Never a number you did not say.
- **Formats:** 9:16 cover for Instagram (1080x1920). A 16:9 version (1280x720) only if you ask.

## 10. Series and brand (optional)
Leave this section empty if you do not need it. Examples: a name tag in the first seconds, an episode counter, an intro or outro card, brand fonts and accent colour.
