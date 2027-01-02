import { caretNow } from "./editing";
import { Focus, commitAndRender, doc, filter, state, ui } from "./app";
import { Doc, Item, ItemId, ROOT, ViewFilter, indexInParent, insertShownChild, isBoard, isRead, moveTo, newChildIndex, setItemProperty, shownChildren } from "./model";
import { countLabel } from "./counts";
import { escape, renderTextOf } from "./inline";
import { propertyChipsHtml } from "./propertyChips";
import { bulletMark, inResults, ownFormulaResults, problemLineHtml, typeFieldsHtml } from "./render";
import { typeOf } from "./nodeTypes";
import { codeShownFor, noteEditorHtml } from "./noteEditor";
import { isMirror, mirrorBulletTitle, mirrorTextHtml } from "./mirrors";
import { Drop, DropPlaces, scrollPageToward } from "./bullets";
import { isByTouch } from "./clicks";
import { listingShown } from "./queryView";
import { checksItemOf, ensureChecks, inChecks, isChecksItem, problemWithShape, problemsOfItem } from "./checks";
import { isOutside } from "./clients";
import { refusedAsReadOnly } from "./bookmarking";
import { isLogbookItem } from "./logbook";
import { isSettingsItem } from "./insertLists";
import { zoomTo } from "./navigation";
import { sidewaysShown } from "./sideways";
import { mapShown } from "./mapView";
import { readShown } from "./readView";
import { FileItem, fileOf, showsInPlace } from "./fileItems";

/*
 * The board view (doc/adr/0031): an item with `:view: board` shows its
 * children as columns and their children as cards. Cards are ordinary items,
 * edited in place; moving one to another column moves it in the outline.
 */

/** How the page is shown: `tree` is the outline, `sideways` the tree laid out from the title to the right, `map` the branches all around the title, `read` a document of headings and whole notes. */
export type View = "tree" | "board" | "sideways" | "map" | "read";

export function shownView(): View {
  if (boardShown()) return "board";
  if (mapShown()) return "map";
  if (sidewaysShown()) return "sideways";
  return readShown() ? "read" : "tree";
}

const VIEW_PROPERTY: Record<Exclude<View, "tree">, string> = { board: "board", sideways: "tree", map: "map", read: "read" };

export function showPageAs(view: View): void {
  if (view === "read" && isRead(doc(), state.zoom)) return;
  if (refusedAsReadOnly([state.zoom], "properties")) return;
  const property = view === "tree" ? propertyOfOutline(doc(), state.zoom) : VIEW_PROPERTY[view];
  commitAndRender(setItemProperty(doc(), state.zoom, "view", property), caretNow());
}

/** A page is an outline without a `view`, except where it would then take Read from a page above. */
function propertyOfOutline(doc: Doc, page: ItemId): string {
  return isRead(setItemProperty(doc, page, "view", ""), page) ? "outline" : "";
}

export function boardShown(): boolean {
  return !listingShown() && isBoard(doc().items[state.zoom]);
}

export function isColumn(id: ItemId): boolean {
  return boardShown() && doc().items[id].parent === state.zoom;
}

export function isCard(id: ItemId): boolean {
  const parent = doc().items[id].parent;
  return Boolean(parent) && isColumn(parent!);
}

/** A column or a card moves past the siblings the board does not draw. */
export function filterForMoving(id: ItemId): ViewFilter {
  return isColumn(id) || isCard(id) ? { ...filter(), leavesOut: (item) => setsUpItsParent(item) || isLogbookItem(item) } : filter();
}

/** On a board a card shows whether it is folded, and so does a picture among a card's children; a column, and a card's other children, show their children another way. */
export function foldShows(id: ItemId): boolean {
  return !boardShown() || isCard(id) || isPictureOnCard(id);
}

/** On a board the folds inside a column or a card show; a card's children show what is under them as "N inside". */
export function foldsInsideShow(id: ItemId): boolean {
  return !boardShown() || isColumn(id) || isCard(id);
}

function isPictureOnCard(id: ItemId): boolean {
  const parent = doc().items[id].parent;
  return Boolean(parent) && isCard(parent!) && showsInPlace(shownFile(id));
}

