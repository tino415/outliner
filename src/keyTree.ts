import { CommandName, isCommandName } from "./shortcuts";
import { Doc, Item, ItemId, SHORTCUTS, isAboutItem } from "./model";
import { isChecksItem } from "./checks";

/*
 * Settings / Shortcuts is a tree of keys (doc/adr/0106). A row is one piece:
 * a modifier, a key or a machine. A key under a modifier is pressed with it,
 * a key under a key is pressed after it, and a Mac or PC row under a key says
 * what the key runs on that machine. A row's command column names what it runs.
 *
 * Keys are written as chords joined by spaces, a chord as its modifiers and
 * its key joined by "+": the rows Ctrl → j → s → t are "Ctrl+j s t".
 */

export type Machine = "Mac" | "PC";
export type Keys = string;

type Modifier = "Ctrl" | "Cmd" | "Alt";

const MODIFIERS: readonly string[] = ["Ctrl", "Cmd", "Alt"];
const MACHINES: readonly string[] = ["Mac", "PC"];
export const NAMED_KEYS: readonly string[] = [
  "Enter",
  "Escape",
  "Tab",
  "Backspace",
  "Delete",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "Space",
  ...Array.from({ length: 12 }, (_, index) => `F${index + 1}`),
];
export const KEYS_BY_POSITION: readonly string[] = [".", "[", "]"];
export const COMMAND_KEY = "command";
export const NO_COMMAND = "none";

function isModifier(piece: string): piece is Modifier {
  return MODIFIERS.includes(piece);
}

function isMachine(piece: string): piece is Machine {
  return MACHINES.includes(piece);
}

function isKey(piece: string): boolean {
  if (NAMED_KEYS.includes(piece)) return true;
  const shifted = piece.startsWith("Shift+") ? piece.slice("Shift+".length) : null;
  if (shifted !== null) return NAMED_KEYS.includes(shifted) || KEYS_BY_POSITION.includes(shifted);
  return [...piece].length === 1 && !/\s/.test(piece);
}

export function keysOfPath(path: readonly string[]): Keys {
  const chords: string[] = [];
  let held: string[] = [];
  for (const piece of path) {
    if (isModifier(piece)) held.push(piece);
    else {
      chords.push([...held, piece].join("+"));
      held = [];
    }
  }
  return chords.join(" ");
}

// ---- the keys the app comes with ------------------------------------------------------------

interface DefaultKey {
  path: string[];
  on?: Machine;
  runs?: CommandName;
  warning?: string;
  kept?: { reason: string; on: Machine[] };
}

const BROWSER = "a browser tab may take it for windows and tabs; the installed app gets it";
const CLIPBOARD = "copy, cut and paste use it";
const CARET = "typing or moving the caret uses it";

const withCtrl = (keys: string, runs: CommandName): DefaultKey => ({ path: ["Ctrl", ...keys.split(" ")], runs });
const withCmd = (keys: string, runs: CommandName): DefaultKey => ({ path: ["Cmd", ...keys.split(" ")], runs });
const withCtrlOrCmd = (keys: string, runs: CommandName): DefaultKey[] => [withCtrl(keys, runs), withCmd(keys, runs)];
const withCtrlOnMac = (keys: string, runs: CommandName): DefaultKey => ({ ...withCtrl(keys, runs), on: "Mac" });
const keptWith = (modifier: Modifier, keys: string[], reason: string, on: Machine[]): DefaultKey[] => keys.map((key) => ({ path: [modifier, key], kept: { reason, on } }));

const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

