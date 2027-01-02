import { ItemId, ROOT, SiblingStep, everythingFoldedInside, foldableInside, isFoldable, isHelpItem, insertShownChild, newChildIndex, removeCompleted, setCollapsed, setCollapsedEverywhere, siblingHint, withoutPagesMadeHere } from "./model";
import { AppearancePref, Prefs, savePrefs } from "./storage";
import { escape, itemLabel, slug } from "./inline";
import { download, exportJson, exportMarkdown, exportOpml, graft, importText } from "./transfer";
import { FORMULA_EXAMPLES, FormulaExample, formulaHelpHtml, withExampleLinkingItsOwnItems } from "./formulaHelp";
import { Command, Reach, bindingFor, bindingForKeys, describeKeys, isModifierAlone, keyCommands, keyString, keysAfter, keysAsText, prettySequence, runSequenceOnMark, sequenceContinues, extendSequence } from "./keys";
import { isMac } from "./platform";
import { $, commitAndRender, doc, redo, state, ui, undo } from "./app";
import { EditorContext, actions, canTakeType, canInsertFromList, caretNow, editorContext, editorOf, insertFromListOn, sendToColumn } from "./editing";
import { clearSelection, copyItems, deleteItems, endSelectionWhenSomethingTakesFocus, keepingTheMark, markFirstItem, markFirstItemUnderAPointer, markItem, markedItem, selectedRootCount, selectionActions } from "./selection";
import { logNoteOn } from "./logNote";
import { canShare, copyLink, copyLinkToPage, shareLink } from "./links";
import { searchEverything, setQuery, showZoomOfNewHash, siblingPage, siblingsOfPage, zoomTo, zoomToSibling } from "./navigation";
import { columnViewShown, focusCaret, render, shareColumnsHeadHeight, textEditorFor, treeEditors } from "./render";
import { bindColumnCells, toggleColumnView } from "./columns";
import { refitColumns } from "./columnFit";
import { goToTargetCommands, openCapture, openGoToTarget } from "./capturing";
import { View, bindBoard, foldShows, foldsInsideShow, isCard, moveSideways, otherColumns, pageAbove, showPageAs, shownView } from "./board";
import { bookmarkThisPage, openBookmarkList, refusedAsReadOnly } from "./bookmarking";
import { bindPropertyChips } from "./propertyPicker";
import { bindAddMenu } from "./addMenu";
import { bindQueryView, listingShown } from "./queryView";
import { bindTrash, trashShown } from "./trashView";
import { bindCrumbs, showPath } from "./crumbs";
import { bindPrivateKeys, openPrivateKeys } from "./privateItems";
import { bindPlugins, openPlugins, pluginCommands, pluginTarget } from "./pluginHost";
import { typeOf } from "./nodeTypes";
import { bindReadingBar, readItemAloud } from "./readingBar";
import { canReadAloud } from "./readAloud";
import { fillDiagrams } from "./diagrams";

export function bindChrome(): void {
  bindSearchBox();
  bindMenu();
  bindToolbar();
  bindPageBar();
  bindSiblingSteps();
  bindItemMenu();
  bindGlobalKeys();
  endSelectionWhenSomethingTakesFocus();
  bindColumnCells();
  bindBoard();
  bindQueryView();
  bindPropertyChips();
  bindAddMenu();
  bindCrumbs();
  bindReadingBar();

  window.addEventListener("hashchange", showZoomOfNewHash);
  window.addEventListener("scroll", () => document.body.classList.toggle("scrolled", window.scrollY > 4), { passive: true });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyAppearance);
  window.addEventListener("online", () => fillDiagrams(document.body));

  ui.addItem.addEventListener("click", () => {
    if (refusedAsReadOnly([state.zoom], "children")) return;
    const created = insertShownChild(doc(), state.zoom, newChildIndex(doc(), state.zoom));
    commitAndRender(created.doc, { id: created.id, offset: 0 });
  });

  $("help-close").addEventListener("click", () => ui.help.close());
  ui.help.addEventListener("click", (event) => event.target === ui.help && ui.help.close());
  bindFormulaHelp();
  bindPrivateKeys();
  bindTrash();
  bindPlugins();
  $("build-commit").textContent = __BUILD_COMMIT__;
  if (isMac) showMacKeysInMenu();
}

const MAC_MENU_KEYS = { jump: "⌘K", "previous-sibling": "⌃⇧[", "next-sibling": "⌃⇧]" };

function showMacKeysInMenu(): void {
  for (const [action, keys] of Object.entries(MAC_MENU_KEYS)) {
    ui.menu.querySelector(`[data-action="${action}"] .menu-kbd`)!.textContent = keys;
  }
}

// ---- keys that work everywhere ---------------------------------------------------

