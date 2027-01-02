import { FileItem, fileOf, NO_FILE, showsInPlace, sizeText } from "./fileItems";
import { isBeingCopied, isMissingHere, isWaitingToUpload } from "./deviceFiles";
import { fileSizeOf, isMissingOnServer } from "./fileSizes";
import { isSyncing } from "./syncing";
import { Item, ItemId, ROOT, TRASH, isDescendant, shownChildren } from "./model";
import { Cell, Column, Summary, cellsUnder, columnCells, declaredColumns, formulaIn, inferredColumns } from "./properties";
import { propertyChipsHtml } from "./propertyChips";
import { isChecksItem, problemInCheckRow, problemWithShape, problemsOfItem } from "./checks";
import { clientLineHtml, isOutside } from "./clients";
import { problemInClientRow } from "./clientRules";
import { refusalOfShortcutRow } from "./keyTree";
import { isLogbookItem } from "./logbook";
import { isSettingsItem } from "./insertLists";
import { escape, itemLabel, renderCode, renderInline, renderNote, renderTextOf, shortLabel } from "./inline";
import { NODE_TYPES, NodeType, typeOf } from "./nodeTypes";
import { CodeNode, lineCountLabel, shownLanguage } from "./codeNodes";
import { codeShownFor, noteEditorHtml, shownNote } from "./noteEditor";
import { fillDiagrams, forgetDiagram, isDiagram } from "./diagrams";
import { isSealed } from "./notes";
import { countLabel } from "./counts";
import { pluginsMayHaveChanged } from "./pluginHost";
import { boardShown, renderBoard } from "./board";
import { select } from "./caret";
import { Focus, doc, filter, state, ui } from "./app";
import { caretBecomesMark, markInsteadOfCaret, paintSelection } from "./selection";
import { backlinks } from "./references";
import { namesThePage, pathOf } from "./search";
import { searchResults } from "./navigation";
import { renderMenuState, renderPageBar, renderSiblingSteps } from "./chrome";
import { today } from "./dates";
import { listingShown, renderQueryView } from "./queryView";
import { renderTrash, trashShown } from "./trashView";
import { followShortcutSettings } from "./keys";
import { isMirror, liveMirrorTarget, mirrorBulletTitle, mirrorTextHtml, mirroredChildrenHtml } from "./mirrors";
import { fitColumns } from "./columnFit";
import { placeSidewaysPage, sidewaysShown } from "./sideways";
import { mapDrawsChildrenOf, mapInsideLink, mapShown, placeMap } from "./mapView";
import { readShown } from "./readView";
import { renderCrumbs } from "./crumbs";
import { paintReading } from "./readingBar";

/** Caret offset meaning "the end of the text, whatever its length". */
export const END = Number.POSITIVE_INFINITY;

/** Where the caret should go after a render: the first candidate still on screen. */
export type FocusRequest = Focus | Focus[] | null;

/** Date chips say "today" and "tomorrow", so a row shows the day it was rendered on. */
let dayRendered = today();

export function render(request: FocusRequest): void {
  const candidates = request === null ? [] : [request].flat();
  pluginsMayHaveChanged();
  followShortcutSettings(doc());
  state.results = searchResults(candidates[0] ?? null);
  const started = performance.now();
  formulaCellOf = null;
  dayRendered = today();
  columns = columnView();
  renderCrumbs();
  renderHead();
  renderColumnsHead();
  const listing = listingShown();
  const board = !listing && boardShown();
  const sideways = !listing && !board && sidewaysShown();
  const map = !listing && !board && mapShown();
  const read = !listing && readShown();
  ui.listing.hidden = !listing;
  ui.board.hidden = !board;
  ui.page.classList.toggle("with-query", listing);
  ui.page.classList.toggle("with-board", board);
  ui.page.classList.toggle("with-sideways", sideways);
  ui.tree.classList.toggle("sideways", sideways);
  ui.page.classList.toggle("with-map", map);
  ui.page.classList.toggle("with-read", read);
  ui.tree.classList.toggle("map", map);
  ui.page.classList.toggle("with-searching", board && Boolean(state.results));
  ui.tree.hidden = board || listing;
  if (trashShown()) renderTrash();
  else if (listing) renderQueryView();
  else if (board) renderBoard();
  else renderTree();
  if (!listing) ui.listing.replaceChildren();
  if (board || listing) ui.addItem.hidden = ui.columnsHead.hidden = true;
  renderSearchSummary();
  renderMenuState();
  renderPageBar();
  renderSiblingSteps();
  highlightMatches();
  paintSelection();
  paintReading();
  fillDiagrams(ui.page);
  placeMap(map);
  placeSidewaysPage(sideways);
  shareColumnsHeadHeight();
  const focus =candidates.find((candidate) => editorFor(candidate.id, candidate.inNote ? "note" : "text"));
  if (focus) focusCaret(focus);
  performance.measure("render", { start: started });
}

