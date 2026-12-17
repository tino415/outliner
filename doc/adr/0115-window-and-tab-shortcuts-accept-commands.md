# 115. Window and tab shortcuts accept commands

- **Status:** accepted, 2026-12-17
- **Supersedes:** the browser key rule in
  [106](0106-shortcuts-are-a-tree-of-keys-each-with-a-command.md)
- **Applies to:** `src/keyTree.ts`

## Context

A desktop browser tab can open a window on Ctrl-N before the page sees the
key. The installed Android app receives Ctrl-N, Ctrl-T and Ctrl-W. Refusing
these keys in Settings prevented a tablet from using Ctrl-N for Next item.

## Decision

Accept commands on Ctrl-N, T and W on a PC and Cmd-N, T and W on a Mac,
including their Shift variants. The key's note warns that a browser tab
may take it. When a bound key reaches the page, the app runs its command
and prevents the browser action. Clipboard and caret keys stay reserved.

## Consequences

Android still reads PC rows. Ctrl-N has no default command on a PC.
Adding a PC row with Next item under Ctrl → n also changes the shortcut
on Linux and Windows. The Mac row keeps its own command.
