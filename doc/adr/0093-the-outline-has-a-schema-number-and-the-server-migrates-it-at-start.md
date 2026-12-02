# 93. The outline has a schema number and the server migrates it at start

- **Status:** accepted, 2026-12-02
- **Applies to:** `src/migrations.ts`, `server/store.ts`, `server/app.ts`,
  `src/sync/protocol.ts`, `src/sync/client.ts`, `src/sync/privacy.ts`,
  `src/syncing.ts`, `src/stateStore.ts`, `src/storage.ts`, `src/transfer.ts`,
  `cli/run.ts`
- **Supersedes:** the lifting of note lines and tags on every start and every
  CLI write of [32](0032-properties-are-a-field-of-their-own.md) and
  [67](0067-tags-are-a-property-shown-after-the-title.md); for later
  migrations, the "run once by hand" of
  [72](0072-an-attached-file-is-a-child-item.md)

## Context

A change to how the outline is stored was made in one of two ways. Either
every app start and every CLI write rewrote the whole outline (`liftTags`,
`liftNoteProperties`), forever, because a build on some phone could still
write the old form. Or a command was run by hand once every pin was live
(`outline lift-attachments`). Neither knew which form an outline was in.

## Decision

- A migration is a function from an outline to an outline, appended to
  `MIGRATIONS` in `src/migrations.ts`. The schema of a build is the length of
  that list. Migration 1 is the last run of `liftNoteProperties` and
  `liftTags` over the whole outline.
- The server migrates its own copy when it starts, in one transaction: it
  copies every field into `fields_before_migration`, replacing the copy of the
  migration before, writes the migrations' changes and stores the schema in
  `meta`. A migration that throws leaves the database as it was and the server
  exits with the error. A server older than its database refuses to start.
- A migrated field is stamped just after the write it rewrote: the latest
  clock among the fields the migration changed on that item, cut at `+`, then
  `+` and the migration number in four digits. An edit a device made later
  and had not sent still wins. A new item takes the clock of the item it was
  made under.
- Each request names the build's schema, a missing one being 0, and each
  answer the outline's. The server refuses a request of another schema with
  409 before it takes or sends anything. The client merges nothing from an
  answer that names no schema.
- A build older than the outline shows "This app is older than the outline.
  Reload it to sync again; edits made here are kept and sent then.", looks for
  the new version at once, and keeps its unsent edits for after the reload.
  A tab that finds a stored copy above its build stops saving, syncing and
  copying, and offers Reload.
- Each device runs the migrations once over its own outline after its first
  sync on a new schema, as an edit with its own clock. It clears the undo
  history, as a change from another device does, so no undo brings the old
  form back. That covers the edits it had not sent and the private items the
  server cannot read. It waits while an item is being typed in. A seal
  carries the schema it was sealed at; opening an older one runs the
  migrations again on that device. Until the run, the outline the device
  stores names the schema it was last run for.
- An outline that is not synced is migrated when it loads, a JSON export when
  it is imported. A JSON export from a newer build is refused.
- After migration 1, text is lifted only where it is written: leaving an
  editor, an import, a capture, a plugin's write, and the items a CLI command
  changed.
- The CLI migrates nothing. A CLI older than the outline exits 1 and asks to
  be updated.
- Going back past a migration is done by hand and loses what devices had not
  sent:
  1. On the server: stop the unit, put `fields_before_migration` back as
     `fields`, set the schema in `meta` back, and pin the commit before.
  2. On each device: clear the site data and connect again.

## Options considered

**Migrations in clients only.** Each client would migrate what it reads.
Rejected: every client, including old CLI pins, would have to know every
form forever, which is the rewrite on every start again.

**A command run by hand once every pin is live.** Rejected: it is a step to
forget, and nothing stops a build that writes the old form from running
after it.

**A build reading more than one schema.** Not now: the server compares
schemas for equality. Widening it later changes that comparison and what a
request names, not the migrations.

## Consequences

- A release with a migration needs no backup step; the server keeps its copy.
- Between the release of a migration and the CLI pin going live, `outline`
  commands fail with the CLI's sentence.
- Builds from before this record send no schema and count as 0: one release
  brings the mechanism and migration 1 together.
- Once released, a migration is never edited; a correction is the next one.
