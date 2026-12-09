import { EditorContext, actions, editInsertListsOfPage } from "./editing";
import { selectionActions } from "./selection";
import { globalActions } from "./chrome";
import { escape } from "./inline";
import { Platform, isMac, platform } from "./platform";
import { View, editChecksOfPage, shownView, toggleBoard } from "./board";
import { openAgenda } from "./agenda";
import { toggleSideways } from "./sideways";
import { toggleMap } from "./mapView";
import { copyLink, copyLinkToPage } from "./links";
import { bookmarkThisPage, openBookmark, openBookmarkList } from "./bookmarking";
import { selectShownText } from "./attachments";
import { Doc } from "./model";
import { treeWithColumnsShown } from "./render";
import { walkBackFromText, walkFromText } from "./columns";
import { CommandName, LostKeys, PREFIX, Refusal, applyShortcuts, chooseShortcuts, shortcutSettingsIn } from "./shortcuts";

/** Where a global shortcut applies, judged by what has focus. */
export type Reach = "anywhere" | "outsideFields" | "onPage" | "inViewer";

interface Shortcut {
  name?: CommandName;
  keys: string[];
  label: string;
  hidden?: boolean;
  /** Text typed in an item that does the same, shown in the palettes in place of the keys. */
  typed?: string;
  where: Place[] | "any";
}

interface EditorBinding extends Shortcut {
  context: "editor";
  run: (c: EditorContext) => boolean | void;
  isCommand: boolean;
}

interface SelectionBinding extends Shortcut {
  context: "selection";
  run: () => boolean | void;
}

interface GlobalBinding extends Shortcut {
  context: "global";
  reach: Reach;
  run: () => boolean | void;
}

type Binding = EditorBinding | SelectionBinding | GlobalBinding;
type BindingIn<C extends Binding["context"]> = Extract<Binding, { context: C }>;

const editor = (name: CommandName, keys: string[], label: string, run: EditorBinding["run"]): EditorBinding => ({
  context: "editor",
  name,
  keys,
  label,
  run,
  isCommand: true,
  where: "any",
});

/** A command whose keys no setting changes. */
const fixed = (keys: string[], label: string, run: EditorBinding["run"]): EditorBinding => ({
  context: "editor",
  keys,
  label,
  run,
  isCommand: true,
  where: "any",
});

/** Keys that type or move the caret: in the shortcut list, but not commands of their own. */
const typing = (keys: string[], label: string, run: EditorBinding["run"], hidden = false): EditorBinding => ({
  context: "editor",
  keys,
  label,
  run,
  hidden,
  isCommand: false,
  where: "any",
});

/** A named selection key follows the command of that name when a setting changes it. */
const selection = (name: CommandName | undefined, keys: string[], run: SelectionBinding["run"], label = ""): SelectionBinding => ({
  context: "selection",
  name,
  keys,
  label,
  run,
  hidden: !label,
  where: "any",
});

/** The editor command of that name, run on the marked item. */
const onMark = (name: CommandName, keys: string[]): SelectionBinding => selection(name, keys, () => selectionActions.onMark(editorRun(name)));

/** The editor command of that name, run with the caret put at the end of the marked item's text. */
const editingMark = (name: CommandName, keys: string[]): SelectionBinding => selection(name, keys, () => selectionActions.editMarkWith(editorRun(name)));

function editorRun(name: CommandName): (c: EditorContext) => boolean | void {
  return (c) => bindingsHere().find((binding): binding is EditorBinding => binding.context === "editor" && binding.name === name)?.run(c);
}

const global = (name: CommandName | undefined, keys: string[], label: string, reach: Reach, run: GlobalBinding["run"], hidden = false): GlobalBinding => ({
  context: "global",
  name,
  keys,
  label,
  reach,
  run,
  hidden,
  where: "any",
});

/** Where a binding applies: a view of the page, or the page's tree with its property columns shown. */
type Place = View | "columns";

const whereRowsNest = <B extends Binding>(binding: B): B => ({ ...binding, where: ["tree", "columns", "sideways", "map"] });
const whereTabIndents = <B extends Binding>(binding: B): B => ({ ...binding, where: ["tree", "sideways", "map"] });
const inOutline = <B extends Binding>(binding: B): B => ({ ...binding, where: ["tree", "columns"] });
const inColumns = <B extends Binding>(binding: B): B => ({ ...binding, where: ["columns"] });
const onBoard = <B extends Binding>(binding: B): B => ({ ...binding, where: ["board"] });
const notOnBoard = <B extends Binding>(binding: B): B => ({ ...binding, where: ["tree", "columns", "sideways", "map"] });