function renderHead(): void {
  const item = doc().items[state.zoom];
  ui.title.dataset.id = item.id;
  if (ui.titleNote.dataset.id !== item.id) forgetDiagram(ui.titleNote.parentElement!);
  ui.titleNote.dataset.id = item.id;
  renderTitle(item);
  renderTitleState(item.id);
  ui.title.classList.toggle("empty", item.text === "");
  ui.title.classList.toggle("outside", isOutside(item.id));
  ui.titleProps.dataset.id = item.id;
  ui.titleProps.innerHTML = typeFieldsHtml(item, typeOf(item)) + propertyChipsHtml(doc(), item, undefined, ownFormulaResults(item.id), problemsOfItem(doc(), item.id));
  const code = codeShownFor(item);
  renderTitleNoteAs(code);
  ui.titleNote.contentEditable = isSealed(item.note) ? "false" : "plaintext-only";
  if (document.activeElement !== ui.titleNote || ui.titleNote.textContent !== shownNote(item)) ui.titleNote.innerHTML = code ? renderCode(code.code) : renderNote(item.note);
  ui.titleNote.hidden = item.note === "" && !state.openNotes.has(item.id);
  document.title = titleFor(item.id);
  renderBacklinks();
}

let titleHtml: string | null = null;

function renderTitle(item: Item): void {
  if (document.activeElement !== ui.title) {
    if (renderTextOf(item) !== titleHtml || ui.title.querySelector(UNLOADED_PREVIEW)) drawTitle(item);
    return;
  }
  titleHtml = null;
  markVideoTitle(item);
  if (ui.title.textContent !== item.text) ui.title.innerHTML = renderTextOf(item);
}

export function drawTitle(item: Item): void {
  markVideoTitle(item);
  ui.title.innerHTML = titleHtml = renderTextOf(item);
}

function markVideoTitle(item: Item): void {
  ui.title.classList.toggle("video-child", fileOf(item)?.video === true);
}

let titleStateShown = "";
const titleState = Object.assign(document.createElement("div"), { className: "title-state" });

/** What the server says of a client or the shared token, under the title of its page. */
function renderTitleState(id: ItemId): void {
  const line = clientLineHtml(id);
  if (titleStateShown !== line) titleState.innerHTML = titleStateShown = line;
  if (!titleState.isConnected) ui.title.after(titleState);
}

const UNLOADED_PREVIEW = "img.att-image.missing, video.att-video:not([src]):not(.unplayable)";

function renderTitleNoteAs(code: CodeNode | null): void {
  const wasCode = ui.titleNote.classList.contains("code");
  ui.titleNote.classList.toggle("code", code !== null);
  ui.titleNote.spellcheck = code === null;
  ui.titleNote.setAttribute("autocapitalize", code ? "off" : "on");
  ui.titleNote.setAttribute("autocorrect", code ? "off" : "on");
  ui.titleLanguage.hidden = code === null;
  ui.titleLanguage.textContent = code ? shownLanguage(code) : "";
  if (wasCode !== (code !== null)) ui.titleNote.innerHTML = "";
  const diagram = code !== null && isDiagram(code);
  ui.titleNote.classList.toggle("diagram-code", diagram);
  const wrap = ui.titleNote.parentElement!;
  if (!diagram && wrap.classList.contains("drawable")) forgetDiagram(wrap);
  wrap.classList.toggle("drawable", diagram);
}

function renderBacklinks(): void {
  const linking = state.zoom === ROOT ? [] : backlinks(doc(), state.zoom);
  ui.backlinks.hidden = linking.length === 0;
  ui.backlinks.innerHTML =
    `<span class="backlinks-label">Linked from</span>` +
    linking.map((id) => `<a href="#/${encodeURIComponent(id)}" title="${escape(pathOf(doc(), id).join(" / "))}">${escape(itemLabel(doc().items[id].text, 40))}</a>`).join("");
}

