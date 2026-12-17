import { ItemId } from "./model";
import { itemLabel } from "./inline";
import { itemLink, mayShareTitle } from "./itemLink";
import { doc, state } from "./app";
import { toast } from "./chrome";
import { copyText } from "./clipboard";

export function copyLink(id: ItemId): void {
  copyLinkText(linkFor(id));
}

export function copyLinkToPage(): void {
  copyLink(state.zoom);
}

function linkFor(id: ItemId): string {
  return itemLink(doc(), id, location.origin + location.pathname);
}

function copyLinkText(url: string): void {
  copyText(url);
  toast("Link copied");
}

export function canShare(): boolean {
  return typeof navigator.share === "function" && matchMedia("(pointer: coarse)").matches;
}

export async function shareLink(id: ItemId): Promise<void> {
  const url = linkFor(id);
  try {
    await navigator.share(mayShareTitle(doc(), id) ? { url, title: itemLabel(doc().items[id].text, 80) } : { url });
  } catch (error) {
    if ((error as Error).name !== "AbortError") copyLinkText(url);
  }
}

