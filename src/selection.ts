import {
  ItemId,
  isFoldable,
  isKept,
  keptStays,
  completeAll,
  indentAll,
  moveAllDown,
  moveAllUp,
  outdentAll,
  removeAll,
  selectionRoots,
  setCollapsed,
  subtreeSize,
} from "./model";
import { subtreesAsText } from "./transfer";
import { mapDrawsChildrenOf } from "./mapView";
import { Focus, ItemSelection, commitAndRender, doc, filter, state, ui } from "./app";
import { EditorContext, actions, chooseTagFor, editorContext, editorOf } from "./editing";
import { refusedAsKept, refusedAsReadOnly } from "./bookmarking";
import { END, focusCaret, itemElementFor, textEditorFor, treeEditors } from "./render";
import { itemCount, toast, toastWithUndo } from "./chrome";
import { CLIPBOARD_BUFFER, copyText } from "./clipboard";
import { boardShown, filterForMoving, foldShows, moveSeveralSideways, stopAcrossColumns, stopInColumn } from "./board";
import { Across, nodeAcross, nodesShownUnder, sidewaysShown } from "./sideways";
import { queryViewShown } from "./queryView";

/** Where a move key takes the mark: down and up the shown rows, forward into an item and back out of it. */
export type Step = "next" | "previous" | "forward" | "back";

export const selectionActions = {
  extend(direction: -1 | 1): void {
    const { anchor, head, extending, picked } = state.selection!;
    const editors = treeEditors();
    const next = editors[editors.findIndex((editor) => editor.dataset.id === head) + direction];
    if (!next) return;
    state.selection = withPicked({ anchor, head: next.dataset.id!, ...(extending && { extending }) }, picked);
    paintSelection();
    next.scrollIntoView({ block: "nearest" });
  },

  step(step: Step): void {
    const { head, marked, extending } = state.selection!;
    if (extending) return carryHeadTo(stepFrom(head, step, { folds: false }) ?? head);
    if (!marked) return void markItem(stepFrom(head, step, { folds: false }) ?? head);
    const next = stepFrom(head, step, { folds: true });
    if (next) markItem(next);
  },

  toggleExtending(): void {
    const selection = state.selection!;
    if (selection.extending) return void markItem(selection.head);
    const range = selection.marked ? { anchor: selection.head, head: selection.head } : { anchor: selection.anchor, head: selection.head };
    state.selection = withPicked({ ...range, extending: true }, selection.picked);
    paintSelection();
  },

  togglePick(): void {
    const selection = state.selection!;
    if (!selection.marked) return pickTheRange();
    const { head, picked = [] } = selection;
    const next = stepFrom(head, "next", { folds: false }) ?? head;
    state.selection = withPicked({ anchor: next, head: next, marked: true }, picked.includes(head) ? picked.filter((id) => id !== head) : [...picked, head]);
    paintSelection();
    itemElementFor(next)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  },

  tab(direction: -1 | 1): void {
    if (markedItem()) return selectionActions.step(direction === 1 ? "forward" : "back");
    if (boardShown()) return;
    if (direction === 1) selectionActions.indent();
    else selectionActions.outdent();
  },

  edit(): void {
    const head = state.selection!.head;
    caretAskedFor = caretsBecomeMarks > 0;
    clearSelection();
    focusCaret({ id: head, offset: END });
  },

  escape(): boolean | void {
    const { head, marked, picked } = state.selection!;
    if (!marked) return void markItem(head);
    if (!picked) return false;
    state.selection = { anchor: head, head, marked };
    paintSelection();
  },

  indent(): void {
    if (!selectedRoots().every(mapDrawsChildrenOf) || refusedAsKept(selectedRoots())) return;
    commitAndRender(indentAll(doc(), selectedRoots(), filter()), null);
  },

  outdent(): void {
    commitAndRender(outdentAll(doc(), selectedRoots(), state.zoom), null);
  },

  onMark(run: (c: EditorContext) => boolean | void): boolean | void {
    const editor = markedEditor();
    if (!editor) return false;
    return keepingTheMark(() => run(editorContext(editor)));
  },

  editMarkWith(run: (c: EditorContext) => boolean | void): boolean | void {
    const editor = markedEditor();
    if (!editor) return false;
    selectionActions.edit();
    return run(editorContext(editor));
  },

  onMarkWithoutItem(run: () => void): boolean | void {
    if (!markedItem()) return false;
    keepingTheMark(run);
  },

  tagMark(): boolean | void {
    const marked = markedItem();
    if (!marked) return false;
    chooseTagFor(marked);
  },

  toParent(): boolean | void {
    const marked = markedItem();
    if (!marked) return false;
    const parent = doc().items[marked].parent;
    if (parent && parent !== state.zoom) markItem(parent);
  },

  swallow(): void {},

  toColumn(direction: -1 | 1): void {
    moveSeveralSideways(selectedRoots(), direction);
  },

  moveUp(): void {
    const roots = selectedRoots();
    if (roots.length > 0) commitAndRender(moveAllUp(doc(), roots, filterForMoving(roots[0])), null);
  },

  moveDown(): void {
    const roots = selectedRoots();
    if (roots.length > 0) commitAndRender(moveAllDown(doc(), roots, filterForMoving(roots[0])), null);
  },

  complete(): void {
    if (markedItem()) return void selectionActions.onMark((c) => actions.complete(c));
    if (refusedAsReadOnly(selectedRoots(), "completed")) return;
    commitAndRender(completeAll(doc(), selectedRoots()), null);
  },

  remove(): void {
    deleteSelected();
  },

  removeSeveral(): void {
    if (!markedItem()) deleteSelected();
  },

  copy(): void {
    const roots = selectedRoots();
    copyItems(roots);
    toast(`Copied ${itemCount(roots.length)}`);
  },

  cut(): void {
    copyItems(selectedRoots());
    deleteSelected();
  },

  selectPage(): void {
    selectWholePage();
  },
};

