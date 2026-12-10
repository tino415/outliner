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
import { Doc, ItemId } from "./model";
import { treeWithColumnsShown } from "./render";
import { walkBackFromText, walkFromText } from "./columns";
import { CommandName, LostKeys, PREFIX, Refusal, applyShortcuts, chooseShortcuts, shortcutSettingsIn } from "./shortcuts";

/** Where a global shortcut applies, judged by what has focus. */
export type Reach = "anywhere" | "outsideFields" | "onPage" | "inViewer";

interface Shortcut {
  name?: CommandName;
  keys: string[];
  label: string;
  hint?: string;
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
  /** Run from the palette with an item marked, which the palette's own focus unmarks before it runs. */
  runOnMarked?: (marked: ItemId) => void;
}

type Binding = EditorBinding | SelectionBinding | GlobalBinding;
type BindingIn<C extends Binding["context"]> = Extract<Binding, { context: C }>;

const editor = (name: CommandName, keys: string[], run: EditorBinding["run"]): EditorBinding => ({
  context: "editor",
  name,
  keys,
  label: name,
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

const global = (name: CommandName, keys: string[], reach: Reach, run: GlobalBinding["run"], hidden = false): GlobalBinding => ({
  context: "global",
  name,
  keys,
  label: name,
  reach,
  run,
  hidden,
  where: "any",
});

/** A key on the page itself, outside any item: not a command of its own. */
const pageKey = (keys: string[], label: string, reach: Reach, run: GlobalBinding["run"]): GlobalBinding => ({
  context: "global",
  keys,
  label,
  reach,
  run,
  hidden: true,
  where: "any",
});

/** Words after a command's name, shown in Keyboard shortcuts only. */
const withHint = <B extends Binding>(hint: string, binding: B): B => ({ ...binding, hint });

const COPY_LINK_HINT = "to the item, or to the page outside one";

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
  editor("Add or leave a note", ["Shift+Enter"], (c) => actions.toggleNote(c)),
  editor("New first child", ["Alt+Shift+Enter"], (c) => actions.newFirstChild(c)),
  editor("Complete / uncomplete", ["Mod+Enter"], (c) => actions.complete(c)),
  editor("Move up", ["Alt+Shift+ArrowUp", "Mod+Shift+ArrowUp"], (c) => actions.moveUp(c)),
  editor("Move down", ["Alt+Shift+ArrowDown", "Mod+Shift+ArrowDown"], (c) => actions.moveDown(c)),
  onBoard(editor("To the column on the left", ["Alt+Shift+ArrowLeft"], (c) => actions.toColumn(c, -1))),
  onBoard(editor("To the column on the right", ["Alt+Shift+ArrowRight"], (c) => actions.toColumn(c, 1))),
  editor("Fold / unfold", ["Ctrl+."], (c) => actions.toggleFold(c)),
  editor("Collapse / expand everything inside", ["Ctrl+Shift+."], (c) => actions.toggleInside(c)),
  editor("Collapse everything inside", [], (c) => actions.collapseInside(c)),
  editor("Expand everything inside", [], (c) => actions.expandInside(c)),
  editor("Collapse", ["Mod+ArrowUp"], (c) => actions.collapse(c)),
  editor("Expand", ["Mod+ArrowDown"], (c) => actions.expand(c)),
  editor("Up to the parent item", ["Ctrl+u"], (c) => actions.upToParent(c)),
  editor("Zoom in", ["Ctrl+]"], (c) => actions.zoomIn(c)),
  editor("Zoom out", ["Ctrl+["], (c) => actions.zoomOut(c)),
  editor("Delete item", ["Mod+Shift+Backspace"], (c) => actions.deleteItem(c)),
  editor("Duplicate item", ["Mod+j d", "Mod+Shift+d"], (c) => actions.duplicate(c)),
  editor("Move item to…", ["Mod+j m"], (c) => actions.moveToPicker(c)),
  onBoard(editor("Send to column…", ["Mod+j o"], (c) => actions.sendToColumnPicker(c))),
  editor("Bold", ["Mod+b"], (c) => actions.bold(c)),
  editor("Italic", ["Mod+i"], (c) => actions.italic(c)),
  editor("Code", ["Mod+e"], (c) => actions.code(c)),
  editor("Code block", ["Mod+Shift+e"], (c) => actions.codeBlock(c)),
  editor("Code language", [], (c) => actions.codeLanguage(c)),
  editor("Move code blocks to children", [], (c) => actions.codeToChildren(c)),
  editor("Quote", [], (c) => actions.quote(c)),
  editor("Add a tag", ["Mod+j t"], (c) => actions.addTag(c)),
  editor("Set a property…", ["Mod+j p"], (c) => actions.setProperty(c)),
  withHint("Question:, Needs you: …", editor("Set the kind…", ["Mod+j k"], (c) => actions.setKind(c))),
  editor("Link to an item", ["Mod+j l"], (c) => actions.insertReference(c)),
  editor("Mirror here", ["Mod+j r"], (c) => actions.mirrorHere(c)),
  editor("Insert from a list…", ["Mod+j i i"], (c) => actions.insertFromList(c)),
  { ...editor("Insert a date…", ["Mod+j i d"], (c) => actions.insertDate(c)), typed: "!!" },
  editor("Attach a file…", ["Mod+j a"], (c) => actions.attachFile(c)),
  editor("Encrypt…", ["Mod+j x"], (c) => actions.makePrivate(c)),
  withHint(COPY_LINK_HINT, editor("Copy link", ["Mod+j y"], (c) => copyLink(c.id))),
  editor("Undo", ["Mod+z"], () => globalActions.undo()),
  editor("Redo", ["Mod+Shift+z", "Mod+y"], () => globalActions.redo()),
  typing(["Escape"], "Stop editing", (c) => actions.blur(c)),
  typing(["Shift+ArrowUp"], "Select items (at the start or end)", (c) => actions.selectUp(c)),
  typing(["Shift+ArrowDown"], "Select items (at the start or end)", (c) => actions.selectDown(c)),
  withHint("press twice", editor("Select all items", ["Mod+a"], (c) => actions.selectAll(c))),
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
  selection("Move up", ["Alt+Shift+ArrowUp", "Mod+Shift+ArrowUp"], () => selectionActions.moveUp()),
  selection("Move down", ["Alt+Shift+ArrowDown", "Mod+Shift+ArrowDown"], () => selectionActions.moveDown()),
  onBoard(selection("To the column on the left", ["Alt+Shift+ArrowLeft"], () => selectionActions.toColumn(-1))),
  onBoard(selection("To the column on the right", ["Alt+Shift+ArrowRight"], () => selectionActions.toColumn(1))),
  selection("Complete / uncomplete", ["Mod+Enter"], () => selectionActions.complete()),
  selection(undefined, ["Backspace", "Delete"], () => selectionActions.removeSeveral()),
  selection("Delete item", ["Mod+Shift+Backspace"], () => selectionActions.remove()),
  selection(undefined, ["Mod+c"], () => selectionActions.copy()),
  selection(undefined, ["Mod+x"], () => selectionActions.cut()),
  selection("Select all items", ["Mod+a"], () => selectionActions.selectPage()),
  selection("Undo", ["Mod+z"], () => selectionActions.onMarkWithoutItem(() => globalActions.undo())),
  selection("Redo", ["Mod+Shift+z", "Mod+y"], () => selectionActions.onMarkWithoutItem(() => globalActions.redo())),
  onMark("Fold / unfold", ["Ctrl+."]),
  onMark("Collapse / expand everything inside", ["Ctrl+Shift+."]),
  onMark("Collapse", ["Mod+ArrowUp"]),
  onMark("Expand", ["Mod+ArrowDown"]),
  onMark("Zoom in", ["Ctrl+]"]),
  onMark("Zoom out", ["Ctrl+["]),
  selection("Up to the parent item", ["Ctrl+u"], () => selectionActions.toParent()),
  editingMark("Add or leave a note", ["Shift+Enter"]),
  editingMark("New first child", ["Alt+Shift+Enter"]),
  selection("Add a tag", ["Mod+j t"], () => selectionActions.tagMark()),
  selection(undefined, [" "], () => selectionActions.swallow()),

  global("Search items and commands", ["Mod+k"], "anywhere", () => globalActions.jump()),
  global("Run a command", ["Mod+Shift+k"], "anywhere", () => globalActions.runCommand()),
  global("Jump to an item", ["Mod+j j"], "anywhere", () => globalActions.jumpToItem()),
  global("Search", ["Mod+f"], "anywhere", () => globalActions.search()),
  global("Search", ["/"], "outsideFields", () => globalActions.search()),
  global("Show shortcuts", ["Mod+/"], "anywhere", () => globalActions.help()),
  global("Show shortcuts", ["?"], "outsideFields", () => globalActions.help()),
  global("Show / hide completed", ["Mod+o"], "anywhere", () => globalActions.toggleCompleted()),
  inOutline(global("Show / hide columns", ["Mod+j c"], "anywhere", () => globalActions.toggleColumns())),
  global("Show this page as a board", ["Mod+j b"], "anywhere", () => toggleBoard()),
  global("Show this page as a tree", [], "anywhere", () => toggleSideways()),
  global("Show this page as a map", [], "anywhere", () => toggleMap()),
  withHint("overdue, today and the next 7 days", global("Agenda", ["Mod+j g"], "anywhere", () => openAgenda())),
  global("Capture…", ["Mod+j n"], "anywhere", () => globalActions.capture()),
  global("Go to a capture target…", ["Mod+j w"], "anywhere", () => globalActions.goToTarget()),
  { ...withHint(COPY_LINK_HINT, global("Copy link", ["Mod+j y"], "outsideFields", () => copyLinkToPage())), runOnMarked: (marked) => copyLink(marked) },
  ...DIGITS.map((digit) => global(`Open bookmark ${digit}` as CommandName, [`Mod+j ${digit}`], "anywhere", () => openBookmark(digit))),
  global("Open Bookmarks", ["Mod+j 0"], "anywhere", () => openBookmarkList()),
  global("Bookmark this page", [], "anywhere", () => bookmarkThisPage()),
  global("Edit checks of this page", [], "anywhere", () => editChecksOfPage()),
  global("Edit Insert lists of this page", [], "anywhere", () => editInsertListsOfPage()),
  global("Undo", ["Mod+z"], "outsideFields", () => globalActions.undo(), true),
  global("Redo", ["Mod+Shift+z", "Mod+y"], "outsideFields", () => globalActions.redo(), true),
  pageKey(["Escape"], "Clear search", "outsideFields", () => globalActions.clearSearch()),
  pageKey(["Enter"], "Mark the first item, or make one", "onPage", () => globalActions.enterPage({ makesAnItem: true })),
  pageKey(["ArrowDown"], "Mark the first item", "onPage", () => globalActions.enterPage({ makesAnItem: false })),
  pageKey(["Ctrl+n", "Ctrl+p", "Ctrl+f", "Ctrl+b", "ArrowUp", "ArrowLeft", "ArrowRight", "Tab", "Shift+Tab"], "Mark the first item", "onPage", () => globalActions.markFirstItem()),
  global("Zoom out", ["Ctrl+["], "outsideFields", () => globalActions.zoomOut()),
  global("Show the path", ["Mod+j u"], "anywhere", () => globalActions.showPath()),
  global("Select all items", ["Mod+a"], "inViewer", () => selectShownText(), true),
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
  const listed = new Map<string, { key: string; label: string; needsItem: boolean }>();
  for (const binding of bindingsHere().filter((binding) => binding.context !== "selection")) {
    for (const keys of binding.keys.filter((keys) => keys.startsWith(`${sofar} `))) {
      const entry = { key: pretty(keys.slice(sofar.length + 1)), label: binding.label, needsItem: binding.context === "editor" };
      const sameCommand = listed.get(`${entry.key} ${entry.label}`);
      listed.set(`${entry.key} ${entry.label}`, sameCommand ? { ...entry, needsItem: sameCommand.needsItem && entry.needsItem } : entry);
    }
  }
  return [...listed.values()];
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
  /** What the command acts on, shown where an item shows its path. */
  detail?: string;
  run: () => void;
}

const ACTS_ON_SEVERAL: CommandName[] = ["Complete / uncomplete", "Move up", "Move down", "Delete item", "Select all items"];
const COUNTS_WHAT_IT_CHANGES: CommandName[] = ACTS_ON_SEVERAL.filter((name) => name !== "Select all items");
const WRAPS_TEXT_AT_THE_CARET: CommandName[] = ["Bold", "Italic", "Code", "Code block"];

/** What the palette can run: shortcuts that act on their own, and the item commands that act on the item being edited, the marked item or the `selected` items. */
export function keyCommands(editing: EditorContext | null, marked: ItemId | null = null, selected = 0): Command[] {
  const commands = new Map<string, Command>();
  for (const binding of bindingsHere()) {
    if (binding.hidden || !binding.label || commands.has(binding.label)) continue;
    const shortcut = shortcutFor(binding.label);
    if (binding.context === "global") commands.set(binding.label, { label: binding.label, shortcut, run: () => (marked && binding.runOnMarked ? binding.runOnMarked(marked) : binding.run()) });
    else if (binding.context === "editor" && binding.isCommand) {
      const command = itemCommand(binding, editing, marked, selected);
      if (command) commands.set(binding.label, { label: binding.label, shortcut, ...command });
    }
  }
  return [...commands.values()];
}

function itemCommand(binding: BindingIn<"editor">, editing: EditorContext | null, marked: ItemId | null, selected: number): Pick<Command, "run" | "detail"> | null {
  const name = binding.name;
  if (editing) return { run: () => binding.run(editing) };
  if (marked) return name && WRAPS_TEXT_AT_THE_CARET.includes(name) ? null : { run: () => void runOnMark(selectionBindingNamed(name), binding) };
  if (selected === 0 || !name || !ACTS_ON_SEVERAL.includes(name)) return null;
  const forSeveral = selectionBindingNamed(name);
  if (!forSeveral) return null;
  return { run: () => void forSeveral.run(), detail: COUNTS_WHAT_IT_CHANGES.includes(name) ? selectedItems(selected) : undefined };
}

function selectionBindingNamed(name: CommandName | undefined): BindingIn<"selection"> | null {
  if (!name) return null;
  return bindingsHere().find((binding): binding is BindingIn<"selection"> => binding.context === "selection" && binding.name === name) ?? null;
}

const selectedItems = (count: number) => `${count} selected ${count === 1 ? "item" : "items"}`;

const SLASH_ORDER: CommandName[] = [
  "Insert a date…",
  "Add a tag",
  "Set a property…",
  "Set the kind…",
  "Link to an item",
  "Mirror here",
  "Attach a file…",
  "Bold",
  "Italic",
  "Code",
  "Code block",
  "Code language",
  "Move code blocks to children",
  "Quote",
];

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
  return describeCommands() + describeRefusals() + `<p class="help-how">Set your own under Settings → Shortcuts: an item named as a command is here, with its keys in the key column, e.g. <code>Add a tag</code> with <code>Mod+j g</code>; several keys separated by commas, <code>none</code> to unbind. An item with the property <code>shortcuts: on</code> still works anywhere: one property per command.</p>`;
}

