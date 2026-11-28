# Play order: numbers as metadata (design)

Status: agreed rules; phase 1 in progress on branch `claude/play-order-metadata`.

## Why

The playlist (which arrow lights up when) used to be stored as play windows, and the step numbers were read from the
labels. Renumbering, gap closing, lint, the AI tools and the Mermaid importer all depended on label text. Now each
arrow carries its own playlist numbers, and label text has no effect on the animation.

## Data

- **Arrow reference** `ref`: `A0023`, unique within a document, from the counter `arrowCounter`, never reused. Used for
  maintenance, the future cheatsheet and AI references. Not shown in labels.
- **Playlist** `seq`: `{ f?: SeqKey, b?: SeqKey, on: boolean }`.
  - `f`: when the request plays. `b`: when the response plays (round-trip arrows only; `b` requires `f`).
  - `on`: whether the arrow is in the playlist (animation on). When off, `f` and `b` are kept, hidden.
  - An arrow with no `f` is unnumbered: it is outside the playlist and keeps its own animation.
- **SeqKey**: a list of integers. `[8]` is step 8, `[8, 1]` is sub-step 8.1 (after 8, before 9). Keys compare
  lexicographically. Equal keys play together. `[0]` is the start group.

## Rules

1. **New animated arrow** joins the playlist after the arrow that leads into its start shape (the arrow whose end is
   this arrow's start; if several, the one with the highest key). Its key is that arrow's step + 1. If nothing leads
   in, the key is the highest step on the page + 1 (1 if none). Steps at or above the new one move up (make room).
2. **Setting a step** that is already taken (integer steps only) shifts that step and everything above it up by one;
   sub-steps never shift anything. Setting `[0]` never shifts anything.
3. **Removing a step** (changing or clearing an arrow's number, deleting it, or turning animation off) closes the gap
   when no other entry is left on that step: everything above moves down by one. Step 0 never closes.
4. **Response (B)** must come after the request: `b > f`. Setting `f` to or past `b` is refused.
5. **Adding a response** (round trip) takes the first step after `f` that no entry uses. Nothing shifts.
6. **Animation off** keeps `f` and `b` (hidden) and removes the arrow from the playlist (closing gaps).
   **Animation on** restores the kept numbers, making room where they now collide; an arrow that never had numbers
   gets rule 1.
7. **Copies and pastes** never carry `f`, `b` or `on`; they get new numbers by rule 1.
8. **Unnumbered arrows** animate with their own settings and are not in the playlist. If no arrow is in the playlist,
   all arrows play together as before.
9. Only the current page's arrows form a playlist. Refs are unique across the whole document.

## Migration (files saved before schema 20)

- Windowed arrows are the playlist as it plays today. Order comes from the windows, not from labels.
- Each window group gets a key. If the group's label numbers agree and increase, they are used (`8a`, `8b` → `[8]`;
  `8.1` → `[8, 1]`). Otherwise the key is the previous key with a sub-level (`[18, 1]`), and the report says so.
- Label prefixes are removed from the text and listed in a one-time report. Where the label number and the playlist
  disagree, the playlist wins and the report lists it.
- Windows are removed from `anim`; arrows get `seq` and a `ref`.
- Round trips (`direction: roundTrip`) keep their back-to-back behaviour: they get `f` and no `b`.

## Phases

1. **Step 1 (this change): rules and migration as pure code, with tests.** Nothing in the app uses it yet. The schema
   version stays at 19, and the new fields are optional.
2. **Step 2:** the renderer and schedule read `seq`, the writers (order bar, Set play order, inspector, undo) write
   it, and the schema bumps to 20 with the migration on open (with its report).
3. **Phase 2:** inspector fields, context menu, hover text ("F: 3; B: 18"), default placement on creation.
4. **Phase 3:** labels are text only. Lint, AI tools and prompts, Mermaid import (prefixes become keys; sequence
   messages take their order from message order) and sample regeneration use the metadata.
5. **Phase 4:** the response leg in the renderer (a second window per arrow), arrowhead at the target only.
6. **Phase 5:** cheatsheet CSV export and ID-matched import. Table view inside the app much later.

## Known consequence

Rule 5 takes the first free step after `f`. In a dense playlist that is after the last step of the run, not right
after `f`. That is intended: the response usually comes after the downstream work.