export const globalActions = {
  jump: () => searchEverything(paletteCommands()),
  jumpToItem: () => searchEverything(paletteCommands(), "Items"),
  runCommand: () => searchEverything(paletteCommands(), "Commands"),
  search: () => {
    ui.search.focus();
    ui.search.select();
  },
  help: () => (ui.help.open ? ui.help.close() : showHelp()),
  toggleCompleted: () => menuActions["toggle-completed"](),
  toggleColumns: () => toggleColumnView(),
  capture: () => openCapture(),
  goToTarget: () => openGoToTarget(),
  readAloud: (id: ItemId) => readItemAloud(id),
  undo: () => undo(),
  redo: () => redo(),
  clearSearch: (): boolean | void => {
    if (!state.query) return false;
    setQuery("");
  },
  markFirstItem: (): boolean => markFirstItem(),
  enterPage: ({ makesAnItem }: { makesAnItem: boolean }): boolean | void => {
    if (listingShown()) return startEditingFirstListed();
    if (markFirstItem()) return;
    if (!makesAnItem) return false;
    ui.addItem.click();
  },
  zoomOut: () => {
    if (state.zoom === ROOT) return;
    const left = state.zoom;
    zoomTo(pageAbove(left));
    markItem(left);
  },
  zoomToSibling: (step: SiblingStep) => zoomToSibling(step),
  showPath: () => showPath(),
};

/** A query view keeps the keys it had: Enter and ↓ put the caret in the first item listed. */
function startEditingFirstListed(): boolean | void {
  const first = treeEditors()[0];
  if (!first) return false;
  focusCaret({ id: first.dataset.id!, offset: 0 });
}

function showHelp(): void {
  ui.helpGrid.innerHTML = describeKeys();
  ui.help.showModal();
}

function paletteCommands(): Command[] {
  const editor = editorOf(document.activeElement);
  const editing = editor ? editorContext(editor) : null;
  const marked = editing ? null : markedItem();
  const keyed = keyCommands(editing, marked, editing ? 0 : selectedRootCount());
  const labels = new Set(keyed.map((command) => command.label));
  const onAnItem = editing !== null || marked !== null;
  return [...keyed, ...goToTargetCommands(), ...pluginCommands(pluginTarget(editing?.id ?? null)), ...menuCommands(onAnItem).filter((command) => !labels.has(command.label))];
}

const menuEntriesWithShortcuts = new Set(["jump", "previous-sibling", "next-sibling", "capture", "toggle-completed", "toggle-columns", "bookmark-page", "open-bookmarks", "help"]);

function isRunByAShortcut(action: string, onAnItem: boolean): boolean {
  const copyLinkCopiesThePage = !onAnItem;
  return menuEntriesWithShortcuts.has(action) || (action === "copy-link" && copyLinkCopiesThePage);
}

function menuCommands(onAnItem: boolean): Command[] {
  return [...ui.menu.querySelectorAll<HTMLElement>(".menu-item[data-action]")]
    .filter((button) => !button.hidden && !isRunByAShortcut(button.dataset.action!, onAnItem))
    .map((button) => {
      const section = button.closest(".menu-section")?.querySelector(".menu-label")?.textContent;
      const name = button.querySelector("span")!.textContent!;
      return { label: section ? `${section}: ${name}` : name, shortcut: "", run: () => button.click() };
    });
}

type FocusTarget = "page" | "field" | "overlay" | "viewer" | "control";

function focusTarget(target: EventTarget | null): FocusTarget {
  if (document.querySelector(".viewer")) return "viewer";
  if (!(target instanceof Element) || target === document.body || target === document.documentElement) return "page";
  if (target.closest("dialog[open], [popover]:popover-open")) return "overlay";
  if (target instanceof HTMLInputElement || editorOf(target)) return "field";
  return "control";
}

function reaches(reach: Reach, target: FocusTarget): boolean {
  if (target === "viewer" || reach === "inViewer") return target === "viewer" && reach === "inViewer";
  if (target === "overlay") return false;
  if (reach === "onPage") return target === "page";
  if (reach === "outsideFields") return target !== "field";
  return true;
}

function bindGlobalKeys(): void {
  window.addEventListener("keydown", (event) => runPrefixedKeys(event), true);
  window.addEventListener("keyup", () => (heldAfterSequence = null), true);
  const cancelPrefix = () => waitingInSequence && stopWaitingInSequence();
  window.addEventListener("blur", cancelPrefix);
  document.addEventListener("mousedown", cancelPrefix, true);
  document.addEventListener("focusin", cancelPrefix, true);
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing) return;
    const target = focusTarget(event.target);
    const selecting = state.selection && (target === "page" || target === "control");
    if (selecting && runSelectionKey(event)) {
      event.preventDefault();
      return;
    }
    const binding = bindingFor(event, "global");
    if (binding && reaches(binding.reach, target) && binding.run() !== false) event.preventDefault();
  });
}

// ---- sequences: a key under Ctrl or Cmd, then the keys under it -------------------------------

let waitingInSequence = false;
let keysSoFar = "";
let panelTimer: number | undefined;

/** The key that finished a sequence, while it is held: its repeats neither type nor run it again. */
let heldAfterSequence: string | null = null;

