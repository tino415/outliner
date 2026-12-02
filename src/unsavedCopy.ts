import { Item, ItemId } from "./model";
import { Change } from "./sync/replica";
import { newDeviceId } from "./sync/clock";
import { isOutdatedTab } from "./stateStore";

/*
 * What this tab has not stored in IndexedDB yet, copied to localStorage when
 * the page hides (doc/adr/0087). A browser may drop an IndexedDB write still
 * under way when the page unloads; it cannot drop a localStorage write. One
 * key per tab, read only at startup.
 */

/** The items that differ from the stored outlines numbered in `saves`, null for a removed one; they apply on any of them. */
export interface UnsavedItems {
  kind: "doc";
  saves: number[];
  items: Record<ItemId, Item | null>;
  copiedAt: number;
}

/** The changes queued for `server` that the sync state may not hold yet. */
export interface UnsentChanges {
  kind: "sync";
  server: string;
  pending: Change[];
}

export type UnsavedCopy = UnsavedItems | UnsentChanges;

export interface FoundCopy {
  key: string;
  copy: UnsavedCopy;
}

const PREFIX = "outliner-lab:unsaved:";
const OWN_KEY = PREFIX + newDeviceId();

/** A copy too big for localStorage is skipped and the one before it kept; the edits since may then be lost, as before. */
export function writeOwnCopy(copy: UnsavedCopy): void {
  if (isOutdatedTab()) return;
  try {
    localStorage.setItem(OWN_KEY, JSON.stringify(copy));
  } catch (error) {
    console.warn("the unsaved edit does not fit in localStorage", error);
  }
}

export function removeOwnCopy(kind: UnsavedCopy["kind"]): void {
  if (ownCopy()?.kind === kind) localStorage.removeItem(OWN_KEY);
}

export function hasOwnCopy(kind: UnsavedCopy["kind"]): boolean {
  return ownCopy()?.kind === kind;
}

function ownCopy(): UnsavedCopy | null {
  return parsed(localStorage.getItem(OWN_KEY));
}

export function everyCopy(): FoundCopy[] {
  const keys = Object.keys(localStorage).filter((key) => key.startsWith(PREFIX));
  return keys.flatMap((key) => {
    const copy = parsed(localStorage.getItem(key));
    if (copy) return [{ key, copy }];
    localStorage.removeItem(key);
    return [];
  });
}

export function removeCopies(found: FoundCopy[]): void {
  for (const { key } of found) localStorage.removeItem(key);
}

function parsed(raw: string | null): UnsavedCopy | null {
  try {
    const copy = JSON.parse(raw ?? "null") as UnsavedCopy | null;
    return isUnsavedItems(copy) || isUnsentChanges(copy) ? copy : null;
  } catch {
    return null;
  }
}

function isUnsavedItems(copy: UnsavedCopy | null): copy is UnsavedItems {
  return copy?.kind === "doc" && Array.isArray(copy.saves) && typeof copy.items === "object" && copy.items !== null && typeof copy.copiedAt === "number";
}

function isUnsentChanges(copy: UnsavedCopy | null): copy is UnsentChanges {
  return copy?.kind === "sync" && typeof copy.server === "string" && Array.isArray(copy.pending);
}
