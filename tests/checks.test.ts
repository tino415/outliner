import { describe, expect, it } from "vitest";
import { Doc, ItemId, ROOT, appendChild, duplicate, emptyDoc, insertChild, liftNoteProperties, makePublic, mergeInto, moveTo, remove, setItemProperty, setNote, setText, split, withPrivateIds } from "../src/model";
import { Check, childShapeOf, checksFor, ensureChecks, keysOffered, problemInCheckRow, problemWith, problemWithShape, problemsInChecks, shapeRefusalOfStep, startsAValidType, typeWordsOffered } from "../src/checks";
import { bookmarksIn } from "../src/bookmarks";
import { BOOKMARKS, withSettingsItems } from "../src/model";

function add(doc: Doc, parent: ItemId, text: string, properties: Record<string, string> = {}): { doc: Doc; id: ItemId } {
  const created = appendChild(doc, parent, text);
  const written = Object.entries(properties).reduce((next, [key, value]) => setItemProperty(next, created.id, key, value), created.doc);
  return { doc: written, id: created.id };
}

/** TODO: with a Checks: child holding `checks` (a check's values listed after it) and an item under TODO:. */
function board(checks: [string, ...string[]][]): { doc: Doc; todo: ItemId; item: ItemId; checksId: ItemId } {
  let { doc, id: todo } = add(emptyDoc(), ROOT, "TODO:");
  const checksId = add(doc, todo, "Checks:");
  doc = checksId.doc;
  for (const [text, ...values] of checks) {
    const check = add(doc, checksId.id, text);
    doc = values.reduce((next, value) => add(next, check.id, value).doc, check.doc);
  }
  const item = add(doc, todo, "Fix it");
  return { doc: item.doc, todo, item: item.id, checksId: checksId.id };
}

const writtenKeys = (checks: Map<string, Check>) => [...checks.values()].filter((check) => check.ruled !== null).map((check) => check.key);

describe("checksFor", () => {
  it("reads each kind of check under the item's ancestors", () => {
    const { doc, item } = board([["effort: one of", "low", "medium"], ["estimate: unique integer"], ["deadline: date"], ["start: time"], ["note: text"]]);
    const checks = checksFor(doc, item);
    expect(writtenKeys(checks)).toEqual(["effort", "estimate", "deadline", "start", "note"]);
    expect(checks.get("estimate")?.unique).toBe(true);
    expect(checks.get("effort")?.type).toEqual({ kind: "oneOf", values: ["low", "medium"] });
  });

  it("lets the nearest Checks: decide a key", () => {
    const { doc, todo } = board([["effort: one of", "low", "high"]]);
    const inner = add(doc, todo, "Inner");
    const innerChecks = add(inner.doc, inner.id, "Checks:");
    const innerEffort = add(innerChecks.doc, innerChecks.id, "effort: one of");
    const deep = add(add(innerEffort.doc, innerEffort.id, "tiny").doc, inner.id, "Deep");
    expect(problemWith(deep.doc, deep.id, "effort", "tiny")).toBeNull();
    expect(problemWith(deep.doc, deep.id, "effort", "low")).toContain("one of tiny");
  });

  it("ignores an unreadable check and checks nothing there", () => {
    const { doc, item, checksId } = board([["estimat: integr"], ["effort: one of"]]);
    expect(writtenKeys(checksFor(doc, item))).toEqual([]);
    expect([...problemsInChecks(doc, checksId).values()].map((problem) => problem.split(";")[0])).toHaveLength(2);
  });

  it("flags a key checked twice, children under anything but one of, and a value listed twice", () => {
    const { doc, checksId } = board([["effort: integer"], ["effort: text"], ["size: integer", "x"], ["kind: one of", "bug", "Bug"]]);
    const problems = problemsInChecks(doc, checksId);
    const texts = [...problems].map(([id, problem]) => `${doc.items[id].text} -> ${problem}`);
    expect(texts.some((line) => line.startsWith("size: integer"))).toBe(true);
    expect(texts.some((line) => line.includes("already checked above"))).toBe(true);
    expect(texts.some((line) => line.includes("listed twice"))).toBe(true);
  });

  it("does not check the Checks: item itself", () => {
    const { doc, checksId } = board([["effort: integer"]]);
    expect(checksFor(doc, checksId).size).toBe(0);
  });
});

