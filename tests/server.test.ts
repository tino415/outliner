import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AddressInfo } from "node:net";
import { Server } from "node:http";
import { rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { MAX_FILE, createSyncServer } from "../server/app";
import { SHARED as EVERYONE } from "../server/clients";
import { Store } from "../server/store";
import { Change, Replica, materialize, merge, whoDeleted } from "../src/sync/replica";
import { MIGRATIONS, Migration, SCHEMA } from "../src/migrations";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync } from "node:fs";

const token = "test-token-0123456789";
let server: Server;
let store: Store;
let base: string;
let time: number;

beforeEach(async () => {
  time = 0;
  store = new Store(":memory:", MIGRATIONS, () => time);
  server = createSyncServer({ store, token, origins: ["https://app.example"] });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  store.close();
});

function sync(body: unknown, headers: Record<string, string> = { Authorization: `Bearer ${token}` }) {
  return fetch(`${base}/sync`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify({ schema: SCHEMA, ...(body as object) }) });
}

const at = (time: string) => `${time.padStart(11, "0")}-00000-test`;
const change = (item: string, value: string, time: string): Change => ({ item, field: "text", value, clock: at(time) });

describe("sync server", () => {
  it("stores changes and hands back everything after a sequence number", async () => {
    const first = await (await sync({ since: 0, changes: [change("a", "one", "1"), change("b", "two", "1")] })).json();
    expect(first.seq).toBe(2);
    expect(first.changes.map((c: Change) => c.value)).toEqual(["one", "two"]);

    const second = await (await sync({ since: 2, changes: [change("a", "uno", "2")] })).json();
    expect(second).toEqual({ seq: 3, changes: [change("a", "uno", "2")], schema: SCHEMA, now: expect.any(Number) });

    const nothingNew = await (await sync({ since: 3, changes: [] })).json();
    expect(nothingNew).toEqual({ seq: 3, changes: [], schema: SCHEMA, now: expect.any(Number) });
  });

  it("answers 200 to a push that renames Bookmarks, drops that field and keeps the rest", async () => {
    const pushed = await sync({ since: 0, changes: [change("bookmarks", "Pages", "1"), change("bookmarks", "Bookmarks", "2"), change("other", "kept", "1"), { item: "bookmarks", field: "completed", value: true, clock: at("3") }] });
    expect(pushed.status).toBe(200);
    const stored = (await pushed.json()).changes as Change[];
    expect(stored.map((c) => [c.item, c.field, c.value])).toEqual([
      ["bookmarks", "text", "Bookmarks"],
      ["other", "text", "kept"],
    ]);
  });

  it("drops a push that renames Settings or Capture templates, or completes them, and keeps the rest", async () => {
    const pushed = await sync({
      since: 0,
      changes: [change("settings", "Prefs", "1"), change("capture-templates", "Templates", "1"), { item: "capture-templates", field: "completed", value: true, clock: at("2") }, change("other", "kept", "1")],
    });
    expect(pushed.status).toBe(200);
    const stored = (await pushed.json()).changes as Change[];
    expect(stored.map((c) => [c.item, c.field, c.value])).toEqual([["other", "text", "kept"]]);
  });

  it("drops a push that renames Plugins and keeps the rest", async () => {
    const pushed = await sync({ since: 0, changes: [change("plugins", "Scripts", "1"), change("other", "kept", "1")] });
    expect(pushed.status).toBe(200);
    const stored = (await pushed.json()).changes as Change[];
    expect(stored.map((c) => [c.item, c.field, c.value])).toEqual([["other", "text", "kept"]]);
  });

  it("drops a push that renames Shortcuts and keeps the rest", async () => {
    const pushed = await sync({ since: 0, changes: [change("shortcuts", "Keys", "1"), change("other", "kept", "1")] });
    expect(pushed.status).toBe(200);
    const stored = (await pushed.json()).changes as Change[];
    expect(stored.map((c) => [c.item, c.field, c.value])).toEqual([["other", "text", "kept"]]);
  });

  it("keeps the change with the later clock whatever order they arrive in", async () => {
    await sync({ since: 0, changes: [change("a", "later", "5")] });
    const answer = await (await sync({ since: 0, changes: [change("a", "earlier", "3")] })).json();
    expect(answer.changes).toEqual([change("a", "later", "5")]);
  });

  it("rejects requests without the token", async () => {
    expect((await sync({ since: 0, changes: [] }, {})).status).toBe(401);
    expect((await sync({ since: 0, changes: [] }, { Authorization: "Bearer wrong" })).status).toBe(401);
  });

  it("rejects malformed changes and stores none of them", async () => {
    const response = await sync({ since: 0, changes: [change("a", "fine", "1"), { item: "b", field: "owner", value: "x", clock: at("1") }] });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain("unknown field owner");
    expect(store.latestSeq()).toBe(0);
  });

  it("stores a property as a field of its own, a removed one as null", async () => {
    const set = { item: "a", field: "prop:effort", value: "1h", clock: at("1") };
    const removed = { item: "a", field: "prop:kcal", value: null, clock: at("1") };
    const answer = await (await sync({ since: 0, changes: [set, removed] })).json();
    expect(answer.changes).toEqual([set, removed]);
    const response = await sync({ since: 0, changes: [{ item: "a", field: "prop:bad key", value: "x", clock: at("2") }] });
    expect(response.status).toBe(400);
  });

  it("answers CORS preflights for allowed origins only", async () => {
    const allowed = await fetch(`${base}/sync`, { method: "OPTIONS", headers: { Origin: "https://app.example" } });
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get("access-control-allow-origin")).toBe("https://app.example");
    const other = await fetch(`${base}/sync`, { method: "OPTIONS", headers: { Origin: "https://evil.example" } });
    expect(other.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("allows PUT from the browser, for files", async () => {
    const allowed = await fetch(`${base}/files/x`, { method: "OPTIONS", headers: { Origin: "https://app.example" } });
    expect(allowed.headers.get("access-control-allow-methods")).toContain("PUT");
    expect(allowed.headers.get("access-control-allow-methods")).toContain("DELETE");
  });

  it("keeps data across restarts of the store", async () => {
    const file = `/tmp/outline-test-${process.pid}-${Date.now()}.db`;
    const first = new Store(file);
    first.write([change("a", "kept", "1")]);
    first.close();
    const second = new Store(file);
    expect(second.changesAfter(0)).toEqual([change("a", "kept", "1")]);
    second.close();
    rmSync(file);
  });
});

describe("the outline's schema", () => {
  it("refuses a request without a schema with 409 and writes none of its changes", async () => {
    const response = await sync({ since: 0, changes: [change("a", "sent by an older app", "1")], schema: undefined });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "This app is older than the outline. Reload it to sync again.", schema: SCHEMA });
    expect(store.latestSeq()).toBe(0);
  });

  it("refuses a request above the outline's schema with 409", async () => {
    const response = await sync({ since: 0, changes: [change("a", "sent by a newer app", "1")], schema: SCHEMA + 1 });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "This app is newer than the outline. It syncs again once the server is updated.", schema: SCHEMA });
    expect(store.latestSeq()).toBe(0);
  });

  it("names the outline's schema in every answer", async () => {
    expect((await (await sync({ since: 0, changes: [] })).json()).schema).toBe(SCHEMA);
  });
});

