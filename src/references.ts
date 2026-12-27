import { Doc, ItemId, ROOT, isHelpLine, privateKeyOf } from "./model";
import { noteOutsideCode } from "./notes";

/*
 * References between items (doc/adr/0024), written as org links:
 * `[[id:ITEM][label]]` points at an item by id and survives renames;
 * `[[Some text]]` points at the first item with that text, as in Logseq.
 */

const REFERENCE = /\[\[([^[\]\n]+)\](?:\[([^[\]\n]+)\])?\]/g;

export function referenceTo(id: ItemId, text: string): string {
  return `[[id:${id}][${linkLabel(text)}]]`;
}

export function linkLabel(text: string): string {
  return text.replace(/[[\]\n]/g, " ").replace(/\s+/g, " ").trim() || "Untitled";
}

export interface Reference {
  target: string;
  label: string;
}

/** The link a value is made of, when it is nothing else; `[[Oats]]` is labelled Oats, `[[id:…]]` its target. */
export function onlyReference(value: string): Reference | null {
  const match = WHOLE_REFERENCE.exec(value.trim());
  return match ? { target: match[1], label: match[2] ?? match[1] } : null;
}

/** The items the links by id in a text name; a link by title names none, since another item can take that title. */
export function itemsLinkedIn(text: string): ItemId[] {
  return [...text.matchAll(REFERENCE)].filter(([, target]) => target.startsWith("id:")).map(([, target]) => target.slice(3));
}

export function linksByTitle(text: string): boolean {
  return [...text.matchAll(REFERENCE)].some(([, target]) => !target.startsWith("id:"));
}

const WHOLE_REFERENCE = new RegExp(`^${REFERENCE.source}$`);

export function resolveReference(doc: Doc, target: string): ItemId | null {
  if (target.startsWith("id:")) return doc.items[target.slice(3)] ? target.slice(3) : null;
  const wanted = target.trim().toLowerCase();
  const found = inReadingOrder(doc).find((id) => !isHelpLine(id) && doc.items[id].text.trim().toLowerCase() === wanted);
  return found ?? null;
}

/** For a link this device cannot follow: the private item it leads into, read from the id (doc/adr/0029). */
export function privateHolderOf(doc: Doc, target: string): ItemId | null {
  if (!target.startsWith("id:") || doc.items[target.slice(3)]) return null;
  const parts = target.slice(3).split("~");
  for (let length = parts.length - 1; length > 0; length--) {
    const holder = parts.slice(0, length).join("~");
    if (doc.items[holder] && privateKeyOf(doc.items[holder]) !== null) return holder;
  }
  return null;
}

export function linksAsLabels(doc: Doc, text: string): string {
  return text.replace(REFERENCE, (_, target: string, label: string | undefined) => {
    if (label) return label;
    const found = resolveReference(doc, target);
    return found ? doc.items[found].text : target;
  });
}

/** Links with the current title of the item each leads to, where it is found. */
export function linksAsTitles(doc: Doc, text: string): string {
  return text.replace(REFERENCE, (_, target: string, label: string | undefined) => {
    const found = resolveReference(doc, target);
    return found ? doc.items[found].text : (label ?? target);
  });
}

/** Items whose text or note refers to `id`, in reading order. */
export function backlinks(doc: Doc, id: ItemId): ItemId[] {
  return inReadingOrder(doc).filter((other) => {
    if (other === id || isHelpLine(other)) return false;
    const item = doc.items[other];
    return [...`${item.text}\n${noteOutsideCode(item)}`.matchAll(REFERENCE)].some((match) => resolveReference(doc, match[1]) === id);
  });
}

function inReadingOrder(doc: Doc): ItemId[] {
  const order: ItemId[] = [];
  const walk = (id: ItemId) => {
    for (const child of doc.items[id].children) {
      order.push(child);
      walk(child);
    }
  };
  walk(ROOT);
  return order;
}
