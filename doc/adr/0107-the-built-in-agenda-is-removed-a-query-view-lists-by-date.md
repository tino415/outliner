# 107. The built-in agenda is removed; a query view lists by date

- **Status:** accepted, 2026-12-11
- **Supersedes:** [37](0037-a-built-in-agenda-lists-items-by-date.md)
- **Applies to:** `src/queryView.ts`, `src/listedRow.ts`, `byDate` in
  `src/query.ts`, the listing branch of `render` and the editing actions it
  turns off in `src/editing.ts`

## Context

ADR 37 added the agenda as a first step towards items with a query. Query
views (ADR 44) came after it, borrowed its rows and, with `:group: date`,
its sections by date. The agenda was then a second, fixed page doing what a
query view does, with code, a menu entry and a key of its own.

## Decision

- The agenda page, its ⋯ menu entry and Ctrl-J G go. `#agenda` is no longer
  a page: an old link opens Home, as a link to an item that is not there does. Ctrl-J G is left
  unbound, and `Agenda` is no longer a command name, so a Shortcuts row
  titled Agenda is refused with "no command has this name".
- Close to what it listed is a query view the outline holds:

  ```text
  :query: is:open date:<=+7d OR is:open #todo
  :group: date
  ```

- Query views keep what they borrowed from the agenda: rows edited and
  completed in place, the path link under each row, a bullet that zooms in,
  and keys that would move an item doing nothing there, on the phone
  toolbar too.
- What query views share is named after listing, not after the removed
  page: the `#listing` element, `listedRowHtml` in `src/listedRow.ts`, the
  `listed-*` classes and `inListing` in the editing context.
- Migration 2 keeps its `agenda` to `Agenda` pair: migrations are history.

## Consequences

- No outline gets a view in place of the agenda; whoever used it adds the
  query above to an item.
- That query lists more than the agenda did: `#todo` items dated beyond the
  week, and an item with a passed date and a later one, under its later
  date. Within a day, a view by date orders timed items by their time,
  untimed ones after them, as the agenda did.
- The agenda's own wording goes with it: its date range line under the
  title and its hint on how to date an item when nothing is listed. An
  empty query view says what it looked for instead.
