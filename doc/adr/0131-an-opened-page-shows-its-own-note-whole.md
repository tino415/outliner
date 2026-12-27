# 131. An opened page shows its own note whole

- **Status:** accepted, 2026-12-27
- **Extends:** [0082](0082-a-tree-view-lays-a-pages-rows-out-sideways.md)
- **Applies to:** `src/style.css`, `src/navigation.ts`, `src/render.ts`

## Context

A note without the caret is cut at three lines, so that a long one does not
push the rows under it off the screen. The cut held for the note under a
page's title too, so opening an item was no way to read its note: only the
caret showed all of it, and on a phone the caret brings the keyboard.

## Decision

- The three-line cut is for a note in a list: a row, a board card, a column
  title, a node of a Tree or a Map. It holds there whether the item is marked
  or not, so walking a list changes no row's height.
- An opened page shows its own note whole, whatever is drawn under it, a board
  and a query page included. The note has no height limit: the page head
  scrolls with the page, and the items follow it.
- A page opens at its top, with its first item marked where record 0097 marks
  it, even when a long note leaves that item below the window.
- While a search is on, the page's note is cut again, so the matches show
  under it.
- On a Tree or Map page the title is a node of the drawing, so its note stays
  cut like any node's. The caret still opens it, and Outline in the View row
  shows the page with its note whole.
- There is no command, key, menu entry or setting for it: opening the item is
  the way to read its note.

## Options considered

**The marked item unfolds its note as well.** Rejected: rows would change
height as the mark walks a list, and opening the item is enough.

**No cut anywhere.** Rejected: on a phone a note of one paragraph already runs
past three lines, so every page would grow and its titles would be harder to
scan.
