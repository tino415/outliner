import { Doc, Item, ItemId, ROOT, SETTINGS_ITEM, ancestors, insertChild, isBlank, isDescendant, isPrivateItem, privateRootAbove, setFlags } from "./model";
import { OutlineEvent, eventsBetween } from "./events";
import { inChecks, isChecksItem } from "./checks";
import { inSettings, isSettingsItem } from "./insertLists";
import { isMirror, liveMirrorTarget } from "./mirrors";
import { isSealed } from "./notes";
import { referenceTo } from "./references";

/*
 * A node with `:logging: moves` treats its children as states, as org mode
 * logs TODO states: an item added to one, or moved into one, gets a line in
 * its own `Logbook:` child, newest first (doc/adr/0103). A blank item added
 * there waits for its first move: a child would keep it from being blank.
 * A note logged on any item goes there too (doc/adr/0128).
 */

export const LOGBOOK_TITLE = "Logbook:";

export function isLogbookItem(item: Item | undefined): boolean {
  return item?.text.trim().toLowerCase() === LOGBOOK_TITLE.toLowerCase();
}

export function inLogbook(doc: Doc, id: ItemId): boolean {
  return [...ancestors(doc, id), id].some((each) => isLogbookItem(doc.items[each]));
}

export function withMovesLogged(before: Doc, after: Doc, now: Date): Doc {
  return eventsBetween(before, after)
    .filter((event) => entersAState(after, event))
    .reduce((logged, event) => withLine(logged, event, before, now), after);
}

export function withNoteLogged(doc: Doc, id: ItemId, text: string, now: Date): { doc: Doc; line: ItemId | null } {
  const title = text.trim();
  if (!title || sealedForNotes(doc, id) || inLogbook(doc, id)) return { doc, line: null };
  const { doc: withLogbook, id: logbook } = ensureLogbook(doc, id);
  const { doc: withEntry, id: line } = insertChild(withLogbook, logbook, 0, title);
  if (line === logbook) return { doc, line: null };
  return { doc: setFlags(withEntry, line, { properties: { noted: writtenMinute(now) } }), line };
}

/** The item itself or the Logbook it has, whichever this device has no key for. */
export function sealedForNotes(doc: Doc, id: ItemId): ItemId | undefined {
  return [id, logbookOf(doc, id)].find((each) => each !== undefined && isSealed(doc.items[each].note));
}

export function noteRefusal(doc: Doc, id: ItemId): string | null {
  if (id === ROOT) return "Home takes no note";
  if (id === SETTINGS_ITEM || isDescendant(doc, id, SETTINGS_ITEM)) return "Settings and its rows take no note";
  if (inLogbook(doc, id)) return "A Logbook and its lines take no note";
  if (inChecks(doc, id) || inSettings(doc, id)) return "Checks:, _settings and their rows take no note";
  if (isMirror(doc, id) && !liveMirrorTarget(doc, id)) return "A mirror of a deleted item takes no note";
  return null;
}

function entersAState(doc: Doc, { event, id, to }: OutlineEvent): boolean {
  if (event !== "added" && event !== "moved") return false;
  const item = doc.items[id];
  if (event === "added" && isBlank(item)) return false;
  return !sealedForNotes(doc, id) && !isMarker(item) && isState(doc, to!);
}

function isState(doc: Doc, id: ItemId): boolean {
  const state = doc.items[id];
  const node = state.parent ? doc.items[state.parent] : undefined;
  return loggingOf(node) === "moves" && loggingOf(state) !== "nil" && !isMarker(state);
}

function loggingOf(item: Item | undefined): string | undefined {
  return item?.properties.logging?.trim().toLowerCase();
}

function isMarker(item: Item): boolean {
  return isChecksItem(item) || isSettingsItem(item) || isLogbookItem(item);
}

function withLine(doc: Doc, { id, from, to }: OutlineEvent, before: Doc, now: Date): Doc {
  const { doc: withLogbook, id: logbook } = ensureLogbook(doc, id);
  const { doc: withEntry, id: line } = insertChild(withLogbook, logbook, 0, doc.items[to!].text);
  if (line === logbook) return doc;
  const leaksPrivateTitle = from !== null && isPrivate(before, from) && !isPrivate(doc, id);
  const left: Record<string, string> = from && !leaksPrivateTitle ? { from: referenceTo(from, before.items[from].text) } : {};
  return setFlags(withEntry, line, { properties: { entered: writtenMinute(now), ...left } });
}

export function logbookOf(doc: Doc, id: ItemId): ItemId | undefined {
  return doc.items[id].children.find((child) => isLogbookItem(doc.items[child]));
}

function ensureLogbook(doc: Doc, id: ItemId): { doc: Doc; id: ItemId } {
  const present = logbookOf(doc, id);
  if (present) return { doc, id: present };
  const added = insertChild(doc, id, doc.items[id].children.length, LOGBOOK_TITLE);
  return { doc: setFlags(added.doc, added.id, { collapsed: true }), id: added.id };
}

function isPrivate(doc: Doc, id: ItemId): boolean {
  return isPrivateItem(doc, id) || privateRootAbove(doc, id) !== null;
}

function writtenMinute(now: Date): string {
  return `${now.toISOString().slice(0, 16).replace("T", " ")}Z`;
}
