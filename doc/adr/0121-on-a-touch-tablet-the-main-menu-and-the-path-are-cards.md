# 121. On a touch tablet the main menu and the path are cards

- **Status:** accepted, 2026-12-19
- **Supersedes:** the bottom sheet of the path list on touch in
  [0083](0083-breadcrumbs-keep-home-and-the-nearest-levels-that-fit.md)
- **Applies to:** `src/style.css`

## Context

On touch screens the ⋯ menu and the path list opened as bottom sheets 10 px
from both screen edges. On a tablet that is a strip almost as wide as the
screen, with short items far apart, and it hides the Menu button that opened
it. The item menu was already a 340 px card on every touch screen.

## Decision

On a touch screen 600 px wide or more:

- The ⋯ menu is a 340 px card at the right edge, 8 px above the bottom bar,
  so Menu stays in sight. It keeps its items, its 44 px rows and its height
  limit of 70% of the screen.
- The path list is a 340 px card under the path button, where a desktop shows
  it.

Below 600 px both stay bottom sheets. The add menu keeps its sheet at every
width.

## Consequences

The split is by width alone, as for the item menu, so a phone held sideways
gets the cards too.
