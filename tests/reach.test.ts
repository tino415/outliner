import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Server } from "node:http";
import { AddressInfo } from "node:net";
import { createSyncServer } from "../server/app";
import { Store } from "../server/store";
import { MIGRATIONS, SCHEMA } from "../src/migrations";
import { Change, Field, FieldValue } from "../src/sync/replica";
import { SyncResponse, ThisClient } from "../src/sync/protocol";
import { Clock } from "../src/sync/clock";
import { reachOf, ruleIn } from "../src/sync/reach";
import { TRASH_STAYS_MS } from "../src/trash";

const SHARED = "shared-token-0123456789";
const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;

let time: number;
let store: Store;
let server: Server;
let base: string;

/** root: Projects (Garden (Rose), Trip (Rome (Hotel))), Diary, Settings (Clients) */
beforeEach(async () => {
  time = NOW - DAY;
  store = new Store(":memory:", MIGRATIONS, () => NOW);
  server = createSyncServer({ store, token: SHARED, origins: ["*"], now: () => NOW });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await send(
    SHARED,
    ...item("settings", "root", "Settings"),
    ...item("clients", "settings", "Clients"),
    ...item("projects", "root", "Projects"),
    ...item("garden", "projects", "Garden"),
    ...item("rose", "garden", "Rose"),
    ...item("trip", "projects", "Trip"),
    ...item("rome", "trip", "Rome"),
    ...item("hotel", "rome", "Hotel"),
    ...item("diary", "root", "Diary"),
  );
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  store.close();
});

function stampAt(wall: number, after = "test"): string {
  return `${wall.toString(36).padStart(11, "0")}-00000-${after}`;
}

function change(id: string, field: Field, value: FieldValue): Change {
  return { item: id, field, value, clock: stampAt(++time) };
}

function item(id: string, parent: string, text: string): Change[] {
  return [change(id, "text", text), change(id, "note", `note of ${id}`), change(id, "deleted", false), change(id, "parent", parent), change(id, "position", "a")];
}

function call(token: string, method: string, path: string, body?: BodyInit): Promise<Response> {
  return fetch(`${base}${path}`, { method, headers: { Authorization: `Bearer ${token}` }, body });
}

function sync(token: string, since: number, ...changes: Change[]): Promise<Response> {
  return call(token, "POST", "/sync", JSON.stringify({ since, schema: SCHEMA, knowsLimits: true, changes }));
}

const send = (token: string, ...changes: Change[]) => sync(token, store.latestSeq(), ...changes);
const received = async (token: string, since = 0): Promise<SyncResponse> => (await sync(token, since)).json();
const whoIs = async (token: string): Promise<ThisClient> => (await call(token, "GET", "/client")).json();
const linkTo = (id: string) => `[[id:${id}][a title]]`;

let rules = 0;

async function addRule(client: string, text: string): Promise<string> {
  const id = `rule-${++rules}`;
  await send(SHARED, ...item(id, client, text));
  return id;
}

async function clientWith({ rules = [], ...properties }: { rules?: string[]; manages?: string; access?: string }): Promise<string> {
  await send(SHARED, ...item("agents", "clients", "Agents"), ...Object.entries(properties).map(([key, value]) => change("agents", `prop:${key}`, value)));
  for (const rule of rules) await addRule("agents", rule);
  return (await (await call(SHARED, "POST", "/clients/agents/token")).json()).token;
}

async function itemsReceived(token: string): Promise<string[]> {
  return [...new Set((await received(token)).changes.map((each) => each.item))].sort();
}

async function expectRefused(token: string, items: string[], ...changes: Change[]): Promise<void> {
  const seq = store.latestSeq();
  const response = await send(token, ...changes);
  expect({ status: response.status, ...(await response.json()) }).toEqual({ status: 403, error: "outside reach", items });
  expect(store.latestSeq()).toBe(seq);
}

