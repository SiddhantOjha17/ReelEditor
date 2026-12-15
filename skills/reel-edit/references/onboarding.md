# First-run onboarding (when `editing-rules.md` is missing, or when the person asks to be interviewed again)

Goal: turn a short conversation into this project's `editing-rules.md`, built from `assets/editing-rules.template.md`. Never overwrite an existing rules file silently: if one exists, read it, and use this page only if the person asks to change it (see "Re-running later").

**Pick the pack first.** Ask what kind of reel this is (or infer it from what they said) and run `node <SKILL_DIR>/scripts/init-project.mjs --list-packs`. Start the project with `--pack <name>`, then read `<SKILL_DIR>/packs/<name>/onboarding.md` and ask its niche questions in place of question 1 below. A music-led pack skips the questions about pauses, fillers and spoken language unless they will record a voiceover. With no matching pack, continue with the generic questions.

Run `node <SKILL_DIR>/scripts/init-project.mjs [--pack <name>]` first. It creates the folders and copies the template, without overwriting anything.

## Ask (one short message, not an interrogation; offer a default for each)

1. **What kind of videos?** Running, gym, yoga, nutrition, mixed. This decides which overlay numbers matter (pace and distance for running; sets x reps and weight for gym; macros and calories for nutrition).
2. **Where will it be posted?** Reels, Shorts, TikTok, YouTube (16:9 only if asked).
3. **Energy and pace.** Calm and documentary, balanced, or fast and punchy. This sets how often the picture changes and how long cutaways run:

   | Feel | Visual change at least every | B-roll length |
   |---|---|---|
   | calm / documentary | 5 s | 2.5 to 4.5 s |
   | balanced (default) | 4 s | 1.5 to 3.5 s |
   | fast / punchy | 2 s | 1.0 to 2.5 s |

4. **Caption look.** Show it, do not describe it: build the three presets on one frame (see `stage3.md`, "style board") and let them pick. Presets are `clean`, `bold-block`, `minimal-shadow`; for a calmer or more aesthetic feel, or for talk timed to music, also offer `lowercase-serif`, `soft-lowercase`, `karaoke-word` or `lyric-sync` (the project's pack, `my-style/pack.json`, names its default). If they want something else, describe it in `my-style/styleguide.md` and build a custom style file (`build-captions.mjs --style`).
5. **Visuals.** "Do you want only your real footage, or are generated visuals, motion graphics or 3D scenes welcome too?" Set `Visuals:` in the rules (`real-footage-only` is the default).
6. **Music.** None, use a track from the library's `music/`, or decide per video. Mention once that popular songs may be muted or flagged by the platform, and that adding platform-native audio in the app is a common alternative. Set `Policy:`.
7. **Spoken language, and the caption script.** The language decides the transcription engine (see `stage1.md`); some engines are English-only. If the language is not written in Latin letters (Hindi, Arabic, Thai...), ask whether captions should be in the native script, in Roman letters (for example Hinglish), or both. A native script needs a font that has the glyphs: the built-in presets use Poppins, Oswald and Lato, which do not cover Devanagari or Arabic, so set `font_family` in a custom style file (for example a Noto Sans for that script) and check a snapshot before the full render.
8. **Approval mode.** `gated` (three stops, the default for a first video) or `express` (one review at the end).
9. **Anything that must always or never happen** ("never cut my laugh", "always show the gym logo"). Add these as plain lines under the relevant section.

## Then

- Fill the template from the answers. Keep the headings and the **bold key:** names exactly, since later stages read them. Leave section 9 (series and brand) empty unless they asked for it.
- If they have reference videos they like (`library/style-references/`), build `my-style/styleguide.md` from them (`style-reference.md`): it replaces the generic template's part B and updates its part A. Then suggest matching changes to the rules (pace, caption style, overlays) and apply only the ones they accept. Without references, the generic guide from `assets/styleguide.template.md` stays.
- **Re-running later.** If the person asks to change their rules ("ask me questions and update my rules", "interview me again"), read the existing `editing-rules.md`, ask only the questions whose answers they want to change, edit those values in place, show what changed, and save on a clear yes. Do the same for `my-style/styleguide.md` when they pick a new caption look or add references.
- Show the finished rules in a short summary and ask for a clear yes. Then run `doctor.mjs` and start Stage 1.
- When a later instruction in chat changes a rule ("always add a name tag"), say so and offer to write it into `editing-rules.md`.
