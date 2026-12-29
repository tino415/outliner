# 135. A children: row under Checks: says what the children of its parent are

- **Status:** accepted, 2026-12-29
- **Extends:** [71](0071-a-checks-child-types-the-properties-under-its-parent.md),
  whose rows check properties only, and
  [125](0125-a-row-that-cannot-be-used-says-why-under-its-name.md)
- **Supersedes:** in
  [60](0060-bookmarks-are-the-children-of-a-system-item.md), that any other
  child of Bookmarks is its own destination
- **Applies to:** `src/checks.ts`, `src/bookmarks.ts`, `src/app.ts`,
  `src/capturing.ts`, `src/editing.ts`, `src/render.ts`, `src/board.ts`,
  `src/pluginHost.ts`, `cli/run.ts`

## Context

A plain item left under Bookmarks looked like a bookmark and opened itself, so
an item moved there by mistake was easy to miss. Nothing could say what a page
holds: `Checks:` typed the properties under a page and not the items.

## Decision

**A row `children: link` under `Checks:` asks that every direct child of the
page is a link.** A link is a title that is exactly one link to an item, whether
that item exists or not, or exactly one web address. `link` is the only shape. A
row with another word, a value under it, `unique` in front or a `children` row
above it is red and asks nothing. The children further down are free, and the
`Checks:`, `Logbook:` and About items of a page are never asked, nor its
`_settings` and what the app writes under that and under a `Logbook:`.

**Bookmarks has the rule built in**, as a setting has its fixed values
(ADR 111): no device writes a row, so nothing syncs.

**An action that puts a wrong child there is refused, typing is not.** One
function compares the outline before and after a step. The app asks it in
`commitAs`, beside the limits of a client (ADR 129), and the CLI in
`Outline.save`, so a toast and a command say the same sentence and nothing
changes. A plugin's call fails with that sentence, as one that writes to a
read-only item does, so a plugin never gets the id of an item that was not
added, and one that does not catch it shows it as a toast. What is typed in the
row passes, because a half-typed link is not a link yet, and the row says what
is wrong once the caret leaves it. One line pasted into the row is refused when
it turns a right child wrong, an empty one included; pasted into a half-typed
link it passes, and so does text dragged into the row.

**A wrong child is shown, never repaired.** One that was there before the row,
or that arrives by sync, is red with the reason under its name, a mirror and a
column, a card or a row of a card on a board included. A row of a query's
results shows nothing. It can be retyped, moved away and deleted; a step that
makes a second one, such as Duplicate or Enter in its middle, is refused. A
page that is imported, copied or made public comes with the children it had.
Undo and redo are not asked. An empty title passes, as an empty value does, but
a mirror does not.

**Only a link is a bookmark.** A plain item, a query, a mirror and an empty item
under Bookmarks are not in the jump palette, and their digit opens nothing.

**A toast shown while a dialog is open is drawn above it**, since a refused
capture keeps its dialog and its text. One with a button stays below, because
nothing outside an open dialog takes a click.

## Consequences

- A property named `children` can no longer be checked: its row is read as a
  shape.
- A device or a CLI of an older build still puts anything there, and the server
  takes it. It then shows red on the devices that know the rule.
- A query under Bookmarks no longer works as a bookmark that moves. A link to
  the query does.
- A shape that needs more than the title, such as an item type, has a place to
  go, and none is built.