function isCodeNode(id: ItemId): boolean {
  return codeShownFor(doc().items[id]) !== null;
}

function shownFile(id: ItemId): FileItem | null {
  return isMirror(doc(), id) ? null : fileOf(doc().items[id]);
}

function fileClasses(id: ItemId): (string | false)[] {
  const file = shownFile(id);
  const folded = showsInPlace(file) && doc().items[id].collapsed;
  return [file?.image === true && "image-child", file?.video === true && "video-child", folded && "picture-folded", isCodeNode(id) && "code-node"];
}

/** Joining two items on a board keeps to two cards of one column, so no card hides inside another column's title or card. */
export function joinStaysInColumn(id: ItemId, other: ItemId): boolean {
  const parent = doc().items[id].parent;
  return !boardShown() || (parent === doc().items[other].parent && parent !== state.zoom);
}

/** Out of a card's page straight back to its board; the column's page stays a breadcrumb away. */
export function pageAbove(page: ItemId): ItemId {
  const parent = doc().items[page].parent ?? ROOT;
  const grandparent = doc().items[parent].parent;
  return grandparent && isBoard(doc().items[grandparent]) ? grandparent : parent;
}

export function toggleBoard(): void {
  showPageAs(isBoard(doc().items[state.zoom]) ? "tree" : "board");
}

/** Zooms into the Checks: child of the page, making it first when the page has none. */
export function editChecksOfPage(): void {
  if (inChecks(doc(), state.zoom)) return;
  if (!checksItemOf(doc(), state.zoom) && refusedAsReadOnly([state.zoom], "children")) return;
  const checks = ensureChecks(doc(), state.zoom);
  if (checks.doc !== doc()) commitAndRender(checks.doc, null);
  zoomTo(checks.id);
}

export function renderBoard(): void {
  const columns = columnsOnBoard();
  ui.board.innerHTML =
    columns.map((id) => columnGapHtml(id) + columnHtml(id)).join("") +
    `<button type="button" class="board-new-column" data-board-new-column>+ Column</button>` +
    `<button type="button" class="board-checks" data-board-checks title="The checks that type the properties of this board">Checks</button>`;
}

function columnsOnBoard(): ItemId[] {
  return shownOnBoard(state.zoom).filter(isNoLogbook);
}

function cardsOnBoard(column: ItemId): ItemId[] {
  return shownOnBoard(column).filter(isNoLogbook);
}

function isNoLogbook(id: ItemId): boolean {
  return !isLogbookItem(doc().items[id]);
}

function shownOnBoard(parent: ItemId): ItemId[] {
  return inResults(onBoardUnder(parent));
}

function onBoardUnder(parent: ItemId): ItemId[] {
  return shownChildren(doc(), parent, { ...filter(), leavesOut: setsUpItsParent });
}

/** A Checks: or a _settings child sets up what is under its parent, so it is neither a column nor a card. */
function setsUpItsParent(item: Item): boolean {
  return isChecksItem(item) || isSettingsItem(item);
}

function countInside(id: ItemId): number {
  return (doc().items[id].collapsed ? onBoardUnder(id) : shownOnBoard(id)).length;
}

function columnGapHtml(nextColumn: ItemId): string {
  return `<button type="button" class="board-gap" data-board-gap="${escape(nextColumn)}" aria-label="Add a column here" title="Add a column here"></button>`;
}

function columnHtml(id: ItemId): string {
  const item = doc().items[id];
  const cards = cardsOnBoard(id);
  return (
    `<section class="item board-column${problemWithShape(doc(), id) ? " check-bad" : ""}${item.completed ? " completed" : ""}${isOutside(id) ? " outside" : ""}${state.results?.matches.has(id) ? " match" : ""}" data-id="${escape(id)}">` +
    `<div class="row board-column-head">${bullet(id)}${textEditor(id)}<span class="board-count">${countLabel(doc(), item.children.filter(isNoLogbook))}</span>${propertyButton()}${reasonLine(id)}${typeFieldsHtml(item, isMirror(doc(), id) ? null : typeOf(item))}${chips(id)}${noteEditor(id)}</div>` +
    `<ol class="board-cards">${cards.map(cardHtml).join("")}</ol>` +
    `<button type="button" class="board-new-card" data-board-new-card="${escape(id)}">+ Add a card</button></section>`
  );
}

