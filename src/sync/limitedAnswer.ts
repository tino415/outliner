import { ItemId, ROOT } from "../model";
import { NamedReach, reaches } from "./reach";
import { Change, Replica, effectiveParents, emptyReplica, merge } from "./replica";

/*
 * A limited answer is all this device reaches (doc/adr/0132), so what it lacks
 * goes from the device, and with it the changes the server would refuse.
 */

export interface Left {
  pending: Change[];
  /** Whether an item, or something of one, was taken off the device. */
  tookSomething: boolean;
}

/**
 * Cuts `replica`, into which `answer` is merged already, down to what the
 * answer holds and what this device made and has not sent. An item on the path
 * above the reach keeps what the answer says of it and its folding here. A
 * deleted item in the answer stays whole, as it is in the trash (doc/adr/0140);
 * of any other one only the deletion is kept.
 */
export function leaveOnlyWhatIsReached(replica: Replica, pending: Change[], answer: Change[], only: NamedReach["only"]): Left {
  const answered = emptyReplica();
  merge(answered, answer);
  const parents = effectiveParents(answered);
  const parentOf = (item: ItemId) => parents.get(item) ?? placeBeforeDeletion(answered, item);
  const isInReach = (item: ItemId) => (item === ROOT || Boolean(answered[item])) && reaches({ only, except: [] }, withoutCycles(parentOf), item);

  const unsent = new Set(pending.map(({ item, field, clock }) => keyOf(item, field, clock)));
  const isMadeHere = (item: ItemId) => Object.entries(replica[item]).every(([field, written]) => unsent.has(keyOf(item, field, written!.clock)));
  const isKept = (item: ItemId, below: ItemId[] = []): boolean => {
    if (isInReach(privateRootOf(item))) return true;
    if (!replica[item] || below.includes(item) || !isMadeHere(item)) return false;
    const parent = replica[item].parent?.value;
    return typeof parent === "string" && isKept(parent, [...below, item]);
  };

  const lost = new Set(Object.keys(replica).filter((item) => !isKept(item)));
  let tookSomething = false;
  for (const item of lost) {
    const { collapsed, ...held } = replica[item];
    const isDeletedOnServer = held.deleted?.value === true && !unsent.has(keyOf(item, "deleted", held.deleted.clock));
    const left = answered[item] ?? (isDeletedOnServer ? { deleted: held.deleted } : null);
    if (left) replica[item] = { ...left, ...(answered[item] && collapsed ? { collapsed } : {}) };
    else delete replica[item];
    tookSomething ||= held.deleted?.value !== true && valuesIn(held) !== valuesIn(left ?? {});
  }
  return { pending: pending.filter((change) => !lost.has(change.item)), tookSomething };
}

/** The state of another tab may hold a deletion that is not sent yet. */
function placeBeforeDeletion(replica: Replica, item: ItemId): ItemId | undefined {
  const { parent, deleted } = replica[item] ?? {};
  return deleted?.value === true && typeof parent?.value === "string" ? parent.value : undefined;
}

/** Crossing moves of items deleted since can leave them in a cycle, which ends here where it would start over. */
function withoutCycles(parentOf: (item: ItemId) => ItemId | undefined): (item: ItemId) => ItemId | undefined {
  const passed = new Set<ItemId>();
  return (item) => (passed.has(item) ? undefined : (passed.add(item), parentOf(item)));
}

function privateRootOf(item: ItemId): ItemId {
  return item.split("~")[0];
}

function keyOf(item: ItemId, field: string, clock: string): string {
  return [item, field, clock].join("\u0000");
}

/** Everything but the folding, which is this device's own on an item it may not write. */
function valuesIn({ collapsed: _, ...fields }: Replica[ItemId]): string {
  return JSON.stringify(Object.entries(fields).map(([field, written]) => [field, written!.value]).sort());
}
