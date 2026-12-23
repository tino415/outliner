import { Doc, ItemId, ROOT, WORD_IDS, isPrivateItem, privateRootAbove } from "./model";
/*
 * A link to an item is `<base>#/<id>`, which opens it zoomed in
 * (doc/adr/0050). The base is the first `link-base` property in outline
 * order, else the address the app was opened at.
 */

const LINK_BASE = "link-base";

export function linkBaseIn(doc: Doc): string | null {
  const found = (id: ItemId): string | null => {
    for (const child of doc.items[id].children) {
      const written = doc.items[child].properties[LINK_BASE]?.trim();
      if (written) return written;
      const deeper = found(child);
      if (deeper) return deeper;
    }
    return null;
  };
  return found(ROOT);
}

export function itemLink(doc: Doc, id: ItemId, openedAt: string): string {
  const base = linkBaseIn(doc) ?? openedAt;
  const hash = id === ROOT ? "#/" : `#/${encodeURIComponent(id)}`;
  return base.replace(/#.*$/, "") + hash;
}

const LINK_TO_ITEM = /^(?:[a-z][a-z0-9+.-]*:\/\/\S*?)?#\//i;

/** The item a typed or pasted id, or a link to an item, names; a part of an id names nothing. */
export function itemNamedBy(doc: Doc, query: string): ItemId | null {
  const written = query.trim();
  const linked = idPartOfLink(doc, written);
  const id = linked === null ? written : decoded(linked);
  const isWordOfItsOwn = id === written && WORD_IDS.has(id);
  return id !== null && id !== ROOT && !isWordOfItsOwn && Object.hasOwn(doc.items, id) ? id : null;
}

function idPartOfLink(doc: Doc, written: string): string | null {
  if (LINK_TO_ITEM.test(written)) return written.replace(LINK_TO_ITEM, "");
  const base = linkBaseIn(doc)?.replace(/#.*$/, "");
  return base && written.startsWith(`${base}#/`) ? written.slice(`${base}#/`.length) : null;
}

function decoded(escaped: string): string | null {
  try {
    return decodeURIComponent(escaped);
  } catch {
    return null;
  }
}

/** A private item shares its address only: its words stay out of the share sheet. */
export function mayShareTitle(doc: Doc, id: ItemId): boolean {
  return !isPrivateItem(doc, id) && privateRootAbove(doc, id) === null;
}
