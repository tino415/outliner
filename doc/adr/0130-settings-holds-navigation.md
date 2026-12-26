# 130. Settings holds Navigation, where siblings says how a page shows the items beside it

- **Status:** accepted, 2026-12-26
- **Extends:** 70, 96 and 111
- **Applies to:** the kept items table in `src/model.ts`, the table of settings in `src/settingsHelp.ts`, `src/settingPlaces.ts`, the page head in `index.html` and `src/chrome.ts`

## Context

A page names the item before it and the one after it, above its title
and under its last item, and each name opens that page. Some outlines
read better with a counter beside the title instead. Which of the two a
page shows is a choice for the whole outline, and the outline had no
place for a setting that belongs to no page, template, bookmark, plugin
or key.

## Decision

Settings holds one more kept heading, Navigation, with the id
`navigation`, after Shortcuts. It is kept as record 70 keeps Capture
templates: made once, with a fixed title, never deleted and never
moved. It has no About; the Help page explains its setting.

Its property `siblings` takes `names` or `counter`. The table of
settings holds the row, with a place of its own, On Navigation, under
Settings, so the built-in check, the property picker and Help read it
as they read every other row. Navigation is made with `siblings: names`.
With the property removed, or holding a value the check refuses, a page
shows the names. No migration writes anything.

## Consequences

The setting is saved in the outline and syncs, so every device of an
outline shows the same hint. `siblings` is a key the app keeps on every
item: shown muted and never offered as a column. A further setting of
the whole outline is one more property of Navigation. A device still
running an older build does not know Navigation is kept and can delete
it; the next load on a current one makes it again, with
`siblings: names`.
