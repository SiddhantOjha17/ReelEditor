# Overlay cards (Stage 3)

Cards are data plus a theme, never a hand-written HTML file. Write `behind-the-scenes/stage3/overlays_spec.json`, build it with
`build-overlays.mjs`, mount the result as one graphics host (`data-track-kind="graphics"`), then `check` and `snapshot`
every card. The workout HUD is the `stat` card in the `bold-hud` theme.

```
node <SKILL_DIR>/scripts/build-overlays.mjs behind-the-scenes/stage3/overlays_spec.json video-series/compositions/overlays.html --theme soft-glass
```

## Spec

```json
{
  "duration": 47.77,
  "words": "behind-the-scenes/stage1/aroll_clean.words.json",
  "theme": "bold-hud",
  "cards": [
    { "type": "stat", "at": 1.6, "dur": 2.6, "value": "SUB 1:40", "label": "HALF MARATHON" },
    { "type": "location-stamp", "at": 6, "place": "Kyoto, Japan", "sub": "day 3", "anchor": "top-center" }
  ]
}
```

`at` and `dur` are film seconds. `words` is optional but should be given whenever a card carries a number.

## Card types

| Type | Fields | Typical niche |
|---|---|---|
| `stat` | `value`, `label` | fitness stats, any spoken number |
| `location-stamp` | `place`, `sub?` | travel |
| `timestamp` | `time`, `label?` | day in the life, GRWM ("6:30 AM") |
| `step` | `n`, `text` | recipes, routines, tutorials |
| `list-item` | `n`, `text` | listicles and explainers |
| `price` | `value`, `was?`, `label?` | reviews, ads, travel budgets |
| `rating` | `label`, `value`, `max?` | reviews, "hidden gem" |
| `product-tag` | `brand?`, `name`, `detail?` | GRWM, product reviews |
| `timer` | `from`, `to?`, `label?` | rest timers, bakes, study sessions |
| `lower-third` | `title`, `sub?` | names, topics |
| `chapter-title` | `title`, `sub?` | chapters, series titles |
| `before-after` | `side`, `label?` | transformations |

Anchors: `top-left`, `top-center`, `top-right`, `mid-left`, `center`, `mid-right`, `low-left`, `low-center`, `low-right`
(each type has a default). Keep cards out of the caption zone (the lower third) unless the caption style moves.

## Themes

`bold-hud` (dark panel, accent bar, condensed capitals: the original workout look), `clean-card` (white rounded card),
`soft-glass` (frosted pill), `editorial-light` (serif with a thin rule, no panel). A pack's `pack.json` can name a default.
Override any key with `--style my-style/overlay-theme.json` or a `theme` object in the spec: `font_family`, `label_font`,
`panel`, `text`, `muted`, `accent`, `accent_text`, `radius`, `border`, `value_size`, `label_size`, `upper`, `enter`.
All theme fonts are ones HyperFrames bundles, so no `@font-face` is needed; a brand font needs its own file.

## Rules that still apply

- **Never invent a number.** A `stat` or `price` card shows only what the speaker said or supplied. With `words` given,
  the script warns when a number on a card is not heard within 3 seconds of it. Number words ("forty") are matched too.
  A warning is a prompt to check, not proof: say so in the stop report if you keep the card.
- Cards that carry creator-supplied facts rather than speech (a location, a time of day, a product name) are fine, but
  say in the plan that they came from the person, not from the audio.
- 1.5 to 2.6 s each, text at least 28 px. Do not add a card that only repeats the caption.
- Overlapping cards go on separate tracks automatically; two cards at the same anchor at the same time are reported.
- Cards are motion too: when a retention plan is in use, list card entrances in its `effects` only if they are
  `transition`-style; plain fades do not count against the motion budget.