/** An expanded card shows one level of its children as rows; deeper levels, and a folded card's children, are a count. */
function cardHtml(id: ItemId): string {
  const item = doc().items[id];
  const children = shownOnBoard(id);
  const inside = countInside(id);
  const expanded = children.length > 0 && (Boolean(state.results) || !item.collapsed);
  const pictureOnly = showsInPlace(shownFile(id)) && children.length === 0;
  const classes = ["item", "board-card", isOutside(id) && "outside", problemWithShape(doc(), id) && "check-bad", state.results?.matches.has(id) && "match", item.completed && "completed", inside > 0 && "has-children", inside > 0 && !expanded && "folded", ...fileClasses(id), cardType(id)?.rowClass];
  return (
    `<li class="${classes.filter(Boolean).join(" ")}" data-id="${escape(id)}"><div class="row">` +
    `${foldToggle(pictureOnly ? !item.collapsed : expanded)}${bullet(id)}${textEditor(id)}${propertyButton()}${reasonLine(id)}${typeFieldsHtml(item, cardType(id))}${chips(id)}${noteEditor(id)}` +
    (expanded ? "" : insideLink(id, inside)) +
    `</div>` +
    (expanded ? `<ol class="board-children">${children.map(cardChildHtml).join("")}</ol>` : "") +
    `</li>`
  );
}

function cardChildHtml(id: ItemId): string {
  const item = doc().items[id];
  const classes = ["item", "board-child", isOutside(id) && "outside", problemWithShape(doc(), id) && "check-bad", isLogbookItem(item) && "logbook", item.completed && "completed", state.results?.matches.has(id) && "match", ...fileClasses(id), cardType(id)?.rowClass];
  const toggle = isPictureOnCard(id) ? foldToggle(!item.collapsed) : "";
  return (
    `<li class="${classes.filter(Boolean).join(" ")}" data-id="${escape(id)}"><div class="row">` +
    `${toggle}${bullet(id)}${textEditor(id)}${propertyButton()}${reasonLine(id)}${typeFieldsHtml(item, cardType(id))}${chips(id)}${noteEditor(id)}` +
    insideLink(id, countInside(id)) +
    `</div></li>`
  );
}

function reasonLine(id: ItemId): string {
  return problemLineHtml(doc().items[id], problemWithShape(doc(), id));
}

/** Changes the item and its children, whose reasons name it, where they stand: drawing the board anew would take the focus from the card entered. */
export function showShapeProblemsOnBoard(id: ItemId): void {
  for (const each of [id, ...(doc().items[id]?.children ?? [])]) showShapeProblem(each);
}

function showShapeProblem(id: ItemId): void {
  const shown = ui.board.querySelector<HTMLElement>(`.item[data-id="${CSS.escape(id)}"]`);
  if (!shown) return;
  shown.classList.toggle("check-bad", problemWithShape(doc(), id) !== "");
  shown.querySelector(":scope > .row > .row-problem")?.remove();
  shown.querySelector(":scope > .row > .prop-add")!.insertAdjacentHTML("afterend", reasonLine(id));
}

function chips(id: ItemId): string {
  return propertyChipsHtml(doc(), doc().items[id], undefined, ownFormulaResults(id), problemsOfItem(doc(), id));
}

function foldToggle(expanded: boolean): string {
  return `<button class="toggle" type="button" tabindex="-1" aria-label="${expanded ? "Collapse" : "Expand"}"><svg viewBox="0 0 12 12"><path d="M4.5 3l3 3-3 3"/></svg></button>`;
}

function insideLink(id: ItemId, inside: number): string {
  return inside ? `<a class="board-inside" href="#/${encodeURIComponent(id)}">${inside} inside</a>` : "";
}

function noteEditor(id: ItemId): string {
  const item = doc().items[id];
  return noteEditorHtml(item, item.note !== "" || state.openNotes.has(id));
}

