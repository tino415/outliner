# 97. Navigating is a mode with a mark and no caret

- **Status:** accepted, 2026-12-06
- **Extends:** [8](0008-selecting-items-is-a-mode-without-a-caret.md) and
  [51](0051-a-board-has-a-key-map-of-its-own.md)
- **Applies to:** `src/keys.ts`, `src/selection.ts`, `src/board.ts`,
  `src/editing.ts`, `src/chrome.ts`, `src/palette.ts`, `src/render.ts`

## Context

A fresh page had no visible way in from the keyboard: Enter or ↓ put the
caret in the first item, already editing, and no help list named that key.
Every key after it typed into the outline, so a stray letter changed an item.
On a board the caret walked one line through every column, and no key went to
the neighbouring column. The keyboard in use has no arrow keys, so the Ctrl
keys and Tab are the path that has to work.

## Decision

- Navigating is a mode: one item is marked, nothing has focus and there is no
  caret. The mark is a selection of one item flagged `marked`; it paints its
  row with the class `marked`, while a selection made with Shift or Mod-A
  keeps the class `selected`, even when it holds one item.
- A page opens in it with its first item marked when the pointer is fine (a
  mouse or a trackpad); on a touch screen nothing is marked until a move key
  is pressed. With nothing marked, a move key or Enter marks the first item,
  and Enter on an empty page makes one.
- Ctrl-N and ↓, Ctrl-P and ↑ go to the next and previous shown row. Ctrl-F
  and →, with Tab, unfold a folded item and then go to its first child;
  Ctrl-B and ←, with Shift-Tab, fold an open item and then go to its parent.
  The page title is not a stop.
- On a board ↑ and ↓ stay in the column, its title the top stop, and ← and →
  go to the card at the same place in the neighbouring column, or its last
  card, or its title when it has none. A card's shown children stand at their
  card's place.
- On a Tree page the four directions follow the drawing, as the caret does.
- Enter edits the marked item with the caret at the end; Escape from editing
  marks the item edited, and from the page title marks nothing. A click into
  text edits, as before.
- While navigating, plain letters, Backspace, Delete, Space and paste change
  nothing. Chords act on the mark and leave it marked: moving, completing,
  deleting, copying, cutting, undoing, folding, zooming, and the Mod-J item
  commands. A command written for the caret runs with a context built from
  the marked item's text, and wherever it would put the caret it puts the
  mark. Commands that need a caret (link, mirror, insert from a list, date,
  a note, a new first child) start editing at the end of the text and run
  there.
- Mod-J T on a marked item opens a list of the outline's tags, by use and
  without those the item carries; the one picked or typed goes into its
  `tags` property and the item stays marked. While editing, Mod-J T still
  types `#`.
- With several items selected, Tab, Shift-Tab, Backspace and Delete act on
  them as before; an arrow without Shift leaves one mark a step from the
  head, and Escape leaves one mark on the head.

## Options considered

**Bare letters to move, as j and k in a list.** Rejected: a letter that moves
in one mode and types in the other is the stray key this change removes.

**A key while editing that jumps to the neighbouring column.** Rejected:
crossing columns is navigation, and editing keeps Tab for moving the card.

## Consequences

- The hidden global binding that put the caret in the first item is gone; the
  help lists the move keys under Next item, Previous item, and, on a board,
  The column on the left and The column on the right.
- Shift-click on a row with an item marked selects from the mark to the row.
- Outside a Mac, Ctrl-F stays search, Ctrl-B does nothing and Ctrl-N is the
  browser's, so Tab and the arrows move the mark there.
