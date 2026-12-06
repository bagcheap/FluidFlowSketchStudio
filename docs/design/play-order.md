# Play order: numbers as metadata (design)

Status: phases 1 to 5 are done on branch `claude/play-order-metadata` (step 2 added the playlist, schema 20, migration and Check animation; phase 2 the Inspector fields, the context menu and hover note, joining on creation, and animation on and off in step with the order; phase 5 the cheatsheet CSV export and reference-matched import). The in-app table view is still to do, later.

## Why

The playlist (which arrow lights up when) used to be stored as play windows, and the step numbers were read from the
labels. Renumbering, gap closing, lint, the AI tools and the Mermaid importer all depended on label text. Now each
arrow carries its own playlist numbers, and label text has no effect on the animation.

## Data

- **Arrow reference** `ref`: `A0023`, unique within a document, from the counter `arrowCounter`, never reused. Used to match
  cheatsheet rows (phase 5) and in AI references. Not shown in labels.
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

## Phase 5: the cheatsheet

- **Export** (Export ▸ Play-order cheatsheet (.csv)): the current page's arrows, one row each, sorted by `ref`.
  Columns `ref, from, label, to, request, response`. The from/to/label columns are for reading only. A blank request
  means the arrow is not in the order. Text cells that a spreadsheet would run as formulas are kept as text.
- **Import** (Animation ▸ Import play order from a sheet…): reads `ref`, `request` and `response` only. Rows are
  matched by reference, never by label. A blank request takes the arrow out of the order (its numbers stay, hidden),
  as the Inspector does. A response needs a request and must come after it. Locked arrows can't change.
- **All or nothing.** Any bad row (unknown reference, bad step, duplicate, response before request, locked arrow)
  leaves the diagram unchanged, and the message names the first lines at fault.
- **Exact steps.** The import sets the steps the sheet gives, without shifting others. Overlaps are allowed (equal
  steps play together); gaps are for Check animation to report.
- **Limits:** one page per sheet (playlists are per page). ≤1,000,000 characters, ≤5,000 rows.
- Tests: `tests/cheatsheet.test.ts`. The table view inside the app is still to do.

## Phase A and B: other spreadsheets

- **Phase A (CSV reading):** the import takes semicolon-separated sheets (Excel in many European locales) and
  tab-separated text (copied from a spreadsheet) as well as commas; the separator is read from the first line.
  Export still writes commas. A CSV re-saved by a spreadsheet can still turn `1.10` into `1.1`; only the workbook keeps it.
- **Phase B (Excel workbook):** Export ▸ Play-order sheet (.xlsx) writes `src/export/xlsx.ts`'s workbook (one sheet
  "Play order", bold frozen header, step columns text-formatted, every cell an inline string). The import reads the first
  sheet only (shared and inline strings, rich text without phonetic runs, numbers as their text), with a size limit,
  a per-part and total unpacking limit, a 200-to-1 ratio cap, and a refusal for any DOCTYPE. Both formats read the same
  rows (`cheatsheetTable` writes them, `parseSheetTable` reads them).
- Checked with openpyxl and LibreOffice (written, re-saved by LibreOffice, read back to the same rows).
- Still to do: all pages in one sheet, and the in-app table.

## What step 2 does (and what it leaves for later)

- The renderer's schedule groups arrows by their step (`playSchedule` in `engine/render.ts`). Rule 8 is implemented as
  written: an arrow outside the playlist keeps its own animation; an arrow in it whose animation is off stays still.
- Writers: Set play order, the click mode (`togglePlay`), label-driven orders (`writeKeys` with `keysOfGroups`), the
  importers, renumbering, deleting and label edits. Writing an order sets the arrows to travel (as before).
- Label numbers still drive the editor's behaviour (typing makes room, deleting closes gaps, `keepLabelOrder` rebuilds the
  playlist when it followed the labels). That is phase 3's job.
