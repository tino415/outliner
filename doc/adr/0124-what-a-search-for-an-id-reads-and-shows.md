# 124. What a search for an id reads and shows

- **Status:** accepted, 2026-12-23
- **Applies to:** `itemNamedBy` in `src/itemLink.ts`, `search` in
  `src/search.ts`, `searchResults` in `src/navigation.ts`
- **Extends:** [0065](0065-a-search-for-an-items-id-finds-that-item.md)

## Context

65 dropped everything up to `#/` and decoded `%` escapes in any query. A query
such as `c#/help` then named the Help item, and a bare id holding a `%` sign
was never found, because decoding it threw.

An item found by its id showed with its ancestors only, so it drew as a leaf
even when it had children.

Rows edited earlier in a search stayed under "Not on this page", over a summary
that says the named item is not there: after an undo, or after completing the
found item with completed items hidden.

## Decision

- A query is a link when it starts with `#/` or with an address that has a
  scheme (letters, then `://`, in any case). Only then is the part before `#/`
  dropped.
- `%` escapes are decoded only in a link. A bare query is compared as typed.
- An address written without a scheme, such as `example.test/#/<id>`,
  searches as text.
- An item found by its id shows its children as on its own page: completed
  ones hidden while Show completed is off, and nothing under a folded child.
  The found item opens even when it is folded, since no fold can be opened
  during a search. It stays the only match.
- A text match still hides the children that do not match.
- While the summary reads "Not on this page", the tree under it is empty, and
  a row focused meanwhile is not kept for later in the search.

## Consequences

- Every link the app copies starts from `link-base` or the opened address, so
  each still names its item.
- A bare id holding a `%` sign names its item.
- A card found by its id on a board shows its children too, since the board
  reads the same `shown` set.
