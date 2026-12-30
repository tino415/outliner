# 136. A Read view shows a page as headings and whole notes

- **Status:** accepted, 2026-12-29
- **Supersedes:** part of [0131](0131-an-opened-page-shows-its-own-note-whole.md)
- **Applies to:** `src/readView.ts`, `src/model.ts` (`isRead`), `src/board.ts`,
  `src/style.css`

## Context

A report kept in the outline is read, not edited: its titles are the headings
and its notes the text. The outline cuts each note at three lines, so reading
the page meant opening its items one by one. Record 0131 said that opening an
item is the only way to read its note whole, with no command or menu entry for
it, and turned down showing notes whole everywhere.

## Decision

- Read is a fifth view, saved on the page as `view: read` like a Board, a Tree
  and a Map, with a button in the View row and a command. It shows the note of
  every row whole. The other views still cut a note in a list at three lines.
  The page's own note is cut while a search is on, as 0131 says.
- An item with children is a heading, large at the top level, smaller at the
  second and a bold line below that, with its children behind a rule. An item
  with a note is a bold line over its paragraph. Only an item with neither
  children nor a note draws a dot.
- The rows are the outline's own and only their style differs, so taps, keys,
  swipes, search and selecting work as they do there. A heading folds from an
  arrow at its right edge.
- Bullets are not drawn, except those of a mirror, which are its link to the
  original. With a mouse the bullet shows in the margin beside the row under
  the pointer. Where no bullet is drawn, the item menu opens beside the text.
- Read is the one view a page takes from a page above it. Records 0031 and 0082
  keep a view on its own page, but a section opened from a report is still the
  report. A page takes Read from the nearest page above that has a view, unless
  it has a view or `columns` of its own.
- Outline clears the page's `view`. Where the page would then take Read from
  above, it writes `view: outline` instead, and the pages under it follow.
- Read shows no number columns: a number is a chip under its row.

## Consequences

- An agent sets `view: read` on a report before it is opened, and the choice
  reaches every device.
- A device limited to part of the outline does not see a `view` above its
  reach, so a section under such a Read page is an outline there.
- A device that may only read the outline cannot switch a page to Read.

## Options considered

**No cut in the outline.** Rejected again, as in 0131: titles are harder to
scan when every note is whole.

**A setting of the device instead of the page.** Rejected: a report should open
readable wherever it is opened, and a list of tasks should not.

**Markup of its own for a Read page.** Rejected: every tap, key and swipe would
have to be built a second time for it.
