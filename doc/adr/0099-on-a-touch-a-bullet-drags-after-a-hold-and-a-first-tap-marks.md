# 99. On a touch, a bullet drags after a hold and a first tap marks

- **Status:** accepted, 2026-12-07
- **Extends:** [52](0052-a-board-card-has-the-outlines-bullet.md) and
  [97](0097-navigating-is-a-mode-with-a-mark-and-no-caret.md)
- **Applies to:** `src/bullets.ts`, `src/tapToMark.ts`, `src/board.ts`, `src/clicks.ts`,
  `src/style.css`

## Context

Scrolling a board on a phone moved cards and started editing by mistake. A
bullet dragged after 5 px with no hold and never scrolled, and with a column
snapped in place the next column's bullets sit under a right thumb. A tap on
an item's text put the caret there at once, so the keyboard rose under the
thumb and the next touch typed a letter. A tap on the gap between two
columns added a column and started editing it.

## Decision

- The rules key on the event's `pointerType` being `touch`. A mouse or a pen
  on a phone, and a click from a test, act as before.
- A touch on a bullet that moves 5 px before 450 ms scrolls the page. Held
  still for 450 ms, the card lifts with an 8 ms buzz and the page stops
  scrolling until the finger lifts; moving then drags it, and lifting in place
  opens the item menu. A quick tap still opens the item.
- With nothing being edited, a tap on an item's text, note or column cell
  marks the item (the mark of 97) and raises no keyboard. A tap on the marked
  item edits it with the caret at the tap. While something is being edited, a
  tap on another item edits it at once, since the keyboard is already up.
- A tap on a link, tag, date, reference, attachment, mirror,
  toggle, "N inside" or bullet acts at once, as before. Enter, + Add a card
  and + Column still put the caret in the new item.
- The gaps between columns add nothing when tapped; on a touch screen they
  have no pointer cursor or hover look. The + Column button at the board's
  end stays.
- Row swipes in the tree (16) are unchanged.

## Options considered

**A read-only lock in the top bar, per device.** Rejected: a switch to
remember, and a locked phone still needs unlocking for a one-letter fix.

**Making text editable only for the marked item, in the row's markup.**
Rejected: a row would rebuild each time editing starts or stops. The first
tap instead makes its own editor non-editable until its click has passed,
which keeps the browser from focusing it.

## Consequences

- Editing an item on a phone takes two taps, and moving one takes a hold.
- Browser tests on phones that tap text to edit it tap twice, through
  `tapToEdit` in `e2e/helpers.ts`.