- Not yet: the response (B) is stored and kept in order but not played (phase 4); the Inspector fields and hover text,
  and default placement of new arrows (rule 1), are phase 2. New arrows are unnumbered until then, so they keep their own
  animation.
- Check animation (`lint/playAudit.ts`) is the one place these problems are found. Its fixes carry matching label numbers
  along, so a fix doesn't leave a label mismatch behind. Its rules: `not-animated`, `before-lead`, `outside-playlist`,
  `label-mismatch`, `step-gap`, `loop-short`, `loop-long`. The AI has `check_animation`, `fix_animation` and `set_sequence`.
- Files saved before schema 20 are converted when opened (`parseDocument`), and the conversion is reported. Autosaved
  copies from before the upgrade are converted silently on the next start (the report is not shown there).

## Phase 2 notes

- Rule 1 (joining) is applied by `finishPlaylist` (`store/sequence.ts`), which the document store runs after every commit
  and after a live edit ends. **Deviation:** a new animated arrow joins only when the page already has a playlist. The
  rule as written (step 1 on an empty page) would turn a plain diagram into a playlist, and the loop would be refitted
  to a few seconds, so every arrow would stop animating the way it does now. Copies join by the same rule.
- Rule 6: turning an arrow's animation off takes it out of the order (its numbers kept, the gap closed); turning it on
  returns it (or joins it, on a page with a playlist). Accepted by the owner: a new arrow joins the order only when the
  page already has one. Every commit refits the loop to the playlist, and a file's loop is fitted when it opens.
- Inspector ▸ Play order (`ui/PlayOrderFields.tsx`): the step field commits on Enter or blur through `setStep` (make room,
  close the gap, labels follow); the response field appears for round trips (`addResponse`, placed as described under
  Response placement below). The response is stored, not played yet (phase 4).
- The hover note (`orderNote`) sits beside an arrow under the pointer in Select mode.

## Phase 3 notes

- Labels are text. Nothing that edits a label touches the order: the label-driven renumbering (making room, closing gaps,
  rebuilding the order from labels, "Renumber step labels", "Play in label order", the keep-numbers preference) is gone.
  Check animation no longer has the label-mismatch rule, and its fixes don't change labels.
- Mermaid import: the numbers at the start of the labels become the order, once (`orderFromPrefixes`: only the imported
  arrows; two or more numbered arrows, otherwise the text stays as it is). Followers become sub-steps as before. Sequence
  messages take their order from the text (message order).
- Mermaid export writes each arrow's step into its label, so re-importing keeps the order.
- The AI's `renumber_steps` and `play_in_label_order` tools are gone; `set_sequence` and `fix_animation` set the order.
  The callout helper keeps the short label as given.
- Samples: none of the built-in samples used numbered labels or play windows, so they didn't need regenerating.

## Phase 4 notes

- The schedule gives each playing leg its own window: `win` for the request, `winB` for the response (fractions of the
  loop, as before). Each leg takes one way's time at the play speed; a round trip without a response step still plays
  out and back in one step, as before.
- The renderer draws the two legs in their own passes: the request in `highlightColor` (its step, forward), the response
  in `returnColor` (its step, back from the target). An arrow with a response step draws no arrowhead at its start, so
  the head stays at the target.
- The Inspector's Response field (round trips) sets `b`; the Add a response step button uses the Response placement
  below. The hover note shows `B`.

## Arrowheads and direction

- Arrowheads are drawing style, set per end. The animation direction decides round trip (`roundTrip`), and that alone decides whether an arrow has a Response step.
- Creation-time rules only: sequence messages with two heads (`flowDirection`) and the flowchart `<-->` import give a round trip. Existing arrows keep their direction when they go in the order.
- Check animation's `round-trip-heads` (info): a round trip with one arrowhead; the fix adds the missing one, or leave it.

## Response placement

- A reply goes right after its request: in the first free sub-step after the request (4.1 after 4), so no other step
  moves. A whole step is used only when every sub-step after the request is taken.
- Other arrows that arrive at the same shape don't hold a reply back, so a reply can play before a later request to
  that shape.