describe("migrating at start", () => {
  let directory: string;
  let file: string;
  const titled = (item: string, text: string, clock: string): Change[] => [change(item, text, clock), { item, field: "parent", value: "root", clock: at(clock) }, { item, field: "position", value: "a", clock: at(clock) }];
  const atSchemaZero = (changes: Change[]) => {
    const old = new Store(file, []);
    old.write(changes);
    old.close();
  };
  const rows = (table: string) => {
    const db = new DatabaseSync(file);
    const found = db.prepare(`select item, field, value, clock from ${table} order by item, field`).all();
    db.close();
    return found;
  };
  const storedSchema = () => {
    const db = new DatabaseSync(file);
    const row = db.prepare("select value from meta where key = 'schema'").get() as { value: string } | undefined;
    db.close();
    return row?.value;
  };

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "outline-migrate-"));
    file = join(directory, "outline.db");
  });
  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  it("lifts the #tag in a title of a database at schema 0 and ends at SCHEMA", () => {
    atSchemaZero(titled("a", "Buy milk #errand", "1"));
    const migrated = new Store(file);
    expect(migrated.schema()).toBe(SCHEMA);
    const fields = Object.fromEntries(migrated.changesAfter(0).filter((each) => each.item === "a").map((each) => [each.field, each.value]));
    migrated.close();
    expect(fields.text).toBe("Buy milk");
    expect(fields["prop:tags"]).toBe("errand");
  });

  it("keeps the fields as they were in fields_before_migration", () => {
    atSchemaZero(titled("a", "Buy milk #errand", "1"));
    const before = rows("fields");
    new Store(file).close();
    expect(rows("fields_before_migration")).toEqual(before);
  });

  it("leaves the fields and the schema as they were when a migration throws", () => {
    atSchemaZero(titled("a", "Buy milk #errand", "1"));
    const before = rows("fields");
    const throws: Migration = () => {
      throw new Error("broken migration");
    };
    expect(() => new Store(file, [...MIGRATIONS, throws])).toThrow("broken migration");
    expect(rows("fields")).toEqual(before);
    expect(storedSchema()).toBeUndefined();
  });

  it("refuses to open a database at a schema above its migrations", () => {
    new Store(file, [...MIGRATIONS, (doc) => doc]).close();
    expect(() => new Store(file, MIGRATIONS)).toThrow(`the outline is at schema ${SCHEMA + 1}, this server writes schema ${SCHEMA}`);
  });

  it("makes each attachment link a file item with the bytes its hash named, and drops the files no item holds", () => {
    const contents = { shared: "shared picture", noted: "noted plan", inline: "inline clip", leftover: "nobody's" };
    const hashOf = (name: keyof typeof contents) => createHash("sha256").update(contents[name]).digest("hex");
    const link = (label: string, name: keyof typeof contents, picture = "") => `${picture}[${label}](att:${hashOf(name)})`;
    atSchemaZero([
      ...titled("first", link("shot", "shared", "!"), "1"),
      ...titled("second", link("again.png", "shared", "!"), "1"),
      ...titled("report", `See ${link("clip.webm", "inline")} first`, "1"),
      { item: "report", field: "note", value: `Steps\n${link("plan.md", "noted")}\nend`, clock: at("1") },
      ...titled("sealed", link("secret.png", "shared", "!"), "1"),
      { item: "sealed", field: "note", value: "🔒private:1:home:QUJDRA==", clock: at("1") },
    ]);
    const db = new DatabaseSync(file);
    db.exec("create table files (hash text primary key, type text not null, bytes blob not null)");
    for (const name of Object.keys(contents) as (keyof typeof contents)[]) db.prepare("insert into files values (?, 'image/png', ?)").run(hashOf(name), Buffer.from(contents[name]));
    db.close();

    const migrated = new Store(file);
    const replica: Replica = {};
    merge(replica, migrated.changesAfter(0));
    const outline = materialize(replica).items;
    const [plan, clip] = [`report-${hashOf("noted").slice(0, 12)}`, `report-${hashOf("inline").slice(0, 12)}`];
    expect([outline.first, outline.second, outline[plan], outline[clip]].map((item) => [item.text, item.properties])).toEqual([
      ["shot.png", { type: "file" }],
      ["again.png", { type: "file" }],
      ["plan.md", { type: "file" }],
      ["clip.webm", { type: "file" }],
    ]);
    expect(outline.report.text).toBe(`See [[id:${clip}][clip.webm]] first`);
    expect(outline.report.note).toBe("Steps\nend");
    expect(outline.report.children.sort()).toEqual([plan, clip].sort());
    const kept = (item: string) => Buffer.from(migrated.fileFor(EVERYONE, item)!.bytes).toString();
    expect(["first", "second", "sealed", plan, clip].map(kept)).toEqual(["shared picture", "shared picture", "shared picture", "noted plan", "inline clip"]);
    expect(migrated.filesFor(EVERYONE)).toHaveLength(5);
    migrated.close();
    expect(() => rows("files")).toThrow("no such table: files");
  });

  it("leaves latestSeq as it was on a second open", () => {
    atSchemaZero(titled("a", "Buy milk #errand", "1"));
    const first = new Store(file);
    const seq = first.latestSeq();
    first.close();
    const second = new Store(file);
    expect(second.latestSeq()).toBe(seq);
    second.close();
  });
});

