# Retention plan and motion budget (optional, Stage 2 and 3)

Use this when the person wants the reel built to hold attention, or when the pack asks for it. It is optional: without
`--retention`, `qc.mjs` behaves exactly as before.

## What this is, and what it is not

The common advice for short vertical video is: put the hook in the first second, change something on screen every few
seconds, re-hook every 8 to 12 seconds, pay off the promise without padding, and end so that the loop back to the start
feels natural. That advice comes from creator blogs, not from platform data. **Treat every number as a starting
hypothesis.** The person's own retention graph is the only real calibration (see "Calibrate", below). Never tell them a
number "is what the algorithm wants".

## 1. Write `behind-the-scenes/stage2/retention_plan.json` at the B-roll stop

Start from the project's pack: read `<SKILL_DIR>/packs/<name>/hooks.md` for hook patterns that suit this niche, and offer the person two or three. Pick one on purpose; do not default to "hi, I'm...". Only build a hook from material the speaker said or the creator supplied.

```json
{
  "hook":        { "end": 3, "text": "I ran 21 km in under 1:40", "text_on_screen_at": 0.4 },
  "rehooks":     [ { "at": 9.5, "kind": "question" }, { "at": 19, "kind": "preview" } ],
  "payoff":      { "at": 34 },
  "loop":        true,
  "send_moment": { "at": 22, "line": "the one mistake every new runner makes" },
  "effects":     [ { "type": "punch-in", "at": 4.1 }, { "type": "whoosh", "at": 9.4 } ]
}
```

- `hook`: the first seconds. `text_on_screen_at` is when the hook text appears; it can be a caption group or a card.
- `rehooks`: moments that give a viewer a new reason to stay (a question, a preview of the next point, a visual surprise).
- `payoff`: where the promise made in the hook is delivered. Nothing important should come after it except the ending.
- `loop`: true when the last line or frame calls back to the opening.
- `send_moment`: one line or beat a viewer would send to a friend (relatable, surprising or useful). Optional.
- `effects`: every motion effect the edit adds, by film time. Types counted against the motion budget: `punch-in`,
  `shake`, `speed-ramp`, `transition`, `zoom`. Other types (a sound effect, say) are recorded but not counted.

Only plan what is true. A `send_moment` must be something the speaker actually says or shows; do not write a line for them.

## 2. Check it

```
node <SKILL_DIR>/scripts/qc.mjs final-videos/<slug>_v1.mp4 --plan behind-the-scenes/stage2/broll_plan.json --timeline behind-the-scenes/stage1/aroll_clean.timeline.json --retention behind-the-scenes/stage2/retention_plan.json
```

| Check | Status | Measured or declared |
|---|---|---|
| First visual change within 2.5 s | WARN if later | **Measured** (scene cuts, cutaways, A-roll joins) plus declared effects |
| Hook text on screen by 1 s | WARN if later or missing | **Declared** in the plan; the script cannot read pixels |
| A re-hook or the payoff at least every 12 s | WARN if a longer stretch | **Declared** |
| Loop ending, send-worthy moment | INFO | **Declared** |
| At most 4 motion effects in any 10 s | **FAIL** if more | **Declared** (this is a taste rule, so it can fail) |

Thresholds: `--first-change`, `--rehook-max`, `--motion-budget`, else the project's `my-style/pack.json`
(`"retention": { "first_change_max": 2.5, "rehook_every_max": 12 }`, `"motion_budget": { "per_10s": 4 }`), else the numbers above.

Say in the stop report which rows were measured and which were only declared. A WARN is a conversation with the person,
not a defect: a calm reel can choose a slower rhythm and set the thresholds to match.

## 3. Motion budget: restraint is the point

Stacked effects (zooms, shakes, ramps, whooshes) read as cheap; one well-placed effect reads as crafted. The budget keeps
effects rare enough to land. When it fails, remove the weakest effects rather than raising the cap, unless the person
asks for a busier style.

## 4. Calibrate from the person's own results

The full routine is `analytics-loop.md` (`retention-curve.mjs`). The hook itself is worked on in `hook-lab.md`.

After they post, they can send a retention-graph screenshot or CSV. Look at where viewers drop, map each drop to the edit
decision at that timestamp (a long hold, a missing re-hook, a slow open), and write what you learn to
`my-style/what-worked.md`. Next time, set the thresholds from that file instead of the defaults.
