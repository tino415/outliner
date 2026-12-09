# 100. A markdown attachment opens rendered

- **Status:** accepted, 2026-12-09
- **Amends:** [0086](0086-a-text-attachment-opens-in-the-viewer-as-plain-text.md),
  "Markdown shows as its source here"
- **Applies to:** `src/markdown.ts`, `src/attachments.ts`, `src/style.css`

## Context

Agents attach plans, reports and release notes as `.md` files. The text
viewer of 0086 shows them as their source, so a table is a block of pipes
and a checklist is a column of brackets, which is hard to read on a phone.

## Decision

- An attachment child named `.md` or `.markdown`, in any case, opens
  rendered when it passes the text test of 0086. A file that fails it
  downloads as before, and a markdown link written in a note still
  downloads.
- The renderer is the app's own, `src/markdown.ts`, with no dependency. It
  covers the subset agents write: ATX headings, paragraphs, fenced and
  indented code, nested lists, task lists, quotes, GFM tables and rules;
  inline code, bold, italic, strikethrough, links, autolinks, bare URLs,
  hard breaks and backslash escapes. Front matter between `---` lines at the
  top shows as a muted code block, and a `mermaid` block shows as code.
- Every character of the file goes through `escape()`, and the only tags are
  the renderer's own, so the rendered view needs no frame and no sanitizer.
  Raw HTML shows as text and is never run; HTML comments are dropped.
- A link to `http`, `https` or `mailto` opens in a new tab with
  `noopener noreferrer`; a link of any other scheme, or a relative one, shows
  as its text.
- An anchor link scrolls the viewer to its heading, named with GitHub's
  slugs, and adds no history step, so Back still closes the viewer. A
  heading carries its slug in `data-anchor`, not `id`, so a file cannot
  clash with the app's own ids.
- An image is not loaded: it shows as a 🖼 link to its address, so a file
  cannot make the device call a host.
- The bar reads name, Source, Copy, Download and Close. Source is one
  toggle styled like Wrap; pressed, it shows the source and adds Wrap. Every
  open starts rendered, and the toggle is not saved.
- Copy copies the source in both states, and Mod+A selects the text of the
  state shown. Each state keeps its scroll while the viewer is open.
- The rendered text uses the app's font, theme and Text size, in a column of
  at most 72 characters. A task list's boxes are read-only.

## Consequences

- A markdown feature outside the subset, such as setext headings, reference
  links or footnotes, shows as text.
- Opening a link from the rendered view leaves the app for the browser; in
  the Mac's web app it opens in Safari.
