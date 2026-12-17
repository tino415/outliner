# 117. A mermaid code node draws its diagram

- **Status:** accepted, 2026-12-17
- **Extends:** [5](0005-hand-written-service-worker.md),
  [114](0114-a-code-node-is-a-node-type-holding-its-code-raw.md);
  **supersedes:** the line of
  [100](0100-a-markdown-attachment-opens-rendered.md) saying a `mermaid`
  block shows as code
- **Applies to:** `src/diagrams.ts`, `src/noteEditor.ts`, `src/editing.ts`,
  `src/render.ts`, `src/markdown.ts`, `src/attachments.ts`, `src/chrome.ts`,
  `vite.config.ts`, `src/sw.template.js`, `src/style.css`

## Context

Agents write Mermaid diagrams into the outline as fenced `mermaid` blocks,
which migration 4 turned into code nodes in `mermaid`. The app showed their
code, and a diagram of more than a few lines cannot be read from its code
on a phone. Markdown attachments carry the same blocks.

## Decision

**A diagram is a code node whose language is `mermaid`.** There is no new
type and no migration, so the CLI, Markdown export and copy as text keep the
fenced form, and the mermaid nodes already in the outline draw at once.

**Reading, the box shows the drawing in place of the code.** The ‹› bullet
and the `mermaid` corner stay, and the corner still changes the language. A
folded node shows `mermaid · N lines` as any code node does. The drawing
shows wherever a code node shows its code: the outline, the Tree, the Map,
the Board and a zoomed page's title note.

**A click or tap on the drawing opens the code, the caret at its end.** The
code shows above the drawing, which is redrawn after a pause of 300 ms in
typing. Leaving the editor shows the drawing alone. The code stays in the
row while the drawing shows, clipped to one pixel, so the arrow keys still
reach it.

**A mistake leaves the code shown, with Mermaid's message under it.** Only
Mermaid's verdict on the code is kept. When a part of Mermaid cannot be
fetched, Mermaid itself or the part for one diagram type, the code shows
with a muted line saying the diagram draws next time the app opens online,
and nothing is kept. Chrome and Safari keep a failed module fetch for the
life of the page, so only a reopened app draws it there; Firefox fetches
again, and the app tries again when the device comes online.

**A markdown attachment draws its mermaid blocks the same way**, with the
same loader and the same error look; a block whose drawing fails keeps its
code.

**Mermaid is the app's first runtime dependency, at an exact version,
fetched the first time a device draws a diagram.** Its chunks are built
under `assets/mermaid/` and left out of the precache. The service worker
caches a file there on its first fetch, in a cache named by Mermaid's
version that activation keeps, so a release that does not change Mermaid
does not fetch it again. Activation drops the files of that cache that the
new build does not list. A device that never shows a diagram never
downloads it. The first drawing made on the very first visit, before the
service worker controls the page, is not cached; the next one is.

**The drawing is inline SVG at Mermaid's `strict` security level**, so a
diagram runs no script and its click handlers are off. It follows the light
or dark theme and is redrawn when the theme changes. A drawing is kept by
its code and theme, so a rebuilt row fills from memory without running
Mermaid; each box gets ids of its own, since a second copy of a drawing
would take its arrowheads from the first. Drawings fill their boxes without
a history commit. A wide drawing keeps its own width and scrolls sideways
inside its box, as wide code does.

## Consequences

- The built app grows by about 3 MB under `assets/mermaid/`, none of it
  loaded until a diagram shows.
- Mermaid's version is in `sw.js`, so bumping it leaves the old cache to the
  next activation.
- The display state of a row needs no new part: a mermaid node's box is
  filled after each render from the code its editor holds.
