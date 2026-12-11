# 105. The palette acts on the mark or the selection it was opened on

- **Status:** accepted, 2026-12-11
- **Extends:** [33](0033-one-search-for-items-and-commands-and-a-prefix-key.md)
  and [97](0097-navigating-is-a-mode-with-a-mark-and-no-caret.md)
- **Applies to:** `src/palette.ts`, `src/selection.ts`, `src/keys.ts`,
  `src/navigation.ts`, `src/chrome.ts`

## Context

Several items selected with Shift and the arrows could be completed with
⌘Enter, but not from the palette: the palette took focus, a selection ends
when anything takes focus, and the palette put back one mark at most. It
also listed an item's commands only while a caret was in one, so a marked
item got the page's commands alone.

## Decision

- Opening the palette leaves the mark or the selection in place, shown
  behind it. Focus moving into the palette does not end a selection; any
  other dialog still does.
- With several items selected the palette lists the five commands whose keys
  act on several: Complete / uncomplete, Move up, Move down, Delete item and
  Select all items. Each of the first four shows, where an item shows its
  path, how many items it changes, as `4 selected items`; a selected parent
  with its children counts as one.
- With one item marked the palette lists the item's commands and runs each as
  its key runs on a mark. The mark stays where the key leaves it. A command
  that needs a caret starts editing, and the caret it asks for stays. Bold,
  Italic, Code and Code block, which wrap text at a caret, are left out.
- Select all on a board still takes every column with its title.

## Consequences

- A command chosen in the palette acts on what was selected before it opened,
  with no second way to pick items.
- Any command run while the mark is kept can ask for a caret on purpose, and
  then keeps it, as editing the marked item does.