function bullet(id: ItemId): string {
  const title = isMirror(doc(), id) ? mirrorBulletTitle(doc(), id) : "Open · drag to move";
  const mark = bulletMark(id, !isColumn(id) && isCodeNode(id), cardType(id));
  return `<button class="bullet" type="button" tabindex="-1" aria-label="Open" title="${escape(title)}">${mark}</button>`;
}

function cardType(id: ItemId) {
  return isColumn(id) || isMirror(doc(), id) ? null : typeOf(doc().items[id]);
}

function propertyButton(): string {
  return `<button class="prop-add" type="button" tabindex="-1" aria-label="Add…" title="Add…">+</button>`;
}

function textEditor(id: ItemId): string {
  if (isMirror(doc(), id)) return mirrorTextHtml(doc(), id);
  const item = doc().items[id];
  return `<div class="text${item.text === "" ? " empty" : ""}" contenteditable="plaintext-only" spellcheck="true" data-id="${escape(id)}">${renderTextOf(item)}</div>`;
}

/** Tab and Shift-Tab on a board: a card to the next column at the same height, a column one place over. */
export function moveSideways(id: ItemId, direction: -1 | 1, caret: Focus | null): void {
  const columns = columnsOnBoard();
  if (!isCard(id) && !isColumn(id)) return;
  if (isColumn(id)) {
    const neighbour = columns[columns.indexOf(id) + direction];
    if (neighbour) commitAndRender(moveTo(doc(), id, state.zoom, indexInParent(doc(), neighbour) + (direction === 1 ? 1 : 0)), caret);
    return;
  }
  moveCardsSideways([id], direction, caret);
}

export function moveSeveralSideways(ids: ItemId[], direction: -1 | 1): void {
  if (ids.length === 1) return moveSideways(ids[0], direction, null);
  const from = doc().items[ids[0]].parent!;
  if (ids.every((id) => isCard(id) && doc().items[id].parent === from)) moveCardsSideways(ids, direction, null);
}

function moveCardsSideways(cards: ItemId[], direction: -1 | 1, caret: Focus | null): void {
  const columns = columnsOnBoard();
  const from = doc().items[cards[0]].parent!;
  const column = columns[columns.indexOf(from) + direction];
  if (!column) return;
  const height = cardsOnBoard(from).indexOf(cards[0]);
  const cardThere = cardsOnBoard(column)[height];
  const placeIn = (current: Doc) => (cardThere ? indexInParent(current, cardThere) : current.items[column].children.length);
  commitAndRender(
    cards.reduce((current, card) => moveTo(current, card, column, placeIn(current)), doc()),
    caret,
  );
}

// ---- the mark on a board: up and down a column, across to the card at the same place ----------

export function stopInColumn(id: ItemId, direction: -1 | 1): ItemId | null {
  const stops = stopsOf(columnHolding(id));
  return stops[stops.indexOf(id) + direction] ?? null;
}

export function stopAcrossColumns(id: ItemId, direction: -1 | 1): ItemId | null {
  const columns = columnsShown();
  const neighbour = columns[columns.indexOf(columnHolding(id)) + direction];
  if (!neighbour) return null;
  const cards = cardsShownIn(neighbour);
  const place = placeInColumn(id);
  return place === 0 || cards.length === 0 ? neighbour : cards[Math.min(place, cards.length) - 1];
}

/** The column title, then each card followed by its shown children. */
function stopsOf(column: ItemId): ItemId[] {
  return idsOf(columnElement(column)?.querySelectorAll<HTMLElement>(".text[data-id]"));
}

function columnsShown(): ItemId[] {
  return idsOf(ui.board.querySelectorAll<HTMLElement>(":scope > .board-column"));
}

function cardsShownIn(column: ItemId): ItemId[] {
  return idsOf(columnElement(column)?.querySelectorAll<HTMLElement>(":scope > .board-cards > .board-card"));
}

/** 0 for the column title, 1 for its first card; a card's child stands at its card's place. */
function placeInColumn(id: ItemId): number {
  if (isColumn(id)) return 0;
  const card = isCard(id) ? id : doc().items[id].parent!;
  return cardsShownIn(columnHolding(id)).indexOf(card) + 1;
}

