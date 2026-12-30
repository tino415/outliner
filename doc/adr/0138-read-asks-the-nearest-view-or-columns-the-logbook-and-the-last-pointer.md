# 138. Read asks the nearest view or columns, the Logbook and the last pointer

- **Status:** accepted, 2026-12-30
- **Supersedes:** in
  [136](0136-a-read-view-shows-a-page-as-headings-and-whole-notes.md), what is a
  heading, which pages take Read from above, and when a bullet shows
- **Applies to:** `src/model.ts` (`isRead`), `src/render.ts` (`isHeading`),
  `src/clicks.ts` (`markHoveringPointer`), `src/style.css`

## Context

A Read page followed three rules that looked right and were not. A section with
`columns` is an outline, yet the pages under it opened in Read, without the
columns the outline gives them. The style drew a heading for every row that
showed a child: a note logged on a list item turned it and its Logbook into
headings, and a heading lost its look once its items were completed and hidden.
The bullet asked whether the main pointer can hover, which is a finger on a
tablet with a mouse beside it, and which some phones answer with a touchpad they
do not have.

## Decision

- The nearest of the page and the pages above it that has a view or `columns`
  decides. The page is in Read when that one has `view: read`, also beside
  `columns`.
- An item is a heading when it has a child other than a Logbook, shown or not. A
  Logbook is never a heading. An item with only a Logbook and no note is a list
  item, and its Logbook stands under its text with no rule beside it.
- A heading whose items are all hidden shows nothing under it and has no arrow,
  since there is nothing to unfold.
- The bullet follows the pointer that moved or pressed last. A mouse or a pen
  brings it out beside the row it points at, and a touch puts it away.

## Consequences

- No bullet shows until the pointer first moves over the page.
- The bullet of the row under a resting mouse stays away after a touch until the
  mouse moves again.

## Options considered

**`any-hover` in the style.** Rejected: one word, and right on the tablet, but a
phone that reports a touchpad it does not have would keep its bullet.

**Hiding the Logbook in Read.** Rejected: a Read page shows what the outline
shows.

**"2/2 done" beside a heading whose items are hidden.** Rejected: the outline
shows no such count either.
