# 101. Node types are a type property and a registry; a quote is the first

- **Status:** accepted, 2026-12-09
- **Extends:** [32](0032-properties-are-a-field-of-their-own.md) and
  [44](0044-an-item-with-a-query-lists-the-items-that-match.md)
- **Applies to:** `src/nodeTypes.ts`, `renderItem`, `createRow` and
  `typeFieldsHtml` in `src/render.ts`, the cards in `src/board.ts`, the rows
  in `src/agenda.ts`, `src/propertyChips.ts`, the `> ` trigger and "Quote" in
  `src/editing.ts` and `src/keys.ts`, `is:` in `src/query.ts`, `add`, `edit`
  and `show` in `cli/run.ts`, the Markdown in `src/transfer.ts`

## Context

Agents quote the user's words into todos, written as `User: …`, `Words: …`
or a bare "…", which reads like any other line. A quote wants its own look
and a reference to where the words were said. Other kinds of item may want a
look of their own later, so the first should not be a special case.

## Decision

**An item's type is the property `type`; the type's fields are properties
of their own.** No protocol, server or schema change: properties already
sync. A type no build knows, and every type on an older build, shows as a
plain row with its properties as chips.

**`src/nodeTypes.ts` is the registry.** Per type it holds the row's class,
the bullet, the keys the row draws itself, and the type's one-line form for
the CLI and Markdown. A known type's own keys and `type` are left out of the
chips; the own keys show on lines under the text, and a click on one edits
it as a chip's value is edited.

**A quote is `type: quote`.** The text is the quoted words alone, `source`
the reference. The row shows a “ bullet, a left bar and italic words, with
the source on a muted line under them. Dates in the source stay plain text,
never an overdue chip; references and links in it work. Each quote is its
own box, with a gap between adjacent ones.

**The CLI and Markdown write a quote as `> words — source`** and read it
back, splitting at the last dash with a space on each side; a line with
none is a quote without a source. A spaced dash inside the words or the
source is written with a backslash before the dash, and a plain title that
reads as a quote with one before it, so a written line reads back as it
was. `--json` and OPML keep the raw text and properties. `edit` with a plain
line keeps the item's type.

**`>` and a space typed in an empty item make it a quote**, as ``` on Enter
makes a code node. "Quote" is a / command and an item-menu entry that turns
the item into a quote and back. A mirror shows its target's text and is
never made a quote.

**`is:<type>` in a query matches the `type` property**, after the other
`is:` words and the date words.

## Options considered

**Quote markup in the text, as `> words`.** Rejected: the reference would be
part of the title, and every reader would parse the line.

**Moving code nodes onto the registry now.** Left for later: a code node is
still a fenced note (ADR 93), which older builds read safely.

**Migrating the existing `User:` and `Words:` items.** Rejected: they stay
as written.

## Consequences

- An older build shows a quote as a plain row with `type` and `source`
  chips, and edits it safely.
- A Markdown line starting `> ` and pasted as items becomes a quote.
- A new type is one entry in the registry and its styles.