const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

const defaultBindings: Binding[] = [
  typing(["Enter"], "New item, or split at the caret", (c) => actions.enter(c)),
  whereTabIndents(fixed(["Tab"], "Indent", (c) => actions.indent(c))),
  whereTabIndents(fixed(["Shift+Tab"], "Outdent", (c) => actions.outdent(c))),
  inColumns(fixed(["Tab"], "Next cell", (c) => (c.inNote ? actions.indent(c) : walkFromText(c)))),
  inColumns(fixed(["Shift+Tab"], "Previous cell", (c) => (c.inNote ? actions.outdent(c) : walkBackFromText(c)))),
  whereRowsNest(fixed(["Mod+j Tab"], "Indent", (c) => actions.indent(c))),
  whereRowsNest(fixed(["Mod+j Shift+Tab"], "Outdent", (c) => actions.outdent(c))),
  onBoard(fixed(["Tab"], "To the column on the right", (c) => actions.toColumn(c, 1))),
  onBoard(fixed(["Shift+Tab"], "To the column on the left", (c) => actions.toColumn(c, -1))),
  typing(["Backspace"], "At the start: join with the item above", (c) => actions.backspace(c)),
  typing(["Delete"], "At the end: pull the next item up", (c) => actions.deleteForward(c), true),
  editor("toggle-note", ["Shift+Enter"], "Add or leave a note", (c) => actions.toggleNote(c)),
  editor("new-first-child", ["Alt+Shift+Enter"], "New first child", (c) => actions.newFirstChild(c)),
  editor("complete", ["Mod+Enter"], "Complete / uncomplete", (c) => actions.complete(c)),
  editor("move-up", ["Alt+Shift+ArrowUp", "Mod+Shift+ArrowUp"], "Move up", (c) => actions.moveUp(c)),
  editor("move-down", ["Alt+Shift+ArrowDown", "Mod+Shift+ArrowDown"], "Move down", (c) => actions.moveDown(c)),
  onBoard(editor("move-left", ["Alt+Shift+ArrowLeft"], "To the column on the left", (c) => actions.toColumn(c, -1))),
  onBoard(editor("move-right", ["Alt+Shift+ArrowRight"], "To the column on the right", (c) => actions.toColumn(c, 1))),
  editor("fold", ["Ctrl+."], "Fold / unfold", (c) => actions.toggleFold(c)),
  editor("fold-inside", ["Ctrl+Shift+."], "Collapse / expand everything inside", (c) => actions.toggleInside(c)),
  editor("collapse-inside", [], "Collapse everything inside", (c) => actions.collapseInside(c)),
  editor("expand-inside", [], "Expand everything inside", (c) => actions.expandInside(c)),
  editor("collapse", ["Mod+ArrowUp"], "Collapse", (c) => actions.collapse(c)),
  editor("expand", ["Mod+ArrowDown"], "Expand", (c) => actions.expand(c)),
  editor("up-to-parent", ["Ctrl+u"], "Up to the parent item", (c) => actions.upToParent(c)),
  editor("zoom-in", ["Ctrl+]"], "Zoom in", (c) => actions.zoomIn(c)),
  editor("zoom-out", ["Ctrl+["], "Zoom out", (c) => actions.zoomOut(c)),
  editor("delete-item", ["Mod+Shift+Backspace"], "Delete item", (c) => actions.deleteItem(c)),
  editor("duplicate", ["Mod+j d", "Mod+Shift+d"], "Duplicate item", (c) => actions.duplicate(c)),
  editor("move-to", ["Mod+j m"], "Move item to…", (c) => actions.moveToPicker(c)),
  onBoard(editor("send-to-column", ["Mod+j o"], "Send to column…", (c) => actions.sendToColumnPicker(c))),
  editor("bold", ["Mod+b"], "Bold", (c) => actions.bold(c)),
  editor("italic", ["Mod+i"], "Italic", (c) => actions.italic(c)),
  editor("code", ["Mod+e"], "Code", (c) => actions.code(c)),
  editor("code-block", ["Mod+Shift+e"], "Code block", (c) => actions.codeBlock(c)),
  editor("code-language", [], "Code language", (c) => actions.codeLanguage(c)),
  editor("code-to-children", [], "Move code blocks to children", (c) => actions.codeToChildren(c)),
  editor("quote", [], "Quote", (c) => actions.quote(c)),
  editor("tag", ["Mod+j t"], "Add a tag", (c) => actions.addTag(c)),
  editor("property", ["Mod+j p"], "Set a property…", (c) => actions.setProperty(c)),
  editor("kind", ["Mod+j k"], "Set the kind (Question:, Needs you: …)", (c) => actions.setKind(c)),
  editor("link", ["Mod+j l"], "Link to an item", (c) => actions.insertReference(c)),
  editor("mirror", ["Mod+j r"], "Mirror here", (c) => actions.mirrorHere(c)),
  editor("insert-from-list", ["Mod+j i i"], "Insert from a list…", (c) => actions.insertFromList(c)),
  { ...editor("date", ["Mod+j i d"], "Insert a date…", (c) => actions.insertDate(c)), typed: "!!" },
  editor("attach", ["Mod+j a"], "Attach a file…", (c) => actions.attachFile(c)),
  editor("make-private", ["Mod+j x"], "Make private…", (c) => actions.makePrivate(c)),
  editor("copy-link", ["Mod+j y"], "Copy link to this item", (c) => copyLink(c.id)),
  editor("undo", ["Mod+z"], "Undo", () => globalActions.undo()),
  editor("redo", ["Mod+Shift+z", "Mod+y"], "Redo", () => globalActions.redo()),
  typing(["Escape"], "Stop editing", (c) => actions.blur(c)),
  typing(["Shift+ArrowUp"], "Select items (at the start or end)", (c) => actions.selectUp(c)),
  typing(["Shift+ArrowDown"], "Select items (at the start or end)", (c) => actions.selectDown(c)),
  editor("select-all", ["Mod+a"], "Select all items (press twice)", (c) => actions.selectAll(c)),
  typing(["Ctrl+n"], "Next item", (c) => actions.nextItem(c)),
  typing(["Ctrl+p"], "Previous item", (c) => actions.previousItem(c)),
  typing(["Ctrl+f"], "Forward a character", (c) => actions.forwardChar(c)),
  typing(["Ctrl+b"], "Back a character", (c) => actions.backwardChar(c)),
  typing(["Ctrl+a"], "Start of the item", (c) => actions.startOfItem(c)),
  typing(["Ctrl+e"], "End of the item", (c) => actions.endOfItem(c)),
  typing(["ArrowUp"], "", (c) => actions.arrowUp(c), true),
  typing(["ArrowDown"], "", (c) => actions.arrowDown(c), true),
  typing(["ArrowLeft"], "", (c) => actions.arrowLeft(c), true),
  typing(["ArrowRight"], "", (c) => actions.arrowRight(c), true),

  selection(undefined, ["Shift+ArrowUp"], () => selectionActions.extend(-1)),
  selection(undefined, ["Shift+ArrowDown"], () => selectionActions.extend(1)),
  selection(undefined, ["Ctrl+n", "ArrowDown"], () => selectionActions.step("next"), "Next item"),
  selection(undefined, ["Ctrl+p", "ArrowUp"], () => selectionActions.step("previous"), "Previous item"),
  notOnBoard(selection(undefined, ["Ctrl+b", "ArrowLeft"], () => selectionActions.step("back"), "Fold, or to the parent")),
  notOnBoard(selection(undefined, ["Ctrl+f", "ArrowRight"], () => selectionActions.step("forward"), "Unfold, or to the first child")),
  notOnBoard(selection(undefined, ["Shift+Tab"], () => selectionActions.tab(-1), "Fold, or to the parent")),
  notOnBoard(selection(undefined, ["Tab"], () => selectionActions.tab(1), "Unfold, or to the first child")),
  onBoard(selection(undefined, ["Ctrl+b", "ArrowLeft"], () => selectionActions.step("back"), "The column on the left")),
  onBoard(selection(undefined, ["Ctrl+f", "ArrowRight"], () => selectionActions.step("forward"), "The column on the right")),
  onBoard(selection(undefined, ["Shift+Tab"], () => selectionActions.tab(-1), "The column on the left")),
  onBoard(selection(undefined, ["Tab"], () => selectionActions.tab(1), "The column on the right")),
  selection(undefined, ["Enter"], () => selectionActions.edit(), "Edit the item"),
  selection(undefined, ["Escape"], () => selectionActions.escape()),
  selection("move-up", ["Alt+Shift+ArrowUp", "Mod+Shift+ArrowUp"], () => selectionActions.moveUp()),
  selection("move-down", ["Alt+Shift+ArrowDown", "Mod+Shift+ArrowDown"], () => selectionActions.moveDown()),
  onBoard(selection("move-left", ["Alt+Shift+ArrowLeft"], () => selectionActions.toColumn(-1))),
  onBoard(selection("move-right", ["Alt+Shift+ArrowRight"], () => selectionActions.toColumn(1))),
  selection("complete", ["Mod+Enter"], () => selectionActions.complete()),
  selection(undefined, ["Backspace", "Delete"], () => selectionActions.removeSeveral()),
  selection("delete-item", ["Mod+Shift+Backspace"], () => selectionActions.remove()),
  selection(undefined, ["Mod+c"], () => selectionActions.copy()),
  selection(undefined, ["Mod+x"], () => selectionActions.cut()),
  selection("select-all", ["Mod+a"], () => selectionActions.selectPage()),
  selection("undo", ["Mod+z"], () => selectionActions.onMarkWithoutItem(() => globalActions.undo())),
  selection("redo", ["Mod+Shift+z", "Mod+y"], () => selectionActions.onMarkWithoutItem(() => globalActions.redo())),
  onMark("fold", ["Ctrl+."]),
  onMark("fold-inside", ["Ctrl+Shift+."]),
  onMark("collapse", ["Mod+ArrowUp"]),
  onMark("expand", ["Mod+ArrowDown"]),
  onMark("zoom-in", ["Ctrl+]"]),
  onMark("zoom-out", ["Ctrl+["]),
  selection("up-to-parent", ["Ctrl+u"], () => selectionActions.toParent()),
  editingMark("toggle-note", ["Shift+Enter"]),
  editingMark("new-first-child", ["Alt+Shift+Enter"]),
  selection("tag", ["Mod+j t"], () => selectionActions.tagMark()),
  selection(undefined, [" "], () => selectionActions.swallow()),

  global("search-all", ["Mod+k"], "Search items and commands", "anywhere", () => globalActions.jump()),
  global("run-command", ["Mod+Shift+k"], "Run a command", "anywhere", () => globalActions.runCommand()),
  global("jump-to-item", ["Mod+j j"], "Jump to an item", "anywhere", () => globalActions.jumpToItem()),
  global("search", ["Mod+f"], "Search", "anywhere", () => globalActions.search()),
  global("search", ["/"], "Search", "outsideFields", () => globalActions.search()),
  global("help", ["Mod+/"], "Show shortcuts", "anywhere", () => globalActions.help()),
  global("help", ["?"], "Show shortcuts", "outsideFields", () => globalActions.help()),
  global("toggle-completed", ["Mod+o"], "Show / hide completed", "anywhere", () => globalActions.toggleCompleted()),
  inOutline(global("toggle-columns", ["Mod+j c"], "Show / hide columns", "anywhere", () => globalActions.toggleColumns())),
  global("toggle-board", ["Mod+j b"], "Show this page as a board", "anywhere", () => toggleBoard()),
  global("toggle-sideways", [], "Show this page as a tree", "anywhere", () => toggleSideways()),
  global("toggle-map", [], "Show this page as a map", "anywhere", () => toggleMap()),
  global("agenda", ["Mod+j g"], "Agenda: overdue, today and the next 7 days", "anywhere", () => openAgenda()),
  global("capture", ["Mod+j n"], "Capture…", "anywhere", () => globalActions.capture()),
  global("go-to-target", ["Mod+j w"], "Go to a capture target…", "anywhere", () => globalActions.goToTarget()),
  global("copy-link", ["Mod+j y"], "Copy link to this page", "outsideFields", () => copyLinkToPage()),
  ...DIGITS.map((digit) =>
    global(`bookmark-${digit}` as CommandName, [`Mod+j ${digit}`], `Open bookmark ${digit}`, "anywhere", () => openBookmark(digit)),
  ),
  global("open-bookmarks", ["Mod+j 0"], "Open Bookmarks", "anywhere", () => openBookmarkList()),
  global("bookmark-page", [], "Bookmark this page", "anywhere", () => bookmarkThisPage()),
  global("edit-checks", [], "Edit checks of this page", "anywhere", () => editChecksOfPage()),
  global("edit-insert-lists", [], "Edit Insert lists of this page", "anywhere", () => editInsertListsOfPage()),
  global("undo", ["Mod+z"], "Undo", "outsideFields", () => globalActions.undo(), true),
  global("redo", ["Mod+Shift+z", "Mod+y"], "Redo", "outsideFields", () => globalActions.redo(), true),
  global(undefined, ["Escape"], "Clear search", "outsideFields", () => globalActions.clearSearch(), true),
  global(undefined, ["Enter"], "Mark the first item, or make one", "onPage", () => globalActions.enterPage({ makesAnItem: true }), true),
  global(undefined, ["ArrowDown"], "Mark the first item", "onPage", () => globalActions.enterPage({ makesAnItem: false }), true),
  global(undefined, ["Ctrl+n", "Ctrl+p", "Ctrl+f", "Ctrl+b", "ArrowUp", "ArrowLeft", "ArrowRight", "Tab", "Shift+Tab"], "Mark the first item", "onPage", () => globalActions.markFirstItem(), true),
  global("zoom-out", ["Ctrl+["], "Zoom out", "outsideFields", () => globalActions.zoomOut()),
  global("show-path", ["Mod+j u"], "Show the path", "anywhere", () => globalActions.showPath()),
  global("select-all", ["Mod+a"], "Select the text shown", "inViewer", () => selectShownText(), true),
];

