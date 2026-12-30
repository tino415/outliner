import { bindAttachments } from "./attachments";
import { dropFilesOfGoneItems, keepFilesForThisTab, makeNotedCopies, moveFilesByHash, queueFileCopies, storedFileBytes } from "./deviceFiles";
import { attachmentsAsFileItems } from "./oldAttachments";
import { pluginsMayHaveChanged } from "./pluginHost";
import { Doc, ItemId, ROOT, SETTINGS_ITEM, ViewFilter, ROWS_IN_ORDER, isDescendant, isKept, keepsRowsInOrder, takeFileCopies, withPrivateIds, setReadOnlyHere } from "./model";
import { Caret, History } from "./store";
import { onOutdatedTab, onSaveFailed, warnWhenNearlyFull } from "./stateStore";
import { copyUnsavedDoc, flushSave, isDocBehind, loadPrefs, onDocChangedInAnotherTab, saveDocSoon, savePrefs, storedDoc } from "./storage";
import { SearchResult, namesThePage } from "./search";
import { welcomeDoc } from "./welcome";
import { DropPlaces, enableBulletHandles, treeDrops } from "./bullets";
import { sidewaysDrops, sidewaysShown } from "./sideways";
import { mapDrops, mapShown } from "./mapView";
import { bindEditorEvents, caretNow, editorOf, shiftClickRow } from "./editing";
import { leaveLinkToMissingItem, markFirstItemAndStayAtTheTop, zoomFromHash, zoomTo } from "./navigation";
import { FocusRequest, flashRow, drawRowsAnew, isMirroredOnScreen, render, rowShowsTypedText } from "./render";
import { applyAppearance, bindChrome, menuPlaceIn, openItemMenu, renderSiblingSteps, toast } from "./chrome";
import { afterFirstSync, copyUnsentChanges, isGoneOnServer, isSent, isSyncing, mayTakeIdAgain, migrateAfterSync, pairFromAddress, startSync, syncEndpoint, syncedDoc, thisDevice, uploadEndpoint } from "./syncing";
import { knownClientList } from "./clients";
import { READ_ONLY_CLIENTS, mayNotChangeClients, isReadByTheServer, refusalOfStep, refusalToWrite, withSettingsItemsFor } from "./clientRules";
import { liftWhatChanged, migratedDoc } from "./migrations";
import { shapeRefusalOfStep } from "./checks";
import { enableRowSwipes, enableSiblingSwipes } from "./gestures";
import { enableTapToMark } from "./tapToMark";
import { markHoveringPointer, rememberPresses } from "./clicks";
import { StoredWidth, enableColumnScroll } from "./columnFit";
import { bindCompletion } from "./completion";
import { bindCapture, captureFromAddress } from "./capturing";
import { today } from "./dates";
import { liveMirrorTarget } from "./mirrors";
import { boardDrops } from "./board";
import { keepBookmarksItem, refusedAsKept } from "./bookmarking";
import { startSelection } from "./selection";
import { withMovesLogged } from "./logbook";

export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export const ui = {
  page: $("page"),
  crumbs: $("crumbs"),
  title: $("title"),
  titleProps: $("title-props"),
  titleNote: $("title-note"),
  titleLanguage: $<HTMLButtonElement>("title-code-language"),
  tree: $<HTMLUListElement>("tree"),
  board: $("board"),
  listing: $("listing"),
  addItem: $<HTMLButtonElement>("add-item"),
  search: $<HTMLInputElement>("search"),
  searchSummary: $("search-summary"),
  columnsHead: $("columns-head"),
  backlinks: $("backlinks"),
  menu: $("menu"),
  completedSwitch: $("completed-switch"),
  importFile: $<HTMLInputElement>("import-file"),
  toolbar: $("toolbar"),
  help: $<HTMLDialogElement>("help"),
  helpGrid: $("help-grid"),
  toast: $("toast"),
};

/** `marked` with nothing picked is the mark; with `picked` it is the mark walking among picked items. Without `marked` the rows from `anchor` to `head` are selected, and `extending` says the move keys carry `head`. */
export interface ItemSelection {
  anchor: ItemId;
  head: ItemId;
  marked?: true;
  extending?: true;
  picked?: ItemId[];
}

const storedOutline = syncedDoc() ?? storedDoc();

