# 98. Writing on a short touch screen hides the top bar

- **Status:** accepted, 2026-12-07
- **Applies to:** `src/style.css`

## Context

A phone held sideways is about 390 px tall. With the keyboard open, about
200 px of it, the top bar (56 px) and the editing toolbar (53 px) left about
80 px for the outline: two lines, often not the one being written.

## Decision

- A short touch screen is `(pointer: coarse) and (max-height: 500px)`: a
  phone held sideways, and on Android a small phone held upright while its
  keyboard is open, since the page shrinks with the keyboard there.
- On a short touch screen, while the editing toolbar is shown (an item, a
  note or the page title has focus), the top bar is hidden down to the safe
  area at the top, which it keeps covering. Done (⌄), or a tap outside the
  text, ends editing and brings it back.
- The top bar's height is the custom property `--topbar-height`, which is 0
  while it is hidden, so the sticky column heads move up to the top edge and
  a board, a tree drawn sideways and a map grow by the same 56 px.
- The toolbar there is one slim row: 32 px buttons and 2 px padding, 37 px in
  all, without the home-indicator padding, which the keyboard covers. A toast
  sits as far above it as above the full toolbar.
- Upright phones with room, tablets and desktops do not change.

## Options considered

**Hide the toolbar too.** Rejected: its buttons (indent, move, Done) are the
only way to do those on a phone while writing, and one slim row costs 37 px.

## Consequences

- Search, the crumbs, the sync status and the ⋯ menu are out of reach while
  writing on a short screen, and so is the text of a search that filters the
  page; Done comes first.
- The rows move up by the top bar's height when writing starts, and back down
  when it ends.
- About five lines of the outline show above the keyboard instead of two.
