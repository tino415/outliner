import { isOutsideCode, isSealed, privateKeyInNote, propertyKey, sealedKeyOf, splitPropertyLines } from "./notes";
import { tagsWritten, takeTags, takeTagsAfterName } from "./inline";
import { fileOf, showsInPlace } from "./fileItems";
import { codeNodeOf } from "./codeNodes";
import { isCodeNode, isFileItem } from "./nodeTypes";
import { HELP_SECTIONS, Line as HelpLine, PLACE_NAMES, SETTING_KEYS, SETTING_ROWS, rowLines } from "./settingsHelp";
import { compareShortcutRows, defaultShortcutRows, hasDefaultShortcutNote, isDefaultShortcutRow, isUnderShortcuts, shortcutNote, topDefaultRows } from "./keyTree";

export type ItemId = string;

export interface Item {
  id: ItemId;
  text: string;
  note: string;
  /** `key: value`, keys in lower case (doc/adr/0032). */
  properties: Readonly<Record<string, string>>;
  parent: ItemId | null;
  children: ItemId[];
  collapsed: boolean;
  completed: boolean;
  updated: number;
  /** On a file item just made as a copy, until `takeFileCopies`: where its bytes come from. Never stored, sent or exported. */
  fileFrom?: FileSource;
}

/** Another item's file, or one stored by its SHA-256 before files were items (doc/adr/0133). */
export type FileSource = { item: ItemId } | { hash: string };

export interface FileCopy {
  to: ItemId;
  from: FileSource;
}

export interface Doc {
  items: Readonly<Record<ItemId, Item>>;
}

export const ROOT: ItemId = "root";

export const SETTINGS_ITEM: ItemId = "settings";
export const BOOKMARKS: ItemId = "bookmarks";
export const CAPTURE_TEMPLATES: ItemId = "capture-templates";
export const BOOKMARKS_ABOUT: ItemId = "about-bookmarks";
export const CAPTURE_TEMPLATES_ABOUT: ItemId = "about-capture-templates";
export const PLUGINS: ItemId = "plugins";
export const PLUGINS_ABOUT: ItemId = "about-plugins";
export const SHORTCUTS: ItemId = "shortcuts";
export const SHORTCUTS_ABOUT: ItemId = "about-shortcuts";
export const CLIENTS: ItemId = "clients";
export const CLIENTS_ABOUT: ItemId = "about-clients";
export const NAVIGATION: ItemId = "navigation";
export const HELP: ItemId = "help";
export const TRASH: ItemId = "trash";
export const WORD_IDS: ReadonlySet<ItemId> = new Set([SETTINGS_ITEM, BOOKMARKS, BOOKMARKS_ABOUT, CAPTURE_TEMPLATES, CAPTURE_TEMPLATES_ABOUT, PLUGINS, PLUGINS_ABOUT, SHORTCUTS, SHORTCUTS_ABOUT, CLIENTS, CLIENTS_ABOUT, NAVIGATION, HELP, TRASH]);

export type Part = "title" | "note" | "completed" | "properties" | "children";

interface Lines {
  text: string;
  children?: Lines[];
}

interface KeptItem {
  id: ItemId;
  parent: ItemId;
  title: string;
  columns?: string;
  madeWith?: Record<string, string>;
  /** What each child is asked to be, as a `children:` row under its `Checks:` would say (doc/adr/0135). */
  childShape?: string;
  about?: { id: ItemId; lines: Lines[] };
}

/**
 * The items that live in code (doc/adr/0070), in the order they sit in. A kept
 * item's title, note and completion are fixed, it cannot be deleted or moved
 * out of its parent, and its About, when it has one, is defined here and
 * read-only, never saved or synced (doc/adr/0066).
 */
const KEPT_ITEMS: KeptItem[] = [
  { id: SETTINGS_ITEM, parent: ROOT, title: "Settings" },
  {
    id: BOOKMARKS,
    parent: SETTINGS_ITEM,
    title: "Bookmarks",
    columns: "key",
    childShape: "link",
    about: {
      id: BOOKMARKS_ABOUT,
      lines: [
        { text: "Add a bookmark", children: [{ text: "Add an item here with a link to a page or a web address" }, { text: "Open the page, tap ⋯ and tap Bookmark this page" }] },
        { text: "Tap or click a bookmark's link to open its page; a web address opens in a new tab" },
        { text: "To give a bookmark a shortcut, write a digit from 1 to 9 in its key column" },
        { text: "Only a link is a bookmark: anything else is refused, or shows red when typed here" },
      ],
    },
  },
  {
    id: CAPTURE_TEMPLATES,
    parent: SETTINGS_ITEM,
    title: "Capture templates",
    columns: "capture key",
    about: {
      id: CAPTURE_TEMPLATES_ABOUT,
      lines: [
        {
          text: "What a template is",
          children: [{ text: "Each child with a capture property is a template, named by its text" }, { text: "Its children fill the page its target creates" }],
        },
        {
          text: "Properties you can use",
          children: [
            { text: "capture: where items go, a path or an item id; {date} is today, {tomorrow} the day after, {current-week} and {tomorrow-week} their weeks; missing pages are made" },
            { text: "capture also takes {current-weekday} and {tomorrow-weekday}: the weekday of today and of the day after, written like Friday" },
            { text: "key: the letter that picks this template" },
            { text: "ask: the properties the Capture dialog asks for, separated by spaces; grams=100 opens grams with 100" },
            { text: "at: top files new items first; without it they go last" },
            { text: "Any other property is set on the page the target creates" },
          ],
        },
        {
          text: "Keyboard shortcuts",
          children: [
            { text: "Ctrl-J N (⌘J N on a Mac), then the key: capture with that template" },
            { text: "Ctrl-J W (⌘J W), then the key: go to the template's target without capturing" },
          ],
        },
        {
          text: "Other ways in",
          children: [
            { text: "⋯ → Capture…, or Capture in Ctrl-K" },
            { text: "The address ?capture=Meal opens Capture with that template; adding &go goes to its target" },
            { text: 'outline capture "Oats" --template Meal --set kcal=300 from a shell' },
          ],
        },
      ],
    },
  },
  {
    id: CLIENTS,
    parent: SETTINGS_ITEM,
    title: "Clients",
    about: {
      id: CLIENTS_ABOUT,
      lines: [
        {
          text: "What a client is",
          children: [
            { text: "Each item here is a client: a device, a script or an assistant with a token of its own, named by its text" },
            { text: "Deleting a client's item revokes it; that cannot be undone once it has synced" },
          ],
        },
        {
          text: "Connecting one",
          children: [
            { text: "Add an item, tap Pairing code under it and enter the code on the new device under ⋯ → Sync…" },
            { text: "For the CLI, run outline pair with the code" },
            { text: "Tap Token for a client that only takes a header value; it is shown once" },
          ],
        },
        {
          text: "Properties you can use",
          children: [{ text: "manages: yes lets the client change what is under Clients" }, { text: "access: read stops the client from writing" }],
        },
        {
          text: "What a client reaches",
          children: [
            { text: "A child that starts with Only: and links an item limits the client to that item and what is under it" },
            { text: "A child that starts with Except: and links an item leaves it out" },
            { text: "Without such children the client reaches the whole outline" },
          ],
        },
      ],
    },
  },
  {
    id: PLUGINS,
    parent: SETTINGS_ITEM,
    title: "Plugins",
    columns: "plugin",
    about: {
      id: PLUGINS_ABOUT,
      lines: [
        {
          text: "What a plugin is",
          children: [{ text: "Each item with a plugin property is a plugin, named by that property" }, { text: "Its code is a js code block, in its note or in a code child" }],
        },
        {
          text: "What the code can do",
          children: [
            { text: "outline.command(label, action) adds a command to Ctrl-K" },
            { text: "outline.on(event, handler) answers added, moved, completed and changed, for changes made in this tab" },
            { text: "It reaches the item it runs on and what is under it: item, setText, setNote, setProperty, add, complete and toast" },
            { text: "It has no network and cannot read this device's storage or keys" },
          ],
        },
        {
          text: "Approval",
          children: [
            { text: "A plugin runs only on a trusted device, once its code is approved" },
            { text: "⋯ → Plugins shows each plugin's code, approves it and makes this device trusted" },
            { text: "Changing the code stops the plugin everywhere until a trusted device approves it again" },
          ],
        },
      ],
    },
  },
  {
    id: SHORTCUTS,
    parent: SETTINGS_ITEM,
    title: "Shortcuts",
    columns: "command",
    about: {
      id: SHORTCUTS_ABOUT,
      lines: [
        {
          text: "How the rows read",
          children: [
            { text: "Each row is one piece: Ctrl, Cmd or Alt, a key, or Mac or PC" },
            { text: "A key under Ctrl or Cmd is pressed with it; a key under a key is pressed after it" },
            { text: "Ctrl → j → s → t is Ctrl with j, then s, then t; let go of Ctrl after j" },
            { text: "Ctrl or Cmd comes first and Alt under it; Cmd is ⌘, so its keys work on a Mac only" },
          ],
        },
        {
          text: "How keys are named",
          children: [
            { text: "A key is the character it types: A is Shift with a, and 1 is whatever types 1 on your keyboard" },
            { text: "Shift with a key that types nothing is one row, as Shift+Tab or Shift+Backspace; Space is a key too" },
            { text: "The period and the brackets are read by where they sit, so Shift with . is the row Shift+." },
            { text: "A Mac or PC row under a key says what it runs on that machine instead" },
          ],
        },
        {
          text: "Setting a key",
          children: [
            { text: "The command column names what a key runs, as the palette shows it; none takes the key away" },
            { text: "Every key the app comes with is here; a row is saved in your outline once you change it" },
            { text: "A key the app keeps says why in its note" },
            { text: "A row that cannot be used is marked red, with the reason under its name" },
          ],
        },
      ],
    },
  },
  { id: NAVIGATION, parent: SETTINGS_ITEM, title: "Navigation", madeWith: { siblings: "names" } },
];

