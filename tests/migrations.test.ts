import { describe, expect, it } from "vitest";
import { Doc, ItemId, ROOT, SHORTCUTS, appendChild, isAboutItem, setItemProperty, withKeptParts, withSettingsItems, withoutKeptAbouts } from "../src/model";
import { MIGRATIONS, Migration, SCHEMA, codeOutOfFences, migratedDoc, liftWhatChanged, liftWhatIsWrittenInText, migrationChanges, nameShortcutRowsAsShown, shortcutRowsAsKeyTree } from "../src/migrations";
import { Clock } from "../src/sync/clock";
import { parseIndentedText } from "../src/transfer";
import { Change, Replica, materialize, merge } from "../src/sync/replica";
import { isDefaultShortcutRow, keysOn, readKeyTree, shortcutRowId } from "../src/keyTree";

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
    const migrated = changeTo(migrationChanges(replica, 0).changes, "a", "text")!;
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
    const migrated = migrationChanges(replicaOf(itemFields("a", { text: "Buy milk #errand" }, source)), 0).changes;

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
    expect(migrationChanges(replica, SCHEMA)).toEqual({ changes: [], copies: [] });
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

    const first = migrationChanges(replica, SCHEMA, migrations).changes;
    const second = migrationChanges(replica, SCHEMA, migrations).changes;

    expect(changeTo(first, "a-m2-0", "text")!.clock).toBe(`${source}+${String(SCHEMA + 1).padStart(4, "0")}`);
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

describe("migration 2", () => {
  function withShortcutRows(rows: [string, string][]): Doc {
    return rows.reduce((doc, [text, key]) => {
      const added = appendChild(doc, SHORTCUTS, text);
      return setItemProperty(added.doc, added.id, "key", key);
    }, withSettingsItems(parseIndentedText("Garden")));
  }

  function rowsOf(doc: Doc): [string, string][] {
    return doc.items[SHORTCUTS].children.filter((id) => !isAboutItem(id) && !isDefaultShortcutRow(id)).map((id) => [doc.items[id].text, doc.items[id].properties.key]);
  }

  it("titles a Shortcuts row named with an old id by the command's name, and keeps its key", () => {
    const migrated = nameShortcutRowsAsShown(withShortcutRows([["toggle-sideways", "Mod+j s t"]]));
    expect(rowsOf(migrated)).toEqual([["Show this page as a tree", "Mod+j s t"]]);
  });

  it("renames a row copy-link to Copy link and leaves a row that names no command", () => {
    const migrated = nameShortcutRowsAsShown(withShortcutRows([["copy-link", "Mod+j y"], ["Groceries", "Mod+j q"]]));
    expect(rowsOf(migrated)).toEqual([["Copy link", "Mod+j y"], ["Groceries", "Mod+j q"]]);
  });

  it("leaves an item with shortcuts: on as it is, and changes nothing run a second time", () => {
    const mine = appendChild(withShortcutRows([["tag", "Mod+j g"]]), ROOT, "My keys");
    const doc = setItemProperty(setItemProperty(mine.doc, mine.id, "shortcuts", "on"), mine.id, "tag", "Mod+j g");
    const once = nameShortcutRowsAsShown(doc);
    expect(once.items[mine.id]).toBe(doc.items[mine.id]);
    expect(nameShortcutRowsAsShown(once)).toBe(once);
  });
});

