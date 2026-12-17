# 120. A comment on a file is a child holding its words

- **Status:** accepted, 2026-12-17
- **Extends:** [86](0086-a-text-attachment-opens-in-the-viewer-as-plain-text.md),
  [100](0100-a-markdown-attachment-opens-rendered.md),
  [101](0101-node-types-are-a-type-property-and-a-registry.md)

## Context

A plan or a report attached as a markdown or text file is read in the
viewer. Remarks on one passage of it had to be written elsewhere, with the
passage copied by hand, and an agent reading the todo could not tell which
words a remark was about.

## Decision

Words selected in an open markdown or text attachment take a comment. The
comment is a child of the attachment's item, of a new node type
`annotation`: its title is the comment and its property `on` holds the
words. Nothing changes in the model, sync, the server or the schema; an
older build shows the comment as a plain row with two chips.

A comment stores its words, never a position. A run of whitespace is kept
as one space and matched the same way. Words that occur more than once in
the text shown are widened by whole neighbouring words, the word after
first and then the word before in turns, until they occur once or would
pass 500 characters. A selection over 500 characters is refused.

While words are selected, a strip at the bottom of the viewer offers
Annotate, also on Ctrl or Cmd J then E. It turns into a field under the
words; Enter or Save keeps the comment, Esc, Back or Cancel drops it and
leaves the file open. The words of every open comment are marked whenever
the file opens, where they are found in the view shown, rendered or
source; a tap on one shows its comment with Resolve, which completes it,
and Zoom in, which closes the file and opens the comment as the page. A
completed comment is not marked.

## Consequences

A comment shows no mark where its words are not found once in the view
shown: words chosen in the source across markdown markers are not in the
rendered view, and words widened up to the limit may still occur twice.
The comment stays in the outline, where it is edited and reopened like any
item. An HTML attachment and the item's own text take no comments: the
first opens in a sandboxed frame, the second has its own editor.

Rejected: a store beside the outline, which needs its own model, sync and
server change; a number for the occurrence, which an agent cannot read and
which shifts when the file changes; comments in the margin of a wide
screen, a second layout a phone could not use.
