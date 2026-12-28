import { IncomingMessage, Server, ServerResponse, createServer } from "node:http";
import { FileSource, ItemId } from "../src/model";
import { UNKNOWN_TYPE } from "../src/fileItems";
import { APP_NEWER_THAN_OUTLINE, APP_OLDER_THAN_OUTLINE, MANAGES_CLIENTS, NO_SUCH_FILE, OUTSIDE_REACH, SLOW_DOWN, BAD_CLOCK, SyncRequest, ThisClient, parseSyncRequest } from "../src/sync/protocol";
import { MOST_AHEAD_MS, timeOf } from "../src/sync/clock";
import { Change } from "../src/sync/replica";
import { Budget, WindowSize } from "./budget";
import { Refusal } from "./clients";
import { KeptFile } from "./files";
import { Store } from "./store";
import { sendAppFile } from "./app-files";

export interface ServerOptions {
  store: Store;
  /** The shared token, which works until it is retired. */
  token: string;
  /** Origins allowed to call from a browser; `*` allows any, which is safe because nothing is sent without a token. */
  origins: string[];
  appDir?: string;
  now?: () => number;
  budgets?: Partial<Budgets>;
}

/** What one client may send, and how many failed pairings all callers share: behind a proxy the server sees no caller address. */
interface Budgets {
  requests: WindowSize;
  uploadedBytes: WindowSize;
  failedPairings: WindowSize;
}

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const BUDGETS: Budgets = {
  requests: { limit: 600, length: MINUTE },
  uploadedBytes: { limit: 500 * 1024 * 1024, length: DAY },
  failedPairings: { limit: 60, length: MINUTE },
};

const MAX_SMALL_BODY = 1024;
const MAX_BODY = 10 * 1024 * 1024;
export const MAX_FILE = 10 * 1024 * 1024;
const FILE_LIST = "/files";
const FILE_PATH = /^\/files\/([^/]+)$/;

const CLIENT_CALL = /^\/clients\/([^/]+)\/(code|token)$/;

class TooLarge extends Error {}

export function createSyncServer({ store, token, origins, appDir, now = Date.now, budgets }: ServerOptions): Server {
  const sizes = { ...BUDGETS, ...budgets };
  const requests = new Budget(sizes.requests, now);
  const uploadedBytes = new Budget(sizes.uploadedBytes, now);
  const failedPairings = new Budget(sizes.failedPairings, now);
  store.clients.open(token, now);

  return createServer((request, response) => {
    allowOrigin(request, response, origins);
    const path = pathOf(request);
    if (path === null) return send(response, 400, { error: "not an address" });
    answer(request, response, path).catch((error) => {
      console.error(error);
      if (response.headersSent) response.destroy();
      else send(response, 500, { error: "the server failed" });
    });
  });

  async function answer(request: IncomingMessage, response: ServerResponse, path: string): Promise<void> {
    if (request.method === "OPTIONS") return send(response, 204);

    if (request.method === "GET" && path === "/health") return send(response, 200, { ok: true });
    if (appDir && request.method === "GET" && !FILE_PATH.test(path) && path !== FILE_LIST && (await sendAppFile(response, appDir, path))) return;
    if (request.method === "POST" && path === "/pair") return pair(request, response, store, failedPairings);

    const client = store.clients.holding(request.headers.authorization?.replace(/^Bearer /, "") ?? "");
    if (!client) return send(response, 401, { error: "missing or wrong token" });
    const wait = requests.spend(client.id);
    if (wait !== null) return slowDown(response, wait);

    if (request.method === "POST" && path === "/sync") return sync(request, response, store, client, now() + MOST_AHEAD_MS);
    if (request.method === "GET" && path === "/client") return send(response, 200, withRights(store, client));
    if (path === "/clients" || path.startsWith("/clients/")) return manageClients(request, response, store, client, path);

    if (request.method === "GET" && path === FILE_LIST) return send(response, 200, { files: store.filesFor(client) });
    const fileItem = FILE_PATH.exec(path)?.[1];
    if (fileItem) return fileOfItem(request, response, store, client, fileItem, (bytes) => uploadedBytes.spend(client.id, bytes));
    return send(response, 404, { error: "not found" });
  }
}

