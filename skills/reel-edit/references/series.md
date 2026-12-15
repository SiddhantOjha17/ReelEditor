# Series (a recurring show)

A series is a set of episodes that share a look, a format, an intro and what has been learned from them. It lives in
`series/<name>/`; each episode is its own reel folder in `episodes/ep-NN-<name>/`, built exactly like any other reel.

## Set one up

```
node <SKILL_DIR>/scripts/new-reel.mjs --new-series "Road to sub 140" [--episode-label "Ep {n}"]
node <SKILL_DIR>/scripts/new-reel.mjs "first long run" --series road-to-sub-140
```

The series folder holds:
- `series.json`: the name, the episode label, and the brand pieces: `"intro": { "file": "brand/intro.mp4" }`, `"outro"`, `"sting"`.
- `series-style/`: `editing-rules.md` and `styleguide.md` for this series. Only the settings written there override `my-style/`; anything
  left out falls through. Caption style, card theme and the signature motif belong here, so every episode matches.
- `brand/`: the intro, outro, sting and logo. They are used as they are: never regenerate, re-grade or re-time them.
- `what-worked.md`: retention findings across the episodes (written only with the person's yes). Episodes of one series are comparable,
  so `retention-curve.mjs --calibrate` has real data here once there are three.

Ask the person for the series name, the intro and outro files if they have them, and the look (build it with `onboarding.md` against
`series-style/`, not `my-style/`). Do not invent an intro: if there is none, there are no bumpers.

## Each episode

1. `new-reel.mjs "<title>" --series <slug>` numbers the next episode and offers the previous episode's choices
   (`defaults_from_last_reel` in `reel.json`): ask "same as last time?" for the pack, caption preset and look.
2. **Ask, every episode:** does the hook play before the series intro, or does the intro come first? Record the answer in
   `reel.json` as `cold_open_before_intro` (true or false). Do not assume it from the previous episode.
3. Edit the episode on its own timing, as any reel (the hook, retention plan and cards all work in the episode's time).
4. Any running number on a card (distance, pace, weight) is the person's: ask for it every episode. Never carry last episode's value
   forward as if it were new, and never estimate one.
5. Finish the episode normally (QC, director's review), then add the bumpers to the finished film:
   `node <SKILL_DIR>/scripts/add-series-bumpers.mjs final-videos/<slug>_v1.mp4 [--cold-open <hook seconds>]`. It writes
   `<slug>_v1_series.mp4` (never overwriting), scales every piece to 1080x1920 at 30 fps, gives a silent piece silence and
   normalises loudness over the whole so the intro does not jump out. It prints where each piece starts: use that timeline, not the
   episode's own, when reading retention for the bumpered version. Listen to the join points: the loudness is measured, not heard.
6. `node <SKILL_DIR>/scripts/series-check.mjs final-videos/<slug>_v1.mp4`: this episode's cuts per 10 s, shot lengths, brightness,
   saturation, warmth, motion and loudness against the median of the series' other episodes. A gap is a hint to look at, not a fault:
   say what it cannot see (captions, fonts, content, how it sounds). One earlier episode is a weak norm and the report says so.
7. After posting: `retention-curve.mjs` as usual; the learnings go to the series' `what-worked.md` (the layout prints it as
   `paths.learnings`) after the person agrees.

## Not built yet

A running-numbers tracker (last episode's value offered for the next card) is planned, not built. Today the person supplies every number.
