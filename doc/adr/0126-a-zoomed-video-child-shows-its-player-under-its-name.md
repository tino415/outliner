# 126. A zoomed video child shows its player under its name

- **Status:** accepted, 2026-12-23
- **Amends:** [0123](0123-a-video-child-plays-on-its-row.md)
- **Applies to:** `src/render.ts`, `src/editing.ts`, `src/attachments.ts`,
  `src/style.css`

## Context

Record 0123 draws a video child's player on its row only. Zoomed into the
child, the page showed just its 📎 name, and a click on the name downloaded
the file. The page title is rebuilt whenever anything on the page renders, so
a player in it would start over on every sync or edit.

## Decision

- Zoomed into a video child, the page shows its 📎 name with the player under
  it: as wide as the title, never taller than 70% of the screen, paused, with
  the browser's controls, as on a row. The file loads when the page is drawn.
- A click on the name opens the full-screen viewer of 0123, as a folded name
  does on a row. The viewer pauses the players on the page, so the clip
  never plays twice.
- A video folded on its row still shows its player on its own page: the fold
  shortens the row only.
- The title is drawn again only when what it shows changes, so the player
  keeps playing while the rest of the page changes, or while a preview in it
  has not loaded, so a file that arrives later still shows. A player that has
  focus is not an editor: leaving it does not redraw its title or its row.
- Editing the title shows the raw link, hides the player and pauses it, as
  editing the row does.
- A video the browser cannot play shows only its name, and a click downloads
  it.
- A title that holds a video link among other words keeps showing the name
  only: the player is for an attachment child, a title that is one link.

## Options considered

**The player in place of the name, as on a row.** Rejected: the page title
then has no text to read or to click for the full-screen viewer.
