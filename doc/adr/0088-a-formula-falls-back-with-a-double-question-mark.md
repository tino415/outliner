# 88. A formula falls back with `??` when a value is missing

- **Status:** accepted, 2026-11-29
- **Extends:** [0022](0022-computed-columns-with-formulas.md), its language
- **Applies to:** `src/formula.ts`, `src/formulaHelp.ts`

## Context

A day planned as `start{=parent.start + before(effort)}` counts every row
from the parent's start. A row pinned with its own `:start: 14:00` keeps its
time, but the rows after it still count from the parent, so they land before
it. Reading the row above, `previous.start + previous.effort`, follows a
pinned row, but the first row under a parent has no row above and gets no
value.

## Decision

- `a ?? b` is `a`, or `b` when `a` has no value: a missing property, a
  missing parent or previous row, or a sum with a missing side.
- It binds looser than `+ - * /`:
  `previous.start + previous.effort ?? parent.start` needs no brackets.
  Several chain left to right, `a ?? b ?? c`, and it works inside brackets
  and `clock(…)`.
- An error on the left stays an error; `??` does not hide it. The right side
  is computed only when the left has no value.
- The timetable in the README and the formula help reads
  `previous.start + (previous.effort ?? 0m) ?? parent.start`: a row without
  effort takes no time, instead of sending the rows after it back to the
  parent's start.

## Options considered

**A function, `fallback(a, b)` or `coalesce(a, b)`.** Rejected: the
language has functions over columns only, and `??` reads as JavaScript's.

**Treating a missing value as zero everywhere.** Rejected: `kcal / grams`
on a row without grams would then divide by zero, and an empty cell would
show 0.

## Consequences

- A pinned start moves every row after it, under the same parent.
- A row whose effort is in error makes the rows after it errors too, as with
  `before(effort)`.
