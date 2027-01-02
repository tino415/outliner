import { ItemId } from "./model";
import { Replica } from "./sync/replica";

/*
 * What is deleted and not yet erased (doc/adr/0140), read out of a replica. The
 * server reads it too, so there is no DOM in here.
 */

export const TRASH_STAYS_MS = 30 * 24 * 60 * 60 * 1000;

/** The clock since which each item is gone: its own deletion, or that of an item above it, or its later move there. */
export function goneSince(replica: Replica): Map<ItemId, string> {
  const since = new Map<ItemId, string | null>();
  const find = (id: ItemId): string | null => {
    const { deleted, parent } = replica[id] ?? {};
    if (deleted?.value === true) since.set(id, deleted.clock);
    if (since.has(id)) return since.get(id)!;
    since.set(id, null);
    const above = typeof parent?.value === "string" ? find(parent.value) : null;
    since.set(id, above && later(above, parent!.clock));
    return since.get(id)!;
  };
  Object.keys(replica).forEach(find);
  return new Map([...since].filter((entry): entry is [ItemId, string] => entry[1] !== null));
}

/** Whether the item got another id inside an encrypted one, which takes the text off its old id right after deleting it. */
export function movedIntoPrivate(replica: Replica, item: ItemId): boolean {
  const { deleted, text } = replica[item] ?? {};
  return deleted?.value === true && text?.value === "" && text.clock > deleted.clock;
}

export function later(a: string, b: string): string {
  return a > b ? a : b;
}
