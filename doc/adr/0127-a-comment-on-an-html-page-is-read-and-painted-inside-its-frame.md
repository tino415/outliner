# 127. A comment on an HTML page is read and painted inside its frame

- **Status:** accepted, 2026-12-24
- **Extends:** [73](0073-an-html-attachment-opens-in-a-sandboxed-frame.md)
- **Amends:** [120](0120-a-comment-on-a-file-is-a-child-holding-its-words.md),
  "An HTML attachment and the item's own text take no comments"
- **Applies to:** `src/pageAnnotating.ts`, `src/annotating.ts`,
  `src/attachments.ts`, `src/keys.ts`

## Context

Record 120 gave markdown and text attachments comments on selected words and
left HTML out, since the page opens in a sandboxed frame. The app cannot read
a selection made in that frame, cannot mark its text, and never sees a key
typed in it. Reports and mockups come as HTML more often than as markdown.

## Decision

An open HTML attachment takes comments as a markdown one does: the same strip,
field, Resolve and Zoom in, and the same child typed `annotation` with the
words in `on`. Only the item's own text still takes none. The model, sync, the
server and the schema do not change, nor do the sandbox and the CSP of record 73.

The script the viewer puts ahead of every page does the work inside the frame.
It posts to the app:

- `page-text`, the text of the page with a version, once the page is parsed,
  once it has loaded, and 150 ms after it last changed, when the text differs.
  A page that never stops changing is read again once a second;
- `page-selection`, the two offsets of the selected words in that text;
- `page-tap`, which highlights stand under a click the reader pressed, with
  the number of the drawing it saw them in;
- `page-annotate`, when the keys bound to Annotate were pressed.

The app answers with `page-marks`, a numbered drawing of the offsets of the
words that have an open comment, `page-keys`, the keys bound to Annotate, and `page-clear-selection`.
A tap on an older drawing is dropped, since its places may name other comments.
The rule that widens the words and the limit of 500 characters stay in the
app, which runs them on the text and the offsets.

A page that redraws itself, as a chart does when the strip takes some of its
height, loses its selection. The words offered then stay until the reader taps
the page or selects others.

A highlight is painted over the words with the CSS Custom Highlight API and
never changes the page. It has the light theme's colours on every page, its
text colour included, so the words stay readable on a dark page.

The frame matches the Annotate keys itself and the page loses its own use of
them. It never forwards a key, since a page could forge one and run any
command.

Escape in the page while a comment is being written drops the comment, as it
does in the field, and closes the file otherwise. The app takes one step back
at a time however many Escapes the page posts, so a page cannot send it back
past the file.

## What a page can do with the messages

The page's scripts run beside the viewer's and can post the same messages. The
app takes a message only from the viewer's own frame and only when its text is
a string, its offsets are whole numbers inside the text last posted, and its
marks are among those last sent. A page can then still:

- make the strip offer words of its choosing, or open the field on them.
  Nothing is saved until a comment is typed and Save or Enter pressed;
- learn which of its own words have an open comment. It never gets the
  comment or an item's id, and its CSP still stops it sending anything out;
- break comments on itself.

## Consequences

- Words in a drawing (`svg`), a canvas, a nested frame, a form field or a
  shadow root take no comment.
- Hidden text counts when words are widened until they occur once, so the
  stored words can be longer than they look.
- Words that differ each time the page opens, such as a date, lose their
  highlight. The comment stays in the outline.
- `on` holds the words as rendered. A search of the HTML source can miss them
  where a tag or an entity splits them.
- A browser without the Custom Highlight API shows no highlight in an HTML
  page and still saves comments.
- Annotate bound to a key that is not a letter or a digit works only outside
  the page, and the panel of keys that can follow Ctrl or Cmd J does not show
  while the page has the focus.
- An HTML link written in a note still downloads, so it takes no comments.

## Options considered

**`mark` elements around the words, as in a markdown file.** Rejected: they
could break a page that redraws itself, and the page's CSS could restyle them.

**`allow-same-origin` on the sandbox.** Rejected: the app could then reach the
page, and the page the app's storage.

**Forwarding every key to the app.** Rejected: a page could forge them.
