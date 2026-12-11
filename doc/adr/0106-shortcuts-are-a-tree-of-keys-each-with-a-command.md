# 106. Shortcuts are a tree of keys, each with a command

- **Status:** accepted, 2026-12-11
- **Supersedes:** how Shortcuts is read in
  [40](0040-shortcuts-are-set-on-an-item-in-the-outline.md) (an item with
  `shortcuts: on`, one property per command) and in
  [96](0096-settings-holds-plugins-and-shortcuts.md) (a row named as a
  command with its keys in a `key` column). The rest of both stands.
- **Extends:** [66](0066-about-bookmarks-lives-in-code-and-bookmarks-is-fixed.md)
  (rows made in memory from code) and
  [26](0026-completed-last-is-a-display-order.md) (an order kept on display
  only)
- **Applies to:** `src/keyTree.ts`, the binding table in `src/keys.ts`, the
  default rows in `src/model.ts`, migration 3 in `src/migrations.ts`

## Context

A Shortcuts row named a command and held its keys as text: `Mod+j g`. One
had to learn a notation to write it, the defaults were nowhere in the
outline to read or change, and Mod meant ⌘ on a Mac and Ctrl elsewhere, so
a Mac's own Ctrl keys could not be set apart from ⌘.

## Decision

- Shortcuts is a tree of rows. Each row is one piece: a modifier (Ctrl,
  Cmd, Alt), a key, or a machine (Mac, PC). A key under a modifier is
  pressed with it; a key under a key is pressed after it. The `command`
  column says what a key runs, by the name the palette shows (ADR 102);
  `none` takes the key away.
- Mod is gone. Each key that was Mod's is a Ctrl row and a Cmd row; Cmd is
  ⌘ and works on a Mac only.
- A key is the character the press types: Shift with a is `A`, and
  whatever types 1 is `1`. Shift with a named key is one row, as
  `Shift+Tab`. The period and the brackets are read by where they sit, so
  Shift with `.` is the row `Shift+.`.
- A sequence starts under Ctrl or Cmd. `Ctrl → j → s` runs on Ctrl+j, then
  s with Ctrl let go; it does not run while Ctrl is held on s.
- A `Mac` or `PC` row under a key overrides the key's command on that
  machine: Ctrl+b is Bold on a PC and Back a character on a Mac.
- The default rows live in memory, as About does, and are saved only once
  changed. A row set back to its default is no longer saved. A default row's
  key cannot be renamed, deleted or moved out.
- The keys the app keeps, for the browser, the clipboard or the caret, are
  rows whose note says why, and refuse a command.
- Rows show in alphabetical order: About, then modifiers, then keys, `a`
  before `A`. Dragging a row among its siblings is refused.
- The `command` cell opens the value palette with every command and `none`.
- A row that cannot be used shows red, with the reason when pointed at.
- A character under Alt is refused, as Alt with it types a character on
  some keyboards (⌥ on a Mac, AltGr on Windows).
- Keys without Ctrl or Cmd (Enter, Tab, Shift+Enter, Alt+Shift+↑, `/`, `?`)
  stay in code and have no row.
- Migration 3 turns each row with a `key` column into tree rows, a Mod key
  under both Ctrl and Cmd, sets the command's own default keys to `none` as
  the old row replaced them, and removes the row, or only its `key` when it
  has a note or rows under it. A row none of whose keys can run the command
  (a kept key, a key that starts a sequence or has a Mac row) stays as it
  was, and the command keeps its keys. Shortcuts' columns become
  `command`. An item
  with `shortcuts: on` sets nothing any more.

## Consequences

- Every key the app comes with can be read and changed where it is set.
- A setting written by hand is a few rows instead of a notation; a mistake
  shows on the row itself rather than in a list in the help.
- Ctrl+n, t and w on a PC are the browser's, so Ctrl+n no longer moves to
  the next item there.
- A rename of a default key's path is a migration, as a command's rename is.
