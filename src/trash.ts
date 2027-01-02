import { Doc, Item, ItemId, ROOT, isKeptHeading, isMadeByTheApp, isPrivateItem, withSubtree } from "./model";
import { isSealed } from "./notes";
import { emptiedAfter, isOfEmptying, timeOf } from "./sync/clock";
import { Change, Field, Replica, allChanges, emptyReplica, lastParents, materialize, whoDeleted } from "./sync/replica";

/*
 * What is deleted and not yet erased (doc/adr/0140), read out of a replica. The
 * server reads it too, so there is no DOM in here.
 */

export const TRASH_STAYS_MS = 30 * 24 * 60 * 60 * 1000;

/** The clock since which each item is gone: its own deletion, or that of an item above it, or its later move there. */
export function goneSince(replica: Replica): Map<ItemId, string> {
  const since = new Map<ItemId, string | null>();
  const find = (id: ItemId): string | null => {
    const { deleted, parent } = replica[id] ?? {};
    if (deleted?.value === true) since.set(id, deleted.clock);
    if (since.has(id)) return since.get(id)!;
    since.set(id, null);
    const above = typeof parent?.value === "string" ? find(parent.value) : null;
    since.set(id, above && later(above, parent!.clock));
    return since.get(id)!;
  };
  Object.keys(replica).forEach(find);
  return new Map([...since].filter((entry): entry is [ItemId, string] => entry[1] !== null));
}

/** The clock its 30 days count from: since when it is gone, or what another device wrote in it later. */
export function staysSince(replica: Replica): Map<ItemId, string> {
  const lastWritten = (id: ItemId) => allChanges({ [id]: replica[id] }).filter(holdsContent).map(({ clock }) => clock);
  return new Map([...goneSince(replica)].map(([id, clock]) => [id, lastWritten(id).reduce(later, clock)]));
}

/** Whether the item got another id inside an encrypted one, which takes the text off its old id right after deleting it. */
export function movedIntoPrivate(replica: Replica, item: ItemId): boolean {
  const { deleted, text } = replica[item] ?? {};
  return deleted?.value === true && text?.value === "" && text.clock > deleted.clock && !isOfEmptying(text.clock);
}

// ---- what is erased ---------------------------------------------------------------------

function goneBefore(since: Map<ItemId, string>, until: number): [ItemId, string][] {
  return [...since].filter(([id, clock]) => timeOf(clock) <= until && !isKeptHeading(id));
}

/** The changes that take text, note and properties off what is gone since before `until`. */
export function emptied(replica: Replica, until: number): Change[] {
  return goneBefore(staysSince(replica), until).flatMap(([item, clock]) =>
    allChanges({ [item]: replica[item] })
      .filter(holdsContent)
      .map((change) => ({ ...change, value: change.field.startsWith("prop:") ? null : "", clock: emptiedAfter(later(change.clock, clock)) })),
  );
}

/** What is back in `doc` and was emptied elsewhere meanwhile, written again so that it wins over the emptying. */
export function contentAgain(accepted: Change[], doc: Doc, replica: Replica, stamp: () => string): Change[] {
  const emptyings = accepted.filter(({ item, clock }) => isOfEmptying(clock) && doc.items[item]);
  if (emptyings.length === 0) return [];
  const gone = goneSince(replica);
  return emptyings.filter(({ item }) => !gone.has(item)).map(({ item, field }) => ({ item, field, value: contentIn(doc.items[item], field), clock: stamp() }));
}

function contentIn(item: Item, field: Field): string | null {
  if (field === "text" || field === "note") return item[field];
  return item.properties[field.slice("prop:".length)] ?? null;
}

/** The name of the key stays, so that what is inside an encrypted item is still known to be private. */
function holdsContent({ field, value }: Change): boolean {
  if (field === "text" || field === "note") return value !== "";
  return field.startsWith("prop:") && field !== "prop:private" && value !== null;
}

// ---- what the trash shows ---------------------------------------------------------------

