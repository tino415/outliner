# 112. The bottom bar names its icons

- **Status:** accepted, 2026-12-13
- **Extends:** [110](0110-a-bottom-bar-on-a-touch-screen-holds-the-page-tools-or-the-marks.md),
  [98](0098-writing-on-a-short-touch-screen-hides-the-top-bar.md)
- **Supersedes:** the rule of
  [110](0110-a-bottom-bar-on-a-touch-screen-holds-the-page-tools-or-the-marks.md)
  that the bottom bar has the editing toolbar's height
- **Applies to:** `#page-bar` and `#toolbar` in `index.html`,
  `renderPageBar` in `src/chrome.ts`, the touch rules in `src/style.css`

## Context

The page bar and the item tools of ADR 110 are icons only. Several of them
do not say what they do: Capture's tray is not read as capture, and a
button whose icon is not understood is not used.

## Decision

**A short name sits under each icon of the page bar and the item tools,
always.** The page bar reads Parent, Search, Collapse, Undo, Capture,
Bkmrks, Jump and Menu; Collapse reads Expand when the button would unfold
the page. The item tools read Outdent, Indent, Up, Down, Complete, Undo,
More and Close. A name is at most what fits beside its neighbours on a
360 px wide phone, so Bookmarks is shortened to Bkmrks; on a narrower one
a name that does not fit its button is cut short with an ellipsis.

**The name is for the eye only.** Each button keeps the accessible name
ADR 110 gave it; the visible name is hidden from assistive technology.

**The page bar and the item tools are one height, taller than the editing
toolbar.** A first tap on an item swaps the page bar for the item tools
without moving the outline. The editing toolbar above the keyboard stays
icons only, at its old height: its buttons are learnt on the mark, and the
keyboard opening moves the outline anyway. This replaces ADR 110's rule
that the bars share the editing toolbar's height.

**On a short touch screen the names hide** and both bars stay the one slim
row of ADR 98 and 110.

## Options considered

**A bubble on a long press.** Rejected: a name nobody presses for is not
found, which is the problem.

**A setting to hide the names.** Rejected: the names cost a few pixels and
the setting would be one more thing to learn.

## Consequences

- The bottom bar is a few pixels taller on a phone while nothing is edited.
- A new button in either bar needs a name short enough for a 360 px
  screen.