export function startSelection(anchor: ItemId, head: ItemId, carried: { extending?: true } = {}): void {
  editorOf(document.activeElement)?.blur();
  state.selection = { anchor, head, ...carried };
  paintSelection();
}

function carryHeadTo(head: ItemId): void {
  state.selection = { ...state.selection!, head };
  paintSelection();
  itemElementFor(head)?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

/** As `m` on a region in dired: every row of the range is picked, and the mark stays on its far end. */
function pickTheRange(): void {
  const { head, picked = [] } = state.selection!;
  const range = rangeIds().filter((id) => !picked.includes(id));
  state.selection = withPicked({ anchor: head, head, marked: true }, [...picked, ...range]);
  paintSelection();
}

function withPicked(selection: Omit<ItemSelection, "picked">, picked: ItemId[] = []): ItemSelection {
  return picked.length > 0 ? { ...selection, picked } : selection;
}

export function clearSelection(): void {
  if (!state.selection) return;
  state.selection = null;
  paintSelection();
}

export function selectWholePage(): void {
  const editors = treeEditors();
  if (editors.length === 0) return;
  startSelection(editors[0].dataset.id!, editors.at(-1)!.dataset.id!);
}

export function paintSelection(): void {
  keepPicksAndTheMarkOnScreen();
  const selected = selectedIds();
  if (selected.length === 0) state.selection = null;
  for (const outline of [ui.tree, ui.board]) outline.querySelectorAll(".item.selected, .item.marked, .item.head").forEach((item) => item.classList.remove("selected", "marked", "head"));
  const look = markedItem() ? "marked" : "selected";
  for (const id of selected) itemElementFor(id)?.classList.add(look);
  if (state.selection && (state.selection.extending || state.selection.picked)) itemElementFor(state.selection.head)?.classList.add("head");
  document.body.classList.toggle("selecting", selected.length > 0);
  ui.toolbar.classList.toggle("on-mark", selected.length > 0);
}

function keepPicksAndTheMarkOnScreen(): void {
  const selection = state.selection;
  if (!selection?.picked) return;
  const shown = new Set(shownIds());
  const { picked, ...rest } = selection;
  const stillPicked = picked.filter((id) => shown.has(id));
  const lastPicked = stillPicked.at(-1);
  const markedWhereShown = rest.marked && !shown.has(rest.head) && lastPicked ? { anchor: lastPicked, head: lastPicked, marked: rest.marked } : rest;
  state.selection = withPicked(markedWhereShown, stillPicked);
}

// ---- the mark: one item chosen by the keyboard, with no caret ----------------------------

/** The head of the mark, only while nothing is picked: a command written for one marked item leaves picked items to the commands for several. */
export function markedItem(): ItemId | null {
  const selection = state.selection;
  return selection?.marked && !selection.picked ? selection.head : null;
}

function markedEditor(): HTMLElement | null {
  const marked = markedItem();
  return marked ? textEditorFor(marked) : null;
}

/** A query view lists items from all over and keeps its own keys, so nothing is marked there. */
export function markItem(id: ItemId, { scroll = true } = {}): boolean {
  const row = rowToMark(id);
  if (!row) return false;
  if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
  state.selection = withPicked({ anchor: id, head: id, marked: true }, state.selection?.picked);
  paintSelection();
  if (scroll) row.scrollIntoView({ block: "nearest", inline: "nearest" });
  return true;
}

export function canMark(id: ItemId): boolean {
  return rowToMark(id) !== null;
}

function rowToMark(id: ItemId): HTMLElement | null {
  if (id === state.zoom || queryViewShown()) return null;
  return itemElementFor(id)?.querySelector<HTMLElement>(":scope > .row") ?? null;
}

export function markFirstItem({ scroll = true } = {}): boolean {
  const first = treeEditors()[0];
  return first !== undefined && markItem(first.dataset.id!, { scroll });
}

/** With a mouse or a trackpad the keyboard is at hand, so a page shown with no caret marks its first item; a touch screen waits for a key. */
export function markFirstItemUnderAPointer({ scroll = true } = {}): void {
  if (!matchMedia("(pointer: fine)").matches || state.selection || takesTyping(document.activeElement)) return;
  markFirstItem({ scroll });
}

function takesTyping(element: Element | null): boolean {
  return Boolean(editorOf(element)) || element instanceof HTMLInputElement || Boolean(element?.closest("dialog[open]"));
}

let caretsBecomeMarks = 0;

/** Set when the command run asks for the caret on purpose, as editing the marked item does: the caret it gets stays. */
let caretAskedFor = false;

export function caretBecomesMark(): boolean {
  return caretsBecomeMarks > 0 && !caretAskedFor;
}

/** Runs a command written for the caret so that wherever it would leave the caret, it leaves the mark instead. */
export function keepingTheMark<T>(run: () => T): T {
  caretsBecomeMarks++;
  try {
    return run();
  } finally {
    caretsBecomeMarks--;
    if (caretsBecomeMarks === 0) leaveTheMarkWhereTheCaretWent();
  }
}

function leaveTheMarkWhereTheCaretWent(): void {
  const editor = editorOf(document.activeElement);
  if (editor && !caretAskedFor) markInsteadOfCaret(editor.dataset.id!);
  caretAskedFor = false;
}

/** Where a caret was asked for while a command runs on the mark: the page title is not a stop, so the page's first item takes it. */
export function markInsteadOfCaret(id: ItemId): void {
  if (id === state.zoom) markFirstItem();
  else markItem(id);
}

function stepFrom(id: ItemId, step: Step, { folds }: { folds: boolean }): ItemId | null {
  if (boardShown()) return step === "next" || step === "previous" ? stopInColumn(id, step === "next" ? 1 : -1) : stopAcrossColumns(id, step === "forward" ? 1 : -1);
  if (sidewaysShown()) return nodeOnTreePage(id, step);
  if (step === "next" || step === "previous") return shownRowNextTo(id, step === "next" ? 1 : -1);
  return step === "forward" ? intoItem(id, folds) : outOfItem(id, folds);
}

const ACROSS: Record<Step, Across> = { next: "down", previous: "up", forward: "right", back: "left" };

function nodeOnTreePage(id: ItemId, step: Step): ItemId | null {
  const node = nodeAcross(doc(), state.zoom, id, ACROSS[step], nodesShownUnder);
  return node === state.zoom ? null : node;
}

function shownRowNextTo(id: ItemId, direction: -1 | 1): ItemId | null {
  const ids = shownIds();
  return ids[ids.indexOf(id) + direction] ?? null;
}

function intoItem(id: ItemId, folds: boolean): ItemId | null {
  if (folds && canFold(id) && doc().items[id].collapsed) {
    commitAndRender(setCollapsed(doc(), id, false), null);
    return null;
  }
  const next = shownRowNextTo(id, 1);
  return next && doc().items[next].parent === id ? next : null;
}

function outOfItem(id: ItemId, folds: boolean): ItemId | null {
  if (folds && canFold(id) && !doc().items[id].collapsed) {
    commitAndRender(setCollapsed(doc(), id, true), null);
    return null;
  }
  const parent = doc().items[id].parent;
  return parent && parent !== state.zoom ? parent : null;
}

function canFold(id: ItemId): boolean {
  return !state.results && isFoldable(doc().items[id]) && foldShows(id);
}

function shownIds(): ItemId[] {
  return treeEditors().map((editor) => editor.dataset.id!);
}

/** The shown rows that are picked, with the rows of the range unless the mark walks among picked items. */
function selectedIds(): ItemId[] {
  const selection = state.selection;
  if (!selection) return [];
  const picked = new Set(selection.picked);
  const inRange = new Set(selection.marked && selection.picked ? [] : rangeIds());
  return shownIds().filter((id) => picked.has(id) || inRange.has(id));
}

function rangeIds(): ItemId[] {
  const ids = shownIds();
  const anchor = ids.indexOf(state.selection!.anchor);
  const head = ids.indexOf(state.selection!.head);
  if (anchor === -1 || head === -1) return [];
  return ids.slice(Math.min(anchor, head), Math.max(anchor, head) + 1);
}

/** Deleting one marked item leaves the mark on the nearest row; deleting several leaves the caret, as before. */
function deleteSelected(): void {
  if (markedItem()) keepingTheMark(() => deleteItems(selectedRoots()));
  else deleteItems(selectedRoots());
}

export function selectedRootCount(): number {
  return markedItem() ? 0 : selectedRoots().length;
}

export function selectedRoots(): ItemId[] {
  return selectionRoots(doc(), selectedIds());
}

/** Deletes whole subtrees, puts the caret on the nearest surviving row and offers undo. */
export function deleteItems(everything: ItemId[]): void {
  const roots = everything.filter((id) => !isKept(id));
  if (roots.length === 0) return void refusedAsKept(everything);
  const count = subtreeSize(doc(), roots);
  const focus = focusAfterRemoving(roots);
  state.selection = null;
  commitAndRender(removeAll(doc(), roots), focus);
  toastWithUndo(`Deleted ${itemCount(count)}${roots.length < everything.length ? `; ${keptStays(everything)}` : ""}`);
}

export function focusAfterRemoving(roots: ItemId[]): Focus[] {
  const { before, after } = rowsAround(roots);
  return [before && { id: before, offset: END }, after && { id: after, offset: 0 }].filter(Boolean) as Focus[];
}

/** The nearest rows above and below `roots` that are not inside any of them. */
export function rowsAround(roots: ItemId[]): { before: ItemId | null; after: ItemId | null } {
  const removed = new Set(roots);
  const isInside = (editor: HTMLElement) => {
    for (let item = editor.closest<HTMLElement>(".item"); item; item = item.parentElement!.closest<HTMLElement>(".item")) {
      if (removed.has(item.dataset.id!)) return true;
    }
    return false;
  };
  const editors = treeEditors();
  const first = editors.findIndex(isInside);
  if (first === -1) return { before: null, after: null };
  const after = editors.slice(first).find((editor) => !isInside(editor));
  return { before: editors[first - 1]?.dataset.id ?? null, after: after?.dataset.id ?? null };
}

export function copyItems(ids: ItemId[]): void {
  copyText(subtreesAsText(doc(), ids));
}

export function endSelectionWhenSomethingTakesFocus(): void {
  document.addEventListener("focusin", (event) => {
    const target = event.target as Element;
    if (!target.classList?.contains(CLIPBOARD_BUFFER) && !target.closest?.("#palette")) clearSelection();
  });
}
