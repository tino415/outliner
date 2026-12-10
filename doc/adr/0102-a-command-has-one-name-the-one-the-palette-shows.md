# 102. A command has one name, the one the palette shows

- **Status:** accepted, 2026-12-10
- **Supersedes:** the stable-name paragraph of
  [40](0040-shortcuts-are-set-on-an-item-in-the-outline.md) (a stable id
  beside each label, shown in the help). The rest of 40 stands.
- **Applies to:** `COMMAND_NAMES` in `src/shortcuts.ts`, the binding table and
  Keyboard shortcuts in `src/keys.ts`, migration 2 in `src/migrations.ts`

## Context

Each settable command had two names: an id such as `toggle-sideways`, which
a Shortcuts row (ADR 96) or a `shortcuts: on` property had to use, and a
label such as Show this page as a tree, which the palette and Keyboard
shortcuts showed. The two drifted apart, and setting a key meant reading the
grey id in Keyboard shortcuts instead of the words one already knew from the
palette. Copy link had two labels on one id.

## Decision

- A command's name is the text the palette, the slash palette, the Ctrl-J
  panel and Keyboard shortcuts show. `CommandName` is the union of those
  names; a binding has no label of its own. Keyboard shortcuts shows no ids.
- A Shortcuts row's title is compared with the names exactly, after
  trimming, as before: `Show this page as a tree` sets the command,
  `show this page as a tree` and `toggle-sideways` are refused with "no
  command has this name".
- The names are the palette's text as it was, except five:
  - `Agenda: overdue, today and the next 7 days` is `Agenda`
  - `Set the kind (Question:, Needs you: …)` is `Set the kind…`
  - `Select all items (press twice)` is `Select all items`
  - `Copy link to this item` and `Copy link to this page` are `Copy link`
  - `Make private…` is `Encrypt…`, in the item menu too, and its key picker
    asks `Encrypt with the key…`
- The words cut off show as a grey hint after the name in Keyboard shortcuts
  only.
- Copy link is one command: the item's link in an item or on a mark, the
  page's link otherwise. While an item is edited the palette also lists the
  ⋯ menu's Copy link to this page, which takes no key of its own.
- A name is stable. A later rename takes a migration that renames it in the
  stored rows.
- Migration 2 renames a Shortcuts row titled with an old id to the name,
  keeping its key. It leaves an item with `shortcuts: on` as it is.
- On an item with `shortcuts: on` a property key, which is one lowercase
  word, sets the command whose name is that word in any case: `bold: Mod+g`
  sets Bold. A command whose name has several words can be set only by a
  Shortcuts row.

## Consequences

- A row is written in the words one sees, and Keyboard shortcuts is one
  column of names and keys.
- Every device asks for one reload after the release, as after any
  migration.
- The old ids live on only in migration 2's own table, which no later rename
  touches.
- Renaming a command in the palette is no longer free: it is a migration.