function columnHolding(id: ItemId): ItemId {
  let column = id;
  while (doc().items[column].parent !== state.zoom) column = doc().items[column].parent!;
  return column;
}

function columnElement(column: ItemId): HTMLElement | null {
  return ui.board.querySelector<HTMLElement>(`:scope > .board-column[data-id="${CSS.escape(column)}"]`);
}

function idsOf(elements: NodeListOf<HTMLElement> | undefined): ItemId[] {
  return [...(elements ?? [])].map((element) => element.dataset.id!);
}

// ---- adding and dragging ----------------------------------------------------------------

export function bindBoard(): void {
  ui.board.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const newCard = target.closest<HTMLElement>("[data-board-new-card]");
    if (newCard) addChild(newCard.dataset.boardNewCard!, newChildIndex(doc(), newCard.dataset.boardNewCard!));
    if (target.closest("[data-board-new-column]")) addChild(state.zoom);
    if (target.closest("[data-board-checks]")) editChecksOfPage();
    const gap = target.closest<HTMLElement>("[data-board-gap]");
    if (gap && !isByTouch(event)) addChild(state.zoom, indexInParent(doc(), gap.dataset.boardGap!));
  });
}

function addChild(parent: ItemId, index = doc().items[parent].children.length): void {
  if (refusedAsReadOnly([parent], "children")) return;
  const created = insertShownChild(doc(), parent, index);
  commitAndRender(created.doc, { id: created.id, offset: 0 });
}

/** A card lands between two cards of the column under the pointer, a column between two columns; anywhere else the drag snaps back. */
export const boardDrops: DropPlaces = {
  dropAt: (x, y, dragged) => (state.results ? null : isColumn(dragged) ? columnDropAt(x, y, dragged) : cardDropAt(x, y, dragged)),
  scrollToward: (x, y) => {
    const edge = 48;
    if (x < edge) ui.board.scrollLeft -= 12;
    if (x > window.innerWidth - edge) ui.board.scrollLeft += 12;
    scrollPageToward(y);
  },
};

function cardDropAt(x: number, y: number, dragged: ItemId): Drop | null {
  const column = document.elementFromPoint(x, y)?.closest<HTMLElement>(".board-column");
  if (!column || !ui.board.contains(column)) return null;
  const list = column.querySelector<HTMLElement>(":scope > .board-cards")!.getBoundingClientRect();
  const cards = [...column.querySelectorAll<HTMLElement>(":scope > .board-cards > .board-card")].filter((card) => card.dataset.id !== dragged);
  const before = cards.find((card) => y < middle(card.getBoundingClientRect()).y);
  const last = cards.at(-1)?.getBoundingClientRect();
  const top = before ? before.getBoundingClientRect().top - 4 : last ? last.bottom + 4 : list.top + list.height / 2;
  const parent = column.dataset.id!;
  const index = before ? indexInParent(doc(), before.dataset.id!) : doc().items[parent].children.length;
  return { parent, index, indicator: { left: list.left + 6, top, width: list.width - 6 } };
}

function columnDropAt(x: number, y: number, dragged: ItemId): Drop | null {
  const board = ui.board.getBoundingClientRect();
  if (y < board.top || y > board.bottom) return null;
  const columns = [...ui.board.querySelectorAll<HTMLElement>(":scope > .board-column")].filter((column) => column.dataset.id !== dragged);
  const before = columns.find((column) => x < middle(column.getBoundingClientRect()).x);
  const edge = before ? before.getBoundingClientRect().left - 8 : columns.at(-1)!.getBoundingClientRect().right + 8;
  const index = before ? indexInParent(doc(), before.dataset.id!) : doc().items[state.zoom].children.length;
  const head = (before ?? columns.at(-1)!).getBoundingClientRect();
  return { parent: state.zoom, index, indicator: { left: edge, top: head.top, height: head.height } };
}

function middle(rect: DOMRect): { x: number; y: number } {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

export function otherColumns(card: ItemId): ItemId[] {
  return columnsOnBoard().filter((column) => column !== doc().items[card].parent);
}
