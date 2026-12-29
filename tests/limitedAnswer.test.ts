import { describe, expect, it } from "vitest";
import { ItemId, ROOT } from "../src/model";
import { leaveOnlyWhatIsReached } from "../src/sync/limitedAnswer";
import { Change, Field, FieldValue, Replica, emptyReplica, merge } from "../src/sync/replica";

let made = 0;
const change = (item: ItemId, field: Field, value: FieldValue): Change => ({ item, field, value, clock: `${String(++made).padStart(12, "0")}:000000:device` });
const item = (id: ItemId, parent: ItemId, text = id): Change[] => [change(id, "text", text), change(id, "parent", parent), change(id, "position", "a")];

const ONLY_TODO = ["todo"];

/** The device after `answer`, having held `held` and written `unsent` on top. */
function after({ held = [], unsent = [], answer, only = ONLY_TODO }: { held?: Change[]; unsent?: Change[]; answer: Change[]; only?: ItemId[] | "everything" }) {
  const replica: Replica = emptyReplica();
  for (const changes of [held, unsent, answer]) merge(replica, changes);
  return { replica, ...leaveOnlyWhatIsReached(replica, unsent, answer, only) };
}

const path = item("work", ROOT);
const todo = item("todo", "work");
const call = item("call", "todo");

describe("what a limited answer leaves on the device", () => {
  it("is what the answer holds, without what it lacks", () => {
    const { replica, tookSomething } = after({ held: [...path, ...todo, ...call, ...item("garden", ROOT)], answer: [...path, ...todo] });
    expect(Object.keys(replica).sort()).toEqual(["todo", "work"]);
    expect(tookSomething).toBe(true);
  });

  it("takes nothing when the answer holds it all", () => {
    const held = [...path, ...todo, ...call];
    expect(after({ held, answer: held }).tookSomething).toBe(false);
  });

  it("keeps an unsent edit inside the reach and drops one outside it", () => {
    const inside = change("call", "text", "call the vet today");
    const outside = change("garden", "text", "Yard");
    const { replica, pending } = after({ held: [...path, ...todo, ...call, ...item("garden", ROOT)], unsent: [inside, outside], answer: [...path, ...todo, ...call] });
    expect(pending).toEqual([inside]);
    expect(replica.call.text?.value).toBe("call the vet today");
    expect(replica.garden).toBeUndefined();
  });

  it("keeps an unsent item with what is under it when it hangs in the reach, and drops one that does not", () => {
    const unsent = [...item("new", "todo"), ...item("under", "new"), ...item("stray", "garden")];
    const { replica, pending } = after({ held: [...path, ...todo, ...item("garden", ROOT)], unsent, answer: [...path, ...todo] });
    expect(Object.keys(replica).sort()).toEqual(["new", "todo", "under", "work"]);
    expect(pending.map((each) => each.item)).not.toContain("stray");
  });

  it("drops an unsent edit of an item that left the reach, though the edit is newer", () => {
    const { replica, pending } = after({ held: [...path, ...todo, ...call], unsent: [change("call", "text", "mine")], answer: [...path, ...todo] });
    expect(replica.call).toBeUndefined();
    expect(pending).toEqual([]);
  });

  it("holds of a path item only what the answer says, and how it is folded here", () => {
    const held = [...path, change("work", "note", "old note"), change("work", "collapsed", true), ...todo];
    const { replica } = after({ held, answer: [...path, ...todo] });
    expect(Object.keys(replica.work).sort()).toEqual(["collapsed", "parent", "position", "text"]);
  });

  it("gives a path item renamed here its name from the server back", () => {
    const { replica, pending } = after({ held: [...path, ...todo], unsent: [change("work", "text", "Mine")], answer: [...path, ...todo] });
    expect(replica.work.text?.value).toBe("work");
    expect(pending).toEqual([]);
  });

  it("keeps an unsent deletion of an item the answer still holds", () => {
    const deletion = change("call", "deleted", true);
    const { replica, pending } = after({ held: [...path, ...todo, ...call], unsent: [deletion], answer: [...path, ...todo, ...call] });
    expect(replica.call.deleted?.value).toBe(true);
    expect(pending).toEqual([deletion]);
  });

  it("keeps the deletion alone of an item deleted here and gone from the answer", () => {
    const { replica, tookSomething } = after({ held: [...path, ...todo, ...call, change("call", "deleted", true)], answer: [...path, ...todo] });
    expect(Object.keys(replica.call)).toEqual(["deleted"]);
    expect(tookSomething).toBe(false);
  });

  it("forgets an unsent deletion of an item that left the reach, so that the item shows when it returns", () => {
    const { replica, pending } = after({ held: [...path, ...todo, ...call], unsent: [change("call", "deleted", true)], answer: [...path, ...todo] });
    expect(replica.call).toBeUndefined();
    expect(pending).toEqual([]);
  });

  it("ends when items deleted since hang under each other", () => {
    const crossed = [...item("one", "two"), ...item("two", "one"), change("one", "deleted", true), change("two", "deleted", true)];
    const { replica } = after({ held: [...path, ...todo], answer: [...path, ...todo, ...crossed] });
    expect(Object.keys(replica).sort()).toEqual(["one", "todo", "two", "work"]);
  });

  it("is all of the answer for a reach that only leaves something out", () => {
    const { replica } = after({ held: [...path, ...todo, ...item("secret", ROOT)], answer: [...path, ...todo], only: "everything" });
    expect(Object.keys(replica).sort()).toEqual(["todo", "work"]);
  });
});