const HELP_HEADING: KeptItem = { id: HELP, parent: ROOT, title: "Help" };
const TRASH_HEADING: KeptItem = { id: TRASH, parent: ROOT, title: "Trash" };
const PAGES_MADE_HERE: readonly KeptItem[] = [HELP_HEADING, TRASH_HEADING];

function isPageMadeHere(id: ItemId): boolean {
  return PAGES_MADE_HERE.some((page) => page.id === id);
}

function keptItem(id: ItemId): KeptItem | undefined {
  return [...PAGES_MADE_HERE, ...KEPT_ITEMS].find((kept) => kept.id === id);
}

export function keptChildShape(id: ItemId): string | null {
  return keptItem(id)?.childShape ?? null;
}

function aboutOwner(id: ItemId): KeptItem | undefined {
  if (isHelpLine(id)) return HELP_HEADING;
  return KEPT_ITEMS.find((kept) => kept.about && (id === kept.about.id || id.startsWith(`${kept.about.id}-`)));
}

export function isAboutItem(id: ItemId): boolean {
  return aboutOwner(id) !== undefined;
}

/** Help, Trash and the lines that explain a kept item: on no server, and no place for an item of the outline. */
export function isMadeByTheApp(id: ItemId): boolean {
  return isPageMadeHere(id) || isAboutItem(id);
}

export function isKeptHeading(id: ItemId): boolean {
  return keptItem(id) !== undefined;
}

function isAboutHeading(id: ItemId): boolean {
  return aboutOwner(id)?.about?.id === id;
}

function isFixedInPlace(id: ItemId): boolean {
  return isMadeByTheApp(id) || (isKeptHeading(id) && keptItem(id)!.parent !== ROOT);
}

/** Why the item is read-only on this device though its outline would let it change, or null. */
type ReadOnlyHere = (id: ItemId) => string | null;

let readOnlyHere: ReadOnlyHere = () => null;

export function setReadOnlyHere(rule: ReadOnlyHere): void {
  readOnlyHere = rule;
}

export function isReadOnly(id: ItemId, part: Part): boolean {
  if (isMadeByTheApp(id) || readOnlyHere(id)) return true;
  if (isDefaultShortcutRow(id)) return part === "title" || (part === "note" && hasDefaultShortcutNote(id));
  return isKeptHeading(id) && (part === "title" || part === "note" || part === "completed");
}

const DEFAULT_KEY_STAYS = "A key the app comes with stays; none in its command column takes it away";

export function readOnlyNotice(id: ItemId): string {
  if (isPageMadeHere(id)) return `${keptItem(id)!.title} is read-only`;
  if (isHelpLine(id)) return "Help is read-only";
  const owner = aboutOwner(id);
  const here = owner ? null : readOnlyHere(id);
  if (here) return here;
  if (isDefaultShortcutRow(id)) return DEFAULT_KEY_STAYS;
  return owner ? `About ${owner.title} is read-only` : `${keptItem(id)?.title} is read-only`;
}

export function keptNotice(id: ItemId): string {
  if (isDefaultShortcutRow(id)) return DEFAULT_KEY_STAYS;
  if (isPageMadeHere(id)) return `${keptItem(id)!.title} stays`;
  return isAboutItem(id) ? readOnlyNotice(id) : `${keptItem(id)?.title} stays; empty it instead`;
}

export function keptStays(ids: ItemId[]): string {
  const heading = ids.find(isKeptHeading);
  if (heading) return `${keptItem(heading)!.title} stays`;
  return readOnlyNotice(ids.find((id) => isAboutItem(id) || isDefaultShortcutRow(id))!);
}

export function isKept(id: ItemId): boolean {
  return isKeptHeading(id) || isAboutItem(id) || isDefaultShortcutRow(id);
}

function keptParentOf(id: ItemId): ItemId | null {
  return keptItem(id)?.parent ?? defaultShortcutRows().get(id)?.parent ?? (aboutOwner(id)?.about?.id === id ? aboutOwner(id)!.id : null);
}

export function movesKeptOut(id: ItemId, parent: ItemId): boolean {
  const keptParent = keptParentOf(id);
  return keptParent !== null && keptParent !== parent;
}

const aboutItems: Record<ItemId, Item[]> = Object.fromEntries(
  KEPT_ITEMS.filter((kept) => kept.about).map((kept) => {
    const items: Item[] = [];
    const add = (id: ItemId, parent: ItemId, text: string, lines: Lines[]): void => {
      const children = lines.map((_, index) => `${id}-${index + 1}`);
      items.push({ ...blankItem(id, parent, text), children, collapsed: id === kept.about!.id, updated: 0 });
      lines.forEach((line, index) => add(children[index], id, line.text, line.children ?? []));
    };
    add(kept.about!.id, kept.id, `About ${kept.title}`, kept.about!.lines);
    return [kept.id, items];
  }),
);

/**
 * Help (doc/adr/0111): a page after Settings built from the table of settings,
 * with ids named after its sections and keys. All of it lives in code: it is
 * read-only, never saved or synced, and put back whenever it differs.
 */
