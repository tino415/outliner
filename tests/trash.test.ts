import { describe, expect, it, vi } from "vitest";
import { Doc, ItemId, ROOT, TRASH, emptyDoc, insertChild, makePublic, moveTo, remove, setItemProperty, setNote, setText, withKeptParts, withPrivateIds, withSettingsItems, withoutKeptAbouts } from "../src/model";
import { parseIndentedText } from "../src/transfer";
import { Clock, emptiedAfter } from "../src/sync/clock";
import { Change, Replica, allChanges, diff, materialize, merge } from "../src/sync/replica";
import { TRASH_STAYS_MS, TrashEntry, Way, contentAgain, contentOf, emptied, putBack, trashIn } from "../src/trash";
import { isDefaultShortcutRow } from "../src/keyTree";

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2027, 0, 1);
const SEALED = "🔒private:1:home:QUJDRA==";

/** One outline, its replica and the time; `deletes` notes the client as the server does. */
class World {
  replica: Replica = {};
  now = START;
  private clock = new Clock("one", () => this.now);

  constructor(text: string) {
    this.commit(parseIndentedText(text));
  }

  get doc(): Doc {
    return materialize(this.replica);
  }

  commit(next: Doc): Change[] {
    const changes = diff(Object.keys(this.replica).length ? this.doc : emptyDoc(), next, this.replica, () => this.clock.tick());
    merge(this.replica, changes);
    return changes;
  }

  write(item: ItemId, fields: Partial<Record<Change["field"], Change["value"]>>): void {
    merge(this.replica, Object.entries(fields).map(([field, value]) => ({ item, field: field as Change["field"], value: value!, clock: this.clock.tick() })));
  }

  id(text: string): ItemId {
    return Object.keys(this.replica).find((id) => this.replica[id].text?.value === text)!;
  }

  deletes(texts: string[], client?: string): void {
    const next = texts.map((text) => this.id(text)).reduce(remove, this.doc);
    const deletions = this.commit(next).filter(({ field }) => field === "deleted");
    if (client) merge(this.replica, deletions.map(({ item, clock }) => ({ item, field: "deletedBy", value: client, clock })));
  }

  later(ms: number): void {
    this.now += ms;
  }

  entries(): TrashEntry[] {
    return trashIn(this.replica, this.doc, this.now);
  }

  entry(text: string): TrashEntry {
    return this.entries().find(({ id }) => id === this.id(text))!;
  }

  titles(): string[][] {
    return this.entries().map(({ ids }) => this.textsOf(ids));
  }

  textsOf(ids: ItemId[] | null): string[] {
    return (ids ?? []).map((id) => String(this.replica[id].text?.value));
  }

  puts(text: string, way: Way): void {
    this.commit(withPrivateIds(putBack(this.doc, this.replica, this.entry(text), way)).doc);
  }
}

function shape(doc: Doc, id: ItemId = ROOT, depth = -1): string {
  const { text, note, children } = doc.items[id];
  const line = id === ROOT ? [] : [`${"  ".repeat(depth)}${text}${note ? ` (${note})` : ""}`];
  return [...line, ...children.map((child) => shape(doc, child, depth + 1))].join("\n");
}

