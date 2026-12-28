import { Doc, FileCopy, Item, ItemId, SHORTCUTS, isAboutItem, liftNoteProperties, liftTags, takeFileCopies, withoutKeptAbouts } from "./model";
import { liftFencedNotes } from "./codeNodes";
import { isSealed } from "./notes";
import { COMMAND_KEY, KEYS_BY_POSITION, NAMED_KEYS, NO_COMMAND, defaultShortcutRows, pathTakesACommand, shortcutRowId } from "./keyTree";
import { isCommandName } from "./shortcuts";
import { problemWith } from "./checks";
import { attachmentsAsFileItems } from "./oldAttachments";
import { Change, Field, Replica, diff, materialize, merge } from "./sync/replica";

/*
 * How the outline is stored changes only through a migration (doc/adr/0094):
 * a numbered function from an outline to an outline, appended to the list
 * and never edited once released. The schema of a build is the length of the
 * list. The sync server runs the migrations over its copy when it starts;
 * each device runs them once over its own outline after its first sync on a
 * new schema. README.md, "Migrations", has the rules for writing one.
 */

export type Migration = (doc: Doc) => Doc;

export const MIGRATIONS: readonly Migration[] = [liftWhatIsWrittenInText, nameShortcutRowsAsShown, shortcutRowsAsKeyTree, codeOutOfFences, attachmentsAsFileItems];

export const SCHEMA = MIGRATIONS.length;

export function migratedDoc(doc: Doc, from: number, migrations: readonly Migration[] = MIGRATIONS): Doc {
  return migrations.slice(from).reduce((migrated, migration) => migration(migrated), doc);
}

export interface Migrated {
  changes: Change[];
  /** The files the migrations moved under items. */
  copies: FileCopy[];
}

/** The changes each migration after `from` makes to the replica, merged into it as they are made. */
export function migrationChanges(replica: Replica, from: number, migrations: readonly Migration[] = MIGRATIONS): Migrated {
  const migrated: Migrated = { changes: [], copies: [] };
  migrations.slice(from).forEach((migration, index) => {
    const before = withoutKeptAbouts(materialize(replica));
    const { doc: after, copies } = takeFileCopies(withoutKeptAbouts(migration(before)));
    const changes = stampedAfterTheirSource(diff(before, after, replica, () => ""), replica, after, from + index + 1);
    merge(replica, changes);
    migrated.changes.push(...changes);
    migrated.copies.push(...copies);
  });
  return migrated;
}

/** Migration 1: the last lift of `:key: value` note lines and #tags over the whole outline; from here on text is lifted where it is written. */
export function liftWhatIsWrittenInText(doc: Doc): Doc {
  return liftWrittenText(doc, Object.keys(doc.items));
}

/** Lifts the items `after` changed or added since `before`, as leaving an editor does; the one still being typed in is lifted when its editor is left. */
export function liftWhatChanged(before: Doc, after: Doc, typingIn?: ItemId): Doc {
  const ids = Object.keys(after.items).filter((id) => id !== typingIn && before.items[id] !== after.items[id]);
  return liftFencedNotes(liftWrittenText(after, ids), ids);
}

function liftWrittenText(doc: Doc, ids: ItemId[]): Doc {
  return liftTags(
    liftNoteProperties(doc, ids, (id, key, value) => problemWith(doc, id, key, value) !== null),
    ids,
  );
}

/** Migration 2: a Settings / Shortcuts row titled with a command's old id is titled with the name the palette shows (doc/adr/0102). */
export function nameShortcutRowsAsShown(doc: Doc): Doc {
  const renamed = Object.values(doc.items).flatMap((item) => {
    const name = item.parent === SHORTCUTS ? NAME_OF_OLD_ID.get(item.text.trim()) : undefined;
    return name ? [{ ...item, text: name }] : [];
  });
  if (renamed.length === 0) return doc;
  return { ...doc, items: { ...doc.items, ...Object.fromEntries(renamed.map((item) => [item.id, item])) } };
}