/*
 * On the window in the capture phase, so it sees the key before the editor
 * and the completion list; a click, another field or another window cancels
 * the wait, so a stray Ctrl J cannot turn a later letter into a command.
 */
function runPrefixedKeys(event: KeyboardEvent): void {
  if (event.isComposing || (waitingInSequence && isModifierAlone(event))) return;
  const chord = keyString(event);
  const repeatOfHeld = event.repeat && (event.code === heldAfterSequence || (waitingInSequence && keysSoFar.split(" ").at(-1) === chord));
  const startsSequence = !waitingInSequence && sequenceContinues(chord) && focusTarget(event.target) !== "overlay";
  if (!repeatOfHeld && !waitingInSequence && !startsSequence) return;
  event.preventDefault();
  event.stopPropagation();
  if (repeatOfHeld) return;
  if (!waitingInSequence) return waitAfterKeys(chord);
  if (event.key === "Escape") return stopWaitingInSequence();
  const keys = extendSequence(keysSoFar, event);
  if (!bindingForKeys(keys, "editor") && !bindingForKeys(keys, "global") && sequenceContinues(keys)) return waitAfterKeys(keys);
  stopWaitingInSequence();
  heldAfterSequence = event.code;
  runSequence(keys, event.target);
}

function waitAfterKeys(keys: string): void {
  waitingInSequence = true;
  keysSoFar = keys;
  window.clearTimeout(panelTimer);
  prefixPanel().hidden = true;
  panelTimer = window.setTimeout(showKeysAfterPrefix, 400);
}

function stopWaitingInSequence(): void {
  waitingInSequence = false;
  window.clearTimeout(panelTimer);
  prefixPanel().hidden = true;
}

function runSequence(keys: string, target: EventTarget | null): void {
  const editor = editorOf(document.activeElement);
  const forItem = bindingForKeys(keys, "editor");
  if (forItem && editor) {
    forItem.run(editorContext(editor));
    return;
  }
  if (markedItem() && runSequenceOnMark(keys)) return;
  const forPage = bindingForKeys(keys, "global");
  if (forPage && reaches(forPage.reach, focusTarget(target))) forPage.run();
  else if (forItem) toast(`${forItem.label} works while editing an item`);
  else toast(nothingFollows(keys));
}

function nothingFollows(keys: string): string {
  const first = keysAsText(keys.slice(0, keys.lastIndexOf(" ")));
  return `Nothing follows ${first} with ${keysAsText(keys.slice(keys.lastIndexOf(" ") + 1))}; pause after ${first} to see what does`;
}

function showKeysAfterPrefix(): void {
  const editing = Boolean(editorOf(document.activeElement) || markedItem());
  const panel = prefixPanel();
  panel.innerHTML =
    `<div class="prefix-title">${prettySequence(keysSoFar)} then</div>` +
    keysAfter(keysSoFar)
      .map(({ key, label, needsItem }) => `<div class="prefix-key${needsItem && !editing ? " unavailable" : ""}">${key}<span>${escape(label)}</span></div>`)
      .join("");
  panel.hidden = false;
}

function prefixPanel(): HTMLElement {
  let panel = document.getElementById("prefix-keys");
  if (!panel) {
    panel = document.createElement("div");
    panel.id = "prefix-keys";
    panel.className = "prefix-keys";
    panel.setAttribute("role", "status");
    panel.hidden = true;
    document.body.append(panel);
  }
  return panel;
}

function runSelectionKey(event: KeyboardEvent): boolean {
  const binding = bindingFor(event, "selection");
  return binding !== null && binding.run() !== false;
}

// ---- search box, menu and toolbar ------------------------------------------------

function bindSearchBox(): void {
  ui.search.addEventListener("input", () => setQuery(ui.search.value));
  ui.search.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      setQuery("");
      ui.search.blur();
    } else if (event.key === "Enter" || event.key === "ArrowDown") {
      event.preventDefault();
      const first = ui.tree.querySelector<HTMLElement>(".match > .row .text") ?? treeEditors()[0];
      if (first) focusCaret({ id: first.dataset.id!, offset: (first.textContent ?? "").length });
    }
  });
}

