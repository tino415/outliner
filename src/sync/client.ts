import { ClientList, PairingCode, SERVER_OLDER_THAN_APP, SyncRequest, SyncResponse, ThisClient } from "./protocol";
import { SCHEMA } from "../migrations";

export interface Endpoint {
  server: string;
  token: string;
}

interface Refused {
  /** The outline's schema, as a refusal of another schema names it. */
  schema?: number;
  /** The items a refusal is about. */
  items?: string[];
  /** Seconds to wait before the next request; read from the body, since a browser hides the header from another origin. */
  retryAfter?: number;
}

export class SyncError extends Error {
  readonly schema?: number;
  readonly items?: string[];
  readonly retryAfter?: number;

  constructor(
    message: string,
    readonly status?: number,
    refused: Refused = {},
    /** What the server gave as its reason. */
    readonly reason = "",
  ) {
    super(message);
    this.schema = refused.schema;
    this.items = refused.items;
    this.retryAfter = refused.retryAfter;
  }
}

/** One round trip: send changes, receive everything newer than `since`; only an answer for this build's schema is taken. */
export async function exchange(endpoint: Endpoint, request: Pick<SyncRequest, "since" | "changes">): Promise<SyncResponse> {
  const response = await call(endpoint, "POST", "/sync", { ...request, schema: SCHEMA, knowsLimits: true } satisfies SyncRequest);
  const answer = (await response.json()) as SyncResponse;
  if (answer.schema !== SCHEMA) throw new SyncError(SERVER_OLDER_THAN_APP, response.status);
  return answer;
}

export const CODE_REFUSED = "The server does not know this pairing code. A code works once, for 10 minutes; make a new one.";

/** Trades a pairing code for a token of the client the code was made for. */
export async function pair(server: string, code: string): Promise<{ token: string; client: ThisClient }> {
  try {
    return (await (await call({ server, token: "" }, "POST", "/pair", { code })).json()) as { token: string; client: ThisClient };
  } catch (error) {
    throw error instanceof SyncError && error.status === 401 ? new SyncError(CODE_REFUSED, 401) : error;
  }
}

/** Who the server takes this token for; null from a server older than clients. */
export async function thisClient(endpoint: Endpoint): Promise<ThisClient | null> {
  try {
    return (await (await call(endpoint, "GET", "/client")).json()) as ThisClient;
  } catch (error) {
    if (error instanceof SyncError && error.status === 404) return null;
    throw error;
  }
}

export async function listClients(endpoint: Endpoint): Promise<ClientList> {
  return (await (await call(endpoint, "GET", "/clients")).json()) as ClientList;
}

export async function newPairingCode(endpoint: Endpoint, client: string): Promise<PairingCode> {
  return (await (await call(endpoint, "POST", `/clients/${encodeURIComponent(client)}/code`)).json()) as PairingCode;
}

export async function newToken(endpoint: Endpoint, client: string): Promise<string> {
  return ((await (await call(endpoint, "POST", `/clients/${encodeURIComponent(client)}/token`)).json()) as { token: string }).token;
}

export async function retireSharedToken(endpoint: Endpoint): Promise<void> {
  await call(endpoint, "DELETE", "/clients/shared");
}

async function call({ server, token }: Endpoint, method: string, path: string, body?: unknown): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${server.replace(/\/+$/, "")}${path}`, {
      method,
      headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    throw new SyncError(`cannot reach ${server}: ${(error as Error).message}`);
  }
  if (response.status === 401) throw new SyncError("the server refused the token", 401);
  if (!response.ok) throw await refusal(response);
  return response;
}

async function refusal(response: Response): Promise<SyncError> {
  const detail = (await response.json().catch(() => null)) as ({ error?: string } & Refused) | null;
  const reason = String(detail?.error ?? response.statusText);
  const items = Array.isArray(detail?.items) ? detail.items : undefined;
  const refused = {
    items,
    schema: typeof detail?.schema === "number" ? detail.schema : undefined,
    retryAfter: typeof detail?.retryAfter === "number" ? detail.retryAfter : undefined,
  };
  return new SyncError(`the server answered ${response.status}: ${reason}${items?.length ? `: ${items.join(", ")}` : ""}`, response.status, refused, reason);
}

/** A refusal because the outline was migrated past this build's schema. */
export function isOlderThanOutline(error: unknown): error is SyncError & { schema: number } {
  return error instanceof SyncError && error.status === 409 && error.schema !== undefined && error.schema > SCHEMA;
}
