# 95. In column view Tab moves between cells

- **Status:** accepted, 2026-12-03
- **Extends:** [17](0017-properties-in-notes-and-a-column-view-with-rollups.md)
  and [51](0051-a-board-has-a-key-map-of-its-own.md)
- **Applies to:** `src/keys.ts`, `src/columns.ts`, `src/render.ts`, the
  toolbar in `src/chrome.ts`

## Context

A page shown as the tree with its property columns on reads as a table, and
Tab in a table moves to the next cell. Here Tab indented the row instead, and
a cell could only be opened with a click, so filling in a row meant the mouse
for every value.

## Decision

- Key bindings say where they apply by place: one of the views, or
  `columns`, the page's tree with its property columns shown (Mod-J C or a
  `:columns:` line) and at least one column in it. A binding for the tree
  applies in column view too, unless it says otherwise.
- The cell opens after the item's text is left and the tags typed into it are
  lifted, so the row rendered again by that lift keeps the open cell.
- In column view Tab in an item's text opens the row's first editable cell.
  Tab in a cell writes it and opens the next one; from the row's last cell it
  writes it and puts the caret at the end of the next row's text. Shift-Tab
  walks back the same way: from a cell to the one before, from the first cell
  to its own text, from the text to the previous row's last cell.
- An editable cell is one a click opens: rolled-up totals on parents are
  passed over, and so is every cell of a read-only row. A row with none goes
  straight on to the next row's text. Tab from the last row's last cell
  leaves the caret at the end of that row's text; Shift-Tab in the first
  row's text does nothing.
- A value a check refuses shows its toast and keeps the caret in its cell.
  Enter and Escape in a cell keep their meaning, and Tab in a note still
  indents.
- Mod-J Tab indents and Mod-J Shift-Tab outdents wherever rows nest, column
  view included. Outside column view Tab and Shift-Tab still indent and
  outdent, and with items selected they indent and outdent them in column
  view too.
- The phone toolbar's indent buttons run indent and outdent, or move a card
  between columns on a board, instead of pressing Tab.

## Options considered

**A prefix key for every structure command, Tab included, in every view.**
Rejected: Tab indenting is the habit of every outliner, and only column view
looks like a table.

**Alt-Tab or Ctrl-Tab for the cells.** Rejected: the system or the browser
takes both.

## Consequences

- The help and the palette in column view list Tab as Next cell and Mod-J
  Tab as Indent.
- A key setting for a named command applies in column view as in the tree.
