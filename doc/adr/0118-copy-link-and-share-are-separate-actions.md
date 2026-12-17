# 118. Copy link and Share are separate actions

- **Status:** accepted, 2026-12-17
- **Supersedes:** the share sheet rule in [0050](0050-links-to-items-and-the-link-base.md)

## Context

On a phone, Copy link opened the system share sheet. Copying an address to
paste elsewhere required another choice, even when using a keyboard shortcut.

## Decision

Copy link always copies the address and shows "Link copied". The menu,
palette and shortcuts keep their existing item or page target.

On coarse pointers with native sharing, the item menu offers Share beside
Copy link. Both use the same address. Share includes the plain item title
only when public. Cancelling leaves the clipboard alone. Other sharing
failures still fall back to copying the address.

## Consequences

The two actions share one row. On touch screens, Send to column and More
actions each open a list in the same menu. Choosing a destination or a
secondary command takes one extra tap.
