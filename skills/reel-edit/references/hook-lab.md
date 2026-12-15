# Hook lab (Stage 2, before the B-roll stop)

The first 3 seconds decide most of a reel's fate and are usually left to default ("hi, I'm..."). The hook lab makes them a
choice. Offer it when the person wants the reel built to hold attention (see `retention.md`) or the pack's `hooks.md`
suggests a cold open. Skip it for a music-led reel: there the hook is the opening image and the first cuts (`hooks.md`).

## 1. Find candidate lines

```
node <SKILL_DIR>/scripts/hook-lab.mjs --words behind-the-scenes/stage1/aroll_clean.words.json --suggest
```

It ranks the transcript's lines by transparent cues (a number, a question, a contrast or promise word, a short length, comes
from later in the film) and marks calls to action down. **These are cues, not evidence.** Read the top lines and choose:
one that makes a stranger want the rest, that the speaker can stand behind, and that is not a spoiler of the payoff.

## 2. Build the variants

```
node <SKILL_DIR>/scripts/hook-lab.mjs --words behind-the-scenes/stage1/aroll_clean.words.json --source behind-the-scenes/stage1/aroll_clean.mp4 \
  --pull 31.2,35.0 --out behind-the-scenes/stage2/hook_cold [--text-card "..."] [--question "..."]
```

Variants it describes in `behind-the-scenes/stage2/hook_cold.json`:

| Variant | What changes |
|---|---|
| A, as recorded | nothing |
| B, cold open | the chosen line plays first (snapped to word edges), then the film from the start; everything after shifts by its length |
| C, text first | the same cut as A, with a text card from 0.2 s; **the text is yours**, supplied with `--text-card` |
| D, question | the same cut as A, opening on a question card; only a question the film answers (`--question`) |

The lab never writes a claim, a number or a question for the speaker.

For B, render `behind-the-scenes/stage2/hook_cold.segments.json` with `cut-aroll.mjs`, rebuild captions from `hook_cold.words.json`, and
shift every other time-based file by the same amount:

```
node <SKILL_DIR>/scripts/hook-lab.mjs --shift-plan behind-the-scenes/stage2/broll_plan.json --kind broll --by <shift_s> --out behind-the-scenes/stage2/broll_plan.cold.json
```

(`--kind` is `broll`, `overlays`, `retention` or `sfx`.) Then run `qc.mjs` on each variant. The first-change and
hook-text checks in `retention.md` apply to the opening of each.

## 3. Choose, or post both

Show the person the variants' first 4 seconds (a snapshot strip or a draft render) and let them choose. Offering to post
two variants on separate days and compare their retention curves (`analytics-loop.md`) is the honest way to learn which
hook works for this audience: say that the comparison is only meaningful if the rest of the reel is the same.