describe("the entries of the trash", () => {
  it("has one for an item with all that was in it, and one for each of five siblings deleted in one step", () => {
    const world = new World("trip\n  rome\n    hotel\n  oslo\na\nb\nc\nd\ne");
    world.deletes(["trip"]);
    world.later(DAY);
    world.deletes(["a", "b", "c", "d", "e"]);
    expect(world.titles().slice(0, 5).flat().sort()).toEqual(["a", "b", "c", "d", "e"]);
    expect(world.titles()[5]).toEqual(["trip", "rome", "hotel", "oslo"]);
    expect(world.entries()).toHaveLength(6);
  });

  it("has an entry of its own for what was deleted earlier and for what another client deleted", () => {
    const world = new World("trip\n  rome\n  oslo\n  bern");
    world.deletes(["rome"], "mac");
    world.later(2000);
    world.deletes(["oslo"], "phone");
    world.deletes(["trip"], "mac");
    expect(world.titles()).toEqual([["trip", "bern"], ["oslo"], ["rome"]]);
  });

  it("says when, by whom and where, the newest first", () => {
    const world = new World("trip\n  rome\n    hotel\ngarden");
    world.deletes(["hotel"], "phone");
    world.later(DAY);
    world.deletes(["garden"]);
    world.later(DAY);
    world.deletes(["rome"], "mac");
    expect(world.entries().map(({ id, deletedAt, deletedBy, place, goneAbove }) => [...world.textsOf([id]), deletedAt, deletedBy, world.doc.items[place].text, world.textsOf(goneAbove)])).toEqual([
      ["rome", START + 2 * DAY, "mac", "trip", []],
      ["garden", START + DAY, undefined, "", []],
      ["hotel", START, "phone", "trip", ["rome"]],
    ]);
  });

  it("has an entry for a child a device adds late under an item that is gone for long", () => {
    const world = new World("trip\n  rome");
    world.deletes(["rome"]);
    world.later(40 * DAY);
    world.write("late", { text: "written offline", parent: world.id("rome"), position: "a" });
    expect(world.titles()).toEqual([["written offline"]]);
    expect(world.entries()[0]).toMatchObject({ deletedAt: world.now, goneAbove: null, place: world.id("trip") });
  });

  it("has what another device added after the deletion in the entry of the item above it", () => {
    const world = new World("trip\n  rome");
    world.deletes(["rome"]);
    world.later(DAY);
    world.write("late", { text: "written offline", parent: world.id("rome"), position: "a" });
    expect(world.titles()).toEqual([["rome", "written offline"]]);
  });

  it("has none for an empty row, and one for an untitled row with something in it", () => {
    const world = new World("a\nb\n  inside b");
    world.commit(setText(setText(world.doc, world.id("a"), ""), world.id("b"), ""));
    world.commit(world.doc.items[ROOT].children.reduce(remove, world.doc));
    expect(world.titles()).toEqual([["", "inside b"]]);
  });

  it("has none for an item that is in the outline, by its id or by the one a private item gave it", () => {
    const world = new World("diary\nsecret");
    const [diary, secret] = [world.id("diary"), world.id("secret")];
    world.commit(setItemProperty(world.doc, diary, "private", "home"));
    world.commit(withPrivateIds(moveTo(world.doc, secret, diary, 0)).doc);
    expect(world.replica[secret].deleted?.value).toBe(true);
    expect(world.entries()).toEqual([]);

    world.later(DAY);
    world.commit(remove(world.doc, `${diary}~${secret}`));
    expect(world.entries().map(({ id }) => id)).toEqual([`${diary}~${secret}`]);
    world.commit(putBack(world.doc, world.replica, world.entries()[0], "nearest place"));
    expect(world.entries()).toEqual([]);

    world.commit(withPrivateIds(moveTo(world.doc, `${diary}~${secret}`, ROOT, 0)).doc);
    expect(world.entries()).toEqual([]);
    world.later(DAY);
    world.commit(remove(world.doc, secret));
    expect(world.entries().map(({ id }) => id)).toEqual([secret]);
  });

  it("has an item deleted in a private one only while that is in the outline", () => {
    const world = new World("diary\n  secret\n  other");
    world.commit(withPrivateIds(setItemProperty(world.doc, world.id("diary"), "private", "home")).doc);
    world.later(DAY);
    const secret = `${world.id("diary")}~${world.id("secret").split("~").at(-1)}`;
    world.commit(remove(world.doc, secret));
    expect(world.entries().map(({ id }) => id)).toEqual([secret]);
    world.later(DAY);
    world.deletes(["diary"]);
    expect(world.titles()).toEqual([["diary", "other"]]);
  });

  it("leaves out, without the key, what was deleted from a place that was encrypted since", () => {
    const world = new World("trip\n  rome\n    hotel");
    const [trip, rome] = [world.id("trip"), world.id("rome")];
    world.deletes(["hotel"]);
    world.later(DAY);
    const withKey = new World("");
    withKey.replica = structuredClone(world.replica);
    withKey.now = world.now;
    withKey.commit(withPrivateIds(setItemProperty(withKey.doc, trip, "private", "home")).doc);
    expect(withKey.entries()).toMatchObject([{ id: world.id("hotel"), place: `${trip}~${rome}`, goneAbove: [] }]);

    world.write(trip, { "prop:private": "home", note: SEALED });
    world.write(rome, { deleted: true });
    world.write(rome, { text: "", note: "" });
    expect(world.entries()).toEqual([]);
  });

  it("leaves out, without the key, what was deleted right in an item that was encrypted since", () => {
    const world = new World("trip\n  rome");
    world.deletes(["rome"]);
    world.write(world.id("trip"), { "prop:private": "home", note: SEALED });
    expect(world.entries()).toEqual([]);
  });

  it("has the user's own row under a default key, which is deleted in the replica once it holds no row of theirs", () => {
    const world = new World("a");
    const shown = (): Doc => withKeptParts(withSettingsItems(world.doc));
    const key = Object.keys(shown().items).find(isDefaultShortcutRow)!;
    world.write(key, { text: "Ctrl", parent: "shortcuts" });
    world.write("own", { text: "Shift-Q", parent: key, position: "a" });
    world.write("own", { deleted: true });
    world.write(key, { deleted: true });
    expect(trashIn(world.replica, shown(), world.now)).toMatchObject([{ id: "own", ids: ["own"], place: key, goneAbove: [] }]);
  });

  it("has what was deleted deep in an encrypted item also once that is public again", () => {
    const world = new World("diary\n  trip\n    hotel");
    const diary = world.id("diary");
    world.commit(withPrivateIds(setItemProperty(world.doc, diary, "private", "home")).doc);
    world.later(DAY);
    const [trip, hotel] = ["trip", "hotel"].map((text) => Object.values(world.doc.items).find((each) => each.text === text)!.id);
    world.commit(remove(world.doc, hotel));
    world.commit(makePublic(world.doc, diary));
    const publicTrip = trip.split("~")[1];
    expect(world.entries()).toMatchObject([{ id: hotel, place: publicTrip, goneAbove: [] }]);
    world.commit(withPrivateIds(putBack(world.doc, world.replica, world.entries()[0], "nearest place")).doc);
    expect(shape(world.doc)).toBe("diary\n  trip\n    hotel");
    expect(world.doc.items[publicTrip].children).toEqual([hotel.split("~")[1]]);
  });

  it("leaves out what a default key of the app and the pages made here are", () => {
    const world = new World("a");
    const kept = withKeptParts(withSettingsItems(world.doc));
    const changes = diff(emptyDoc(), kept, {}, () => "00000000000-00000-x");
    const replica: Replica = {};
    merge(replica, changes);
    for (const id of Object.keys(replica)) if (id !== ROOT) replica[id].deleted = { value: true, clock: `${START.toString(36).padStart(11, "0")}-00000-y` };
    expect(trashIn(replica, kept, START)).toEqual([]);
    expect(withoutKeptAbouts(kept).items[TRASH]).toBeUndefined();
  });

  it("holds an item that crossing moves left in a cycle before it was deleted", () => {
    const world = new World("a\nb");
    const [a, b] = [world.id("a"), world.id("b")];
    world.write(a, { parent: b });
    world.write(b, { parent: a });
    world.commit(remove(world.doc, b));
    expect(world.titles()).toEqual([["b", "a"]]);
  });
});

