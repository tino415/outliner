# 125. A row that cannot be used says why under its name

- **Status:** accepted, 2026-12-23
- **Amends:** [106](0106-shortcuts-are-a-tree-of-keys-each-with-a-command.md),
  "A row that cannot be used shows red, with the reason when pointed at",
  and [71](0071-a-checks-child-types-the-properties-under-its-parent.md),
  "show red with the reason"
- **Applies to:** `src/render.ts`, `src/keyTree.ts`, `src/checks.ts`,
  `src/editing.ts`, `src/model.ts`, `src/style.css`

## Context

A Shortcuts row that could not be used turned red and gave its reason only
as the tooltip of its text. A touch screen never shows a tooltip, so on a
phone a red row said nothing, and on the Mac the reason was found only by
pointing at the row. A row with a command and no name was skipped without a
mark at all. A mistyped row under `Checks:` gave its reason the same way.

## Decision

- A row with a problem, under Shortcuts or under a `Checks:`, shows the
  reason as a red line under its name, on every screen. The line is drawn
  from the row and never saved.
- A row under Shortcuts or a check is drawn again when the caret leaves it,
  so the line goes once the row is put right.
- A key the app keeps already says why in its note; when the reason is that
  note, no second line repeats it.
- The tooltip stays, for a mouse.
- A Shortcuts row with a command and no name is refused with "the key has no
  name". A row with no name and no command is one being written and stays
  unmarked.

## Consequences

- About Shortcuts says a row that cannot be used is marked red, with the
  reason under its name.
- A red row met later, after any toast is gone, still says what is wrong.
- A mirror of a red row and a red row zoomed in as the page title stay red
  without the line.
