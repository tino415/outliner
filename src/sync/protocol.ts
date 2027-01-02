import { Change, Field, PropertyField } from "./replica";
import { isStamped } from "./clock";
import { NamedReach } from "./reach";
import { propertyKey } from "../notes";

/** What a client sends: its unsent changes, the last sequence number it has seen and the schema of its build, 0 when missing (doc/adr/0094). */
export interface SyncRequest {
  since: number;
  changes: Change[];
  schema?: number;
  /** Set by a build that takes a limited answer for all there is; without it a refusal outside reach names no items. */
  knowsLimits?: true;
}

/** What the server answers: every field written after `since`, the sequence number to ask from next time and the outline's schema. */
export interface SyncResponse {
  seq: number;
  changes: Change[];
  schema: number;
  /** The server's time, which the 30 days of the trash go by on every device (doc/adr/0140). */
  now: number;
  /** Set when the sender reaches only a part: `changes` is then all it reaches and replaces what it held (doc/adr/0132). */
  limited?: true;
}

export const APP_OLDER_THAN_OUTLINE = "This app is older than the outline. Reload it to sync again.";
export const APP_NEWER_THAN_OUTLINE = "This app is newer than the outline. It syncs again once the server is updated.";
export const SERVER_OLDER_THAN_APP = "The server is older than this app and cannot sync with it";

/** Who the server takes the sender for; the shared token has the id "shared". */
export interface ThisClient {
  id: string;
  name: string;
  manages: boolean;
  /** Set when the client never writes. */
  access?: "read";
  /** Set when the client's row limits what it reaches. */
  reach?: NamedReach;
}

/** Whether a client reaches less than the whole outline or may not write to it. */
export function isRestricted(client: ThisClient | undefined): boolean {
  return client?.access !== undefined || client?.reach !== undefined;
}

export interface ListedFile {
  item: string;
  size: number;
  type: string;
  /** Its item is gone, and the bytes go 30 days after it. */
  deleted?: true;
}

export interface ListedClient {
  id: string;
  paired: boolean;
  lastUsed: number | null;
  /** Its token was made by a device that held the shared token. */
  fromShared: boolean;
  codeExpires: number | null;
}

export interface ClientList {
  shared: { works: boolean; lastUsed: number | null };
  clients: ListedClient[];
}

export const CODE_LIFE_MS = 10 * 60 * 1000;

export interface PairingCode {
  code: string;
  expires: number;
}

/** Why the server refused a batch, a file or a call about clients (doc/adr/0129, 0132). */
export const MANAGES_CLIENTS = "manages clients";
export const STAYS = "stays";
export const LAST_MANAGING_CLIENT = "last managing client";
export const OUTSIDE_REACH = "outside reach";
export const READS_ONLY = "read only";
/** Why a file was refused: the server has no bytes to give, or holds no file item to put them under. */
export const NO_SUCH_FILE = "no such file";
export const NO_SUCH_FILE_ITEM = "no such file item";
/** The end of the message that refuses a malformed clock or one too far ahead. */
export const BAD_CLOCK = "bad clock";
export const SLOW_DOWN = "slow down";

/** The ten characters of a pairing code, read without its dash, in any case, O as 0 and I and L as 1; null for anything else. */
export function readPairingCode(written: string): string | null {
  const code = written.trim().replace("-", "").toUpperCase().replaceAll("O", "0").replace(/[IL]/g, "1");
  return /^[0-9A-HJKMNP-TV-Z]{10}$/.test(code) ? code : null;
}

/** What a client may write; who deleted an item is the server's to say. */
type WritableField = Exclude<Field, PropertyField | "deletedBy">;

const FIELDS: Record<WritableField, "string" | "boolean" | "string or null"> = {
  text: "string",
  note: "string",
  parent: "string or null",
  position: "string",
  collapsed: "boolean",
  completed: "boolean",
  deleted: "boolean",
};

export const MAX_TEXT = 100_000;

export function isPropertyField(field: unknown): field is PropertyField {
  return typeof field === "string" && field.startsWith("prop:") && propertyKey(field.slice(5)) === field.slice(5);
}

/** Throws with a readable reason unless `body` is a well-formed sync request. */
export function parseSyncRequest(body: unknown): SyncRequest {
  const request = body as Partial<SyncRequest> | null;
  if (!request || typeof request !== "object") throw new Error("expected a JSON object");
  if (!Number.isInteger(request.since) || request.since! < 0) throw new Error("since must be a non-negative integer");
  if (request.schema !== undefined && (!Number.isInteger(request.schema) || request.schema < 0)) throw new Error("schema must be a non-negative integer");
  if (!Array.isArray(request.changes)) throw new Error("changes must be an array");
  request.changes.forEach((change, index) => {
    const problem = changeProblem(change);
    if (problem) throw new Error(`change ${index}: ${problem}`);
  });
  return request as SyncRequest;
}

function changeProblem(change: Partial<Change>): string | null {
  if (typeof change !== "object" || change === null) return "not an object";
  if (typeof change.item !== "string" || change.item.length === 0 || change.item.length > 64) return "bad item id";
  if (typeof change.clock !== "string" || change.clock.length > 100 || !isStamped(change.clock)) return BAD_CLOCK;
  const kind = isPropertyField(change.field) ? "string or null" : FIELDS[change.field as WritableField];
  if (!kind) return `unknown field ${String(change.field)}`;
  const value = change.value;
  const fits =
    kind === "boolean"
      ? typeof value === "boolean"
      : kind === "string"
        ? typeof value === "string"
        : value === null || typeof value === "string";
  if (!fits) return `${change.field} must be a ${kind}`;
  if (typeof value === "string" && value.length > MAX_TEXT) return `${change.field} is too long`;
  return null;
}