function pathOf(request: IncomingMessage): string | null {
  const address = request.url ?? "/";
  return URL.canParse(address, "http://localhost") ? new URL(address, "http://localhost").pathname : null;
}

async function sync(request: IncomingMessage, response: ServerResponse, store: Store, client: ThisClient, latestTime: number): Promise<void> {
  let sync: SyncRequest | undefined;
  try {
    sync = parseSyncRequest(JSON.parse((await readBody(request, MAX_BODY)).toString("utf8")));
    const schema = store.schema();
    const asked = sync.schema ?? 0;
    if (asked !== schema) return send(response, 409, { error: asked < schema ? APP_OLDER_THAN_OUTLINE : APP_NEWER_THAN_OUTLINE, schema });
    requireClocksUpTo(latestTime, sync.changes, store);
    store.write(sync.changes, client);
    return send(response, 200, store.answerTo(client, sync.since));
  } catch (error) {
    if (error instanceof Refusal) return refuse(response, error.message === OUTSIDE_REACH && !sync?.knowsLimits ? withoutItems(error) : error);
    return send(response, 400, { error: (error as Error).message });
  }
}

/** A build that knows no limits would delete the items named here and ask for them again, and not get them. */
function withoutItems(refusal: Refusal): Refusal {
  return new Refusal(refusal.status, refusal.message);
}

/** The highest clock wins a field for good, so none may lie further ahead than one the outline already holds. */
function requireClocksUpTo(latestTime: number, changes: Change[], store: Store): void {
  const ahead = changes.findIndex((change) => timeOf(change.clock) > latestTime);
  if (ahead === -1) return;
  const latestHeld = store.latestTime();
  const refused = changes.findIndex((change) => timeOf(change.clock) > Math.max(latestTime, latestHeld));
  if (refused !== -1) throw new Error(`change ${refused}: ${BAD_CLOCK}`);
}

function withRights(store: Store, client: ThisClient): ThisClient {
  const reach = store.reachedBy(client)?.named();
  return { ...client, ...(store.clients.rightsOf(client).writes ? {} : { access: "read" }), ...(reach ? { reach } : {}) };
}

async function pair(request: IncomingMessage, response: ServerResponse, store: Store, failedPairings: Budget): Promise<void> {
  const body = await readBody(request, MAX_SMALL_BODY).then((bytes) => JSON.parse(bytes.toString("utf8")) as { code?: unknown } | null).catch(() => null);
  const traded = typeof body?.code === "string" ? store.clients.trade(body.code) : null;
  if (traded) return send(response, 200, { ...traded, client: withRights(store, traded.client) });
  const wait = failedPairings.spend("everyone");
  return wait === null ? send(response, 401, { error: "unknown or used code" }) : slowDown(response, wait);
}

function manageClients(request: IncomingMessage, response: ServerResponse, store: Store, client: ThisClient, path: string): void {
  if (!client.manages) return send(response, 403, { error: MANAGES_CLIENTS, items: [] });
  try {
    if (request.method === "GET" && path === "/clients") return send(response, 200, store.clients.list());
    if (request.method === "DELETE" && path === "/clients/shared") {
      store.clients.retireShared();
      return send(response, 204);
    }
    const [, id, what] = CLIENT_CALL.exec(path) ?? [];
    if (request.method !== "POST" || !id) return send(response, 404, { error: "not found" });
    return send(response, 200, what === "code" ? store.clients.newCode(decoded(id), client) : { token: store.clients.newToken(decoded(id), client) });
  } catch (error) {
    if (error instanceof Refusal) return refuse(response, error);
    throw error;
  }
}

function decoded(id: string, unknown = "no such client"): string {
  try {
    return decodeURIComponent(id);
  } catch {
    throw new Refusal(404, unknown);
  }
}

function refuse(response: ServerResponse, refusal: Refusal): void {
  send(response, refusal.status, { error: refusal.message, items: refusal.items });
}

