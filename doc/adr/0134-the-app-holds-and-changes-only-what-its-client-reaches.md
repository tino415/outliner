# 134. The app holds and changes only what its client reaches

- **Status:** accepted, 2026-12-29
- **Extends:** [132](0132-a-client-reaches-the-parts-of-the-outline-its-row-links.md)
- **Amends:** in [11](0011-sync-through-a-server-every-client-keeps-a-copy.md),
  that connecting a device adds its outline to the server's or takes it back; in
  [129](0129-every-client-has-a-token-of-its-own.md), that a device connects
  without the server saying who it is; in 132, that a limited device stops
  syncing, that a limited client is answered in full after any change, and that
  it keeps what it read before
- **Applies to:** `src/syncing.ts`, `src/sync/limitedAnswer.ts`,
  `src/clientRules.ts`, `src/clients.ts`, `src/bookmarking.ts`, `src/render.ts`,
  `src/listedRow.ts`, `src/board.ts`, `server/reached.ts`, `server/store.ts`

## Context

Record 132 limited a client to parts of the outline or to reading. The CLI
worked with that. The app wrote a whole outline, so a device whose client was
limited stopped syncing.

## Decision

**A limited answer is the whole outline of the device.** What the answer lacks
goes from the page, from search and from the browser's storage, with the unsent
changes to it. An item made here and not sent yet stays while it hangs in the
reach. A device whose reach shrinks therefore ends in Synced and not in a
rejected queue.

**The device refuses what the server would refuse**, before it is queued, and
says "Outside what this device reaches" or "This device only reads". The editors
ask one rule and every step into the history passes one guard, as record 129 has
it for Clients. A move is refused when either end is outside. A change that still
reaches the server and is refused, since the rights changed meanwhile, is dropped
for the server's values.

**An item above the reach is shown in grey.** It is in the outline only so that
the tree hangs together. It can be opened, folded and found. On a device that
only reads every item keeps its colour, since grey would then say nothing.

**Folding an item the device may not write stays on the device.** Folding is
how one reads a long outline, and the server takes no change to such an item.

**Connecting as a limited or read-only client replaces the device's outline.**
Nothing of the old one is sent, and there is no "Add mine back". When the device
holds items, the Sync dialog says so and waits for a second tap. Connecting asks
the server who the device is first, and fails when it gets no answer.

**A limited device makes no kept headings.** Settings may be there, outside its
reach. The device runs on the built-in shortcuts and lacks the bookmarks,
templates and plugins kept there. Those in what it reaches work as anywhere.

**The undo steps from before a change of rights are gone**, since they would
bring back what the device may no longer hold or write.

**The server answers a limited client only when it has to.** The answer is empty
unless a change since the client last asked touches an item it reaches or one on
the path above, moves or deletes any item, or is under the client's own row.
Otherwise every key typed anywhere would send each limited client all it reaches.

## Consequences

- Deleting an item that holds a left-out one is refused only by the server, since
  the device knows how many are left out and not which. The item comes back with
  the next sync.
- A limited client cannot bring back an item it deleted once the deletion is
  synced.
- A device that lacks Settings follows no change of a shortcut.

## Options considered

**Hiding the items above the reach** and showing the reached ones at the top.
Rejected: two subtrees with the same name could not be told apart, and a link to
an item above would lead nowhere.

**Keeping the refused edits on the device.** Rejected: they would never sync, and
the outline would differ from the server's with nothing saying where.
