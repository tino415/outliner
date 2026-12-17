# 116. An item is read aloud by the browser's voice, in English

- **Status:** accepted, 2026-12-17
- **Applies to:** `src/readAloud.ts`, `src/readingBar.ts`, `spokenText` in
  `src/inline.ts`, `linksAsTitles` in `src/references.ts`, the viewer's
  bar in `src/attachments.ts`, the item menu in `index.html` and
  `src/chrome.ts`, `Read aloud` and `Stop reading` in `src/keys.ts`

## Context

Listening to a page of the outline, a plan or an attached markdown file is
easier than reading it on a phone while walking or cooking. Browsers ship a
speech engine, `speechSynthesis`, that needs no server and no key.

## Decision

**Read aloud speaks an item and everything under it, top to bottom, with
the browser's own voice.** It reads the title with its tags, the note and
every child, folded ones included; a completed item only while Show
completed is on. It is a row of the item menu after Copy as text and a
command with no default key, settable under Settings / Shortcuts; Stop
reading is a command too. An open markdown or text attachment has Read
aloud in the viewer's bar. Both are hidden where the browser has no
`speechSynthesis`.

**What is spoken is the text a reader sees.** Markdown markers are dropped,
a tag is read without its `#`, a date as its chip shows it, a link by its
text and a link to an item by that item's current title. Property lines are
not read. A code node or fenced block is announced as "Code skipped.", a
table in a file as "Table skipped.", a locked private item as "Private item
skipped.", and a query is read by its title alone. An attachment child is
read by its content when it passes the viewer's text test, a markdown file
one heading, paragraph or list item at a time; any other by its file name.
A file that cannot be loaded is "Attachment not loaded."

**Every utterance is `en-US`, one sentence under 200 characters.** Chrome's
network voices cut a long utterance off after about 15 seconds.

**The reading bar shows what is read, Pause, Skip and Stop.** On a touch
screen it takes the bottom bar's place, and the editing toolbar covers it
while an item is edited; on a desktop it is a pill at the bottom. The row
being read is highlighted and scrolled into view, or its nearest shown
ancestor when it is folded away. Skip goes to the next item, or in a file
to the next heading or paragraph. Pause cancels the voice and Resume starts
the interrupted sentence again, as Chrome on Android ignores `pause()`.
Read aloud on another item stops the first; going to another page does
not. Closing the viewer stops the reading it started.

**The screen is kept awake while reading,** where the browser offers a
wake lock.

## Options considered

**A server-side voice.** Rejected: it would need a speech service and a
key, and the browser's voice is good enough for notes.

**The reader's language, or a voice picker.** Rejected for now: the
outline is written in English.

## Consequences

- Reading stops when a phone locks or the app goes to the background:
  the browser stops speaking there.
- A row's highlight is a class painted after each render, outside the
  display-state string, as it changes no markup inside the row.
