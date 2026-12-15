# Editing rules

These are this project's house rules. The `reel-edit` skill reads them before every stage and follows them.
Edit any value. Keep the headings and the **bold key:** names, so the skill can find each setting.
A direct instruction in chat always wins over this file. Delete a line to fall back to the skill default.

## 1. Format and output
- **Frame:** 9:16, 1080x1920
- **Frame rate:** 30 fps (use 60 only if the raw footage is 60)
- **Reel mode:** music-led
- **Platforms:** Reels, Shorts, TikTok
- **Spoken language:** English
- **Export path:** `{{finals}}`, named `<slug>_v<N>[_variant].mp4`. Earlier exports are never overwritten.

## 2. Approval mode
- **Mode:** gated
  (`gated` = stop for approval after the cut plan, after the cleaned A-roll, and after the B-roll plan. `express` = work through all three stages and review once at the end.)

## 3. Stage 1: clean A-roll
This pack is music-led: there is no talking head to clean. **Stage 1 is choosing the track and fitting its beat grid** (`references/music-led.md`). Nothing is cut by pause length or filler words.
- **Track:** supplied by the person; the agent never picks one
- **Grid:** fitted over the chosen range with `beat-grid.mjs`; if there is no steady beat, say so and agree what to do before cutting
- **If the creator talks through the recipe:** set `Reel mode: talking-head` or `voiceover` and use the generic Stage 1

## 4. Stage 2: B-roll and pacing
- **Visuals:** real-footage-only
  (`real-footage-only` | `real + motion graphics` | `real + generated` | `real + 3D`. Anything that is not footage is labelled as such in the plan.)
- **B-roll length:** set by the rhythm: 1.5 to 3 s (an action fully shown beats a fast cut)
- **Trim into each clip:** start just before the action (the pour, the chop), not at the camera start
- **B-roll audio:** muted
- **Photos as B-roll:** allowed (JPG, PNG, WebP), each held 1.5 to 3 s with a slow zoom of at most 106%, never more than 2 photos in a row. Say `no photos` to switch this off.
- **Visual change at least every:** 3 s
- **Never hold a static frame longer than:** 4 s
- **Punch-ins:** none; use a slow push-in on the final dish only
- **Open on:** the finished dish for one beat, or the most satisfying action (the pour, the crack, the sizzle)
- **Stay on the speaker's face for:** not applicable
- **Transitions:** hard cuts on the beat; match cuts on a continuing motion (stir to stir)
- **Reuse budget:** each B-roll clip at most 2 times, never back to back

## 5. Stage 3: captions
- **Style:** soft-lowercase
  (`soft-lowercase` | `clean` | `karaoke-word` for a spoken recipe | `custom`)
- **Words per group:** 2 to 4
- **Position:** lower third, below the face and inside the platform safe zone. Over B-roll, above the subject's head.
- **Numbers:** written as digits ("3 steps", "6:30", "40%", not words)
- **Emphasis:** rare: only key phrases

## 6. Overlays (ingredient, step and timer cards)
- **Show a card for what the creator gave:** an ingredient with its quantity, a numbered step, a cooking time. These come from them, not from the footage.
- **Card types:** an ingredient list card early (list-item style, one per ingredient, or a single product-tag); a step card at each stage; a timer for waits
- **Placement:** low centre for steps; top right for a timer; clear of the food
- **Never invent a quantity, a time or a temperature.** A wrong number in a recipe is a real harm to the viewer; if the creator did not say it, leave it off.

## 7. Music
- **Policy:** use {{music}} if present
  (`none` | `use {{music}} if present` | `ask each time`)
- **Level under speech:** not applicable unless there is a voiceover (then -22 dB)
- **Level between speech:** not applicable unless there is a voiceover (then -17 dB)
- **Beat-sync cuts:** always
- **Fades:** 0.3 s in, 1.5 s out
- **Sound effects:** suggest
  (`none` | `suggest` | `auto`. Kitchen sounds (a tick, a pop, a sizzle if you have one) on the matching action, kept under the track.)

## 8. Loudness
- **Target:** -14 LUFS integrated (accepted -14.8 to -13.7), true peak at or below -1.4 dBFS

## 9. Series and brand (optional)
Leave this section empty if you do not need it. Examples: a name tag in the first seconds, an episode counter, an intro or outro card, brand fonts and accent colour.
