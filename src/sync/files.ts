import { Endpoint, SyncError } from "./client";

/* Attached files on the sync server, kept by the SHA-256 of their content (doc/adr/0028). */

export async function sha256Hex(bytes: BufferSource): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function uploadFile(endpoint: Endpoint, hash: string, type: string, bytes: Blob | Uint8Array): Promise<void> {
  const response = await request(endpoint, `/files/${hash}`, { method: "PUT", headers: { "Content-Type": type || "application/octet-stream" }, body: bytes as BodyInit });
  if (!response.ok) throw await refusal(response, "the server refused the file");
}

export async function downloadFile(endpoint: Endpoint, hash: string): Promise<Blob | null> {
  const response = await request(endpoint, `/files/${hash}`, { method: "GET" });
  if (response.status === 404) return null;
  if (!response.ok) throw await refusal(response, "cannot fetch the file");
  return response.blob();
}

export async function fileSizes(endpoint: Endpoint): Promise<Map<string, number>> {
  const response = await request(endpoint, "/files", { method: "GET" });
  if (response.status === 404) return new Map();
  if (!response.ok) throw await refusal(response, "cannot list the files");
  const { files } = (await response.json()) as { files?: { hash: string; size: number }[] };
  if (!Array.isArray(files)) throw new SyncError("the server listed no files", response.status);
  return new Map(files.map((file) => [file.hash, file.size]));
}

export async function deleteFile(endpoint: Endpoint, hash: string): Promise<boolean> {
  const response = await request(endpoint, `/files/${hash}`, { method: "DELETE" });
  if (response.ok) return true;
  const refused = await refusal(response, "cannot delete the file");
  if (refused.status === 404 && refused.reason === "no such file") return false;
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
