# Director's review (end of Stage 3, before the delivery note)

A last honest look before the person sees the film. Claude cannot watch a video or hear sound, so the review reads three
kinds of evidence and says which is which: **measured** (QC numbers), **looked at** (frames on a contact sheet) and
**declared** (what the plan says, which cannot be seen). Never write "it flows well" or "the music fits": say what was
checked and what was not.

## 1. Gather

```
node <SKILL_DIR>/scripts/contact-sheet.mjs final-videos/<slug>_v1.mp4 --out behind-the-scenes/review/sheet.jpg --count 24 [--cuts behind-the-scenes/stage1/aroll_clean.timeline.json]
node <SKILL_DIR>/scripts/contact-sheet.mjs final-videos/<slug>_v1.mp4 --out behind-the-scenes/review/hook.jpg --hook
node <SKILL_DIR>/scripts/qc.mjs final-videos/<slug>_v1.mp4 --plan ... --timeline ... --retention behind-the-scenes/stage2/retention_plan.json
node <SKILL_DIR>/scripts/style-dna.mjs final-videos/<slug>_v1.mp4 --ref references/<ref>.mp4      # only if the person gave references
```

Open both sheets with the image reader (the JSON beside each gives the time of every cell, left to right then top to bottom).

## 2. The rubric

Score each line **pass / weak / fail**, with the time and the evidence. Skip a line that does not apply to the pack.

| Area | What to look for | Evidence |
|---|---|---|
| **Hook** (hook strip + first rows) | Something clear and interesting is on screen by the first second: a face mid-sentence, an action, a text promise, a striking image. Not a title card on black, not "hi I'm...". | looked at |
| **First change** | The picture changes within the pack's first-change limit. | measured (QC) |
| **Legibility** | Captions and cards are readable at phone size: not on busy or white backgrounds without a stroke, not clipped, not under the platform's UI zones (bottom 20%, right edge). | looked at |
| **Framing** | Faces and subjects are not cut off; cutaways are not the wrong way up or stretched; photos are not low-resolution mush. | looked at |
| **Consistency** | The same card style, corner and caption look from first to last; no stray default font. | looked at |
| **Pacing** | No stretch longer than the pack's hold limit without a change; the cuts, cards and effects are not bunched. | measured (QC) |
| **Honesty** | Every number and claim on screen was said or supplied. Cards match the speaker's words. | measured (overlays check) and read |
| **Audio** | Loudness and true peak are in range; no long silence; the music level was set by the script. **Not heard.** | measured |
| **Payoff** | The promise in the hook is delivered, and nothing important comes after it. | declared (plan) |
| **Send / save moment** | One moment a viewer might forward or save exists. | declared (plan) |

## 3. Report

Lead with the weakest two or three things, each with a time and a one-line fix, then what is strong. State plainly:

- which lines were **measured**, which **looked at** from frames (and that between-frame motion was not seen), which only **declared**;
- that **sound was not heard**: ask the person to listen to the opening and the loudest moment;
- anything you could not check (text under 14 px at the sheet's scale, fine motion, taste).

If a line fails, offer the fix and, if it is cheap, make it and re-run QC. Do not polish a film the person has not approved.

## 4. A second opinion from outside (optional, off by default)

A hosted video model (for example Gemini's video input) can give a second read, but it **uploads the footage to an outside
service**. Offer it only when the person asks for it; name the service, say what goes up, and wait for a clear yes. Treat its
verdict as one more opinion, not a measurement, and never paste private details into the prompt.
