import { Doc, ItemId, liftNoteProperties, liftTags, withoutKeptAbouts } from "./model";
import { problemWith } from "./checks";
import { Change, Field, Replica, diff, materialize, merge } from "./sync/replica";

/*
 * How the outline is stored changes only through a migration (doc/adr/0093):
 * a numbered function from an outline to an outline, appended to the list
 * and never edited once released. The schema of a build is the length of the
 * list. The sync server runs the migrations over its copy when it starts;
 * each device runs them once over its own outline after its first sync on a
 * new schema. README.md, "Migrations", has the rules for writing one.
 */

export type Migration = (doc: Doc) => Doc;

export const MIGRATIONS: readonly Migration[] = [liftWhatIsWrittenInText];

export const SCHEMA = MIGRATIONS.length;

export function migratedDoc(doc: Doc, from: number, migrations: readonly Migration[] = MIGRATIONS): Doc {
  return migrations.slice(from).reduce((migrated, migration) => migration(migrated), doc);
}

/** The changes each migration after `from` makes to the replica, merged into it as they are made. */
export function migrationChanges(replica: Replica, from: number, migrations: readonly Migration[] = MIGRATIONS): Change[] {
  return migrations.slice(from).flatMap((migration, index) => {
    const before = withoutKeptAbouts(materialize(replica));
    const after = withoutKeptAbouts(migration(before));
    const changes = stampedAfterTheirSource(diff(before, after, replica, () => ""), replica, after, from + index + 1);
    merge(replica, changes);
    return changes;
  });
}

/** Migration 1: the last lift of `:key: value` note lines and #tags over the whole outline; from here on text is lifted where it is written. */
export function liftWhatIsWrittenInText(doc: Doc): Doc {
  return liftWrittenText(doc, Object.keys(doc.items));
}

/** Lifts the items `after` changed or added since `before`, as leaving an editor does; the one still being typed in is lifted when its editor is left. */
export function liftWhatChanged(before: Doc, after: Doc, typingIn?: ItemId): Doc {
  return liftWrittenText(
    after,
    Object.keys(after.items).filter((id) => id !== typingIn && before.items[id] !== after.items[id]),
  );
}

function liftWrittenText(doc: Doc, ids: ItemId[]): Doc {
  return liftTags(
    liftNoteProperties(doc, ids, (id, key, value) => problemWith(doc, id, key, value) !== null),
    ids,
  );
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
