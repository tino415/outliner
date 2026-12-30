# 139. Two fingers on a diagram open it in the viewer

- **Status:** accepted, 2026-12-30
- **Extends:** [72](0072-an-attached-file-is-a-child-item.md),
  [117](0117-a-mermaid-code-node-draws-its-diagram.md),
  [137](0137-an-opened-pages-diagram-uses-the-windows-width.md)
- **Supersedes:** for a drawing open in the viewer, the line of
  [117](0117-a-mermaid-code-node-draws-its-diagram.md) saying a drawing is
  redrawn when the theme changes
- **Applies to:** `src/viewer.ts`, `src/drawingZoom.ts`, `src/diagrams.ts`,
  `src/attachments.ts`, `src/style.css`

## Context

On a phone a diagram's box is about 350 px wide, so a sequence diagram of five
parties shows a third of itself and scrolls sideways. Two fingers on it did
nothing in a row, whose `touch-action` leaves the browser only the scrolling
up and down, and elsewhere enlarged the whole page with its bars, the drawing
still cut at the right.

## Decision

- Two fingers on a drawing open it in the full-screen viewer images have, and
  the same movement zooms it there: it comes to the front where it was on the
  page, and the spots under the fingers stay under them.
- It opens once the fingers are 10 px further apart or closer together. Two
  that rest, tap or move side by side do nothing.
- In the viewer a drawing zooms from the whole of it on the screen up to four
  times its own size, and one finger moves it up to its edges.
- Back, Esc, a tap beside the drawing and a × in the corner close it. A zoomed
  drawing covers everything beside it, and an iPhone has no Back button.
- It works wherever an item's diagram is drawn: a row, an opened page, a board
  card, a search result, the Tree and the Map. A diagram in an opened Markdown
  attachment, which is in a viewer already, keeps the browser's zoom.
- With the code open the code and the keyboard close once the fingers lift, so
  the drawing does not move away under them.
- The viewer keeps the drawing it opened with. A change from another device or
  of the theme shows once it is closed.
- A tap still opens the code and one finger still scrolls the box or the page.
  A mouse and the keyboard get no way to open the viewer.
- An image in the viewer zooms around the fingers or the mouse pointer too,
  where it used to grow from its own middle.

## Options considered

**The drawing zooms inside its box.** Rejected: the box stays a phone's width,
one finger would have to move the drawing and scroll the page as well, and a
row drawn again would lose the zoom.

**The browser's own zoom, allowed on rows.** Rejected: it enlarges the page
with its bars, a drawing cut at the right stays cut, and the page stays
enlarged until it is shrunk again.

**No gesture at all, since record [16](0016-touch-gestures-on-rows.md)
rejects blocking the browser's zoom.** That record is about the zoom some
people need to read. It is taken only where both fingers land on a drawing,
which then gets larger than the page would. Beside a drawing the zoom stays,
and on a page already enlarged the drawing leaves two fingers to the browser.