export const state = {
  history: new History(storedOutline ?? welcomeDoc()),
  prefs: loadPrefs(),
  zoom: ROOT as ItemId,
  query: "",
  results: null as SearchResult | null,
  openNotes: new Set<ItemId>(),
  selection: null as ItemSelection | null,
  recent: [] as ItemId[],
  keptInResults: new Set<ItemId>(),
};

export const doc = (): Doc => state.history.doc;
export const filter = (): ViewFilter => ({ showCompleted: state.prefs.showCompleted });

export function start(): void {
  settleStoredFiles();
  state.zoom = zoomFromHash();
  applyAppearance();
  bindEditorEvents();
  bindCompletion(doc);
  bindChrome();
  const bullets = {
    doc,
    zoomInto: (id: ItemId) => zoomTo(liveMirrorTarget(doc(), id) ?? id),
    move: (next: Doc, id: ItemId, parent: ItemId) => {
      if (next === doc() && doc().items[id].parent === parent && keepsRowsInOrder(doc(), parent)) return toast(ROWS_IN_ORDER);
      if (isKept(id) && next === doc()) return void refusedAsKept([id]);
      commitAndRender(next, null);
      flashRow(id);
    },
    openMenu: (id: ItemId, bullet: HTMLElement, byTouch: boolean) => openItemMenu(id, menuPlaceIn(bullet.closest<HTMLElement>(".row")!, bullet), byTouch),
    shiftSelect: (rowEditor: HTMLElement) => shiftClickRow(rowEditor) || startSelection(rowEditor.dataset.id!, rowEditor.dataset.id!),
  };
  enableBulletHandles(ui.tree, bullets, dropsOfShownView(treeDrops(ui.tree)));
  enableBulletHandles(ui.board, bullets, boardDrops);
  enableRowSwipes(ui.tree);
  enableSiblingSwipes($("page-bar"));
  rememberPresses();
  markHoveringPointer();
  enableTapToMark([ui.tree, ui.board]);
  enableColumnScroll(ui.page, ui.columnsHead, numbersWidthInPrefs);
  onDocChangedInAnotherTab((incoming) => {
    const caret = caretNow();
    state.history.replaceFromElsewhere(incoming);
    if (!incoming.items[state.zoom]) zoomTo(ROOT);
    else render(caret);
  }, isSyncing);
  window.addEventListener("pagehide", keepWhatIsUnsaved);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && keepWhatIsUnsaved());
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && renderIfTheDayChanged());
  window.addEventListener("focus", renderIfTheDayChanged);
  onSaveFailed((what) => toast(`Could not save the ${what}: browser storage is full. Export a backup from the menu.`));
  onOutdatedTab(() => toast("This tab runs an older version and no longer saves", { label: "Reload", run: () => location.reload() }, { stays: true }));
  setReadOnlyHere(whyReadOnlyHere);
  void warnWhenNearlyFull(storedFileBytes, () => toast("Browser storage is over 80% full. Export a backup from the menu and free some space.", undefined, { stays: true }));
  render(null);
  markFirstItemAndStayAtTheTop();
  saveDocSoon(doc());
  navigator.storage?.persist?.().catch(() => undefined);
  migrateAfterSync(migrateThisDevice);
  startSync();
  keepBookmarksItem();
  afterFirstSync(leaveLinkToMissingItem);
  bindAttachments({ endpoint: syncEndpoint, uploadEndpoint, isSent, nameOf: (id) => doc().items[id]?.text ?? "A file", draw: () => render(caretNow()) });
  onChangeHere(pluginsMayHaveChanged);
  bindCapture();
  captureFromAddress();
  pairFromAddress();
}

/** An item the current step makes is not in the outline yet; the step as a whole is asked about when it is committed. */
function whyReadOnlyHere(id: ItemId): string | null {
  if (!doc().items[id]) return null;
  const isForManagers = mayNotChangeClients(thisDevice()) && id !== SETTINGS_ITEM && isReadByTheServer(doc(), id);
  return refusalToWrite(doc(), id, thisDevice()) ?? (isForManagers ? READ_ONLY_CLIENTS : null);
}