const NAME_OF_OLD_ID: ReadonlyMap<string, string> = new Map([
  ["toggle-note", "Add or leave a note"],
  ["new-first-child", "New first child"],
  ["complete", "Complete / uncomplete"],
  ["move-up", "Move up"],
  ["move-down", "Move down"],
  ["move-left", "To the column on the left"],
  ["move-right", "To the column on the right"],
  ["fold", "Fold / unfold"],
  ["fold-inside", "Collapse / expand everything inside"],
  ["collapse-inside", "Collapse everything inside"],
  ["expand-inside", "Expand everything inside"],
  ["collapse", "Collapse"],
  ["expand", "Expand"],
  ["up-to-parent", "Up to the parent item"],
  ["zoom-in", "Zoom in"],
  ["zoom-out", "Zoom out"],
  ["show-path", "Show the path"],
  ["delete-item", "Delete item"],
  ["duplicate", "Duplicate item"],
  ["move-to", "Move item to…"],
  ["send-to-column", "Send to column…"],
  ["bold", "Bold"],
  ["italic", "Italic"],
  ["code", "Code"],
  ["code-block", "Code block"],
  ["code-language", "Code language"],
  ["code-to-children", "Move code blocks to children"],
  ["quote", "Quote"],
  ["tag", "Add a tag"],
  ["property", "Set a property…"],
  ["kind", "Set the kind…"],
  ["link", "Link to an item"],
  ["mirror", "Mirror here"],
  ["insert-from-list", "Insert from a list…"],
  ["date", "Insert a date…"],
  ["attach", "Attach a file…"],
  ["make-private", "Encrypt…"],
  ["copy-link", "Copy link"],
  ["undo", "Undo"],
  ["redo", "Redo"],
  ["select-all", "Select all items"],
  ["search-all", "Search items and commands"],
  ["run-command", "Run a command"],
  ["jump-to-item", "Jump to an item"],
  ["search", "Search"],
  ["help", "Show shortcuts"],
  ["toggle-completed", "Show / hide completed"],
  ["toggle-columns", "Show / hide columns"],
  ["toggle-board", "Show this page as a board"],
  ["toggle-sideways", "Show this page as a tree"],
  ["toggle-map", "Show this page as a map"],
  ["agenda", "Agenda"],
  ["capture", "Capture…"],
  ["go-to-target", "Go to a capture target…"],
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit): [string, string] => [`bookmark-${digit}`, `Open bookmark ${digit}`]),
  ["open-bookmarks", "Open Bookmarks"],
  ["bookmark-page", "Bookmark this page"],
  ["edit-checks", "Edit checks of this page"],
  ["edit-insert-lists", "Edit Insert lists of this page"],
]);

/**
 * Migration 3: a Settings / Shortcuts row naming a command with keys in its key
 * column becomes rows of the key tree, and the keys the command came with are
 * set to none, as the keys written replaced them (doc/adr/0106). A row whose
 * keys cannot be read as rows is left as it was.
 */
export function shortcutRowsAsKeyTree(doc: Doc): Doc {
  const shortcuts = doc.items[SHORTCUTS];
  if (!shortcuts) return doc;
  const items: Record<ItemId, Item> = { ...doc.items };
  if (shortcuts.properties.columns === OLD_COLUMN) items[SHORTCUTS] = { ...shortcuts, properties: { ...shortcuts.properties, columns: COMMAND_KEY } };
  const written = shortcuts.children.flatMap((id) => {
    const row = doc.items[id];
    const keys = row && !isAboutItem(id) ? pathsOfOldKeys(row.properties[OLD_COLUMN] ?? "") : null;
    return row && keys && isCommandName(row.text.trim()) ? [{ row, name: row.text.trim(), keys }] : [];
  });
  const named = written.filter(({ name }, index) => written.findIndex((other) => other.name === name) === index);
  const placed = withPathsFree(named);
  for (const { name } of placed) for (const [id, row] of defaultShortcutRows()) if (row.properties[COMMAND_KEY] === name) setCommandAt(items, id, NO_COMMAND);
  for (const { name, keys } of placed) for (const path of keys) setCommandAt(items, rowAtPath(items, path), name);
  for (const { row, name } of written) if (placed.some((each) => each.name === name)) removeOldRow(items, row);
  return { ...doc, items };
}