const menuActions: Record<string, () => void> = {
  jump: () => {
    closeMenuForAnAction();
    searchEverything(paletteCommands());
  },
  "previous-sibling": () => {
    closeMenuForAnAction();
    zoomToSibling(-1);
  },
  "next-sibling": () => {
    closeMenuForAnAction();
    zoomToSibling(1);
  },
  "copy-link": () => {
    closeMenuForAnAction();
    copyLinkToPage();
  },
  capture: () => {
    closeMenuForAnAction();
    openCapture();
  },
  insert: () => {
    closeMenuForAnAction();
    insertFromListOn(state.zoom);
  },
  "bookmark-page": () => {
    closeMenuForAnAction();
    bookmarkThisPage();
  },
  "open-bookmarks": () => {
    closeMenuForAnAction();
    openBookmarkList();
  },
  "toggle-columns": () => toggleColumnView(),
  "toggle-completed": () => {
    updatePrefs({ showCompleted: !state.prefs.showCompleted });
    render(caretNow());
  },
  "expand-all": () => commitAndRender(setCollapsedEverywhere(doc(), state.zoom, false), null),
  "collapse-all": () => commitAndRender(setCollapsedEverywhere(doc(), state.zoom, true), null),
  "clear-page": () => {
    closeMenuForAnAction();
    const items = doc().items[state.zoom].children;
    if (items.length > 0) deleteItems(items);
  },
  "delete-completed": () => {
    closeMenuForAnAction();
    const result = removeCompleted(doc(), state.zoom);
    if (result.count === 0) {
      toast("Nothing completed on this page");
      return;
    }
    commitAndRender(result.doc, null);
    toastWithUndo(`Deleted ${result.count} completed ${result.count === 1 ? "item" : "items"}`);
  },
  "export-markdown": () => download(`${pageSlug()}.md`, "text/markdown", exportMarkdown(exported(), state.zoom)),
  "export-opml": () => download(`${pageSlug()}.opml`, "text/x-opml", exportOpml(exported(), state.zoom)),
  "export-json": () =>
    download(`outliner-backup-${new Date().toISOString().slice(0, 10)}.json`, "application/json", exportJson(withoutPagesMadeHere(doc()))),
  import: () => ui.importFile.click(),
  help: () => {
    closeMenuForAnAction();
    showHelp();
  },
  "private-keys": () => {
    closeMenuForAnAction();
    openPrivateKeys();
  },
  plugins: () => {
    closeMenuForAnAction();
    void openPlugins();
  },
  "formula-help": () => {
    closeMenuForAnAction();
    formulaHelp().showModal();
  },
  "clear-search": () => setQuery(""),
  "open-named": () => {
    const id = state.results?.elsewhere;
    if (id && doc().items[id]) zoomTo(id);
  },
};

let menuClosedForAnAction = false;

function closeMenuForAnAction(): void {
  menuClosedForAnAction = true;
  ui.menu.hidePopover();
}

function focusLeftWithTheMenu(): boolean {
  return document.activeElement === document.body || document.activeElement === $("menu-button");
}

// ---- formula help -------------------------------------------------------------------

const formulaHelp = () => $<HTMLDialogElement>("formula-help");

function bindFormulaHelp(): void {
  $("formula-help-body").innerHTML = formulaHelpHtml();
  formulaHelp().addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target === formulaHelp() || target.closest("[data-close-dialog]")) formulaHelp().close();
    const example = target.closest<HTMLElement>("[data-formula-example]");
    if (example) addFormulaExample(FORMULA_EXAMPLES[Number(example.dataset.formulaExample)]);
  });
}

function addFormulaExample(example: FormulaExample): void {
  formulaHelp().close();
  const result = withExampleLinkingItsOwnItems(doc(), example, state.zoom, newChildIndex(doc(), state.zoom));
  if (commitAndRender(result.doc, null)) zoomTo(result.page);
}

/** What a page exports: the outline without the pages made here, unless it is one of them. */
function exported() {
  return isHelpItem(state.zoom) || trashShown() ? doc() : withoutPagesMadeHere(doc());
}

function pageSlug(): string {
  return (state.zoom !== ROOT && slug(doc().items[state.zoom].text)) || "outline";
}

function bindMenu(): void {
  document.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("[data-action]");
    if (button && !button.closest("#toolbar")) menuActions[button.dataset.action!]?.();
  });

  $("view-choice").addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("[data-view]");
    if (button) showPageAs(button.dataset.view as View);
  });

  ui.menu.addEventListener("toggle", (event) => {
    if ((event as ToggleEvent).newState !== "closed") return;
    if (!menuClosedForAnAction && focusLeftWithTheMenu()) markFirstItemUnderAPointer({ scroll: false });
    menuClosedForAnAction = false;
  });

  ui.menu.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("[data-pref] [data-value]");
    if (!button) return;
    const pref = button.closest<HTMLElement>("[data-pref]")!.dataset.pref as AppearancePref;
    updatePrefs({ [pref]: button.dataset.value });
    applyAppearance();
  });

  ui.importFile.addEventListener("change", async () => {
    const file = ui.importFile.files?.[0];
    ui.importFile.value = "";
    if (!file || refusedAsReadOnly([state.zoom], "children")) return;
    try {
      const incoming = importText(await file.text());
      const count = Object.keys(incoming.items).length - 1;
      commitAndRender(graft(doc(), incoming, state.zoom, doc().items[state.zoom].children.length).doc, null);
      toastWithUndo(`Imported ${itemCount(count)} from ${file.name}`);
    } catch (error) {
      toast(`Could not import ${file.name}: ${(error as Error).message}`);
    }
  });
}

