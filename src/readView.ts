import { doc, state } from "./app";
import { isRead } from "./model";
import { queryViewShown } from "./queryView";
import { showPageAs } from "./board";

/*
 * The Read view (doc/adr/0136, 0138): a page with `:view: read`, and the pages
 * under it, show their items as headings, whole notes and list items. The
 * rows are the ones the outline renders; only the style sheet differs.
 */

export function readShown(): boolean {
  return !queryViewShown() && isRead(doc(), state.zoom);
}

export function toggleRead(): void {
  showPageAs(readShown() ? "tree" : "read");
}