describe("problemWith", () => {
  const { doc, item } = board([["effort: one of", "low", "medium", "epic"], ["estimate: integer"], ["start: time"], ["deadline: date"], ["scale: one of 1..9"]]);

  it("accepts a listed value in any case and refuses another", () => {
    expect(problemWith(doc, item, "effort", "Medium")).toBeNull();
    expect(problemWith(doc, item, "effort", "huge")).toBe('effort must be one of low, medium, epic (checked under "TODO:")');
  });

  it("checks integers, times and dates", () => {
    expect(problemWith(doc, item, "estimate", "-3")).toBeNull();
    expect(problemWith(doc, item, "estimate", "3h")).toContain("must be an integer");
    expect(problemWith(doc, item, "start", "9:30")).toBeNull();
    expect(problemWith(doc, item, "start", "25:00")).toContain("must be a time");
    expect(problemWith(doc, item, "deadline", "2026-11-19")).toBeNull();
    expect(problemWith(doc, item, "deadline", "soon")).toContain("must be a date");
  });

  it("writes an integer range without listing it", () => {
    expect(problemWith(doc, item, "scale", "9")).toBeNull();
    expect(problemWith(doc, item, "scale", "10")).toContain("one of 1..9");
  });

  it("lets an empty value, a formula and an unchecked key through", () => {
    expect(problemWith(doc, item, "estimate", "")).toBeNull();
    expect(problemWith(doc, item, "estimate", "=parent.estimate")).toBeNull();
    expect(problemWith(doc, item, "colour", "red")).toBeNull();
  });

  it("holds a unique value across the whole ruled subtree and names the holder", () => {
    const withUnique = board([["key: unique one of 1..9"]]);
    const first = add(withUnique.doc, withUnique.item, "Deep first", { key: "1" });
    const second = add(first.doc, withUnique.todo, "Second");
    expect(problemWith(second.doc, second.id, "key", "1")).toBe('key 1 is already on "Deep first" (unique under "TODO:")');
    expect(problemWith(second.doc, second.id, "key", "2")).toBeNull();
    expect(problemWith(second.doc, first.id, "key", "1")).toBeNull();
  });

  it("can hold a unique free text", () => {
    const withUnique = board([["code: unique text"]]);
    const first = add(withUnique.doc, withUnique.todo, "A", { code: "x" });
    const second = add(first.doc, withUnique.todo, "B");
    expect(problemWith(second.doc, second.id, "code", "x")).toContain("already on");
  });
});

describe("ensureChecks", () => {
  it("makes a folded Checks: child once", () => {
    const { doc, id } = add(emptyDoc(), ROOT, "Page");
    const made = ensureChecks(doc, id);
    expect(made.doc.items[made.id]).toMatchObject({ text: "Checks:", collapsed: true });
    expect(ensureChecks(made.doc, id)).toEqual({ doc: made.doc, id: made.id });
  });
});

describe("problemInCheckRow", () => {
  it("is empty for a good check and names the problem of a bad one", () => {
    const { doc, checksId } = board([["effort: integer"], ["estimat: integr"]]);
    const [good, bad] = doc.items[checksId].children;
    expect(problemInCheckRow(doc, good)).toBe("");
    expect(problemInCheckRow(doc, bad)).toContain("Unknown type");
  });
});

describe("startsAValidType", () => {
  it("accepts the start of every type, with or without unique", () => {
    for (const written of ["", "i", "int", "integer", "one", "one of", "unique ", "unique one of 1..9", "one of 1.", "t", "d"]) expect(startsAValidType("effort", written)).toBe(true);
  });

  it("refuses text that starts no type", () => {
    for (const written of ["x", "intx", "integr", "one of x", "uniqe"]) expect(startsAValidType("effort", written)).toBe(false);
  });

  it("lets only the start of a shape follow children", () => {
    for (const written of ["", "l", "Link"]) expect(startsAValidType("children", written)).toBe(true);
    for (const written of ["links", "i", "unique ", "one of 1"]) expect(startsAValidType("Children", written)).toBe(false);
  });
});

describe("a :key: line in a note", () => {
  it("stays in the note when its value is refused", () => {
    const { doc, item } = board([["effort: one of", "low"]]);
    const typed = setNote(doc, item, ":effort: huge\n:other: 1");
    const lifted = liftNoteProperties(typed, [item], (id, key, value) => problemWith(typed, id, key, value) !== null);
    expect(lifted.items[item]).toMatchObject({ note: ":effort: huge", properties: { other: "1" } });
  });
});

describe("Bookmarks with a Checks: child", () => {
  it("does not take the Checks: child for a bookmark", () => {
    const added = add(withSettingsItems(emptyDoc()), BOOKMARKS, "Checks:");
    expect(bookmarksIn(added.doc)).toEqual([]);
  });
});

const ONLY_LINKS = "Reading list takes only links, each one link to an item or one web address";

