import { Change, Field, PropertyField } from "./replica";
import { propertyKey } from "../notes";

/** What a client sends: its unsent changes, the last sequence number it has seen and the schema of its build, 0 when missing (doc/adr/0094). */
export interface SyncRequest {
  since: number;
  changes: Change[];
  schema?: number;
}

/** What the server answers: every field written after `since`, the sequence number to ask from next time and the outline's schema. */
export interface SyncResponse {
  seq: number;
  changes: Change[];
  schema: number;
}

export const APP_OLDER_THAN_OUTLINE = "This app is older than the outline. Reload it to sync again.";
export const APP_NEWER_THAN_OUTLINE = "This app is newer than the outline. It syncs again once the server is updated.";
export const SERVER_OLDER_THAN_APP = "The server is older than this app and cannot sync with it";

const FIELDS: Record<Exclude<Field, PropertyField>, "string" | "boolean" | "string or null"> = {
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
  if (typeof change.clock !== "string" || change.clock.length > 100) return "bad clock";
  const kind = isPropertyField(change.field) ? "string or null" : FIELDS[change.field as Exclude<Field, PropertyField>];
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
