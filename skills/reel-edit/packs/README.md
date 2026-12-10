# Packs

A pack is the niche layer of `reel-edit`: everything that differs between a fitness reel, a travel vlog or a GRWM,
while the engine (cutting, captions, audio, QC) stays the same. One folder per pack:

```
packs/<name>/
  pack.json           settings the scripts and the agent read (below)
  editing-rules.md    default house rules for this niche (same format as assets/editing-rules.template.md)
  styleguide.md       default look and feel (same format as assets/styleguide.template.md)
```

Pick one when you set up a project: `node <SKILL_DIR>/scripts/init-project.mjs --pack <name>`.
List them: `node <SKILL_DIR>/scripts/init-project.mjs --list-packs`.
The pack's `pack.json` is copied to the project as `docs/pack.json`; the project's own `editing-rules.md` and
`docs/styleguide.md` still win over it (see "Rules and precedence" in SKILL.md).

## pack.json

| Key | Meaning |
|---|---|
| `name` | Folder name. Lowercase letters, digits and `-` only. |
| `title`, `description` | Shown by `--list-packs` and in onboarding. |
| `mode` | `talking-head`, `voiceover` or `music-led`: how footage is cut. |
| `caption_preset` | Default caption preset for `build-captions.mjs`. |
| `card_types` | Overlay card types this niche uses (see `references/overlays.md`). |
| `overlay_theme` | Optional. Default theme for `build-overlays.mjs` (`bold-hud`, `clean-card`, `soft-glass`, `editorial-light`). |
| `card_triggers` | What the speaker has to say before a card may appear (never invent a value). |
| `pace` | `calm`, `balanced` or `fast` (maps to the visual-change and B-roll-length values in onboarding). |
| `sfx_tags` | Sound-effect categories worth proposing for this niche. |
| `broll_vocab` | Words to use when indexing B-roll for this niche. |
| `beat_bpm_range` | `[min, max]` tempo window for `beat-grid.mjs`. |
| `retention` | Optional. `{ "first_change_max": 2.5, "rehook_every_max": 12 }` thresholds for `qc.mjs --retention` (see `references/retention.md`). |
| `motion_budget` | Optional. `{ "per_10s": 4 }`: the most motion effects allowed in any 10 s window. |

Unknown keys are kept and ignored, so a pack can carry notes for the agent.
