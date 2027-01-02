import { afterEach, describe, expect, it, vi } from "vitest";
import { tellGoneFiles } from "../src/goneFiles";
import { Replica, merge } from "../src/sync/replica";

const endpoint = { server: "http://sync.test", token: "t" };

function replicaWhere(...items: [string, boolean][]): Replica {
  const replica: Replica = {};
  merge(replica, items.map(([item, deleted]) => ({ item, field: "deleted", value: deleted, clock: "0000000000001:0000:a" })));
  return replica;
}

function serverHolding(...files: { item: string; deleted?: boolean }[]) {
  const calls: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (init?.method !== "GET") calls.push(`${init?.method} ${decodeURIComponent(String(url).split("/files/")[1])}`);
    return new Response(JSON.stringify({ files: files.map((file) => ({ size: 1, type: "text/plain", ...file })) }), { status: 200 });
  });
  return calls;
}

afterEach(() => vi.restoreAllMocks());

describe("the files of items gone from inside a private one", () => {
  it("are let go of once the server has the change that deleted them, and not before", async () => {
    const calls = serverHolding({ item: "journal~held" }, { item: "journal~sent" });
    const replica = replicaWhere(["journal~held", true], ["journal~sent", true]);
    const unsent = new Set(["journal~held"]);
    await tellGoneFiles(endpoint, replica, (item) => unsent.has(item));
    expect(calls).toEqual(["DELETE journal~sent"]);
    unsent.clear();
    await tellGoneFiles(endpoint, replica, (item) => unsent.has(item));
    expect(calls).toContain("DELETE journal~held");
  });

  it("are let go of when only the item above them was deleted", async () => {
    const calls = serverHolding({ item: "journal~photo" });
    const replica = replicaWhere(["journal~trip", true], ["journal~photo", false]);
    merge(replica, [{ item: "journal~photo", field: "parent", value: "journal~trip", clock: "0000000000001:0000:a" }]);
    await tellGoneFiles(endpoint, replica, () => false);
    expect(calls).toEqual(["DELETE journal~photo"]);
  });
});
