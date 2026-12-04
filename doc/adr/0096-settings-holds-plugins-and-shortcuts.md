# 96. Settings holds Plugins and Shortcuts, and a Shortcuts row sets a command's keys

- **Status:** accepted, 2026-12-04
- **Extends:** [40](0040-shortcuts-are-set-on-an-item-in-the-outline.md)
  and [70](0070-settings-holds-bookmarks-and-capture-templates.md)
- **Applies to:** the table of kept items in `src/model.ts`,
  `src/shortcuts.ts`, the help dialog in `src/keys.ts`, the empty list of
  ⋯ → Plugins in `src/pluginHost.ts`

## Context

Settings held Bookmarks and Capture templates. Plugins and shortcut
settings were still found anywhere in the outline, with no home and nothing
next to them saying how they work. Setting a shortcut meant one property per
command on an item with `shortcuts: on`, which reads as a long note rather
than a list.

## Decision

- Two more kept headings sit under Settings, after Capture templates and in
  this order: Plugins (`plugins`), made with `plugin` as its one column, and
  Shortcuts (`shortcuts`), made with `key` as its one column. They are kept as
  ADR 70 keeps Capture templates: fixed title, no note, no completion, cannot
  be deleted or leave Settings; their properties, folding and children stay
  editable. The sync server drops a write that renames them, gives them a note
  or completes them, and keeps the rest of the push.
- Each has an About defined in code, About Plugins (`about-plugins`) and About
  Shortcuts (`about-shortcuts`): read-only, never saved or synced, first under
  its heading and folded on load.
- A plugin is still any item with a `plugin` property, anywhere; Plugins is
  its home by default. Nothing is moved.
- A direct child of Shortcuts is a row: its text, trimmed, names a command,
  and its `key` property holds the keys, read as ADR 40 reads a value. A row
  with an empty key sets nothing and is not refused; a row whose text is no
  command is refused with "no command has this name". About Shortcuts and a
  `Checks:` child are not rows. A completed row still counts.
- An item with `shortcuts: on` still works anywhere. When two settings name
  one command, the first in outline order wins, the rows counting at the place
  Shortcuts has in the outline.
- No migration: each device makes a missing heading after its first sync, as
  Capture templates was made.

## Consequences

- Help ends by pointing at Settings → Shortcuts first and the
  `shortcuts: on` item second; the empty list of ⋯ → Plugins says where to
  keep plugins.
- A device that has not been updated can still delete or rename either
  heading; the next device of this build makes it again or puts its title
  back.
- `outline set "Settings/Shortcuts" tag …` now sets a property on the kept
  heading, which is no setting unless the heading has `shortcuts: on`; the
  README shows adding a row instead.
- An item of one's own titled Shortcuts or Plugins under Settings stays where
  it is, beside the kept heading of the same title, and keeps working; a path
  through Settings to that title then matches two items until it is renamed,
  or its settings are made rows and it is deleted.
