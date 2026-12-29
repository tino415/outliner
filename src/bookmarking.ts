import { BOOKMARKS, ItemId, Part, isKept, isReadOnly, keptNotice, readOnlyNotice } from "./model";
import { Bookmark, Destination, bookmarkForDigit, bookmarkPage } from "./bookmarks";
import { commitAndRender, doc, state } from "./app";
import { toast } from "./chrome";
import { zoomTo } from "./navigation";
import { OUTSIDE_REACH } from "./sync/protocol";
import { afterFirstSync, thisDevice } from "./syncing";
import { noticeOfRefusal, refusalToWrite, withSettingsItemsFor } from "./clientRules";

export function keepBookmarksItem(): void {
  afterFirstSync(() => commitAndRender(withSettingsItemsFor(thisDevice(), doc()), null));
}

export function goTo(destination: Destination): void {
  if ("url" in destination) window.open(destination.url, "_blank", "noopener");
  else zoomTo(destination.zoom);
}

export function openBookmark(digit: number): void {
  const found: Bookmark | undefined = bookmarkForDigit(doc(), digit);
  if (found) goTo(found.destination);
  else toast(`No bookmark has the key ${digit}`);
}

export function openBookmarkList(): void {
  commitAndRender(withSettingsItemsFor(thisDevice(), doc()), null);
  if (doc().items[BOOKMARKS]) zoomTo(BOOKMARKS);
  else toast(noticeWithoutBookmarks());
}

export function bookmarkThisPage(): void {
  const withList = withSettingsItemsFor(thisDevice(), doc());
  if (!withList.items[BOOKMARKS]) return toast(noticeWithoutBookmarks());
  if (refusedAsReadOnly([BOOKMARKS], "children")) return;
  const result = bookmarkPage(withList, state.zoom);
  const said = {
    added: "Added to Bookmarks",
    already: "Already in Bookmarks",
    list: "This is the list of bookmarks",
    home: "Open a page to bookmark it",
  }[result.outcome];
  commitAndRender(result.doc, null);
  toast(said);
}

/** A device whose row limits it makes no list where the server would refuse it. */
function noticeWithoutBookmarks(): string {
  return refusalToWrite(doc(), BOOKMARKS, thisDevice()) ?? noticeOfRefusal(OUTSIDE_REACH);
}

/** True, with a word to the user, when the change would touch the bookmarks item in a way it refuses. */
export function refusedAsKept(ids: ItemId[]): boolean {
  const kept = ids.find(isKept);
  if (!kept) return false;
  toast(keptNotice(kept));
  return true;
}

/** True, with a word to the user, when `part` of one of `ids` is read-only (doc/adr/0066). */
export function refusedAsReadOnly(ids: ItemId[], part: Part): boolean {
  const fixed = ids.find((id) => isReadOnly(id, part));
  if (!fixed) return false;
  toast(readOnlyNotice(fixed));
  return true;
}
