# 114. A code node is a node type holding its code raw

- **Status:** accepted, 2026-12-14
- **Extends:** [101](0101-node-types-are-a-type-property-and-a-registry.md);
  **supersedes:** the storage part of
  [93](0093-a-code-node-is-an-item-whose-note-is-one-fenced-block.md) (the
  fences stay in the stored note, no property marks a code node, a line
  typed as a fence ends the block)
- **Applies to:** `codeOutOfFences` in `src/migrations.ts`,
  `src/codeNodes.ts`, `src/nodeTypes.ts`, `liftTags` and
  `liftNoteProperties` in `src/model.ts`, `noteOutsideCode` in
  `src/notes.ts`, `codeBlock`, `codeLanguage` and the code editor in
  `src/editing.ts`, `pluginCodeOf` in `src/plugins.ts`, the Markdown in
  `src/transfer.ts`, `show` and `note` in `cli/run.ts`

## Context

ADR 93 kept a code node's fences in its stored note, because older builds
rewrite note text outside a fence: they lift `#tag` and `:key: value` lines
out of it. Code without fences would have lost a C `#include` line on any
device still running one. The editor wrapped and unwrapped the fences on
every keystroke, and code could not hold a fence line, since typing one
ended the block.

ADR 94 gave the outline a schema number, and a client on another schema no
longer syncs. No old build can reach raw code any more.

## Decision

**A code node is an item of type `code` whose note is its code, raw.** It
joins the node type registry beside quote and query, with the ‹› bullet and
its own key `language`. A bare fence or a fence naming `text` gives no language, shown as
"text". The language shows in the editor's corner, not on a line under the
title.

**Migration 4 moves every code node into the new form.** An item with no
type whose note is one closed fenced block gets the type, the language of
its fence and the code between the fences. An item with a type, a mirror
and a sealed note are left as they are, so a second run changes nothing.

**A note written as one closed block still becomes a code node where it is
written**: where tags and property lines are lifted, on leaving an editor,
in an import, a CLI write, a capture and a plugin write. Tags and property
lines are lifted first, then the block.

**Raw code is never lifted or read as text.** Tag lines, property lines, a
`:private:` line, list lines, links and attachment links in a code node's
note stay code, and "Move code blocks to children" leaves its fence lines.

**The fenced form stays the form outside the app.** `outline show`,
Markdown export and copy as text print the code between fences, one
backtick longer than any backtick line in the code, and read it back the
same way. `outline note` on a code node takes the fenced form; a note that
is not one closed block makes it an ordinary item. `--json`, OPML and JSON
export give the raw note and the properties, as for a quote.

**A plugin's code is the js code of its own note or own code node, else of
its first js code child.** A code node's code is read through its fenced
form, so it is the text an approval signed while it was stored fenced, and
approved plugins stay approved.

**Code may hold a fence line.** "Code block" on a code node turns it back
into an ordinary item whose note is the code, unfenced; it is the way out
now that a fence line no longer ends the block.

## Options considered

**Keeping the fences in the stored note.** Rejected: the schema check made
the reason for them go, and the wrapping kept a fence line out of code.

**A new item field for the code.** Rejected: a type and a property already
travel through sync, the server and the CLI, as quote and query do.

## Consequences

- An unsent edit from an old build that arrives after the migration leaves
  fence lines in the code, removed by hand.
- `is:code` comes from the registry's `is:<type>`.
- An OPML file reimported lifts `:key: value` lines inside a code node's
  code, as it carries the note raw after the property lines.
