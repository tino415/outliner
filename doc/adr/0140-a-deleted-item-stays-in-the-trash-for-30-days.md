# 140. A deleted item stays in the trash for 30 days and is then erased

- **Status:** accepted, 2027-01-02
- **Amends:** in [12](0012-merge-fields-by-hybrid-clock-order-by-fractional-position.md),
  that a deleted item keeps what it held: its mark is kept, its content is not;
  in [15](0015-remote-changes-reset-undo-history.md), that every remote change
  resets undo; in
  [94](0094-the-outline-has-a-schema-number-and-the-server-migrates-it-at-start.md),
  that a migration covers the whole outline: deleted items stay as they were; in
  [108](0108-a-query-is-a-node-type-only-a-query-node-is-a-view.md), that only a
  query node lists items on its page; in
  [111](0111-a-table-of-settings-drives-their-checks-hints-and-a-help-page.md),
  that Help is the only page made in code; in
  [132](0132-a-client-reaches-the-parts-of-the-outline-its-row-links.md) and
  [134](0134-the-app-holds-and-changes-only-what-its-client-reaches.md), that a
  limited client gets no deleted item and may bring none back; in
  [133](0133-an-attached-file-is-the-item-itself.md), that only undo brings a
  deleted item and its file back
- **Applies to:** `src/trash.ts`, `src/trashView.ts`, `src/syncing.ts`,
  `src/sync/`, `src/model.ts`, `src/queryView.ts`, `server/store.ts`,
  `server/reached.ts`, `server/files.ts`

## Context

Undo was the only way back for a deleted item, and only on the device that
deleted it, until that page was loaded again or a remote change reset its
history. The text stayed on the server and on every device for ever, where no
screen showed it. On a limited device undo did not work at all: the server told
it nothing of a deleted item and refused to take one back.

## Decision

**Trash is a page made in code, in the root after Help.** It is read-only,
never saved or synced, and takes no items. Its row has a bin for a bullet and
nothing under it. Only its own page lists the entries.

**An entry is an item with all that was deleted with it**, newest first. What
was deleted earlier, or by another client, is an entry of its own. It shows the
place it was in, when it was deleted and by which client. An empty row, an item
that only got another id and what the app made itself leave no entry.

**The list keeps still.** What is deleted while the page is open waits behind a
line that says how many. The search at the top looks through the entries and the
names of the clients.

**Put back returns an item under its own id**, so links, mirrors and bookmarks
work again, to its old place among its siblings. When an item above it is gone
too, a question offers the item with its path, which brings the items above back
alone, or the nearest place above that is still there.

**The server notes the client with each deletion** in the field `deletedBy`,
with the clock of the deletion. It refuses that field from a client.

**After 30 days an item is erased on the server and on each device.** Its text,
note and properties are emptied and its mark stays. The time runs from the
deletion, from the later move of an item under a deleted one, or from what
another device wrote in the item after that. Devices go by the server's time,
which comes with each answer, so a wrong clock erases nothing early. An emptying
has the clock of what it empties with a mark behind it, so every replica makes
the same one and any later edit wins over it.

**What is brought back after a day is written whole.** Another replica may have
erased it meanwhile, and its old fields would then lose. A device that gets an
emptying of an item it has brought back writes what that item holds again.

**Undo outlives both.** Neither the client of a deletion nor an emptying changes
what the outline shows, so neither resets undo.

**A limited client gets what was deleted in the part it reaches**, by any
client, and may bring it back. The nearest item above that is still there has to
be in its reach, with nothing left out on the way. A rule that leaves an item
out holds while the item is in the trash. It sees other clients as "another
client".

**An encrypted item stays encrypted in the trash.** What was deleted inside one
shows only with its key. An item put back inside an encrypted one is encrypted
there, and its readable copy is emptied on the server.

## Options considered

**The entries as items of the outline.** Rejected: every search, query and
plugin would have to leave them out, and one tap on Home could unfold hundreds
of rows.

**An entry in the ⋯ menu that opens a dialog.** Rejected: a page has an
address, a search and room for what is inside an entry.

**The client in a table of the server.** Rejected: no device could show it
offline.

**The client written by the device that deletes.** Rejected: a limited client
could name another one.

**A new id for what comes back.** Rejected: it breaks the links to the item.

**Dropping the mark with the content.** Rejected: a device that was offline for
long would bring the item back half-alive, as record 12 says.

## Consequences

- The first run erases what was deleted over 30 days before it.
- A deletion from before this record has no client and shows only when.
- An item deleted before a migration comes back in its old form.
- `fields_before_migration` keeps the text of erased items until the next
  migration replaces it.
- When the item above is erased, its name is too: the path shows "…" and only
  the nearest place is offered.
- Text deleted before its parent was encrypted stays readable on the server
  until its 30 days end. No device without the key shows it.
- What another device adds under an item gone for over 30 days shows only on a
  device with the whole outline.
- A file deleted before it was uploaded is lost once the app starts again.
- Nothing is erased by hand, and the CLI has no trash.
