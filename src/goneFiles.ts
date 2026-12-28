import { ItemId } from "./model";
import { Endpoint } from "./sync/client";
import { copyFileOnServer, deletePrivateFile, listFiles } from "./sync/files";
import { Replica } from "./sync/replica";

/** The server cannot see which items inside a private one are gone, so a device that can says which files go with them (doc/adr/0133). */

let told: { server: string; gone: string } | null = null;

/** An item with changes the server has not taken stands there as it was, so its file stays too. */
export async function tellGoneFiles(endpoint: Endpoint, replica: Replica, isUnsent: (item: ItemId) => boolean): Promise<void> {
  const gone = goneInsidePrivate(replica).filter((item) => !isUnsent(item)).join(" ");
  if (told?.server === endpoint.server && told.gone === gone) return;
  for (const { item, deleted } of (await listFiles(endpoint)).filter((file) => isInside(file.item) && replica[file.item] && !isUnsent(file.item))) {
    if (isGone(replica, item) && !deleted) await deletePrivateFile(endpoint, item);
    if (!isGone(replica, item) && deleted) await copyFileOnServer(endpoint, item, { item });
  }
  told = { server: endpoint.server, gone };
}

function goneInsidePrivate(replica: Replica): ItemId[] {
  return Object.keys(replica).filter((item) => isInside(item) && isGone(replica, item)).sort();
}

function isInside(item: ItemId): boolean {
  return item.includes("~");
}

function isGone(replica: Replica, item: ItemId): boolean {
  return replica[item]?.deleted?.value === true;
}
