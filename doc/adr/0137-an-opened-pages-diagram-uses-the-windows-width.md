# 137. An opened page's diagram uses the window's width

- **Status:** accepted, 2026-12-30
- **Extends:** [117](0117-a-mermaid-code-node-draws-its-diagram.md),
  [131](0131-an-opened-page-shows-its-own-note-whole.md)
- **Supersedes:** for an opened item, the line of
  [117](0117-a-mermaid-code-node-draws-its-diagram.md) saying a wide drawing
  keeps its own width and scrolls sideways inside its box
- **Applies to:** `src/style.css`, `src/diagrams.ts`, `src/render.ts`

## Context

A page's column is at most 760 px wide, so that its lines of text stay easy to
read. The diagram under an opened page's title was held to that column too: on
a tablet held sideways a sequence diagram of four or five parties was cut at
the right and had to be scrolled, with empty space on both sides of it.

## Decision

- The drawing of an opened item grows past the text column, up to the window's
  width less a margin. The title, the text and the rows keep their column.
- A drawing is never shown larger than its own size.
- A drawing that fits at three quarters of its size or more shrinks and shows
  whole. One that would have to shrink more keeps its own size and scrolls
  sideways inside its box, since its text would be too small to read.
- The code opens in a box as wide as the drawing's, so neither the code nor the
  language button moves as the caret enters. The box follows the drawing's width
  as it is redrawn, a mistake keeps the last width, and emptied code has the
  column's.
- It holds on every view of a page that shows the title above its content, a
  board included. On a Tree or Map page the title is a node of the drawing, so
  its diagram stays inside that node.
- A search changes nothing: the opened diagram stays wide.
- A diagram in a row, on a board card or in a Markdown attachment keeps its box
  and scrolls there, as record 117 says. Opening the item is the way to see its
  diagram wide, as it is the way to read its note whole.
- An opened item whose code is not a diagram keeps the column.

## Options considered

**The whole page gets wider with its diagram.** Rejected: lines of text across
a tablet are hard to read.

**Every drawing shrinks to fit.** Rejected: on a phone held upright a drawing
of 950 px would show at 37 percent of its size.

**A diagram in a row gets wide too.** Rejected: it would stand out of the
indentation that says whose child it is.