const helpPage: { items: Item[]; settingLines: Set<ItemId> } = (() => {
  const items: Item[] = [];
  const settingLines = new Set<ItemId>();
  const add = (id: ItemId, parent: ItemId, text: string, extra: Partial<Item> = {}): Item => {
    const item = { ...blankItem(id, parent, text), updated: 0, ...extra };
    items.push(item);
    items.find((each) => each.id === parent)?.children.push(id);
    return item;
  };
  const addLines = (prefix: ItemId, parent: ItemId, lines: HelpLine[]): void =>
    lines.forEach((line, index) => {
      const id = `${prefix}-${index + 1}`;
      add(id, parent, line.text);
      addLines(id, id, line.children ?? []);
    });
  add(HELP, ROOT, "Help", { collapsed: true });
  for (const section of HELP_SECTIONS) {
    const sectionId = `${HELP}-${section.slug}`;
    add(sectionId, HELP, section.title, { note: section.does, collapsed: true });
    const rows = SETTING_ROWS.flatMap((row) => rowLines(row).filter((line) => line.section === section.slug).map((line) => ({ row, ...line })));
    const places = [...new Set([...rows.map(({ row }) => PLACE_NAMES[row.place]), ...(section.written ?? []).map((written) => written.place)])];
    if (places.length > 0) {
      const where = add(`${sectionId}-where`, sectionId, "Where you write it");
      for (const place of places) {
        const placeId = `${where.id}-${slugOf(place)}`;
        add(placeId, where.id, place);
        for (const { row, value, text } of rows.filter(({ row }) => PLACE_NAMES[row.place] === place)) {
          const lineId = `${sectionId}-${row.key}-${row.place}${value ? `-${slugOf(value.value)}` : ""}`;
          add(lineId, placeId, text);
          settingLines.add(lineId);
        }
        addLines(placeId, placeId, (section.written ?? []).find((written) => written.place === place)?.lines.map((text) => ({ text })) ?? []);
      }
    }
    if (section.writes) addLines(`${sectionId}-writes`, add(`${sectionId}-writes`, sectionId, "What the app writes").id, section.writes);
    if (section.example) addLines(`${sectionId}-example`, add(`${sectionId}-example`, sectionId, "Example", { collapsed: true }).id, section.example);
  }
  return { items, settingLines };
})();

const helpIds: ReadonlySet<ItemId> = new Set(helpPage.items.map((item) => item.id));

function slugOf(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
}

export function isHelpItem(id: ItemId): boolean {
  return helpIds.has(id);
}

export function isHelpLine(id: ItemId): boolean {
  return id !== HELP && helpIds.has(id);
}

export function isSettingLine(id: ItemId): boolean {
  return helpPage.settingLines.has(id);
}

/** Pages after Settings that live in code: Help with its lines, and Trash, whose page src/trashView.ts draws. */
const madeHere: readonly Item[] = [...helpPage.items, { ...blankItem(TRASH, ROOT, "Trash"), updated: 0 }];

/** The pages made here after Settings, or last at the top when there is no Settings yet; a line folded or unfolded keeps that. */
function withPagesMadeHere(items: Record<ItemId, Item>, put: (item: Item) => void): void {
  const root = items[ROOT];
  if (!root) return;
  for (const fixed of madeHere) {
    const shown = items[fixed.id];
    if (!shown || !sameAsMade(shown, fixed)) put({ ...fixed, collapsed: shown?.collapsed ?? fixed.collapsed });
  }
  const pages = PAGES_MADE_HERE.map((page) => page.id);
  const others = root.children.filter((child) => !pages.includes(child));
  const settingsAt = others.indexOf(SETTINGS_ITEM);
  const children = settingsAt === -1 ? [...others, ...pages] : [...others.slice(0, settingsAt + 1), ...pages, ...others.slice(settingsAt + 1)];
  if (!sameIds(root.children, children)) put({ ...root, children });
}

function sameAsMade(shown: Item, fixed: Item): boolean {
  return shown.text === fixed.text && shown.note === fixed.note && shown.parent === fixed.parent && !shown.completed && Object.keys(shown.properties).length === 0 && sameIds(shown.children, fixed.children);
}

export function withoutPagesMadeHere(doc: Doc): Doc {
  if (!madeHere.some((item) => doc.items[item.id])) return doc;
  const items = { ...doc.items };
  for (const item of madeHere) delete items[item.id];
  items[ROOT] = withChildrenSaved(doc.items[ROOT], items);
  return { items };
}

/** Settings and what lives under it made when missing, with their columns and properties the one time each is made. */
export function withSettingsItems(doc: Doc): Doc {
  if (KEPT_ITEMS.every((kept) => doc.items[kept.id])) return withKeptParts(doc);
  return withKeptParts(edit(doc, (d) => {
    for (const kept of KEPT_ITEMS.filter((made) => !doc.items[made.id])) {
      const properties: Record<string, string> = { ...(kept.columns ? { columns: kept.columns } : {}), ...kept.madeWith };
      d.adopt({ ...blankItem(kept.id, kept.parent, kept.title), properties });
      const siblings = d.write(kept.parent).children;
      siblings.splice(kept.id === SETTINGS_ITEM && doc.items[BOOKMARKS] ? Math.max(siblings.indexOf(BOOKMARKS), 0) : siblings.length, 0, kept.id);
    }
  }));
}

function leadingChildren(kept: KeptItem, items: Doc["items"]): ItemId[] {
  const kids = KEPT_ITEMS.filter((child) => child.parent === kept.id && items[child.id]).map((child) => child.id);
  return kept.about ? [kept.about.id, ...kids] : kids;
}

/**
 * What lives in code and not in the outline: each kept item's title, note and
 * completion, its place under its parent, and About with its lines, first
 * under its item. Put back whenever a document differs; About's folding is the
 * one thing it keeps.
 */
export function withKeptParts(doc: Doc): Doc {
  const items = { ...doc.items };
  let changed = false;
  const put = (item: Item): void => {
    items[item.id] = item;
    changed = true;
  };
  for (const kept of KEPT_ITEMS) {
    const item = items[kept.id];
    if (!item || !items[kept.parent] || item.parent === kept.parent) continue;
    const old = items[item.parent!];
    if (old) put({ ...old, children: old.children.filter((child) => child !== kept.id) });
    put({ ...items[kept.parent], children: [...items[kept.parent].children, kept.id] });
    put({ ...item, parent: kept.parent });
  }
  for (const kept of KEPT_ITEMS) {
    const item = items[kept.id];
    if (!item) continue;
    const note = isSealed(item.note) ? item.note : "";
    const leading = leadingChildren(kept, items);
    const children = [...leading, ...item.children.filter((child) => !leading.includes(child))];
    if (item.text !== kept.title || item.note !== note || item.completed || !sameIds(item.children, children)) {
      put({ ...item, text: kept.title, note, completed: false, children });
    }
    const aboutIntact = (aboutItems[kept.id] ?? []).every((fixed) => {
      const shown = items[fixed.id];
      return shown && shown.text === fixed.text && shown.note === "" && shown.parent === fixed.parent && !shown.completed && Object.keys(shown.properties).length === 0 && sameIds(shown.children, fixed.children);
    });
    if (!aboutIntact) for (const fixed of aboutItems[kept.id]) put({ ...fixed, collapsed: items[fixed.id]?.collapsed ?? fixed.collapsed });
  }
  withDefaultShortcutRows(items, put);
  withPagesMadeHere(items, put);
  return changed ? { items } : doc;
}

/** Every default key under Shortcuts, made as rows wherever the outline does not hold them yet; children the outline holds stay as they are. */
function withDefaultShortcutRows(items: Record<ItemId, Item>, put: (item: Item) => void): void {
  const shortcuts = items[SHORTCUTS];
  if (!shortcuts) return;
  const missingTop = topDefaultRows().filter((id) => !items[id]);
  if (missingTop.length > 0) put({ ...shortcuts, children: [...shortcuts.children, ...missingTop] });
  for (const [id, row] of defaultShortcutRows()) {
    const present = items[id];
    if (!present) put({ ...row, children: [...row.children] });
    else {
      const missing = row.children.filter((child) => !present.children.includes(child));
      const note = shortcutNote(row, present.note);
      if (missing.length || note !== present.note) put({ ...present, note, children: [...present.children, ...missing] });
    }
  }
}

