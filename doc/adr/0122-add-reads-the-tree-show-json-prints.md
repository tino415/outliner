# 122. `add` reads the tree `show --json` prints

- **Status:** accepted, 2026-12-21
- **Extends:** [0014](0014-a-stateless-cli-instead-of-an-mcp-server.md)
- **Applies to:** `cli/`

## Context

`outline show --json` prints an item as a tree of `text`, `note`,
`completed`, `properties` and `children`, but `outline add -` read only
indented `- ` lines. A script or model that read a subtree as JSON had to
turn it into text to write it back, and an MCP server wrapping the CLI, as
0014 leaves open, would pass JSON both ways.

## Decision

Stdin of `add -` that starts with `{` or `[` is read as JSON; anything else
stays indented text, as the app's file import tells a JSON file by its first
character. An object adds one item, an array adds siblings, each with its
`children`.

- `text`, `note`, `completed`, `properties` and `children` are written.
- `id`, `path`, `size` and `columns`, which `show` prints but `add` cannot
  write, are skipped, so `show --json` output pipes back in as a copy with
  fresh ids.
- Any other field fails, naming the field and where it sits, such as
  `[0].children[1]`; so does a field of the wrong type.
- An item with `private` fails: `show` prints the key, not the sealed note,
  so there is nothing to copy.
- Tags in the text go into the tags property and the writing rules of text
  input apply, as for indented text.

`--json` keeps meaning the output only.

## Options considered

**`--json` both ways.** Rejected: text in with JSON out, which scripts use to
get the new ids, would stop working.

**A new flag for JSON input.** Rejected: a model has to remember it, and the
first character already tells the two forms apart.

## Consequences

A text subtree whose first line has no bullet and starts with `[`, such as a
link, now needs its `- `; the parse error says so.
