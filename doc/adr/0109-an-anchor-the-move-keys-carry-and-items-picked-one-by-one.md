# 109. An anchor the move keys carry, and items picked one by one

- **Status:** accepted, 2026-12-12
- **Extends:** [8](0008-selecting-items-is-a-mode-without-a-caret.md) and
  [97](0097-navigating-is-a-mode-with-a-mark-and-no-caret.md)
- **Applies to:** `src/app.ts`, `src/selection.ts`, `src/keys.ts`,
  `src/keyTree.ts`, `src/shortcuts.ts`, `src/editing.ts`, `src/style.css`

## Context

A range of items could be selected only with Shift and an arrow, which the
keyboard in use has no arrows for, and items that are not next to each other
could not be selected at all. Emacs sets a mark with C-Space and lets the
moves carry the region; dired marks files one by one with `m`.

## Decision

- Start / stop selecting, Ctrl-Space by default, sets an anchor on the marked
  item, or on the item whose text has the caret, outside a note, the page
  title and a query view. The move keys then carry the far end, the head, and
  the rows between are selected. Nothing folds or unfolds while the anchor is
  set. On a selection made with Shift or Select all it keeps the rows and
  lets the move keys carry the head.
- Escape, Ctrl-G or Start / stop selecting again drop the anchor and leave
  one mark on the head.
- Pick / unpick, Ctrl-M by default, picks the marked item or unpicks it, and
  the mark steps to the next row. With an anchor set it picks every row of
  the range and drops the anchor, the mark staying on the head.
- While items are picked a command acts on them, with the range when an
  anchor is set too, and not on the marked row; the items stay selected or
  picked after it. Escape or Ctrl-G drops the anchor first and the picks on
  the next press.
- A picked item that leaves the screen, by a fold, an undo or being
  completed and hidden, is no longer picked. A click ends the anchor and the
  picks as it ends a selection.
- A ring shows the head while an anchor is set or items are picked; a
  selection made with Shift or Select all looks as it did.
- The palette lists both commands when an item is marked or selected, and
  counts picked items as selected.

## Options considered

**Ctrl-M only, with no anchor.** Rejected: a long run of rows would take a
key per row.

## Consequences

- The selection state carries `extending` and `picked` beside `marked`; the
  marked item, as the commands for one item see it, is the head only while
  nothing is picked.
- macOS takes Ctrl-Space for "Select the previous input source" when two
  input sources are set. Either that macOS shortcut is turned off, or Start /
  stop selecting gets another key in a Shortcuts row.
- Outside a Mac Ctrl-N stays the browser's, so ↓ carries the selection there.