/** The default rows saved: the ones changed, and every one above a row that is saved. */
function defaultRowsSaved(items: Doc["items"]): Set<ItemId> {
  const defaults = defaultShortcutRows();
  const saved = new Set<ItemId>();
  const save = (id: ItemId) => {
    for (let current: ItemId | null = id; current && defaults.has(current) && !saved.has(current); current = items[current]?.parent ?? null) saved.add(current);
  };
  for (const [id, row] of defaults) {
    const item = items[id];
    if (!item) continue;
    if (differsFromDefault(item, row)) save(id);
    if (item.children.some((child) => !defaults.has(child))) save(id);
  }
  return saved;
}

function differsFromDefault(item: Item, row: Item): boolean {
  const keys = Object.keys(item.properties);
  const sameProperties = keys.length === Object.keys(row.properties).length && keys.every((key) => item.properties[key] === row.properties[key]);
  return item.text !== row.text || item.note !== row.note || item.completed || item.parent !== row.parent || !sameProperties;
}

/** A write to a kept item's title, note or completion that code does not hold; a sealed note is how a private one syncs. */
export function contradictsKept(id: ItemId, field: string, value: unknown): boolean {
  const kept = keptItem(id);
  if (!kept) return false;
  if (field === "text") return value !== kept.title;
  if (field === "note") return value !== "" && !(typeof value === "string" && isSealed(value));
  if (field === "completed") return value !== false;
  return false;
}