const DEFAULT_KEYS: DefaultKey[] = [
  ...withCtrlOrCmd("Enter", "Complete / uncomplete"),
  ...withCtrlOrCmd("Shift+ArrowUp", "Move up"),
  ...withCtrlOrCmd("Shift+ArrowDown", "Move down"),
  withCtrl(".", "Fold / unfold"),
  withCtrl("Shift+.", "Collapse / expand everything inside"),
  ...withCtrlOrCmd("ArrowUp", "Collapse"),
  ...withCtrlOrCmd("ArrowDown", "Expand"),
  withCtrl("u", "Up to the parent item"),
  withCtrl("]", "Zoom in"),
  withCtrl("[", "Zoom out"),
  withCtrl("Shift+]", "Zoom to the next sibling"),
  withCtrl("Shift+[", "Zoom to the previous sibling"),
  ...withCtrlOrCmd("Shift+Backspace", "Delete item"),
  ...withCtrlOrCmd("j d", "Duplicate item"),
  ...withCtrlOrCmd("D", "Duplicate item"),
  ...withCtrlOrCmd("j m", "Move item to…"),
  ...withCtrlOrCmd("j o", "Send to column…"),
  ...withCtrlOrCmd("b", "Bold"),
  ...withCtrlOrCmd("i", "Italic"),
  ...withCtrlOrCmd("e", "Code"),
  ...withCtrlOrCmd("E", "Code block"),
  ...withCtrlOrCmd("j t", "Add a tag"),
  ...withCtrlOrCmd("j p", "Set a property…"),
  ...withCtrlOrCmd("j k", "Set the kind…"),
  ...withCtrlOrCmd("j z", "Log a note…"),
  ...withCtrlOrCmd("j l", "Link to an item"),
  ...withCtrlOrCmd("j r", "Mirror here"),
  ...withCtrlOrCmd("j i i", "Insert from a list…"),
  ...withCtrlOrCmd("j i d", "Insert a date…"),
  ...withCtrlOrCmd("j a", "Attach a file…"),
  ...withCtrlOrCmd("j x", "Encrypt…"),
  ...withCtrlOrCmd("j y", "Copy link"),
  ...withCtrlOrCmd("z", "Undo"),
  ...withCtrlOrCmd("Z", "Redo"),
  ...withCtrlOrCmd("y", "Redo"),
  ...withCtrlOrCmd("a", "Select all items"),
  withCtrl("Space", "Start / stop selecting"),
  withCtrl("m", "Pick / unpick"),
  ...withCtrlOrCmd("j Tab", "Indent"),
  ...withCtrlOrCmd("j Shift+Tab", "Outdent"),
  ...withCtrlOrCmd("k", "Search items and commands"),
  ...withCtrlOrCmd("K", "Run a command"),
  ...withCtrlOrCmd("j j", "Jump to an item"),
  ...withCtrlOrCmd("f", "Search"),
  ...withCtrlOrCmd("/", "Show shortcuts"),
  ...withCtrlOrCmd("o", "Show / hide completed"),
  ...withCtrlOrCmd("j c", "Show / hide columns"),
  ...withCtrlOrCmd("j b", "Show this page as a board"),
  ...withCtrlOrCmd("j n", "Capture…"),
  ...withCtrlOrCmd("j w", "Go to a capture target…"),
  ...DIGITS.flatMap((digit) => withCtrlOrCmd(`j ${digit}`, `Open bookmark ${digit}` as CommandName)),
  ...withCtrlOrCmd("j 0", "Open Bookmarks"),
  ...withCtrlOrCmd("j u", "Show the path"),
  ...withCtrlOrCmd("j e", "Annotate"),
  withCtrlOnMac("n", "Next item"),
  withCtrl("p", "Previous item"),
  withCtrlOnMac("f", "Forward a character"),
  withCtrlOnMac("b", "Back a character"),
  withCtrlOnMac("a", "Start of the item"),
  withCtrlOnMac("e", "End of the item"),
  ...["Ctrl", "Cmd"].flatMap((modifier) => ["n", "t", "w", "N", "T", "W"].map((key) => ({ path: [modifier, key], warning: BROWSER }))),
  ...keptWith("Ctrl", ["c", "x", "v"], CLIPBOARD, ["PC"]),
  ...keptWith("Cmd", ["c", "x", "v"], CLIPBOARD, ["Mac"]),
  ...(["Ctrl", "Cmd"] as const).flatMap((modifier) => keptWith(modifier, ["ArrowLeft", "ArrowRight", "Backspace", "Delete"], CARET, ["Mac", "PC"])),
];