// ---- the column view (doc/adr/0017) --------------------------------------------------------

interface ColumnView {
  columns: Column[];
  cells: Map<ItemId, Map<string, Cell>>;
}

let columns: ColumnView | null = null;

export function columnViewShown(): boolean {
  if (sidewaysShown() || mapShown() || readShown()) return false;
  const declared = declaredColumns(doc(), state.zoom);
  return state.prefs.columnPages[state.zoom] ?? declared !== null;
}

/** The page's own tree is shown with at least one property column, not a board, a listing or a drawing. */
export function treeWithColumnsShown(): boolean {
  return Boolean(columns?.columns.length) && shownOutline() === ui.tree;
}

function columnView(): ColumnView | null {
  if (!columnViewShown()) return null;
  const chosen = declaredColumns(doc(), state.zoom) ?? inferredColumns(doc(), state.zoom);
  return { columns: chosen, cells: columnCells(doc(), state.zoom, chosen, filter()) };
}

const SUMMARY_LABELS: Record<Summary, string> = { sum: "total", min: "least", max: "most", mean: "average" };

function summaryTitle(column: Column, after = ""): string {
  return column.summary ? ` title="${SUMMARY_LABELS[column.summary]}${after}"` : "";
}

function renderColumnsHead(): void {
  const head = ui.columnsHead;
  head.hidden = !columns;
  ui.tree.classList.toggle("with-columns", Boolean(columns?.columns.length));
  if (columns) head.innerHTML = columnsHeadHtml(columns);
  fitColumns(columns, state.zoom);
}

export function shareColumnsHeadHeight(): void {
  document.documentElement.style.setProperty("--columns-head-height", `${ui.columnsHead.offsetHeight}px`);
}

function columnsHeadHtml(view: ColumnView): string {
  if (view.columns.length === 0) return `<p class="columns-empty">No properties on this page yet. Add one with Set a property… (Ctrl-J P or the item menu).</p>`;
  const totals = view.cells.get(state.zoom)!;
  return (
    `<button type="button" class="columns-grip" tabindex="-1" aria-label="Drag to give the titles or the numbers more room"></button>` +
    `<div class="cells">` +
    view.columns
      .map(
        (column) =>
          `<div class="cell head"><span class="column-name">${escape(column.key)}</span>` +
          `<span class="column-total"${summaryTitle(column)}>${escape(totals.get(column.key)?.text ?? "")}</span></div>`,
      )
      .join("") +
    `</div>`
  );
}

// ---- "=…" values of an item's own (doc/adr/0022) -------------------------------------------

let formulaCellOf: ((id: ItemId, key: string) => Cell | null) | null = null;

/** The results of an item's "=…" values, computed when a row asks, with only what they read; "–" when there is nothing to compute. */
export function ownFormulaResults(id: ItemId): Map<string, Cell> {
  const properties = doc().items[id].properties;
  const keys = Object.keys(properties).filter((key) => formulaIn(properties[key]) !== null);
  if (keys.length === 0) return new Map();
  formulaCellOf ??= cellsUnder(doc(), state.zoom, declaredColumns(doc(), state.zoom) ?? [], filter());
  return new Map(keys.map((key) => [key, formulaCellOf!(id, key) ?? { text: "–", rolled: false, computed: true }]));
}

function keysShownAsColumns(): Set<string> {
  return new Set(columns?.columns.map((column) => column.key) ?? []);
}

function cellsOf(id: ItemId): string {
  if (!columns?.columns.length) return "";
  const row = columns.cells.get(id);
  return (
    `<div class="cells">` +
    columns.columns
      .map((column) => {
        const cell = row?.get(column.key);
        return `<button type="button" tabindex="-1" class="${cellClasses(cell)}" data-key="${escape(column.key)}"${cellTitle(cell, column, doc().items[id].properties[column.key])}>${escape(cell?.text ?? "")}</button>`;
      })
      .join("") +
    `</div>`
  );
}

function cellClasses(cell: Cell | undefined): string {
  return ["cell", cell?.rolled && "rolled", cell?.computed && "computed", cell?.error && "error"].filter(Boolean).join(" ");
}

