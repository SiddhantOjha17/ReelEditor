# Sound effects (propose, never pile on)

`<library>/sound-effects/` holds the effects (a starter set is copied in by `init-project.mjs`; the person can add their own). Effects are optional and always **proposed**: nothing goes into the mix until the person has said yes to it. Zero effects is a fine and often right answer.

## Setting (`Sound effects:` in `editing-rules.md`)

- `none`: do not propose any.
- `suggest` (default when the line is missing and `<library>/sound-effects/` has files): propose at stop 3, add only what is approved.
- `auto`: add what fits without asking, still listed in the delivery note.

## Before proposing

1. **Index once, and again when `<library>/sound-effects/` changes:** `node <SKILL_DIR>/scripts/index-sfx.mjs <library>/sound-effects`. It measures each file and guesses a `kind` from its name: `ui` (tick, click, pop, swipe), `confirm` (ding), `hit` (impacts, bass drop), `whoosh` (sweeps, glitch), `riser`, `accent` (bell, bong, clap), `camera` (shutter), `body` (heartbeat), `timer` (beeps), `foley` (weight clanks, footsteps). Files it cannot place are listed under `needs_tag`.
2. **You cannot hear audio.** The manifest says what a file is called and how long and loud it is, not how it sounds. Do not claim a sound "fits". Build one audition file for the person and ask them to listen: `node <SKILL_DIR>/scripts/index-sfx.mjs sfx --audition behind-the-scenes/sfx_audition.wav` (add `--kind hit` for one group). `behind-the-scenes/sfx_audition.txt` lists the start time of each file. Ask them which to avoid or rename, and write their answers into the manifest (`heard: true`, `note`). Do this once per library, not per video.

## What a good editor adds (and why)

An effect earns its place only when it marks something **the viewer sees**. Typical, in order of usefulness:

| Moment | Kind | Notes |
|---|---|---|
| A stat card appears (a spoken number) | `ui` | Soft and short. Same sound for every card in the film. |
| A hero caption or title lands | `hit` (soft or light) | Once or twice in a film, not on every emphasis. |
| Hard cut into a high-energy hook | `hit` | Only the opening or one big beat. |
| A section change with a visible move or punch-in | `whoosh` | Short, quiet, rare. |
| A build into a reveal ("and the result…") | `riser`, then a `hit` | At most once. |
| A milestone said out loud ("sub 1:40") | `confirm` | Light touch. |
| A photo appears as a cutaway | `camera` (shutter) | Only if it reads as "a picture was taken", such as a before photo or a race photo. Skip it for scenery. |
| A price or a "total spent" card | `money` (coins, `cash_register.wav`) | Only a price the person said. Falls back to a plain `confirm` if the pack lacks the tag. |
| A rating or a checked-off step ("5/5", "done") | `confirm` (`correct_chime.wav`, `answer_right.wav`) | The same chime every time. |
| A product tag or sticker lands | `sticker` (`sticker_paste.wav`) | A soft press, not a hit. |
| A timestamp or a line that types in | `typing` (`keyboard_typing.wav`) | Short; the effect is 1.3 s, so keep it out from under speech. |
| A step number or a "tap here" | `ui` (`mouse_click.wav`, `soft_button.wav`) | Mouse click for steps, soft button for list items. |
| A list item or a note appears | `paper` (`paper_rustle.wav`) | Quiet. Good for journal and planner looks. |
| A before/after or a section wipe | `whoosh` (`swipe_wind.wav`, softer than the whooshes) | Rare. |
| The one line worth sending (`send_moment`) | `idea` (`idea_ding.wav`, a light-bulb ting) | At most once. |
| A heart-rate card (`168 BPM`) | `body` (heartbeat) | One heartbeat on the card, not a looping bed. |
| An interval or countdown said out loud ("4 x 800m", "3, 2, 1") | `timer` (beep, then `beep_go`) | Only when the speaker counts or names the set. |
| A visible lift, drop or weight set down in B-roll (its own audio is muted) | `foley` (clank) | Match the weight: `clank_heavy` for a barbell, `clank_light` for a dumbbell. The effect must land on the visible contact. |
| A visible footfall in running B-roll | `foley` (footstep) | Only when the foot strikes are clearly visible. Otherwise leave it silent. |

## Let the script draft the proposal

`node <SKILL_DIR>/scripts/plan-sfx.mjs --overlays behind-the-scenes/stage3/overlays_spec.json [--retention ...] [--timeline ...] [--words ...]` drafts a proposal from the cards, effects and photo cutaways: one effect per 8 s at most, the strongest moments first, the same sound for the same job, only the kinds the project's pack names, and nothing long under speech. It writes `behind-the-scenes/stage3/sfx_plan.proposed.json`. **It is a proposal**: show it, let the person audition the sounds, and keep only the effects they approve before passing the list to `mix-audio.mjs` or `mix-music.mjs --sfx`.

## Where the "everyday set" came from

`mouse_click`, `key_click`, `keyboard_typing`, `paper_rustle`, `cash_register`, `bubble_pop`, `sticker_paste`, `soft_button`, `answer_right`, `correct_chime`, `idea_ding`, `shutter_single` and `swipe_wind` are Mixkit recordings, under Mixkit's own free licence (not CC0, not MIT). `assets/sfx/SOURCES.md` lists each file, its Mixkit id and the licence note. Any card can pick its own sound with `"sfx": "<class>"` (or `"none"`) in the overlays spec: `plan-sfx.mjs --list` prints the classes.

## Restraint (a balance, not a rule)

- **Count:** think about one effect per 8 to 10 s of film at most, so about 4 to 5 in a 45 s reel. Fewer is usually better. If you cannot say what each one marks, drop it.
- **Never under speech** unless it is quiet and under 0.3 s. Prefer the gaps between phrases.
- **Same job, same sound:** every stat card uses one `ui` file. Do not rotate through five ticks.
- **No effect on a cut that already has a strong beat** from music.
- **Fitness tone:** short, dry and physical. Skip comic, sci-fi or "game" sounds (`glitch` is the exception, for one stylised cut), and nothing that sounds like a notification the viewer's phone could make.
- **Level:** effects sit under the voice (default `gain_db` -9, files peak at -3 dBFS). Make a heavy `hit` quieter than a tick would suggest, and say levels are measured, not heard.
- **Never re-use** the same file twice within 10 s.

## The proposal (at stop 3, with the cutaway table)

Add a short table, and ask for a yes per row or "all":

| # | Time | Picture event | Sound | Why |
|---|---|---|---|---|
| 1 | 12.4 s | "4:15 /km" card appears | `ui_tick_1.wav` | marks the number |

Also say how many you considered and dropped, and that the person has not heard them unless the audition was done. Save the approved ones to `behind-the-scenes/stage3/sfx_plan.json`:

```json
[{ "file": "<library>/sound-effects/ui_tick_1.wav", "at": 12.4, "gain_db": -9, "why": "4:15 /km card appears" }]
```

`at` is the time of the picture event in the film. The mixer lands the effect's loudest moment one frame after it, using `peak_at_s` from the manifest.

## Mixing and versions

`mix-audio.mjs ... --sfx behind-the-scenes/stage3/sfx_plan.json` adds the effects to the voice (and music) before the single loudness pass. The picture is not re-rendered, so a version without effects is the same command without `--sfx`. If the person asks for "no effects" or "no music", keep the other one.

## Licensing

Where each starter file came from, and under what terms, is in `sound-effects/SOURCES.md`. Files the person adds are theirs: do not download effects for them, and do not use a sound from a video or a streaming service.
