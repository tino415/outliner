import { ItemId, isReadOnly, setItemProperty } from "./model";
import { commitAndRender, doc, state, ui } from "./app";
import { EditorContext, caretNow } from "./editing";
import { END, columnViewShown, focusCaret, itemElementFor, render, treeEditors } from "./render";
import { savePrefs } from "./storage";
import { refusedAsReadOnly } from "./bookmarking";
import { problemWith } from "./checks";
import { toast } from "./chrome";
import { columnsScrollUnder, scrollCutCellIntoView, scrollingNumbersLeft } from "./columnFit";
import { COMMAND_KEY, isUnderShortcuts } from "./keyTree";
import { chooseValue } from "./propertyPicker";

type Direction = -1 | 1;

/** Switches the column view of the current page, remembering the choice for that page. */
export function toggleColumnView(): void {
  state.prefs = { ...state.prefs, columnPages: { ...state.prefs.columnPages, [state.zoom]: !columnViewShown() } };
  savePrefs(state.prefs);
  render(caretNow());
}

/** A click on an item's own cell turns it into a field; Enter or leaving it writes the property. */
export function bindColumnCells(): void {
  ui.tree.addEventListener("click", (event) => {
    const cell = (event.target as Element).closest<HTMLElement>(".cell");
    if (!cell || cell.classList.contains("rolled") || cell.querySelector("input")) return;
    const id = cell.closest<HTMLElement>(".item")!.dataset.id!;
    editCell(cell, id, cell.dataset.key!);
  });
}

// ---- Tab walks the cells: an item's text, its cells, then the next item's text ------------

export function walkFromText(c: EditorContext): void {
  if (c.isTitle) return;
  const [first] = editableKeysOf(c.id);
  if (first) return openCellLeaving(c, c.id, first);
  const next = rowBeside(c.id, 1);
  if (next) focusCaret({ id: next, offset: END });
}

export function walkBackFromText(c: EditorContext): void {
  if (c.isTitle) return;
  const previous = rowBeside(c.id, -1);
  if (!previous) return;
  const last = editableKeysOf(previous).at(-1);
  if (last) openCellLeaving(c, previous, last);
  else focusCaret({ id: previous, offset: END });
}

/** Leaving an item's text lifts the tags typed into it, which renders its row again; the cell opens in the row rendered then. */
function openCellLeaving(c: EditorContext, id: ItemId, key: string): void {
  c.editor.blur();
  setTimeout(() => openCell(id, key));
}

function walkFromCell(id: ItemId, key: string, direction: Direction): void {
  const keys = editableKeysOf(id);
  const beside = keys[keys.indexOf(key) + direction];
  if (beside) return openCell(id, beside);
  const nextRow = direction === 1 ? rowBeside(id, 1) : null;
  focusCaret({ id: nextRow ?? id, offset: END });
}

function editableKeysOf(id: ItemId): string[] {
  if (isReadOnly(id, "properties")) return [];
  return cellsOf(id)
    .filter((cell) => !cell.classList.contains("rolled"))
    .map((cell) => cell.dataset.key!);
}

function openCell(id: ItemId, key: string): void {
  const cell = cellsOf(id).find((each) => each.dataset.key === key);
  if (cell) editCell(cell, id, key);
}

function cellsOf(id: ItemId): HTMLElement[] {
  return [...(itemElementFor(id)?.querySelectorAll<HTMLElement>(":scope > .row .cell") ?? [])];
}

function rowBeside(id: ItemId, direction: Direction): ItemId | null {
  const rows = treeEditors().map((editor) => editor.dataset.id!);
  return rows.includes(id) ? (rows[rows.indexOf(id) + direction] ?? null) : null;
}

// ---- one cell as a field -------------------------------------------------------------------

function editCell(cell: HTMLElement, id: ItemId, key: string): void {
  if (key === COMMAND_KEY && isUnderShortcuts(doc(), id)) return chooseValue(id, key);
  if (refusedAsReadOnly([id], "properties")) return;
  scrollCutCellIntoView(cell);
  const shown = [...cell.childNodes];
  const input = Object.assign(document.createElement("input"), {
    className: "cell-input",
    value: doc().items[id].properties[key] ?? "",
  });
  input.setAttribute("aria-label", key);
  cell.replaceChildren(input);
  keepInsideScrollingNumbers(input);
  input.focus();
  input.select();
  let done = false;
  const problemNow = () => (doc().items[id] ? problemWith(doc(), id, key, input.value) : null);
  const finish = (save: boolean) => {
    if (done) return;
    done = true;
    const problem = save ? problemNow() : null;
    if (problem) toast(problem);
    const next = save && !problem && doc().items[id] ? setItemProperty(doc(), id, key, input.value) : doc();
    if (next === doc()) {
      cell.replaceChildren(...shown);
      return;
    }
    commitAndRender(next, caretNow());
  };
  const walkOn = (direction: Direction) => {
    const problem = problemNow();
    if (problem) return toast(problem);
    finish(true);
    walkFromCell(id, key, direction);
  };
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") finish(true);
    else if (event.key === "Escape") finish(false);
    else if (event.key === "Tab" && !event.ctrlKey && !event.metaKey && !event.altKey) walkOn(event.shiftKey ? -1 : 1);
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  input.addEventListener("blur", () => setTimeout(() => finish(true)));
}

function keepInsideScrollingNumbers(input: HTMLInputElement): void {
  if (!columnsScrollUnder(input)) return;
  const pastLeftEdge = scrollingNumbersLeft(input) - input.getBoundingClientRect().left;
  if (pastLeftEdge > 0) input.style.right = `${-pastLeftEdge}px`;
}

/** Notes are edited without renders, so cells catch up when a note loses focus. */
export function refreshAfterNoteEdit(): void {
  if (columnViewShown()) setTimeout(() => render(caretNow()));
}