describe("a rule under a client's row", () => {
  it("starts with Only: or Except: and names the item of its first link by id", () => {
    expect(ruleIn(`Only: ${linkTo("garden")}`)).toEqual({ kind: "only", item: "garden" });
    expect(ruleIn(` except: [[Trip]] and ${linkTo("rome")} and ${linkTo("rose")}`)).toEqual({ kind: "except", item: "rome" });
    expect(ruleIn("Only: [[Garden]]")).toEqual({ kind: "only", item: null });
    expect(ruleIn(`Also ${linkTo("garden")}`)).toBeNull();
  });

  it("limits the client to what the usable Only rules link, or to everything without one", () => {
    expect(reachOf([`Except: ${linkTo("rome")}`, "a remark"])).toEqual({ only: "everything", except: ["rome"] });
    expect(reachOf([`Only: ${linkTo("garden")}`, "Only: [[Trip]]"])).toEqual({ only: ["garden"], except: [] });
    expect(reachOf(["Only:"])).toEqual({ only: [], except: [] });
  });
});

describe("what a limited client is sent", () => {
  it("is one subtree, and of the items on the path above it only text, parent and position", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    const { changes, limited } = await received(token);
    const fieldsOf = (id: string) => changes.filter((each) => each.item === id).map((each) => each.field).sort();
    expect(limited).toBe(true);
    expect([...new Set(changes.map((each) => each.item))].sort()).toEqual(["garden", "projects", "rose"]);
    expect(fieldsOf("projects")).toEqual(["parent", "position", "text"]);
    expect(fieldsOf("garden")).toEqual(["deleted", "note", "parent", "position", "text"]);
    expect(fieldsOf("rose")).toEqual(["deleted", "note", "parent", "position", "text"]);
  });

  it("holds no field of a left-out subtree", async () => {
    const token = await clientWith({ rules: [`Except: ${linkTo("trip")}`] });
    expect(await itemsReceived(token)).toEqual(["clients", "diary", "garden", "projects", "rose", "settings"]);
  });

  it("holds nothing of an included subtree inside a left-out one", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`, `Only: ${linkTo("rome")}`, `Except: ${linkTo("trip")}`] });
    expect(await itemsReceived(token)).toEqual(["garden", "projects", "rose"]);
  });

  it("holds no item under Clients, also when a rule links one or Settings", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("settings")}`, `Only: ${linkTo("agents")}`] });
    expect(await itemsReceived(token)).toEqual(["clients", "settings"]);
  });

  it("stays the same when the item a rule links is moved and renamed", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    await send(SHARED, change("garden", "parent", "diary"), change("garden", "text", "Yard"));
    expect(await itemsReceived(token)).toEqual(["diary", "garden", "rose"]);
  });

  it("is nothing when its one Only rule links a deleted item", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    await send(SHARED, change("garden", "deleted", true), change("rose", "deleted", true));
    expect(await received(token)).toMatchObject({ changes: [], limited: true });
  });

  it("is nothing when its rule links an item by title, also after another item takes that title", async () => {
    const token = await clientWith({ rules: ["Only: [[Garden]]"] });
    expect(await itemsReceived(token)).toEqual([]);
    await send(SHARED, change("diary", "text", "Garden"));
    expect(await itemsReceived(token)).toEqual([]);
  });

  it("is nothing after a text change outside its reach", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    const { seq } = await received(token);
    await send(SHARED, change("diary", "text", "Journal"), change("projects", "note", "secret"));
    expect(await received(token, seq)).toEqual({ seq: seq + 2, changes: [], schema: SCHEMA, now: expect.any(Number) });
  });

  it("is all it reaches after a change to an item in it, to a name above it, to a place or a deletion anywhere and to its own row", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    const row = change("agents", "text", "Bots");
    const rule = change(`rule-${rules}`, "note", "why");
    for (const told of [change("rose", "note", "red"), change("projects", "text", "Work"), change("hotel", "parent", "trip"), change("diary", "deleted", true), row, rule]) {
      const { seq } = await received(token);
      await send(SHARED, { ...told, clock: stampAt(++time) });
      const after = await received(token, seq);
      expect(after.limited, told.item).toBe(true);
      expect([...new Set(after.changes.map((each) => each.item))].sort()).toEqual(["garden", "projects", "rose"]);
    }
  });

  it("is all it reaches when it asks from the start, also when that is nothing", async () => {
    const token = await clientWith({ rules: ["Only:"] });
    expect(await received(token, 0)).toMatchObject({ changes: [], limited: true });
  });

  it("is all it reaches once an item came in, and nothing while nothing did", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    const { seq } = await received(token);
    expect(await received(token, seq)).toEqual({ seq, changes: [], schema: SCHEMA, now: expect.any(Number) });
    await send(SHARED, change("hotel", "parent", "garden"));
    const after = await received(token, seq);
    expect(after.limited).toBe(true);
    expect([...new Set(after.changes.map((each) => each.item))].sort()).toEqual(["garden", "hotel", "projects", "rose"]);
  });

  it("follows the rules as they are edited", async () => {
    const token = await clientWith({ rules: [] });
    expect((await received(token)).limited).toBeUndefined();
    const rule = await addRule("agents", `Only: ${linkTo("garden")}`);
    expect(await itemsReceived(token)).toEqual(["garden", "projects", "rose"]);
    await send(SHARED, change(rule, "deleted", true));
    expect((await received(token)).limited).toBeUndefined();
  });

  it("is not disturbed by an item with the id __proto__", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    await send(SHARED, ...item("__proto__", "root", "Odd"));
    expect(await itemsReceived(token)).toEqual(["garden", "projects", "rose"]);
    expect(({} as Record<string, unknown>).text).toBeUndefined();
  });
});