function cellTitle(cell: Cell | undefined, column: Column, ownValue: string | undefined): string {
  if (cell?.error) return ` title="${escape(`${cell.error}. See ⋯ → Formula help`)}"`;
  if (cell?.computed) return ` title="Computed: ${escape(formulaIn(ownValue) !== null ? ownValue!.trim() : (column.formulaSource ?? ""))}"`;
  if (cell?.rolled) return summaryTitle(column, " of the items below");
  return "";
}

export function titleFor(id: ItemId): string {
  const text = doc().items[id].text.trim();
  return text ? `${shortLabel(text, 40)} · Outliner` : "Outliner";
}

/*
 * Rows are kept between renders, keyed by item id. Items are immutable, so a
 * row whose item object and display state are unchanged is reused as is;
 * only changed rows are rebuilt and only moved rows are moved.
 */
interface RenderedRow {
  item: Item;
  state: string;
  noteOpen: boolean;
  li: HTMLLIElement;
}

const renderedRows = new Map<ItemId, RenderedRow>();
let rowsSeen = new Set<ItemId>();

/** Typing changes a row's DOM without a render; the row now shows the current item. */
export function rowShowsTypedText(id: ItemId): void {
  const rendered = renderedRows.get(id);
  if (rendered) rendered.item = doc().items[id];
}

/** A change that was refused leaves what was typed in the DOM of its rows. */
export function drawRowsAnew(): void {
  for (const rendered of renderedRows.values()) rendered.state = "";
}

/** Opening a note un-hides it without a render; the row now shows it open. */
export function rowShowsOpenedNote(id: ItemId): void {
  const rendered = renderedRows.get(id);
  if (rendered) rendered.noteOpen = true;
}

/** Typing skips the render, so a mirror on screen of the typed item, or of an item above it, would show the old text. */
export function isMirroredOnScreen(id: ItemId): boolean {
  return [...shownOutline().querySelectorAll<HTMLElement>(".item.mirror")].some((mirror) => {
    const target = liveMirrorTarget(doc(), mirror.dataset.id!);
    return target !== null && (target === id || isDescendant(doc(), id, target));
  });
}

function renderTree(): void {
  const top = shownChildrenOf(state.zoom);
  rowsSeen = new Set();
  placeChildren(ui.tree, top.map(renderItem));
  for (const id of renderedRows.keys()) if (!rowsSeen.has(id)) renderedRows.delete(id);
  ui.tree.classList.toggle("searching", Boolean(state.results));
  const isEmpty = top.length === 0;
  ui.addItem.hidden = Boolean(state.results) || ((sidewaysShown() || mapShown()) && !isEmpty);
  ui.addItem.classList.toggle("prominent", isEmpty);
}

function shownChildrenOf(id: ItemId): ItemId[] {
  return inResults(shownChildren(doc(), id, filter()));
}

export function inResults(children: ItemId[]): ItemId[] {
  const results = state.results;
  return results ? children.filter((child) => results.shown.has(child)) : children;
}

