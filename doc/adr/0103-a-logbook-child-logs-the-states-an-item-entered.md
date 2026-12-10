# 103. A Logbook: child logs the states an item entered

- **Status:** accepted, 2026-12-10
- **Extends:** [31](0031-a-board-shows-children-as-columns.md) and
  [71](0071-a-checks-child-types-the-properties-under-its-parent.md)
- **Applies to:** `src/logbook.ts`, `src/events.ts`, `src/app.ts`, `src/board.ts`,
  `src/render.ts`, `src/style.css`, `cli/run.ts`

## Context

A move between columns overwrites the item's parent, so a card in Done no
longer says when it left Inbox or when it reached Review. Each field's clock
keeps only the last write. A table on the sync server could log every parent
write, but only the server would know it, and a reader would need a new
endpoint and a CLI flag to see it. Org mode keeps a state change as a line
inside the entry, in its LOGBOOK drawer, switched on per subtree by a
`LOGGING` property.

## Decision

- `:logging: moves` on a node makes its children states. `:logging: nil` on a
  state skips it. A `Checks:`, `_settings` or `Logbook:` child is not a state.
- An item added to a state, or moved into one from anywhere, gets a line in
  its own `Logbook:` child. That child is the item's last, made folded the
  first time; with two of them, made by two devices offline, the first takes
  the line. A blank item added to a state waits for its first move, since a
  child would keep it from being blank, and Backspace, paste and Enter treat a
  blank item as nothing yet.
- A line is a child titled with the state entered, newest first. It carries
  `:entered:`, the time in UTC to the minute as `2026-12-09 14:03Z`, and
  `:from:`, the link `[[id:<parent>][<its title>]]` to the parent it left; an
  added item has none, and nor has a card that left a private parent for a
  public place, whose title the link would publish. The time is a property,
  never a date in the title, which would put the line on the agenda. The key
  is not `at`, which is a setting of capture templates.
- The device that makes the move writes the line in the same change, in
  `commit` in the app and in `Outline.save` in the CLI. Undo takes both back,
  and two moves made offline both keep their line. A typing commit, undo,
  redo, a plugin's answer and a change from another device write none.
- A `Logbook:` and everything under it fire no plugin or `outline watch`
  event, so a line does not set off what a move sets off.
- A sealed item gets no line, since nothing can be written inside it; an
  unlocked private item's lines are sealed with it.
- `outline show` leaves `Logbook:` children out unless `--logbook` is given.
- Nothing is pruned: a line is an item to delete by hand, and a deleted item
  takes its log along. Moves made before this change stay unknown.

## Consequences

- The log syncs, undoes and seals as any item does, with no server table and
  no new endpoint.
- Each line is an item of a few synced fields, so a card that crosses six
  columns adds six items, which every device holds.
- A device that has not reloaded the app since this change writes no line.