describe("what the server says of a client", () => {
  it("names the subtrees it reaches and how many are left out, never which", async () => {
    const token = await clientWith({ access: "read", rules: [`Only: ${linkTo("projects")}`, `Only: ${linkTo("gone")}`, `Except: ${linkTo("trip")}`] });
    expect(await whoIs(token)).toEqual({ id: "agents", name: "Agents", manages: false, access: "read", reach: { only: ["projects"], leftOut: 1 } });
  });

  it("is the same when a code is traded", async () => {
    await clientWith({ rules: [`Except: ${linkTo("trip")}`] });
    const { code } = await (await call(SHARED, "POST", "/clients/agents/code")).json();
    const { client } = await (await fetch(`${base}/pair`, { method: "POST", body: JSON.stringify({ code }) })).json();
    expect(client).toEqual({ id: "agents", name: "Agents", manages: false, reach: { only: "everything", leftOut: 1 } });
  });

  it("is that a row with manages and a limit does not manage, and its change under Clients answers 403", async () => {
    for (const limit of [{ rules: [`Only: ${linkTo("garden")}`] }, { rules: [`Except: ${linkTo("trip")}`] }, { rules: ["Except: [[Trip]]"] }, { access: "read" }, { access: " Read" }]) {
      const token = await clientWith({ manages: "yes", ...limit });
      expect(await whoIs(token)).toMatchObject({ manages: false });
      expect((await call(token, "GET", "/clients")).status).toBe(403);
      expect((await send(token, change("agents", "text", "Mine"))).status).toBe(403);
      await send(SHARED, change("agents", "prop:access", null), ...Array.from({ length: rules }, (_, i) => change(`rule-${i + 1}`, "deleted", true)));
      expect(await whoIs(token)).toMatchObject({ manages: true });
    }
  });

  it("counts a limited row as none that manages when the shared token is to go", async () => {
    const token = await clientWith({ manages: "yes" });
    expect((await call(token, "DELETE", "/clients/shared")).status).toBe(204);
    const response = await send(token, ...item("limit", "agents", `Only: ${linkTo("garden")}`));
    expect([response.status, await response.json()]).toEqual([409, { error: "last managing client", items: ["agents", "limit"] }]);
  });

  it("is read again for a change sent before its right to manage was taken away", async () => {
    await clientWith({ manages: "yes" });
    const asItWas: ThisClient = { id: "agents", name: "Agents", manages: true };
    await send(SHARED, change("agents", "prop:manages", null));
    expect(() => store.write([change("agents", "prop:manages", "yes")], asItWas)).toThrow("manages clients");
  });
});

