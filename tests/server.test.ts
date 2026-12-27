import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AddressInfo } from "node:net";
import { Server } from "node:http";
import { rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { MAX_FILE, createSyncServer } from "../server/app";
import { Store } from "../server/store";
import { Change } from "../src/sync/replica";
import { MIGRATIONS, Migration, SCHEMA } from "../src/migrations";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync } from "node:fs";

const token = "test-token-0123456789";
let server: Server;
let store: Store;
let base: string;

beforeEach(async () => {
  store = new Store(":memory:");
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
    expect(second).toEqual({ seq: 3, changes: [change("a", "uno", "2")], schema: SCHEMA });

    const nothingNew = await (await sync({ since: 3, changes: [] })).json();
    expect(nothingNew).toEqual({ seq: 3, changes: [], schema: SCHEMA });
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

  it("allows PUT from the browser, for attachments", async () => {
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

describe("attachments", () => {
  const bytes = new TextEncoder().encode("a small screenshot");
  const hash = createHash("sha256").update(bytes).digest("hex");
  const auth = { Authorization: `Bearer ${token}` };
  const put = (name: string, body: Uint8Array<ArrayBuffer>, headers: Record<string, string> = auth) =>
    fetch(`${base}/files/${name}`, { method: "PUT", headers: { "Content-Type": "image/png", ...headers }, body });

  it("stores a file under its SHA-256 and hands it back with its type", async () => {
    expect((await put(hash, bytes)).status).toBe(201);
    const back = await fetch(`${base}/files/${hash}`, { headers: auth });
    expect(back.status).toBe(200);
    expect(back.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await back.arrayBuffer())).toEqual(bytes);
  });

  it("sends a file as a download that cannot run in the app's origin", async () => {
    const page = new TextEncoder().encode("<script>alert(1)</script>");
    const pageHash = createHash("sha256").update(page).digest("hex");
    await put(pageHash, page, { ...auth, "Content-Type": "text/html" });
    const back = await fetch(`${base}/files/${pageHash}`, { headers: auth });
    expect(back.headers.get("x-content-type-options")).toBe("nosniff");
    expect(back.headers.get("content-security-policy")).toBe("sandbox; default-src 'none'");
    expect(back.headers.get("content-disposition")).toBe("attachment");
  });

  it("refuses a file whose content does not match the name", async () => {
    const response = await put("0".repeat(64), bytes);
    expect(response.status).toBe(400);
    expect((await fetch(`${base}/files/${"0".repeat(64)}`, { headers: auth })).status).toBe(404);
  });

  it("needs the token to store or read a file", async () => {
    expect((await put(hash, bytes, {})).status).toBe(401);
    await put(hash, bytes);
    expect((await fetch(`${base}/files/${hash}`)).status).toBe(401);
  });

  it("deletes a file, and says so when there is none", async () => {
    await put(hash, bytes);
    expect((await fetch(`${base}/files/${hash}`, { method: "DELETE", headers: auth })).status).toBe(204);
    expect((await fetch(`${base}/files/${hash}`, { headers: auth })).status).toBe(404);
    const again = await fetch(`${base}/files/${hash}`, { method: "DELETE", headers: auth });
    expect(again.status).toBe(404);
    expect(await again.json()).toEqual({ error: "no such file" });
  });

  it("needs the token to delete a file", async () => {
    await put(hash, bytes);
    expect((await fetch(`${base}/files/${hash}`, { method: "DELETE" })).status).toBe(401);
    expect((await fetch(`${base}/files/${hash}`, { headers: auth })).status).toBe(200);
  });

  it("lists every file with its hash, size and type, with the token only", async () => {
    await put(hash, bytes);
    expect((await fetch(`${base}/files`)).status).toBe(401);
    const listed = await fetch(`${base}/files`, { headers: auth });
    expect(await listed.json()).toEqual({ files: [{ hash, size: bytes.length, type: "image/png" }] });
  });

  it("refuses a file over the size limit", async () => {
    const big = new Uint8Array(MAX_FILE + 1);
    const response = await put(createHash("sha256").update(big).digest("hex"), big);
    expect(response.status).toBe(413);
  });
});