let bindings: Binding[] = defaultBindings;
let lostKeys: LostKeys[] = [];
let refusedSettings: Refusal[] = [];
let settingsRead = "[]";

export function followShortcutSettings(doc: Doc): void {
  const written = shortcutSettingsIn(doc);
  if (JSON.stringify(written) === settingsRead) return;
  settingsRead = JSON.stringify(written);
  const chosen = chooseShortcuts(written, keysOfUnnamedCommands());
  const applied = applyShortcuts(defaultBindings, chosen.keys, isMac);
  bindings = applied.bindings;
  lostKeys = applied.lost;
  refusedSettings = chosen.refused;
}

function keysOfUnnamedCommands(): string[] {
  return defaultBindings.filter((binding) => !binding.name && binding.context !== "selection").flatMap((binding) => binding.keys);
}

/** The bindings that mean something in the view shown: the outline's structure keys are not offered on a board, nor the board's in the outline. */
function bindingsHere(): Binding[] {
  const place = placeShown();
  return bindings.filter((binding) => binding.where === "any" || binding.where.includes(place));
}

function placeShown(): Place {
  return treeWithColumnsShown() ? "columns" : shownView();
}

/**
 * "Mod" is Ctrl or ⌘ alike; "Ctrl" bindings are for the Ctrl key itself, as
 * Emacs habits expect. On a Mac the Ctrl key is free, so its bindings come
 * first. Elsewhere Ctrl is Mod, and a Ctrl binding only gets the keys no Mod
 * binding wants, so Ctrl-F stays search and Ctrl-B bold.
 */
