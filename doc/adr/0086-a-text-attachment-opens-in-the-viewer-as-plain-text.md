# 86. A text attachment opens in the viewer as plain text

- **Status:** accepted, 2026-11-28
- **Amends:** [0072](0072-an-attached-file-is-a-child-item.md), "Other files
  download", and [0073](0073-an-html-attachment-opens-in-a-sandboxed-frame.md),
  "every other file downloads too"
- **Applies to:** `src/attachments.ts`, `src/clipboard.ts`, `src/keys.ts`,
  `src/chrome.ts`, `src/style.css`

## Context

The app opened only pictures and html pages in its viewer. Every other file
downloaded, so a log, a script or a markdown note had to be opened outside
the app to be read, and on a phone that meant a file manager. Files attached
with the CLI are mostly stored as `application/octet-stream`, so the stored
type cannot say which of them are text.

## Decision

- An attachment child that is text opens in the full-screen viewer that html
  pages use, as plain monospace text in the app's theme and Text size.
- A file is text when it is at most 1,000,000 bytes, decodes as UTF-8 and
  holds no NUL character. Its name and stored type do not count. A leading
  byte-order mark is dropped.
- A picture and an html file keep their viewers; html is decided by the name
  before text is tried. A text link written in a note still downloads.
- The characters go in with `textContent`, into a `pre` of the app's own.
  Nothing in the file is parsed or run, so it needs no frame.
- The bar has the name, Wrap, Copy, Download and Close. Lines wrap when the
  viewer opens; Wrap turns that off for the file shown, and is not saved.
- Copy puts the decoded text on the clipboard with its line endings, and the
  button reads Copied for two seconds. Without `navigator.clipboard` the
  text goes in through the copy event, so `\r\n` stays.
- The text has focus when the viewer opens, so the scroll keys move it, and
  Mod+A selects the file's text alone. Escape, Back and Close close the
  viewer as for an html page, and no shortcut reaches the outline behind it.
- Mod+A is the `select-all` command in `src/keys.ts`, with a reach of its
  own, `inViewer`: it applies while a viewer is open, and no other global
  binding does.
- Escape or a page change while the file is still being read cancels the
  click: no viewer opens and nothing downloads.

## Consequences

- Markdown shows as its source here; a rendered view would build on this
  viewer.
- The row of a text attachment is unchanged: its 📎 name, with no preview.
- The clipboard helpers moved to `src/clipboard.ts`, so the viewer can copy
  without importing the selection code and the app with it.