/** A page "Reading list" that asks for links, holding `children`, beside a plain item "Elsewhere". */
function readingList(...children: string[]): { doc: Doc; list: ItemId; checksId: ItemId; ids: ItemId[]; elsewhere: ItemId } {
  const list = add(emptyDoc(), ROOT, "Reading list");
  const checks = add(list.doc, list.id, "Checks:");
  let doc = add(checks.doc, checks.id, "children: link").doc;
  const ids = children.map((text) => {
    const added = add(doc, list.id, text);
    doc = added.doc;
    return added.id;
  });
  const elsewhere = add(doc, ROOT, "Elsewhere");
  return { doc: elsewhere.doc, list: list.id, checksId: checks.id, ids, elsewhere: elsewhere.id };
}

describe("a children: row under Checks:", () => {
  const problemsOf = (...checks: [string, ...string[]][]) => {
    const { doc, checksId } = board(checks);
    return [...problemsInChecks(doc, checksId).values()];
  };

  it("is read as the shape of the direct children, not as a check of a property", () => {
    const { doc, todo, item } = board([["children: link"], ["estimate: integer"]]);
    expect(childShapeOf(doc, todo)).toBe("link");
    expect(childShapeOf(doc, item)).toBeNull();
    expect(writtenKeys(checksFor(doc, item))).toEqual(["estimate"]);
    const written = board([["Children: Link"]]);
    expect(childShapeOf(written.doc, written.todo)).toBe("link");
  });

  it("says what is wrong with it", () => {
    expect(problemsOf(["children: links"])).toEqual(["Unknown shape links; use link"]);
    expect(problemsOf(["children: link", "[[Garden]]"])).toEqual(["A shape takes no values; remove what is under children"]);
    expect(problemsOf(["children: unique link"])).toEqual(["A shape takes no unique"]);
    expect(problemsOf(["children: link"], ["children: link"])).toEqual(["children is already checked above"]);
  });

  it("asks nothing while it is wrong", () => {
    const { doc, todo, item } = board([["children: links"]]);
    expect(childShapeOf(doc, todo)).toBeNull();
    expect(problemWithShape(doc, item)).toBe("");
  });

  it("is offered with its shapes", () => {
    expect(keysOffered(["effort", "children"])).toEqual(["effort", "children"]);
    expect(typeWordsOffered("children")).toEqual(["link"]);
    expect(typeWordsOffered("effort")).not.toContain("link");
  });
});

describe("problemWithShape", () => {
  it("names the parent of a child that is no link", () => {
    const { doc, ids } = readingList("read this one later", "see [[Garden]]", "[[Garden]] [[Shed]]", "https://example.org and more");
    expect(ids.map((id) => problemWithShape(doc, id))).toEqual([ONLY_LINKS, ONLY_LINKS, ONLY_LINKS, ONLY_LINKS]);
  });

  it("passes one link, whether its target exists or not, and one web address", () => {
    const { doc, ids } = readingList("[[Garden]]", "[[id:gone][Gone]]", " https://example.org/an-article ", "HTTPS://example.org/wiki/Rust_(language)", "");
    expect(ids.map((id) => problemWithShape(doc, id))).toEqual(["", "", "", "", ""]);
  });

  it("does not pass a mirror, whatever its own title", () => {
    const { doc, ids, elsewhere } = readingList("", "[[Garden]]");
    for (const id of ids) expect(problemWithShape(setItemProperty(doc, id, "mirror", elsewhere), id)).toBe(ONLY_LINKS);
  });

  it("leaves what is under a child free, and what the app keeps on a page", () => {
    const { doc, checksId, ids, list } = readingList("[[Garden]]", "Logbook:", "_settings");
    const below = add(doc, ids[0], "why I kept it");
    expect([checksId, ...ids.slice(1), below.id].map((id) => problemWithShape(below.doc, id))).toEqual(["", "", "", ""]);
    expect(problemWithShape(doc, list)).toBe("");
  });

  it("asks for links under Bookmarks without a row, except of About Bookmarks", () => {
    const added = add(withSettingsItems(emptyDoc()), BOOKMARKS, "Payout plan");
    expect(problemWithShape(added.doc, added.id)).toBe("Bookmarks takes only links, each one link to an item or one web address");
    expect(added.doc.items[BOOKMARKS].children.slice(0, -1).map((id) => problemWithShape(added.doc, id))).toEqual([""]);
  });

  it("asks nothing under a Logbook: or a _settings, where the app writes lines of its own", () => {
    for (const title of ["Logbook:", "_settings"]) {
      const page = add(emptyDoc(), ROOT, title);
      const checks = add(page.doc, page.id, "Checks:");
      const line = add(add(checks.doc, checks.id, "children: link").doc, page.id, "Doing");
      expect(problemWithShape(line.doc, line.id)).toBe("");
    }
  });

  it("names a page titled by a link by the link's label", () => {
    const { doc, list, ids } = readingList("plain");
    expect(problemWithShape(setText(doc, list, "[[id:k3x9][Garden]] sources"), ids[0])).toBe("Garden sources takes only links, each one link to an item or one web address");
  });

  it("names the top of the outline Home, and asks nothing of Settings and Help there", () => {
    const doc = withSettingsItems(emptyDoc());
    const checks = add(doc, ROOT, "Checks:");
    const plain = add(add(checks.doc, checks.id, "children: link").doc, ROOT, "plain");
    const untitledTop = setText(plain.doc, ROOT, "");
    expect(problemWithShape(untitledTop, plain.id)).toBe("Home takes only links, each one link to an item or one web address");
    expect(problemWithShape(untitledTop, "settings")).toBe("");
  });
});