export interface TrashEntry {
  id: ItemId;
  /** The item first, then what was deleted with it. */
  ids: ItemId[];
  deletedAt: number;
  /** When the first of it is erased. */
  erasedAt: number;
  /** Unknown for a deletion older than the release and for one inside an encrypted item. */
  deletedBy: ItemId | undefined;
  /** The nearest item above that is in the outline. */
  place: ItemId;
  /** The gone items between `place` and the entry, from the top; null once one of them is erased. */
  goneAbove: ItemId[] | null;
}

const ONE_STEP_MS = 1000;

/** What was deleted in the last 30 days and is not back in `doc`, newest first. */
export function trashIn(replica: Replica, doc: Doc, now: number): TrashEntry[] {
  const since = goneSince(replica);
  const stays = staysSince(replica);
  const erasedAt = (id: ItemId) => timeOf(stays.get(id)!) + TRASH_STAYS_MS;
  const isInTrash = (id: ItemId) => stays.has(id) && erasedAt(id) > now;
  const nowKnownAs = latestIds(doc, since);
  const parents = lastParents(replica);
  const childrenOf = childrenBy(parents, isInTrash);
  const deletionAtOrAbove = (id: ItemId | undefined): ItemId | undefined => (id === undefined || replica[id]?.deleted?.value === true ? id : deletionAtOrAbove(parents.get(id)));

  const wasDeletedWith = (id: ItemId, above: ItemId): boolean => {
    if (replica[id].deleted?.value !== true) return true;
    const aboveDeleted = deletionAtOrAbove(above);
    if (aboveDeleted === undefined) return false;
    const [by, byAbove] = [whoDeleted(replica, id), whoDeleted(replica, aboveDeleted)];
    const apart = Math.abs(timeOf(replica[id].deleted!.clock) - timeOf(replica[aboveDeleted].deleted!.clock));
    return (by === undefined || byAbove === undefined || by === byAbove) && apart <= ONE_STEP_MS;
  };
  const isOwnEntry = (id: ItemId): boolean => {
    const parent = parents.get(id);
    return parent === undefined || doc.items[parent] !== undefined || !isInTrash(parent) || nowKnownAs(parent) !== parent || movedIntoPrivate(replica, parent) || !wasDeletedWith(id, parent);
  };
  const withWhatWentWithIt = (id: ItemId): ItemId[] => [id, ...(childrenOf.get(id) ?? []).filter((child) => !isOwnEntry(child)).flatMap(withWhatWentWithIt)];

  const whereItWas = (id: ItemId): Pick<TrashEntry, "place" | "goneAbove"> | null => {
    const above: ItemId[] = [];
    let isErased = false;
    for (let parent = parents.get(id); parent !== undefined; parent = parents.get(parent)) {
      parent = nowKnownAs(parent);
      if (doc.items[parent]) return { place: parent, goneAbove: isErased ? null : above };
      if (!since.has(parent) || movedIntoPrivate(replica, parent) || above.includes(parent)) return null;
      above.unshift(parent);
      isErased ||= !isInTrash(parent);
    }
    return null;
  };

  return [...since.keys()]
    .filter((id) => isInTrash(id) && !doc.items[id] && !isMadeByTheApp(id) && !isKeptHeading(id) && nowKnownAs(id) === id && isOwnEntry(id))
    .flatMap((id) => {
      const ids = withWhatWentWithIt(id);
      const where = whereItWas(id);
      if (!where || !mayShowFrom(doc, id, where.place) || !ids.some((each) => hasContent(replica, each))) return [];
      return [{ id, ids, deletedAt: timeOf(since.get(id)!), erasedAt: Math.min(...ids.map(erasedAt)), deletedBy: whoDeleted(replica, id), ...where }];
    })
    .sort((a, b) => (since.get(a.id)! > since.get(b.id)! ? -1 : 1));
}

