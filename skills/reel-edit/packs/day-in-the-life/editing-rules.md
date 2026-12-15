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
- **If there is a voiceover:** set `Reel mode: voiceover`; Stage 1 then cleans the voice as in the generic pipeline

## 4. Stage 2: B-roll and pacing
- **Visuals:** real-footage-only
  (`real-footage-only` | `real + motion graphics` | `real + generated` | `real + 3D`. Anything that is not footage is labelled as such in the plan.)
- **B-roll length:** set by the rhythm: 1 to 3.5 s
- **Trim into each clip:** skip the first 1.0 s (or start at the steadiest window in `b-roll/manifest.json`)
- **B-roll audio:** muted
- **Photos as B-roll:** allowed (JPG, PNG, WebP), each held 1.5 to 3 s with a slow zoom of at most 106%, never more than 2 photos in a row. Say `no photos` to switch this off.
- **Visual change at least every:** 3 s
- **Never hold a static frame longer than:** 4 s
- **Punch-ins:** none
- **Open on:** the first clip of the morning with a time stamp, or a 1-beat flash of the day's best moment
- **Stay on the speaker's face for:** not applicable (no talking head), unless a voiceover is recorded to camera
- **Transitions:** hard cuts on the beat; a soft cross-dissolve only between chapters, if at all
- **Reuse budget:** each B-roll clip at most 2 times, never back to back

## 5. Stage 3: captions
- **Style:** soft-lowercase
  (`soft-lowercase` | `lowercase-serif` | `lyric-sync` | `custom`)
- **Words per group:** 2 to 4
- **Position:** lower third, below the face and inside the platform safe zone. Over B-roll, above the subject's head.
- **Numbers:** written as digits ("3 steps", "6:30", "40%", not words)
- **Emphasis:** rare: only key phrases

## 6. Overlays (time and chapter cards)
- **Show a card for a fact the creator gave:** a time of day, a place, a chapter name ("work", "evening"). Each came from them.
- **Card types:** a timestamp at each new part of the day (the same corner, the same style, every time); a chapter title only if the day has clear parts
- **Placement:** top left for timestamps; centre for a chapter title; never over the face
- **Never invent a time, a place or a number** (steps, calories, hours worked) the creator did not give.

## 7. Music
- **Policy:** use {{music}} if present
  (`none` | `use {{music}} if present` | `ask each time`)
- **Level under speech:** not applicable unless there is a voiceover (then -22 dB)
- **Level between speech:** not applicable unless there is a voiceover (then -17 dB)
- **Beat-sync cuts:** always
- **Fades:** 0.3 s in, 1.5 s out
- **Sound effects:** suggest
  (`none` | `suggest` | `auto`. `suggest` = the agent proposes a few effects at the B-roll stop and adds only the ones you approve. See `references/sfx.md`.)

## 8. Loudness
- **Target:** -14 LUFS integrated (accepted -14.8 to -13.7), true peak at or below -1.4 dBFS

## 9. Series and brand (optional)
Leave this section empty if you do not need it. Examples: a name tag in the first seconds, an episode counter, an intro or outro card, brand fonts and accent colour.
