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

## 4. Stage 2: B-roll and pacing
- **Visuals:** real-footage-only
  (`real-footage-only` | `real + motion graphics` | `real + generated` | `real + 3D`. Anything that is not footage is labelled as such in the plan.)
- **B-roll length:** set by the rhythm: 1 to 4 s; longer holds on textures and the reveal
- **Trim into each clip:** start at the steadiest window; keep the hands and product in frame
- **B-roll audio:** muted
- **Photos as B-roll:** allowed (JPG, PNG, WebP), each held 1.5 to 3 s with a slow zoom of at most 106%, never more than 2 photos in a row. Say `no photos` to switch this off.
- **Visual change at least every:** 3 s
- **Never hold a static frame longer than:** 4 s
- **Punch-ins:** none; use slow push-ins on stills only
- **Open on:** a close, tactile detail (a texture, a pour, a click), then a wider shot
- **Stay on the speaker's face for:** not applicable (no talking head)
- **Transitions:** hard cuts on the beat; match cuts where an action continues (hand to hand, lid to lid)
- **Reuse budget:** each B-roll clip at most 2 times, never back to back

## 5. Stage 3: captions
- **Style:** lowercase-serif
  (`lowercase-serif` | `soft-lowercase` | `lyric-sync` | `custom`. Captions only for words said or sung; with none, use none.)
- **Words per group:** 2 to 4
- **Position:** centre or lower third, whichever leaves the product clear
- **Numbers:** written as digits ("3 steps", "6:30", "40%", not words)
- **Emphasis:** rare: only key phrases

## 6. Overlays (product and step cards)
- **Show a card only for what the creator told us:** a product name, a step number, a time of day. Each came from them, not from the footage.
- **Card types:** product tag the first time a product is shown; a small step number; an optional "6:30 am" timestamp at the start
- **Placement:** low left for product tags, top left for timestamps; thin and quiet, never a box over the face
- **Never invent a product name, price or claim** (no "dermatologist tested", no shade names you were not given).

## 7. Music
- **Policy:** use {{music}} if present
  (`none` | `use {{music}} if present` | `ask each time`)
- **Level under speech:** not applicable (the track is the soundtrack)
- **Level between speech:** not applicable
- **Beat-sync cuts:** always: cuts land on the beat; the reveal lands on a phrase start
- **Fades:** 0.3 s in, 1.5 s out
- **Sound effects:** suggest
  (`none` | `suggest` | `auto`. Tactile sounds (a click, a pop, a tick) on the matching action, kept low.)

## 8. Loudness
- **Target:** -14 LUFS integrated (accepted -14.8 to -13.7), true peak at or below -1.4 dBFS

## 9. Series and brand (optional)
Leave this section empty if you do not need it. Examples: a name tag in the first seconds, an episode counter, an intro or outro card, brand fonts and accent colour.
