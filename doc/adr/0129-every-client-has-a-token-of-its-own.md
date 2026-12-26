# 129. Every client has a token of its own, kept under Settings / Clients

- **Status:** accepted, 2026-12-26
- **Supersedes:** in [11](0011-sync-through-a-server-every-client-keeps-a-copy.md),
  the one token every device shares; in
  [13](0013-a-dependency-free-node-server-with-sqlite.md), "Losing the token
  means setting a new one in the environment and on each device"; in
  [70](0070-settings-holds-bookmarks-and-capture-templates.md), that Settings
  may be made private
- **Amends:** [15](0015-remote-changes-reset-undo-history.md), for a client row
  added elsewhere
- **Applies to:** `server/clients.ts`, `server/budget.ts`, `server/app.ts`,
  `server/store.ts`, `src/clients.ts`, `src/clientRules.ts`, `src/qr.ts`,
  `src/syncing.ts`, `src/sync/`, `cli/`

## Context

One token opened the whole outline to every device, script and agent. It could
not be taken from one of them: a new value cut off all of them at once, and
nothing said who had used it.

## Decision

**A client is an item under Settings / Clients.** Clients is a kept heading as
in record 70, with an About. The text of a row is the client's name and its id
is the client's id. The property `manages: yes` lets the client change what is
under Clients. The server reads names and rights from the outline it stores, so
a rename, an undo and an offline edit work as on any item.

**The server keeps what must not sync.** A token is `otl_`, the row's id and 32
random bytes. The database holds its SHA-256, when it was last used, and
whether it was made with the shared token. Neither a token nor a pairing code
is ever written to the outline.

**A client gets its token in one of two ways.** A pairing code is ten
characters, works once and for ten minutes, and is traded at `POST /pair`, the
one call that needs no token. The app shows it with a QR code that holds the
link `?pair=<code>`, which opens the Sync dialog filled in. Nothing connects
without a tap, and a device that already syncs ignores the link, unless the
server refused its token. An integration that only takes a header value gets
the token itself, shown once.

**Deleting the row revokes the client.** The server forgets the token as soon
as the row is no longer a live item directly under Clients. Bringing the row
back does not bring back the token.

**The server refuses a batch as a whole**, and names the items:

- `403` when a client that does not manage touches anything under Clients, in
  the tree before the batch or after it. Folding a row passes;
- `409` when the batch deletes, moves or seals Settings or Clients, moves a
  paired row, or seals a row. Settings may still be reordered at the top level;
- `409` when it would leave no paired client that manages, once the shared
  token is retired.

The app asks the same rules before it records a step, so its queue does not
hold such a change. When one is refused all the same, the device drops it,
takes the server's values and says why.

**The shared token stays until it is retired.** `OUTLINE_TOKEN` reaches
everything and manages clients, as before. A device that holds it adds a row
named after its browser and system, trades the shared token for the row's own,
and marks the row as made with the shared token. Retire, in the line under
Clients, ends the shared token. The server stores the hash of the retired
value, so it stays dead across restarts. A new value in the environment works
again, which is the way back in when every managing client is lost.

**Each client has a budget** of 600 requests a minute and 500 MB of uploads a
day; a file the server already holds counts for nothing. Past it the server
answers `429` with the seconds to wait. Failed pairings share one budget of 60
a minute, since behind a proxy the server sees no caller address. A correct
code is traded even when that budget is spent.

**A client row added elsewhere joins every undo step.** Record 15 starts the
undo history over when a change from elsewhere arrives. Each device adds a row
on its first sync after the update, which would have cost every open tab its
undo. When rows added under Clients are all that arrived, they are added to
each step instead, so no undo takes them away either.

## Consequences

- Settings and Clients are in every outline and cannot be private. Bookmarks,
  Capture templates, Plugins and Shortcuts still can, one by one.
- Rights are synced data. A client that manages can hand itself anything, so an
  agent's row is made without `manages`.
- A copy of the shared token that leaked earlier can make itself a managing
  row. The mark on such rows is there to be checked before retiring.
- Revoking cannot be undone. The client has to be paired again.
- A client that lost its token is told only that the server refused it. The
  server cannot tell a revoked token from a wrong one.
- Tokens do not expire. The line under each row shows when it was last used.
- A device removed by another keeps the outline it already holds.

## Options considered

**A Clients dialog and a table on the server.** Rejected: every edit would need
a control of its own, and the outline could not show who has access. The cost
of rows is that rights live in synced data, which the refusals above guard.

**Client rows drawn from the server and never saved.** Rejected for the same
controls, and because an offline device could not show them.

**A signed token with its rights inside.** Rejected: it cannot be revoked
without the lookup it was meant to save.

**A library for the QR code.** Rejected: a pairing link needs one mode and a
few sizes. A test reads the drawing back with a decoder that is a development
dependency.