const KEPT: ReadonlyMap<Keys, { reason: string; on: Machine[] }> = new Map(DEFAULT_KEYS.filter((each) => each.kept).map((each) => [keysOfPath(each.path), each.kept!]));

/** An id of a default row is its path, so every device makes the same rows and a row written by one replaces the other's. */
export function shortcutRowId(path: readonly string[]): ItemId {
  return `key.${path.map((piece) => [...piece].map((character) => (/[A-Za-z0-9]/.test(character) ? character : `_${character.codePointAt(0)!.toString(16)}`)).join("")).join(".")}`;
}

let defaultRows: ReadonlyMap<ItemId, Item> | null = null;

/** The default keys as rows under Shortcuts, made in memory as About is (doc/adr/0066); a row is saved only once it is changed. */
export function defaultShortcutRows(): ReadonlyMap<ItemId, Item> {
  defaultRows ??= rowsOf(DEFAULT_KEYS);
  return defaultRows;
}

function rowsOf(defaults: DefaultKey[]): Map<ItemId, Item> {
  const rows = new Map<ItemId, Item>();
  const rowAt = (path: string[]): Item => {
    const id = shortcutRowId(path);
    const made = rows.get(id);
    if (made) return made;
    const parent = path.length === 1 ? SHORTCUTS : rowAt(path.slice(0, -1)).id;
    const row: Item = { id, text: path.at(-1)!, note: "", properties: {}, parent, children: [], collapsed: false, completed: false, updated: 0 };
    rows.set(id, row);
    if (parent !== SHORTCUTS) foldedWith(rows.get(parent)!, id);
    return row;
  };
  for (const each of defaults) {
    const row = rowAt(each.on ? [...each.path, each.on] : each.path);
    if (each.runs) row.properties = { [COMMAND_KEY]: each.runs };
    row.note = each.kept?.reason ?? each.warning ?? row.note;
  }
  return rows;
}

function foldedWith(parent: Item, child: ItemId) {
  parent.children.push(child);
  parent.collapsed = true;
}

export function topDefaultRows(): ItemId[] {
  return [...defaultShortcutRows().values()].filter((row) => row.parent === SHORTCUTS).map((row) => row.id);
}

export function isDefaultShortcutRow(id: ItemId): boolean {
  return defaultShortcutRows().has(id);
}

export function hasDefaultShortcutNote(id: ItemId): boolean {
  return (defaultShortcutRows().get(id)?.note ?? "") !== "";
}

export function shortcutNote(row: Item, saved: string): string {
  return row.note === BROWSER && saved === "the browser keeps it for windows and tabs" ? BROWSER : saved;
}

// ---- reading the rows -----------------------------------------------------------------------

type Setting = CommandName | null;

interface SetKey {
  own?: Setting;
  Mac?: Setting;
  PC?: Setting;
}

export interface KeyTree {
  keys: ReadonlyMap<Keys, SetKey>;
  refused: ReadonlyMap<ItemId, string>;
}

interface Place {
  chords: string[];
  held: Modifier[];
  under: { keys: Keys; startsSequence: boolean } | null;
}

const readings = new WeakMap<Doc["items"], KeyTree>();

/** The keys the rows under Shortcuts set, and the rows refused with the reason; the default rows when the outline has no Shortcuts yet. */
export function readKeyTree(doc: Doc | null): KeyTree {
  const items: Doc["items"] = doc?.items[SHORTCUTS] ? doc.items : defaultItems();
  const known = readings.get(items);
  if (known) return known;
  const keys = new Map<Keys, SetKey>();
  const refused = new Map<ItemId, string>();
  readRows(items, SHORTCUTS, { chords: [], held: [], under: null }, keys, refused);
  const tree = { keys, refused };
  readings.set(items, tree);
  return tree;
}

let itemsOfDefaults: Doc["items"] | null = null;