describe("30 days in the trash", () => {
  function outlineWithDeletions(): World {
    const world = new World("trip\n  rome\n    hotel\n  oslo\ngarden");
    world.commit(setItemProperty(setNote(world.doc, world.id("hotel"), "near the station"), world.id("hotel"), "price", "80"));
    world.deletes(["trip"]);
    return world;
  }

  it("lets nothing leave early: to the last millisecond all is there, and nothing would be emptied", () => {
    const world = outlineWithDeletions();
    const before = structuredClone(world.replica);
    for (const day of [1, 7, 15, 29, 30 - 1 / DAY]) {
      world.now = START + day * DAY;
      expect(emptied(world.replica, world.now - TRASH_STAYS_MS)).toEqual([]);
      expect(world.titles()).toEqual([["trip", "rome", "hotel", "oslo"]]);
    }
    expect(world.replica).toEqual(before);
    world.puts("trip", "nearest place");
    expect(shape(world.doc)).toBe("trip\n  rome\n    hotel (near the station)\n  oslo\ngarden");
  });

  it("takes text, note and properties after that, and leaves the mark and every other item", () => {
    const world = outlineWithDeletions();
    const [trip, hotel] = [world.id("trip"), world.id("hotel")];
    world.later(TRASH_STAYS_MS + 1000);
    const garden = structuredClone(world.replica[world.id("garden")]);
    const changes = emptied(world.replica, world.now - TRASH_STAYS_MS);
    merge(world.replica, changes);
    expect(world.entries()).toEqual([]);
    expect(world.replica[trip]).toMatchObject({ text: { value: "" }, deleted: { value: true }, parent: { value: ROOT } });
    expect(world.replica[hotel]).toMatchObject({ text: { value: "" }, note: { value: "" }, "prop:price": { value: null }, parent: {} });
    expect(world.replica[world.id("garden")]).toEqual(garden);
    expect(emptied(world.replica, world.now - TRASH_STAYS_MS)).toEqual([]);
  });

  it("counts from what another device wrote in an item after the deletion, which arrives later", () => {
    const world = new World("trip\ngarden");
    const trip = world.id("trip");
    const deletion: Change = { item: trip, field: "deleted", value: true, clock: new Clock("phone", () => START + 1).tick() };
    world.later(20 * DAY);
    world.commit(setNote(world.doc, trip, "written on day 20"));
    world.later(11 * DAY);
    merge(world.replica, [deletion]);
    expect(emptied(world.replica, world.now - TRASH_STAYS_MS)).toEqual([]);
    expect(world.entries()).toMatchObject([{ id: trip, deletedAt: START + 1, erasedAt: START + 20 * DAY + TRASH_STAYS_MS }]);
    world.later(20 * DAY);
    expect(world.entries()).toEqual([]);
    expect(emptied(world.replica, world.now - TRASH_STAYS_MS)).not.toEqual([]);
  });

  it("gives an item that is back the content again that another replica erased meanwhile", () => {
    const world = outlineWithDeletions();
    const server = structuredClone(world.replica);
    world.later(DAY / 2);
    vi.setSystemTime(world.now);
    world.puts("trip", "nearest place");
    vi.useRealTimers();
    const [shown, sent] = [world.doc, allChanges(world.replica)];
    world.later(40 * DAY);
    merge(server, emptied(server, world.now - TRASH_STAYS_MS));
    merge(server, sent);
    const accepted = merge(world.replica, allChanges(server));
    expect(world.doc.items[world.id("garden")].text).toBe("garden");
    expect(shape(world.doc)).not.toContain("hotel");

    const again = contentAgain(accepted, shown, world.replica, () => new Clock("one", () => world.now).tick());
    for (const replica of [server, world.replica]) {
      merge(replica, again);
      expect(shape(materialize(replica))).toBe("trip\n  rome\n    hotel (near the station)\n  oslo\ngarden");
      expect(Object.values(materialize(replica).items).find(({ text }) => text === "hotel")!.properties).toEqual({ price: "80" });
    }
    world.deletes(["garden"]);
    world.later(31 * DAY);
    const gone = merge(world.replica, emptied(world.replica, world.now - TRASH_STAYS_MS));
    expect(gone).toHaveLength(1);
    expect(contentAgain(gone, shown, world.replica, () => "")).toEqual([]);
  });

  it("keeps the name of the key of an encrypted item", () => {
    const world = new World("diary");
    const diary = world.id("diary");
    world.commit(setItemProperty(world.doc, diary, "private", "home"));
    world.deletes(["diary"]);
    world.later(TRASH_STAYS_MS);
    expect(emptied(world.replica, world.now - TRASH_STAYS_MS).map(({ field }) => field)).toEqual(["text"]);
  });

  it("empties at a clock that loses to a comeback and wins over what it empties", () => {
    const clock = new Clock("one", () => START);
    const [deletion, comeback] = [clock.tick(), clock.tick()];
    expect(emptiedAfter(deletion) > deletion).toBe(true);
    expect(emptiedAfter(deletion) < comeback).toBe(true);
  });
});

