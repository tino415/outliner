# 104. Keys follow a tree's drawing and come back to the page after the ⋯ menu

- **Status:** accepted, 2026-12-11
- **Extends:** [82](0082-a-tree-view-lays-a-pages-rows-out-sideways.md) and
  [97](0097-navigating-is-a-mode-with-a-mark-and-no-caret.md)
- **Applies to:** `nextItem` and `previousItem` in `src/editing.ts`, the Tree
  and Map node rules in `src/style.css`, the ⋯ menu in `src/chrome.ts`

## Context

On a Tree or Map page the keys moved the mark, but the node style painted
every node with the surface colour, so the mark never showed and the page
seemed to ignore the keys. With a caret in a node, Ctrl-N and Ctrl-P walked
the outline's order while the arrows walked the drawing, so Ctrl-N from a
leaf often jumped to another column. After the ⋯ menu closed, focus stayed
on its button and no navigation key reached the page until a click.

## Decision

- A marked node on a Tree or Map page shows the outline's mark colour.
- On a Tree page Ctrl-N and Ctrl-P in a node go to the node below and above,
  as ↓ and ↑ do. A Map page keeps the outline's order for both, as its arrows
  do (89).
- When the ⋯ menu is dismissed (Escape, a click beside it, the ⋯ button)
  and focus is left on the page or the ⋯ button, the page's first item is
  marked, as on a page just opened. A menu entry that closes the menu to do
  its work leaves focus to that work, and a caret in a field stays where it
  is.

## Consequences

- The item marked before the menu opened is not remembered: the click on ⋯
  already ends the mark. The page does not scroll to the first item: a page
  scrolled far down stays where it is, and the next key moves the mark from the
  first item.