export function bindingFor<C extends Binding["context"]>(event: KeyboardEvent, context: C, on: Platform = platform): BindingIn<C> | null {
  const keys = keyString(event);
  if (!pressesCtrlItself(event)) return bindingForKeys(keys, context);
  const ctrlKeys = keys.replace(/^Mod\+/, "Ctrl+");
  if (on === "mac") return bindingForKeys(ctrlKeys, context) ?? bindingForKeys(keys, context);
  return isShadowed(ctrlKeys, on) ? bindingForKeys(keys, context) : (bindingForKeys(keys, context) ?? bindingForKeys(ctrlKeys, context));
}

function pressesCtrlItself(event: KeyboardEvent): boolean {
  return event.ctrlKey && !event.metaKey;
}

function isShadowed(keys: string, on: Platform = platform): boolean {
  if (on === "mac" || !keys.startsWith("Ctrl+")) return false;
  const asMod = keys.replace(/^Ctrl\+/, "Mod+");
  return bindings.some((binding) => binding.keys.includes(asMod));
}

export function bindingForKeys<C extends Binding["context"]>(keys: string, context: C): BindingIn<C> | null {
  const found = bindingsHere().find((binding) => binding.context === context && binding.keys.includes(keys));
  return (found as BindingIn<C> | undefined) ?? null;
}