/** Puts the files kept by hash under the items that hold them (doc/adr/0133), and lets go of those no item holds. An outline that could not be read says nothing of what it holds. */
function settleStoredFiles(): void {
  const { doc: stored, copies } = takeFileCopies(doc());
  if (copies.length > 0) state.history.reset(stored);
  makeNotedCopies();
  void queueFileCopies(copies);
  if (isDocBehind()) void moveFilesByHash(takeFileCopies(attachmentsAsFileItems(stored)).copies);
  if (isDocBehind() || !storedOutline) keepFilesForThisTab();
  else dropFilesOfGoneItems(stored);
}

/** The browser may drop the IndexedDB write started here, so what it holds is also copied to localStorage (doc/adr/0087). */
function keepWhatIsUnsaved(): void {
  if (isSyncing()) copyUnsentChanges();
  else copyUnsavedDoc();
  void flushSave();
}

const numbersWidthInPrefs: StoredWidth = {
  read: () => state.prefs.numbersWidth,
  write: (width) => {
    state.prefs = { ...state.prefs, numbersWidth: width };
    savePrefs(state.prefs);
  },
};

/** The tree's rows land by the outline's rules, or by the node's when the page is drawn as a tree or a map. */
function dropsOfShownView(outline: DropPlaces): DropPlaces {
  const shown = () => (sidewaysShown() ? sidewaysDrops : mapShown() ? mapDrops : outline);
  return {
    dropAt: (x, y, dragged, doc) => shown().dropAt(x, y, dragged, doc),
    scrollToward: (x, y) => shown().scrollToward(x, y),
  };
}

let dayShown = today();

/** Date chips say "today" and "tomorrow"; a page left open overnight says them of the new day once it is looked at again. */
function renderIfTheDayChanged(): void {
  if (today() === dayShown) return;
  dayShown = today();
  render(caretNow());
}

/**
 * Runs the migrations over this device's outline once it has synced on a newer
 * schema, catching what it had not sent and what only it can open
 * (doc/adr/0094). No undo step may take that back. Waits while an item is
 * being typed in.
 */
function migrateThisDevice(from: number): boolean {
  if (editorOf(document.activeElement)) return false;
  const before = doc();
  const { doc: migrated, copies } = takeFileCopies(migratedDoc(before, from));
  if (migrated === before) return true;
  void queueFileCopies(copies);
  state.history.reset(migrated);
  saveDocSoon(migrated);
  changedHere(before, migrated, "migration");
  render(caretNow());
  return true;
}

// ---- changing the document ------------------------------------------------

export type Focus = Caret;

/** Whether a step is refused when it puts a child of the wrong shape under a parent (doc/adr/0135). */
type WrongShapes = "refused" | "let in";

/** Whether the step was taken; a refused one has drawn the outline as it was, caret included. */
export function commitAndRender(next: Doc, focus: FocusRequest, wrongShapes: WrongShapes = "refused"): boolean {
  if (next === doc()) return true;
  const renamed = commit(next, { wrongShapes });
  if (!renamed) return false;
  render(renamed.size === 0 ? focus : focusAfterRenaming(focus, renamed));
  return true;
}

function focusAfterRenaming(focus: FocusRequest, renamed: Map<ItemId, ItemId>): FocusRequest {
  if (focus === null) return null;
  return [focus].flat().map((each) => ({ ...each, id: renamed.get(each.id) ?? each.id }));
}

/**
 * For edits the DOM already shows (typing, wrapping a selection in markers):
 * no render, but the row and the search results have to know. A half-typed
 * link has the wrong shape, so none is refused.
 */
export function commitShownEdit(next: Doc, id: ItemId, caretBefore: Caret | null, typingKey: string | null = null): void {
  const renamed = commit(next, { typingKey, caretBefore, wrongShapes: "let in" });
  rowShowsTypedText(id);
  if (renamed?.size || isMirroredOnScreen(id) || editsTheNamedPage(id)) render(caretNow());
  else renderSiblingSteps();
  if (state.query) state.keptInResults.add(id);
}

function editsTheNamedPage(id: ItemId): boolean {
  return id === state.zoom && namesThePage(doc(), state.zoom, state.query);
}

interface Step {
  wrongShapes: WrongShapes;
  typingKey?: string | null;
  caretBefore?: Caret | null;
}

function commit(next: Doc, { wrongShapes, typingKey = null, caretBefore = caretNow() }: Step): Map<ItemId, ItemId> | null {
  const logged = typingKey ? next : withMovesLogged(doc(), next, new Date());
  return commitAs("edit", logged, wrongShapes, (named) => state.history.commit(named, caretBefore, typingKey));
}