function describeCommands(): string {
  const shown = new Map<string, { name?: CommandName; hint?: string; keys: string[] }>();
  for (const binding of bindingsHere().filter((binding) => !binding.hidden && binding.label && (binding.name || usableKeys(binding).length))) {
    const row = shown.get(binding.label) ?? { keys: [] };
    row.name ??= binding.name;
    row.hint ??= binding.hint;
    row.keys.push(...usableKeys(binding).filter((keys) => !row.keys.includes(keys)));
    shown.set(binding.label, row);
  }
  return [...shown]
    .map(([label, { name, hint, keys }]) => `<div class="help-label">${escape(label)}${hintShown(hint)}${name ? lostKeysShown(name) : ""}</div><div class="help-keys">${keysShown(keys)}</div>`)
    .join("");
}

function hintShown(hint: string | undefined): string {
  return hint ? ` <span class="help-hint">${escape(hint)}</span>` : "";
}

function lostKeysShown(name: CommandName): string {
  return lostKeys
    .filter((each) => each.name === name)
    .map((each) => `<div class="help-note">${pretty(each.keys)} now runs ${escape(each.to)}</div>`)
    .join("");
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

const STARTS_EDITING: CommandName[] = ["Add or leave a note", "New first child", "Link to an item", "Mirror here", "Insert from a list…", "Insert a date…"];

/** A sequence finished while an item is marked: its own selection binding, or the item command run on the mark. */
export function runSequenceOnMark(keys: string): boolean {
  return runOnMark(bindingForKeys(keys, "selection"), bindingForKeys(keys, "editor"));
}

function runOnMark(forMark: BindingIn<"selection"> | null, forItem: BindingIn<"editor"> | null): boolean {
  if (forMark && forMark.run() !== false) return true;
  if (!forItem) return false;
  const run = (c: EditorContext) => forItem.run(c);
  const ran = forItem.name && STARTS_EDITING.includes(forItem.name) ? selectionActions.editMarkWith(run) : selectionActions.onMark(run);
  return ran !== false;
}