function slowDown(response: ServerResponse, waitMs: number): void {
  const retryAfter = Math.max(1, Math.ceil(waitMs / 1000));
  response.setHeader("Retry-After", String(retryAfter));
  send(response, 429, { error: SLOW_DOWN, retryAfter });
}

type SpendBytes = (bytes: number) => number | null;

async function fileOfItem(request: IncomingMessage, response: ServerResponse, store: Store, client: ThisClient, path: string, spendBytes: SpendBytes): Promise<void> {
  try {
    const item = decoded(path, NO_SUCH_FILE);
    if (request.method === "GET") return sendFile(response, store.fileFor(client, item));
    if (request.method === "PUT") return await saveFile(request, response, store, client, item, spendBytes);
    if (request.method === "POST") return await copyFile(request, response, store, client, item, spendBytes);
    if (request.method !== "DELETE") return send(response, 404, { error: "not found" });
    store.deletePrivateFile(client, item);
    return send(response, 204);
  } catch (error) {
    if (error instanceof Refusal) return refuse(response, error);
    if (error instanceof TooLarge) return send(response, 413, { error: `files are limited to ${MAX_FILE / 1024 / 1024} MB` });
    throw error;
  }
}

async function saveFile(request: IncomingMessage, response: ServerResponse, store: Store, client: ThisClient, item: ItemId, spendBytes: SpendBytes): Promise<void> {
  const bytes = await readBody(request, MAX_FILE);
  store.requireFileItem(client, item);
  if (keptAlready(response, store, client, item)) return;
  const wait = spendBytes(bytes.length);
  if (wait !== null) return slowDown(response, wait);
  store.saveFile(client, item, request.headers["content-type"] ?? UNKNOWN_TYPE, bytes);
  return send(response, 201, { item });
}

async function copyFile(request: IncomingMessage, response: ServerResponse, store: Store, client: ThisClient, item: ItemId, spendBytes: SpendBytes): Promise<void> {
  const source = fileSourceIn(await readBody(request, MAX_SMALL_BODY));
  if (!source) return send(response, 400, { error: "name the item or the hash to copy" });
  store.requireFileItem(client, item);
  if (keptAlready(response, store, client, item)) return;
  const from = store.fileToCopy(client, source);
  const wait = spendBytes(from.size);
  if (wait !== null) return slowDown(response, wait);
  store.copyFile(client, item, from.item);
  return send(response, 201, { item });
}

function keptAlready(response: ServerResponse, store: Store, client: ThisClient, item: ItemId): boolean {
  if (!store.hasFile(item)) return false;
  store.keepFileAgain(client, item);
  send(response, 201, { item });
  return true;
}

function fileSourceIn(body: Buffer): FileSource | null {
  try {
    const { item, hash } = JSON.parse(body.toString("utf8")) as { item?: unknown; hash?: unknown };
    if (typeof item === "string") return { item };
    return typeof hash === "string" ? { hash } : null;
  } catch {
    return null;
  }
}

function sendFile(response: ServerResponse, file: KeptFile | null): void {
  if (!file) return send(response, 404, { error: NO_SUCH_FILE });
  response.writeHead(200, {
    "Content-Type": file.type,
    "Cache-Control": "private, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox; default-src 'none'",
    "Content-Disposition": "attachment",
  });
  response.end(Buffer.from(file.bytes));
}

function allowOrigin(request: IncomingMessage, response: ServerResponse, origins: string[]): void {
  const origin = request.headers.origin;
  if (!origin || !(origins.includes("*") || origins.includes(origin))) return;
  response.setHeader("Access-Control-Allow-Origin", origin);
  response.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  response.setHeader("Access-Control-Max-Age", "86400");
  response.setHeader("Vary", "Origin");
}

function readBody(request: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new TooLarge("request too large"));
        request.resume();
      } else {
        chunks.push(chunk);
      }
    });
    request.on("end", () => resolve(Buffer.concat(chunks)));
    request.on("error", reject);
  });
}

function send(response: ServerResponse, status: number, body?: unknown): void {
  response.writeHead(status, body === undefined ? {} : { "Content-Type": "application/json" });
  response.end(body === undefined ? undefined : JSON.stringify(body));
}
