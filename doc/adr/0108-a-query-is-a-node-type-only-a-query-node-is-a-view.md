# 108. A query is a node type; only a query node is a view

- **Status:** accepted, 2026-12-11
- **Extends:** [101](0101-node-types-are-a-type-property-and-a-registry.md)
- **Supersedes:** the first decision of
  [44](0044-an-item-with-a-query-lists-the-items-that-match.md) (a view is
  any item with a `:query:`). The rest of 44 stands.
- **Applies to:** `src/nodeTypes.ts`, `queryOf` in `src/query.ts`,
  `src/queryView.ts`, `typeFieldsHtml` in `src/render.ts`, `src/style.css`,
  "Query" in `src/editing.ts`, `src/keys.ts`, `src/shortcuts.ts` and the
  item menu, `show` in `cli/run.ts`, the Markdown in `src/transfer.ts`

## Context

Under ADR 44 any item with a `:query:` property is a view, and its page
lists matches in place of its children. A `query` property set by accident
hides an item's children, and an insert list's own `query` turns its page
into a view nobody asked for. In the tree a view is a plain row with a
`query` chip, so nothing tells it apart before it is opened. ADR 101 made
types a property and a registry, so a view can be one.

## Decision

**A query node is an item with `type: query`; its search is the `query`
property.** Both are properties, which already sync: no protocol, server or
schema change. An older build shows it as a plain row with two chips and
still opens it as a view.

**Only a query node is a view.** A `query` property on an item of no type
makes none; its page shows its children. Insert lists keep reading `query`
with no type. Nothing is migrated.

**In the tree the node has a magnifier for a bullet and its search on a
line under its name**, in the mono font, with no `type` or `query` chip; a
click on the line edits the search as a chip would. The same holds on a
board card, on a map and in another query's rows. Matches show only on the
node's page, so no search runs for the tree. With no search yet the line
reads a grey "search…" and the page says "No search yet. Click the line
under the title to write one."

**Query in the / commands and the item menu makes the item a query node**,
and opens the value box of `query` when the search is empty. On a query
node the item menu reads Plain item, which takes the type off and leaves
the search a chip. It is never offered on a mirror. It has no key of its
own; a Shortcuts row titled Query sets one. No typed trigger makes one.

**The one-line form of ADR 101 becomes optional.** A type without one, as
a query, is written by the CLI and Markdown as its title with `:type:` and
`:query:` property lines. A quote keeps `> words — source`.

## Options considered

**Matches listed under the row in the tree.** Rejected on the mockup: the
tree would run every search on every render.

**Keeping a bare `query` property a view.** Rejected: it is how an item's
children vanished by accident.

## Consequences

- An item that had only a `query` property shows its children again.
- An insert list's own page lists its children, not its matches.
- `is:query` lists the views.
- A new type without a one-line form is one registry entry and its styles.
