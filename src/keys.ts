import { EditorContext, actions, editInsertListsOfPage } from "./editing";
import { selectionActions } from "./selection";
import { globalActions } from "./chrome";
import { escape } from "./inline";
import { Platform, isMac, platform } from "./platform";
import { View, editChecksOfPage, shownView, toggleBoard } from "./board";
import { toggleSideways } from "./sideways";
import { toggleMap } from "./mapView";
import { toggleRead } from "./readView";
import { copyLink, copyLinkToPage } from "./links";
import { logNoteOn, logNoteOnPage } from "./logNote";
import { bookmarkThisPage, openBookmark, openBookmarkList } from "./bookmarking";
import { selectShownText } from "./attachments";
import { annotateSelection } from "./annotating";
import { canReadAloud, stopReading } from "./readAloud";
import { Doc, ItemId } from "./model";
import { treeWithColumnsShown } from "./render";
import { walkBackFromText, walkFromText } from "./columns";
import { CommandName } from "./shortcuts";
import { KEYS_BY_POSITION, KeyTree, Keys, NAMED_KEYS, keysOn, readKeyTree } from "./keyTree";

/** Where a global shortcut applies, judged by what has focus. */
export type Reach = "anywhere" | "outsideFields" | "onPage" | "inViewer";

interface Shortcut {
  name?: CommandName;
  /** Keys no row under Settings / Shortcuts sets: the ones without Ctrl or Cmd, and the ones the app keeps. A named binding also runs on every key its command is set on. */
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

/** A command with no name of its own, so no row sets its keys. */
const fixed = (keys: string[], label: string, run: EditorBinding["run"]): EditorBinding => ({
  context: "editor",
  keys,
  label,
  run,
  isCommand: true,
  where: "any",
});

/** Keys that type or move the caret: in the shortcut list, but not in the palette. */
const typing = (keys: string[], label: string, run: EditorBinding["run"], hidden = false): EditorBinding => ({
  context: "editor",
  keys,
  label,
  run,
  hidden,
  isCommand: false,
  where: "any",
});

const caretMove = (name: CommandName, run: EditorBinding["run"]): EditorBinding => ({ ...typing([], name, run), name });

/** A named selection key runs on every key its command is set on. */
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
const onMark = (name: CommandName, keys: string[] = []): SelectionBinding => selection(name, keys, () => selectionActions.onMark(editorRun(name)));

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
const LOG_NOTE_HINT = "on the item, or on the page outside one";

/** Where a binding applies: a view of the page, or the page's tree with its property columns shown. */
type Place = View | "columns";

const whereRowsNest = <B extends Binding>(binding: B): B => ({ ...binding, where: ["tree", "columns", "sideways", "map", "read"] });
const whereTabIndents = <B extends Binding>(binding: B): B => ({ ...binding, where: ["tree", "sideways", "map", "read"] });
const inOutline = <B extends Binding>(binding: B): B => ({ ...binding, where: ["tree", "columns"] });
const inColumns = <B extends Binding>(binding: B): B => ({ ...binding, where: ["columns"] });
const onBoard = <B extends Binding>(binding: B): B => ({ ...binding, where: ["board"] });
const notOnBoard = <B extends Binding>(binding: B): B => ({ ...binding, where: ["tree", "columns", "sideways", "map", "read"] });

const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/** What each command does; which keys run it is in the rows of Settings / Shortcuts, the defaults in src/keyTree.ts. */
const BINDINGS: Binding[] = [
  typing(["Enter"], "New item, or split at the caret", (c) => actions.enter(c)),
  whereTabIndents(editor("Indent", ["Tab"], (c) => actions.indent(c))),
  whereTabIndents(editor("Outdent", ["Shift+Tab"], (c) => actions.outdent(c))),
  inColumns(fixed(["Tab"], "Next cell", (c) => (c.inNote ? actions.indent(c) : walkFromText(c)))),
  inColumns(fixed(["Shift+Tab"], "Previous cell", (c) => (c.inNote ? actions.outdent(c) : walkBackFromText(c)))),
  whereRowsNest(editor("Indent", [], (c) => actions.indent(c))),
  whereRowsNest(editor("Outdent", [], (c) => actions.outdent(c))),
  onBoard(fixed(["Tab"], "To the column on the right", (c) => actions.toColumn(c, 1))),
  onBoard(fixed(["Shift+Tab"], "To the column on the left", (c) => actions.toColumn(c, -1))),
  typing(["Backspace"], "At the start: join with the item above", (c) => actions.backspace(c)),
  typing(["Delete"], "At the end: pull the next item up", (c) => actions.deleteForward(c), true),
  editor("Add or leave a note", ["Shift+Enter"], (c) => actions.toggleNote(c)),
  editor("New first child", ["Alt+Shift+Enter"], (c) => actions.newFirstChild(c)),
  editor("Complete / uncomplete", [], (c) => actions.complete(c)),
  editor("Move up", ["Alt+Shift+ArrowUp"], (c) => actions.moveUp(c)),
  editor("Move down", ["Alt+Shift+ArrowDown"], (c) => actions.moveDown(c)),
  onBoard(editor("To the column on the left", ["Alt+Shift+ArrowLeft"], (c) => actions.toColumn(c, -1))),
  onBoard(editor("To the column on the right", ["Alt+Shift+ArrowRight"], (c) => actions.toColumn(c, 1))),
  editor("Fold / unfold", [], (c) => actions.toggleFold(c)),
  editor("Collapse / expand everything inside", [], (c) => actions.toggleInside(c)),
  editor("Collapse everything inside", [], (c) => actions.collapseInside(c)),
  editor("Expand everything inside", [], (c) => actions.expandInside(c)),
  editor("Collapse", [], (c) => actions.collapse(c)),
  editor("Expand", [], (c) => actions.expand(c)),
  editor("Up to the parent item", [], (c) => actions.upToParent(c)),
  editor("Zoom in", [], (c) => actions.zoomIn(c)),
  editor("Zoom out", [], (c) => actions.zoomOut(c)),
  editor("Zoom to the next sibling", [], () => globalActions.zoomToSibling(1)),
  editor("Zoom to the previous sibling", [], () => globalActions.zoomToSibling(-1)),
  editor("Delete item", [], (c) => actions.deleteItem(c)),
  editor("Duplicate item", [], (c) => actions.duplicate(c)),
  editor("Move item to…", [], (c) => actions.moveToPicker(c)),
  onBoard(editor("Send to column…", [], (c) => actions.sendToColumnPicker(c))),
  editor("Bold", [], (c) => actions.bold(c)),
  editor("Italic", [], (c) => actions.italic(c)),
  editor("Code", [], (c) => actions.code(c)),
  editor("Code block", [], (c) => actions.codeBlock(c)),
  editor("Code language", [], (c) => actions.codeLanguage(c)),
  editor("Move code blocks to children", [], (c) => actions.codeToChildren(c)),
  editor("Quote", [], (c) => actions.quote(c)),
  editor("Query", [], (c) => actions.query(c)),
  editor("Add a tag", [], (c) => actions.addTag(c)),
  editor("Set a property…", [], (c) => actions.setProperty(c)),
  withHint("Question:, Needs you: …", editor("Set the kind…", [], (c) => actions.setKind(c))),
  withHint(LOG_NOTE_HINT, editor("Log a note…", [], (c) => logNoteOn(c.id))),
  editor("Link to an item", [], (c) => actions.insertReference(c)),
  editor("Mirror here", [], (c) => actions.mirrorHere(c)),
  editor("Insert from a list…", [], (c) => actions.insertFromList(c)),
  { ...editor("Insert a date…", [], (c) => actions.insertDate(c)), typed: "!!" },
  editor("Attach a file…", [], (c) => actions.attachFile(c)),
  editor("Encrypt…", [], (c) => actions.makePrivate(c)),
  withHint(COPY_LINK_HINT, editor("Copy link", [], (c) => copyLink(c.id))),
  { ...editor("Read aloud", [], (c) => globalActions.readAloud(c.id)), hidden: !canReadAloud() },
  editor("Undo", [], () => globalActions.undo()),
  editor("Redo", [], () => globalActions.redo()),
  typing(["Escape"], "Stop editing", (c) => actions.blur(c)),
  typing(["Shift+ArrowUp"], "Select items (at the start or end)", (c) => actions.selectUp(c)),
  typing(["Shift+ArrowDown"], "Select items (at the start or end)", (c) => actions.selectDown(c)),
  withHint("press twice", editor("Select all items", [], (c) => actions.selectAll(c))),
  editor("Start / stop selecting", [], (c) => actions.selectFromHere(c)),
  caretMove("Next item", (c) => actions.nextItem(c)),
  caretMove("Previous item", (c) => actions.previousItem(c)),
  caretMove("Forward a character", (c) => actions.forwardChar(c)),
  caretMove("Back a character", (c) => actions.backwardChar(c)),
  caretMove("Start of the item", (c) => actions.startOfItem(c)),
  caretMove("End of the item", (c) => actions.endOfItem(c)),
  typing(["ArrowUp"], "", (c) => actions.arrowUp(c), true),
  typing(["ArrowDown"], "", (c) => actions.arrowDown(c), true),
  typing(["ArrowLeft"], "", (c) => actions.arrowLeft(c), true),
  typing(["ArrowRight"], "", (c) => actions.arrowRight(c), true),

  selection(undefined, ["Shift+ArrowUp"], () => selectionActions.extend(-1)),
  selection(undefined, ["Shift+ArrowDown"], () => selectionActions.extend(1)),
  selection("Next item", ["ArrowDown"], () => selectionActions.step("next"), "Next item"),
  selection("Previous item", ["ArrowUp"], () => selectionActions.step("previous"), "Previous item"),
  notOnBoard(selection("Back a character", ["ArrowLeft"], () => selectionActions.step("back"), "Fold, or to the parent")),
  notOnBoard(selection("Forward a character", ["ArrowRight"], () => selectionActions.step("forward"), "Unfold, or to the first child")),
  notOnBoard(selection(undefined, ["Shift+Tab"], () => selectionActions.tab(-1), "Fold, or to the parent")),
  notOnBoard(selection(undefined, ["Tab"], () => selectionActions.tab(1), "Unfold, or to the first child")),
  onBoard(selection("Back a character", ["ArrowLeft"], () => selectionActions.step("back"), "The column on the left")),
  onBoard(selection("Forward a character", ["ArrowRight"], () => selectionActions.step("forward"), "The column on the right")),
  onBoard(selection(undefined, ["Shift+Tab"], () => selectionActions.tab(-1), "The column on the left")),
  onBoard(selection(undefined, ["Tab"], () => selectionActions.tab(1), "The column on the right")),
  selection(undefined, ["Enter"], () => selectionActions.edit(), "Edit the item"),
  selection(undefined, ["Escape"], () => selectionActions.escape()),
  selection("Move up", ["Alt+Shift+ArrowUp"], () => selectionActions.moveUp()),
  selection("Move down", ["Alt+Shift+ArrowDown"], () => selectionActions.moveDown()),
  onBoard(selection("To the column on the left", ["Alt+Shift+ArrowLeft"], () => selectionActions.toColumn(-1))),
  onBoard(selection("To the column on the right", ["Alt+Shift+ArrowRight"], () => selectionActions.toColumn(1))),
  selection("Complete / uncomplete", [], () => selectionActions.complete()),
  selection(undefined, ["Backspace", "Delete"], () => selectionActions.removeSeveral()),
  selection("Delete item", [], () => selectionActions.remove()),
  selection(undefined, ["Ctrl+c", "Cmd+c"], () => selectionActions.copy()),
  selection(undefined, ["Ctrl+x", "Cmd+x"], () => selectionActions.cut()),
  selection("Select all items", [], () => selectionActions.selectPage()),
  selection("Start / stop selecting", [], () => selectionActions.toggleExtending()),
  selection("Pick / unpick", [], () => selectionActions.togglePick(), "Pick / unpick"),
  selection("Undo", [], () => selectionActions.onMarkWithoutItem(() => globalActions.undo())),
  selection("Redo", [], () => selectionActions.onMarkWithoutItem(() => globalActions.redo())),
  onMark("Fold / unfold"),
  onMark("Collapse / expand everything inside"),
  onMark("Collapse"),
  onMark("Expand"),
  onMark("Zoom in"),
  onMark("Zoom out"),
  selection("Zoom to the next sibling", [], () => globalActions.zoomToSibling(1)),
  selection("Zoom to the previous sibling", [], () => globalActions.zoomToSibling(-1)),
  onMark("Read aloud"),
  onMark("Log a note…"),
  selection("Up to the parent item", [], () => selectionActions.toParent()),
  editingMark("Add or leave a note", ["Shift+Enter"]),
  editingMark("New first child", ["Alt+Shift+Enter"]),
  selection("Add a tag", [], () => selectionActions.tagMark()),
  selection(undefined, ["Space"], () => selectionActions.swallow()),
  selection(undefined, ["Ctrl+g"], () => void selectionActions.escape()),

  global("Search items and commands", [], "anywhere", () => globalActions.jump()),
  global("Run a command", [], "anywhere", () => globalActions.runCommand()),
  global("Jump to an item", [], "anywhere", () => globalActions.jumpToItem()),
  global("Search", [], "anywhere", () => globalActions.search()),
  global("Search", ["/"], "outsideFields", () => globalActions.search()),
  global("Show shortcuts", [], "anywhere", () => globalActions.help()),
  global("Show shortcuts", ["?"], "outsideFields", () => globalActions.help()),
  global("Show / hide completed", [], "anywhere", () => globalActions.toggleCompleted()),
  inOutline(global("Show / hide columns", [], "anywhere", () => globalActions.toggleColumns())),
  global("Show this page as a board", [], "anywhere", () => toggleBoard()),
  global("Show this page as a tree", [], "anywhere", () => toggleSideways()),
  global("Show this page as a map", [], "anywhere", () => toggleMap()),
  global("Show this page in Read", [], "anywhere", () => toggleRead()),
  global("Capture…", [], "anywhere", () => globalActions.capture()),
  global("Go to a capture target…", [], "anywhere", () => globalActions.goToTarget()),
  withHint(COPY_LINK_HINT, global("Copy link", [], "outsideFields", () => copyLinkToPage())),
  withHint(LOG_NOTE_HINT, global("Log a note…", [], "outsideFields", () => logNoteOnPage())),
  ...DIGITS.map((digit) => global(`Open bookmark ${digit}` as CommandName, [], "anywhere", () => openBookmark(digit))),
  global("Open Bookmarks", [], "anywhere", () => openBookmarkList()),
  global("Bookmark this page", [], "anywhere", () => bookmarkThisPage()),
  global("Edit checks of this page", [], "anywhere", () => editChecksOfPage()),
  global("Edit Insert lists of this page", [], "anywhere", () => editInsertListsOfPage()),
  global("Undo", [], "outsideFields", () => globalActions.undo(), true),
  global("Redo", [], "outsideFields", () => globalActions.redo(), true),
  pageKey(["Escape"], "Clear search", "outsideFields", () => globalActions.clearSearch()),
  pageKey(["Enter"], "Mark the first item, or make one", "onPage", () => globalActions.enterPage({ makesAnItem: true })),
  pageKey(["ArrowDown"], "Mark the first item", "onPage", () => globalActions.enterPage({ makesAnItem: false })),
  pageKey(["ArrowUp", "ArrowLeft", "ArrowRight", "Tab", "Shift+Tab"], "Mark the first item", "onPage", () => globalActions.markFirstItem()),
  ...(["Next item", "Previous item", "Forward a character", "Back a character"] as const).map((name) => global(name, [], "onPage", () => globalActions.markFirstItem(), true)),
  global("Zoom out", [], "outsideFields", () => globalActions.zoomOut()),
  global("Zoom to the next sibling", [], "outsideFields", () => globalActions.zoomToSibling(1)),
  global("Zoom to the previous sibling", [], "outsideFields", () => globalActions.zoomToSibling(-1)),
  global("Show the path", [], "anywhere", () => globalActions.showPath()),
  global("Stop reading", [], "anywhere", () => stopReading(), !canReadAloud()),
  global("Select all items", [], "inViewer", () => selectShownText(), true),
  global("Annotate", [], "inViewer", () => annotateSelection(), true),
];

// ---- the keys set under Settings / Shortcuts --------------------------------------------

type KeysOfCommands = Record<Platform, ReadonlyMap<CommandName, Keys[]>>;

let keysOfCommands: KeysOfCommands = keysOfCommandsIn(readKeyTree(null));
let treeRead: KeyTree | null = null;

export function followShortcutSettings(doc: Doc): void {
  const tree = readKeyTree(doc);
  if (tree === treeRead) return;
  treeRead = tree;
  keysOfCommands = keysOfCommandsIn(tree);
}

function keysOfCommandsIn(tree: KeyTree): KeysOfCommands {
  const byCommand = (platform: Platform) => {
    const keys = new Map<CommandName, Keys[]>();
    const runs = [...keysOn(tree, platform === "mac" ? "Mac" : "PC")].sort(([a], [b]) => (platform === "mac" ? cmdFirst(a, b) : 0));
    for (const [pressed, name] of runs) keys.set(name, [...(keys.get(name) ?? []), pressed]);
    return keys;
  };
  return { mac: byCommand("mac"), other: byCommand("other") };
}

function cmdFirst(a: Keys, b: Keys): number {
  return Number(a.startsWith("Ctrl+")) - Number(b.startsWith("Ctrl+"));
}

function keysOf(binding: Binding, on: Platform = platform): string[] {
  const set = binding.name ? (keysOfCommands[on].get(binding.name) ?? []) : [];
  return [...binding.keys, ...set];
}

/** The keys the rows set for a command on this platform, each a sequence such as `Ctrl+j e`. */
export function sequencesFor(name: CommandName, on: Platform = platform): Keys[] {
  return keysOfCommands[on].get(name) ?? [];
}

/** An open file takes only the keys that work in it. */
function isViewerOpen(): boolean {
  return typeof document !== "undefined" && document.querySelector(".viewer") !== null;
}

/** The bindings that mean something in the view shown: the outline's structure keys are not offered on a board, nor the board's in the outline. */
function bindingsHere(): Binding[] {
  if (isViewerOpen()) return BINDINGS.filter((binding) => binding.context === "global" && binding.reach === "inViewer");
  const place = placeShown();
  return BINDINGS.filter((binding) => binding.where === "any" || binding.where.includes(place));
}

function placeShown(): Place {
  return treeWithColumnsShown() ? "columns" : shownView();
}

export function bindingFor<C extends Binding["context"]>(event: KeyboardEvent, context: C, on: Platform = platform): BindingIn<C> | null {
  return bindingForKeys(keyString(event), context, on);
}

export function bindingForKeys<C extends Binding["context"]>(keys: string, context: C, on: Platform = platform): BindingIn<C> | null {
  const found = bindingsHere().find((binding) => binding.context === context && keysOf(binding, on).includes(keys));
  return (found as BindingIn<C> | undefined) ?? null;
}

// ---- naming a press as the rows name it ----------------------------------------------------

/** A press as a chord of rows: Ctrl, Cmd and Alt held, then the key, named by the character it types. */
export function keyString(event: KeyboardEvent): string {
  const held = [event.ctrlKey && "Ctrl", event.metaKey && "Cmd", event.altKey && "Alt"].filter(Boolean);
  return [...held, keyName(event)].join("+");
}

/**
 * A key is the character the press types, so one row fits every layout:
 * Shift with a is A, and whatever types 1 is 1. A letter is read from the
 * key's position only when the press types no Latin letter, as on Cyrillic
 * layouts or with Option on a Mac. The period and the brackets are read by
 * their position, as many layouts put them behind AltGr or Shift; / and ?
 * are read by what they type, as / and ? open search and the help.
 */
function keyName(event: KeyboardEvent): string {
  const shift = event.shiftKey ? "Shift+" : "";
  const named = event.key === " " ? "Space" : event.key;
  if (NAMED_KEYS.includes(named)) return shift + named;
  if (TYPED_WHEREVER_THEY_SIT.includes(event.key)) return event.key;
  const byPosition = POSITION_OF_CODE[event.code];
  if (byPosition && !/^[a-z]$/i.test(event.key)) return shift + byPosition;
  if (/^[a-z]$/i.test(event.key)) return letter(event.key, event.shiftKey);
  if (event.code.startsWith("Key") && event.code.length === 4) return letter(event.code.slice(3), event.shiftKey);
  if (event.altKey && /^Digit\d$/.test(event.code)) return event.code.slice(5);
  return event.key;
}

const TYPED_WHEREVER_THEY_SIT = ["/", "?"];

const POSITION_OF_CODE: Record<string, string> = { Period: KEYS_BY_POSITION[0], BracketLeft: KEYS_BY_POSITION[1], BracketRight: KEYS_BY_POSITION[2] };

function letter(key: string, shift: boolean): string {
  return shift ? key.toUpperCase() : key.toLowerCase();
}

// ---- sequences: a key under Ctrl or Cmd with keys after it, as C-x in Emacs ---------------------

export function isModifierAlone(event: KeyboardEvent): boolean {
  return ["Shift", "Control", "Meta", "Alt", "AltGraph", "CapsLock"].includes(event.key);
}

export function extendSequence(sofar: string, event: KeyboardEvent): string {
  return `${sofar} ${keyString(event)}`;
}

export function sequenceContinues(sofar: string): boolean {
  return bindingsHere().some((binding) => keysOf(binding).some((keys) => keys.startsWith(`${sofar} `)));
}

/** What can follow the keys pressed so far, for the panel shown while it waits. */
export function keysAfter(sofar: string): { key: string; label: string; needsItem: boolean }[] {
  const listed = new Map<string, { key: string; label: string; needsItem: boolean }>();
  for (const binding of bindingsHere().filter((binding) => binding.context !== "selection")) {
    for (const keys of keysOf(binding).filter((keys) => keys.startsWith(`${sofar} `))) {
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

const HELD_LABELS: Record<string, string> = { Ctrl: isMac ? "⌃" : "Ctrl", Cmd: "⌘", Alt: isMac ? "⌥" : "Alt", Shift: "⇧" };

const KEY_LABELS: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Backspace: isMac ? "⌫" : "Backspace",
  Enter: "Enter",
  Escape: "Esc",
};

function prettyChord(chord: string): string {
  return chordLabels(chord)
    .map((label) => `<kbd>${escape(label)}</kbd>`)
    .join("");
}

/** Keys as a toast names them, e.g. ⌘J S, or Ctrl J S. */
export function keysAsText(keys: string): string {
  return keys
    .split(" ")
    .map((chord) => chordLabels(chord).join(isMac ? "" : " "))
    .join(" ");
}

function chordLabels(chord: string): string[] {
  const held: string[] = [];
  let rest = chord;
  for (let modifier = /^(Ctrl|Cmd|Alt|Shift)\+(?=.)/.exec(rest); modifier; modifier = /^(Ctrl|Cmd|Alt|Shift)\+(?=.)/.exec(rest)) {
    held.push(modifier[1]);
    rest = rest.slice(modifier[0].length);
  }
  const shifted = /^[A-Z]$/.test(rest);
  return [...held.map((each) => HELD_LABELS[each]), ...(shifted ? [HELD_LABELS.Shift] : []), KEY_LABELS[rest] ?? (rest.length === 1 ? rest.toUpperCase() : rest)];
}

export interface Command {
  label: string;
  shortcut: string;
  /** What the command acts on, shown where an item shows its path. */
  detail?: string;
  run: () => void;
}

const ACTS_ON_SEVERAL: CommandName[] = ["Complete / uncomplete", "Move up", "Move down", "Delete item", "Select all items", "Start / stop selecting", "Pick / unpick"];
const COUNTS_WHAT_IT_CHANGES: CommandName[] = ["Complete / uncomplete", "Move up", "Move down", "Delete item"];
const WRAPS_TEXT_AT_THE_CARET: CommandName[] = ["Bold", "Italic", "Code", "Code block"];
const WALKS_THE_CARET = ["Next cell", "Previous cell"];

/** What the palette can run: shortcuts that act on their own, and the item commands that act on the item being edited, the marked item or the `selected` items. */
export function keyCommands(editing: EditorContext | null, marked: ItemId | null = null, selected = 0): Command[] {
  const commands = new Map<string, Command>();
  for (const binding of bindingsHere()) {
    if (binding.hidden || !binding.label || commands.has(binding.label)) continue;
    const shortcut = shortcutFor(binding.label);
    if (binding.context === "global") commands.set(binding.label, { label: binding.label, shortcut, run: () => binding.run() });
    else if (binding.context === "editor" && binding.isCommand) {
      const command = itemCommand(binding, editing, marked, selected);
      if (command) commands.set(binding.label, { label: binding.label, shortcut, ...command });
    } else if (binding.context === "selection" && (marked || selected > 0) && binding.name && ACTS_ON_SEVERAL.includes(binding.name)) {
      commands.set(binding.label, { label: binding.label, shortcut, run: () => void binding.run() });
    }
  }
  return [...commands.values()];
}

function itemCommand(binding: BindingIn<"editor">, editing: EditorContext | null, marked: ItemId | null, selected: number): Pick<Command, "run" | "detail"> | null {
  const name = binding.name;
  if (editing) return { run: () => binding.run(editing) };
  if (marked) return needsTheCaret(binding) ? null : { run: () => void runOnMark(selectionBindingNamed(name), binding) };
  if (selected === 0 || !name || !ACTS_ON_SEVERAL.includes(name)) return null;
  const forSeveral = selectionBindingNamed(name);
  if (!forSeveral) return null;
  return { run: () => void forSeveral.run(), detail: COUNTS_WHAT_IT_CHANGES.includes(name) ? selectedItems(selected) : undefined };
}

function needsTheCaret(binding: BindingIn<"editor">): boolean {
  return (binding.name !== undefined && WRAPS_TEXT_AT_THE_CARET.includes(binding.name)) || WALKS_THE_CARET.includes(binding.label);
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
  "Query",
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

/** The first key of a command, as the palettes and the bookmark list show it. */
export function shortcutFor(label: string): string {
  const typed = bindingsHere().find((binding) => binding.label === label && binding.typed)?.typed;
  if (typed) return `or type <kbd>${escape(typed)}</kbd>`;
  const keys = bindingsHere()
    .filter((binding) => binding.label === label)
    .flatMap((binding) => keysOf(binding));
  return keys.length ? pretty(keys[0]) : "";
}

export function describeKeys(): string {
  return (
    describeCommands() +
    `<p class="help-how">Set your own under Settings → Shortcuts: a row under Ctrl or Cmd is a key, a row under a key the key after it, and the command column says what it runs, e.g. <code>Ctrl → j → u</code> with <code>Show the path</code>; <code>none</code> takes a key away.</p>`
  );
}

function describeCommands(): string {
  const shown = new Map<string, { hint?: string; keys: string[] }>();
  for (const binding of bindingsHere().filter((binding) => !binding.hidden && binding.label && (binding.name || keysOf(binding).length))) {
    const row = shown.get(binding.label) ?? { keys: [] };
    row.hint ??= binding.hint;
    row.keys.push(...keysOf(binding).filter((keys) => !row.keys.includes(keys)));
    shown.set(binding.label, row);
  }
  return [...shown].map(([label, { hint, keys }]) => `<div class="help-label">${escape(label)}${hintShown(hint)}</div><div class="help-keys">${keysShown(keys)}</div>`).join("");
}

function hintShown(hint: string | undefined): string {
  return hint ? ` <span class="help-hint">${escape(hint)}</span>` : "";
}

function keysShown(keys: string[]): string {
  if (keys.length === 0) return `<span class="help-or">none</span>`;
  return keys.map(pretty).join(`<span class="help-or">or</span>`);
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
