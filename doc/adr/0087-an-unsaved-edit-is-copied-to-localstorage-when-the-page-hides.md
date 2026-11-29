# 87. An unsaved edit is copied to localStorage when the page hides

- **Status:** accepted, 2026-11-29
- **Supersedes:** the last consequence of
  [0048](0048-the-outline-and-sync-state-live-in-indexeddb.md), "Saving on `pagehide`
  is asynchronous and the browser may drop it"
- **Applies to:** `src/unsavedCopy.ts`, `src/storage.ts`, `src/syncing.ts`,
  `src/loaded.ts`, `src/app.ts`

## Context

Since the outline and the sync state moved to IndexedDB
([0048](0048-the-outline-and-sync-state-live-in-indexeddb.md)), a write still under way
when the page unloads may be dropped. A test that typed and reloaded at once
lost the edit 3 times in 20. The synchronous localStorage write before it could
not lose it.

The whole outline cannot go back to localStorage: a real one is 5.7 MB, over
the cap.

## Decision

On `pagehide`, and when the tab is hidden, the tab copies what IndexedDB may not
hold yet to localStorage, synchronously, under a key of its own,
`outliner-lab:unsaved:<tab>`. It writes the copy only while a write is waiting
or under way; otherwise it removes its key. Startup reads every such key with
the stored values.

- **Synced:** the copy is the queue of unsent changes and the server it is for.
  At startup the changes are merged into the replica and queued again, by their
  clocks as any other change, so it does not matter whether IndexedDB or
  another tab holds something newer. A copy for another server is dropped.
- **Not synced:** the stored outline carries a save number, counted up by each
  write. The copy holds the items that differ from the stored outline, null for
  a removed one, compared by identity
  ([0002](0002-immutable-document-rerender-on-structure.md)), and the numbers
  it applies on: the stored outline's, and the one of the write under way,
  since that write may still commit as the page unloads. Until the write has
  read the stored number its own is taken to be the next. At startup the newest
  copy whose numbers hold the stored one is laid over it, as a tab's save
  replaces the outline before it; any other number means IndexedDB won and the
  copy is dropped, and so is an older copy. When IndexedDB cannot be read at
  startup the copies are left for a later start. While the device
  syncs such a copy is dropped, as the stored outline is ignored
  ([0018](0018-tabs-are-replicas-that-share-stored-state.md)).

A key read at startup is removed once an IndexedDB write holding it has
committed, and at once when it is dropped. A tab removes its own key when the
write it covered has committed and nothing is left to write.

## Options considered

**Copying the whole outline.** Rejected: a real outline passes the
localStorage cap.

**A "newer than" rule by time against the stored outline.** Rejected: the
clocks already order synced changes, and for an unsynced outline the save
number says exactly which outline the copy was made from.

## Consequences

- With nothing unsaved no key is left; after typing a copy is under 1 KB for a
  synced device, about 100 bytes per field plus its text.
- A copy too big for localStorage is skipped, and the loss
  [0048](0048-the-outline-and-sync-state-live-in-indexeddb.md) accepted applies again.
- An open tab sees a closed tab's copy only after a reload.
