# Outliner

A WorkFlowy-style outliner that lives in the browser: nested bullets, zoom,
search, keyboard editing, light and dark themes, installable and offline. The
outline is stored in IndexedDB and leaves the browser only through sync.

The decisions behind the code are in [doc/adr](doc/adr/README.md).

## Running it

Everything runs in the `app` service of the Compose stack; nothing is
installed on the host.

```sh
podman compose up -d --build                # once
podman compose exec app npm install         # once, into the node_modules volume
podman compose exec app npm run dev         # http://127.0.0.1:5188/
```

## Checking it

These run in the `app` container too (`podman compose exec app …`):

```sh
npx tsc --noEmit
npx vitest run              # tree operations, import/export, inline rendering
npm run build               # the browser tests run against the build
npm run check               # all of it: ADR check, build, unit suite, every Playwright project, unlisted skips
npx playwright test         # desktop Chromium, phone, iPhone (WebKit), Firefox, desktop Safari (WebKit)
```

`e2e/screenshots.spec.ts` writes the screenshots in `screenshots/`.

## Keyboard

Ctrl-K (⌘K on a Mac) searches items and commands at once, each command
with its keys; Tab narrows it to Items or Commands, and Ctrl-Shift-K opens
it on Commands. Ctrl-J (⌘J) is a prefix, as C-x in Emacs: then T tag,
P property, K kind, L link, R mirror, ; date, A attach, X private, M move to,
D duplicate, B board, C columns, N capture, W go to a capture target, Y copy a link, U the path of the page, E annotate the words selected in an open file,
and J again to jump to an item. Pausing after it shows what can follow; ? lists every shortcut.
Item pickers (jump, Move to, Mirror, Link to) match paths written with
slashes, as `ID/IEx` for `PayoutID > IEx` (doc/adr/0064).
Alt-Shift with a letter is left to typing, as many layouts need it.

A page opens with its first item marked and no caret. Closing the ⋯ menu with Escape or a click beside it marks the first item too, so the keys reach the page again. The arrows move the mark, and so do Ctrl-N, Ctrl-P, Ctrl-F and Ctrl-B on a Mac, and Tab and Shift-Tab move it as Ctrl-F and Ctrl-B do; Enter edits the item and Escape goes back. While an item is marked, letters and Backspace change nothing: only chords do. Ctrl-J T on a marked item opens a list of tags: the one you pick is added and the item stays marked (doc/adr/0097).

Typing `/` at the start of a title, or after a space in it, lists the item's
commands, the way in on a phone (doc/adr/0081). Choosing one deletes the `/`
and runs it; Escape keeps the `/`. In a note, or inside a word or a URL, a
`/` is just a slash.

Ctrl-. folds the item; Ctrl-Shift-. collapses everything inside it, or
expands it all once nothing inside is open, as the item menu's Collapse
everything inside and Expand everything inside do (doc/adr/0054). On a
board it works on a card, and on a column's cards.

