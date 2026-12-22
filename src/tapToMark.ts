import { ItemId } from "./model";
import { canMark, markItem, markedItem } from "./selection";

const EDITABLE_PARTS = ".text[data-id], .note[data-id], .cell";
const ACTS_AT_ONCE = "a.link, .tag, .kind, .ref, .date, .att, .att-image, .att-video, .mirror-text";
const TAKES_TYPING = "input:not([type=checkbox], [type=radio], [type=range], [type=button], [type=submit], [type=reset], [type=file], [type=color]), textarea";
const CLICK_WAIT_MS = 400;

let firstTap: { id: ItemId; held: { editor: HTMLElement; editable: string } | null } | null = null;

/** On a touch screen with no keyboard up, a first tap on an item's text, note or cell marks the item, and a tap on the marked item edits it. */
export function enableTapToMark(outlines: HTMLElement[]): void {
  window.addEventListener("pointerdown", endFirstTap, { capture: true });
  window.addEventListener("pointercancel", endFirstTap, { capture: true });
  window.addEventListener("pointerup", endFirstTapUnlessClicked, { capture: true });
  window.addEventListener("click", markInsteadOfClick, { capture: true });
  for (const outline of outlines) {
    outline.addEventListener("pointerdown", (event) => {
      if (event.pointerType !== "touch" || !event.isPrimary || keyboardIsUp()) return;
      const target = event.target as HTMLElement;
      const part = target.closest<HTMLElement>(EDITABLE_PARTS);
      const id = part?.closest<HTMLElement>(".item")?.dataset.id;
      if (!part || !id || target.closest(ACTS_AT_ONCE) || markedItem() === id || !canMark(id)) return;
      firstTap = { id, held: part.isContentEditable ? uneditableUntilItsClick(part) : null };
    });
  }
}

function keyboardIsUp(): boolean {
  const active = document.activeElement;
  return active instanceof HTMLElement && (active.isContentEditable || active.matches(TAKES_TYPING));
}

function uneditableUntilItsClick(editor: HTMLElement): { editor: HTMLElement; editable: string } {
  const editable = editor.contentEditable;
  editor.contentEditable = "false";
  return { editor, editable };
}

function markInsteadOfClick(event: MouseEvent): void {
  if (!firstTap) return;
  const { id } = firstTap;
  event.preventDefault();
  event.stopImmediatePropagation();
  endFirstTap();
  markItem(id);
}

function endFirstTapUnlessClicked(): void {
  const tap = firstTap;
  if (tap) setTimeout(() => firstTap === tap && endFirstTap(), CLICK_WAIT_MS);
}

function endFirstTap(): void {
  if (firstTap?.held) firstTap.held.editor.contentEditable = firstTap.held.editable;
  firstTap = null;
}
