# Editing rules

These are this project's house rules. The `reel-edit` skill reads them before every stage and follows them.
Edit any value. Keep the headings and the **bold key:** names, so the skill can find each setting.
A direct instruction in chat always wins over this file. Delete a line to fall back to the skill default.

## 1. Format and output
- **Frame:** 9:16, 1080x1920
- **Frame rate:** 30 fps (use 60 only if the raw footage is 60)
- **Platforms:** Reels, Shorts, TikTok
- **Spoken language:** English
- **Export path:** `{{finals}}`, named `<slug>_v<N>[_variant].mp4`. Earlier exports are never overwritten.

## 2. Approval mode
- **Mode:** gated
  (`gated` = stop for approval after the cut plan, after the cleaned A-roll, and after the B-roll plan. `express` = work through all three stages and review once at the end.)

## 3. Stage 1: clean A-roll
- **Cut pauses longer than:** 0.15 s
- **Silence kept beside speech at each cut:** 0.06 s
- **Remove:** false starts, stumbles, filler words (um, uh), repeated takes
- **Leave alone:** natural pauses of 0.2 s or less

## 4. Stage 2: B-roll and pacing
- **Visuals:** real + motion graphics
  (`real-footage-only` | `real + motion graphics` | `real + generated` | `real + 3D`. Anything that is not footage is labelled as such in the plan.)
- **B-roll length:** 1.0 to 2.5 s
- **Trim into each clip:** skip the first 1.0 s (or start at the steadiest window in `b-roll/manifest.json`)
- **B-roll audio:** muted
- **Photos as B-roll:** allowed (JPG, PNG, WebP), each held 1.5 to 3 s with a slow zoom of at most 106%, never more than 2 photos in a row. Say `no photos` to switch this off.
- **Visual change at least every:** 2 s
- **Never hold a static frame longer than:** 3 s
- **Punch-ins:** 105 to 108% on emphasis words; never above 110%
- **Open on:** the speaker, mid-sentence, with the hook text on screen in the first second
- **Stay on the speaker's face for:** emotional beats, key advice, the final takeaway
- **Transitions:** hard cuts
- **Reuse budget:** each B-roll clip at most 2 times, never back to back

## 5. Stage 3: captions
- **Style:** karaoke-word
  (`karaoke-word` | `bold-block` | `clean` | `custom`, defined in `{{styleguide}}`. Candidates are shown as stills before the final render.)
- **Words per group:** 2 to 4
- **Position:** lower third, below the face and inside the platform safe zone. Over B-roll, above the subject's head.
- **Numbers:** written as digits ("3 steps", "6:30", "40%", not words)
- **Emphasis:** rare: only key phrases

## 6. Overlays (point and stat cards)
- **Show a point card when the speaker says a numbered point** ("number one", "step 2", "the third mistake"): the number and a 2 to 4 word title taken from what they said.
- **Show a stat card only for a number the speaker says** (a percentage, an amount, a date, a count). It repeats the caption only if it adds a label.
- **Show a lower-third once, in the first 3 seconds,** if the speaker gives their name or role.
- **Placement:** point cards top centre; stat cards top left or right; small and high contrast, clear of the caption zone
- **Never invent a number, a source or a claim.** If the speaker cites a study or a figure, the card shows exactly what they said.

## 7. Music
- **Policy:** use {{music}} if present
  (`none` | `use {{music}} if present` | `ask each time`)
- **Level under speech:** -24 dB (explainers need clear speech)
- **Level between speech:** -17 dB (pauses and B-roll-only stretches)
- **Beat-sync cuts:** only when `beat-grid.mjs` reports a steady grid; speech timing always wins
- **Fades:** 0.3 s in, 1.5 s out
- **Sound effects:** suggest
  (`none` | `suggest` | `auto`. A tick or pop as each numbered point lands, kept low.)

## 8. Loudness
- **Target:** -14 LUFS integrated (accepted -14.8 to -13.7), true peak at or below -1.4 dBFS

## 9. Series and brand (optional)
Leave this section empty if you do not need it. Examples: a name tag in the first seconds, an episode counter, an intro or outro card, brand fonts and accent colour.
