import { CLIENTS, Doc, Item, ItemId, SETTINGS_ITEM, isAboutItem, privateKeyOf, withItemsAdded, withKeptParts, withSettingsItems } from "./model";
import { ClientList, LAST_MANAGING_CLIENT, MANAGES_CLIENTS, STAYS, ThisClient, readPairingCode } from "./sync/protocol";

/*
 * What a device may do under Settings / Clients (doc/adr/0129), read from what
 * the server last said. The server has the last word; these rules refuse here
 * what it would refuse there, so that the queue never holds such a change.
 */

export const READ_ONLY_CLIENTS = "Only a client that manages clients changes Clients";
export const LAST_CLIENT_STAYS = "The last client that manages clients stays";
export const NOT_PRIVATE = "Settings and Clients cannot be private; the sync server reads them";
export const staysPaired = (name: string) => `${name || "Untitled"} is paired; delete it to revoke it`;

const NOTICE_OF_REFUSAL: Record<string, string> = {
  [MANAGES_CLIENTS]: READ_ONLY_CLIENTS,
  [LAST_MANAGING_CLIENT]: LAST_CLIENT_STAYS,
  [STAYS]: "Settings, Clients and paired clients stay in place",
};

export function noticeOfRefusal(reason: string): string {
  return NOTICE_OF_REFUSAL[reason] ?? reason;
}

export interface KnownClients {
  /** What the server last said about this device; undefined when it never did. */
  own?: ThisClient;
  list: ClientList | null;
}

export function mayNotChangeClients(own: ThisClient | undefined): boolean {
  return own !== undefined && !own.manages;
}

export function isUnderClients(doc: Doc, id: ItemId): boolean {
  if (isAboutItem(id)) return false;
  for (let parent = doc.items[id]?.parent ?? null; parent; parent = doc.items[parent]?.parent ?? null) if (parent === CLIENTS) return true;
  return false;
}

/** Why the server would refuse the step from `before` to `after`, or null. */
export function refusalOfStep(before: Doc, after: Doc, { own, list }: KnownClients): string | null {
  if (mayNotChangeClients(own) && changesClients(before, after)) return READ_ONLY_CLIENTS;
  if (makesPrivate(before, after)) return NOT_PRIVATE;
  const paired = [...(list?.clients ?? []).filter((client) => client.paired).map((client) => client.id), ...(own ? [own.id] : [])];
  const moved = paired.find((id) => after.items[id] && before.items[id]?.parent === CLIENTS && after.items[id].parent !== CLIENTS);
  if (moved) return staysPaired(before.items[moved].text);
  const managing = (doc: Doc) => paired.filter((id) => doc.items[id]?.parent === CLIENTS && doc.items[id].properties.manages === "yes");
  if (list && !list.shared.works && managing(before).length > 0 && managing(after).length === 0) return LAST_CLIENT_STAYS;
  return null;
}

function changesClients(before: Doc, after: Doc): boolean {
  const ids = new Set([...clientItems(before), ...clientItems(after)]);
  return clientRows(before).join() !== clientRows(after).join() || [...ids].some((id) => !sameButForFolding(before.items[id], after.items[id]));
}

function clientRows(doc: Doc): ItemId[] {
  return (doc.items[CLIENTS]?.children ?? []).filter((id) => !isAboutItem(id));
}

function clientItems(doc: Doc): ItemId[] {
  const withChildren = (id: ItemId): ItemId[] => [id, ...doc.items[id].children.flatMap(withChildren)];
  return clientRows(doc).flatMap(withChildren);
}

function sameButForFolding(before: Item | undefined, after: Item | undefined): boolean {
  if (before === after) return true;
  if (!before || !after) return false;
  const written = ({ text, note, parent, children, completed, properties }: Item) => JSON.stringify([text, note, parent, children, completed, Object.entries(properties).sort()]);
  return written(before) === written(after);
}

function sameItem(before: Item | undefined, after: Item | undefined): boolean {
  return sameButForFolding(before, after) && before?.collapsed === after?.collapsed;
}