/** The indent buttons move a card between columns on a board and indent or outdent everywhere else, column view included. */
const toolbarMoves: Record<string, (c: EditorContext) => void> = {
  indent: (c) => (shownView() === "board" ? actions.toColumn(c, 1) : actions.indent(c)),
  outdent: (c) => (shownView() === "board" ? actions.toColumn(c, -1) : actions.outdent(c)),
};

const toolbarActions: Record<string, Exclude<keyof typeof actions, "toColumn">> = {
  "move-up": "moveUp",
  "move-down": "moveDown",
  complete: "complete",
  note: "toggleNote",
  property: "setProperty",
  done: "blur",
};

/** Without an editor the toolbar holds the item tools: they act on the mark or the selection and leave it as it is. */
const toolbarOnSelection: Record<string, (button: HTMLElement) => boolean | void> = {
  indent: () => (shownView() === "board" ? selectionActions.toColumn(1) : selectionActions.indent()),
  outdent: () => (shownView() === "board" ? selectionActions.toColumn(-1) : selectionActions.outdent()),
  "move-up": () => selectionActions.moveUp(),
  "move-down": () => selectionActions.moveDown(),
  complete: () => selectionActions.complete(),
  undo: () => keepingTheMark(undo),
  "item-menu": (button) => openItemMenuOnTheMark(button),
  unmark: () => clearSelection(),
};

function bindToolbar(): void {
  ui.toolbar.addEventListener("pointerdown", (event) => event.preventDefault());
  actOnTap(ui.toolbar, "[data-action]", (button) => {
    const action = button.dataset.action!;
    const editor = editorOf(document.activeElement);
    if (editor) runOnEditor(action, editor);
    else if (state.selection) toolbarOnSelection[action]?.(button);
  });
  keepToolbarAboveKeyboard();
  new ResizeObserver(shareColumnsHeadHeight).observe(ui.columnsHead);
  new ResizeObserver(shareBottomBarHeight).observe(ui.toolbar);
}

function runOnEditor(action: string, editor: HTMLElement): void {
  if (action === "undo") undo();
  else if (toolbarMoves[action]) toolbarMoves[action](editorContext(editor));
  else if (toolbarActions[action]) actions[toolbarActions[action]](editorContext(editor));
}

/** The menu opens over the item tools; once it closes with nothing else focused, the item is marked again and the tools come back. */
function openItemMenuOnTheMark(button: HTMLElement): void {
  const id = state.selection!.head;
  const menu = $("item-menu");
  const markAgain = (event: Event) => {
    if ((event as ToggleEvent).newState !== "closed") return;
    menu.removeEventListener("toggle", markAgain);
    if (!state.selection && focusLeftWith(menu) && doc().items[id]) markItem(id, { scroll: false });
  };
  menu.addEventListener("toggle", markAgain);
  const row = textEditorFor(id)?.closest<HTMLElement>(".row");
  openItemMenu(id, row ? menuPlaceIn(row) : button, true);
}

/** The item menu opens at the row's bullet, or beside its text where the view draws no bullet. */
export function menuPlaceIn(row: HTMLElement, bullet = row.querySelector<HTMLElement>(".bullet")): HTMLElement {
  const isDrawn = bullet !== null && bullet.getClientRects().length > 0;
  return isDrawn ? bullet : row.querySelector<HTMLElement>(".text")!;
}

/** Nothing took the focus while the menu was open: it is on the page, or still on the closing menu. */
function focusLeftWith(menu: HTMLElement): boolean {
  return document.activeElement === document.body || menu.contains(document.activeElement);
}

const pageBar = () => $("page-bar");

const pageBarActions: Record<string, () => void> = {
  "zoom-out": () => zoomOutWithoutMark(),
  search: () => globalActions.search(),
  "fold-all": () => menuActions[everythingFoldedInside(doc(), state.zoom) ? "expand-all" : "collapse-all"](),
  undo: () => undoWithoutCaret(),
  capture: () => globalActions.capture(),
  bookmarks: () => openBookmarkList(),
  jump: () => globalActions.jump(),
};

function bindPageBar(): void {
  pageBar().addEventListener("pointerdown", (event) => {
    if (!(event.target as Element).closest("#page-bar-menu")) event.preventDefault();
  });
  actOnTap(pageBar(), "[data-page-action]", (button) => {
    if (!(button as HTMLButtonElement).disabled) pageBarActions[button.dataset.pageAction!]();
  });
  const bottomBars = new ResizeObserver(shareBottomBarHeight);
  bottomBars.observe(pageBar());
  bottomBars.observe($("reading-bar"));
}

/** The bars act on pointerup, as WebKit sends no click after a pointerdown whose default was prevented. A keyboard or a screen reader sends only the click. */
function actOnTap(bar: HTMLElement, buttons: string, run: (button: HTMLElement) => void): void {
  bar.addEventListener("pointerup", (event) => {
    const button = (event.target as Element).closest<HTMLElement>(buttons);
    if (!button || event.defaultPrevented) return;
    swallowAClickOutside(button);
    run(button);
  });
  bar.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>(buttons);
    if (button && event.detail === 0) run(button);
  });
}