function defaultItems(): Doc["items"] {
  if (!itemsOfDefaults) {
    const top: Item = { id: SHORTCUTS, text: "Shortcuts", note: "", properties: {}, parent: null, children: topDefaultRows(), collapsed: false, completed: false, updated: 0 };
    itemsOfDefaults = { [SHORTCUTS]: top, ...Object.fromEntries(defaultShortcutRows()) };
  }
  return itemsOfDefaults;
}

export function shortcutRowsUnder(items: Doc["items"], id: ItemId): Item[] {
  return items[id].children
    .map((child) => items[child])
    .filter((row) => row && !isAboutItem(row.id) && !isChecksItem(row) && row.text.trim() !== "")
    .sort(compareShortcutRows);
}

function readRows(items: Doc["items"], parent: ItemId, place: Place, keys: Map<Keys, SetKey>, refused: Map<ItemId, string>): void {
  refuseUnnamedRowsWithACommand(items, parent, refused);
  const seen = new Set<string>();
  for (const row of shortcutRowsUnder(items, parent)) {
    const piece = row.text.trim();
    const refusal = seen.has(piece) ? "already set above" : placeRefusal(piece, place);
    seen.add(piece);
    if (refusal) {
      refused.set(row.id, refusal);
      continue;
    }
    if (isMachine(piece)) readMachineRow(items, row, piece, place.under!, keys, refused);
    else if (isModifier(piece)) {
      if (setting(row) !== undefined) refused.set(row.id, "a modifier runs nothing itself");
      readRows(items, row.id, { ...place, held: [...place.held, piece] }, keys, refused);
    } else readKeyRow(items, row, piece, place, keys, refused);
  }
}

function refuseUnnamedRowsWithACommand(items: Doc["items"], parent: ItemId, refused: Map<ItemId, string>): void {
  for (const row of items[parent].children.map((child) => items[child])) {
    if (row && row.text.trim() === "" && setting(row) !== undefined) refused.set(row.id, "the key has no name");
  }
}

function placeRefusal(piece: string, { chords, held, under }: Place): string | null {
  if (!isModifier(piece) && !isMachine(piece) && !isKey(piece)) return "no key has this name";
  const first = chords.length === 0;
  if (isMachine(piece)) return under && held.length === 0 ? null : "Mac and PC go under a key";
  if (piece === "Alt") return held.length > 0 && !held.includes("Alt") ? null : held.includes("Alt") ? "Ctrl or Cmd comes first, Alt under it" : "Alt goes under Ctrl or Cmd";
  if (isModifier(piece)) return held.length === 0 ? null : "Ctrl or Cmd comes first, Alt under it";
  if (held.includes("Alt") && [...piece].length === 1) return "Alt with a character types one on some keyboards (⌥ on a Mac, AltGr on Windows)";
  if (first && held.length === 0) return "add it under Ctrl or Cmd";
  if (!first && piece === "Escape") return "Escape cancels the keys before it";
  return null;
}

function readKeyRow(items: Doc["items"], row: Item, piece: string, place: Place, keys: Map<Keys, SetKey>, refused: Map<ItemId, string>): void {
  const chord = [...place.held, piece].join("+");
  const pressed = [...place.chords, chord].join(" ");
  const after: Place = { chords: [...place.chords, chord], held: [], under: null };
  const startsSequence = shortcutRowsUnder(items, row.id).some((child) => !isMachine(child.text.trim()) && placeRefusal(child.text.trim(), after) === null);
  const set: SetKey = keys.get(pressed) ?? {};
  keys.set(pressed, set);
  const own = settingOrRefusal(row, startsSequence, KEPT.get(pressed)?.reason);
  if (typeof own === "object" && own !== null) refused.set(row.id, own.refused);
  else set.own = own;
  readRows(items, row.id, { ...after, under: { keys: pressed, startsSequence } }, keys, refused);
}

