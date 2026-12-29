import { CLIENTS, Doc, Item, ItemId, SETTINGS_ITEM, isAboutItem, isMadeByTheApp, privateKeyOf, privateRootAbove, withItemsAdded, withKeptParts, withSettingsItems } from "./model";
import { ClientList, LAST_MANAGING_CLIENT, MANAGES_CLIENTS, OUTSIDE_REACH, READS_ONLY, STAYS, ThisClient, isRestricted, readPairingCode } from "./sync/protocol";
import { itemsLinkedIn, linksByTitle } from "./references";
import { isLogbookItem } from "./logbook";
import { EVERYTHING, NamedReach, countOfSubtrees, keepsFromManaging, named, reachOf, reaches, readsOnly, ruleIn } from "./sync/reach";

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
  [OUTSIDE_REACH]: "Outside what this device reaches",
  [READS_ONLY]: "This device only reads",
  [STAYS]: "Settings, Clients and paired clients stay in place",
};

export function noticeOfRefusal(reason: string): string {
  return NOTICE_OF_REFUSAL[reason] ?? reason;
}

export interface KnownClients {
  /** What the server last said about this device; undefined when it never did. */
  own?: ThisClient;
  list: ClientList | null;
  /** Whether the server holds the item as deleted, which only a client that reaches everything brings back. */
  isGone?: (id: ItemId) => boolean;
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
export function refusalOfStep(before: Doc, after: Doc, { own, list, isGone }: KnownClients): string | null {
  const refusedToThisDevice = own && isRestricted(own) ? refusalByReach(before, after, own, isGone) : null;
  if (refusedToThisDevice) return refusedToThisDevice;
  if (mayNotChangeClients(own) && changesClients(before, after)) return READ_ONLY_CLIENTS;
  if (makesPrivate(before, after)) return NOT_PRIVATE;
  const paired = [...(list?.clients ?? []).filter((client) => client.paired).map((client) => client.id), ...(own ? [own.id] : [])];
  const moved = paired.find((id) => after.items[id] && before.items[id]?.parent === CLIENTS && after.items[id].parent !== CLIENTS);
  if (moved) return staysPaired(before.items[moved].text);
  const managing = (doc: Doc) => paired.filter((id) => manages(doc, id));
  if (own && manages(before, own.id) && after.items[own.id]?.properties.manages === "yes" && !manages(after, own.id)) return LIMITED_MANAGER;
  if (list && !list.shared.works && managing(before).length > 0 && managing(after).length === 0) return LAST_CLIENT_STAYS;
  return null;
}

function manages(doc: Doc, id: ItemId): boolean {
  return doc.items[id]?.parent === CLIENTS && doc.items[id].properties.manages === "yes" && !keepsFromManaging(doc.items[id].properties.access, textsUnder(doc, id));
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

// ---- what this device may write -------------------------------------------------------------------

/** Why the server would take no change to the item from this device, or null. */
export function refusalToWrite(doc: Doc, id: ItemId, own: ThisClient | undefined): string | null {
  if (own?.access === "read") return noticeOfRefusal(READS_ONLY);
  return isOutsideReach(doc, id, own) ? noticeOfRefusal(OUTSIDE_REACH) : null;
}

/** An item the device holds only for its place on the path above what it reaches. */
export function isOutsideReach(doc: Doc, id: ItemId, own: ThisClient | undefined): boolean {
  const only = own?.reach?.only ?? "everything";
  return only !== "everything" && !isMadeByTheApp(id) && !reaches({ only, except: [] }, (item) => doc.items[item]?.parent ?? undefined, id);
}

function refusalByReach(before: Doc, after: Doc, own: ThisClient, isGone: (id: ItemId) => boolean = () => false): string | null {
  for (const id of new Set([...Object.keys(before.items), ...Object.keys(after.items)])) {
    const [was, is] = [before.items[id], after.items[id]];
    if (isMadeByTheApp(id) || sameButForFolding(was, is)) continue;
    const refusal = [before, after].map((doc) => (doc.items[id] ? refusalToWrite(doc, id, own) : null)).find(Boolean);
    if (refusal) return refusal;
    const leavesItsPlace = was && was.parent !== is?.parent && isLinkedByOnly(own, id);
    const comesBack = !was && own.reach !== undefined && isGone(id);
    if (leavesItsPlace || comesBack) return noticeOfRefusal(OUTSIDE_REACH);
  }
  return null;
}

function isLinkedByOnly({ reach }: ThisClient, id: ItemId): boolean {
  return reach !== undefined && reach.only !== "everything" && reach.only.includes(id);
}

/** A device whose row limits it makes no kept heading: one it lacks may be there, out of its reach. */
export function withSettingsItemsFor(own: ThisClient | undefined, doc: Doc): Doc {
  return isRestricted(own) ? doc : withSettingsItems(doc);
}

/** What the server lets the device do, compared to tell whether it changed. */
export function rightsOf(own: ThisClient | undefined): string {
  return JSON.stringify([mayNotChangeClients(own), own?.access, own?.reach]);
}

/** Such as "It reaches TODO: and Arguments, and reads and writes."; `titleOf` names an item the reach lists. */
export function rightsInWords({ access, reach }: ThisClient, titleOf: (id: ItemId) => string): string {
  const only = reach?.only ?? "everything";
  const reached = only === "everything" ? only : only.length === 0 ? "nothing" : new Intl.ListFormat("en-GB").format(only.map(titleOf));
  const leftOut = reach && reach.leftOut > 0 ? ` but ${countOfSubtrees(reach.leftOut)}` : "";
  return `It reaches ${reached}${leftOut}, and ${access === "read" ? "only reads" : "reads and writes"}.`;
}

// ---- what a client reaches ---------------------------------------------------------------------

export const RULE_ITEM_GONE = "The linked item is gone, so this rule reaches nothing";
export const LEFT_OUT_ITEM_GONE = "The linked item is gone, so this rule leaves nothing out; delete it to lift the limit";
export const RULE_ITEM_PRIVATE = "The linked item is inside a private one, which the server cannot read";
export const RULE_OF_MANY = "A rule takes its first link only; give each item a rule of its own";
export const NO_RULE = "Not a rule: start it with Only: or Except: and link an item";
export const RULE_BY_TITLE = "A rule needs a link from the link picker; a link by title is not one";
export const LIMITED_MANAGER = "A client that manages clients reaches everything; take manages or the limit away";

/** What is wrong with a row under Clients or with a rule under one; an empty string when nothing is. */
export function problemInClientRow(doc: Doc, id: ItemId): string {
  if (isAboutItem(id)) return "";
  const { parent, properties, text } = doc.items[id];
  if (parent === CLIENTS) return properties.manages === "yes" && !manages(doc, id) ? LIMITED_MANAGER : "";
  if (parent === null || doc.items[parent].parent !== CLIENTS || isAboutItem(parent)) return "";
  return text.trim() === "" || isLogbookItem(doc.items[id]) ? "" : problemInRule(doc, text);
}

function problemInRule(doc: Doc, text: string): string {
  const rule = ruleIn(text);
  if (!rule) return NO_RULE;
  if (rule.item === null) return linksByTitle(text) ? RULE_BY_TITLE : NO_RULE;
  if (isInsidePrivate(doc, rule.item)) return RULE_ITEM_PRIVATE;
  if (!reaches(EVERYTHING, parentIn(doc), rule.item)) return rule.kind === "only" ? RULE_ITEM_GONE : LEFT_OUT_ITEM_GONE;
  return new Set(itemsLinkedIn(text)).size > 1 ? RULE_OF_MANY : "";
}

/** What the row's rules come to in words, such as "reaches 2 subtrees" and "reads only"; nothing for a client without a limit. */
export function limitsOf(doc: Doc, row: ItemId): string[] {
  const reach = named(reachOf(textsUnder(doc, row)), parentIn(doc), clientRows(doc));
  return [reachInWords(reach), readsOnly(doc.items[row].properties.access) ? "reads only" : ""].filter(Boolean);
}

function reachInWords({ only, leftOut }: NamedReach): string {
  if (only === "everything") return leftOut === 0 ? "" : `reaches everything but ${countOfSubtrees(leftOut)}`;
  if (only.length === 0) return "reaches nothing";
  return `reaches ${countOfSubtrees(only.length)}${leftOut === 0 ? "" : `, ${leftOut} left out`}`;
}

function textsUnder(doc: Doc, id: ItemId): string[] {
  return doc.items[id].children.map((child) => doc.items[child].text);
}

/** The tree as the server has it, where nothing inside a private item is an item. */
const parentIn = (doc: Doc) => (id: ItemId) => (isInsidePrivate(doc, id) ? undefined : (doc.items[id]?.parent ?? undefined));

function isInsidePrivate(doc: Doc, id: ItemId): boolean {
  return privateRootAbove(doc, id) !== null;
}

// ---- rows other tabs and devices add ---------------------------------------------------------

/** The rows `after` has under Clients that `before` lacks, when that is all that differs; null otherwise. */
export function onlyNewClients(before: Doc, incoming: Doc): Item[] | null {
  const after = withKeptParts(incoming);
  const changed = Object.values(after.items).filter((item) => !sameItem(before.items[item.id], item) && item.id !== CLIENTS);
  const isNewRow = (item: Item) => !before.items[item.id] && item.parent === CLIENTS && item.children.length === 0;
  const nothingGone = Object.keys(before.items).every((id) => after.items[id]);
  const [known, received] = [before, after].map((doc) => doc.items[CLIENTS]);
  if (!known || !received) return null;
  const added = new Set(changed.map((item) => item.id));
  const headingKept = sameButForFolding(known, { ...received, children: received.children.filter((id) => !added.has(id)) });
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
