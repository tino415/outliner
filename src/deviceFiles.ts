import type { Doc, FileCopy, FileSource, ItemId } from "./model";
import { isSealed } from "./notes";
import { newDeviceId } from "./sync/clock";
import { Endpoint, SyncError } from "./sync/client";
import { copyFileOnServer, downloadFile, uploadFile } from "./sync/files";

/*
 * The bytes of file items on this device (doc/adr/0133), in IndexedDB under
 * the item's id: those attached here, which wait until the sync server holds
 * their item, and those fetched from it. A copy of a file whose bytes are not
 * here waits too, for the server to make it.
 */

interface FileHere {
  item: ItemId;
  type: string;
  blob: Blob;
  /** Not on the server yet. */
  waiting: boolean;
}

/** A file kept under its SHA-256, waiting for the migration to name its item. */
interface FileByHash {
  hash: string;
  type: string;
  blob: Blob;
  uploaded: boolean;
}

interface CopyWaiting {
  item: ItemId;
  from: FileSource;
}

export interface Surroundings {
  endpoint: () => Endpoint | null;
  uploadEndpoint: () => Endpoint | null;
  /** Whether the server holds the item as it is here, a file. */
  isSent: (item: ItemId) => boolean;
  /** The bytes of a file came, went up or turned out to be missing. */
  onChange: () => void;
  onSlowedDown: () => void;
  onRefused: (item: ItemId, reason: string) => void;
  onNotKept: (item: ItemId) => void;
}

let around: Surroundings | null = null;

export function bindDeviceFiles(surroundings: Surroundings): void {
  around = surroundings;
  otherTabs = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("outliner-lab:files");
  otherTabs?.addEventListener("message", () => void learnWhatIsHere());
  void queued(async () => {});
}

// ---- what the rows say -----------------------------------------------------------------

interface Known {
  here: Set<ItemId>;
  waiting: Set<ItemId>;
  copying: Set<ItemId>;
}

let known: Known | null = null;
let otherTabs: BroadcastChannel | null = null;

export function isWaitingToUpload(item: ItemId): boolean {
  return known?.waiting.has(item) ?? false;
}

export function isBeingCopied(item: ItemId): boolean {
  return known?.copying.has(item) ?? false;
}

/** Whether this device has looked and holds no bytes of the item. */
export function isMissingHere(item: ItemId): boolean {
  return known !== null && !known.here.has(item);
}

async function learnAndTellOtherTabs(): Promise<void> {
  otherTabs?.postMessage("changed");
  await learnWhatIsHere();
}

async function learnWhatIsHere(): Promise<void> {
  const kept = await allFiles();
  const items = (rows: { item: ItemId }[]) => new Set(rows.map(({ item }) => item));
  const next: Known = { here: items(kept), waiting: items(kept.filter((file) => file.waiting)), copying: items(await copies.all()) };
  const before = known;
  known = next;
  if (!before || (["here", "waiting", "copying"] as const).some((what) => !sameItems(before[what], next[what]))) around?.onChange();
}

function sameItems(a: Set<ItemId>, b: Set<ItemId>): boolean {
  return a.size === b.size && [...a].every((item) => b.has(item));
}

// ---- keeping and copying ---------------------------------------------------------------

/** Files whose write to IndexedDB is under way, or failed: they are read from here. */
const unwritten = new Map<ItemId, FileHere>();
let queue: Promise<void> = Promise.resolve();
let inQueue = 0;

/** Work on the stored files runs one after the other, so a copy finds the bytes kept just before it. */
function queued(work: () => Promise<void>): Promise<void> {
  inQueue++;
  queue = queue
    .then(work)
    .catch((error) => console.warn("files on this device", error))
    .then(() => (--inQueue === 0 ? learnAndTellOtherTabs() : undefined))
    .catch((error) => console.warn("files on this device", error));
  return queue;
}

/** Answers whether the file is stored, and not only held by this page. */
export async function keepFile(item: ItemId, blob: Blob, type: string): Promise<boolean> {
  const file = { item, type, blob, waiting: true };
  let stored = false;
  unwritten.set(item, file);
  await queued(async () => void (stored = await write(file)));
  return stored;
}

async function write(file: FileHere): Promise<boolean> {
  unwritten.set(file.item, file);
  try {
    await files.put(file);
    if (unwritten.get(file.item) === file) unwritten.delete(file.item);
    return true;
  } catch (error) {
    console.warn("file not kept", error);
    around?.onNotKept(file.item);
    return false;
  }
}

/** New items get the bytes of the files they copy: from this device when it holds them, else from the server. */
export function queueFileCopies(wanted: FileCopy[]): Promise<void> {
  if (wanted.length === 0) return queue;
  const note = COPIES_ASKED + newDeviceId();
  noteDown(note, wanted);
  return makeCopies(note, wanted);
}

function makeCopies(note: string, wanted: FileCopy[]): Promise<void> {
  return queued(async () => {
    for (const { to, from } of wanted) {
      const source = await bytesHere(from);
      const written = source !== undefined && (await write({ item: to, type: source.type, blob: source.blob, waiting: true }));
      if (!written) await copies.put({ item: to, from: (await sourceOfWaitingCopy(from)) ?? from });
    }
    localStorage.removeItem(note);
  });
}