describe("what is deleted", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const auth = (own: string) => ({ Authorization: `Bearer ${own}` });
  const clockAt = (ms: number) => at(ms.toString(36));
  const write = (item: string, field: Change["field"], value: Change["value"], ms = 1): Change => ({ item, field, value, clock: clockAt(ms) });
  const item = (id: string, parent: string, text: string): Change[] => [write(id, "text", text), write(id, "note", "a note"), write(id, "prop:price", "80"), write(id, "deleted", false), write(id, "parent", parent), write(id, "position", "a")];
  const send = (changes: Change[], own = token) => sync({ since: store.latestSeq(), changes }, auth(own));
  const held = (): Replica => {
    const replica: Replica = {};
    merge(replica, store.changesAfter(0));
    return replica;
  };

  async function tokenOf(client: string): Promise<string> {
    await send([write(client, "text", client), write(client, "deleted", false), write(client, "parent", "clients"), write(client, "position", "a")]);
    return (await (await fetch(`${base}/clients/${client}/token`, { method: "POST", headers: auth(token) })).json()).token;
  }

  beforeEach(async () => {
    await send([...item("trip", "root", "Trip"), ...item("rome", "trip", "Rome"), ...item("garden", "root", "Garden")]);
  });

  it("carries the client that sent the deletion, in the answer to it and to every other client", async () => {
    const [phone, mac] = [await tokenOf("phone"), await tokenOf("mac")];
    const answer = await (await send([write("rome", "deleted", true, 2)], phone)).json();
    expect(answer.changes).toEqual([write("rome", "deleted", true, 2), write("rome", "deletedBy", "phone", 2)]);
    expect(whoDeleted(held(), "rome")).toBe("phone");

    await send([write("rome", "deleted", true, 3)], mac);
    expect(whoDeleted(held(), "rome")).toBe("mac");
    await send([write("rome", "deleted", true, 3)], phone);
    expect(whoDeleted(held(), "rome")).toBe("mac");
    await send([write("garden", "deleted", true, 3)]);
    expect(whoDeleted(held(), "garden")).toBe("shared");
  });

  it("carries none once it came back, and none that a client made up", async () => {
    const phone = await tokenOf("phone");
    await send([write("rome", "deleted", true, 2)], phone);
    await send([write("rome", "deleted", false, 3)], phone);
    expect(whoDeleted(held(), "rome")).toBeUndefined();
    const refused = await send([write("rome", "deletedBy", "mac", 4)], phone);
    expect({ status: refused.status, ...(await refused.json()) }).toMatchObject({ status: 400, error: expect.stringContaining("unknown field deletedBy") });
  });

  it("is emptied on day 31 and not on day 29, with what was in it", async () => {
    await send([write("trip", "deleted", true, 2)]);
    const before = held();
    for (const day of [1, 15, 29]) {
      time = day * DAY;
      await send([]);
      expect(held()).toEqual(before);
    }
    time = 31 * DAY;
    const since = store.latestSeq();
    const { changes } = await (await sync({ since, changes: [] })).json();
    expect(changes.map((each: Change) => [each.item, each.field, each.value])).toEqual(["trip", "rome"].flatMap((id) => [[id, "text", ""], [id, "note", ""], [id, "prop:price", null]]));
    expect(held().trip).toMatchObject({ deleted: { value: true }, parent: { value: "root" }, position: { value: "a" } });
    expect(held().garden).toEqual(before.garden);
  });

  it("is emptied once a day, and an item moved under it yesterday stays", async () => {
    await send([write("trip", "deleted", true, 2)]);
    await send([write("garden", "parent", "trip", 30 * DAY)]);
    time = 31 * DAY;
    await send([]);
    expect([held().rome.text!.value, held().garden.text!.value]).toEqual(["", "Garden"]);
    await send([write("rome", "text", "written late", DAY)]);
    await send([]);
    expect(held().rome.text!.value).toBe("written late");
    time = 32 * DAY;
    await send([]);
    expect(held().rome.text!.value).toBe("");
  });

  it("is answered with the time of the server, by which a device empties what the server cannot see", async () => {
    time = 5 * DAY;
    expect((await (await send([])).json()).now).toBe(5 * DAY);
  });

  it("drops the bytes of a file that went only with the item above it, 30 days after it is emptied", async () => {
    await send([...item("photo", "rome", "photo.png"), write("photo", "prop:type", "file")]);
    expect((await fetch(`${base}/files/photo`, { method: "PUT", headers: auth(token), body: "bytes" })).status).toBe(201);
    await send([write("rome", "deleted", true, 2)]);
    const files = async () => (await (await fetch(`${base}/files`, { headers: auth(token) })).json()).files.length;
    time = 31 * DAY;
    await send([]);
    expect(await files()).toBe(1);
    time = 62 * DAY;
    expect(await files()).toBe(0);
  });

  it("comes back whole from the last hour of day 30", async () => {
    await send([write("rome", "deleted", true, 2)]);
    time = 30 * DAY - 1;
    await send([write("rome", "deleted", false, time)]);
    time = 90 * DAY;
    await send([]);
    expect(materialize(held()).items.rome).toMatchObject({ text: "Rome", note: "a note", properties: { price: "80" }, parent: "trip" });
  });
});