export function keyString(event: KeyboardEvent): string {
  const key = baseKey(event);
  const isSymbol = key.length === 1 && !/[a-z0-9]/.test(key);
  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) parts.push("Mod");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey && (!isSymbol || event.code === "Period")) parts.push("Shift");
  parts.push(key);
  return parts.join("+");
}

/**
 * Letters follow the layout (Ctrl+Z is Z on QWERTZ too). Only when the key
 * does not produce a Latin letter, as on Cyrillic layouts or with Option on
 * a Mac, does the physical key position decide. Brackets fall back to their
 * position because many layouts put them behind AltGr. The period key stays
 * "." with Shift held, so Ctrl-Shift-. reads the same on every layout.
 */
function baseKey(event: KeyboardEvent): string {
  const typed = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (/^[a-z]$/.test(typed)) return typed;
  if (event.code.startsWith("Key")) return event.code.slice(3).toLowerCase();
  if (["[", "]", "/", "?"].includes(typed)) return typed;
  if (event.code === "BracketLeft") return "[";
  if (event.code === "BracketRight") return "]";
  if (event.code === "Period") return ".";
  return event.key;
}

// ---- the prefix: ⌘J or Ctrl-J, then a key, as C-x in Emacs ----------------------------

export function isPrefix(event: KeyboardEvent): boolean {
  return keyString(event) === PREFIX;
}