The breadcrumbs keep Home and the nearest levels that fit, the parent
first; the rest go behind a button that opens the whole path, as Ctrl-J U
does (doc/adr/0083). Ctrl-[ zooms out to the parent page.

Ctrl-Shift-] and Ctrl-Shift-[ open the page of the item after or
before the page shown. The names of those two items stand above the page
title and under its last item, and each opens its page; `:siblings:
counter` on Settings / Navigation shows a counter beside the title
instead. Next sibling and Previous sibling in the ⋯ menu do the same, and
on a touch screen so does a swipe along the bottom bar: left for the next
item, right for the previous one.

Shortcuts can be changed in the outline, so the change reaches every
device. Settings / Shortcuts (doc/adr/0096) is a tree of keys
(doc/adr/0106): each row is one piece, Ctrl, Cmd or Alt, a key, or Mac or
PC. A key under a modifier is pressed with it, a key under a key after it,
and the command column names what it runs, by the name the palette and ?
show (doc/adr/0102); `none` takes the key away. `Ctrl → j → g` with
`Agenda` opens the Agenda on Ctrl-J, then G. Cmd is ⌘, so its keys work on
a Mac only. A key is the character it types: `A` is Shift with a, and
Shift with a key that types nothing is one row, as `Shift+Tab`. A Mac or PC
row under a key sets what it runs on that machine. Every key the app comes
with is a row there, saved in the outline only once changed; the keys the
browser, the clipboard or the caret keep say why in their note. A row that
cannot be used shows red, with the reason under its name. From a shell:
`outline set key.Ctrl.b command Italic`.

## Properties and columns

An item's properties are `key: value` pairs such as `calories: 350 kcal`,
`effort: 1h30m`, `start: 9:00` (a time of day) or `protein: 12 g`, shown
as chips under its text (doc/adr/0032). The + at the right end of the
item being edited or under the mouse opens an Add menu (doc/adr/0068) with
Child item, Attachment…, Tag… and Property…. Property…, Ctrl-J P (⌘J P on a
Mac), Set a property… in the item menu or the Property button in the phone's
toolbar ask for a key, then a value, offering the ones in use; a click on a chip
changes or removes it, except on a value that is one URL: that opens the URL,
and the key edits it (doc/adr/0057). Each property syncs on its own.
Property… also offers the setting keys that mean something on the item, each
with what it does; a setting's values come with a line each, then About
<key>…, which opens its section of Help. A setting's chip says what it does
on hover, and typing `:logging: ` in a note offers its values the same way. Typing a line
`:calories: 350 kcal` into a note still works: it becomes a property when
the note is left. Exports write properties as such lines, as org mode does.
A note longer than three lines is cut in a list, except on a page shown in
Read. Opening its item shows it whole under the title, except on a page shown
as a tree or a map.
A note is prose: list lines and headings typed in it become child items when
the note is left, and a title stops at 200 characters, with a counter from 180
(doc/adr/0069).
A `Checks:` child types the properties under its parent (doc/adr/0071): one
child per property, `effort: one of` with a child per value, `estimate: integer`,
`deadline: date`, `start: time`, `note: text`, or `key: one of 1..9`, each with
`unique` in front when no two items under the parent may share a value. The
nearest `Checks:` up the tree decides a key. A value that breaks its check is
refused with a toast, in the app, in `outline set` and in `outline capture
--set`, and shows red when it got there another way. A setting whose values
are fixed, as `logging`, `view` or a template's `at`, is checked the same way
where it applies, unless a `Checks:` names its key (doc/adr/0111). A row
`children: link` under `Checks:` says what the direct children are: each one
link to an item or one web address (doc/adr/0135). An action that puts anything
else there is refused, in the app and by the CLI, one line pasted into a link
included, and a child typed or synced there shows red, on a board too. Bookmarks
has that rule without a row. A board's Checks button and
Ctrl-K, Edit checks of this page, zoom into the page's `Checks:` child, making
it when it is missing.
⋯ → Columns (Ctrl-J C) shows the page's properties as columns, each
parent showing the sum of its children. To choose the columns and how they
roll up, put a `columns` property on the page, as in org mode:

```
:columns: calories{+} protein{+} effort{max}
```

`{+}` sums (the default), `{min}`, `{max}` and `{mean}` take the least, most
or average of the children. A page with `:columns:`, and everything under
it, opens in column view. Cells are editable; a click writes the property.
On a phone each column is as wide as its widest value (doc/adr/0080). The
numbers take at most half the page and scroll sideways under a drag, while the
titles stay; a grip in the head moves the border between them, and every row
is one line until it is marked (doc/adr/0113).

A column with a formula in its braces is computed for every row below the
page that has no value of its own (doc/adr/0022). A day planned as a
timetable:

```
Monday
  :start: 9:00
  :columns: effort start{=previous.start + (previous.effort ?? 0m) ?? parent.start}
```

Each item then starts when the one above it ends, and the first item under
a parent at the parent's start: `??` takes the value on its left, or the one
on its right when the left has none, and binds looser than `+` and `-`. An
item without effort takes no time. An item with its own `:start:` keeps it,
and the items after it follow it (doc/adr/0088). A value starting with `=` is a
formula of the item's own, in any property and with or without columns:
`effort: =24:00 - start` on the last item of a day fills the rest of it.
Its chip shows the result, the formula on hover.
A formula that cannot be computed shows `error`, the reason on hover.
⋯ → Formula help (or Ctrl-K, `formula`) lists the syntax below, with
example pages it adds to the current page.
Formulas take amounts (`350 kcal`, `1h30m`, `9:00`),
`+ - * /`, another column of the row (`effort`), of the parent
(`parent.start`), the previous sibling (`previous.end`) or the item a
property of the row links (`food.kcal`, where `food` is
`[[id:…][Skyr vanilla]]`; doc/adr/0075), `before(key)`
over the siblings above, `sum`, `min`, `max`, `mean` over the children, and
`clock(…)` to show a duration as a time. A hyphen followed by a letter is
part of a key (`time-spent`); write `effort - 15m` or `effort-15m` to subtract.
A time plus a duration is a time, a time minus a time a duration; numbers
in different units do not add.

A linked read takes what the outline shows for the linked item, its own
value or what its formula computes, so one column serves ingredients,
portions and meals:

```
Food
  :columns: kcal{=grams * food.kcal / food.grams}
```

An ingredient types its `kcal` and `grams: 100`; a portion links it in
`food` and gives its own `grams`; an entry that links the portion follows
through to the ingredient. A column's formula fills only the items under
the page that declares it; a linked item elsewhere shows what is written on
it. A chip whose value is one link shows its label: a click on the label
opens the item, a click on the key edits the value.

A summary word before the formula makes the column roll up as well, as in
`kcal{sum = grams * per100 / 100}` (doc/adr/0077). A parent then shows the
sum of its children, a row with its own value and no values below keeps
it, and any other row computes the formula. A row in error makes every
total above it an error too. `round` after the summary word shows computed
values and sums as whole numbers; a sum adds the exact values.

## Insert from a list

A child titled `_settings` holds an item's settings, and its child `Insert`
holds lists to insert from (doc/adr/0078). Each list is a child of `Insert`,
titled as its tab, with a `query` in the language of query views and an
`insert` saying what a pick adds:

```
Food
  _settings
    Insert
      Foods
        :query: under:"Food/Database" has:grams
        :insert: link into food with grams
      Earlier days
        :query: under:"Food/Journal" -has:grams
        :insert: copy contents, last first
```

The lists apply to everything under the item, the item included; a nearer
`Insert` replaces them. Insert from a list… (Ctrl-J I I, the item menu, From
a list… in the + menu, the ⋯ menu for the page) opens a picker over the first
list's matches, a tab per list. `link into KEY with KEY KEY` adds a line
titled as the pick, with KEY linking it and each `with` key starting at the
pick's value; `copy` adds a copy of the pick with everything in it;
`copy contents` adds copies of its children. `, last first` lists the last
match first. Ctrl-K, Edit Insert lists of this page, zooms into the page's
`_settings` > `Insert`, making them when they are missing.

## Boards

Ctrl-J B (or Board in the View row of the ⋯ menu) shows the page as a Kanban board: its children
are the columns, theirs the cards (doc/adr/0031). It sets the page's `view`
property to `board`, so the page is a board on every device and the CLI
still sees an ordinary outline. Cards are edited in place like any item.
A card shows its children one level deep and folds like a row (the arrow,
Ctrl-., the item menu or Collapse all), and a column shows its note under
its title (doc/adr/0053). Cards and column titles have the outline's
bullet (doc/adr/0052): click it to open the item, drag it (mouse or
finger) to move a card between cards or a column between columns, and
right-click or long-press it for the item menu, which can also send a card
to another column. On touch screens, Send to column lists the destinations
and both sideways moves. More actions holds the less frequent commands,
including Delete. Tab / Shift-Tab (or Alt-Shift-→ / ←, or the toolbar's
indent buttons) move a card to the next or previous column at the same
height; on a column title they move the column. Enter on a card makes a
card and in a card's children a child, Backspace and Delete join cards of
one column only, and Ctrl-[ on a card's page goes back to the board. With a card marked, Ctrl-N and Ctrl-P stay in its column, and Ctrl-F and Ctrl-B, or Tab and Shift-Tab, go to the card at the same place in the neighbouring column. Keys that
mean nothing on a board are left out of the palette, the help and the ⋯
menu there (doc/adr/0051). "+ property" and dropping a file work on cards
and column titles as on rows. The buttons add cards and columns
("+ Add a card" puts it first in a column with `:new: top`), and so does
the thin line between two columns: click or tap it for an empty column
there, with the caret in its name.

## Logbook

A `:logging: moves` property on a page makes its children states, as org
mode logs TODO states (doc/adr/0103). On a board the columns are the states:
an item added to one, or moved into one, gets a line in its own `Logbook:`
child, folded and muted like `Checks:`, newest line first. A line is titled
with the state entered and carries `:entered:`, the time in UTC to the
minute, and `:from:`, a link to the parent it left; an added item has no
`:from:`, and a blank one waits for its first move. `:logging: nil` on a
column skips it. The device that moves the item writes the line in the same
change, so undo takes both back, and the CLI writes one too. Nothing is
pruned: a line is an item to delete, and a deleted card takes its log along.

"Log a note…" (Ctrl-J Z, the item menu, the palette) asks for one line and
puts it first in the item's `Logbook:`, with `:noted:`, the time in UTC to
the minute (doc/adr/0128). `outline log ITEM TEXT` writes the same line from
a shell and prints its id. Any item takes one, and an item without a Logbook
gets it. Outside an item the note goes to the page's own item, and a note on
a mirror goes to the item it mirrors. Home, Settings and its rows, `Checks:`,
`_settings` and their rows, Help, a mirror of a deleted item, a private item or
an item whose Logbook is private when this device has no key for it, and
anything inside a Logbook take none. A board draws no `Logbook:` as a column or
a card.

## Read view

Read in the View row of the ⋯ menu, or "Show this page in Read" in the
palette, shows the page as a document (doc/adr/0136, 0138): items with children
other than a Logbook are headings, notes are whole paragraphs, and an item with
neither is a list item. It sets the page's `view` property to `read`, and
`outline set ITEM view read` does the same from a shell. The rows are the
outline's, so typing, keys, swipes, search and selection work as in the
outline. The arrow at the right of a heading folds it. A bullet shows only
beside the row under the mouse; on a touch screen, Zoom in is in the item menu.

A page opened from a Read page is in Read too, unless it, or a page between
them, has a view of its own or `columns`. Outline in the View row clears the
property, or sets it to `outline` where the page would otherwise take Read
from a page above.

## Tree view

Tree in the View row of the ⋯ menu, or "Show this page as a tree" in the
palette, draws the page sideways: the title at the left, each level of
children to the right of its parent, joined by lines (doc/adr/0082). It sets
the page's `view` property to `tree`; Outline in the View row clears it, or sets
it to `outline` under a page shown in Read. The
nodes are the outline's rows, so typing, Enter, Tab, Shift-Tab, folding and
selection work as in the outline. A node shows its title, chips and up to
three lines of its note, without columns. The round button at a node's right
edge folds its branch and shows how many children it hides. The arrows go
across the drawing: up and down in a level, left to the parent, right to the
first child. Ctrl-N and Ctrl-P go down and up as the arrows do. A marked
node shows the mark colour, here and on a Map page. Drag a bullet onto a node's upper or lower half to put the item
before or after it, or onto its right third to make it the last child. The
page scrolls both ways; on a phone a finger scrolls it and rows take no
swipes.

## Map view

Map in the View row of the ⋯ menu, or "Show this page as a map" in the
palette, draws the title in the middle of the page and its branches all
around it (doc/adr/0089). It sets the page's `view` property to `map`. Each
branch gets a slice of the circle as wide as its share of the leaves, and each
level sits on a ring far enough out that no two nodes touch, so adding a node
moves the others. The nodes are the outline's rows and look like the Tree
view's: typing, Enter, Tab, Shift-Tab, folding and selection work as in the
outline, and the arrows follow the outline's order. Three levels are drawn
below the title; a third-level node with children shows "N inside", a link to
its page, and takes no Tab. Drag a bullet onto a node to make the item its
last child. The page opens with the title in the middle of the window and
scrolls both ways; on a phone a finger scrolls it and rows take no swipes.

## Kinds

An item that starts with one to three capitalised words of letters and a
colon, as `Question: …` or `Needs you: …`, shows them as a dark badge
(doc/adr/0027). Typing at the start of an item offers the kinds in use;
Ctrl-J K sets or removes the kind from anywhere in the item and leaves
the caret where it was. A click on a badge searches for it. The text stays
plain, so the CLI and search read `Question:` as written.

## Tags

A word with a `#` in front is a tag, in an item's text or its note: it
shows as a chip, a click searches for it, and typing `#` offers the tags in
use. The `#` must start a line or follow a space or an opening bracket, and
the tag needs a letter, so `.#flake`, `a#b` and `#123` stay plain text.
`\#word` writes a plain `#word` (the backslash shows only while editing), and
so does anything in backticks.

## Dates

A date is written as ISO text, `2026-10-14` or `2026-10-14 9:00`, in an
item, a note or a property, and shows as a chip: "today", "tomorrow",
"Tue 14 Oct", red once past (doc/adr/0036). Ctrl-J I D (⌘J I D), typing `!!`, or
`/` then Insert a date on a phone asks for a date and writes it at the caret: `tomorrow`, `fri`, `+3d`, `2w`,
`14.10.`, `14 oct`, `25` (the next 25th), each with an optional `9:00`. A
click on a chip changes or removes it. The properties `scheduled` and
`due` take their value from the same picker. Search understands
`due:today`, `due:<+7d`, `scheduled:this-week`, `date:>=2026-10-01` (any
date of the item: `scheduled`, `due` or one in its text) and `is:overdue`
(open, every date passed).

A time written with a trailing Z, `2026-10-14 9:00Z`, is UTC: its chip shows
the reader's local time, and query views by date and `date:` search file it under the
reader's local day. The text and `outline show` keep the UTC form. Without Z
nothing changes.

## Query views

A query node is a view: an item with `:type: query` and its search in
`:query:` (doc/adr/0108). Its page lists the items that match from all over
the outline, under the path to where they live, in place of its children
(doc/adr/0044). `:group: date` lists them by date instead: the open items
whose dates have all passed, then each coming day, then those without a
date, then the completed ones whose dates have passed; the line under each
row says where it lives and goes there. The rows are the items themselves:
edit, complete or date them in place. Keys that would move an item in the
outline do nothing in a view. In the tree the node has a magnifier for a
bullet and its search on a line under its name; a click on the line edits
the search. Query in the / commands or the item menu makes an item a query
node, and Plain item in the menu turns it back. A `:query:` on an item of
no type makes no view.

```
Open features
  :type: query
  :query: #feature is:open under:"Projects/Outliner" -draft
Due soon
  :type: query
  :query: #bug OR #todo due:<+7d
```

This one lists, by date, the open items with a date up to a week from
today, overdue ones included, and every open `#todo` item. An item sits
under its next date, which can be further ahead:

```text
:type: query
:query: is:open date:<=+7d OR is:open #todo
:group: date
```

Plain words, `#tag`, `is:open`, `is:done`, `is:overdue`, `is:query` and
the other types, `is:setting` (the lines of Help that name a setting's
value), `has:key`, `under:A/B`, the date words of search, `-`
before any of them, and `OR` between alternatives. `outline find QUERY
--query` answers the same language.

## Order of new and completed items

`:completed: last` on a page shows completed items after the open ones,
on that page and every page below it (`:completed: in place` turns it off
further down). Only the display changes; the CLI shows the same order.
`:new: top` on a page files new children at the top: the + button,
capture (unless the template says `:at:`) and `outline add --under`.
Alt-Shift-Enter adds a first child to any item.

## Links between items

Type `[[` or press Ctrl-J L to link to another item: it writes
`[[id:…][label]]`, as org mode does (doc/adr/0024). `[[Some text]]` links to
the first item with that text. A click follows a link; a zoomed item lists
what links to it under its title.

Ctrl-J R (or "Mirror here" in Ctrl-K) puts a mirror of another item here
(doc/adr/0043): a row with a hollow bullet that shows the item's text and
children, live and read-only, with its path on hover. Its bullet zooms to
the item, Enter or a tap on its text opens it; deleting it leaves the item,
and a mirror of a deleted item shows "gone". On a blank item the item
becomes the mirror, otherwise the mirror goes below. Sync, export and the
CLI see an ordinary item with a `mirror: <id>` property.

## Links to an item from outside

Ctrl-J Y, "Copy link" in an item's menu and "Copy link to this page" in the ⋯
menu copy a web address that opens the item zoomed in (doc/adr/0050), to
paste into chat, a pull request or notes. On phones and tablets that support
sharing, Share beside Copy link in the item menu opens the system share
sheet with the same address (doc/adr/0118). It includes the item's text as
the title unless the item is private.

The address starts from the first `link-base` property in the outline, such as
`link-base: https://dev.example.test/`, else from where the app was opened. A
link to an item this device has not received yet waits for the first sync
answer, then opens it, or goes to the top of the outline with "That item isn't
here".

## Attachments

Paste an image into an item, drop files on it, or press Ctrl-J A (also
in the item menu) to attach files. Each becomes a child of the item, of type
`file` and named as the file, placed like any new child (doc/adr/0133). It has a
📎 bullet, and an image shows as a picture that folds to its name and opens in a
viewer when clicked (doc/adr/0072). The ending of the name tells a picture, a
video or a page. Attaching from a note also puts a reference to the child at the
caret.

The file belongs to its item: delete the item and the file goes with it, undo
and the trash bring both back, and a copy of the item has a copy of the file. Files are kept
in the browser and uploaded once the sync server holds their item. After its
name a row shows the file's size, as the server reports it (doc/adr/0091),
`waiting to upload`, or `no file` when its bytes are nowhere. Backspace and
Delete do not join a file with the row beside it. From a shell:

```sh
outline attach "Outliner/TODO/Some bug" screenshot.png   # prints the child's id
outline file <child id>   # saves into a new temporary folder; prints the path and size
outline rm <child id>   # removes the attachment and its file
```

Select words in an open markdown, text or HTML attachment and press the
Annotate strip at the bottom of the viewer, or Ctrl-J E, to write a comment on
them (doc/adr/0120, doc/adr/0127). The comment becomes a child of the attachment, of type
`annotation`, with the words in its `on` property; `outline show` prints both
and `outline find --query is:annotation` lists every comment. The words stay
marked whenever the file opens; a tap on them shows the comment, with Resolve
to complete it and Zoom in to open it as the page.

## Trash

What you delete stays in Trash for 30 days, then it is erased on the server and
on every device (doc/adr/0140). Trash is a row on Home after Help, and a tap on
its bullet opens it. An item and all that was deleted with it are one entry,
newest first, with the place it was in, when it was deleted and by which client
of Settings / Clients. The arrow shows what is inside. In the last week an entry
says how many days are left.

Put back returns the item to its old place with everything under it, and links
to it work again. When the old place is gone too, a question says what is
missing and offers the item with its path, in the nearest place above that is
still there, or Cancel. Undo takes a Put back back.

On this page the search at the top looks through the trash, by title and by
client. What is deleted while you look waits behind a line that says how many.
No other search, query view or export finds a deleted item.

A limited client sees what was deleted in the part it reaches, by another client
too, and one that only reads has no Put back. What was deleted inside a private
item shows only on a device with its key. The CLI has no trash, and a device
without a sync server keeps none.

## Reading aloud

Read aloud in the item menu, or the Read aloud command on the marked item or
the one being edited, speaks the item and everything under it with the
browser's English voice (doc/adr/0116). A reading bar shows what is read, with
Pause, Skip and Stop; the row being read is highlighted. An open markdown or
text attachment has Read aloud in the viewer's bar. Neither command has a
default key; set one under Settings / Shortcuts. Reading stops when the phone
locks. A device without an English voice reads in its default voice, and a
voice that refuses a sentence pauses the reading with the browser's reason
(doc/adr/0120).

## Private items

Ctrl-J X (or Make private… in the item menu) sets the item's `private`
property to a key: its note, properties and everything under it are
encrypted with that key before they are synced (doc/adr/0029). The
headline stays readable. Devices without the key, the server and the CLI see only the headline and
a lock; the CLI refuses to write into it. Keys live in each browser: ⋯ →
Private keys makes one and shows it as a line to copy to your other
devices, where Add opens what is already there. There is no recovery: keep
a copy of each key.

## Plugins

A plugin is an item with a `plugin` property naming it and JavaScript in a

```js block of its note (doc/adr/0030); typed as lines, it reads:

```

Tools
:plugin: tools

```js
outline.command("Shout", async (item) =>
  outline.setText(item.id, item.text.toUpperCase()),
);
```

````

Its commands appear in Ctrl-K as `tools: Shout` and act on the item being
edited and what is under it:

- `outline.item(item)` reads `{id, text, note, properties, children, completed}`
- `outline.setText(item, text)`, `setNote(item, note)`
- `outline.setProperty(item, key, value)`, an empty value removing it; not
  `private`, `plugin` or `approved`
- `outline.complete(item, done)`, `done` false reopening it
- `outline.add(parent, text)` adds a child and returns its id
- `outline.toast(message)`

Each takes an item as the action got it or its id, and returns a promise; a
failed call shows its error as a toast, awaited or not. A change the outline
refuses, such as a plain item under Bookmarks or a line in Help, fails its call
with the reason (doc/adr/0135).

`outline.on(event, handler)` runs a handler by itself when an item is
`added`, `moved`, `completed` (or reopened) or `changed` (text, note or a
property) in this tab (doc/adr/0038). It gets `{item, from, to}`: for a
move the old and new parent, for an addition the parent as `to`; it may
read those and change the item and what is under it. Undo, redo, other
devices and a handler's own changes fire nothing, and what a handler does
is undone with the change that fired it. A board column with
`:completes: yes` that completes the cards put into it, and reopens those
taken out:

```js
const completes = (column) => column?.properties.completes === "yes";
outline.on("moved", async ({ item, from, to }) => {
  if (completes(to) && !item.completed) await outline.complete(item, true);
  if (completes(from) && !completes(to) && item.completed) await outline.complete(item, false);
});
outline.on("added", async ({ item, to }) => {
  if (completes(to) && !item.completed) await outline.complete(item, true);
});
```

A plugin runs in a sandbox without network, and only after a trusted
device approved this exact code in ⋯ → Plugins; changing the code, from
anywhere, stops it until it is approved again. A device is trusted when it
has the key `trust` (Make it trusted, then copy it with ⋯ → Private keys).

Settings / Plugins is the home of plugins, with an About item that explains
them; a plugin elsewhere in the outline runs as well.

## Capture

Ctrl-J N (or ⋯ → Capture…, or Ctrl-K) files a new item without leaving
the page (doc/adr/0023). Any item with a `:capture:` property is a template,
named by its text:

```
Meal
  :capture: Food/{date}
  :ask: grams=100 kcal protein
  :key: m
  :at: top
```

`:capture:` is a path or an item id (`{date}` is today, `{tomorrow}` the day
after, `{current-week}` and `{tomorrow-week}` their ISO weeks, like 2026-W48,
so `Food/{current-week}/{date}` files under the week, and `{current-weekday}`
and `{tomorrow-weekday}` their weekdays, like Friday, so
`Food/{current-week}/{current-weekday}` files under the day of the week;
missing pages are created), `:ask:` the properties to ask for, `:key:` the
letter that picks the template, `:at: top` files at the top. The grams field
opens holding 100, and `outline capture` writes it unless `--set` gives the
key. Without templates, items go to
`Inbox`. Settings / Capture templates is the home of templates, with an About
item that explains them (doc/adr/0070); Settings also holds Bookmarks,
Plugins and Shortcuts (doc/adr/0096), and Navigation, whose `:siblings:`
says how a page shows the items beside it (doc/adr/0130).

Help, after Settings, has a section per feature: what it does, where you
write each setting with what every value does, what the app writes, and a
folded example (doc/adr/0111). It comes with the build, is read-only, is
never synced and cannot be deleted. Search, links, query views and exports
leave it out, except on Help's own page, in a search with `is:setting` and
in a query view with `under:Help`. Trash, the row after it, comes with the
build in the same way; see "Trash".

The form's fields take the editor's typed triggers (doc/adr/0092): `[[`
links an item, shown as `[[Oat flakes]]` and filed by id, `!!` writes a date,
and `/` in Text opens Insert a date…, Link to an item, Bold, Italic and Code.
Open files the item and opens it with the caret after its text, for what the
form cannot do, such as tags; Ctrl-Enter (⌘-Enter) does the same from the
keyboard.

Straight into capture: long-press the installed app's icon → Capture, or
share a page or text to the app on Android. Any device can open
`<app>/?capture`, `?capture=Meal` or `?capture&text=…` (an iOS Shortcut, a
bookmark). To visit a template's target without filing anything (doc/adr/0059),
press Ctrl-J W and then the template's key, pick "Go to target: Meal" in
Ctrl-K, press Go there in the Capture dialog, click the value of a template's
`:capture:` chip, or open `<app>/?capture=Meal&go`. The target page is created
when missing, under the `:new:` order of its parent, so a `Plan` page with
`:new: top` keeps today first. From a shell: `outline capture "Oats" --template Meal --set
kcal=300`.

## Sync server

The sync server keeps the outline for every device and the CLI
(doc/adr/0011 to 0015). On NixOS it is the service `outline-sync`
(doc/adr/0042): `nix/module.nix`, imported by the machine's configuration
from this repository at a pinned commit. It listens on 127.0.0.1:8791,
keeps its database in `/var/lib/outline-sync/outline.db` and reads
`OUTLINE_TOKEN=…` from the file given as `environmentFile`.

```nix
services.outline-sync = {
  enable = true;
  environmentFile = "/var/lib/outline-sync-token.env";
};
```

```sh
sh scripts/new-sync-token.sh        # once: writes .env.sync with a random token
```

Put the server behind HTTPS where the devices reach it, for example with
`tailscale serve`. In the app on the first device: ⋯ → Sync…, that server's
address, and the token from `.env.sync`. That device uploads its outline.

### Clients

Every device, script and agent has a token of its own and an item under
Settings / Clients (doc/adr/0129). The first device adds its item by itself. To
connect another one, add an item under Clients, name it, and tap Pairing code
in the line under it:

- A phone or a browser scans the QR code, or takes the code in ⋯ → Sync….
  It then switches to the server's outline.
- The CLI runs `outline pair <code>` (see "CLI").
- An integration that sends a header gets a token instead. Tap Token and copy
  it, since it shows only once. It is sent as `Authorization: Bearer <token>`.

A code works once, within ten minutes. The line under a paired item shows when
the client was last used, and Pair again gives it a new token. Deleting the
item disconnects the client on its next request. Only a client whose item has
the property `manages` set to `yes` can change what is under Clients.

A client reaches the whole outline until its item says otherwise
(doc/adr/0132):

- A child `Only:` with a link to an item limits the client to that item and what
  is under it. Several of them add up.
- A child `Except:` with a link leaves that item and what is under it out.
- The property `access` set to `read` stops the client from writing.

Insert the link with the link picker (`[[`). A link typed as a title does not
count, and the line under the rule says so. A limited client also sees the names
of the items above what it reaches, gets only the files its items link, and
cannot manage clients.

The app works as a limited client too (doc/adr/0134). It shows the items above
what it reaches in grey and does not let you change them. ⋯ → Sync… says what the
device reaches. Connecting as a limited or read-only client replaces the outline
on the device, so it asks for a second tap when the device holds items.

The token from `.env.sync` is the shared token. It keeps working until you tap
Retire in the line under Clients. Give every device an item first, and check
that each item marked "made with the shared token" is yours. If no managing
client is left, a new `OUTLINE_TOKEN` and a restart bring the shared token
back.

### Running it

A new server version is installed when the pinned commit moves to one that
has it and the machine is rebuilt. Back up the database first: stop the
service and copy `outline.db` out of `/var/lib/outline-sync/`.

Elsewhere the flake runs the server as `outline-sync-server`, with
`OUTLINE_TOKEN`, `OUTLINE_DB`, `PORT` and `HOST`, and `Dockerfile.sync`
builds it into an image:

```sh
OUTLINE_TOKEN=… OUTLINE_DB=$HOME/outline.db PORT=8791 HOST=127.0.0.1 \
  nix run github:tino415/outliner#outline-sync-server
```

The package also holds the app, in `share/outline/app` (doc/adr/0045).
With `OUTLINE_APP_DIR` naming that directory the server serves it on the
same port, without the token; sync and attachments still need it. The
module sets it with `serveApp`, and `buildCommit` is the commit the ⋯ menu
shows:

```nix
services.outline-sync = {
  enable = true;
  environmentFile = "/var/lib/outline-sync-token.env";
  serveApp = true;
  buildCommit = outliner.shortRev;    # the fetchGit of this repository
};
```

## Migrations

A change to how the outline is stored is a migration appended to
`MIGRATIONS` in `src/migrations.ts` (doc/adr/0094). The outline's schema is
the number of migrations it has had, and a build's schema is the length of
the list. The server runs the new ones when it starts, keeping the fields as
they were in `fields_before_migration`, and syncs only with builds of the
outline's schema. Each device runs them again over its own outline after its
first sync on the new schema.

A migration:

- is a function from an outline to an outline, with no clock and no random id;
- changes nothing when run on an outline already in the new form;
- gives an item it creates an id derived from the item it came from and its
  place there, so a second run adds no twin;
- leaves a sealed note as it is;
- is never edited once released: a correction is the next migration.

Going back past a migration loses what devices had not sent. On the server,
stop the service, put `fields_before_migration` back as `fields`, set the
`schema` row of `meta` back and pin the commit before. On each device, clear
the site data and connect again.

## CLI

```sh
outline show                          # the whole outline
outline show "Projects/Garden" --ids
outline find "#ideas" --json
outline find "#feature is:open under:Projects/Outliner" --query
outline add "Buy seeds" --under Projects --note "before March"
printf '%s\n' "- Week" "  - Monday" | outline add - --under Plans   # prints each new item with its id
outline show <id> --json | outline add - --under Archive   # a copy, from the show --json shape
outline note <id> - < note.txt        # a note or title from stdin; titles stay under 200 characters,
                                      # notes hold no list lines or headings (doc/adr/0058)
outline set "Week 41/Monday/Lunch/Soup" calories 250 kcal
outline show "Week 41" --columns      # a table, parents summing their children
outline done <id>
outline move <id> --under Archive
outline move <id> --after "Projects/Garden"   # beside it, under its parent
outline show <id> --logbook           # with the Logbook: children, left out otherwise
outline log <id> "PR opened" --note "…"   # a line with the time, first in the item's Logbook:
outline add "Call the plumber" --before "Inbox/Pay rent"
outline export --opml > outline.opml
outline watch --json                  # a line per change, made anywhere, until stopped
outline settings logging              # what a setting does, where it is written, its values
outline help
```

`outline settings` with no key prints every setting, and needs no server.

`outline watch` asks the server for what is newer every 5 seconds
(`--every N`) and prints each change made from then on, on any device:
`{"event":"moved","id":…,"from":…,"to":…}`, and `added`, `completed`
(also reopening) and `changed`, as plugins get them (doc/adr/0039).
Private items print nothing. A script does the rest with `jq` and the
other commands; this one is the `:completes: yes` plugin of the Plugins
section, for moves made anywhere:

```sh
completes() { [ -n "$1" ] && outline show "$1" --json --depth 0 | jq -e '.properties.completes == "yes"' >/dev/null; }
outline watch --json | jq --unbuffered -c 'select(.event == "moved" or .event == "added")' |
  while read -r event; do
    id=$(jq -r .id <<<"$event")
    from=$(jq -r '.from // ""' <<<"$event")
    to=$(jq -r .to <<<"$event")
    done=$(outline show "$id" --json --depth 0 | jq -r '.completed // false')
    if completes "$to"; then [ "$done" = true ] || outline done "$id" >/dev/null
    elif completes "$from" && [ "$done" = true ]; then outline undone "$id" >/dev/null; fi
  done
```

Its own `outline done` comes back as a `completed` event, which it does
not listen to. Where it runs it has the token, with no sandbox or approval.

Install the `outline` package from the flake (Linux and macOS), or run
`node dist-node/outline.mjs` (Node 22 or later).

```sh
nix profile install github:tino415/outliner#outline
```

In a nix-darwin or home-manager configuration, add the repository as a
flake input and the package to the user's packages:

```nix
inputs.outliner.url = "github:tino415/outliner";
# ...
home.packages = [ inputs.outliner.packages.${pkgs.stdenv.hostPlatform.system}.outline ];
```

The package holds neither the server address nor the token. Add an item for
the CLI under Settings / Clients, tap Pairing code, and trade the code:

```sh
outline pair K7QM2-9XWPD --server https://server.example.ts.net:10001
outline whoami
```

`whoami` prints the client's name and what it reaches, such as
`Agents: only Projects/Garden; reads and writes`. A change outside that is
refused as a whole, and the CLI names the items.

`pair` writes `OUTLINE_SERVER` and `OUTLINE_TOKEN` as `KEY=value` lines to
`$XDG_CONFIG_HOME/outline/config` (`~/.config/outline/config` by default), a
file only its owner can read. The same names in the environment win over the
file. On the server's own machine the address can be `http://127.0.0.1:8791`.

The package reads its dependencies from `package-lock.json` itself
(`importNpmLock`), so a lockfile change needs no hash. CI builds
`.#outline` on every PR.

## Publishing

The sync server serves the app (see "Sync server"), so deploying the server
publishes it. The build uses relative paths, so `dist/` also works under any
sub-path of a static host:

```sh
podman compose exec app env BUILD_COMMIT=<short sha> npm run build
```
````