describe("the files of items", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const bytes = new TextEncoder().encode("a small screenshot");
  const auth = { Authorization: `Bearer ${token}` };
  const write = (item: string, field: Change["field"], value: Change["value"], time = "1"): Change => ({ item, field, value, clock: at(time) });
  const fileItem = (id: string, name: string): Change[] => [write(id, "text", name), write(id, "prop:type", "file"), write(id, "deleted", false), write(id, "parent", "root"), write(id, "position", "a")];
  const put = (item: string, body: Uint8Array<ArrayBuffer> = bytes, headers: Record<string, string> = auth) =>
    fetch(`${base}/files/${encodeURIComponent(item)}`, { method: "PUT", headers: { "Content-Type": "image/png", ...headers }, body });
  const get = (item: string, headers: Record<string, string> = auth) => fetch(`${base}/files/${encodeURIComponent(item)}`, { headers });
  const copy = (to: string, from: object) => fetch(`${base}/files/${encodeURIComponent(to)}`, { method: "POST", headers: auth, body: JSON.stringify(from) });
  const drop = (item: string, headers: Record<string, string> = auth) => fetch(`${base}/files/${encodeURIComponent(item)}`, { method: "DELETE", headers });
  const listed = async () => (await (await fetch(`${base}/files`, { headers: auth })).json()).files;

  beforeEach(async () => {
    await sync({ since: 0, changes: [...fileItem("shot", "shot.png"), ...fileItem("copy", "shot.png"), write("plain", "text", "Plain"), write("plain", "parent", "root")] });
  });

  it("keeps the bytes under the item's id and hands them back with their type", async () => {
    expect((await put("shot")).status).toBe(201);
    const back = await get("shot");
    expect(back.status).toBe(200);
    expect(back.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await back.arrayBuffer())).toEqual(bytes);
  });

  it("sends a file as a download that cannot run in the app's origin", async () => {
    await put("shot", new TextEncoder().encode("<script>alert(1)</script>"), { ...auth, "Content-Type": "text/html" });
    const back = await get("shot");
    expect(back.headers.get("x-content-type-options")).toBe("nosniff");
    expect(back.headers.get("content-security-policy")).toBe("sandbox; default-src 'none'");
    expect(back.headers.get("content-disposition")).toBe("attachment");
  });

  it("takes bytes only for a live file item it holds", async () => {
    await sync({ since: 0, changes: [write("copy", "deleted", true, "2")] });
    for (const item of ["unknown", "plain", "copy", "plain~inside"]) {
      const response = await put(item);
      expect([item, response.status, await response.json()]).toEqual([item, 409, { error: "no such file item" }]);
    }
    expect(await listed()).toEqual([]);
  });

  it("writes the bytes of an item once", async () => {
    await put("shot");
    expect((await put("shot", new TextEncoder().encode("another picture"))).status).toBe(201);
    expect(new Uint8Array(await (await get("shot")).arrayBuffer())).toEqual(bytes);
  });

  it("needs the token to store, read, copy, delete or list a file", async () => {
    await put("shot");
    expect((await put("copy", bytes, {})).status).toBe(401);
    expect((await get("shot", {})).status).toBe(401);
    expect((await drop("shot", {})).status).toBe(401);
    expect((await fetch(`${base}/files/copy`, { method: "POST", body: JSON.stringify({ item: "shot" }) })).status).toBe(401);
    expect((await fetch(`${base}/files`)).status).toBe(401);
    expect(await listed()).toEqual([{ item: "shot", size: bytes.length, type: "image/png" }]);
  });

  it("copies the file of an item or one with that content, and the two go apart", async () => {
    await put("shot");
    expect((await copy("copy", { item: "shot" })).status).toBe(201);
    await sync({ since: 0, changes: [write("shot", "deleted", true, "2"), ...fileItem("third", "shot.png")] });
    expect((await copy("third", { hash: createHash("sha256").update(bytes).digest("hex") })).status).toBe(201);
    time = 31 * DAY;
    expect((await get("shot")).status).toBe(404);
    for (const item of ["copy", "third"]) expect(new Uint8Array(await (await get(item)).arrayBuffer())).toEqual(bytes);
  });

  it("answers 404 when it has no file to copy", async () => {
    for (const from of [{ item: "shot" }, { hash: "0".repeat(64) }]) {
      const response = await copy("copy", from);
      expect([response.status, await response.json()]).toEqual([404, { error: "no such file" }]);
    }
    expect((await copy("copy", {})).status).toBe(400);
  });

  it("drops the bytes 30 days after the item was deleted, and keeps those of one that came back on day 29", async () => {
    await put("shot");
    await put("copy");
    await sync({ since: 0, changes: [write("shot", "deleted", true, "2"), write("copy", "deleted", true, "2")] });
    time = 29 * DAY;
    expect((await get("shot")).status).toBe(200);
    await sync({ since: 0, changes: [write("copy", "deleted", false, "3")] });
    time = 30 * DAY;
    expect((await get("shot")).status).toBe(404);
    expect((await get("copy")).status).toBe(200);
    expect(await listed()).toEqual([{ item: "copy", size: bytes.length, type: "image/png" }]);
  });

  it("has no bytes for an item that comes back on day 31, though no one asked for a file in between", async () => {
    await put("shot");
    await sync({ since: 0, changes: [write("shot", "deleted", true, "2")] });
    time = 31 * DAY;
    await sync({ since: 0, changes: [write("shot", "deleted", false, "3")] });
    expect((await get("shot")).status).toBe(404);
  });

  it("keeps the bytes of an item whose type changes", async () => {
    await put("shot");
    await sync({ since: 0, changes: [write("shot", "prop:type", null, "2")] });
    time = 31 * DAY;
    expect((await get("shot")).status).toBe(200);
  });

  it("deletes no file of an item it can see", async () => {
    await put("shot");
    expect((await drop("shot")).status).toBe(405);
    expect((await get("shot")).status).toBe(200);
  });

  it("refuses a file over the size limit", async () => {
    expect((await put("shot", new Uint8Array(MAX_FILE + 1))).status).toBe(413);
  });

  describe("inside a private item", () => {
    const sealed = "🔒private:1:home:QUJDRA==";

    beforeEach(async () => {
      await sync({ since: 0, changes: [write("journal", "text", "Journal"), write("journal", "parent", "root"), write("journal", "note", sealed)] });
      expect((await put("journal~shot")).status).toBe(201);
    });

    it("are kept while the private item lives and go with it", async () => {
      time = 31 * DAY;
      expect((await get("journal~shot")).status).toBe(200);
      await sync({ since: 0, changes: [write("journal", "deleted", true, "2")] });
      time = 61 * DAY;
      expect((await get("journal~shot")).status).toBe(404);
    });

    it("go 30 days after a device says they are gone, unless one says they are back", async () => {
      await put("journal~kept");
      for (const item of ["journal~shot", "journal~kept"]) expect((await drop(item)).status).toBe(204);
      expect(await listed()).toEqual([
        { item: "journal~kept", size: bytes.length, type: "image/png", deleted: true },
        { item: "journal~shot", size: bytes.length, type: "image/png", deleted: true },
      ]);
      expect((await copy("journal~kept", { item: "journal~kept" })).status).toBe(201);
      time = 30 * DAY;
      expect((await get("journal~shot")).status).toBe(404);
      expect((await get("journal~kept")).status).toBe(200);
      expect((await drop("journal~unknown")).status).toBe(404);
    });

    it("are not there again when the private item comes back on day 31", async () => {
      await sync({ since: 0, changes: [write("journal", "deleted", true, "2")] });
      time = 31 * DAY;
      await sync({ since: 0, changes: [write("journal", "deleted", false, "3")] });
      expect((await get("journal~shot")).status).toBe(404);
    });

    it("go 30 days after the item was made public", async () => {
      await sync({ since: 0, changes: [write("journal", "note", "", "2")] });
      time = 30 * DAY;
      expect((await get("journal~shot")).status).toBe(404);
    });
  });
});
