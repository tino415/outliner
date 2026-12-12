# 111. A table of settings drives their checks, their hints and a Help page

- **Status:** accepted, 2026-12-12
- **Extends:** [66](0066-about-bookmarks-lives-in-code-and-bookmarks-is-fixed.md),
  [70](0070-settings-holds-bookmarks-and-capture-templates.md),
  [71](0071-a-checks-child-types-the-properties-under-its-parent.md)
- **Applies to:** `src/settingsHelp.ts`, `src/settingPlaces.ts`, the Help
  page in `src/model.ts`, `checksFor` in `src/checks.ts`,
  `src/propertyPicker.ts`, `src/propertyChips.ts`, `src/completion.ts`,
  `is:setting` in `src/query.ts` and `src/search.ts`, `settings` in
  `cli/run.ts`

## Context

The app reads about twenty property keys, `logging`, `view`, `at`,
`columns` and the rest, and gives them meanings that only the README
explains. Typing `:logging: mvoes` is accepted and does nothing. The Formula
help of a formula has no twin for a setting, and the reserved keys in
`SETTINGS` were a hand-kept list that had drifted from the keys read.

## Decision

**One table in code describes every setting key**: where it is written
(on a page, on one of its children, on a template, a bookmark, a plugin,
a Shortcuts row, an insert list, a query node, any item), what it does,
the values it takes with what each one does, and its Help section. The
reserved keys are the rows not marked plain; `type`, `query`, `group`,
`due` and `scheduled` have rows but stay ordinary properties.

**A row whose values are fixed is a built-in check** where its place
applies: `logging` takes `moves` or `nil`, `view` takes `board`, `tree` or
`map`, `at` takes `top` or `bottom`. It refuses in the app, in `outline
set` and in `outline capture --set`, and a bad value from sync shows red.
A `Checks:` the user wrote for the key wins.

**The table speaks wherever a key is set.** Property… offers the reserved
keys that apply to the item, each with its meaning; the value step hints
the meaning and lists the values with a line each, then About <key>…,
which opens the Help section. A setting chip says its meaning on hover.
Note completion after `:logging: ` offers the values with their meanings.
`outline settings [KEY]` prints the table.

**Help is a kept page after Settings**, built from the table and from a
section per feature: its note, Where you write it with a child per place,
What the app writes, and a folded Example. It is read-only, never saved or
synced, and cannot be deleted; the ids are named after section, key, place
and value, so a link to a line holds across builds.

**Help stays out of the way.** Its lines are left out of search, the link
picker, query views, backlinks, tag completion, exports and the CLI, except
on Help's own page, in a search with `is:setting` and in a query with
`under:Help`; `is:setting` lists the setting lines.

## Options considered

**Help as a website page.** Rejected: it would not follow the build, and
it is not there offline.

**Help saved and synced like About items.** Rejected: it would be written
by every device on every upgrade, and an old device would keep old lines.

**Reserving every key the app reads.** Rejected: `type`, `query` and the
dates are written by the user as any property and show their own chips.

## Consequences

- A new setting is one row; its check, hints, Help lines and CLI text
  follow, and a test fails when a key read has no row.
- `shortcuts` is no longer a reserved key; nothing read it.
- A Help line cannot be edited or moved; a link to it opens it.
