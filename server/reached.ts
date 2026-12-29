import { CLIENTS, ItemId, ROOT } from "../src/model";
import { EVERYTHING, NamedReach, Reach, named, reaches } from "../src/sync/reach";
import { Change, Field, FieldValue, Replica, effectiveParents } from "../src/sync/replica";

/*
 * What a limited client gets of the outline and what it may change in it
 * (doc/adr/0132).
 */

const PATH_FIELDS: Field[] = ["text", "parent", "position"];
const PLACE_FIELDS: Field[] = ["parent", "position", "deleted"];
/** A change to one of these can take an item out of a reach or bring one in, wherever the item is. */
const FIELDS_THAT_MOVE_A_REACH: Field[] = ["parent", "deleted"];

/** The outline at one moment, with the tree its fields make. */
export class Snapshot {
  private parents: Map<ItemId, ItemId>;

  constructor(private replica: Replica) {
    this.parents = effectiveParents(replica);
  }

  parentOf = (item: ItemId): ItemId | undefined => this.parents.get(item);

  liveItems(): ItemId[] {
    return [ROOT, ...this.parents.keys()];
  }

  clientRows(): ItemId[] {
    return this.liveItems().filter((item) => this.parentOf(item) === CLIENTS);
  }

  /** Whether the item is live and hangs from the root. */
  isPlaced(item: ItemId): boolean {
    return reaches(EVERYTHING, this.parentOf, item);
  }

  isAbove(item: ItemId, below: ItemId): boolean {
    return !reaches({ only: "everything", except: [item] }, this.parentOf, below) && item !== below;
  }

  holds(item: ItemId): boolean {
    return this.replica[item] !== undefined;
  }

  isDeleted(item: ItemId): boolean {
    return this.read(item, "deleted") === true;
  }

  read(item: ItemId, field: Field): FieldValue | undefined {
    return this.replica[item]?.[field]?.value;
  }

  changesOf(item: ItemId, fields = Object.keys(this.replica[item] ?? {}) as Field[]): Change[] {
    return fields.flatMap((field) => {
      const written = this.replica[item]?.[field];
      return written ? [{ item, field, ...written }] : [];
    });
  }
}

/** The part of one snapshot that one client reaches; what is under Clients is never in it. */
export class Reached {
  private reach: Reach;
  private items?: ItemId[];
  private path?: ItemId[];

  constructor(
    private outline: Snapshot,
    private rules: Reach,
  ) {
    this.reach = { ...rules, except: [...rules.except, ...outline.clientRows()] };
  }

  has(item: ItemId): boolean {
    return reaches(this.reach, this.outline.parentOf, item);
  }

  named(): NamedReach {
    return named(this.rules, this.outline.parentOf, this.outline.clientRows());
  }

  /** Every field of what is reached, and of the items on the path above it only what names and places them. */
  changes(): Change[] {
    return [...this.reachedItems().flatMap((item) => this.outline.changesOf(item)), ...this.pathItems().flatMap((item) => this.outline.changesOf(item, PATH_FIELDS))];
  }

  /** Whether what the client holds may differ after the change; `row` is its own row under Clients. */
  isToldOf({ item, field }: Change, row: ItemId): boolean {
    if (FIELDS_THAT_MOVE_A_REACH.includes(field) || this.has(item)) return true;
    if (item === row || this.outline.isAbove(row, item)) return true;
    return PATH_FIELDS.includes(field) && this.pathItems().includes(item);
  }

  /** The items of a batch that keep the client from sending it, `next` being the outline as the batch leaves it. */
  refusedIn(sent: ItemId[], next: Snapshot): ItemId[] {
    const after = new Reached(next, this.rules);
    const items = [...new Set(sent)];
    const lost = this.rules.except.filter((item) => this.outline.isPlaced(item) && !next.isPlaced(item));
    const refused = (item: ItemId) => !this.mayTouch(item, after) || !this.mayPlace(item, after) || (next.isDeleted(item) && lost.some((below) => this.outline.isAbove(item, below)));
    return items.filter(refused);
  }

  private mayTouch(item: ItemId, after: Reached): boolean {
    return (!this.outline.holds(item) || this.has(item)) && (after.outline.isDeleted(item) || after.has(item));
  }

  /** Placing, moving or deleting an item changes its parents too, and what a rule links stays where it is. */
  private mayPlace(item: ItemId, after: Reached): boolean {
    const place = (outline: Snapshot) => JSON.stringify(PLACE_FIELDS.map((field) => outline.read(item, field) || null));
    if (place(this.outline) === place(after.outline)) return true;
    const parents = [this.outline, after.outline].map((outline) => outline.read(item, "parent")).filter((parent) => typeof parent === "string");
    return !this.isRoot(item) && parents.every((parent) => this.mayTouch(parent, after));
  }

  private isRoot(item: ItemId): boolean {
    return this.rules.only !== "everything" && this.rules.only.includes(item);
  }

  private reachedItems(): ItemId[] {
    return (this.items ??= this.outline.liveItems().filter((item) => this.has(item)));
  }

  private pathItems(): ItemId[] {
    return (this.path ??= this.itemsAboveReached());
  }

  private itemsAboveReached(): ItemId[] {
    const reached = new Set(this.reachedItems());
    const path = new Set<ItemId>();
    for (const item of reached) {
      for (let above = this.outline.parentOf(item); above !== undefined && !reached.has(above) && !path.has(above); above = this.outline.parentOf(above)) path.add(above);
    }
    return [...path];
  }
}
