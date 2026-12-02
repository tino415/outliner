# 92. The Capture form takes the editor's typed triggers and opens the item

- **Status:** accepted, 2026-12-02
- **Extends:** [0023](0023-capture-templates-live-in-the-outline.md), whose
  dialog gains the editor's `[[`, `!!` and `/` and an Open button
- **Applies to:** `src/capturing.ts`, `src/captureTriggers.ts`,
  `src/capture.ts`, `src/linkPicker.ts`, `src/palette.ts`, the Capture dialog
  in `index.html`

## Context

Capture files an item from a form: Text and the template's asked properties.
In the tree, `[[` links an item, `!!` writes a date and `/` opens the
commands; in the form the same keys typed only themselves, so a link or a date
had to be written by hand or added after filing. Tags, properties, kinds,
mirrors, attachments and code blocks need an item to act on, which the form
does not have until it files one.

Rebuilding Capture as editing in the tree would give every command at once,
but loses the form's asked fields, its defaults and its single Enter to file.

## Decision

The form stays a form and takes the typed triggers:

- `[[` in Text or an asked field opens the link picker over the dialog. The
  pick shows in the field as `[[label]]`, plain text, and is remembered; when
  the item is filed, every remembered `[[label]]` becomes `[[id:…][label]]`.
  A label already picked for another item, or one starting `id:`, is written
  by id at once. Any other link, edited after the pick or typed by hand with a
  label not picked, is filed as typed.
- `!!` in Text or an asked field opens the date picker; the pick replaces the
  `!!`.
- `/` in Text, at the start of a word and outside inline code, opens a menu of
  the commands that write text: Insert a date…, Link to an item, Bold, Italic
  and Code. The pick removes the `/` and runs the command. `/` in an asked
  field stays a slash, as it does in a note.
- Esc in a picker closes the picker only and puts the caret back in the field.

For everything else the form hands the item to the editor: Open, between Go
there and Capture, or Ctrl-Enter (⌘-Enter), files what the form holds and
zooms into the new item with the caret after its text. Open works with an
empty Text. No toast follows; the breadcrumbs show where the item went, and
Back returns to the page Capture started from.

## Consequences

- The editor's chords (Ctrl-B, Ctrl-J L) stay unbound in the form; the typed
  triggers and `/` are the way.
- Picked links are forgotten when the dialog opens again, and survive a change
  of template.
- The palette puts the caret back in a text input as it does in an editor.
- The CLI's `outline capture` and the `?capture` addresses do not change.
