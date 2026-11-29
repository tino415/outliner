import { Doc, Item, ROOT, withoutKeptAbouts } from "./model";
import { propertyKey } from "./notes";
import { loaded } from "./loaded";
import { announceStored, onStoredElsewhere, readStored, reportSaveFailure, updateStored } from "./stateStore";
import { FoundCopy, UnsavedItems, hasOwnCopy, removeCopies, removeOwnCopy, writeOwnCopy } from "./unsavedCopy";

const PREFS_KEY = "outliner-lab:prefs:v1";

type Theme = "system" | "light" | "dark";
type TextSize = "small" | "medium" | "large";

export interface Prefs {
  theme: Theme;
  textSize: TextSize;
  showCompleted: boolean;
  /** Pages whose column view was switched on or off by hand; others follow their `:columns:` property. */
  columnPages: Record<string, boolean>;
}

export type AppearancePref = keyof Pick<Prefs, "theme" | "textSize">;

const defaultPrefs: Prefs = { theme: "system", textSize: "medium", showCompleted: true, columnPages: {} };

/** The outline as IndexedDB keeps it; `save` counts its writes, so a copy of unsaved items knows which outline it applies to (doc/adr/0087). */
interface StoredOutline extends Doc {
  save?: number;
}

interface Save {
  doc: Doc | null;
  save: number;
}

/** What this tab knows IndexedDB holds: the outline it last wrote or read there, and that write's number. */
let stored: Save = { doc: null, save: 0 };
let adoptedCopies: FoundCopy[] = [];

/**
 * The stored outline with the unsaved items of the tab that closed last laid
 * over it. A copy made from another save is dropped, and so is an older one,
 * as the outline a tab saves replaces the one before it.
 */
export function storedDoc(): Doc | null {
  const doc = loadDoc(loaded.doc);
  const save = (loaded.doc as StoredOutline | null)?.save ?? 0;
  stored = { doc, save };
  const newest = newestCopyOn(save);
  removeCopies(loaded.copies.filter((found) => found !== newest));
  adoptedCopies = newest ? [newest] : [];
  return newest ? withCopiedItems(doc, (newest.copy as UnsavedItems).items) : doc;
}

function newestCopyOn(save: number): FoundCopy | undefined {
  const applying = loaded.copies.filter(({ copy }) => copy.kind === "doc" && copy.saves.includes(save));
  return applying.sort((a, b) => (b.copy as UnsavedItems).copiedAt - (a.copy as UnsavedItems).copiedAt)[0];
}

function loadDoc(stored: unknown): Doc | null {
  if (!stored) return null;
  try {
    return normalizeDoc(stored as Doc);
  } catch (error) {
    console.error("stored outline is unreadable", error);
    return null;
  }
}

function withCopiedItems(doc: Doc | null, copied: UnsavedItems["items"]): Doc | null {
  const items = { ...doc?.items };
  for (const [id, item] of Object.entries(copied)) {
    if (item) items[id] = normalizeItem(item);
    else delete items[id];
  }
  return items[ROOT] ? { items } : doc;
}

export function parseDoc(raw: string): Doc {
  return normalizeDoc(JSON.parse(raw) as Doc);
}

function normalizeDoc(parsed: Doc): Doc {
  if (!parsed?.items?.[ROOT]) throw new Error("not an outline: no root item");
  return { items: Object.fromEntries(Object.entries(parsed.items).map(([id, item]) => [id, normalizeItem(item)])) };
}

function normalizeItem(item: Item): Item {
  return { ...item, properties: syncableProperties(item.properties ?? {}) };
}

/** Keys as the sync server takes them, in lower case; one it would refuse is left out. */
function syncableProperties(properties: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(properties).flatMap(([key, value]) => (propertyKey(key) && typeof value === "string" ? [[propertyKey(key)!, value]] : [])));
}

let unsavedDoc: Doc | null = null;
/** The write under way; its number is known once it has read the stored one, and only then can it commit. */
let writing: { doc: Doc; save: number | null } | null = null;
let writeDone: Promise<void> = Promise.resolve();

/** Starts writing at once, since a write begun while the page unloads may be dropped; edits made during a write are written together after it. */
export function saveDocSoon(doc: Doc): void {
  unsavedDoc = doc;
  void flushSave();
}

function discardPendingSave(): void {
  unsavedDoc = null;
}

export function flushSave(): Promise<void> {
  if (unsavedDoc && !writing) writeDone = saveDoc(unsavedDoc);
  return writeDone;
}

async function saveDoc(doc: Doc): Promise<void> {
  writing = { doc, save: null };
  let saved = false;
  try {
    await storeOutline(writing);
    stored = { doc, save: writing.save! };
    saved = true;
    if (unsavedDoc === doc) unsavedDoc = null;
    announceStored("doc");
    removeCopies(adoptedCopies.splice(0));
  } catch (error) {
    reportSaveFailure("outline", error);
  } finally {
    writing = null;
  }
  if (saved && hasOwnCopy("doc")) copyUnsavedDoc();
  if (saved && unsavedDoc) await flushSave();
}

async function storeOutline(write: { doc: Doc; save: number | null }): Promise<void> {
  await updateStored("doc", (current) => {
    write.save = ((current as StoredOutline | null)?.save ?? 0) + 1;
    return { ...withoutKeptAbouts(write.doc), save: write.save } satisfies StoredOutline;
  });
}

/**
 * Copies the items IndexedDB may not hold yet; removes the copy when it holds
 * them all. A write under way may still commit as the page unloads, so the
 * copy applies on that write's outline as well as on the one stored before it.
 * Until that write has read the stored number, its own is taken to be the next.
 */
export function copyUnsavedDoc(): void {
  const doc = unsavedDoc ?? writing?.doc;
  if (!doc || (doc === stored.doc && (!writing || writing.doc === doc))) return removeOwnCopy("doc");
  const bases: Save[] = writing ? [stored, { doc: writing.doc, save: writing.save ?? stored.save + 1 }] : [stored];
  writeOwnCopy({ kind: "doc", saves: bases.map((base) => base.save), items: itemsChangedSince(bases, doc), copiedAt: Date.now() });
}

/** Compared by identity: an edit replaces the items it changes and keeps the others (doc/adr/0002). */
function itemsChangedSince(bases: Save[], doc: Doc): UnsavedItems["items"] {
  const after = withoutKeptAbouts(doc).items;
  const before = bases.map((base) => (base.doc ? withoutKeptAbouts(base.doc).items : {}));
  const changed = Object.entries(after).filter(([id, item]) => before.some((items) => items[id] !== item));
  const removed = [...new Set(before.flatMap((items) => Object.keys(items)))].filter((id) => !after[id]).map((id) => [id, null]);
  return Object.fromEntries([...changed, ...removed]);
}

export function onDocChangedInAnotherTab(apply: (doc: Doc) => void, unless: () => boolean): void {
  onStoredElsewhere("doc", async () => {
    if (unless()) return;
    try {
      const value = (await readStored("doc")) as StoredOutline | undefined;
      if (!value || unless()) return;
      const incoming = normalizeDoc(value);
      discardPendingSave();
      stored = { doc: incoming, save: value.save ?? 0 };
      apply(incoming);
    } catch (error) {
      console.error("ignoring unreadable outline from another tab", error);
    }
  });
}

export function loadPrefs(): Prefs {
  try {
    return { ...defaultPrefs, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") };
  } catch {
    return { ...defaultPrefs };
  }
}

export function savePrefs(prefs: Prefs): void {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}