function renderItem(id: ItemId): HTMLLIElement {
  rowsSeen.add(id);
  const item = doc().items[id];
  const shown = shownChildren(doc(), id, filter());
  const children = inResults(shown);
  const hasChildren = shown.length > 0;
  const cut = hasChildren && !mapDrawsChildrenOf(id);
  const expanded = hasChildren && !cut && (state.results ? children.length > 0 : !item.collapsed);
  const inside = cut ? children.length : 0;
  const file = fileOf(item);
  const foldedPicture = showsInPlace(file) && item.collapsed;
  const noteOpen = item.note !== "" || state.openNotes.has(id);
  const cells = cellsOf(id);
  const results = ownFormulaResults(id);
  const rowProblem = problemInCheckRow(doc(), id) || refusalOfShortcutRow(doc(), id) || problemInClientRow(doc(), id) || problemWithShape(doc(), id);
  const mirror = isMirror(doc(), id) ? mirrorTextHtml(doc(), id) + problemLineHtml(item, rowProblem) + mirroredChildrenHtml(doc(), id, filter()) : null;
  const code = mirror === null ? codeShownFor(item) : null;
  const type = mirror === null ? shownType(item, code) : null;
  const foldedCode = code !== null && item.collapsed;
  const foldedCount = hasChildren && !expanded && !cut && mirror === null ? foldedCountLabel(item, shown) : foldedCode && !hasChildren ? lineCountLabel(code) : "";
  const breaking = problemsOfItem(doc(), id);
  const clientLine = mirror === null ? clientLineHtml(id) : "";
  const sizeLabel = mirror === null ? fileLabel(file) : "";
  const displayState = `${dayRendered} ${hasChildren} ${expanded} ${foldedCount} ${inside} ${cells} ${[...results].map(([key, cell]) => `${key}=${cell.text}${cell.error ?? ""}`).join(" ")} ${mirror ?? ""} ${[...breaking].join("|")} ${rowProblem} ${sizeLabel} ${code ? "code" : ""} ${type?.name ?? ""} ${clientLine}`;

  let rendered = renderedRows.get(id);
  if (!rendered || rendered.item !== item || rendered.state !== displayState || rendered.noteOpen !== noteOpen) {
    const li = rendered?.li ?? createItemElement(id);
    li.querySelector(":scope > .row")?.remove();
    const foldsAlone = (showsInPlace(file) || code !== null) && !hasChildren;
    const toggleOpen = foldsAlone ? !item.collapsed : expanded;
    const row = mirror === null ? createRow(item, toggleOpen, noteOpen, cells, results, foldedCount, breaking, rowProblem, sizeLabel, code !== null, type, clientLine) : createMirrorRow(item, expanded, noteOpen, cells, mirror);
    if (inside) row.insertAdjacentHTML("beforeend", mapInsideLink(id, inside));
    li.prepend(row);
    rendered = { item, state: displayState, noteOpen, li };
    renderedRows.set(id, rendered);
  }

  const li = rendered.li;
  li.classList.toggle("completed", item.completed);
  li.classList.toggle("mirror", mirror !== null);
  li.classList.toggle("checks", isChecksItem(item));
  li.classList.toggle("logbook", isLogbookItem(item));
  li.classList.toggle("settings-item", isSettingsItem(item));
  li.classList.toggle("outside", isOutside(id));
  li.classList.toggle("check-bad", rowProblem !== "");
  li.classList.toggle("has-children", hasChildren);
  li.classList.toggle("heading", isHeading(item));
  li.classList.toggle("folded", hasChildren && !expanded && !cut);
  li.classList.toggle("cut", cut);
  li.classList.toggle("image-child", mirror === null && file?.image === true);
  li.classList.toggle("video-child", mirror === null && file?.video === true);
  li.classList.toggle("picture-folded", mirror === null && foldedPicture);
  li.classList.toggle("code-node", code !== null);
  li.classList.toggle("code-folded", foldedCode);
  for (const each of NODE_TYPES) li.classList.toggle(each.rowClass, each === type);
  li.classList.toggle("match", Boolean(state.results?.matches.has(id)));
  if (hasChildren) li.setAttribute("aria-expanded", String(expanded));
  else if (showsInPlace(file)) li.setAttribute("aria-expanded", String(!foldedPicture));
  else if (code) li.setAttribute("aria-expanded", String(!foldedCode));
  else li.removeAttribute("aria-expanded");

  let list = li.querySelector<HTMLUListElement>(":scope > .children");
  if (expanded) {
    if (!list) {
      list = document.createElement("ul");
      list.className = "children";
      list.setAttribute("role", "group");
      li.append(list);
    }
    placeChildren(list, children.map(renderItem));
  } else {
    list?.remove();
  }
  return li;
}

function isHeading(item: Item): boolean {
  return !isLogbookItem(item) && item.children.some((child) => !isLogbookItem(doc().items[child]));
}

/** A code node the editor cannot show as code, a sealed one, is drawn as a plain row. */
function shownType(item: Item, code: CodeNode | null): NodeType | null {
  const type = typeOf(item);
  return type?.name === "code" && code === null ? null : type;
}

/** A node of the tree or the map view shows the count in its round fold button, which has room for a number only. */
function foldedCountLabel(item: Item, shown: ItemId[]): string {
  return sidewaysShown() || mapShown() ? String(shown.length) : countLabel(doc(), item.children.filter((child) => !isLogbookItem(doc().items[child])));
}

/** The size of the file, or why the row has none to show. */
function fileLabel(file: FileItem | null): string {
  if (!file) return "";
  if (!isSyncing()) return isMissingHere(file.id) ? NO_FILE : "";
  if (isWaitingToUpload(file.id)) return "waiting to upload";
  const size = fileSizeOf(file.id);
  if (size !== undefined) return sizeText(size);
  return isMissingOnServer(file.id) && isMissingHere(file.id) && !isBeingCopied(file.id) ? NO_FILE : "";
}

