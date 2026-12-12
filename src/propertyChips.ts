import { Doc, Item, ItemId, SETTINGS, tagsProperty } from "./model";
import { escape, onlyUrl } from "./inline";
import { MIRROR } from "./mirrors";
import { keysDrawnByType } from "./nodeTypes";
import { Cell } from "./properties";
import { onlyReference } from "./references";
import { DATE_PROPERTIES, dateLabel, inReaderZone, readWrittenDate, today } from "./dates";
import { describedValueAt, rowsOfKeyAt } from "./settingPlaces";

/* An item's properties as chips under its text (doc/adr/0032); a click on one edits it. */

/** `computed` holds the results of the item's "=…" values; the chip shows the result, the formula on hover. */
export function propertyChipsHtml(
  doc: Doc,
  item: Item,
  shownElsewhere: ReadonlySet<string> = new Set(),
  computed: ReadonlyMap<string, Cell> = new Map(),
  breaking: ReadonlyMap<string, string> = new Map(),
): string {
  const drawn = keysDrawnByType(item);
  const tags = shownElsewhere.has("tags") ? [] : tagsProperty(item).filter(Boolean).map(tagChipHtml);
  const chips = [
    ...tags,
    ...Object.keys(item.properties)
      .filter((key) => key !== "approved" && key !== MIRROR && key !== "tags" && !shownElsewhere.has(key) && !drawn.has(key))
      .sort((a, b) => Number(SETTINGS.has(a)) - Number(SETTINGS.has(b)) || a.localeCompare(b))
      .map((key) => chipHtml(key, item.properties[key], computed.get(key), breaking.get(key), meaningOf(doc, item.id, key, item.properties[key]))),
  ];
  return chips.length ? `<div class="props">${chips.join("")}</div>` : "";
}

function tagChipHtml(tag: string): string {
  return `<button type="button" tabindex="-1" class="prop-chip tag-chip" data-tag="${escape(`#${tag.toLowerCase()}`)}">#${escape(tag)}</button>`;
}

function chipHtml(key: string, value: string, result: Cell | undefined, problem: string | undefined, meaning: string | null): string {
  const classes = ["prop-chip", SETTINGS.has(key) && "setting", result && "computed", result?.error && "error", problem && "bad"].filter(Boolean).join(" ");
  const shown = result?.text ?? value;
  const title = result?.error ? `${key}: ${value} (${result.error})` : problem ? `${key}: ${value} (${problem})` : meaning ? `${key}: ${value}, ${meaning}` : `${key}: ${value}`;
  const url = result ? undefined : onlyUrl(value);
  if (url && opensLink(key)) return linkChipHtml(key, `<a class="link prop-value" href="${escape(url)}" target="_blank" rel="noopener" tabindex="-1">${escape(url)}</a>`, classes, title);
  const reference = result ? null : onlyReference(value);
  if (reference && opensLink(key)) return linkChipHtml(key, `<span class="prop-value ref" data-ref="${escape(reference.target)}">${escape(reference.label)}</span>`, classes, title);
  const label = key === "private" ? `🔒 ${escape(value)}` : `<span class="prop-key">${escape(key)}</span> ${valueHtml(shown)}`;
  return `<button type="button" tabindex="-1" class="${classes}" data-key="${escape(key)}" title="${escape(title)}">${label}</button>`;
}

function opensLink(key: string): boolean {
  return key !== "private" && !SETTINGS.has(key) && !(DATE_PROPERTIES as readonly string[]).includes(key);
}

/** An <a> cannot sit inside a <button>, nor can a second button, so the key is the button and the value follows its link. */
function linkChipHtml(key: string, linkHtml: string, classes: string, title: string): string {
  const keyButton = `<button type="button" tabindex="-1" class="prop-key">${escape(key)}</button>`;
  return `<span class="${classes} link-chip" data-key="${escape(key)}" title="${escape(title)}">${keyButton} ${linkHtml}</span>`;
}

/** A date shows as a date chip does, "tomorrow" or "Tue 14 Oct", red once past (doc/adr/0036). */
function valueHtml(shown: string): string {
  const read = readWrittenDate(shown);
  if (!read) return `<span class="prop-value">${escape(shown)}</span>`;
  const date = inReaderZone(read);
  const now = today();
  return `<span class="prop-value${date.day < now ? " past" : ""}" data-date="${escape(shown)}">${escape(dateLabel(date, now))}</span>`;
}

/** A setting's chip says on hover what its value does here, or what the key does when the value is its own. */
function meaningOf(doc: Doc, id: ItemId, key: string, value: string): string | null {
  if (!SETTINGS.has(key)) return null;
  return describedValueAt(doc, id, key, value)?.meaning ?? rowsOfKeyAt(doc, id, key)[0]?.meaning ?? null;
}