describe("Put back", () => {
  const OUTLINE = "first\ntrip\n  rome (eternal)\n    hotel\n      room\n    food\n  oslo\nlast";

  it("brings back the whole subtree, to its old place among its siblings", () => {
    const world = new World("first\ntrip\n  rome\n    hotel\n      room\n    food\n  oslo\nlast");
    world.commit(setItemProperty(setNote(world.doc, world.id("hotel"), "near the station"), world.id("hotel"), "price", "80"));
    const before = world.doc;
    world.deletes(["trip"]);
    world.later(10 * DAY);
    world.puts("trip", "nearest place");
    expect(world.doc.items[ROOT].children).toEqual(before.items[ROOT].children);
    for (const [id, { updated: _, ...item }] of Object.entries(before.items)) expect(world.doc.items[id]).toMatchObject(item);
    expect(Object.keys(world.doc.items)).toHaveLength(Object.keys(before.items).length);
    expect(world.entries()).toEqual([]);
  });

  it("gives each of several siblings its old place, whatever comes back first", () => {
    const world = new World("a\nb\nc\nd\ne");
    world.deletes(["a", "c", "e"]);
    for (const text of ["e", "a", "c"]) world.puts(text, "nearest place");
    expect(shape(world.doc)).toBe("a\nb\nc\nd\ne");
  });

  it("with its path brings the items above back alone, and the rest of them stays as entries", () => {
    const world = new World(OUTLINE.replace(" (eternal)", ""));
    world.commit(setNote(world.doc, world.id("rome"), "eternal"));
    world.deletes(["hotel"]);
    world.later(DAY);
    world.deletes(["trip"]);
    expect(world.entry("hotel")).toMatchObject({ place: ROOT, goneAbove: [world.id("trip"), world.id("rome")] });
    world.puts("hotel", "with its path");
    expect(shape(world.doc)).toBe("first\ntrip\n  rome (eternal)\n    hotel\n      room\nlast");
    expect(world.titles().flat().sort()).toEqual(["food", "oslo"]);
  });

  it("with its path brings back what another device added there late", () => {
    const world = new World("trip\n  rome\n    hotel");
    world.deletes(["hotel"]);
    world.later(DAY);
    world.deletes(["rome"]);
    world.write("late", { text: "written offline", parent: world.id("rome"), position: "zz" });
    world.puts("hotel", "with its path");
    expect(shape(world.doc)).toBe("trip\n  rome\n    hotel\n    written offline");
    expect(world.entries()).toEqual([]);
  });

  it("in the nearest place puts it last there", () => {
    const world = new World("trip\n  rome\n    hotel\n  oslo");
    world.deletes(["hotel"]);
    world.later(DAY);
    world.deletes(["rome"]);
    world.puts("hotel", "nearest place");
    expect(shape(world.doc)).toBe("trip\n  oslo\n  hotel");
  });

  it("offers no path once an item above is erased", () => {
    const world = new World("trip\n  rome\n    day\n      hotel");
    const hotel = world.id("hotel");
    world.deletes(["rome"]);
    world.later(40 * DAY);
    world.write(hotel, { deleted: false });
    world.write("late", { text: "written offline", parent: hotel, position: "a" });
    merge(world.replica, emptied(world.replica, world.now - TRASH_STAYS_MS));
    expect(world.entry("written offline")).toMatchObject({ place: world.id("trip"), goneAbove: null });
  });

  it("gives an item the id its place calls for, when that was encrypted since", () => {
    const world = new World("trip\n  rome\n    hotel");
    const [trip, rome, hotel] = [world.id("trip"), world.id("rome"), world.id("hotel")];
    world.deletes(["hotel"]);
    world.commit(withPrivateIds(setItemProperty(world.doc, trip, "private", "home")).doc);
    world.puts("hotel", "nearest place");
    expect(world.doc.items[`${trip}~${hotel}`].parent).toBe(`${trip}~${rome}`);
    expect(world.entries()).toEqual([]);
  });

  it("shows what an entry holds without touching the outline", () => {
    const world = new World("trip\n  rome\n    hotel\n  oslo");
    world.deletes(["rome"]);
    expect(shape(contentOf(world.replica, world.entry("rome")))).toBe("rome\n  hotel");
    expect(allChanges(world.replica).filter(({ field }) => field === "deleted" ).filter(({ value }) => value === true)).toHaveLength(2);
  });

  it("keeps a child made in the place since, in its order", () => {
    const world = new World("trip\n  a\n  b\n  c");
    world.deletes(["b"]);
    world.commit(insertChild(world.doc, world.id("trip"), 1, "new").doc);
    world.puts("b", "nearest place");
    expect(shape(world.doc)).toMatch(/^trip\n  a\n  (new\n  b|b\n  new)\n  c$/);
  });
});
