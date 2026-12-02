import { SERVER_OLDER_THAN_APP, SyncRequest, SyncResponse } from "./protocol";
import { SCHEMA } from "../migrations";

export interface Endpoint {
  server: string;
  token: string;
}

export class SyncError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** The outline's schema, as a refusal of another schema names it. */
    readonly schema?: number,
  ) {
    super(message);
  }
}

/** One round trip: send changes, receive everything newer than `since`; only an answer for this build's schema is taken. */
export async function exchange(endpoint: Endpoint, request: Omit<SyncRequest, "schema">): Promise<SyncResponse> {
  let response: Response;
  try {
    response = await fetch(`${endpoint.server.replace(/\/+$/, "")}/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${endpoint.token}` },
      body: JSON.stringify({ ...request, schema: SCHEMA } satisfies SyncRequest),
    });
  } catch (error) {
    throw new SyncError(`cannot reach ${endpoint.server}: ${(error as Error).message}`);
  }
  if (response.status === 401) throw new SyncError("the server refused the token", 401);
  if (!response.ok) {
    const detail = await response.json().catch(() => ({ error: response.statusText }));
    throw new SyncError(`the server answered ${response.status}: ${detail.error}`, response.status, typeof detail.schema === "number" ? detail.schema : undefined);
  }
  const answer = (await response.json()) as SyncResponse;
  if (answer.schema !== SCHEMA) throw new SyncError(SERVER_OLDER_THAN_APP, response.status);
  return answer;
}

/** A refusal because the outline was migrated past this build's schema. */
export function isOlderThanOutline(error: unknown): error is SyncError & { schema: number } {
  return error instanceof SyncError && error.status === 409 && error.schema !== undefined && error.schema > SCHEMA;
}
