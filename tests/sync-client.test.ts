import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AddressInfo } from "node:net";
import { Server, createServer } from "node:http";
import { exchange } from "../src/sync/client";

let server: Server;
let endpoint: { server: string; token: string };

beforeEach(async () => {
  server = createServer((_, response) => {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ seq: 0, changes: [] }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  endpoint = { server: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, token: "token" };
});

afterEach(() => new Promise((resolve) => server.close(resolve)));

describe("exchange", () => {
  it("refuses an answer that names no schema", async () => {
    await expect(exchange(endpoint, { since: 0, changes: [] })).rejects.toThrow("The server is older than this app and cannot sync with it");
  });
});
