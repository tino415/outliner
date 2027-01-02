import { doc, filter, state, ui } from "./app";
import { Item, ItemId, ROOT } from "./model";
import { DateSection, Group, byDate, byParent, groupingOf, parseQuery, queryMatches, queryOf } from "./query";
import { Day, dayLabel, fullDayLabel, today } from "./dates";
import { escape, plainText } from "./inline";
import { listedRowHtml } from "./listedRow";
import { pathOf } from "./search";
import { zoomTo } from "./navigation";
import { trashShown } from "./trashView";

/*
 * A query view (doc/adr/0044, 0108): zoomed into a query node, the
 * page lists the items that match from all over the outline, edited and
 * completed where they live; what would move them in the outline does
 * nothing here, since the view does not show where they would go.
 */

export function queryViewShown(): boolean {
  return !state.results && queryOf(doc().items[state.zoom]) !== null;
}

/** A page that lists what is elsewhere, in place of the items under it. */
export function listingShown(): boolean {
  return queryViewShown() || trashShown();
}

export function bindQueryView(): void {
  ui.listing.addEventListener("click", (event) => {
    const bullet = (event.target as HTMLElement).closest(".bullet");
    const item = bullet?.closest<HTMLElement>(".item");
    if (item) zoomTo(item.dataset.id!);
  });
}

export function renderQueryView(): void {
  const view = doc().items[state.zoom];
  const search = queryOf(view)!;
  ui.listing.innerHTML = search === "" ? `<p class="listed-empty">No search yet. Click the line under the title to write one.</p>` : matchesHtml(view, search);
}

function matchesHtml(view: Item, search: string): string {
  const now = today();
  const ids = queryMatches(doc(), ROOT, parseQuery(search, now), filter(), view.id);
  const sections =
    groupingOf(view) === "date"
      ? byDate(doc(), ids, now).map((group) => sectionHtml(dateTitle(group.section, now), group, group.section.kind))
      : byParent(doc(), ids).map((group) => sectionHtml(parentTitle(group.section), group, "parent", group.section));
  return ids.length ? sections.join("") : `<p class="listed-empty">Nothing matches ${escape(search)}.</p>`;
}

function sectionHtml(title: string, { ids }: Group<unknown>, kind: string, link?: ItemId): string {
  const heading = link ? `<a href="#/${encodeURIComponent(link)}">${escape(title)}</a>` : escape(title);
  return `<section class="listed-section listed-${kind}"><h2>${heading}</h2><ul class="listed-items">${ids.map((id) => listedRowHtml(id, kind !== "parent")).join("")}</ul></section>`;
}

function parentTitle(parent: ItemId): string {
  if (parent === ROOT) return "Home";
  return [...pathOf(doc(), parent), doc().items[parent].text || "Untitled"].map(plainText).join(" / ");
}

function dateTitle(section: DateSection, now: Day): string {
  if (section.kind === "overdue") return "Overdue";
  if (section.kind === "undated") return "Without a date";
  if (section.kind === "past") return "Done, dated earlier";
  const near = dayLabel(section.day, now);
  const full = fullDayLabel(section.day, now);
  return near === full ? full : `${near[0].toUpperCase()}${near.slice(1)} · ${full}`;
}
