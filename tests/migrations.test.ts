import { describe, expect, it } from "vitest";
import { Doc, ItemId, ROOT } from "../src/model";
import { MIGRATIONS, Migration, SCHEMA, liftWhatChanged, liftWhatIsWrittenInText, migrationChanges } from "../src/migrations";
import { Clock } from "../src/sync/clock";
import { Change, Replica, materialize, merge } from "../src/sync/replica";

const sealedNote = "🔒private:1:home:QUJDRA==";

function itemFields(item: ItemId, fields: { text?: string; note?: string; parent?: ItemId; position?: string }, clock: string): Change[] {
  const { text = "", note = "", parent = ROOT, position = "a" } = fields;
  return [
    { item, field: "text", value: text, clock },
    { item, field: "note", value: note, clock },
    { item, field: "parent", value: parent, clock },
    { item, field: "position", value: position, clock },
  ];
}

function replicaOf(...changes: Change[][]): Replica {
  const replica: Replica = {};
  merge(replica, changes.flat());
  return replica;
}

function changeTo(changes: Change[], item: ItemId, field: string): Change | undefined {
  return changes.find((change) => change.item === item && change.field === field);
}

const source = new Clock("phone", () => 1_700_000_000_000).tick();

describe("the stamp of a migrated field", () => {
  it("sorts after the clock the field had and before a later tick of any device", () => {
    const replica = replicaOf(itemFields("a", { text: "Buy milk #errand" }, source));
    const migrated = changeTo(migrationChanges(replica, 0), "a", "text")!;
    expect(migrated.value).toBe("Buy milk");
    expect(migrated.clock > source).toBe(true);
    for (const device of ["0", "phone", "zzzzzzzz.zzzzzzzz"]) {
      const later = new Clock(device, () => 1_700_000_000_000);
      later.observe(source);
      expect(later.tick() > migrated.clock).toBe(true);
    }
  });

  it("loses to an edit stamped after the source write, merged in either order", () => {
    const later = new Clock("laptop", () => 1_700_000_000_000);
    later.observe(source);
    const edit: Change = { item: "a", field: "text", value: "Buy oat milk #errand", clock: later.tick() };
    const migrated = migrationChanges(replicaOf(itemFields("a", { text: "Buy milk #errand" }, source)), 0);

    const editFirst = replicaOf(itemFields("a", { text: "Buy milk #errand" }, source), [edit]);
    merge(editFirst, migrated);
    const editLast = replicaOf(itemFields("a", { text: "Buy milk #errand" }, source), migrated);
    merge(editLast, [edit]);

    expect(editFirst.a.text!.value).toBe("Buy oat milk #errand");
    expect(editLast.a.text!.value).toBe("Buy oat milk #errand");
  });
});

describe("migrationChanges", () => {
  it("yields no changes for a replica already at SCHEMA", () => {
    const replica = replicaOf(itemFields("a", { text: "Buy milk #errand" }, source));
    expect(migrationChanges(replica, SCHEMA)).toEqual([]);
  });

  it("merges each migration's changes into the replica as it goes", () => {
    const replica = replicaOf(itemFields("a", { text: "Buy milk #errand" }, source));
    migrationChanges(replica, 0);
    expect(replica.a.text!.value).toBe("Buy milk");
    expect(replica.a["prop:tags"]!.value).toBe("errand");
  });

  it("stamps a child a migration adds from its parent's fields, and a second run adds no twin", () => {
    const addsAChild: Migration = (doc) => withChild(doc, "a", "a-m2-0", "Added");
    const migrations = [...MIGRATIONS, addsAChild];
    const replica = replicaOf(itemFields("a", { text: "Parent" }, source));

    const first = migrationChanges(replica, SCHEMA, migrations);
    const second = migrationChanges(replica, SCHEMA, migrations);

    expect(changeTo(first, "a-m2-0", "text")!.clock).toBe(`${source}+0002`);
    expect(second).toEqual([]);
    expect(materialize(replica).items.a.children).toEqual(["a-m2-0"]);
  });
});

describe("migration 1", () => {
  it("moves a #tag of a title and a :key: value line of a note into properties", () => {
    const doc = materialize(replicaOf(itemFields("a", { text: "Buy milk #errand", note: ":effort: 1h\nfrom the corner shop" }, source)));
    const migrated = liftWhatIsWrittenInText(doc).items.a;
    expect(migrated.text).toBe("Buy milk");
    expect(migrated.note).toBe("from the corner shop");
    expect(migrated.properties).toEqual({ tags: "errand", effort: "1h" });
  });

  it("changes nothing run a second time, and leaves a sealed note as it is", () => {
    const replica = replicaOf(itemFields("a", { text: "Buy milk #errand" }, source), itemFields("p", { text: "Diary #private", note: sealedNote, position: "b" }, source));
    migrationChanges(replica, 0);
    const once = materialize(replica);
    expect(liftWhatIsWrittenInText(once)).toBe(once);
    expect(once.items.p.text).toBe("Diary #private");
    expect(once.items.p.note).toBe(sealedNote);
  });
});

describe("liftWhatChanged", () => {
  it("lifts the items a write changed, leaving the one being typed in and the unchanged ones as they are", () => {
    const before = materialize(replicaOf(itemFields("a", { text: "Old #a" }, source), itemFields("b", { text: "Typing" }, source), itemFields("c", { text: "Plain", position: "c" }, source)));
    const written = { items: { ...before.items, b: { ...before.items.b, text: "Typing #b" }, c: { ...before.items.c, text: "Plain #c" } } };
    const lifted = liftWhatChanged(before, written, "b").items;
    expect([lifted.a.text, lifted.b.text, lifted.c.text]).toEqual(["Old #a", "Typing #b", "Plain"]);
    expect(lifted.c.properties).toEqual({ tags: "c" });
  });
});

function withChild(doc: Doc, parent: ItemId, id: ItemId, text: string): Doc {
  if (doc.items[id]) return doc;
  const child = { id, text, note: "", properties: {}, parent, children: [], collapsed: false, completed: false, updated: 0 };
  return { items: { ...doc.items, [id]: child, [parent]: { ...doc.items[parent], children: [...doc.items[parent].children, id] } } };
}