export function isModifierAlone(event: KeyboardEvent): boolean {
  return ["Shift", "Control", "Meta", "Alt", "AltGraph", "CapsLock"].includes(event.key);
}

/** The keys pressed so far, with the key just pressed added; holding ⌘ or Ctrl for it means the same, as C-x C-s does. */
export function extendSequence(sofar: string, event: KeyboardEvent): string {
  return `${sofar} ${keyString(event).replace(/^Mod\+/, "")}`;
}

export function sequenceContinues(sofar: string): boolean {
  return bindingsHere().some((binding) => binding.keys.some((keys) => keys.startsWith(`${sofar} `)));
}

/** What can follow the keys pressed so far, for the panel shown while it waits. */
export function keysAfter(sofar: string): { key: string; label: string; needsItem: boolean }[] {
  return bindingsHere()
    .filter((binding) => binding.context !== "selection")
    .flatMap((binding) =>
    binding.keys
      .filter((keys) => keys.startsWith(`${sofar} `))
      .map((keys) => ({ key: pretty(keys.slice(sofar.length + 1)), label: binding.label, needsItem: binding.context === "editor" })),
  );
}

export function prettySequence(keys: string): string {
  return pretty(keys);
}

function pretty(keys: string): string {
  return keys.split(" ").map(prettyChord).join(" ");
}

function prettyChord(keys: string): string {
  return keys
    .split("+")
    .map((part) => {
      const label =
        {
          Mod: isMac ? "⌘" : "Ctrl",
          Ctrl: isMac ? "⌃" : "Ctrl",
          Alt: isMac ? "⌥" : "Alt",
          Shift: "⇧",
          ArrowUp: "↑",
          ArrowDown: "↓",
          ArrowLeft: "←",
          ArrowRight: "→",
          Backspace: isMac ? "⌫" : "Backspace",
          Enter: "Enter",
          Escape: "Esc",
        }[part] ?? (part.length === 1 ? part.toUpperCase() : part);
      return `<kbd>${escape(label)}</kbd>`;
    })
    .join("");
}

export interface Command {
  label: string;
  shortcut: string;
  run: () => void;
}

/** What the palette can run: shortcuts that act on their own, with the item being edited if there is one. */
export function keyCommands(editing: EditorContext | null): Command[] {
  const commands = new Map<string, Command>();
  for (const binding of bindingsHere()) {
    if (binding.hidden || !binding.label || commands.has(binding.label)) continue;
    const shortcut = shortcutFor(binding.label);
    if (binding.context === "global") commands.set(binding.label, { label: binding.label, shortcut, run: () => binding.run() });
    else if (binding.context === "editor" && binding.isCommand && editing) {
      commands.set(binding.label, { label: binding.label, shortcut, run: () => binding.run(editing) });
    }
  }
  return [...commands.values()];
}