/** A browser may drop the IndexedDB writes of a page that closes (doc/adr/0087), so the copies asked for stay noted in localStorage until they are made. */
const COPIES_ASKED = "outliner-lab:file-copies:";

function noteDown(note: string, wanted: FileCopy[]): void {
  try {
    localStorage.setItem(note, JSON.stringify(wanted));
  } catch (error) {
    console.warn("the copies to make do not fit in localStorage", error);
  }
}

/** Makes the copies a page that closed had only noted. */
export function makeNotedCopies(): void {
  for (const note of Object.keys(localStorage).filter((key) => key.startsWith(COPIES_ASKED))) {
    void makeCopies(note, JSON.parse(localStorage.getItem(note)!) as FileCopy[]);
  }
}

async function bytesHere(from: FileSource): Promise<FileHere | FileByHash | undefined> {
  return "item" in from ? fileHere(from.item) : byHash.get(from.hash);
}

async function sourceOfWaitingCopy(from: FileSource): Promise<FileSource | undefined> {
  return "item" in from ? (await copies.get(from.item))?.from : undefined;
}

/** The files kept by hash go under the items the server's migration makes of their links. The server cannot see into a private item, so a file in one goes up again. */
export function moveFilesByHash(moves: FileCopy[]): Promise<void> {
  return queued(async () => {
    for (const { to, from } of moves) {
      const kept = "hash" in from ? await byHash.get(from.hash) : undefined;
      if (kept && !(await fileHere(to))) await write({ item: to, type: kept.type, blob: kept.blob, waiting: !kept.uploaded || to.includes("~") });
    }
  });
}

export async function blobFor(item: ItemId): Promise<Blob | null> {
  if (!unwritten.has(item)) await queue;
  const local = await fileHere(item);
  if (local) return local.blob;
  const copy = await copies.get(item);
  const copied = copy && (await bytesHere(copy.from));
  if (copied) return copied.blob;
  const endpoint = around?.endpoint();
  if (!endpoint) return null;
  const from = copy && "item" in copy.from ? copy.from.item : item;
  const fetched = await downloadFile(endpoint, from).catch(() => null);
  if (fetched) void queued(() => keepFetched(item, fetched, copy !== undefined));
  return fetched;
}

async function keepFetched(item: ItemId, blob: Blob, waiting: boolean): Promise<void> {
  if (await fileHere(item)) return;
  await files.put({ item, type: blob.type, blob, waiting }).then(
    () => (waiting ? copies.remove(item) : undefined),
    (error) => console.warn("fetched file not kept", error),
  );
}

export async function sizeHere(item: ItemId): Promise<number | undefined> {
  return (await fileHere(item).catch(() => undefined))?.blob.size;
}

async function fileHere(item: ItemId): Promise<FileHere | undefined> {
  return unwritten.get(item) ?? (await files.get(item));
}

async function allFiles(): Promise<FileHere[]> {
  return [...(await files.all()).filter(({ item }) => !unwritten.has(item)), ...unwritten.values()];
}

// ---- uploading -------------------------------------------------------------------------

let uploading = false;
let uploadAgain = false;
let slowedDown = { token: "", until: 0 };
/** Refused for good: asked for again only after a reload. */
const refused = new Set<ItemId>();

/** One run at a time, so that no file goes to the server twice; a call during a run has it look once more. Answers whether the server took any. */
export async function uploadPendingFiles(): Promise<boolean> {
  uploadAgain = true;
  if (uploading) return false;
  uploading = true;
  let taken = 0;
  while (uploadAgain) {
    uploadAgain = false;
    await uploadEachPending(() => taken++).catch((error) => console.warn("file not uploaded yet", error));
  }
  uploading = false;
  return taken > 0;
}

async function uploadEachPending(onTaken: () => void): Promise<void> {
  await queue;
  const endpoint = around?.uploadEndpoint();
  if (!endpoint || (slowedDown.token === endpoint.token && Date.now() < slowedDown.until)) return;
  const mayGo = ({ item }: { item: ItemId }) => around!.isSent(item) && !refused.has(item);
  for (const file of (await allFiles()).filter((each) => each.waiting && mayGo(each))) await sendOne(endpoint, file.item, () => upload(endpoint, file).then(onTaken));
  for (const copy of (await copies.all()).filter(mayGo)) await sendOne(endpoint, copy.item, () => copyThere(endpoint, copy).then(onTaken));
}

async function upload(endpoint: Endpoint, file: FileHere): Promise<void> {
  await uploadFile(endpoint, file.item, file.type, file.blob);
  await queued(async () => void (await write({ ...file, waiting: false })));
}

/** A copy of a file the server does not have is given up: the row says so. */
async function copyThere(endpoint: Endpoint, { item, from }: CopyWaiting): Promise<void> {
  await copyFileOnServer(endpoint, item, from);
  await queued(() => copies.remove(item));
}

