import type { FileSource, ItemId } from "../model";
import { UNKNOWN_TYPE } from "../fileItems";
import { Endpoint, SyncError } from "./client";
import { ListedFile, NO_SUCH_FILE } from "./protocol";

/* The bytes of file items on the sync server, each under its item's id (doc/adr/0133). */

export async function uploadFile(endpoint: Endpoint, item: ItemId, type: string, bytes: Blob | Uint8Array): Promise<void> {
  const response = await request(endpoint, pathOf(item), { method: "PUT", headers: { "Content-Type": type || UNKNOWN_TYPE }, body: bytes as BodyInit });
  if (!response.ok) throw await refusal(response, "the server refused the file");
}

/** Has the server give `to` a copy of a file it holds; false when it holds none. */
export async function copyFileOnServer(endpoint: Endpoint, to: ItemId, from: FileSource): Promise<boolean> {
  const response = await request(endpoint, pathOf(to), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(from) });
  return response.ok || noSuchFile(await refusal(response, "the server did not copy the file"));
}

export async function downloadFile(endpoint: Endpoint, item: ItemId): Promise<Blob | null> {
  const response = await request(endpoint, pathOf(item), { method: "GET" });
  if (response.status === 404) return null;
  if (!response.ok) throw await refusal(response, "cannot fetch the file");
  return response.blob();
}

export async function listFiles(endpoint: Endpoint): Promise<ListedFile[]> {
  const response = await request(endpoint, "/files", { method: "GET" });
  if (!response.ok) throw await refusal(response, "cannot list the files");
  const { files } = (await response.json()) as { files?: ListedFile[] };
  if (!Array.isArray(files)) throw new SyncError("the server listed no files", response.status);
  return files;
}

/** Only for a file inside a private item, which the server cannot see deleted. */
export async function deletePrivateFile(endpoint: Endpoint, item: ItemId): Promise<boolean> {
  const response = await request(endpoint, pathOf(item), { method: "DELETE" });
  return response.ok || noSuchFile(await refusal(response, "cannot delete the file"));
}

function pathOf(item: ItemId): string {
  return `/files/${encodeURIComponent(item)}`;
}

function noSuchFile(refused: SyncError): false {
  if (refused.status === 404 && refused.reason === NO_SUCH_FILE) return false;
  throw refused;
}

async function request(endpoint: Endpoint, path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(`${endpoint.server.replace(/\/+$/, "")}${path}`, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${endpoint.token}` },
    });
  } catch (error) {
    throw new SyncError(`cannot reach ${endpoint.server}: ${(error as Error).message}`);
  }
}

async function refusal(response: Response, what: string): Promise<SyncError> {
  const { error, retryAfter } = (await response.json().catch(() => ({ error: response.statusText }))) as { error: string; retryAfter?: number };
  return new SyncError(`${what}: ${response.status} ${error}`, response.status, { retryAfter }, error);
}