/** The id an item goes by now: moving into a private item or out of one gave it another and left the old one deleted. */
function latestIds(doc: Doc, since: Map<ItemId, string>): (id: ItemId) => ItemId {
  const latest = new Map<ItemId, ItemId>();
  for (const [id, clock] of since) {
    const known = latest.get(idOutsidePrivate(id));
    if (known === undefined || since.get(known)! < clock) latest.set(idOutsidePrivate(id), id);
  }
  for (const id of Object.keys(doc.items)) latest.set(idOutsidePrivate(id), id);
  return (id) => (doc.items[id] ? id : (latest.get(idOutsidePrivate(id)) ?? id));
}

function idOutsidePrivate(id: ItemId): ItemId {
  return id.slice(id.lastIndexOf("~") + 1);
}

/** An item inside a private one shows only from there while that is private, and any other only from a place this device can read. */
function mayShowFrom(doc: Doc, id: ItemId, place: ItemId): boolean {
  const root = id.split("~")[0];
  if (id !== root && place.split("~")[0] === root) return true;
  if (id !== root && (!doc.items[root] || isPrivateItem(doc, root))) return false;
  for (let at: ItemId | null = place; at !== null; at = doc.items[at].parent) if (isSealed(doc.items[at].note)) return false;
  return true;
}

export function hasContent(replica: Replica, id: ItemId): boolean {
  return allChanges({ [id]: replica[id] }).some(holdsContent);
}

function childrenBy(parents: Map<ItemId, ItemId>, isWanted: (id: ItemId) => boolean): Map<ItemId, ItemId[]> {
  const children = new Map<ItemId, ItemId[]>();
  for (const [id, parent] of parents) {
    if (!isWanted(id)) continue;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent)!.push(id);
  }
  return children;
}

// ---- putting back ------------------------------------------------------------------------

export type Way = "with its path" | "nearest place";

/** The entry alone under the root, as it was. */
export function contentOf(replica: Replica, entry: TrashEntry): Doc {
  return asItWas(replica, entry.ids, lastParents(replica));
}

/** `doc` with the entry back, between the siblings its position puts it between, or last under another parent. */
export function putBack(doc: Doc, replica: Replica, entry: TrashEntry, way: Way): Doc {
  const path = way === "with its path" ? (entry.goneAbove ?? []) : [];
  const parents = lastParents(replica);
  const comesBackElsewhere = entry.goneAbove === null || entry.goneAbove.length > path.length;
  path.forEach((id, index) => index > 0 && parents.set(id, path[index - 1]));
  if (path.length > 0) parents.set(entry.id, path.at(-1)!);

  const hiddenUnder = childrenBy(parents, (id) => replica[id].deleted?.value !== true);
  const withHidden = (id: ItemId): ItemId[] => [id, ...(hiddenUnder.get(id) ?? []).flatMap(withHidden)];
  const ids = [...new Set([...path.flatMap(withHidden), ...entry.ids])];
  const back = asItWas(replica, ids, parents);
  const items = ids.map((id) => back.items[id]).filter((item): item is Item => item !== undefined);
  return withSubtree(doc, items, entry.place, comesBackElsewhere ? [] : upTo(doc, replica, ids[0], entry.place));
}

function asItWas(replica: Replica, [top, ...inside]: ItemId[], parents: Map<ItemId, ItemId>): Doc {
  const part = emptyReplica();
  const take = (id: ItemId, parent: ItemId): void => {
    const { deleted: _, ...fields } = replica[id];
    part[id] = { ...fields, parent: { value: parent, clock: fields.parent?.clock ?? "" } };
  };
  take(top, ROOT);
  for (const id of inside) take(id, parents.get(id)!);
  return materialize(part);
}

/** The siblings that sort before the item, and then the item. */
function upTo(doc: Doc, replica: Replica, id: ItemId, parent: ItemId): ItemId[] {
  const positionOf = (each: ItemId) => String(replica[each]?.position?.value ?? "");
  const isBefore = (sibling: ItemId) => replica[sibling]?.position !== undefined && positionOf(sibling) < positionOf(id);
  return [...doc.items[parent].children.filter(isBefore), id];
}

export function later(a: string, b: string): string {
  return a > b ? a : b;
}
