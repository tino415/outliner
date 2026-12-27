# 132. A client reaches the parts of the outline its row links

- **Status:** accepted, 2026-12-27
- **Extends:** [129](0129-every-client-has-a-token-of-its-own.md)
- **Amends:** in [11](0011-sync-through-a-server-every-client-keeps-a-copy.md),
  that every client keeps the whole outline; in
  [12](0012-merge-fields-by-hybrid-clock-order-by-fractional-position.md), that
  any clock is taken; in
  [28](0028-attachments-are-files-on-the-sync-server-by-hash.md), that a token
  opens every file; in
  [39](0039-outline-watch-polls-the-sync-endpoint.md), that a poll brings only
  what is newer
- **Applies to:** `src/sync/reach.ts`, `server/reached.ts`, `server/store.ts`,
  `server/clients.ts`, `server/app.ts`, `src/sync/protocol.ts`,
  `src/clientRules.ts`, `src/syncing.ts`, `cli/run.ts`, `cli/watch.ts`

## Context

Record 129 gave every client a token that can be revoked. Each of them still
read and wrote the whole outline, so an agent that works on one project could
also read a diary.

## Decision

**A client's row says what it reaches.** A child `Only: <link>` limits the
client to that item and what is under it, and several add up. A child
`Except: <link>` leaves an item and what is under it out, also when an Only
inside it links something. Without an Only the client reaches everything. The
property `access: read` stops it from writing.

**A rule counts only with a link by id**, the kind the link picker writes. A
link by title would hand the client whichever item takes that title next. An
Only without a usable link reaches nothing, so a mistake closes a client off
and never opens it. An Except without a usable link leaves nothing out. A rule
takes its first link only. The app says under a rule when it does less than it
seems to.

**The server works the reach out** from the tree it stores, and again whenever
the outline changes. Moving or renaming a linked item keeps the reach, and
deleting it ends it. A limited client gets:

- every field of the items it reaches;
- the text, parent and position of the items on the path above them, so the
  tree hangs together;
- nothing under Clients, whatever its rules link.

**An answer to a limited client holds all it reaches** and says `limited`, once
anything in the outline changed since the client last asked. An item can leave
a client's reach without a change of its own, and only a whole answer shows
that. When nothing changed the answer is empty, as before. A build says with
`knowsLimits` that it takes such an answer. To one that does not, a refusal
names no items, since it would drop its edits to them and never get the items
back.

**The server refuses a batch as a whole** with `403` and names the items, when
one of them is outside the reach before the batch or after it. That covers
moving an item out, pulling one in and bringing a deleted one back. It also
refuses a change to the place of an item that an Only links, and the deletion of
an item that holds a left-out one, which the client cannot see. A client that
only reads gets `403` for any change.

**A client with a limit does not manage clients**, even with `manages: yes`, and
does not count as one when the shared token is retired. Otherwise it could take
its own limit away. The app refuses a limit on the row of the device in use while
that row manages, since the device could not undo it.

**A limited client gets the files its items link**, and those that a name on the
path above links. Any other answers `404`, the same as one the server lacks. It
may add files and deletes none.

**The server says who is limited.** `GET /client` names the reached subtrees,
and only counts the left-out ones. The CLI prints this in `outline whoami` and
names the items of a refused change. The app still shows and writes a whole
outline, so a device whose client is limited stops syncing, keeps its edits and
says that this version needs a client that reaches everything and writes.

**A clock is refused when it is no stamp or runs more than a day ahead** of the
server, unless the outline already holds a later one. The last clock wins, so a
limited client could otherwise write a value nobody can change. A device whose
clock ran ahead gives its queued edits new stamps once the clock is right.

## Consequences

- A limited client asks for everything it reaches each time the outline changes.
  The reach is kept in memory until then, one per client.
- A client learns the names on the path above its items, and that something was
  left out.
- A file linked only inside a private note is not served to a limited client,
  since the server cannot read the link.
- A client that knows the hash of a file can link the file from an item it
  reaches and then read it. The hash is no secret worth guarding: it comes from
  the content, or from a link the client has seen.
- A client stays limited while its only rule is an Except for a deleted item. An
  answer without a limit holds the fields of deleted items too, and with them
  what was left out.
- A client keeps what it read before its limit was set.
- A device whose clock is over a day ahead cannot sync until it is set right.

## Options considered

**A table of rights on the server.** Rejected in record 129 for rights as a
whole; the outline shows who reaches what.

**Sending only the changes, with a list of items that left.** Rejected: the
server would have to remember what each client held at each sequence number. An
answer is small when the reach is.

**Leaving out refused items and writing the rest of a batch.** Rejected: a move
is several changes, and half of one leaves an item without a place.