function sameIds(a: ItemId[], b: ItemId[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

const listsAsSaved = new WeakMap<Item, Item>();

/** The document as saved and synced: without the parts that live in code, About and the default keys no one changed. */
export function withoutKeptAbouts(doc: Doc): Doc {
  return withoutAboutsOrDefaultKeys(withoutPagesMadeHere(doc));
}

function withoutAboutsOrDefaultKeys(doc: Doc): Doc {
  const withAbout = KEPT_ITEMS.filter((kept) => doc.items[kept.about?.id ?? ""]);
  const savedDefaults = doc.items[SHORTCUTS] ? defaultRowsSaved(doc.items) : new Set<ItemId>();
  const unsaved = doc.items[SHORTCUTS] ? [...defaultShortcutRows().keys()].filter((id) => doc.items[id] && !savedDefaults.has(id)) : [];
  if (withAbout.length === 0 && unsaved.length === 0) return doc;
  const items = { ...doc.items };
  for (const kept of withAbout) for (const fixed of aboutItems[kept.id]) delete items[fixed.id];
  for (const id of unsaved) delete items[id];
  for (const list of [...withAbout.map((kept) => kept.id), ...savedDefaults]) items[list] = withChildrenSaved(doc.items[list], items);
  if (items[SHORTCUTS] === doc.items[SHORTCUTS]) items[SHORTCUTS] = withChildrenSaved(doc.items[SHORTCUTS], items);
  return { items };
}

/** Compared by identity when saved (doc/adr/0002), so a list cut the same way twice is the same item. */
function withChildrenSaved(list: Item, items: Doc["items"]): Item {
  const children = list.children.filter((child) => items[child]);
  if (children.length === list.children.length) return list;
  const known = listsAsSaved.get(list);
  if (known && sameIds(known.children, children)) return known;
  const cut = { ...list, children };
  listsAsSaved.set(list, cut);
  return cut;
}

export interface ViewFilter {
  showCompleted: boolean;
  leavesOut?: (item: Item) => boolean;
}

function newId(): ItemId {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export function emptyDoc(): Doc {
  return { items: { [ROOT]: blankItem(ROOT, null) } };
}

/** A new item for `withItemsAdded`; plain, so not for a place under a private item. */
export function newItem(parent: ItemId, text: string, properties: Record<string, string>): Item {
  return { ...blankItem(newId(), parent, text), properties };
}

/** Each of `items` under its parent, after the sibling it follows in `order`, or last when `order` lacks it; one the outline already has stays as it is. */
export function withItemsAdded(doc: Doc, items: Item[], order: ItemId[] = []): Doc {
  return edit(doc, (d) => {
    for (const item of items) {
      if (doc.items[item.id]) continue;
      d.adopt(item);
      const siblings = d.write(item.parent!).children;
      siblings.splice(placeIn(siblings, item.id, order), 0, item.id);
    }
  });
}

/** `items` with the children they have, the first under `parent` after the sibling it follows in `order`, or last when `order` lacks it. */
export function withSubtree(doc: Doc, [top, ...inside]: Item[], parent: ItemId, order: ItemId[] = []): Doc {
  return edit(doc, (d) => {
    for (const item of [{ ...top, parent }, ...inside]) d.adopt(item);
    const siblings = d.write(parent).children;
    siblings.splice(placeIn(siblings, top.id, order), 0, top.id);
  });
}

function placeIn(siblings: ItemId[], id: ItemId, order: ItemId[]): number {
  if (!order.includes(id)) return siblings.length;
  const before = order.slice(0, order.indexOf(id));
  return siblings.findLastIndex((sibling) => before.includes(sibling)) + 1;
}

function blankItem(id: ItemId, parent: ItemId | null, text = ""): Item {
  return { id, text, note: "", properties: {}, parent, children: [], collapsed: false, completed: false, updated: Date.now() };
}

/** A new document grown by appending children; nothing in it is private yet, so every id is a plain one. */
export function buildDoc(grow: (root: Item, append: (parent: Item, text: string) => Item) => void): Doc {
  const root = blankItem(ROOT, null);
  const items: Record<ItemId, Item> = { [ROOT]: root };
  grow(root, (parent, text) => {
    const child = blankItem(newId(), parent.id, text);
    items[child.id] = child;
    parent.children.push(child.id);
    return child;
  });
  return { items };
}

/**
 * Copy-on-write view of a document: items are cloned the first time they are
 * written, so untouched items stay shared with the previous snapshot.
 */
class Draft {
  private items: Record<ItemId, Item>;
  private cloned = new Set<ItemId>();

  constructor(doc: Doc) {
    this.items = { ...doc.items };
  }

  read(id: ItemId): Item {
    const item = this.items[id];
    if (!item) throw new Error(`no item ${id}`);
    return item;
  }

  write(id: ItemId): Item {
    if (!this.cloned.has(id)) {
      const item = this.read(id);
      this.items[id] = { ...item, children: [...item.children], updated: Date.now() };
      this.cloned.add(id);
    }
    return this.items[id];
  }

  adopt(item: Item): void {
    this.items[item.id] = item;
    this.cloned.add(item.id);
  }

  create(parent: ItemId, index: number, text = ""): Item {
    const privateRoot = privateRootAtOrAbove(this.items, parent);
    const item = blankItem(privateRoot ? `${privateRoot}~${newId()}` : newId(), parent, text);
    this.items[item.id] = item;
    this.cloned.add(item.id);
    this.write(parent).children.splice(index, 0, item.id);
    return item;
  }

  detach(id: ItemId): void {
    const parent = this.read(id).parent!;
    const siblings = this.write(parent).children;
    siblings.splice(siblings.indexOf(id), 1);
  }

  attach(id: ItemId, parent: ItemId, index: number): void {
    this.write(parent).children.splice(index, 0, id);
    this.write(id).parent = parent;
  }

  removeSubtree(id: ItemId): void {
    for (const child of this.read(id).children) this.removeSubtree(child);
    this.forget(id);
  }

  forget(id: ItemId): void {
    delete this.items[id];
  }

  done(): Doc {
    return { items: this.items };
  }
}

function edit(doc: Doc, change: (draft: Draft) => void): Doc {
  const draft = new Draft(doc);
  change(draft);
  return draft.done();
}

// ---- private items (doc/adr/0029) ----------------------------------------------------

/**
 * A private item has a `private` property, or still holds items with its id
 * and "~": while the property is being changed it stays private, and only
 * `makePublic` ends it.
 */
function isPrivateRoot(items: Doc["items"], id: ItemId): boolean {
  const item = items[id];
  return privateKeyOf(item) !== null || item.children.some((child) => child.startsWith(`${id}~`));
}

export function isPrivateItem(doc: Doc, id: ItemId): boolean {
  return isPrivateRoot(doc.items, id);
}

/** The nearest private item at or above `id`; its descendants' ids start with its own and "~". */
function privateRootAtOrAbove(items: Doc["items"], id: ItemId | null): ItemId | null {
  for (let current = id; current; current = items[current].parent) {
    if (isPrivateRoot(items, current)) return current;
  }
  return null;
}

export function privateRootAbove(doc: Doc, id: ItemId): ItemId | null {
  return privateRootAtOrAbove(doc.items, doc.items[id]?.parent ?? null);
}

/**
 * Gives every item the id its place calls for: under a private item one
 * that starts with that item's id and "~", for one just made private or
 * moved in; elsewhere a public one, for one moved out. Links follow.
 */
export function withPrivateIds(doc: Doc, isFree = always): { doc: Doc; renamed: Map<ItemId, ItemId> } {
  const renamed = new Map<ItemId, ItemId>();
  const visit = (id: ItemId, root: ItemId | null) => {
    const rootHere = isPrivateRoot(doc.items, id) ? id : root;
    for (const child of doc.items[id].children) {
      if (isAboutItem(child)) continue;
      const keepsItsId = isKeptHeading(child) || isDefaultShortcutRow(child);
      if (!keepsItsId && rootHere && !child.startsWith(`${rootHere}~`)) renamed.set(child, `${rootHere}~${child}`);
      else if (!keepsItsId && !rootHere && child.includes("~")) renamed.set(child, publicIdFor(doc, child, isFree));
      visit(child, rootHere);
    }
  };
  visit(ROOT, null);
  return { doc: renameItems(doc, renamed), renamed };
}

/** Whether an item may take an id that is in no outline here, which another item had. */
type IsFree = (id: ItemId) => boolean;
const always: IsFree = () => true;

/** The item public again: its `private` property gone and everything under it with public ids. */
export function makePublic(doc: Doc, id: ItemId, isFree = always): Doc {
  const withoutLine = setItemProperty(doc, id, "private", "");
  const renamed = new Map<ItemId, ItemId>();
  const visit = (parent: ItemId) => {
    for (const child of withoutLine.items[parent].children) {
      if (child.startsWith(`${id}~`)) renamed.set(child, publicIdFor(withoutLine, child, isFree));
      visit(child);
    }
  };
  visit(id);
  return renameItems(withoutLine, renamed);
}

/** The id an item had before it was made private, or a fresh one if that is taken. */
function publicIdFor(doc: Doc, id: ItemId, isFree: IsFree): ItemId {
  const original = id.slice(id.lastIndexOf("~") + 1);
  return doc.items[original] || !isFree(original) ? newId() : original;
}

function renameItems(doc: Doc, renamed: Map<ItemId, ItemId>): Doc {
  if (renamed.size === 0) return doc;
  const newName = (id: ItemId | null) => (id === null ? null : (renamed.get(id) ?? id));
  const items: Record<ItemId, Item> = {};
  for (const item of Object.values(doc.items)) {
    const id = newName(item.id)!;
    items[id] = { ...(id === item.id ? item : copyOf(item)), id, parent: newName(item.parent), children: item.children.map((child) => newName(child)!), text: linksRenamed(item.text, renamed), note: linksRenamed(item.note, renamed) };
  }
  return { items };
}

/** The items of `renamed` with the links between them following their new ids. */
export function withLinksRenamed(doc: Doc, renamed: Map<ItemId, ItemId>): Doc {
  const items = { ...doc.items };
  for (const id of renamed.values()) {
    const { text, note, properties } = items[id];
    if (![text, note, ...Object.values(properties)].some((written) => written.includes("[[id:"))) continue;
    const following = Object.fromEntries(Object.entries(properties).map(([key, value]) => [key, linksRenamed(value, renamed)]));
    items[id] = { ...items[id], text: linksRenamed(text, renamed), note: linksRenamed(note, renamed), properties: following };
  }
  return { items };
}

function linksRenamed(text: string, renamed: Map<ItemId, ItemId>): string {
  if (!text.includes("[[id:")) return text;
  return text.replace(/\[\[id:([^\]\n]+)\]/g, (link, id: string) => (renamed.has(id) ? `[[id:${renamed.get(id)}]` : link));
}

export function indexInParent(doc: Doc, id: ItemId): number {
  const parent = doc.items[id].parent;
  return parent ? doc.items[parent].children.indexOf(id) : 0;
}

function previousShownSibling(doc: Doc, id: ItemId, filter: ViewFilter): ItemId | null {
  const siblings = shownChildren(doc, doc.items[id].parent!, filter);
  return siblings[siblings.indexOf(id) - 1] ?? null;
}

function nextShownSibling(doc: Doc, id: ItemId, filter: ViewFilter): ItemId | null {
  const siblings = shownChildren(doc, doc.items[id].parent!, filter);
  const index = siblings.indexOf(id);
  return index === -1 ? null : (siblings[index + 1] ?? null);
}

export type SiblingStep = 1 | -1;

export function shownSiblingsAndItself(doc: Doc, id: ItemId, filter: ViewFilter): ItemId[] {
  const parent = doc.items[id].parent;
  if (!parent) return [];
  return childrenInOrder(doc, parent).filter((sibling) => sibling === id || (isShown(doc, sibling, filter) && hasItsOwnPage(doc.items[sibling])));
}

function hasItsOwnPage(item: Item): boolean {
  return item.properties.mirror === undefined;
}

export function nearestShownSibling(doc: Doc, id: ItemId, step: SiblingStep, filter: ViewFilter): ItemId | null {
  const siblings = shownSiblingsAndItself(doc, id, filter);
  return siblings[siblings.indexOf(id) + step] ?? null;
}

export type SiblingHint = "names" | "counter";

export function siblingHint(doc: Doc): SiblingHint {
  return doc.items[NAVIGATION]?.properties.siblings?.trim().toLowerCase() === "counter" ? "counter" : "names";
}

export function isBlank(item: Item): boolean {
  return item.text === "" && item.note === "" && Object.keys(item.properties).length === 0 && item.children.length === 0;
}

export function ancestors(doc: Doc, id: ItemId): ItemId[] {
  const chain: ItemId[] = [];
  for (let current = doc.items[id]?.parent ?? null; current; current = doc.items[current].parent) chain.push(current);
  return chain.reverse();
}

export function isDescendant(doc: Doc, id: ItemId, ancestor: ItemId): boolean {
  return ancestors(doc, id).includes(ancestor);
}

export function isShown(doc: Doc, id: ItemId, filter: ViewFilter): boolean {
  const item = doc.items[id];
  return (filter.showCompleted || !item.completed) && !filter.leavesOut?.(item);
}

export function shownChildren(doc: Doc, id: ItemId, filter: ViewFilter): ItemId[] {
  return childrenInOrder(doc, id).filter((child) => isShown(doc, child, filter));
}

/** The children as shown: as written, open ones first where a page above says `:completed: last`, and in the order of keys under Shortcuts. */
export function childrenInOrder(doc: Doc, id: ItemId): ItemId[] {
  const children = doc.items[id].children;
  if (keepsRowsInOrder(doc, id)) return [...children].sort((a, b) => compareShortcutRows(doc.items[a], doc.items[b]));
  if (!completedLast(doc, id)) return children;
  const isCompleted = (child: ItemId) => doc.items[child].completed;
  return [...children.filter((child) => !isCompleted(child)), ...children.filter(isCompleted)];
}

/** Rows under Shortcuts are shown in the order of their keys, so moving one among its siblings is refused (doc/adr/0106). */
export const ROWS_IN_ORDER = "Rows under Shortcuts stay in alphabetical order";

export function keepsRowsInOrder(doc: Doc, id: ItemId): boolean {
  return id === SHORTCUTS || (isUnderShortcuts(doc, id) && !isAboutItem(id));
}

const completedLastByDoc = new WeakMap<Doc["items"], Map<ItemId, boolean>>();

function completedLast(doc: Doc, id: ItemId): boolean {
  const known = completedLastByDoc.get(doc.items) ?? new Map<ItemId, boolean>();
  completedLastByDoc.set(doc.items, known);
  const lookUp = (page: ItemId): boolean => {
    if (known.has(page)) return known.get(page)!;
    const { properties, parent } = doc.items[page];
    const placement = properties.completed;
    const answer = placement ? placement.toLowerCase() === "last" : parent !== null && lookUp(parent);
    known.set(page, answer);
    return answer;
  };
  return lookUp(id);
}

export function newChildIndex(doc: Doc, parent: ItemId): number {
  const isNewOnTop = doc.items[parent].properties.new?.toLowerCase() === "top";
  return isNewOnTop ? 0 : doc.items[parent].children.length;
}

export function isExpanded(doc: Doc, id: ItemId, filter: ViewFilter): boolean {
  return !doc.items[id].collapsed && shownChildren(doc, id, filter).length > 0;
}

/** Items in reading order under `top`, skipping collapsed subtrees. */
export function visibleOrder(doc: Doc, top: ItemId, filter: ViewFilter): ItemId[] {
  const order: ItemId[] = [];
  const walk = (id: ItemId) => {
    for (const child of shownChildren(doc, id, filter)) {
      order.push(child);
      if (!doc.items[child].collapsed) walk(child);
    }
  };
  walk(top);
  return order;
}

export function setText(doc: Doc, id: ItemId, text: string): Doc {
  if (doc.items[id].text === text || isReadOnly(id, "title")) return doc;
  return edit(doc, (d) => {
    d.write(id).text = text;
  });
}

export function setNote(doc: Doc, id: ItemId, note: string): Doc {
  if (doc.items[id].note === note || isReadOnly(id, "note")) return doc;
  return edit(doc, (d) => {
    d.write(id).note = note;
  });
}

// ---- properties (doc/adr/0032) ---------------------------------------------------------

/** Properties that set up the app rather than describe the item: shown muted, never offered as columns. */
export const SETTINGS = SETTING_KEYS;

/** Sets `key` to `value` on the item; an empty value removes it, and a key the sync server would refuse changes nothing. */
export function setItemProperty(doc: Doc, id: ItemId, key: string, value: string): Doc {
  const name = propertyKey(key);
  const written = value.trim();
  const current = doc.items[id].properties;
  if (!name || (current[name] ?? "") === written || isReadOnly(id, "properties")) return doc;
  const { [name]: _, ...others } = current;
  return edit(doc, (d) => {
    d.write(id).properties = written ? { ...others, [name]: written } : others;
  });
}

/** Moves `:key: value` lines out of the notes of `ids` (every item by default) into their properties, except the lines `refused` says no to; a code node's note is code and keeps them. */
export function liftNoteProperties(doc: Doc, ids: ItemId[] = Object.keys(doc.items), refused: (id: ItemId, key: string, value: string) => boolean = () => false): Doc {
  const lifted = ids.flatMap((id) => {
    const item = doc.items[id];
    if (!item || !item.note.includes(":") || sealedKeyOf(item.note) || isCodeNode(item)) return [];
    const { properties, rest } = splitPropertyLines(item.note, (key, value) => refused(id, key, value));
    return properties.size === 0 ? [] : [{ id, properties, rest }];
  });
  if (lifted.length === 0) return doc;
  return edit(doc, (d) => {
    for (const { id, properties, rest } of lifted) {
      const written = d.write(id);
      written.note = rest;
      written.properties = { ...written.properties, ...Object.fromEntries([...properties].filter(([, value]) => value !== "")) };
    }
  });
}

/** The tags of an item: those in its `tags` property, then any still written in its title. */
export function tagsOf(item: Item): string[] {
  return distinctTags([...tagsProperty(item), ...tagsWritten(item.text)]);
}

export function tagsProperty(item: Item): string[] {
  return (item.properties.tags ?? "").split(/\s+/).map((tag) => tag.replace(/^#+/, ""));
}

/** The title followed by its tags as `#a #b`, the form agents and exports read and write. */
export function titleWithTags(item: Item): string {
  const written = new Set(tagsWritten(item.text).map((tag) => tag.toLowerCase()));
  const lifted = tagsProperty(item).filter((tag) => tag !== "" && !written.has(tag.toLowerCase()));
  return [item.text, ...lifted.map((tag) => `#${tag}`)].filter(Boolean).join(" ");
}

export function withTagAdded(doc: Doc, id: ItemId, tag: string): Doc {
  const tags = distinctTags([...tagsProperty(doc.items[id]), tag.replace(/^#+/, "")]);
  return setItemProperty(doc, id, "tags", tags.join(" "));
}

export function withTagRemoved(doc: Doc, id: ItemId, tag: string): Doc {
  const removed = tag.replace(/^#+/, "").toLowerCase();
  const kept = tagsProperty(doc.items[id]).filter((present) => present !== "" && present.toLowerCase() !== removed);
  return setItemProperty(doc, id, "tags", kept.join(" "));
}

export function distinctTags(tags: string[]): string[] {
  const seen = new Set<string>();
  return tags.filter((tag) => tag !== "" && !seen.has(tag.toLowerCase()) && seen.add(tag.toLowerCase()));
}

/** Moves the #tags written in the title and note of `ids` (every item by default) into their `tags` property. A title that is only a tag keeps it, and a code node keeps its note. */
export function liftTags(doc: Doc, ids: ItemId[] = Object.keys(doc.items)): Doc {
  const lifted = ids.flatMap((id) => {
    const item = doc.items[id];
    if (!item || isReadOnly(id, "properties") || sealedKeyOf(item.note)) return [];
    const fromTitle = isReadOnly(id, "title") ? { rest: item.text, tags: [] } : isFileItem(item) ? takeTagsAfterName(item.text) : takeTags(item.text);
    const title = fromTitle.rest === "" ? { rest: item.text, tags: [] } : fromTitle;
    const fromNote = isReadOnly(id, "note") || isCodeNode(item) ? { note: item.note, tags: [] } : takeTagsFromNote(item.note);
    const taken = [...title.tags, ...fromNote.tags];
    if (taken.length === 0) return [];
    return [{ id, text: title.rest, note: fromNote.note, tags: distinctTags([...tagsProperty(item), ...taken]) }];
  });
  if (lifted.length === 0) return doc;
  return edit(doc, (d) => {
    for (const { id, text, note, tags } of lifted) {
      const written = d.write(id);
      written.text = text;
      written.note = note;
      written.properties = { ...written.properties, tags: tags.join(" ") };
    }
  });
}

/** Lines made of nothing but tags go with them. */
function takeTagsFromNote(note: string): { note: string; tags: string[] } {
  const lines = note.split("\n");
  const outside = isOutsideCode(lines);
  const tags: string[] = [];
  const kept = lines.flatMap((line, index) => {
    if (!outside[index]) return [line];
    const taken = takeTags(line);
    tags.push(...taken.tags);
    return taken.tags.length > 0 && taken.rest.trim() === "" ? [] : [taken.rest];
  });
  return { note: kept.join("\n"), tags };
}

/** The key a private item is sealed with: its `private` property where it is open, else the key its note names (doc/adr/0029). */
export function privateKeyOf(item: Item): string | null {
  return item.properties.private ?? (isCodeNode(item) ? sealedKeyOf(item.note) : privateKeyInNote(item.note));
}

/** An item shown as a board: its children are columns, theirs are cards (doc/adr/0031). */
export function isBoard(item: Item): boolean {
  return item.properties.view?.toLowerCase() === "board";
}

/** An item shown as a tree laid sideways: the title at the left, each level of children to the right of its parent. */
export function isSidewaysTree(item: Item): boolean {
  return item.properties.view?.toLowerCase() === "tree";
}

/** An item shown as a map: the title in the middle and its branches all around it. */
export function isMap(item: Item): boolean {
  return item.properties.view?.toLowerCase() === "map";
}

/** A page read as a document. The nearest of the page and the pages above it that has a view or columns decides. */
export function isRead(doc: Doc, page: ItemId): boolean {
  const deciding = [page, ...ancestors(doc, page).reverse()]
    .map((id) => doc.items[id].properties)
    .find(({ view, columns }) => view || columns);
  return deciding?.view?.toLowerCase() === "read";
}

export function setCollapsed(doc: Doc, id: ItemId, collapsed: boolean): Doc {
  if (doc.items[id].collapsed === collapsed) return doc;
  return edit(doc, (d) => {
    d.write(id).collapsed = collapsed;
  });
}

/** Items that fold: those with children, a picture or a video, which folds to its file name (doc/adr/0072), and a code node (doc/adr/0093). */
export function isFoldable(item: Item): boolean {
  return item.children.length > 0 || showsInPlace(fileOf(item)) || codeNodeOf(item) !== null;
}

export function setCollapsedEverywhere(doc: Doc, top: ItemId, collapsed: boolean): Doc {
  return edit(doc, (d) => {
    const walk = (id: ItemId) => {
      for (const child of d.read(id).children) {
        if (isFoldable(d.read(child)) && d.read(child).collapsed !== collapsed) {
          d.write(child).collapsed = collapsed;
        }
        walk(child);
      }
    };
    walk(top);
  });
}

export function foldableInside(doc: Doc, top: ItemId): ItemId[] {
  return doc.items[top].children.flatMap((child) => [...(isFoldable(doc.items[child]) ? [child] : []), ...foldableInside(doc, child)]);
}

export function everythingFoldedInside(doc: Doc, top: ItemId): boolean {
  return hasAFoldInside(doc, top) && !hasAnOpenFoldInside(doc, top);
}

function hasAFoldInside(doc: Doc, top: ItemId): boolean {
  return doc.items[top].children.some((child) => isFoldable(doc.items[child]) || hasAFoldInside(doc, child));
}

function hasAnOpenFoldInside(doc: Doc, top: ItemId): boolean {
  return doc.items[top].children.some((child) => (isFoldable(doc.items[child]) && !doc.items[child].collapsed) || hasAnOpenFoldInside(doc, child));
}

export function toggleCompleted(doc: Doc, id: ItemId): Doc {
  if (isReadOnly(id, "completed")) return doc;
  return edit(doc, (d) => {
    const item = d.write(id);
    item.completed = !item.completed;
  });
}

export function appendChild(doc: Doc, parent: ItemId, text = ""): { doc: Doc; id: ItemId } {
  return insertChild(doc, parent, doc.items[parent].children.length, text);
}

export function setFlags(doc: Doc, id: ItemId, flags: Partial<Pick<Item, "collapsed" | "completed" | "note" | "properties" | "fileFrom">>): Doc {
  const changes: [keyof typeof flags, Part][] = [["completed", "completed"], ["note", "note"], ["properties", "properties"]];
  if (changes.some(([flag, part]) => flag in flags && isReadOnly(id, part))) return doc;
  return edit(doc, (d) => {
    Object.assign(d.write(id), flags);
  });
}

/** Refused, it answers with the parent's own id, which every further change to it refuses too. */
export function insertChild(doc: Doc, parent: ItemId, index: number, text = ""): { doc: Doc; id: ItemId } {
  if (isReadOnly(parent, "children")) return { doc, id: parent };
  let id = "";
  const next = edit(doc, (d) => {
    id = d.create(parent, index, text).id;
  });
  return { doc: next, id };
}

export function insertShownChild(doc: Doc, parent: ItemId, index: number): { doc: Doc; id: ItemId } {
  const created = insertChild(doc, parent, index);
  if (created.id === parent) return created;
  return { doc: setCollapsed(created.doc, parent, false), id: created.id };
}

/**
 * Enter inside an item. The text after the caret moves to a new item, which
 * becomes the first child when the item's children are on screen, otherwise
 * the next sibling. Enter at the very start of a non-empty item opens a blank
 * item above instead, so the text being typed keeps its identity.
 */
export function split(
  doc: Doc,
  id: ItemId,
  offset: number,
  filter: ViewFilter,
  childrenShown = isExpanded(doc, id, filter),
): { doc: Doc; id: ItemId; focus: ItemId } {
  const item = doc.items[id];
  const parent = item.parent!;
  const index = indexInParent(doc, id);
  const cutsFixedText = isReadOnly(id, "title") && offset < item.text.length && !(offset === 0 && keptItem(id)?.parent === ROOT);
  if (cutsFixedText || (isAboutItem(id) && !isAboutHeading(id))) return { doc, id, focus: id };
  childrenShown = childrenShown && !isReadOnly(id, "children");

  if (offset === 0 && item.text.length > 0) {
    let created = "";
    const next = edit(doc, (d) => {
      created = d.create(parent, index).id;
    });
    return { doc: next, id: created, focus: id };
  }

  const head = item.text.slice(0, offset);
  const tail = item.text.slice(offset);
  let created = "";
  const next = edit(doc, (d) => {
    d.write(id).text = head;
    created = childrenShown
      ? d.create(id, 0, tail).id
      : d.create(parent, index + 1, tail).id;
  });
  return { doc: next, id: created, focus: created };
}

export function indent(doc: Doc, id: ItemId, filter: ViewFilter): Doc {
  const newParent = previousShownSibling(doc, id, filter);
  if (!newParent || isKept(id) || isMadeByTheApp(newParent)) return doc;
  return edit(doc, (d) => {
    d.detach(id);
    d.write(newParent).collapsed = false;
    d.attach(id, newParent, d.read(newParent).children.length);
  });
}

export function outdent(doc: Doc, id: ItemId, top: ItemId): Doc {
  const parent = doc.items[id].parent!;
  if (parent === top) return doc;
  const grandparent = doc.items[parent].parent!;
  if (movesKeptOut(id, grandparent) || isAboutItem(id)) return doc;
  return edit(doc, (d) => {
    d.detach(id);
    d.attach(id, grandparent, d.read(grandparent).children.indexOf(parent) + 1);
  });
}

export function moveUp(doc: Doc, id: ItemId, filter: ViewFilter): Doc {
  let target = previousShownSibling(doc, id, filter);
  while (target && isPageMadeHere(target)) target = previousShownSibling(doc, target, filter);
  if (!target || isFixedInPlace(target)) return doc;
  return moveTo(doc, id, doc.items[id].parent!, indexInParent(doc, target));
}

export function moveDown(doc: Doc, id: ItemId, filter: ViewFilter): Doc {
  let target = nextShownSibling(doc, id, filter);
  while (target && isPageMadeHere(target)) target = nextShownSibling(doc, target, filter);
  if (!target || isFixedInPlace(target)) return doc;
  return moveTo(doc, id, doc.items[id].parent!, indexInParent(doc, target) + 1);
}

/** Move `id` so it sits at `index` among `parent`'s current children. */
export function moveTo(doc: Doc, id: ItemId, parent: ItemId, index: number): Doc {
  if (id === parent || isDescendant(doc, parent, id)) return doc;
  if (movesKeptOut(id, parent) || isAboutItem(id) || isMadeByTheApp(parent)) return doc;
  if (doc.items[id].parent === parent && keepsRowsInOrder(doc, parent)) return doc;
  return edit(doc, (d) => {
    const oldParent = d.read(id).parent!;
    const oldIndex = d.read(oldParent).children.indexOf(id);
    const adjusted = oldParent === parent && oldIndex < index ? index - 1 : index;
    d.detach(id);
    d.attach(id, parent, adjusted);
  });
}

export function duplicate(doc: Doc, id: ItemId): { doc: Doc; id: ItemId } {
  const parent = doc.items[id].parent;
  if (isKept(id) || !parent || isReadOnly(parent, "children")) return { doc, id };
  return copyUnder(doc, id, parent, indexInParent(doc, id) + 1);
}

// ---- the files of copied items (doc/adr/0133) ---------------------------------------------

function copyOf(item: Item): Item {
  return { ...item, ...fileOfCopy(item) };
}

/** What a copy of `original` says of its file: that its bytes are the original's. */
function fileOfCopy(original: Item): Pick<Item, "fileFrom"> {
  if (original.fileFrom) return { fileFrom: original.fileFrom };
  return isFileItem(original) ? { fileFrom: { item: original.id } } : {};
}

/** The outline as it is kept, and the files its new items need copied. */
export function takeFileCopies(doc: Doc): { doc: Doc; copies: FileCopy[] } {
  const made = Object.values(doc.items).filter((item) => item.fileFrom);
  if (made.length === 0) return { doc, copies: [] };
  const items = { ...doc.items };
  for (const { fileFrom: _from, ...kept } of made) items[kept.id] = kept;
  return { doc: { items }, copies: made.map(({ id, fileFrom }) => ({ to: id, from: fileFrom! })) };
}

/** A copy of `source` and everything under it at `index` among `parent`'s children, leaving out the items `leftOut` names; refused, it answers with `parent`. */
export function copyUnder(doc: Doc, source: ItemId, parent: ItemId, index: number, leftOut: (item: Item) => boolean = () => false): { doc: Doc; id: ItemId } {
  if (isReadOnly(parent, "children")) return { doc, id: parent };
  let copyId = "";
  const next = edit(doc, (d) => {
    const copy = (sourceId: ItemId, parent: ItemId, index: number): ItemId => {
      const original = d.read(sourceId);
      const created = d.create(parent, index, original.text);
      Object.assign(created, { note: original.note, properties: original.properties, completed: original.completed, collapsed: original.collapsed, ...fileOfCopy(original) });
      original.children.filter((child) => !leftOut(d.read(child))).forEach((child, i) => copy(child, created.id, i));
      return created.id;
    };
    copyId = copy(source, parent, index);
  });
  return { doc: next, id: copyId };
}

/** Appends copies of `from`'s children, subtrees included, under `to`, passing every text, note and property value through `rewrite`; sealed items stay out. */
export function copyChildren(doc: Doc, from: ItemId, to: ItemId, rewrite: (text: string) => string): Doc {
  return edit(doc, (d) => {
    const copy = (sourceId: ItemId, parent: ItemId) => {
      const source = d.read(sourceId);
      if (isSealed(source.note)) return;
      const created = d.create(parent, d.read(parent).children.length, rewrite(source.text));
      Object.assign(created, {
        note: rewrite(source.note),
        properties: Object.fromEntries(Object.entries(source.properties).map(([key, value]) => [key, rewrite(value)])),
        completed: source.completed,
        collapsed: source.collapsed,
        ...fileOfCopy(source),
      });
      source.children.forEach((child) => copy(child, created.id));
    };
    d.read(from).children.forEach((child) => copy(child, to));
  });
}

/** Copies every top-level item of `source`, with its subtree, into a new item at the end of `doc`. */
export function appendOutline(doc: Doc, source: Doc, title: string): { doc: Doc; id: ItemId } {
  let id = "";
  const next = edit(doc, (d) => {
    const copy = (sourceId: ItemId, parent: ItemId, index: number) => {
      const original = source.items[sourceId];
      const created = d.create(parent, index, original.text);
      Object.assign(created, { note: original.note, properties: original.properties ?? {}, completed: original.completed, collapsed: original.collapsed, ...fileOfCopy(original) });
      original.children.forEach((child, i) => copy(child, created.id, i));
    };
    const holder = d.create(ROOT, d.read(ROOT).children.length, title);
    source.items[ROOT].children.forEach((child, i) => copy(child, holder.id, i));
    id = holder.id;
  });
  return { doc: next, id };
}

export function removeCompleted(doc: Doc, top: ItemId): { doc: Doc; count: number } {
  let count = 0;
  const next = edit(doc, (d) => {
    const walk = (id: ItemId) => {
      for (const child of [...d.read(id).children]) {
        if (d.read(child).completed && !isKept(child)) {
          count += 1;
          d.detach(child);
          d.removeSubtree(child);
        } else {
          walk(child);
        }
      }
    };
    walk(top);
  });
  return { doc: count > 0 ? next : doc, count };
}

export function remove(doc: Doc, id: ItemId): Doc {
  if (isKept(id)) return doc;
  return edit(doc, (d) => {
    d.detach(id);
    d.removeSubtree(id);
  });
}

/**
 * Backspace at the start of `id`: its text joins the end of `into`, its
 * children follow, and it disappears. Returns the caret offset inside `into`.
 */
export function mergeInto(doc: Doc, id: ItemId, into: ItemId): { doc: Doc; offset: number } {
  const source = doc.items[id];
  const offset = doc.items[into].text.length;
  if (isKept(id) || isKept(into)) return { doc, offset };
  const next = edit(doc, (d) => {
    const target = d.write(into);
    target.text += source.text;
    target.note = [target.note, source.note].filter(Boolean).join("\n");
    const intoIsParent = source.parent === into;
    const insertAt = intoIsParent ? target.children.indexOf(id) : target.children.length;
    d.detach(id);
    source.children.forEach((child, i) => d.attach(child, into, insertAt + i));
    if (source.children.length > 0) target.collapsed = false;
    d.forget(id);
  });
  return { doc: next, offset };
}

/*
 * Block operations act on the roots of a selection: selected items whose
 * ancestors are not selected, in reading order. A block moves as one, so if
 * its first (or, going down, last) item cannot move, nothing does.
 */

export function indentAll(doc: Doc, roots: ItemId[], filter: ViewFilter): Doc {
  if (roots.length === 0 || indent(doc, roots[0], filter) === doc) return doc;
  return roots.reduce((current, id) => indent(current, id, filter), doc);
}

export function outdentAll(doc: Doc, roots: ItemId[], top: ItemId): Doc {
  return [...roots].reverse().reduce((current, id) => outdent(current, id, top), doc);
}

export function moveAllUp(doc: Doc, roots: ItemId[], filter: ViewFilter): Doc {
  if (!areSiblings(doc, roots) || moveUp(doc, roots[0], filter) === doc) return doc;
  return roots.reduce((current, id) => moveUp(current, id, filter), doc);
}

export function moveAllDown(doc: Doc, roots: ItemId[], filter: ViewFilter): Doc {
  if (!areSiblings(doc, roots) || moveDown(doc, roots.at(-1)!, filter) === doc) return doc;
  return [...roots].reverse().reduce((current, id) => moveDown(current, id, filter), doc);
}

function areSiblings(doc: Doc, ids: ItemId[]): boolean {
  return ids.length > 0 && ids.every((id) => doc.items[id].parent === doc.items[ids[0]].parent);
}

export function completeAll(doc: Doc, roots: ItemId[]): Doc {
  if (roots.some((id) => isReadOnly(id, "completed"))) return doc;
  const completed = !roots.every((id) => doc.items[id].completed);
  return edit(doc, (d) => {
    for (const id of roots) d.write(id).completed = completed;
  });
}

export function removeAll(doc: Doc, roots: ItemId[]): Doc {
  if (roots.some(isKept)) return doc;
  return edit(doc, (d) => {
    for (const id of roots) {
      d.detach(id);
      d.removeSubtree(id);
    }
  });
}

export function selectionRoots(doc: Doc, selected: ItemId[]): ItemId[] {
  const set = new Set(selected);
  return selected.filter((id) => !ancestors(doc, id).some((ancestor) => set.has(ancestor)));
}

export function descendantCount(doc: Doc, id: ItemId): number {
  return doc.items[id].children.reduce((sum, child) => sum + 1 + descendantCount(doc, child), 0);
}

export function subtreeSize(doc: Doc, roots: ItemId[]): number {
  return roots.reduce((sum, id) => sum + 1 + descendantCount(doc, id), 0);
}