const CLICK_AFTER_TAP_MS = 400;

/** Chrome sends a tap's click to whatever lies under the finger once the tap has acted, such as a menu that just opened there. */
function swallowAClickOutside(button: HTMLElement): void {
  const swallow = (event: MouseEvent) => {
    if (button.contains(event.target as Node)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const stop = () => {
    window.removeEventListener("click", swallow, { capture: true });
    window.removeEventListener("pointerdown", stop, { capture: true });
  };
  window.addEventListener("click", swallow, { capture: true });
  window.addEventListener("pointerdown", stop, { capture: true });
  setTimeout(stop, CLICK_AFTER_TAP_MS);
}

/** Zoom out and Undo leave nothing marked, so a second tap finds the same button in the page bar. */
function zoomOutWithoutMark(): void {
  zoomTo(pageAbove(state.zoom));
}

function undoWithoutCaret(): void {
  keepingTheMark(undo);
  clearSelection();
}

const FOLD_ALL_PATH = "M6 4l4 4 4-4M6 16l4-4 4 4";
const EXPAND_ALL_PATH = "M6 8l4-4 4 4M6 12l4 4 4-4";

export function renderPageBar(): void {
  if (!matchMedia("(pointer: coarse)").matches) return;
  pageBar().querySelector<HTMLButtonElement>('[data-page-action="zoom-out"]')!.disabled = state.zoom === ROOT;
  const folded = everythingFoldedInside(doc(), state.zoom);
  const fold = pageBar().querySelector<HTMLElement>('[data-page-action="fold-all"]')!;
  fold.setAttribute("aria-label", folded ? "Expand all" : "Collapse all");
  fold.querySelector(".bar-label")!.textContent = folded ? "Expand" : "Collapse";
  fold.querySelector("path")!.setAttribute("d", folded ? EXPAND_ALL_PATH : FOLD_ALL_PATH);
}

const siblingNames = () => [...ui.page.querySelectorAll<HTMLElement>(".sibling-names")];
const siblingCounter = () => $("sibling-counter");

function bindSiblingSteps(): void {
  for (const control of [...siblingNames(), siblingCounter()]) {
    control.addEventListener("click", (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>("[data-sibling-step]");
      if (button) zoomToSibling(stepOf(button));
    });
  }
}

export function renderSiblingSteps(): void {
  const siblings = siblingsOfPage();
  const at = siblings.indexOf(state.zoom);
  const alone = siblings.length < 2;
  const asCounter = siblingHint(doc()) === "counter";
  for (const names of siblingNames()) names.hidden = alone || asCounter;
  siblingCounter().hidden = alone || !asCounter;
  siblingCounter().querySelector("span")!.textContent = `${at + 1} / ${siblings.length}`;
  for (const button of ui.page.querySelectorAll<HTMLButtonElement>("[data-sibling-step]")) {
    const step = stepOf(button);
    const sibling = siblings[at + step] ?? null;
    button.disabled = sibling === null;
    button.title = siblingStepLabel(step, sibling);
    button.setAttribute("aria-label", button.title);
    const name = button.querySelector("span");
    if (name) name.textContent = sibling ? itemLabel(doc().items[sibling].text, Infinity) : "";
  }
}

export function siblingStepLabel(step: SiblingStep, sibling: ItemId | null): string {
  if (!sibling) return step === 1 ? "No next sibling" : "No previous sibling";
  return `${step === 1 ? "Next" : "Previous"}: ${itemLabel(doc().items[sibling].text, Infinity)}`;
}

function stepOf(button: HTMLButtonElement): SiblingStep {
  return button.dataset.siblingStep === "1" ? 1 : -1;
}

/** Only one bar shows at the bottom of a touch screen; a hidden one measures 0, and the reading pill of a desktop floats over the page. */
function shareBottomBarHeight(): void {
  const readingBar = matchMedia("(pointer: coarse)").matches ? $("reading-bar").offsetHeight : 0;
  const height = Math.max(ui.toolbar.offsetHeight, pageBar().offsetHeight, readingBar);
  document.documentElement.style.setProperty("--bottom-bar-height", `${height}px`);
}

function keepToolbarAboveKeyboard(): void {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const place = () => {
    const keyboard = window.innerHeight - viewport.height - viewport.offsetTop;
    document.documentElement.style.setProperty("--keyboard", `${Math.max(0, keyboard)}px`);
  };
  viewport.addEventListener("resize", place);
  viewport.addEventListener("scroll", place);
  place();
}

// ---- the item menu (long press or right click on a bullet) ----------------------

let menuItem: ItemId | null = null;
let menuOpenedByTouch = false;
let menuAnchor: DOMRect;

export function openItemMenu(id: ItemId, anchor: HTMLElement, byTouch: boolean): void {
  menuItem = id;
  menuOpenedByTouch = byTouch;
  const menu = $("item-menu");
  const item = doc().items[id];
  $("item-menu-title").textContent = itemLabel(item.text, 40);
  menu.querySelector('[data-item-action="complete"] span')!.textContent = item.completed ? "Uncomplete" : "Complete";
  menu.querySelector('[data-item-action="note"] span')!.textContent = item.note ? "Edit note" : "Add a note";
  const quote = menu.querySelector<HTMLElement>('[data-item-action="quote"]')!;
  quote.hidden = !canTakeType(id);
  quote.querySelector("span")!.textContent = typeOf(item)?.name === "quote" ? "Unquote" : "Quote";
  const query = menu.querySelector<HTMLElement>('[data-item-action="query"]')!;
  query.hidden = !canTakeType(id);
  query.querySelector("span")!.textContent = typeOf(item)?.name === "query" ? "Plain item" : "Query";
  const fold = menu.querySelector<HTMLElement>('[data-item-action="fold"]')!;
  fold.hidden = !isFoldable(item) || Boolean(state.results) || !foldShows(id);
  fold.querySelector("span")!.textContent = item.collapsed ? "Expand" : "Collapse";
  const holdsFolds = !state.results && foldsInsideShow(id) && foldableInside(doc(), id).length > 0;
  for (const entry of menu.querySelectorAll<HTMLElement>('[data-item-action$="-inside"]')) entry.hidden = !holdsFolds;
  for (const entry of menu.querySelectorAll<HTMLElement>('[data-item-action^="column-"]')) entry.hidden = !isCard(id);
  menu.querySelector<HTMLElement>('[data-item-action="insert"]')!.hidden = !canInsertFromList(id);
  menu.querySelector<HTMLElement>('[data-item-action="read-aloud"]')!.hidden = !canReadAloud();
  menu.querySelector<HTMLElement>('[data-item-action="share"]')!.hidden = !canShare();
  fillSendToColumns(menu, id);
  menu.dataset.level = "main";
  menuAnchor = anchor.getBoundingClientRect();
  menu.showPopover();
  menu.querySelector<HTMLElement>(".item-menu-list")!.scrollTop = 0;
  positionItemMenu(menu);
  menu.querySelector<HTMLElement>("[data-item-action]")!.focus();
}

function positionItemMenu(menu: HTMLElement): void {
  const rect = menuAnchor;
  const height = menu.offsetHeight;
  if (matchMedia("(pointer: coarse)").matches) {
    const width = menu.offsetWidth;
    const left = rect.left > window.innerWidth - rect.right ? rect.left - width - 8 : rect.right + 8;
    menu.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(rect.top, window.innerHeight - height - 8))}px`;
    return;
  }
  const fitsBelow = rect.bottom + 4 + height < window.innerHeight;
  menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${fitsBelow ? rect.bottom + 4 : Math.max(8, rect.top - height - 4)}px`;
}

function fillSendToColumns(menu: HTMLElement, card: ItemId): void {
  const columns = isCard(card) ? otherColumns(card) : [];
  menu.querySelector<HTMLElement>('[data-open-group="columns"]')!.hidden = !columns.length;
  menu.querySelector<HTMLElement>("[data-send-to-columns]")!.innerHTML = columns
    .map((column) => {
      const name = itemLabel(doc().items[column].text, 40) || "Untitled";
      return `<button type="button" class="menu-item" data-send-to="${escape(column)}"><span>Send to ${escape(name)}</span></button>`;
    })
    .join("");
}

const itemActions: Record<string, (c: EditorContext) => void> = {
  zoom: (c) => zoomTo(c.id),
  fold: (c) => commitAndRender(setCollapsed(doc(), c.id, !doc().items[c.id].collapsed), null),
  "collapse-inside": (c) => actions.collapseInside(c),
  "expand-inside": (c) => actions.expandInside(c),
  note: (c) => actions.toggleNote(c),
  log: (c) => logNoteOn(c.id),
  complete: (c) => actions.complete(c),
  quote: (c) => actions.quote(c),
  query: (c) => actions.query(c),
  insert: (c) => insertFromListOn(c.id),
  duplicate: (c) => actions.duplicate(c),
  move: (c) => actions.moveToPicker(c),
  "column-right": (c) => moveSideways(c.id, 1, caretNow()),
  "column-left": (c) => moveSideways(c.id, -1, caretNow()),
  attach: (c) => actions.attachFile(c),
  property: (c) => actions.setProperty(c),
  private: (c) => actions.makePrivate(c),
  "copy-link": (c) => copyLink(c.id),
  share: (c) => void shareLink(c.id),
  copy: (c) => {
    copyItems([c.id]);
    toast("Copied as text");
  },
  "read-aloud": (c) => readItemAloud(c.id),
  delete: (c) => actions.deleteItem(c),
};

const itemActionsThatType = new Set(["note", "log", "move", "property", "insert"]);

function bindItemMenu(): void {
  const menu = $("item-menu");
  const back = menu.querySelector<HTMLElement>("[data-menu-back]")!;
  const list = menu.querySelector<HTMLElement>(".item-menu-list")!;
  const showLevel = (level: string, focus: HTMLElement) => {
    menu.dataset.level = level;
    list.scrollTop = 0;
    positionItemMenu(menu);
    focus.focus();
  };
  const goBack = () => showLevel("main", menu.querySelector<HTMLElement>(`[data-open-group="${menu.dataset.level}"]`)!);
  back.addEventListener("click", goBack);
  menu.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || menu.dataset.level === "main") return;
    event.preventDefault();
    goBack();
  });
  window.addEventListener("resize", () => {
    if (menu.matches(":popover-open")) positionItemMenu(menu);
  });
  menu.addEventListener("click", (event) => {
    const group = (event.target as Element).closest<HTMLElement>("[data-open-group]");
    if (group) return showLevel(group.dataset.openGroup!, back);
    const column = (event.target as Element).closest<HTMLElement>("[data-send-to]")?.dataset.sendTo;
    if (column && menuItem && doc().items[menuItem]) {
      menu.hidePopover();
      sendToColumn(menuItem, column);
      if (menuOpenedByTouch) editorOf(document.activeElement)?.blur();
      return;
    }
    const action = (event.target as Element).closest<HTMLElement>("[data-item-action]")?.dataset.itemAction;
    const editor = menuItem && doc().items[menuItem] ? textEditorFor(menuItem) : null;
    if (!action || !editor) return;
    menu.hidePopover();
    itemActions[action](editorContext(editor));
    if (menuOpenedByTouch && !itemActionsThatType.has(action)) editorOf(document.activeElement)?.blur();
  });
}

