/*
 * The outline and the sync state in IndexedDB (doc/adr/0048). localStorage
 * caps an origin at about 5 MB, which a large outline and its replica pass.
 * Values are stored as objects under one key each; tabs of one browser tell
 * each other what changed over a BroadcastChannel, since IndexedDB fires no
 * storage event.
 */

import { SCHEMA } from "./migrations";

export type StoredKey = "doc" | "sync";

export const REMOVE = Symbol("remove");
const DATABASE = "outliner-lab-state";
const STORE = "state";
const NEARLY_FULL = 0.8;
const FAILURE_SHOWN_EVERY_MS = 30_000;

export async function readStored(key: StoredKey): Promise<unknown> {
  const database = await opened();
  const value = await requested(database.transaction(STORE).objectStore(STORE).get(key));
  noticeNewerBuild(value);
  return value;
}

export async function writeStored(key: StoredKey, value: unknown): Promise<void> {
  await updateStored(key, () => value);
}

/** Reads, changes and writes one value in a single transaction, so no other tab writes in between; refused in a tab older than the stored value. */
export async function updateStored(key: StoredKey, change: (current: unknown) => unknown): Promise<void> {
  const database = await opened();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE, "readwrite");
    const store = transaction.objectStore(STORE);
    const reading = store.get(key);
    let refused = false;
    reading.onsuccess = () => {
      refused = noticeNewerBuild(reading.result);
      if (refused) return;
      const next = change(reading.result);
      if (next === REMOVE) store.delete(key);
      else store.put(next, key);
    };
    transaction.oncomplete = () => (refused ? reject(new OutdatedTabError()) : resolve());
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new DOMException("transaction aborted", "AbortError"));
  });
}

/** What a write in a tab older than the stored value fails with: nothing was written, so whatever the caller keeps for it stays. */
export class OutdatedTabError extends Error {
  constructor() {
    super("this tab is older than what is stored and writes nothing");
  }
}

let database: Promise<IDBDatabase> | null = null;

function opened(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

function requested<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// ---- other tabs ---------------------------------------------------------------------------

let channel: BroadcastChannel | null | undefined;

function tabs(): BroadcastChannel | null {
  channel ??= typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("outliner-lab:stored");
  return channel;
}

export function announceStored(key: StoredKey): void {
  tabs()?.postMessage(key);
}

export function onStoredElsewhere(key: StoredKey, handler: () => void): void {
  tabs()?.addEventListener("message", (event) => event.data === key && handler());
}

// ---- failures and the quota ---------------------------------------------------------------

type Stored = "outline" | "sync state";

let saveFailed: (what: Stored) => void = () => undefined;
const failureShownAt = new Map<Stored, number>();

export function onSaveFailed(handler: (what: Stored) => void): void {
  saveFailed = handler;
}

export function reportSaveFailure(what: Stored, error: unknown): void {
  if (error instanceof OutdatedTabError) return;
  console.error(`could not save ${what}`, error);
  if (Date.now() - (failureShownAt.get(what) ?? 0) < FAILURE_SHOWN_EVERY_MS) return;
  failureShownAt.set(what, Date.now());
  saveFailed(what);
}

/** Compares the outliner's own bytes, not the browser's usage, with the quota (doc/adr/0090). */
export async function warnWhenNearlyFull(storedFileBytes: () => Promise<number>, warn: () => void): Promise<void> {
  try {
    const quota = (await navigator.storage?.estimate?.())?.quota;
    if (!quota) return;
    const ownBytes = (await storedStateBytes()) + (await storedFileBytes());
    if (ownBytes / quota >= NEARLY_FULL) warn();
  } catch (error) {
    console.error("could not count the stored bytes", error);
  }
}

async function storedStateBytes(): Promise<number> {
  const values = await Promise.all((["doc", "sync"] as const).map(readStored));
  return values.reduce<number>((sum, value) => sum + utf8Length(JSON.stringify(value ?? null)), 0);
}

function utf8Length(text: string): number {
  return new Blob([text]).size;
}

// ---- a tab older than what another tab stored ------------------------------------------------

let outdated = false;
let whenOutdated: () => void = () => undefined;

/** Another tab of a newer build migrated the stored copy: this tab no longer saves, syncs or copies, so old-form text never replaces it (doc/adr/0094). */
export function isOutdatedTab(): boolean {
  return outdated;
}

export function onOutdatedTab(handler: () => void): void {
  whenOutdated = handler;
  if (outdated) handler();
}

function noticeNewerBuild(stored: unknown): boolean {
  const schema = (stored as { schema?: unknown } | null | undefined)?.schema;
  if (!outdated && typeof schema === "number" && schema > SCHEMA) {
    outdated = true;
    whenOutdated();
  }
  return outdated;
}
