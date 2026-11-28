# 85. An attachment on a board shows its 📎 and its picture folds as in the tree

- **Status:** accepted, 2026-11-28
- **Supersedes:** in [0053](0053-a-card-folds-like-a-row.md), that the fold
  keys do nothing on a card's child: a picture there folds.
- **Applies to:** `cardHtml`, `cardChildHtml`, `bullet` and `foldShows` in
  `src/board.ts`, `src/style.css`

## Context

In the tree an item whose whole title is one attachment link gets the 📎
bullet, and a picture folds to its file name
([0072](0072-an-attached-file-is-a-child-item.md)). A board draws its own rows, so
a picture there kept a dot and could not be folded: a picture card hid its
toggle, and Mod-↑ saved a fold that nothing showed. A picture among a
card's children had no toggle at all, and the fold keys did nothing on it.

## Decision

- A card or a card's child whose whole title is one attachment link gets
  the 📎 bullet, a picture or a file. A mirror keeps its dot, and a column
  stays as it is.
- A picture that is a card folds with the toggle a card already has. With
  children of its own, the picture and the children fold together.
- A picture among a card's children gets a toggle in the gutter left of its
  📎, which stays in line with the dots of the other children. The toggle
  shows on hover with a mouse and always on touch, as in the tree.
- Mod-↑, Mod-↓, Ctrl-. and the item menu's Collapse fold a picture among a
  card's children. The fold is the item's collapsed flag, so the tree and
  the board show the same fold.
- A folded picture shows its file name. A file that is not a picture gets
  no toggle.

## Consequences

- A picture card folded before this change shows folded now.
- A card's other children still show their own children as "N inside"
  and do not fold.
