# 89. A map places an item's branches around its title

- **Status:** accepted, 2026-11-29
- **Extends:** [0082](0082-a-tree-view-lays-a-pages-rows-out-sideways.md), whose
  View row gains Map
- **Applies to:** `src/mapLayout.ts`, `src/mapView.ts`, `src/render.ts`,
  `src/editing.ts`, `src/keys.ts`, `src/style.css`, the ⋯ menu in `index.html`

## Context

A mind map puts the central idea in the middle and its branches all around it.
The Tree view draws a page to one side of its title, which shows the shape of
a plan but not the centre of an argument map.

## Decision

- `:view: map` on a page shows it as a map, shown as Map in the View row and
  offered in the palette as "Show this page as a map", with no key. One `:view:`
  value replaces another, as for the board and the tree.
- The title sits in the middle. Each branch gets a slice of the circle as wide
  as its share of the drawn leaves, a folded branch counting as one leaf. Each
  level sits on a ring, wider than tall, pushed out step by step until none of
  its boxes touches a box placed before it. Lines are curves under the nodes.
- The nodes are the outline's own rows, as in the Tree view: the same
  `li.item > .row + ul.children` markup, kept between renders as
  [0009](0009-reuse-rows-between-renders.md) says, with the lists and items
  flattened by `display: contents` and each row placed absolutely. The centre
  node is the page head, with its title editor, chips, note and backlinks. A
  node looks like a Tree node, with its round fold button.
- Positions are computed after every render and whenever a node changes size,
  watched by a `ResizeObserver`, so typing places the nodes again without a
  render. Placing 137 items takes about 3 ms.
- Three levels are drawn below the title. A third-level node with children
  shows "N inside", a link to its page, and no fold button; Enter on it adds
  the next node and Tab on it does nothing.
- For keys the map is the outline: every outline binding applies, and the
  arrows follow the outline's order, which is the rows' order in the markup.
- A drag by the bullet onto a node, the title included, makes the item that
  node's last child; a drop anywhere else snaps back, as a circle has no before
  and after.
- The page opens with the title in the middle of the window. Later placements
  keep the title where it is on screen, and the node being typed in is
  scrolled into view. On touch a drag scrolls and rows take no swipes.

## Options considered

**A container of its own rebuilt on every render, as the board is.** Rejected:
the rows would be built a second time with the board card's markup, the title
would need a second editor, and keys, selection and row reuse would have to be
wired again for it.

**Branches to the left and the right of the title only.** Rejected: the title
would not sit in the middle, which is what a map means.

## Consequences

- Adding a node moves every branch, as all slices share one circle.
- A large subtree spreads far: 66 items in three levels draw about
  3700 × 2350 px, and the page scrolls both ways.
- Folding a branch can make the map taller, as every slice changes.
- An app from before this change shows a Map page as the outline, as it does
  not know the value.