describe("shapeRefusalOfStep", () => {
  it("refuses an added child, a moved-in child and a right child turned wrong", () => {
    const { doc, list, ids, elsewhere } = readingList("[[Garden]]");
    expect(shapeRefusalOfStep(doc, add(doc, list, "read this one later").doc)).toBe(ONLY_LINKS);
    expect(shapeRefusalOfStep(doc, moveTo(doc, elsewhere, list, 0))).toBe(ONLY_LINKS);
    expect(shapeRefusalOfStep(doc, setText(doc, ids[0], "Garden"))).toBe(ONLY_LINKS);
  });

  it("refuses Enter in the middle of a wrong child, its duplicate, and two links joined", () => {
    const { doc, ids } = readingList("read this one later", "[[Garden]]", "[[Shed]]");
    expect(shapeRefusalOfStep(doc, split(doc, ids[0], 4, { showCompleted: true }).doc)).toBe(ONLY_LINKS);
    expect(shapeRefusalOfStep(doc, duplicate(doc, ids[0]).doc)).toBe(ONLY_LINKS);
    expect(shapeRefusalOfStep(doc, mergeInto(doc, ids[2], ids[1]).doc)).toBe(ONLY_LINKS);
  });

  it("passes a link, an empty title and a Checks: child", () => {
    const { doc, list, elsewhere } = readingList();
    expect(shapeRefusalOfStep(doc, add(doc, list, "https://example.org").doc)).toBeNull();
    expect(shapeRefusalOfStep(doc, add(doc, list, "").doc)).toBeNull();
    expect(shapeRefusalOfStep(doc, add(doc, elsewhere, "plain").doc)).toBeNull();
    const bookmarks = withSettingsItems(emptyDoc());
    expect(shapeRefusalOfStep(bookmarks, add(bookmarks, BOOKMARKS, "Checks:").doc)).toBeNull();
  });

  it("passes a child wrong before and after: retyped, moved away, deleted, or there before the row came", () => {
    const { doc, ids, checksId, elsewhere } = readingList("read this one later");
    expect(shapeRefusalOfStep(doc, setText(doc, ids[0], "read it now"))).toBeNull();
    expect(shapeRefusalOfStep(doc, setItemProperty(doc, ids[0], "tags", "later"))).toBeNull();
    expect(shapeRefusalOfStep(doc, moveTo(doc, ids[0], elsewhere, 0))).toBeNull();
    expect(shapeRefusalOfStep(doc, remove(doc, ids[0]))).toBeNull();
    const joined = insertChild(doc, doc.items[ids[0]].parent!, 1, "");
    expect(shapeRefusalOfStep(joined.doc, mergeInto(joined.doc, ids[0], joined.id).doc)).toBeNull();
    const beforeTheRow = remove(doc, doc.items[checksId].children[0]);
    expect(shapeRefusalOfStep(beforeTheRow, doc)).toBeNull();
  });
  it("passes a page that comes with the children it had: copied, or made public", () => {
    const { doc, list, ids } = readingList("read this one later");
    expect(shapeRefusalOfStep(doc, duplicate(doc, list).doc)).toBeNull();
    const wasPrivate = withPrivateIds(setItemProperty(doc, list, "private", "home")).doc;
    expect(shapeRefusalOfStep(doc, wasPrivate)).toBeNull();
    const child = wasPrivate.items[list].children.at(-1)!;
    expect(child).not.toBe(ids[0]);
    expect(shapeRefusalOfStep(wasPrivate, makePublic(wasPrivate, list))).toBeNull();
  });
});