function readMachineRow(items: Doc["items"], row: Item, machine: Machine, under: { keys: Keys; startsSequence: boolean }, keys: Map<Keys, SetKey>, refused: Map<ItemId, string>): void {
  for (const below of shortcutRowsUnder(items, row.id)) refused.set(below.id, "Mac and PC rows hold no rows");
  refuseUnnamedRowsWithACommand(items, row.id, refused);
  const kept = KEPT.get(under.keys);
  const value = settingOrRefusal(row, under.startsSequence, kept?.on.includes(machine) ? kept.reason : undefined);
  if (typeof value === "object" && value !== null) refused.set(row.id, value.refused);
  else keys.get(under.keys)![machine] = value;
}

function settingOrRefusal(row: Item, startsSequence: boolean, keptFor: string | undefined): Setting | undefined | { refused: string } {
  const value = setting(row);
  if (value === undefined) return undefined;
  if (keptFor) return { refused: keptFor };
  if (startsSequence) return { refused: "starts a sequence, so it runs nothing itself" };
  return value;
}

function setting(row: Item): Setting | undefined | { refused: string } {
  const written = (row.properties[COMMAND_KEY] ?? "").trim();
  if (written === "") return undefined;
  if (written.toLowerCase() === NO_COMMAND) return null;
  return isCommandName(written) ? written : { refused: "no command has this name" };
}

/** What each key runs on a machine; a key under Cmd runs on a Mac only, as Cmd is ⌘. */
export function keysOn(tree: KeyTree, machine: Machine): Map<Keys, CommandName> {
  const runs = new Map<Keys, CommandName>();
  for (const [keys, set] of tree.keys) {
    const value = set[machine] !== undefined ? set[machine] : set.own;
    if (value && (machine === "Mac" || !keys.split(" ").some((chord) => chord.startsWith("Cmd+")))) runs.set(keys, value);
  }
  return runs;
}

/** Migration 3 excludes both browser keys and keys the app keeps. */
export function pathTakesACommand(path: readonly string[]): boolean {
  let place: Place = { chords: [], held: [], under: null };
  for (const piece of path) {
    if (placeRefusal(piece, place)) return false;
    place = isModifier(piece) ? { ...place, held: [...place.held, piece] } : { chords: [...place.chords, [...place.held, piece].join("+")], held: [], under: { keys: "", startsSequence: false } };
  }
  const above = path.slice(0, -1).map((_, end) => defaultShortcutRows().get(shortcutRowId(path.slice(0, end + 1))));
  const row = defaultShortcutRows().get(shortcutRowId(path));
  const rowsUnder = (row?.children.length ?? 0) > 0;
  return !isModifier(path.at(-1)!) && (row?.note ?? "") === "" && !rowsUnder && above.every((each) => each?.properties[COMMAND_KEY] === undefined);
}

export function refusalOfShortcutRow(doc: Doc, id: ItemId): string {
  if (!doc.items[SHORTCUTS] || !isUnderShortcuts(doc, id)) return "";
  return readKeyTree(doc).refused.get(id) ?? "";
}

export function isUnderShortcuts(doc: Doc, id: ItemId): boolean {
  for (let current = doc.items[id]?.parent; current; current = doc.items[current]?.parent) if (current === SHORTCUTS) return true;
  return false;
}

/** The order rows are shown in: About first, then modifiers, machines and keys by character, a before A. */
export function compareShortcutRows(a: Item, b: Item): number {
  const rank = (row: Item) => (isAboutItem(row.id) ? 0 : isModifier(row.text.trim()) ? 1 : isMachine(row.text.trim()) ? 2 : 3);
  const byRank = rank(a) - rank(b);
  if (byRank !== 0) return byRank;
  const [x, y] = [a.text.trim(), b.text.trim()];
  const byLetter = x.toLowerCase() < y.toLowerCase() ? -1 : x.toLowerCase() > y.toLowerCase() ? 1 : 0;
  if (byLetter !== 0) return byLetter;
  if (x === y) return Number(isDefaultShortcutRow(b.id)) - Number(isDefaultShortcutRow(a.id));
  return x === x.toLowerCase() ? -1 : 1;
}