// ---- preferences and toasts -------------------------------------------------------

function updatePrefs(change: Partial<Prefs>): void {
  state.prefs = { ...state.prefs, ...change };
  savePrefs(state.prefs);
  renderMenuState();
}

export function renderMenuState(): void {
  for (const group of ui.menu.querySelectorAll<HTMLElement>("[data-pref]")) {
    const current = state.prefs[group.dataset.pref as AppearancePref];
    for (const button of group.querySelectorAll<HTMLElement>("[data-value]")) {
      button.setAttribute("aria-checked", String(button.dataset.value === current));
    }
  }
  ui.menu.querySelector<HTMLElement>('[data-action="copy-link"]')!.hidden = state.zoom === ROOT;
  ui.menu.querySelector<HTMLElement>('[data-action="previous-sibling"]')!.hidden = siblingPage(-1) === null;
  ui.menu.querySelector<HTMLElement>('[data-action="next-sibling"]')!.hidden = siblingPage(1) === null;
  ui.menu.querySelector<HTMLElement>('[data-action="insert"]')!.hidden = !canInsertFromList(state.zoom);
  for (const action of ["clear-page", "delete-completed"]) ui.menu.querySelector<HTMLElement>(`[data-action="${action}"]`)!.hidden = trashShown();
  ui.completedSwitch.classList.toggle("on", state.prefs.showCompleted);
  $("columns-switch").classList.toggle("on", columnViewShown());
  const view = shownView();
  $("view-section").hidden = listingShown();
  for (const button of $("view-choice").querySelectorAll<HTMLElement>("[data-view]")) button.setAttribute("aria-checked", String(button.dataset.view === view));
  for (const entry of ui.menu.querySelectorAll<HTMLElement>("[data-where]")) entry.hidden = !entry.dataset.where!.split(" ").includes(view);
}

