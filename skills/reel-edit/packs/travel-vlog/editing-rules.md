# Editing rules

These are this project's house rules. The `reel-edit` skill reads them before every stage and follows them.
Edit any value. Keep the headings and the **bold key:** names, so the skill can find each setting.
A direct instruction in chat always wins over this file. Delete a line to fall back to the skill default.

## 1. Format and output
- **Frame:** 9:16, 1080x1920
- **Frame rate:** 30 fps (use 60 only if the raw footage is 60)
- **Reel mode:** music-led
- **Platforms:** Reels, Shorts, TikTok
- **Spoken language:** English (only if there is a voiceover; a music-led reel usually has none)
- **Export path:** `{{finals}}`, named `<slug>_v<N>[_variant].mp4`. Earlier exports are never overwritten.

## 2. Approval mode
- **Mode:** gated
  (`gated` = stop for approval after the cut plan, after the cleaned A-roll, and after the B-roll plan. `express` = work through all three stages and review once at the end.)

## 3. Stage 1: clean A-roll
This pack is music-led: there is no talking head to clean. **Stage 1 is choosing the track and fitting its beat grid** (`references/music-led.md`). Nothing is cut by pause length or filler words.
- **Track:** supplied by the person; the agent never picks one
- **Grid:** fitted over the chosen range with `beat-grid.mjs`; if there is no steady beat, say so and agree what to do before cutting

## 4. Stage 2: B-roll and pacing
- **Visuals:** real-footage-only
  (`real-footage-only` | `real + motion graphics` | `real + generated` | `real + 3D`. Anything that is not footage is labelled as such in the plan.)
- **B-roll length:** set by the rhythm: 0.5 to 3 s, quicker as the track builds
- **Trim into each clip:** start at the steadiest window in `b-roll/manifest.json`; avoid the first second after a camera start
- **B-roll audio:** muted
- **Photos as B-roll:** allowed (JPG, PNG, WebP), each held 1.5 to 3 s with a slow zoom of at most 106%, never more than 2 photos in a row. Say `no photos` to switch this off.
- **Visual change at least every:** 2 s
- **Never hold a static frame longer than:** 3 s
- **Punch-ins:** none: motion comes from the footage and the cut
- **Open on:** an establishing shot, or a 1-beat flash of the best view as a hook
- **Stay on the speaker's face for:** not applicable (no talking head)
- **Transitions:** hard cuts on the beat; at most one speed ramp or whip per reel
- **Reuse budget:** each B-roll clip at most 2 times, never back to back

## 5. Stage 3: captions
- **Style:** lyric-sync
  (`lyric-sync` | `lowercase-serif` | `soft-lowercase` | `custom`. Captions are only for spoken or sung lines; with no voice, use none.)
- **Words per group:** 2 to 4
- **Position:** middle of the frame, away from the cards
- **Numbers:** written as digits ("3 steps", "6:30", "40%", not words)
- **Emphasis:** rare: only key phrases

## 6. Overlays (place and trip cards)
- **Show a card only for a fact the creator gave:** a place name, a day number, a time, a price or budget, a rating. Say in the plan that each came from the creator.
- **Card types:** location stamp when a new place begins; day counter at each new day; price or rating only when stated
- **Placement:** top centre for a stamp, top corner for a counter; never in the lower third
- **Never invent a place, price or rating.**

## 7. Music
- **Policy:** use {{music}} if present
  (`none` | `use {{music}} if present` | `ask each time`)
- **Level under speech:** not applicable (the track is the soundtrack; loudness is set by `mix-music.mjs`)
- **Level between speech:** not applicable
- **Beat-sync cuts:** always: every cut lands on a beat of the fitted grid
- **Fades:** 0.3 s in, 1.5 s out
- **Sound effects:** suggest
  (`none` | `suggest` | `auto`. Travel suits a camera shutter on a photo moment, a soft whoosh on a map or place change.)

## 8. Loudness
- **Target:** -14 LUFS integrated (accepted -14.8 to -13.7), true peak at or below -1.4 dBFS

## 9. Series and brand (optional)
Leave this section empty if you do not need it. Examples: a name tag in the first seconds, an episode counter, an intro or outro card, brand fonts and accent colour.
