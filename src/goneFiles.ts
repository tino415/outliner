import { ItemId } from "./model";
import { Endpoint } from "./sync/client";
import { copyFileOnServer, deletePrivateFile, listFiles } from "./sync/files";
import { Replica } from "./sync/replica";
import { goneSince } from "./trash";

/** The server cannot see which items inside a private one are gone, so a device that can says which files go with them (doc/adr/0133). */

let told: { server: string; gone: string } | null = null;

/** An item with changes the server has not taken stands there as it was, so its file stays too. */
export async function tellGoneFiles(endpoint: Endpoint, replica: Replica, isUnsent: (item: ItemId) => boolean): Promise<void> {
  const since = goneSince(replica);
  const gone = [...since.keys()].filter((item) => isInside(item) && !isUnsent(item)).sort().join(" ");
  if (told?.server === endpoint.server && told.gone === gone) return;
  for (const { item, deleted } of (await listFiles(endpoint)).filter((file) => isInside(file.item) && replica[file.item] && !isUnsent(file.item))) {
    if (since.has(item) && !deleted) await deletePrivateFile(endpoint, item);
    if (!since.has(item) && deleted) await copyFileOnServer(endpoint, item, { item });
  }
  told = { server: endpoint.server, gone };
}

function isInside(item: ItemId): boolean {
  return item.includes("~");
}