/** One file the server refuses keeps no other from going; a server that cannot be reached ends the run. */
async function sendOne(endpoint: Endpoint, item: ItemId, send: () => Promise<void>): Promise<void> {
  try {
    await send();
  } catch (error) {
    if (!(error instanceof SyncError) || error.status === undefined || error.status === 401 || error.status >= 500) throw error;
    if (error.retryAfter !== undefined) {
      slowedDown = { token: endpoint.token, until: Date.now() + error.retryAfter * 1000 };
      around!.onSlowedDown();
      throw error;
    }
    if (error.status === 409) return;
    refused.add(item);
    around!.onRefused(item, error.reason);
  }
}

// ---- letting go of what no item holds ----------------------------------------------------

const IN_USE = "outliner-files-in-use";

interface KeysInStores {
  files: ItemId[];
  copies: ItemId[];
  hashes: string[];
}

/** At a start no undo can bring an item back, so the files of items that are gone go too, unless another tab may still hold them. `doc` knows nothing of a file attached since, so only what was stored at the start may go. */
export function dropFilesOfGoneItems(doc: Doc): void {
  let atStart: KeysInStores = { files: [], copies: [], hashes: [] };
  void queued(async () => void (atStart = { files: await files.keys(), copies: await copies.keys(), hashes: await byHash.keys() }));
  void navigator.locks?.request(IN_USE, { ifAvailable: true }, (lock) => (lock ? queued(() => dropGone(doc, atStart)) : undefined)).finally(keepFilesForThisTab);
}

/** While this tab is open no other drops a file. */
export function keepFilesForThisTab(): void {
  void navigator.locks?.request(IN_USE, { mode: "shared" }, () => new Promise(() => {}));
}

async function dropGone(doc: Doc, atStart: KeysInStores): Promise<void> {
  const isGone = (item: ItemId) => !doc.items[item] && !isInsideSealed(doc, item);
  for (const item of atStart.files.filter(isGone)) await files.remove(item);
  for (const item of atStart.copies.filter(isGone)) await copies.remove(item);
  const isStillCopied = (await copies.all()).some(({ from }) => "hash" in from);
  if (isStillCopied || Object.values(doc.items).some((item) => isSealed(item.note))) return;
  for (const hash of atStart.hashes) await byHash.remove(hash);
}

/** Without the key this device cannot tell whether the item is still there. */
function isInsideSealed(doc: Doc, id: ItemId): boolean {
  const parts = id.split("~");
  return parts.some((_, count) => isSealed(doc.items[parts.slice(0, count).join("~")]?.note ?? ""));
}

// ---- IndexedDB ---------------------------------------------------------------------------

const FILES_OF_ITEMS = "outliner-lab-item-files";
/** Kept apart, so that a tab of an older version does not hold up the files of this one. */
const FILES_BY_HASH = "outliner-lab-files";

const filesOfItems = databaseOf(FILES_OF_ITEMS, { files: "item", copies: "item" });
const files = storeOf<FileHere>(filesOfItems, "files");
const copies = storeOf<CopyWaiting>(filesOfItems, "copies");
const filesByHash = databaseOf(FILES_BY_HASH, { files: "hash" });
const byHash = storeOf<FileByHash>(filesByHash, "files");

function databaseOf(name: string, stores: Record<string, string>): () => Promise<IDBDatabase> {
  let opened: Promise<IDBDatabase> | null = null;
  const open = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => {
        for (const [store, keyPath] of Object.entries(stores)) request.result.createObjectStore(store, { keyPath });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  return () => (opened ??= open());
}

function storeOf<T>(database: () => Promise<IDBDatabase>, name: string) {
  const run = async <R>(mode: IDBTransactionMode, ask: (store: IDBObjectStore) => IDBRequest<R>): Promise<R> => {
    const transaction = (await database()).transaction(name, mode);
    return new Promise((resolve, reject) => {
      const request = ask(transaction.objectStore(name));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? request.error);
    });
  };
  return {
    put: (value: T) => run("readwrite", (store) => store.put(value)),
    get: (key: string) => run<T | undefined>("readonly", (store) => store.get(key)),
    all: () => run<T[]>("readonly", (store) => store.getAll()),
    keys: () => run("readonly", (store) => store.getAllKeys()) as Promise<string[]>,
    remove: (key: string) => run("readwrite", (store) => store.delete(key)),
  };
}

export async function storedFileBytes(): Promise<number> {
  return (await bytesIn(filesOfItems)) + (await bytesIn(filesByHash));
}

/** One file at a time, so that no more than one is in memory. */
async function bytesIn(database: () => Promise<IDBDatabase>): Promise<number> {
  const store = (await database()).transaction("files").objectStore("files");
  return new Promise((resolve, reject) => {
    let sum = 0;
    const walking = store.openCursor();
    walking.onsuccess = () => {
      const cursor = walking.result;
      if (!cursor) return resolve(sum);
      sum += (cursor.value as { blob: Blob }).blob.size;
      cursor.continue();
    };
    walking.onerror = () => reject(walking.error);
  });
}
