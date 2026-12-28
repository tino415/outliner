import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Server, request } from "node:http";
import { AddressInfo } from "node:net";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ServerOptions, createSyncServer } from "../server/app";
import { SHARED as EVERYONE } from "../server/clients";
import { Store } from "../server/store";
import { SCHEMA } from "../src/migrations";
import { Change, Field, FieldValue } from "../src/sync/replica";
import { ClientList } from "../src/sync/protocol";

const SHARED = "shared-token-0123456789";
const MINUTE = 60 * 1000;

let directory: string;
let database: string;
let time: number;
let stamps: number;
let store: Store;
let server: Server;
let base: string;

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "outline-clients-"));
  database = join(directory, "outline.db");
  time = 1_800_000_000_000;
  stamps = 0;
  await start();
  await sync(SHARED, ...item("settings", "root", "Settings"), ...item("clients", "settings", "Clients"), ...item("garden", "root", "Garden"));
});

afterEach(async () => {
  await stop();
  rmSync(directory, { recursive: true });
});

async function start(options: Partial<ServerOptions> = {}): Promise<void> {
  store = new Store(database);
  server = createSyncServer({ store, token: SHARED, origins: ["*"], now: () => time, ...options });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function stop(): Promise<void> {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  store.close();
}

async function restart(options: Partial<ServerOptions> = {}): Promise<void> {
  await stop();
  await start(options);
}

function change(id: string, field: Field, value: FieldValue): Change {
  return { item: id, field, value, clock: stampAt(++stamps) };
}

function stampAt(time: number): string {
  return `${time.toString(36).padStart(11, "0")}-00000-test`;
}

function item(id: string, parent: string, text: string): Change[] {
  return [change(id, "text", text), change(id, "deleted", false), change(id, "parent", parent), change(id, "position", "a")];
}

function call(token: string | null, method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(`${base}${path}`, { method, headers: token === null ? {} : { Authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
}

function sync(token: string, ...changes: Change[]): Promise<Response> {
  return call(token, "POST", "/sync", { since: 0, schema: SCHEMA, changes });
}

async function refusal(response: Response): Promise<{ status: number; error: string; items: string[] }> {
  const { error, items } = await response.json();
  return { status: response.status, error, items };
}

async function addClient(id: string, text: string, { managing = false } = {}): Promise<string> {
  await sync(SHARED, ...item(id, "clients", text), ...(managing ? [change(id, "prop:manages", "yes")] : []));
  return (await (await call(SHARED, "POST", `/clients/${id}/token`)).json()).token;
}

async function codeFor(id: string): Promise<string> {
  return (await (await call(SHARED, "POST", `/clients/${id}/code`)).json()).code;
}

const list = async (token = SHARED): Promise<ClientList> => (await call(token, "GET", "/clients")).json();
const listed = async (id: string, token = SHARED) => (await list(token)).clients.find((client) => client.id === id);
const stored = (id: string, field: Field) => store.changesAfter(0).find((each) => each.item === id && each.field === field)?.value;

describe("a client's token", () => {
  it("opens the server for its client, named by the item's text", async () => {
    const token = await addClient("phone", "My phone");
    expect(token).toMatch(/^otl_phone_[\w-]{43}$/);
    expect(await (await call(token, "GET", "/client")).json()).toEqual({ id: "phone", name: "My phone", manages: false });
    expect((await sync(token, ...item("rose", "garden", "Rose"))).status).toBe(200);
    expect(await (await call(SHARED, "GET", "/client")).json()).toEqual({ id: "shared", name: "The shared token", manages: true });
  });

  it("is not in the database file, and neither is a code, only their hashes are", async () => {
    const token = await addClient("phone", "My phone");
    const code = await codeFor("phone");
    const files = readdirSync(directory).map((name) => readFileSync(join(directory, name)).toString("latin1")).join("");
    expect(files).toContain(createHash("sha256").update(token).digest("hex"));
    expect(files).toContain(createHash("sha256").update(code.replace("-", "")).digest("hex"));
    expect(files).not.toContain(token);
    expect(files).not.toContain(code);
    expect(files).not.toContain(code.replace("-", ""));
  });

  it("is in no field of the outline once a client is paired, and neither is its code", async () => {
    const shown = await addClient("backup", "Backup script");
    await sync(SHARED, ...item("phone", "clients", "My phone"));
    const code = await codeFor("phone");
    const { token } = await (await call(null, "POST", "/pair", { code })).json();
    await sync(token, change("garden", "text", "Orchard"));
    const fields = JSON.stringify(store.changesAfter(0));
    expect(fields).toContain("Orchard");
    for (const secret of [shown, token, code, code.replace("-", "")]) expect(fields).not.toContain(secret);
  });

  it("is refused as soon as a managing client deletes the item, and stays so when the item comes back", async () => {
    const token = await addClient("phone", "My phone");
    const laptop = await addClient("laptop", "Laptop", { managing: true });
    expect((await sync(laptop, change("phone", "deleted", true))).status).toBe(200);
    expect((await sync(token)).status).toBe(401);
    expect((await sync(laptop, change("phone", "deleted", false))).status).toBe(200);
    expect(await listed("phone")).toMatchObject({ paired: false });
    expect((await sync(token)).status).toBe(401);
  });

  it("is replaced by the next one", async () => {
    const first = await addClient("phone", "My phone");
    const { token: second } = await (await call(SHARED, "POST", "/clients/phone/token")).json();
    expect((await call(first, "GET", "/client")).status).toBe(401);
    expect((await call(second, "GET", "/client")).status).toBe(200);
  });

  it("stays when the item is completed", async () => {
    const token = await addClient("phone", "My phone");
    await sync(SHARED, change("phone", "completed", true));
    expect((await call(token, "GET", "/client")).status).toBe(200);
  });

  it("is listed with when it was last used and whether the shared token made it", async () => {
    const laptop = await addClient("laptop", "Laptop", { managing: true });
    await sync(laptop, ...item("phone", "clients", "Phone"));
    const { token: phone } = await (await call(laptop, "POST", "/clients/phone/token")).json();
    expect(await listed("phone", laptop)).toEqual({ id: "phone", paired: true, lastUsed: null, fromShared: false, codeExpires: null });
    time += 5 * MINUTE;
    await call(phone, "GET", "/client");
    expect(await listed("phone", laptop)).toMatchObject({ lastUsed: time });
    expect(await listed("laptop", laptop)).toMatchObject({ fromShared: true });
  });

  it("is not made for an item that is no client", async () => {
    await sync(SHARED, ...item("deep", "phone", "Under a client"));
    for (const id of ["garden", "deep", "nothing", "%E0%A4%A"]) expect((await call(SHARED, "POST", `/clients/${id}/token`)).status).toBe(404);
  });
});

describe("a pairing code", () => {
  it("is traded once for a token", async () => {
    await sync(SHARED, ...item("phone", "clients", "My phone"));
    const code = await codeFor("phone");
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(await listed("phone")).toMatchObject({ paired: false, codeExpires: time + 10 * MINUTE });

    const traded = await call(null, "POST", "/pair", { code });
    const { token, client } = await traded.json();
    expect(client).toEqual({ id: "phone", name: "My phone", manages: false });
    expect((await call(token, "GET", "/client")).status).toBe(200);
    expect((await call(null, "POST", "/pair", { code })).status).toBe(401);
    expect(await listed("phone")).toMatchObject({ paired: true, codeExpires: null });
  });

  it("stops working after ten minutes", async () => {
    await sync(SHARED, ...item("phone", "clients", "My phone"));
    const code = await codeFor("phone");
    time += 10 * MINUTE;
    expect((await call(null, "POST", "/pair", { code })).status).toBe(401);
    expect(await listed("phone")).toMatchObject({ paired: false, codeExpires: null });
  });

  it("is read without its dash, in any case, with O as 0 and I and L as 1", async () => {
    await sync(SHARED, ...item("phone", "clients", "My phone"));
    const written = (await codeFor("phone")).replace("-", "").toLowerCase().replaceAll("0", "o").replace("1", "l").replaceAll("1", "i");
    expect((await call(null, "POST", "/pair", { code: ` ${written} ` })).status).toBe(200);
  });

  it("leaves the old token working until it is traded", async () => {
    const old = await addClient("phone", "My phone");
    const code = await codeFor("phone");
    expect((await call(old, "GET", "/client")).status).toBe(200);
    await call(null, "POST", "/pair", { code });
    expect((await call(old, "GET", "/client")).status).toBe(401);
  });

  it("marks the token as made with the shared token when the shared token asked for it", async () => {
    await sync(SHARED, ...item("phone", "clients", "My phone"));
    await call(null, "POST", "/pair", { code: await codeFor("phone") });
    expect(await listed("phone")).toMatchObject({ fromShared: true });
  });

  it("dies with its item", async () => {
    await sync(SHARED, ...item("phone", "clients", "My phone"));
    const code = await codeFor("phone");
    await sync(SHARED, change("phone", "deleted", true));
    await sync(SHARED, change("phone", "deleted", false));
    expect((await call(null, "POST", "/pair", { code })).status).toBe(401);
  });

  it("still works in a minute with sixty failed pairings, which bring a 429", async () => {
    await sync(SHARED, ...item("phone", "clients", "My phone"));
    const code = await codeFor("phone");
    for (let attempt = 0; attempt < 60; attempt++) expect((await call(null, "POST", "/pair", { code: "00000-00000" })).status).toBe(401);
    time += 20_000;
    const slowed = await call(null, "POST", "/pair", { code: "00000-00000" });
    expect(slowed.status).toBe(429);
    expect(slowed.headers.get("Retry-After")).toBe("40");
    expect(await slowed.json()).toEqual({ error: "slow down", retryAfter: 40 });
    expect((await call(null, "POST", "/pair", { code })).status).toBe(200);
  });

  it("is refused when the body holds none", async () => {
    for (const body of [undefined, null, {}, { code: 7 }, { code: "short" }]) expect((await call(null, "POST", "/pair", body)).status).toBe(401);
  });
});

describe("what is under Clients", () => {
  it("is changed only by a client that manages: 403 names the items and nothing is written", async () => {
    const phone = await addClient("phone", "My phone");
    await addClient("laptop", "Laptop", { managing: true });
    const seq = store.latestSeq();

    expect(await refusal(await sync(phone, change("garden", "note", "watered"), change("phone", "prop:manages", "yes")))).toEqual({ status: 403, error: "manages clients", items: ["phone"] });
    expect(await refusal(await sync(phone, ...item("mine", "clients", "Mine")))).toEqual({ status: 403, error: "manages clients", items: ["mine"] });
    expect(await refusal(await sync(phone, change("garden", "parent", "laptop")))).toEqual({ status: 403, error: "manages clients", items: ["garden"] });

    expect(store.latestSeq()).toBe(seq);
    expect(stored("garden", "note")).toBeUndefined();
    expect(stored("phone", "prop:manages")).toBeUndefined();
  });

  it("stays shut to a chain built in one batch, and to deleting", async () => {
    const phone = await addClient("phone", "My phone");
    await addClient("laptop", "Laptop");
    const chained = await refusal(await sync(phone, ...item("a", "b", "A"), ...item("b", "laptop", "B")));
    expect(chained).toEqual({ status: 403, error: "manages clients", items: ["a", "b"] });
    expect((await sync(phone, change("laptop", "deleted", true))).status).toBe(403);
  });

  it("folds for every client", async () => {
    const phone = await addClient("phone", "My phone");
    expect((await sync(phone, change("phone", "collapsed", true))).status).toBe(200);
    expect(stored("phone", "collapsed")).toBe(true);
    expect((await sync(phone, change("phone", "collapsed", false), change("phone", "text", "Renamed"))).status).toBe(403);
  });

  it("is asked about only by a client that manages", async () => {
    const phone = await addClient("phone", "My phone");
    for (const [method, path] of [["GET", "/clients"], ["POST", "/clients/phone/code"], ["POST", "/clients/phone/token"], ["DELETE", "/clients/shared"]]) {
      expect(await refusal(await call(phone, method, path))).toEqual({ status: 403, error: "manages clients", items: [] });
    }
  });
});

describe("what stays, whoever sends the change", () => {
  const SEALED = "🔒private:1:home:AAAA";

  it("is Settings, Clients and the place of a paired client; nothing of the batch is written", async () => {
    const phone = await addClient("phone", "My phone");
    const laptop = await addClient("laptop", "Laptop", { managing: true });
    const seq = store.latestSeq();
    const refused: [string, () => Change][] = [
      ["settings", () => change("settings", "deleted", true)],
      ["clients", () => change("clients", "deleted", true)],
      ["settings", () => change("settings", "parent", "garden")],
      ["clients", () => change("clients", "parent", "root")],
      ["settings", () => change("settings", "note", SEALED)],
      ["clients", () => change("clients", "note", SEALED)],
      ["phone", () => change("phone", "note", SEALED)],
      ["phone", () => change("phone", "prop:private", "home")],
      ["phone", () => change("phone", "parent", "root")],
      ["phone", () => change("phone", "parent", "laptop")],
    ];
    for (const token of [SHARED, laptop, phone]) {
      for (const [id, made] of refused) expect(await refusal(await sync(token, change("garden", "text", "Lost"), made()))).toEqual({ status: 409, error: "stays", items: [id] });
    }
    expect(store.latestSeq()).toBe(seq);
    expect(stored("garden", "text")).toBe("Garden");
  });

  it("takes a change to Settings that an old database holds sealed", async () => {
    const sealed = (clock: string) => ({ ...change("settings", "note", SEALED), clock });
    await stop();
    const old = new DatabaseSync(database);
    old.prepare("insert or replace into fields (item, field, value, clock, seq) values ('settings', 'note', ?, '00000000000-00000-old', 9999)").run(JSON.stringify(SEALED));
    old.close();
    await start();
    expect((await sync(SHARED, sealed(stampAt(9000)), change("garden", "text", "Orchard"))).status).toBe(200);
    expect(stored("garden", "text")).toBe("Orchard");
    expect(await refusal(await sync(SHARED, { ...sealed(stampAt(9001)), item: "clients" }))).toMatchObject({ status: 409, items: ["clients"] });
  });

  it("reads the note of a code node as code, which names no key", async () => {
    await addClient("phone", "My phone");
    expect((await sync(SHARED, ...item("code", "phone", "Example"), change("code", "prop:type", "code"), change("code", "note", ":private: home"))).status).toBe(200);
  });

  it("names what was deleted along with it, so a device can bring all of it back", async () => {
    const answered = await refusal(await sync(SHARED, change("settings", "deleted", true), change("clients", "deleted", true), change("garden", "text", "Orchard")));
    expect(answered.items).toEqual(["settings", "clients"]);
  });

  it("lets Settings be reordered and a client without a token leave", async () => {
    await sync(SHARED, ...item("spare", "clients", "Spare"));
    expect((await sync(SHARED, change("settings", "position", "z"), change("settings", "parent", "root"))).status).toBe(200);
    expect(stored("settings", "position")).toBe("z");
    expect((await sync(SHARED, change("spare", "parent", "garden"))).status).toBe(200);
  });
});

describe("the last client that manages", () => {
  it("cannot be removed once the shared token is retired", async () => {
    const laptop = await addClient("laptop", "Laptop", { managing: true });
    const phone = await addClient("phone", "My phone", { managing: true });
    expect((await call(laptop, "DELETE", "/clients/shared")).status).toBe(204);
    expect((await sync(laptop, change("phone", "prop:manages", null))).status).toBe(200);
    expect(await (await call(phone, "GET", "/client")).json()).toMatchObject({ manages: false });

    const last = { status: 409, error: "last managing client", items: ["laptop"] };
    expect(await refusal(await sync(laptop, change("laptop", "deleted", true)))).toEqual(last);
    expect(await refusal(await sync(laptop, change("laptop", "prop:manages", null)))).toEqual(last);
    expect(stored("laptop", "prop:manages")).toBe("yes");
  });

  it("may hand the right to manage to another paired client in one batch", async () => {
    const phone = await addClient("phone", "My phone", { managing: true });
    await addClient("tablet", "Tablet");
    await call(phone, "DELETE", "/clients/shared");
    expect((await sync(phone, change("phone", "prop:manages", null), change("tablet", "prop:manages", "yes"))).status).toBe(200);
    expect((await sync(phone, change("phone", "text", "Mine"))).status).toBe(403);
  });

  it("must be there before the shared token is retired", async () => {
    await addClient("phone", "My phone");
    await sync(SHARED, ...item("unpaired", "clients", "Unpaired"), change("unpaired", "prop:manages", "yes"));
    expect(await refusal(await call(SHARED, "DELETE", "/clients/shared"))).toEqual({ status: 409, error: "last managing client", items: [] });
    expect((await list()).shared).toEqual({ works: true, lastUsed: time });
  });
});

describe("the shared token", () => {
  it("is refused for good once retired, and a new one on the server works", async () => {
    const laptop = await addClient("laptop", "Laptop", { managing: true });
    await call(laptop, "DELETE", "/clients/shared");
    expect((await sync(SHARED)).status).toBe(401);
    expect((await list(laptop)).shared.works).toBe(false);

    await restart();
    expect((await sync(SHARED)).status).toBe(401);

    await restart({ token: "another-shared-token-012345" });
    expect((await sync("another-shared-token-012345")).status).toBe(200);
    expect((await sync(SHARED)).status).toBe(401);
    expect((await sync(laptop)).status).toBe(200);

    await restart();
    expect((await sync(SHARED)).status).toBe(401);
  });
});

describe("budgets", () => {
  it("stop a client past its requests a minute, and no other", async () => {
    const phone = await addClient("phone", "My phone");
    await restart({ budgets: { requests: { limit: 2, length: MINUTE } } });
    expect((await sync(phone)).status).toBe(200);
    expect((await sync(phone)).status).toBe(200);
    const slowed = await sync(phone);
    expect(slowed.status).toBe(429);
    expect(await slowed.json()).toEqual({ error: "slow down", retryAfter: 60 });
    expect((await sync(SHARED)).status).toBe(200);
    time += MINUTE;
    expect((await sync(phone)).status).toBe(200);
  });

  it("stop uploads past the day's bytes", async () => {
    await restart({ budgets: { uploadedBytes: { limit: 10, length: 24 * 60 * MINUTE } } });
    for (const id of ["long", "short", "ok"]) store.write([...item(id, "root", id), change(id, "prop:type", "file")]);
    const upload = (id: string, content: string) => fetch(`${base}/files/${id}`, { method: "PUT", headers: { Authorization: `Bearer ${SHARED}` }, body: content });
    expect((await upload("long", "eight by")).status).toBe(201);
    const slowed = await upload("short", "three");
    expect(slowed.status).toBe(429);
    expect(await slowed.json()).toEqual({ error: "slow down", retryAfter: 24 * 60 * 60 });
    expect(store.filesFor(EVERYONE)).toHaveLength(1);
    expect((await upload("ok", "ok")).status).toBe(201);
    expect((await upload("long", "eight by")).status).toBe(201);
  });
});

it("a path no address can hold is answered 400, and the server goes on", async () => {
  const { port } = server.address() as AddressInfo;
  const status = await new Promise((resolve, reject) => request({ port, host: "127.0.0.1", path: "//" }, (response) => resolve(response.statusCode)).on("error", reject).end());
  expect(status).toBe(400);
  expect((await sync(SHARED)).status).toBe(200);
});

it("a database from before clients opens with every row unpaired", async () => {
  await stop();
  const old = new DatabaseSync(database);
  old.exec("drop table client_tokens; drop table pairings");
  old.close();
  await start();
  expect(await list()).toEqual({ shared: { works: true, lastUsed: time }, clients: [] });
});