/** Each command keeps the paths that can hold it and no earlier command took; a command whose keys all went that way keeps its old row and its default keys. */
function withPathsFree<T extends { keys: string[][] }>(named: T[]): T[] {
  const taken = new Set<ItemId>();
  const isFree = (path: string[]) => pathTakesACommand(path) && !taken.has(shortcutRowId(path));
  return named.flatMap((each) => {
    const keys = each.keys.filter(isFree);
    keys.forEach((path) => taken.add(shortcutRowId(path)));
    return keys.length > 0 || each.keys.length === 0 ? [{ ...each, keys }] : [];
  });
}

const OLD_COLUMN = "key";

function setCommandAt(items: Record<ItemId, Item>, id: ItemId, command: string): void {
  const row = items[id] ?? items[rowOfDefault(items, id)];
  items[id] = { ...row, properties: { ...row.properties, [COMMAND_KEY]: command } };
}

/** A default row, and the default rows above it, made in the outline where missing. */
function rowOfDefault(items: Record<ItemId, Item>, id: ItemId): ItemId {
  const row = defaultShortcutRows().get(id)!;
  if (row.parent !== SHORTCUTS && !items[row.parent!]) rowOfDefault(items, row.parent!);
  return putRow(items, { ...row, children: [] });
}

function rowAtPath(items: Record<ItemId, Item>, path: string[]): ItemId {
  const id = shortcutRowId(path);
  if (items[id]) return id;
  if (defaultShortcutRows().has(id)) return rowOfDefault(items, id);
  const parent = path.length === 1 ? SHORTCUTS : rowAtPath(items, path.slice(0, -1));
  return putRow(items, { id, text: path.at(-1)!, note: "", properties: {}, parent, children: [], collapsed: false, completed: false, updated: items[parent].updated });
}

function putRow(items: Record<ItemId, Item>, row: Item): ItemId {
  items[row.id] = row;
  const parent = items[row.parent!];
  if (!parent.children.includes(row.id)) items[row.parent!] = { ...parent, children: [...parent.children, row.id] };
  return row.id;
}

/** The row goes once its keys are rows; a note or rows under it stay, without the key column. */
function removeOldRow(items: Record<ItemId, Item>, row: Item): void {
  if (row.note !== "" || row.children.length > 0) {
    const { [OLD_COLUMN]: _gone, ...kept } = row.properties;
    items[row.id] = { ...row, properties: kept };
    return;
  }
  delete items[row.id];
  const parent = items[row.parent!];
  items[row.parent!] = { ...parent, children: parent.children.filter((child) => child !== row.id) };
}

/** The paths in the key tree of keys as the key column took them: Mod+j t is Ctrl → j → t and Cmd → j → t; null when one cannot be read. */
function pathsOfOldKeys(written: string): string[][] | null {
  if (written.trim().toLowerCase() === NO_COMMAND) return [];
  const paths = written
    .split(",")
    .map((each) => each.trim())
    .filter(Boolean)
    .map(pathsOfOldSequence);
  return paths.length > 0 && paths.every((each) => each !== null) ? (paths as string[][][]).flat() : null;
}

function pathsOfOldSequence(written: string): string[][] | null {
  const chords = written.split(/\s+/).map(oldChord);
  if (chords.some((chord) => chord === null)) return null;
  const [first, ...rest] = chords as OldChord[];
  if (!first.mod && !first.ctrl) return null;
  if (rest.some((chord) => chord.alt)) return null;
  const after = rest.map((chord) => chord.key);
  const held = (modifier: string) => [modifier, ...(first.alt ? ["Alt"] : []), first.key, ...after];
  return first.mod ? [held("Ctrl"), held("Cmd")] : [held("Ctrl")];
}

interface OldChord {
  mod: boolean;
  ctrl: boolean;
  alt: boolean;
  key: string;
}

const OLD_MODIFIERS: Record<string, "mod" | "ctrl" | "alt" | "shift"> = { mod: "mod", cmd: "mod", command: "mod", meta: "mod", ctrl: "ctrl", control: "ctrl", alt: "alt", option: "alt", opt: "alt", shift: "shift" };

