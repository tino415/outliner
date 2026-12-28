import { BOOKMARKS, BOOKMARKS_ABOUT, Doc, ItemId, ROOT, appendChild, isPrivateItem, privateRootAbove, setText } from "./model";
import { onlyAddress } from "./inline";
import { onlyReference, referenceTo, resolveReference } from "./references";
import { isChecksItem } from "./checks";
import { isMirror } from "./mirrors";

/*
 * The list of bookmarks (doc/adr/0060) is the system item with the id
 * `bookmarks`. Each child that is a single link or a single URL is one
 * bookmark, and opens that item or address (doc/adr/0135).
 */

export type Destination = { zoom: ItemId } | { url: string };

export interface Bookmark {
  child: ItemId;
  /** 1..9, from the child's `key` property: Ctrl-J or ⌘J and that digit open it. */
  digit: number | null;
  destination: Destination;
}

export function bookmarksIn(doc: Doc): Bookmark[] {
  return (doc.items[BOOKMARKS]?.children ?? []).filter((child) => child !== BOOKMARKS_ABOUT && !isChecksItem(doc.items[child])).flatMap((child) => {
    const destination = destinationOf(doc, child);
    return destination ? [{ child, digit: digitOf(doc, child), destination }] : [];
  });
}

export function bookmarkForDigit(doc: Doc, digit: number): Bookmark | undefined {
  return bookmarksIn(doc).find((bookmark) => bookmark.digit === digit);
}

function destinationOf(doc: Doc, child: ItemId): Destination | null {
  if (isMirror(doc, child)) return null;
  const text = doc.items[child].text.trim();
  const link = onlyReference(text);
  if (link) {
    const target = resolveReference(doc, link.target);
    return target ? { zoom: target } : null;
  }
  const url = onlyAddress(text);
  return url ? { url } : null;
}

function digitOf(doc: Doc, child: ItemId): number | null {
  const written = doc.items[child].properties.key?.trim() ?? "";
  return /^[1-9]$/.test(written) ? Number(written) : null;
}

export type Bookmarking = { doc: Doc; outcome: "added" | "already" | "list" | "home" };

export function bookmarkPage(doc: Doc, page: ItemId): Bookmarking {
  if (page === ROOT) return { doc, outcome: "home" };
  if (page === BOOKMARKS) return { doc, outcome: "list" };
  if (bookmarksIn(doc).some((bookmark) => "zoom" in bookmark.destination && bookmark.destination.zoom === page)) {
    return { doc, outcome: "already" };
  }
  const added = appendChild(doc, BOOKMARKS, "");
  return { doc: setText(added.doc, added.id, referenceTo(page, titleToShow(doc, page))), outcome: "added" };
}

function titleToShow(doc: Doc, page: ItemId): string {
  const shareable = !isPrivateItem(doc, page) && privateRootAbove(doc, page) === null;
  return shareable ? doc.items[page].text : "Private item";
}