describe("what a limited client writes", () => {
  it("is kept inside its reach", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    const response = await send(token, ...item("tulip", "garden", "Tulip"), ...item("bulb", "tulip", "Bulb"), change("rose", "deleted", true), change("garden", "note", "watered"));
    expect(response.status).toBe(200);
    expect(await itemsReceived(token)).toEqual(["bulb", "garden", "projects", "rose", "tulip"]);
  });

  it("is refused as a whole when one item is outside, and nothing is written", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    await expectRefused(token, ["diary"], change("rose", "text", "Red rose"), change("diary", "text", "Read"));
    await expectRefused(token, ["projects"], change("projects", "text", "Mine"));
    await expectRefused(token, ["new"], ...item("new", "root", "New"));
    await expectRefused(token, ["new"], ...item("new", "projects", "New"));
    await expectRefused(token, ["loose"], change("loose", "text", "Without a parent"));
  });

  it("is refused without naming items to a build that knows no limits, which would delete them", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    const response = await call(token, "POST", "/sync", JSON.stringify({ since: 0, schema: SCHEMA, changes: [change("diary", "text", "Read")] }));
    expect([response.status, await response.json()]).toEqual([403, { error: "outside reach" }]);
  });

  it("is refused also when an older clock would have kept the change out", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    await expectRefused(token, ["diary"], { item: "diary", field: "text", value: "Read", clock: stampAt(1) });
  });

  it("does not move an item out of reach, nor move or delete what its rule links", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`, `Only: ${linkTo("rome")}`] });
    await expectRefused(token, ["rose"], change("rose", "parent", "diary"));
    await expectRefused(token, ["garden"], change("garden", "parent", "diary"));
    await expectRefused(token, ["garden"], change("garden", "parent", "rome"));
    await expectRefused(token, ["garden"], change("garden", "position", "z"));
    await expectRefused(token, ["garden"], change("garden", "deleted", true));
    expect((await send(token, change("rose", "parent", "rome"))).status).toBe(200);
  });

  it("does not pull an item from outside into reach", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    await expectRefused(token, ["diary"], change("diary", "parent", "garden"));
  });

  it("does not bring back a deleted item from outside", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    await send(SHARED, change("diary", "deleted", true));
    await expectRefused(token, ["diary"], change("diary", "text", "Read"));
    await expectRefused(token, ["diary"], change("diary", "deleted", false), change("diary", "parent", "garden"));
  });

  it("does not delete an item that holds a left-out subtree", async () => {
    const token = await clientWith({ rules: [`Except: ${linkTo("rome")}`] });
    await expectRefused(token, ["trip"], change("trip", "deleted", true));
    await expectRefused(token, ["projects", "trip"], change("projects", "deleted", true), change("trip", "deleted", true), change("garden", "deleted", true));
    expect((await send(token, change("garden", "deleted", true), change("rose", "deleted", true))).status).toBe(200);
  });

  it("adds and reorders at the top when it reaches everything but a subtree", async () => {
    const token = await clientWith({ rules: [`Except: ${linkTo("trip")}`] });
    expect((await send(token, ...item("new", "root", "New"), change("diary", "position", "z"))).status).toBe(200);
    await expectRefused(token, ["agents"], change("agents", "collapsed", true));
  });

  it("is refused in any form from a client that only reads, which still receives", async () => {
    const token = await clientWith({ access: "read" });
    const seq = store.latestSeq();
    const response = await send(token, change("rose", "collapsed", true));
    expect([response.status, await response.json()]).toEqual([403, { error: "read only" }]);
    expect(store.latestSeq()).toBe(seq);
    const { changes, limited } = await received(token);
    expect(limited).toBeUndefined();
    expect(changes).toEqual(store.changesAfter(0));
  });
});

describe("what was deleted in the part a limited client reaches", () => {
  const deletion = (id: string) => change(id, "deleted", true);
  const comeback = (id: string, parent: string) => [change(id, "deleted", false), change(id, "parent", parent)];
  const valueHeld = (id: string, field: Field) => store.changesAfter(0).find((each) => each.item === id && each.field === field)?.value;

  it("is sent whole to it, whoever deleted it, and comes back under its id", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    await send(SHARED, ...item("tulip", "garden", "Tulip"));
    for (const [deleting, id] of [[token, "rose"], [SHARED, "tulip"]]) {
      await send(deleting, deletion(id));
      const sent = (await received(token)).changes.filter((each) => each.item === id);
      expect(Object.fromEntries(sent.map(({ field, value }) => [field, value]))).toMatchObject({ deleted: true, note: `note of ${id}`, parent: "garden" });
      expect((await send(token, ...comeback(id, "garden"))).status).toBe(200);
      expect(valueHeld(id, "deleted")).toBe(false);
    }
  });

  it("comes back with the deleted item it was in", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("trip")}`] });
    await send(SHARED, deletion("rome"), deletion("hotel"));
    expect(await itemsReceived(token)).toEqual(["hotel", "projects", "rome", "trip"]);
    expect((await send(token, ...comeback("rome", "trip"), ...comeback("hotel", "rome"))).status).toBe(200);
    expect(valueHeld("hotel", "deleted")).toBe(false);
  });

  it("comes back in the nearest place that is left", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("trip")}`] });
    await send(SHARED, deletion("rome"), deletion("hotel"));
    expect((await send(token, ...comeback("hotel", "trip"))).status).toBe(200);
    expect(valueHeld("rome", "deleted")).toBe(true);
  });

  it("is told of a change to it", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    await send(SHARED, deletion("rose"));
    const { seq } = await received(token);
    await send(SHARED, change("rose", "note", "red"));
    expect((await received(token, seq)).changes).toContainEqual(expect.objectContaining({ item: "rose", field: "note", value: "red" }));
  });

  async function expectKeptFrom(token: string, id: string, parent: string): Promise<void> {
    expect(await itemsReceived(token)).not.toContain(id);
    const refused = await send(token, ...comeback(id, parent));
    expect([refused.status, (await refused.json()).error]).toEqual([403, "outside reach"]);
    expect(valueHeld(id, "deleted")).toBe(true);
  }

  it("holds nothing deleted elsewhere", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    await send(SHARED, deletion("hotel"), deletion("diary"));
    await expectKeptFrom(token, "hotel", "garden");
    await expectKeptFrom(token, "diary", "garden");
  });

  it("holds nothing that hung under a left-out item, also once that one is deleted", async () => {
    const token = await clientWith({ rules: [`Except: ${linkTo("rome")}`] });
    await send(SHARED, deletion("hotel"));
    await expectKeptFrom(token, "hotel", "garden");
    await send(SHARED, deletion("rome"));
    await expectKeptFrom(token, "hotel", "garden");
    await expectKeptFrom(token, "rome", "garden");
  });

  it("holds nothing that hung in an item encrypted since, nor in one encrypted and deleted", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("projects")}`] });
    await send(SHARED, deletion("hotel"), change("rome", "note", "🔒private:1:home:QUJDRA=="));
    await expectKeptFrom(token, "hotel", "garden");
    await send(SHARED, deletion("rome"));
    await expectKeptFrom(token, "hotel", "garden");
  });

  it("holds nothing that hung under an item moved into an encrypted one since", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("projects")}`] });
    await send(SHARED, deletion("hotel"));
    await send(SHARED, deletion("rome"), change("rome", "text", ""), change("rome", "note", ""));
    await expectKeptFrom(token, "hotel", "garden");
  });

  it("holds nothing that hung under an item moved into an encrypted one, also once another device deletes the old id again", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("projects")}`] });
    await send(SHARED, deletion("hotel"));
    await send(SHARED, deletion("rome"), change("rome", "text", ""), change("rome", "note", ""));
    await send(SHARED, deletion("rome"));
    await expectKeptFrom(token, "hotel", "garden");
    await send(SHARED, deletion("rome"));
    await expectKeptFrom(token, "hotel", "garden");
  });

  it("comes back in the nearest place also when the item it was in only went with the one above", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("projects")}`] });
    await send(SHARED, deletion("hotel"));
    await send(SHARED, deletion("trip"));
    expect((await send(token, ...comeback("hotel", "garden"))).status).toBe(200);
    expect(valueHeld("hotel", "deleted")).toBe(false);
  });

  it("holds nothing of what its Only rule names once that is deleted", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`, `Only: ${linkTo("trip")}`] });
    await send(SHARED, deletion("garden"), deletion("rose"));
    await expectKeptFrom(token, "rose", "trip");
    await expectKeptFrom(token, "garden", "trip");
  });

  it("holds no deleted client and no rule of one", async () => {
    const token = await clientWith({ rules: [`Except: ${linkTo("trip")}`] });
    await send(SHARED, ...item("phone", "clients", "Phone"), ...item("limit", "phone", `Only: ${linkTo("rose")}`));
    await send(SHARED, deletion("limit"));
    await expectKeptFrom(token, "limit", "garden");
    await send(SHARED, deletion("phone"));
    await expectKeptFrom(token, "phone", "garden");
    await expectKeptFrom(token, "limit", "garden");
  });

  it("is not sent once it is gone for 30 days, nor is what was added under it since", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    const deletedAgo = (id: string, ago: number): Change => ({ item: id, field: "deleted", value: true, clock: stampAt(NOW - ago) });
    for (const id of ["tulip", "bulb"]) store.write(item(id, "garden", id).map((each) => ({ ...each, clock: stampAt(1) })));
    store.write([deletedAgo("tulip", TRASH_STAYS_MS), deletedAgo("bulb", TRASH_STAYS_MS - 1)]);
    await send(SHARED, ...item("leaf", "tulip", "Leaf"));
    expect(await itemsReceived(token)).toEqual(["bulb", "garden", "projects", "rose"]);
  });
});