const OLD_KEY_NAMES: Record<string, string> = { return: "Enter", esc: "Escape", del: "Delete", up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", "↑": "ArrowUp", "↓": "ArrowDown", "←": "ArrowLeft", "→": "ArrowRight" };

function oldChord(written: string): OldChord | null {
  const plus = written.endsWith("++") ? written.length - 2 : written.lastIndexOf("+");
  const modifiers = (plus < 0 ? [] : written.slice(0, plus).split("+")).map((each) => OLD_MODIFIERS[each.toLowerCase()]);
  if (modifiers.some((each) => !each) || (modifiers.includes("mod") && modifiers.includes("ctrl"))) return null;
  const key = pieceOfOldKey(plus < 0 ? written : written.slice(plus + 1), modifiers.includes("shift"));
  return key ? { mod: modifiers.includes("mod"), ctrl: modifiers.includes("ctrl"), alt: modifiers.includes("alt"), key } : null;
}

/** A key as a row names it: Shift with a letter is the capital, Shift with a named key or a period or bracket is written before it. */
function pieceOfOldKey(written: string, shift: boolean): string | null {
  const named = OLD_KEY_NAMES[written.toLowerCase()] ?? NAMED_KEYS.find((name) => name.toLowerCase() === written.toLowerCase());
  if (named) return shift ? `Shift+${named}` : named;
  if ([...written].length !== 1) return null;
  if (/^[a-z]$/i.test(written)) return shift ? written.toUpperCase() : written.toLowerCase();
  if (KEYS_BY_POSITION.includes(written)) return shift ? `Shift+${written}` : written;
  return shift ? null : written;
}

/**
 * Migration 4: an item with no type whose note is one closed fenced block, as
 * code nodes were stored (doc/adr/0093), gets the type `code`, its code raw as
 * the note and the fence's language as `language` (doc/adr/0114). A mirror and
 * a sealed note are left as they are.
 */
export function codeOutOfFences(doc: Doc): Doc {
  const moved = Object.values(doc.items).flatMap((item) => {
    const fenced = item.properties.type || item.properties.mirror !== undefined || isSealed(item.note) ? null : fencedAsStored(item.note);
    if (!fenced) return [];
    const language: Record<string, string> = fenced.language === "" || fenced.language === "text" ? {} : { language: fenced.language };
    return [{ ...item, note: fenced.code, properties: { ...item.properties, type: "code", ...language } }];
  });
  if (moved.length === 0) return doc;
  return { ...doc, items: { ...doc.items, ...Object.fromEntries(moved.map((item) => [item.id, item])) } };
}

function fencedAsStored(note: string): { language: string; code: string } | null {
  const lines = note.split("\n");
  if (lines.length < 2) return null;
  const opening = /^[ \t]*```[ \t]*([^\s`]*)[^`]*$/.exec(lines[0]);
  const inside = lines.slice(1, -1);
  if (!opening || !/^[ \t]*```[ \t]*$/.test(lines.at(-1)!) || inside.some((line) => /^[ \t]*```/.test(line))) return null;
  return { language: opening[1], code: inside.join("\n") };
}

// ---- stamps --------------------------------------------------------------------------------

/**
 * A migrated field is stamped just after the write it rewrote: the latest
 * clock among the fields the migration changed on that item, then "+" and
 * the migration's number. An edit made later on any device still wins.
 */
function stampedAfterTheirSource(changes: Change[], replica: Replica, after: Doc, migration: number): Change[] {
  const suffix = `+${String(migration).padStart(4, "0")}`;
  const changedFields = new Map<ItemId, Field[]>();
  for (const change of changes) changedFields.set(change.item, [...(changedFields.get(change.item) ?? []), change.field]);
  const sourceOf = (item: ItemId, fields: Field[]): string => {
    const written = replica[item] ?? {};
    const changed = fields.flatMap((field) => written[field]?.clock ?? []);
    if (changed.length > 0) return latest(changed);
    const any = Object.values(written).map((each) => each!.clock);
    if (any.length > 0) return latest(any);
    const parent = after.items[item]?.parent;
    return parent ? sourceOf(parent, []) : "";
  };
  return changes.map((change) => ({ ...change, clock: `${sourceOf(change.item, changedFields.get(change.item)!).split("+")[0]}${suffix}` }));
}

function latest(clocks: string[]): string {
  return clocks.reduce((a, b) => (a > b ? a : b));
}