export function applyAppearance(): void {
  const { theme, textSize } = state.prefs;
  const root = document.documentElement;
  if (theme === "system") delete root.dataset.theme;
  else root.dataset.theme = theme;
  if (textSize === "medium") delete root.dataset.size;
  else root.dataset.size = textSize;
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.querySelector('meta[name="theme-color"]')!.setAttribute("content", dark ? "#17181c" : "#f7f5f0");
  fillDiagrams(document.body);
  refitColumns();
}

let toastTimer: number | undefined;

/** Drawn above an open dialog, unless it has a button: what is outside a modal dialog takes no click. */
export function toast(message: string, action?: { label: string; run: () => void }, { stays = false } = {}): void {
  window.clearTimeout(toastTimer);
  ui.toast.innerHTML = `<span>${escape(message)}</span>`;
  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action.label;
    button.addEventListener("click", () => {
      ui.toast.hidden = true;
      action.run();
    });
    ui.toast.append(button);
  }
  ui.toast.hidden = false;
  if (ui.toast.matches(":popover-open")) ui.toast.hidePopover();
  if (!action && document.querySelector("dialog:modal")) ui.toast.showPopover();
  if (!stays) toastTimer = window.setTimeout(() => (ui.toast.hidden = true), 5000);
}

export function toastWithUndo(message: string): void {
  toast(message, { label: "Undo", run: undo });
}

export function itemCount(count: number): string {
  return `${count} ${count === 1 ? "item" : "items"}`;
}