describe("migration 3", () => {
  function withShortcutRows(rows: [string, string][]): Doc {
    const doc = rows.reduce((doc, [text, key]) => {
      const added = appendChild(doc, SHORTCUTS, text);
      return setItemProperty(added.doc, added.id, "key", key);
    }, withSettingsItems(parseIndentedText("Garden")));
    return setItemProperty(withoutKeptAbouts(doc), SHORTCUTS, "columns", "key");
  }

  function keysAfter(doc: Doc, machine: "Mac" | "PC"): Map<string, string> {
    return keysOn(readKeyTree(withKeptParts(shortcutRowsAsKeyTree(doc))), machine);
  }

  function oldRows(doc: Doc): string[] {
    return doc.items[SHORTCUTS].children.filter((id) => doc.items[id].properties.key !== undefined).map((id) => doc.items[id].text);
  }

  it("puts the keys of a Mod row under Ctrl and Cmd, and takes the keys the command came with", () => {
    const doc = withShortcutRows([["Bold", "Mod+k"]]);
    const pc = keysAfter(doc, "PC");
    const mac = keysAfter(doc, "Mac");
    expect([pc.get("Ctrl+k"), mac.get("Cmd+k"), mac.get("Ctrl+k")]).toEqual(["Bold", "Bold", "Bold"]);
    expect([pc.get("Ctrl+b"), mac.get("Cmd+b")]).toEqual([undefined, undefined]);
    expect(mac.get("Ctrl+b")).toBe("Back a character");
  });

  it("writes a sequence as a key under a key, and a Ctrl row under Ctrl only", () => {
    const doc = withShortcutRows([["Show the path", "Mod+j q g"], ["Italic", "Ctrl+Shift+k"]]);
    const mac = keysAfter(doc, "Mac");
    expect([mac.get("Ctrl+j q g"), mac.get("Cmd+j q g"), mac.get("Ctrl+j u")]).toEqual(["Show the path", "Show the path", undefined]);
    expect([mac.get("Ctrl+K"), mac.get("Cmd+K"), mac.get("Cmd+i")]).toEqual(["Italic", "Run a command", undefined]);
  });

  it("names keys as rows do: Shift with a named key or the period is one row, and old names are read", () => {
    const doc = withShortcutRows([["Zoom in", "ctrl+shift+."], ["Zoom out", "Mod+Shift+Tab, Mod+Alt+up"]]);
    const pc = keysAfter(doc, "PC");
    expect([pc.get("Ctrl+Shift+."), pc.get("Ctrl+Shift+Tab"), pc.get("Ctrl+Alt+ArrowUp"), pc.get("Ctrl+[")]).toEqual(["Zoom in", "Zoom out", "Zoom out", undefined]);
  });

  it("turns toggle-sideways with Mod+j s t into the two paths, after migration 2 names it, and removes the row", () => {
    const migrated = migratedDoc(withShortcutRows([["toggle-sideways", "Mod+j s t"]]), 1);
    expect(migrated.items[shortcutRowId(["Ctrl", "j", "s", "t"])].properties.command).toBe("Show this page as a tree");
    expect(migrated.items[shortcutRowId(["Cmd", "j", "s", "t"])].properties.command).toBe("Show this page as a tree");
    expect(oldRows(migrated)).toEqual([]);
  });

  it("leaves a command its keys and its row when none of the keys written can run it", () => {
    const doc = withShortcutRows([["Bold", "Mod+c, Mod+j"], ["Italic", "Mod+b x"]]);
    const pc = keysAfter(doc, "PC");
    expect([pc.get("Ctrl+b"), pc.get("Ctrl+i"), pc.get("Ctrl+c")]).toEqual(["Bold", "Italic", undefined]);
    expect(oldRows(shortcutRowsAsKeyTree(doc))).toEqual(["Bold", "Italic"]);
    expect(keysAfter(withShortcutRows([["Bold", "Ctrl+b"]]), "Mac").get("Cmd+b")).toBe("Bold");
  });

  it("takes every key of a command set to none, and removes the row", () => {
    const doc = withShortcutRows([["Bold", "none"]]);
    const migrated = shortcutRowsAsKeyTree(doc);
    expect([keysAfter(doc, "PC").get("Ctrl+b"), keysAfter(doc, "Mac").get("Cmd+b")]).toEqual([undefined, undefined]);
    expect(oldRows(migrated)).toEqual([]);
  });

  it("leaves a row whose keys are no rows, keeps the note of a row it moves and the first row of a command wins", () => {
    const doc = withShortcutRows([["Italic", "Hyper+k"], ["Bold", "Mod+k"], ["Bold", "Mod+l"]]);
    const noted = doc.items[SHORTCUTS].children.find((id) => doc.items[id].properties.key === "Mod+k")!;
    const migrated = shortcutRowsAsKeyTree({ items: { ...doc.items, [noted]: { ...doc.items[noted], note: "mine" } } });
    expect(oldRows(migrated)).toEqual(["Italic"]);
    expect(migrated.items[noted]).toMatchObject({ text: "Bold", note: "mine", properties: {} });
    expect(keysAfter(doc, "PC").get("Ctrl+l")).toBeUndefined();
  });

  it("gives Shortcuts the command column, saves only the rows it changed and changes nothing run a second time", () => {
    const migrated = shortcutRowsAsKeyTree(withShortcutRows([["Bold", "Mod+k"]]));
    expect(migrated.items[SHORTCUTS].properties.columns).toBe("command");
    expect(Object.keys(withoutKeptAbouts(withKeptParts(migrated)).items).filter((id) => id.startsWith("key.")).sort()).toEqual(["key.Cmd", "key.Cmd.b", "key.Cmd.k", "key.Ctrl", "key.Ctrl.b", "key.Ctrl.k"]);
    expect(shortcutRowsAsKeyTree(migrated).items).toEqual(migrated.items);
  });
});