describe("the files of a limited client", () => {
  const sealed = "🔒private:1:home:QUJDRA==";
  const put = (token: string, id: string, content = id) => call(token, "PUT", `/files/${encodeURIComponent(id)}`, content);
  const answer = async (response: Response) => [response.status, await response.json()];

  beforeEach(async () => {
    for (const [id, parent] of [["leaf.png", "garden"], ["map.png", "trip"], ["me.png", "diary"]]) {
      await send(SHARED, ...item(id, parent, id), change(id, "prop:type", "file"));
      expect((await put(SHARED, id)).status).toBe(201);
    }
    await send(SHARED, change("rose", "note", sealed));
    expect((await put(SHARED, "rose~inside")).status).toBe(201);
  });

  it("are the ones of the items it reaches; any other answers 404", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    const { files } = await (await call(token, "GET", "/files")).json();
    expect(files.map((file: { item: string }) => file.item)).toEqual(["leaf.png"]);
    expect(await (await call(token, "GET", "/files/leaf.png")).text()).toBe("leaf.png");
    for (const id of ["map.png", "me.png", "rose~inside"]) expect(await answer(await call(token, "GET", `/files/${encodeURIComponent(id)}`))).toEqual([404, { error: "no such file" }]);
  });

  it("are added under what it reaches and nowhere else, and copied from there alone", async () => {
    const token = await clientWith({ rules: [`Only: ${linkTo("garden")}`] });
    await send(token, ...item("bud.png", "garden", "bud.png"), change("bud.png", "prop:type", "file"));
    expect(await answer(await call(token, "POST", "/files/bud.png", JSON.stringify({ item: "me.png" })))).toEqual([404, { error: "no such file" }]);
    expect((await call(token, "POST", "/files/bud.png", JSON.stringify({ item: "leaf.png" }))).status).toBe(201);
    for (const id of ["me.png", "rose~new", "diary~new"]) expect(await answer(await put(token, id))).toEqual([403, { error: "outside reach" }]);
    expect(await answer(await call(token, "DELETE", "/files/rose~inside"))).toEqual([403, { error: "outside reach" }]);
    expect((await (await call(SHARED, "GET", "/files")).json()).files).toHaveLength(5);
  });

  it("are read and not written by a client that only reads", async () => {
    const token = await clientWith({ access: "read" });
    expect((await call(token, "GET", "/files/me.png")).status).toBe(200);
    for (const [method, id] of [["PUT", "me.png"], ["POST", "me.png"], ["DELETE", "rose~inside"]]) {
      expect(await answer(await call(token, method, `/files/${id}`, JSON.stringify({ item: "me.png" })))).toEqual([403, { error: "read only" }]);
    }
  });
});

