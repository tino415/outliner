# 124. What a search for an id reads and shows

- **Status:** accepted, 2026-12-23
- **Applies to:** `itemNamedBy` in `src/itemLink.ts`
- **Extends:** [0065](0065-a-search-for-an-items-id-finds-that-item.md)

## Context

65 dropped everything up to `#/` and decoded `%` escapes in any query. A query
such as `c#/help` then named the Help item, and a bare id holding a `%` sign
was never found, because decoding it threw.

## Decision

- A query is a link when it starts with `#/` or with an address that has a
  scheme (letters, then `://`, in any case). Only then is the part before `#/`
  dropped.
- `%` escapes are decoded only in a link. A bare query is compared as typed.
- An address written without a scheme, such as `example.test/#/<id>`,
  searches as text.

## Consequences

- Every link the app copies starts from `link-base` or the opened address, so
  each still names its item.
- A bare id holding a `%` sign names its item.
