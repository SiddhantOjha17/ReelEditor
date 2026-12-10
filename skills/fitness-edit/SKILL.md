---
name: fitness-edit
description: Compatibility alias for the reel-edit skill. Edit running, gym and other fitness talking-head videos into a finished vertical reel. Use when asked to edit fitness footage in raw/ or when a project still refers to fitness-edit; it hands off to reel-edit with the fitness pack.
---

# fitness-edit (alias)

This skill was renamed to **`reel-edit`**, which now covers every kind of reel through niche packs. Load the `reel-edit` skill and follow it. For fitness work, set a project up with:

`node <REEL_EDIT_DIR>/scripts/init-project.mjs --pack fitness`

where `<REEL_EDIT_DIR>` is the `reel-edit` skill's folder (a sibling of this one). The `fitness` pack is byte-identical to the defaults this skill always used, so an existing project's `editing-rules.md`, `docs/styleguide.md` and exports are unaffected. This alias will be removed in a later version.