/** A plugin's answer to an event joins the undo step of the change that fired it, if nothing came in between; returns the history's version after it. */
export function commitFromEventHandler(next: Doc, joining: number): number {
  if (next === doc()) return state.history.version;
  commitAs("event handler", next, "refused", (named) => state.history.commitJoining(named, joining));
  render(caretNow());
  return state.history.version;
}

/** Commits `next` with the ids private items need (doc/adr/0029); returns the items that were renamed, or null for a refused step. A step the server would refuse is not recorded (doc/adr/0129), nor one that puts a wrong child under a parent. */
function commitAs(origin: ChangeOrigin, next: Doc, wrongShapes: WrongShapes, record: (named: Doc) => void): Map<ItemId, ItemId> | null {
  const before = doc();
  const refusal = wrongShapes === "refused" ? refusalOf(next) : refusalHere(before, next);
  if (refusal) {
    drawRefused(refusal);
    return null;
  }
  const { doc: withCopies, renamed } = withPrivateIds(next, mayTakeIdAgain);
  const { doc: named, copies } = takeFileCopies(withCopies);
  void queueFileCopies(copies);
  record(named);
  saveDocSoon(named);
  changedHere(before, named, origin);
  if (renamed.has(state.zoom)) state.zoom = renamed.get(state.zoom)!;
  return renamed;
}

/** Why the step to `next` would be refused, or null when it may be taken. A tag beside a link is no part of its shape, as it becomes a property once the row is left. */
export function refusalOf(next: Doc): string | null {
  return refusalByServer(next) ?? shapeRefusalOfStep(doc(), liftWhatChanged(doc(), next));
}

export function refusalByServer(next: Doc): string | null {
  return refusalHere(doc(), next);
}

function refusalHere(before: Doc, after: Doc): string | null {
  return refusalOfStep(before, after, { own: thisDevice(), list: knownClientList(), isGone: isGoneOnServer });
}

/** The rows may show what was typed, and the caller may be about to say that its change is done. */
function drawRefused(notice: string): void {
  drawRowsAnew();
  render(caretNow());
  queueMicrotask(() => toast(notice));
}

/** Makes a change part of every undo step, so that no undo takes it back. */
export function addToEveryStep(change: (step: Doc) => Doc): void {
  const before = doc();
  state.history.amend(change);
  saveDocSoon(doc());
  changedHere(before, doc(), "migration");
  render(caretNow());
}

export type ChangeOrigin = "edit" | "history" | "event handler" | "migration";
type ChangeListener = (before: Doc, after: Doc, origin: ChangeOrigin) => void;
const listeners: ChangeListener[] = [];

/** Every change made in this tab, typing, undo and redo included; not changes that came from elsewhere. */
export function onChangeHere(listener: ChangeListener): void {
  listeners.push(listener);
}

function changedHere(before: Doc, after: Doc, origin: ChangeOrigin): void {
  for (const listener of listeners) listener(before, after, origin);
}

export function undo(): void {
  const before = doc();
  const caret = state.history.undo(caretNow());
  if (!wentBackAsRefused(before, () => state.history.redo(caretNow()))) afterHistoryJump(before, caret);
}

export function redo(): void {
  const before = doc();
  const caret = state.history.redo(caretNow());
  if (!wentBackAsRefused(before, () => state.history.undo(caretNow()))) afterHistoryJump(before, caret);
}

function wentBackAsRefused(before: Doc, goBack: () => void): boolean {
  const refusal = refusalHere(before, doc());
  if (!refusal) return false;
  goBack();
  drawRefused(refusal);
  return true;
}

function afterHistoryJump(before: Doc, caret: Caret | null | undefined): void {
  if (caret === undefined) return;
  state.history.keep(withSettingsItemsFor(thisDevice(), doc()));
  saveDocSoon(doc());
  changedHere(before, doc(), "history");
  if (caret && !doc().items[caret.id]) caret = null;
  if (!doc().items[state.zoom]) zoomTo(ROOT, caret);
  else if (caret && !isUnder(caret.id, state.zoom)) zoomTo(doc().items[caret.id].parent ?? ROOT, caret);
  else render(caret);
}

export function isUnder(id: ItemId, top: ItemId): boolean {
  return id === top || isDescendant(doc(), id, top);
}
