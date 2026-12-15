# The analytics loop (after a reel is posted)

This is what makes the skill learn this creator's audience instead of repeating folklore. After a reel has been up for a
few days, the person can bring back its **audience retention curve**. The skill finds where viewers left, lines each drop up
with what the edit was doing at that moment, keeps a record, and after three reels suggests thresholds from their own data.

Ask for it once a reel is delivered: "When it has been up a few days, send me the retention graph (a screenshot or a CSV
export) and I will tell you where people left and what the edit was doing there."

## 1. Get the curve

- **A CSV or JSON export**: use it as is (`second,percent`; or one value per second). Comma, semicolon (decimal commas) and tab files, `m:ss` times, `%` signs and values from 0 to 1 are all read; `--x-percent` when the x axis is % of the video.
- **A screenshot**: read the graph by eye, write 10 to 30 readable points into `behind-the-scenes/analytics/<slug>_curve.csv`
  (`second,percent`), and **say in the report that the points were read from an image and are approximate**. If the graph's
  x axis is "% of the video", use `--x-percent --duration <seconds>`.

## 2. Analyse

```
node <SKILL_DIR>/scripts/retention-curve.mjs behind-the-scenes/analytics/<slug>_curve.csv --title "<slug> v1" --duration <s> \
  --timeline behind-the-scenes/stage1/aroll_clean.timeline.json --plan behind-the-scenes/stage2/broll_plan.json \
  --retention behind-the-scenes/stage2/retention_plan.json --overlays behind-the-scenes/stage3/overlays_spec.json --words behind-the-scenes/stage1/aroll_clean.words.json
```

**Run it without `--append`/`--record` first, show the person what it found, and add those two flags (a second run) only once they
agree the entry should be kept.** `my-style/what-worked.md` shapes later edits, so a finding goes in only with their yes, and it is
correlation from one reel, not a cause: say that when you show it.

For a music-led reel pass `--timeline behind-the-scenes/stage2/montage.timeline.json`. Give it every file the edit used: the more it
has, the more each drop can be explained. It prints (and, on the second run, appends to `my-style/what-worked.md`):

- the retention at 1 s, 3 s, the halfway point and the end (relative to the start);
- the biggest drops (a loss of `--min-drop` points or more within `--window` seconds), each with the words spoken near it,
  the time since the last visual change and since the last re-hook, and **possible reasons**: a long hold, a missing
  re-hook, a pause in the speech, a card or effect on screen;
- re-watch bumps, where the curve rises: something there was worth a second look.

## 3. Say it honestly

- A "possible reason" is a **coincidence in one reel, not a cause**. Say so. Offer it as a thing to look at: "people left
  about 4.5 s after the last visual change, which is longer than the 4 s this edit was built to".
- Look at the moment yourself (`snapshot` the frame, read the words) before telling the person what happened there.
- Never claim a retention number "is good" or "is bad" against an outside benchmark; there is none here. Compare the reel
  with the creator's own earlier reels.

## 4. Calibrate (after 3 reels)

```
node <SKILL_DIR>/scripts/retention-curve.mjs --calibrate my-style/what-worked.json
```

With fewer than 3 recorded reels it refuses to suggest anything. With 3 or more it prints the median time viewers left
after the last visual change and suggests `--max-gap` and `--rehook-max` for this creator. Offer to write them into the
project's `my-style/pack.json` (`retention`) and to tell `qc.mjs` to use them on the next reel; then check whether the next
curve holds better. One more reel is always more evidence than a rule.

`my-style/what-worked.md` is read at the start of the next edit (Stage 2): mention the one or two findings that apply.