function makesPrivate(before: Doc, after: Doc): boolean {
  const readByTheServer = [SETTINGS_ITEM, CLIENTS, ...clientItems(after)];
  return readByTheServer.some((id) => isPrivateHere(after, id) && !(isPrivateHere(before, id) && isReadByTheServer(before, id)));
}

function isPrivateHere(doc: Doc, id: ItemId): boolean {
  return doc.items[id] !== undefined && privateKeyOf(doc.items[id]) !== null;
}

/** The server reads the rights of the clients from these, so they stay readable for it. */
export function isReadByTheServer(doc: Doc, id: ItemId): boolean {
  return id === SETTINGS_ITEM || id === CLIENTS || isUnderClients(doc, id);
}

// ---- rows other tabs and devices add ---------------------------------------------------------

/** The rows `after` has under Clients that `before` lacks, when that is all that differs; null otherwise. */
export function onlyNewClients(before: Doc, received: Doc): Item[] | null {
  const after = withKeptParts(received);
  const changed = Object.values(after.items).filter((item) => !sameItem(before.items[item.id], item) && item.id !== CLIENTS);
  const isNewRow = (item: Item) => !before.items[item.id] && item.parent === CLIENTS && item.children.length === 0;
  const nothingGone = Object.keys(before.items).every((id) => after.items[id]);
  const known = before.items[CLIENTS];
  const added = new Set(changed.map((item) => item.id));
  const headingKept = known !== undefined && sameButForFolding(known, { ...after.items[CLIENTS], children: after.items[CLIENTS]?.children.filter((id) => !added.has(id)) ?? [] });
  return changed.length > 0 && nothingGone && headingKept && changed.every(isNewRow) ? changed : null;
}

/** The rows join those of `doc`, each where `placed` has it, or last. */
export function withClients(doc: Doc, rows: Item[], placed?: Doc): Doc {
  return withItemsAdded(withSettingsItems(doc), rows, placed && withKeptParts(placed).items[CLIENTS].children);
}

// ---- pairing links -----------------------------------------------------------------------------

export interface PairingLink {
  server: string;
  code: string;
}

/** The link names the server only when the app is not served by it. */
export function pairingLink(app: string, server: string, code: string): string {
  const query = new URLSearchParams({ pair: code, ...(withoutEndSlash(app) === withoutEndSlash(server) ? {} : { server }) });
  return `${withoutEndSlash(app)}/?${query}`;
}

export function readPairingLink(search: string, app: string): PairingLink | null {
  const query = new URLSearchParams(search);
  const code = query.get("pair");
  if (!code || !readPairingCode(code)) return null;
  const server = query.get("server") ?? withoutEndSlash(app);
  return URL.canParse(server) && /^https?:$/.test(new URL(server).protocol) ? { server, code } : null;
}

export function holdsPairingLink(search: string): boolean {
  return new URLSearchParams(search).has("pair");
}

function withoutEndSlash(address: string): string {
  return address.replace(/\/+$/, "");
}

// ---- words ---------------------------------------------------------------------------------------

export function ago(then: number, now: number): string {
  const minutes = Math.floor((now - then) / 60_000);
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

const BROWSERS: [RegExp, string][] = [
  [/Edg/, "Edge"],
  [/OPR|Opera/, "Opera"],
  [/SamsungBrowser/, "Samsung Internet"],
  [/Firefox|FxiOS/, "Firefox"],
  [/Chrome|CriOS/, "Chrome"],
  [/Safari/, "Safari"],
];
const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/CrOS/, "ChromeOS"],
  [/Windows/, "Windows"],
  [/Mac OS X|Macintosh/, "Mac"],
  [/Linux/, "Linux"],
];

export function deviceName(userAgent: string): string {
  const named = (names: [RegExp, string][], otherwise: string) => names.find(([pattern]) => pattern.test(userAgent))?.[1] ?? otherwise;
  return `${named(BROWSERS, "Browser")} on ${named(SYSTEMS, "an unknown system")}`;
}