describe("migration 4", () => {
  const notes: [ItemId, string][] = [
    ["bare", "```\nls -la\n```"],
    ["js", "```js\nconst a = 1;\n\nrun(a);\n```"],
    ["text", "```text\nplain words\n```"],
    ["info", "  ```sh title=build\n  npm test\n  ```"],
    ["empty", "```nix\n```"],
    ["mixed", "What it prints:\n```\nok\n```"],
    ["quoted", "```\nquoted\n```"],
    ["mirrored", "```js\nmirrored()\n```"],
    ["sealed", sealedNote],
  ];

  function stored(): Replica {
    return replicaOf(
      ...notes.map(([id, note], index) => itemFields(id, { text: id, note, position: String.fromCharCode(97 + index) }, source)),
      [
        { item: "quoted", field: "prop:type", value: "quote", clock: source },
        { item: "mirrored", field: "prop:mirror", value: "js", clock: source },
      ],
    );
  }

  it("takes the code of each item whose note is one fenced block out of its fences, with its language", () => {
    const replica = stored();
    migrationChanges(replica, 3);
    const items = materialize(replica).items;
    expect([items.bare, items.js, items.text, items.info, items.empty].map((item) => [item.note, item.properties])).toEqual([
      ["ls -la", { type: "code" }],
      ["const a = 1;\n\nrun(a);", { type: "code", language: "js" }],
      ["plain words", { type: "code" }],
      ["  npm test", { type: "code", language: "sh" }],
      ["", { type: "code", language: "nix" }],
    ]);
  });

  it("leaves a note mixing a sentence and a block, an item with a type, a mirror and a sealed note", () => {
    const replica = stored();
    migrationChanges(replica, 3);
    const items = materialize(replica).items;
    expect([items.mixed, items.quoted, items.mirrored, items.sealed].map((item) => [item.note, item.properties])).toEqual([
      ["What it prints:\n```\nok\n```", {}],
      ["```\nquoted\n```", { type: "quote" }],
      ["```js\nmirrored()\n```", { mirror: "js" }],
      [sealedNote, {}],
    ]);
  });

  it("changes nothing run a second time", () => {
    const replica = stored();
    migrationChanges(replica, 3);
    const once = materialize(replica);
    expect(codeOutOfFences(once)).toBe(once);
    expect(migrationChanges(replica, 3).changes).toEqual([]);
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
