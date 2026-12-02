# 91. An attachment's size comes from the server and is shown read-only

- **Status:** accepted, 2026-11-30
- **Extends:** [0028](0028-attachments-are-files-on-the-sync-server-by-hash.md)
  and [0072](0072-an-attached-file-is-a-child-item.md)
- **Applies to:** `server/app.ts`, `server/store.ts`, `src/sync/files.ts`,
  `src/fileSizes.ts`, `src/render.ts`, `src/style.css`,
  `src/attachmentLinks.ts`, `outline show`, `outline find` and `outline file`

## Context

An attachment child's title is a link to the file's hash, which says nothing
of how large the file is. Agents reading a todo fetched its attachments to
look at them, and a large mockup filled their context. Both the CLI and the
app needed a way to see a file's size before opening it, and the CLI a way
to save a file by the item that shows it, not by its hash.

## Decision

- The size is not stored in the outline. The sync server keeps the file, so
  it answers `GET /files` with the hash, size and type of every file, behind
  the token. Nothing in the outline can edit the size, and every file already
  on the server has one, so nothing is migrated.
- A server too old to list files answers 404, and no size shows. When the
  list cannot be read, `show` and `find` print without sizes.
- `outline show` and `outline find` print an attachment child's size after
  its title, as `[mockup.html](att:…)  1.4 MB`. The title itself stays as it
  is, so `edit` and the hash keep working. They ask `GET /files` once per
  command, and only when the output holds an attachment child.
- `show --json` and `find --json` give an attachment child a `size` field in
  bytes, outside its properties.
- `outline file ITEM [PATH]` saves the file of an attachment child. Without
  PATH it goes into a new temporary directory under its own name. It prints
  the path, then the size on a line of its own, and nothing else.
  `file HASH PATH` stays.
- No command prints an attachment's bytes.
- In the app an attachment child shows its size as a muted label after its
  title, where a folded item shows its child count. It is neither a chip nor
  a property: no click edits it and it is never a column.
- The app asks for the list after a sync round when an attachment in the
  outline has no size yet, at most every 30 seconds, and keeps the sizes in
  memory. The size goes into the row's display state, so the row is rebuilt
  when it arrives.
- Sizes read as `812 B`, `14 KB`, `1.4 MB`: units of 1024, one decimal under
  ten.

## Consequences

- A newly attached file shows no size until a sync after its upload.
- Links to attachments written in a note show no size; only the child does.
- `export --md`, `--opml` and `--json` keep the links as they are.
