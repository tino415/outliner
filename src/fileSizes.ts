import { Doc, ItemId } from "./model";
import { isFileItem } from "./nodeTypes";
import { Endpoint } from "./sync/client";
import { listFiles } from "./sync/files";

/** The files the server last said it holds, and which of the outline's it said it does not. */

const ASK_AGAIN_AFTER_MS = 30_000;

let sizes = new Map<ItemId, number>();
let missing = new Set<ItemId>();
let sizesFrom = "";
let askedAt = Number.NEGATIVE_INFINITY;
let asking = false;

export function fileSizeOf(item: ItemId): number | undefined {
  return sizes.get(item);
}

export function isMissingOnServer(item: ItemId): boolean {
  return missing.has(item);
}

/** A file this device sent changes what the server holds. */
export function askForFileSizesAgain(): void {
  askedAt = Number.NEGATIVE_INFINITY;
}

export async function learnedNewFileSizes(doc: Doc, endpoint: Endpoint): Promise<boolean> {
  const sameServer = endpoint.server === sizesFrom;
  if (asking || (sameServer && (performance.now() - askedAt < ASK_AGAIN_AFTER_MS || !fileItemsOf(doc).some((id) => !sizes.has(id))))) return false;
  asking = true;
  askedAt = performance.now();
  try {
    const learned = new Map((await listFiles(endpoint)).map(({ item, size }) => [item, size]));
    const lacking = new Set(fileItemsOf(doc).filter((id) => !learned.has(id)));
    sizesFrom = endpoint.server;
    const changed = learned.size !== sizes.size || [...learned].some(([item, size]) => sizes.get(item) !== size) || lacking.size !== missing.size || [...lacking].some((id) => !missing.has(id));
    sizes = learned;
    missing = lacking;
    return changed;
  } catch {
    return false;
  } finally {
    asking = false;
  }
}

function fileItemsOf(doc: Doc): ItemId[] {
  return Object.values(doc.items).filter(isFileItem).map(({ id }) => id);
}
