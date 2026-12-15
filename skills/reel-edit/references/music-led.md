# Music-led mode (no talking head)

For travel, GRWM, aesthetic, day-in-the-life and recipe reels where the picture is B-roll and the music is the spine.
Set `Reel mode: music-led` in `editing-rules.md` (or take it from the pack). The three approval stops stay; the stages
change. There is no transcript to cut from, so **Stage 1 is replaced by choosing the music and finding its grid**, and
the cuts land on beats instead of on words.

| Stage | Talking-head | Music-led |
|---|---|---|
| 1 | Clean the A-roll | **Choose the track, fit the beat grid** (stop 1: the track and a rhythm, with a draft) |
| 2 | Match B-roll to the words | **Lay clips on the grid** with `cut-to-beats.mjs` (stop 2 and 3 merge: the cut table) |
| 3 | Captions, cards, voice mix, QC | Look, captions/cards over the picture, **music mix**, QC |

## 1. Music and grid

The person supplies the track (or says "none yet": then ask, do not pick one; see `music.md` for licensing and levels).

```
node <SKILL_DIR>/scripts/beat-grid.mjs "<library>/music/track.mp3" --film-length 30
```

Read `usable_in_points`. If `reliable` is false, say so: a montage cut to a track with no steady beat will feel loose,
and the options are another track or cutting by phrase instead (then use `--bpm` in the plan and tell the person it is
assumed). When there is a usable range, fit one grid over it and keep the result:

```
node <SKILL_DIR>/scripts/beat-grid.mjs "<library>/music/track.mp3" --from <S> --to <E> --skip <S> --out behind-the-scenes/stage2/music_grid.json
```

Have the person **listen** to the section before going on: a steady grid says nothing about whether the track suits the
video, and the sound is never heard by the agent.

## 2. The montage plan

Index the B-roll first (`broll-indexing.md`), then write `behind-the-scenes/stage2/montage_plan.json` (schema at the top of
`scripts/cut-to-beats.mjs`). Decide, in this order:

1. **Order and story.** Even with no voice, a montage has a shape: an arrival or opening image, a build, a high point, a
   quiet landing. Name the chapters in the plan (`"chapter": "arrive"`). A travel reel is usually place, then detail,
   then movement, then people, then the view; a GRWM is product, then application, then reveal.
2. **Rhythm.** `steady` (2 beats each) for calm; `build` (4,4,2,2,2,1,1,1) for a reel that accelerates into the chorus;
   `breathe` (long-short phrasing) for lyrical edits; `drop` (a burst of 1-beat cuts then a long hold) for a reveal. Give
   an explicit `beats` per clip wherever the story needs a particular hold. Cut count and rhythm are the pace: a hold under
   0.5 s reads as a flash, over 3 s as a pause.
3. **Motion, sparingly.** `speed` (slow motion needs a 60 fps source; the script warns when it does not) and `ramp` (a
   speed ramp from normal into slow motion over the back half of a hold) are the only speed effects. One or two per
   reel. Photos get a slow push-in. Count every ramp as a motion effect in `retention.md`'s budget.
4. **Windows.** `start` is the in-point. Use the manifest's `usable_windows` and its quality flags; the script warns when a
   chosen stretch is outside a window or the clip is marked soft or shaky, and stops when a clip has too little footage.

```
node <SKILL_DIR>/scripts/cut-to-beats.mjs behind-the-scenes/stage2/montage_plan.json behind-the-scenes/stage2/montage.mp4 --draft
```

`--draft` is a small fast preview for the approval stop; drop it for the final. `--no-render` only plans (checks the
grid and the footage, writes the timeline). Present a table: clip, chapter, beats, hold in seconds, speed, the warnings.
Say that **bar alignment assumes film t=0 is a downbeat, which is not estimated.**

## 3. Look

Grade the montage, before text and cards go on:

```
node <SKILL_DIR>/scripts/apply-look.mjs behind-the-scenes/stage2/montage.mp4 behind-the-scenes/stage2/montage_look.mp4 --look film-warm --grain 8 --vignette 0.4 --strength 0.85
# say in the report that the look was judged from still frames (a contact sheet), not watched in motion
```

Looks: `film-warm`, `clean-bright`, `moody`, `mono-soft`, `golden`. `--list` shows them. Keep it recognisable as the
footage: strength 0.7 to 0.9 and grain 6 to 10 read as film; more reads as an effect. Show a frame before and after.

## 4. Captions, cards, render

Build the composition in HyperFrames with the graded montage as the base video, then captions only if there is a voice or
lyrics to caption (a music-led reel often has none; use `lyric-sync` for sung lines or words timed to the track) and
cards from `overlays.md` (`location-stamp`, `timestamp`, `product-tag`, `step`...). Render the picture once.

## 5. Mix and QC

```
node <SKILL_DIR>/scripts/mix-music.mjs behind-the-scenes/stage3/render_raw.mp4 final-videos/<slug>_v1.mp4 --music "<library>/music/track.mp3" --music-start <skip_file_seconds> [--sfx behind-the-scenes/stage3/sfx_plan.json]
node <SKILL_DIR>/scripts/qc.mjs final-videos/<slug>_v1.mp4 --timeline behind-the-scenes/stage2/montage.timeline.json --retention behind-the-scenes/stage2/retention_plan.json
```

`mix-music.mjs` fades the track, places any approved sound effects, and normalises loudness. It warns when a very peaky
track cannot reach the target under the true-peak ceiling. QC reads the montage's cut times as the visual changes.

## Honest limits

- The grid is fitted, not heard. A track that drifts, changes tempo or is mostly free time will not snap cleanly: the
  scripts say so, and the person's ear decides.
- Slow motion from a 30 fps clip repeats frames; offer a ramp or a different clip instead.
- No transcript means no spoken numbers: cards carry creator-supplied facts (places, times, products), and the plan says so.
