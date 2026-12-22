# 123. A video child plays on its row and opens full screen from its name

- **Status:** accepted, 2026-12-22
- **Amends:** [0072](0072-an-attached-file-is-a-child-item.md), "Other files
  download", [0073](0073-an-html-attachment-opens-in-a-sandboxed-frame.md),
  "every other file downloads too", and
  [0086](0086-a-text-attachment-opens-in-the-viewer-as-plain-text.md)
- **Applies to:** `src/attachmentTitle.ts`, `src/inline.ts`,
  `src/attachments.ts`, `src/attachmentLinks.ts`, `src/render.ts`,
  `src/board.ts`, `src/model.ts`, `src/readAloud.ts`, `src/tapToMark.ts`,
  `src/style.css`

## Context

A short video of a feature in use is attached to its todo for review, and
the reviewer watches it on a phone and on the Mac. A click on an attached
video downloaded it, so it had to be played outside the app. The videos are
small: under a megabyte of webm or mp4.

## Decision

- An attachment child whose name ends in `.mp4`, `.m4v`, `.webm` or `.mov`,
  in any case, is a video. The stored type cannot tell, since the CLI stored
  every video as `application/octet-stream`; new uploads now carry
  `video/mp4`, `video/webm` or `video/quicktime`, and the link keeps no `!`.
- A video child draws a paused player on its row, as wide as the row's text,
  never taller than 70% of the screen, with the browser's controls. It does
  not play, loop or sound until played. The file loads when the row is
  drawn, as a picture does, and plays from a `blob:` URL of the type its
  name gives, since Safari does not play an `application/octet-stream` blob.
  Until the file is there, the row shows the name.
- It folds like a picture: its fold, Collapse all and Expand all turn it into
  its name and back, the fold is saved, and on a board card it folds as a
  picture does there (0085).
- A click on a folded video's name opens the full-screen viewer html pages
  use: a bar with the name, Download and Close, the video below it with the
  browser's controls. It starts playing and stays paused when the browser
  refuses. Close, Escape and Back close it and pause it; focus goes back
  where it was.
- A video the browser cannot play shows its name for the rest of the
  session, and a click on the name downloads it.
- A video link inside a note stays a 📎 name and downloads, as html and text
  links in a note do.
- Read aloud speaks a video child's name, as for a picture.

## Options considered

**Autoplay muted on the row.** Rejected: several videos on one todo would
all play at once, and the reviewer wants sound from the start.

**Open the viewer on a click on the row's player.** Rejected: the player's
own controls take the click, and a phone needs them to play in place.
