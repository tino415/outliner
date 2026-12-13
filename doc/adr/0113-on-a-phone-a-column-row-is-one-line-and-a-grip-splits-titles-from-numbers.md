# 113. On a phone a column row is one line, and a grip splits titles from numbers

- **Status:** accepted, 2026-12-14
- **Amends:** [0080](0080-on-a-phone-columns-fit-their-content-and-scroll-sideways.md):
  the numbers take half the page, not 55% of the screen, and a grip moves the
  border
- **Applies to:** `src/columnFit.ts`, `columnsHeadHtml` in `src/render.ts`,
  `Prefs` in `src/storage.ts`, the `mousedown` in `src/editing.ts`, the phone
  rules in `src/style.css`

## Context

On a 360 px phone the numbers of a food day took 198 px on every row, so a
title had what its indent left of the rest. A title three levels down kept
32 px for its letters and wrapped a few per line; one two levels deeper kept
none. The fix of 0080 was measured on a 412 px phone with a top-level title.

## Decision

- The numbers stay one table beside the titles. They take at most half the
  page's width, 166 of 332 px on a 360 px phone, and the titles the rest.
- A grip in the head, left of the first column, drags the border. Right gives
  the titles more room, left gives the numbers more. It moves freely, with no
  snap to whole columns. The phone remembers the width, one value for every
  page, in `Prefs`. A drag that ends with every column whole only widens it,
  so a page of few columns does not shrink the numbers of the others. A drag
  the browser cancels keeps nothing.
- The numbers never get less than the room a typed number needs: the 10 px
  lead plus the wider of the first column and the 4.6em cell field. They never
  get more than they need, nor over three quarters of the page.
- In column view on a phone every row is one line. A title that does not fit
  is cut and ends in "…". Chips and a typed item's field show only on the row
  that is marked or edited, and that row shows its whole title. The room kept for the `+` after
  a title is gone; the bottom bar's property tool stays. A note under a title
  stays in sight.
- A tap on a chip of the marked row keeps the mark, so the chip stays in place
  and its click lands.
- A fade at an edge of scrolling numbers is as wide as what is hidden on that
  side, 24 px at most.
- A chip's value that does not fit ends in "…", on every screen.
- A window wider than 640 px does not change.

## Options considered

**Numbers on a line under each title.** Rejected: a row of four numbers takes
two lines, and the columns no longer read as a table.

**A fixed share of the screen per depth.** Rejected: a deep title still loses
to its indent, and a top-level one gets more than it needs.

## Consequences

- A deep or long title reads whole only once its row is marked.
- A chip is set from the marked row or the bottom bar, not from an unmarked
  row.
