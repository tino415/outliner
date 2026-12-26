import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AddressInfo } from "node:net";
import { Server, createServer } from "node:http";
import { SyncError, exchange, pair, thisClient } from "../src/sync/client";

let server: Server;
let endpoint: { server: string; token: string };
let status: number;
let answer: unknown;

beforeEach(async () => {
  [status, answer] = [200, { seq: 0, changes: [] }];
  server = createServer((_, response) => {
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(answer));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  endpoint = { server: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, token: "token" };
});

afterEach(() => new Promise((resolve) => server.close(resolve)));

describe("exchange", () => {
  it("refuses an answer that names no schema", async () => {
    await expect(exchange(endpoint, { since: 0, changes: [] })).rejects.toThrow("The server is older than this app and cannot sync with it");
  });

  it("names the items a refusal is about, and the server's reason on its own", async () => {
    [status, answer] = [403, { error: "only a client that manages clients changes them", items: ["a", "b"] }];
    const refused = await exchange(endpoint, { since: 0, changes: [] }).catch((error: SyncError) => error);
    expect(refused).toMatchObject({ status: 403, items: ["a", "b"], reason: "only a client that manages clients changes them", message: "the server answered 403: only a client that manages clients changes them: a, b" });
  });

  it("says how long the server asks to wait", async () => {
    [status, answer] = [429, { error: "slow down", retryAfter: 17 }];
    await expect(exchange(endpoint, { since: 0, changes: [] })).rejects.toMatchObject({ status: 429, retryAfter: 17 });
  });
});

describe("pair and thisClient", () => {
  it("tells a code the server does not know from a token it refuses", async () => {
    [status, answer] = [401, { error: "unknown or used code" }];
    await expect(pair(endpoint.server, "K7QM2-9XWPD")).rejects.toThrow("The server does not know this pairing code. A code works once, for 10 minutes; make a new one.");
    await expect(thisClient(endpoint)).rejects.toThrow("the server refused the token");
  });

  it("answers null for a server older than clients", async () => {
    [status, answer] = [404, { error: "not found" }];
    expect(await thisClient(endpoint)).toBeNull();
  });
});