function createItemElement(id: ItemId): HTMLLIElement {
  const li = document.createElement("li");
  li.className = "item";
  li.dataset.id = id;
  li.setAttribute("role", "treeitem");
  return li;
}

function createRow(item: Item, expanded: boolean, noteOpen: boolean, cells: string, results: Map<string, Cell>, foldedCount: string, breaking: Map<string, string>, rowProblem: string, sizeLabel: string, code: boolean, type: NodeType | null, clientLine: string): HTMLElement {
  const row = document.createElement("div");
  row.className = "row";
  row.innerHTML =
    `<button class="toggle" type="button" tabindex="-1" aria-label="${expanded ? "Collapse" : "Expand"}"><svg viewBox="0 0 12 12"><path d="M4.5 3l3 3-3 3"/></svg></button>` +
    `<button class="bullet" type="button" tabindex="-1" aria-label="Zoom in" title="Zoom in · drag to move">${bulletMark(item.id, code, type)}</button>` +
    `<div class="body">` +
    `<div class="text${item.text === "" ? " empty" : ""}" contenteditable="plaintext-only" spellcheck="true" data-id="${item.id}"${rowProblem ? ` title="${escape(rowProblem)}"` : ""}>${renderTextOf(item)}</div>` +
    (sizeLabel === "" ? "" : `<span class="att-size">${escape(sizeLabel)}</span>`) +
    (foldedCount === "" ? "" : `<span class="fold-count"${code && item.children.length === 0 ? "" : ` title="Direct children"`}>${escape(foldedCount)}</span>`) +
    problemLineHtml(item, rowProblem) +
    clientLine +
    typeFieldsHtml(item, type) +
    `<button class="prop-add" type="button" tabindex="-1" aria-label="Add…" title="Add…">+</button>` +
    propertyChipsHtml(doc(), item, keysShownAsColumns(), results, breaking) +
    noteEditorHtml(item, noteOpen) +
    `</div>` +
    cells;
  return row;
}

export function problemLineHtml(item: Item, problem: string): string {
  const saidInNote = problem === item.note.trim();
  return problem === "" || saidInNote ? "" : `<div class="row-problem">${escape(problem)}</div>`;
}

const BIN = `<svg class="bin-mark" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 3.8h10M5.4 3.6V2.2h3.2v1.4M3.2 3.8l.6 8h6.4l.6-8M5.9 6v3.8M8.1 6v3.8"/></svg>`;

export function bulletMark(id: ItemId, code: boolean, type: NodeType | null): string {
  if (id === TRASH) return BIN;
  if (code) return `<span class="code-mark">‹›</span>`;
  return type?.bulletHtml ?? `<span class="dot"></span>`;
}

/** A type's own fields on lines under the text; dates stay as written and a click edits the field as a chip would. */
export function typeFieldsHtml(item: Item, type: NodeType | null): string {
  if (!type || type.fieldsInNote) return "";
  return type.ownKeys
    .map((key) => {
      const value = item.properties[key]?.trim();
      if (value) return `<div class="type-field ${type.rowClass}" data-key="${escape(key)}" title="${escape(`${key}: ${value}`)}">${type.fieldsAsWritten ? escape(value) : renderInline(value, "as text")}</div>`;
      const placeholder = type.placeholders?.[key];
      return placeholder ? `<div class="type-field ${type.rowClass} placeholder" data-key="${escape(key)}" title="${escape(key)}">${escape(placeholder)}</div>` : "";
    })
    .join("");
}

function createMirrorRow(item: Item, expanded: boolean, noteOpen: boolean, cells: string, mirror: string): HTMLElement {
  const row = document.createElement("div");
  row.className = "row";
  row.innerHTML =
    `<button class="toggle" type="button" tabindex="-1" aria-label="${expanded ? "Collapse" : "Expand"}"><svg viewBox="0 0 12 12"><path d="M4.5 3l3 3-3 3"/></svg></button>` +
    `<button class="bullet" type="button" tabindex="-1" aria-label="Go to the mirrored item" title="${escape(mirrorBulletTitle(doc(), item.id))}"><span class="dot"></span></button>` +
    `<div class="body">` +
    mirror +
    `<div class="note" contenteditable="${isSealed(item.note) ? "false" : "plaintext-only"}" spellcheck="true" data-id="${item.id}"${noteOpen ? "" : " hidden"}>${renderNote(item.note)}</div>` +
    `</div>` +
    cells;
  return row;
}