const SLASH_ORDER: CommandName[] = ["date", "tag", "property", "kind", "link", "mirror", "attach", "bold", "italic", "code", "code-block", "code-language", "code-to-children", "quote"];

/** The commands of the item being edited, the ones typed with a slash first. `context` is read when one runs, as the caret has moved by then. */
export function editorCommands(context: () => EditorContext): Command[] {
  const bindings = bindingsHere().filter((binding): binding is BindingIn<"editor"> => binding.context === "editor" && binding.isCommand && !binding.hidden && Boolean(binding.label));
  const rank = (binding: BindingIn<"editor">) => {
    const place = SLASH_ORDER.indexOf(binding.name as CommandName);
    return place === -1 ? SLASH_ORDER.length : place;
  };
  const labels = new Set<string>();
  return bindings
    .filter((binding) => !labels.has(binding.label) && labels.add(binding.label))
    .sort((a, b) => rank(a) - rank(b))
    .map((binding) => ({ label: binding.label, shortcut: shortcutFor(binding.label), run: () => binding.run(context()) }));
}

function shortcutFor(label: string): string {
  const typed = bindingsHere().find((binding) => binding.label === label && binding.typed)?.typed;
  if (typed) return `or type <kbd>${escape(typed)}</kbd>`;
  const keys = bindingsHere().filter((binding) => binding.label === label).flatMap((binding) => usableKeys(binding));
  return keys.length ? pretty(keys[0]) : "";
}

function usableKeys(binding: Binding): string[] {
  return binding.keys.filter((keys) => !isShadowed(keys));
}

export function describeKeys(): string {
  return describeCommands() + describeRefusals() + `<p class="help-how">Set your own under Settings → Shortcuts: an item named after a command, with its keys in the key column, e.g. <code>tag</code> with <code>Mod+j g</code>; several keys separated by commas, <code>none</code> to unbind. An item with the property <code>shortcuts: on</code> still works anywhere: one property per command.</p>`;
}

function describeCommands(): string {
  const shown = new Map<string, { name?: CommandName; keys: string[] }>();
  for (const binding of bindingsHere().filter((binding) => !binding.hidden && binding.label && (binding.name || usableKeys(binding).length))) {
    const row = shown.get(binding.label) ?? { name: binding.name, keys: [] };
    row.name ??= binding.name;
    row.keys.push(...usableKeys(binding).filter((keys) => !row.keys.includes(keys)));
    shown.set(binding.label, row);
  }
  return [...shown].map(([label, { name, keys }]) => `<div class="help-label">${escape(label)}${name ? nameAndLostKeys(name) : ""}</div><div class="help-keys">${keysShown(keys)}</div>`).join("");
}

function nameAndLostKeys(name: CommandName): string {
  const lost = lostKeys.filter((each) => each.name === name).map((each) => `<div class="help-note">${pretty(each.keys)} now runs <code>${each.to}</code></div>`);
  return ` <code class="help-name">${name}</code>${lost.join("")}`;
}

function keysShown(keys: string[]): string {
  if (keys.length === 0) return `<span class="help-or">none</span>`;
  return keys.slice(0, 2).map(pretty).join(`<span class="help-or">or</span>`);
}

function describeRefusals(): string {
  if (refusedSettings.length === 0) return "";
  const rows = refusedSettings.map(({ name, keys, reason }) => `<li><code>${escape(name)}: ${escape(keys)}</code> ${escape(reason)}</li>`);
  return `<div class="help-refused"><h3>Not used from your shortcuts</h3><ul>${rows.join("")}</ul></div>`;
}

const STARTS_EDITING: CommandName[] = ["toggle-note", "new-first-child", "link", "mirror", "insert-from-list", "date"];

/** A sequence finished while an item is marked: its own selection binding, or the item command run on the mark. */
export function runSequenceOnMark(keys: string): boolean {
  const forMark = bindingForKeys(keys, "selection");
  if (forMark && forMark.run() !== false) return true;
  const forItem = bindingForKeys(keys, "editor");
  if (!forItem) return false;
  const run = (c: EditorContext) => forItem.run(c);
  const ran = forItem.name && STARTS_EDITING.includes(forItem.name) ? selectionActions.editMarkWith(run) : selectionActions.onMark(run);
  return ran !== false;
}
