# 93. A code node is an item whose note is one fenced block

- **Status:** accepted, 2026-12-02
- **Extends:** [21](0021-code-blocks-are-fenced-lines-in-notes.md); **amends:**
  [30](0030-plugins-run-sandboxed-once-a-trusted-device-approves-them.md);
  **supersedes:** the part of 21 that gives Ctrl/⌘-Shift-E an empty block in
  the note
- **Applies to:** `src/codeNodes.ts`, `src/noteEditor.ts`, `renderItem` and
  `createRow` in `src/render.ts`, `codeBlock`, `enter` and the code editor in
  `src/editing.ts`, `pluginCodeOf` in `src/plugins.ts`, `is:code` in
  `src/query.ts`

## Context

Plugin code and code examples live in fenced blocks inside notes, between
sentences. ADR 21 rejected a code item type because a new item field travels
through the sync protocol, the server and every client. Editing code as a
note also lets the note's rules reach it: `[[`, `!!` and `#` open completion
lists, and leaving the note lifts list lines into children.

The app and the CLI also rewrite notes on every start and every CLI write:
`liftTags` and `liftNoteProperties` take tag lines and `:key: value` lines out
of a note, outside a fence. Code stored without its fences would lose a C
`#include` line or a CSS id on any device still running an older build.

## Decision

**An item whose note is one closed fenced block and nothing else is a code
node.** The first line opens the fence and names the language, the last
closes it, and no fence line lies between. No property marks it, so the
blocks already alone in a note become code nodes. A sealed private note and
an item with a mirror property are never one.

**The fences stay in the stored note**, so older builds, the CLI and the
server see a fenced note and change nothing. Only `src/codeNodes.ts` knows
the wrapping: a later record, once clients carry a schema version, can move
the code out of the fences there alone.

**The app edits the code alone.** The editor shows the code without fences,
monospace, with no completion, and leaving it lifts and trims nothing. Tab
adds two spaces and Enter keeps the indentation. A line typed as ``` ends
the block, and the item shows as an ordinary note again. The bullet is ‹›,
the language shows in the top right corner and opens a picker, and the node
folds like an image child, showing "js · 4 lines" when it has no children.

**"Code block" makes a code node and no longer writes a fence into a
note.** An empty item becomes one; any other item gets a code child, placed
as new children are. A title of ``` and a language on an empty item becomes
one on Enter. "Move code blocks to children" moves every block of a note,
in order, into untitled code children in one undo step.

**A plugin's code is the js block of its own note, else the block of its
first js code child.** The approval signs the code text, so moving the block
into a child keeps it.

## Options considered

**A new item field for the code, or code stored without fences.** Rejected
for now: either needs every client on the new build at once, and the lifting
rewrites of older builds would damage raw code. Revisited once schema
versioning is built.

**A property marking code nodes.** Rejected: it adds a line every client
lifts and shows, and an item already holding one block is code without it.

**Moving every block out of mixed notes at once.** Rejected: five notes mix
sentences and blocks; each is moved by the command when wanted.

## Consequences

- An older build shows a code node as an item with a fenced note and edits
  it safely; a note edited there into two blocks stops being a code node.
- No sentence can be added to a code node's note in the app; it goes in the
  title or a child.
- No syntax colouring yet.
