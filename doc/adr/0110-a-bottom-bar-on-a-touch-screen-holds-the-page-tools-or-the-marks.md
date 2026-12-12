# 110. A bottom bar on a touch screen holds the page tools, or the mark's

- **Status:** accepted, 2026-12-12
- **Extends:** [97](0097-navigating-is-a-mode-with-a-mark-and-no-caret.md),
  [98](0098-writing-on-a-short-touch-screen-hides-the-top-bar.md),
  [99](0099-on-a-touch-a-bullet-drags-after-a-hold-and-a-first-tap-marks.md)
- **Applies to:** `#page-bar` and `#toolbar` in `index.html`,
  `bindToolbar`, `bindPageBar` and `renderPageBar` in `src/chrome.ts`,
  `paintSelection` in `src/selection.ts`, `everythingFoldedInside` in
  `src/model.ts`, the touch rules in `src/style.css`

## Context

On a phone the ⋯ menu sat at the top, out of reach of a thumb, and while
nothing was edited the bottom of the screen held nothing. ADR 99 made a
first tap mark an item, but a marked item had no tools on a touch screen:
the keys that act on the mark need a keyboard.

## Decision

**On a touch screen a bar sits at the bottom whenever no field has
focus.** It has the look and height of the editing toolbar, so the outline
does not move when one replaces the other. It hides while the search field
has focus; a dialog or a menu covers it.

**With nothing marked it is the page bar:** Zoom out, Search, Collapse
all, Undo, Capture…, Open Bookmarks, Search items and commands and the ⋯
menu, as icons in that fixed order. Zoom out is disabled on Home. Collapse
all reads Expand all while every item with children on the page is folded.
Zoom out and Undo leave nothing marked, so a second tap finds the same
button.

**With an item marked, or several selected, the toolbar holds the item
tools:** outdent, indent, move up, move down, complete, undo, the item's
menu and ✕. They act on the selection, leave it as it is and raise no
keyboard. On a board outdent and indent move a card a column left or
right. ✕, or a tap on empty space, clears the mark and brings the page bar
back. While an item is edited the toolbar stays as it was; Done leaves the
item marked, so the item tools follow.

**The ⋯ button leaves the top bar on a touch screen.** The page bar's ⋯
opens the same menu as a sheet from the bottom edge, like the item menu.

**Everything that sat at the bottom edge sits above the bar.** A board, a
tree drawn sideways and a map end at its top edge, a toast shows above it
and a row scrolled into view clears it. On a short touch screen the page
bar and the item tools are one slim row, as the editing toolbar is under
ADR 98, but keep the home-indicator padding, since no keyboard covers it.

## Options considered

**A page bar that never changes.** Rejected: a marked item would still
have no tools without a keyboard.

**The ⋯ button in both bars.** Rejected: the bottom one is the one in
reach, and two buttons for one menu crowd the top bar.

## Consequences

- With an item marked or edited the ⋯ menu is two taps away, empty space
  first.
- The set and order of the page bar's buttons are fixed in the code, not a
  setting.
- A tablet gets the bar too, by the same rule as the editing toolbar.
