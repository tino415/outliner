# 128. A note is logged as a line in the item's Logbook

- **Status:** accepted, 2026-12-26
- **Extends:** [103](0103-a-logbook-child-logs-the-states-an-item-entered.md)
- **Applies to:** `src/logbook.ts`, `src/logNote.ts`, `src/keys.ts`,
  `src/board.ts`, `cli/run.ts`

## Context

A Logbook records the moves of an item and nothing else. What happened between
two moves, such as a PR opened or an answer awaited, had no place with a time.
People wrote it into the item's note, and agents added children to the item,
which filled it with events. Org mode keeps such a note in the same drawer as
the state changes (`C-c C-z`).

## Decision

- "Log a note…" asks for one line in the palette and files it as the first
  child of the item's `Logbook:`, titled with the note, with `:noted:`, the time
  in UTC to the minute as `2026-12-25 14:03Z`. Notes and moves share one list,
  newest first. The Logbook stays folded, and the caret or the mark stays where
  it was.
- Any item takes a note, whether or not its page logs moves. An item without a
  Logbook gets one, last and folded, as a move makes it.
- A note is a title, so it is at most 200 characters, a tag typed in it tags the
  line, and a date typed in it puts the line in date queries. The time is a
  property that date queries do not read.
- The key is Ctrl-J Z, and Cmd-J Z on a Mac. Outside an item the note goes to
  the page's own item, as Copy link copies the page's link. With several items
  selected the command refuses.
- A note on a mirror goes to the item it mirrors, since a mirror draws the
  children of its target.
- Home, Settings and its rows, `Checks:`, `_settings` and their rows, Help, a
  mirror of a deleted item, a sealed item, an item whose Logbook is sealed and
  anything inside a Logbook take no note. The rows under Settings, `Checks:` and
  `_settings` are read as entries, so a Logbook there would be one, and a Logbook
  inside a Logbook would log nothing.
- `outline log ITEM TEXT` writes the same line and prints its id, and refuses
  what the app refuses. `--note` gives the line a note of its own.
- A line records no author, and it fires no plugin or `outline watch` event, as
  nothing under a Logbook does.
- A board leaves a `Logbook:` out of its columns and cards, of a column's count
  and of the columns a card can move to, and Move up and Move down pass it. A
  card's own Logbook stays a row on the
  open card.

## Consequences

- An agent can log its events on a todo and leave the todo's children to the
  plan: `outline show` hides the lines unless `--logbook` is given.
- `outline find` and the app's search list note lines, as they list the lines of
  moves.
- Nothing changes in how the outline is stored: a line is an item with one
  property. A device still on an older app draws it as a plain row.