/** Makes `parent`'s element children exactly `nodes`, moving only what is out of place. */
function placeChildren(parent: Element, nodes: Element[]): void {
  nodes.forEach((node, index) => {
    if (parent.children[index] !== node) parent.insertBefore(node, parent.children[index] ?? null);
  });
  while (parent.children.length > nodes.length) parent.lastElementChild!.remove();
}

function renderSearchSummary(): void {
  const results = state.results;
  const pageNamed = !trashShown() && namesThePage(doc(), state.zoom, state.query);
  ui.searchSummary.hidden = !results && !pageNamed;
  ui.page.classList.toggle("with-search-summary", !ui.searchSummary.hidden);
  if (pageNamed) {
    const title = doc().items[state.zoom].text || "Untitled";
    ui.searchSummary.innerHTML =
      `<span>This page: <strong>${escape(title)}</strong></span>` +
      `<button type="button" class="link-button" data-action="clear-search">Clear</button>`;
    return;
  }
  if (!results) return;
  const count = results.matches.size;
  if (results.elsewhere) {
    const title = doc().items[results.elsewhere].text || "Untitled";
    ui.searchSummary.innerHTML =
      `<span>Not on this page: <strong>${escape(title)}</strong></span>` +
      `<button type="button" class="link-button" data-action="open-named">Open</button>` +
      `<button type="button" class="link-button" data-action="clear-search">Clear</button>`;
    return;
  }
  ui.searchSummary.innerHTML =
    `<span>${count === 0 ? "No matches" : count === 1 ? "1 match" : `${count} matches`} for <strong>${escape(state.query.trim())}</strong></span>` +
    `<button type="button" class="link-button" data-action="clear-search">Clear</button>`;
}

function highlightMatches(): void {
  const registry = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
  const HighlightClass = (window as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
  if (!registry || !HighlightClass) return;
  registry.delete("search");
  if (!state.results || state.results.terms.length === 0) return;
  const ranges: Range[] = [];
  for (const editor of shownOutline().querySelectorAll<HTMLElement>(".match > .row .text, .match > .row .note, .match > .board-column-head .text")) {
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const haystack = node.data.toLowerCase();
      for (const term of state.results.terms) {
        for (let at = haystack.indexOf(term); at !== -1; at = haystack.indexOf(term, at + term.length)) {
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + term.length);
          ranges.push(range);
        }
      }
    }
  }
  registry.set("search", new HighlightClass(...ranges));
}

/** Text editors of the visible rows, in reading order: the order arrow keys and selection follow. */
/** The outline as it is shown: the listing of a query view or of Trash, the tree, or the board when the page is one. */
export function shownOutline(): HTMLElement {
  if (listingShown()) return ui.listing;
  return boardShown() ? ui.board : ui.tree;
}

export function treeEditors(): HTMLElement[] {
  return [...shownOutline().querySelectorAll<HTMLElement>(".text[data-id]")];
}

export function itemElementFor(id: ItemId): HTMLElement | null {
  return shownOutline().querySelector<HTMLElement>(`.item[data-id="${CSS.escape(id)}"]`);
}

export function editorFor(id: ItemId, part: "text" | "note"): HTMLElement | null {
  if (id === state.zoom) return part === "text" ? ui.title : ui.titleNote;
  return itemElementFor(id)?.querySelector<HTMLElement>(`:scope > .row .${part}`) ?? null;
}

export function textEditorFor(id: ItemId): HTMLElement | null {
  return editorFor(id, "text");
}

export function replayAnimation(element: Element, className: string): void {
  element.classList.remove(className);
  void (element as HTMLElement).offsetWidth;
  element.classList.add(className);
}

export function flashRow(id: ItemId): void {
  const row = itemElementFor(id)?.querySelector(":scope > .row");
  if (row) replayAnimation(row, "flash");
}

export function focusCaret(focus: Focus): void {
  if (caretBecomesMark()) return markInsteadOfCaret(focus.id);
  const editor = editorFor(focus.id, focus.inNote ? "note" : "text");
  if (!editor) return;
  editor.hidden = false;
  editor.focus({ preventScroll: true });
  select(editor, Math.min(focus.offset, (editor.textContent ?? "").length));
  editor.scrollIntoView({ block: "nearest" });
}

