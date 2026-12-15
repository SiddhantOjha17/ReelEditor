# Text behind the subject (opt-in add-on)

A big title that sits **behind** the person: the letters are on the wall, and the head or shoulder passes in front of them.
It needs a per-frame cut-out of the person, which needs a neural model and Python, so it is not part of the Node-and-FFmpeg
core. Offer it only for a talking-head or single-person clip, for one or two moments (a hook title, a chapter), not for a
whole reel. A title behind the subject is an effect: it counts toward the motion budget in `references/retention.md`.

## Install (once, only with the person's yes)

```
node <SKILL_DIR>/scripts/matte-subject.mjs --check
node <SKILL_DIR>/scripts/matte-subject.mjs --setup --yes
```

`--setup` prints what it will do first. It creates a private Python environment in `~/.reel-edit/matting` (about 150 MB:
onnxruntime and numpy; Python 3.10 to 3.13, since onnxruntime has no wheel for newer ones) and downloads the model from the
**authors' own release page**, checking its SHA-256. The model is Robust Video Matting (Lin et al.), **GPL-3.0**. This repo
contains none of it (only `scripts/matting/rvm_runner.py`, our own code that feeds frames to the model), so say so if asked:
the person downloads it themselves and it lives outside their project. `REEL_EDIT_MATTING_DIR` moves the folder.
`doctor.mjs` shows the add-on as an optional line.

## Steps

1. **Pick one continuous shot** (no cuts inside it: the model carries state from frame to frame). Cut that stretch out of
   the A-roll to its own file.
2. **Matte it:** `node <SKILL_DIR>/scripts/matte-subject.mjs <clip.mp4> --out-dir behind-the-scenes/matte` (add `--seconds 3` for a quick look
   first). It writes `<name>_matte.mp4`, `<name>_subject.webm` (the clip with the matte as its alpha), `<name>_matte.json`
   and `<name>_matte_preview.jpg`. **Open the preview and look at it:** edges, hair, hands, the wall. The numbers
   (soft-edge share, frame-to-frame change, the person's area) flag trouble but do not replace looking. Say in the report that
   the matte was judged from stills, not watched in motion.
3. **Build the title:** `node <SKILL_DIR>/scripts/build-text-behind.mjs video-series/compositions/tbs.html --text "STAY|HARD" --matte behind-the-scenes/matte/<name>_matte.mp4 --clip <clip.mp4> --from 0.3 --to 3.5 --clip-start <where the clip starts in the film> --pic assets/<clip>.mp4 --subject assets/<name>_subject.webm`.
   It measures where the head starts and sits the block so about a third of its height is behind it (`--overlap`), fits the
   size to the width that stays clear of the platform buttons, and picks dark or white text from the picture behind it.
   Use the title the person gave you. Never write a headline for them.
4. **Mount three layers in `video-series/index.html`, in this order** (it prints the lines): the clip `<video>`, the text
   composition, and the `*_subject.webm` `<video>` on a higher track. The subject is muted, shares the clip's start and
   duration, and the clip's own audio comes from the normal mix.
5. `npx hyperframes check`, then a draft render, then look at frames from the middle of the title. It only reads as "behind"
   if part of the person actually crosses the letters. If the letters are unreadable, lower `--overlap`.

Copy the clip into `video-series/assets/` the same way as any other picture; keep captions for that stretch out of the title's way.

## What to expect and what to say

- On the footage it was tested on (a pale wall, a pale shirt, a hand moving in front of the face), the `resnet50` model gave a
  clean, steady matte; the small `mobilenetv3` model leaked the wall and curtain into the person. `resnet50` is the default.
  It runs at roughly 8 frames per second on a recent laptop, so a 4 s clip is about 15 s.
- It is not perfect: fine hair edges are soft, a person against a similar-coloured background is the hard case, and two people
  or a moving camera are untested. If the preview looks wrong, say so and offer plain captions instead.
- The title can look flat when the person barely moves. That is the effect, not a fault.
- Do not use it where a face-covering title would hide what the person is saying; the captions carry the words.
