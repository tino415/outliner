# 90. The storage warning counts the outliner's own bytes

- **Status:** accepted, 2026-11-30
- **Supersedes:** the quota warning of
  [0048](0048-the-outline-and-sync-state-live-in-indexeddb.md), "After each write
  the app asks `navigator.storage.estimate()` and shows a warning once per page
  load when usage passes 80% of the quota"
- **Applies to:** `src/stateStore.ts`, `src/attachments.ts`, `src/app.ts`

## Context

A Safari web app showed the 80% warning with about 30 MB stored. Its
`estimate()` gave a quota of 597 GB and a usage of 4.26 GB, and one small edit
raised the usage by 352 MB.

WebKit does not report the bytes on disk. It counts usage down from the space
it granted to writes: every IndexedDB put takes its full size off, and
overwriting a key gives nothing back. It recounts from disk only when the grant
runs out or its storage process restarts. The app writes the whole outline and
the whole sync state on every change, so the usage it reports climbs by both
sizes per change, whatever stays stored.

## Decision

Once per page load, after the outline has loaded, the app compares its own
bytes with the quota from `estimate()` and warns at 80%. Its own bytes are the
stored outline and sync state as UTF-8 JSON plus the size of every file in
`outliner-lab-files`. The usage from `estimate()` is not read, and saves no
longer check.

## Consequences

- The warning no longer follows the browser's accounting, so it stays quiet
  in Safari after many edits.
- Space other origins or the browser's own overhead take is not counted; a
  quota that shrinks with free disk space, as in Chrome, still lowers the line.
- Storage that fills during a long session is noticed only at the next load,
  or by the toast of a failed save.
- Counting reads the outline and sync state once more at startup.