describe("a clock", () => {
  const at = (clock: string): Change => ({ item: "rose", field: "text", value: "Red rose", clock });
  const refusal = async (clock: string) => {
    const response = await send(SHARED, at(clock));
    return response.status === 200 ? 200 : [response.status, (await response.json()).error];
  };

  it("more than a day ahead is refused as a bad clock", async () => {
    expect(await refusal(stampAt(NOW + DAY + 1))).toEqual([400, "change 0: bad clock"]);
    expect(await refusal(stampAt(NOW + DAY))).toBe(200);
  });

  it("more than a day ahead is refused also by an empty outline", async () => {
    const empty = new Store(":memory:", MIGRATIONS, () => NOW);
    const other = createSyncServer({ store: empty, token: SHARED, origins: ["*"], now: () => NOW });
    await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve));
    const body = JSON.stringify({ since: 0, schema: SCHEMA, changes: [at(stampAt(NOW + DAY + 1))] });
    const response = await fetch(`http://127.0.0.1:${(other.address() as AddressInfo).port}/sync`, { method: "POST", headers: { Authorization: `Bearer ${SHARED}` }, body });
    expect([response.status, (await response.json()).error]).toEqual([400, "change 0: bad clock"]);
    other.closeAllConnections();
    await new Promise((resolve) => other.close(resolve));
    empty.close();
  });

  it("follows one with the highest counter and is still a stamp", async () => {
    const clock = new Clock("test", () => NOW);
    const highest = `${stampAt(NOW + DAY).slice(0, 11)}-zzzzz-other`;
    clock.observe(highest);
    const next = clock.tick();
    expect(next > highest).toBe(true);
    expect(next).toBe(`${stampAt(NOW + DAY + 1).slice(0, 11)}-00000-test`);
  });

  it("no later than the latest the store holds is accepted", async () => {
    store.write([{ item: "diary", field: "note", value: "from a wrong clock", clock: stampAt(NOW + 9 * DAY) }]);
    expect(await refusal(stampAt(NOW + 9 * DAY + 1))).toEqual([400, "change 0: bad clock"]);
    expect(await refusal(stampAt(NOW + 9 * DAY))).toBe(200);
  });

  it("that carries a migration's suffix is accepted", async () => {
    expect(await refusal(`${stampAt(NOW)}.tab+0001`)).toBe(200);
  });

  it("that starts with no stamp is refused", async () => {
    for (const clock of ["", "1", "zzzzzzzzzzz", stampAt(NOW).toUpperCase(), ` ${stampAt(NOW)}`]) expect(await refusal(clock)).toEqual([400, "change 0: bad clock"]);
  });
});
