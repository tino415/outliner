import { BOOKMARKS, CLIENTS, Doc, Item, ItemId, ROOT, SETTINGS_ITEM, appendOutline, emptyDoc, isKeptHeading, makePublic, newItem, privateKeyOf, withoutPagesMadeHere, withoutKeptAbouts } from "./model";
import { Clock, MOST_AHEAD_MS, isOfEmptying, newDeviceId, timeOf } from "./sync/clock";
import { Endpoint, SyncError, exchange, isOlderThanOutline, newToken, pair, thisClient } from "./sync/client";
import { BAD_CLOCK, MAX_TEXT, READS_ONLY, SyncResponse, ThisClient, isPropertyField, isRestricted, readPairingCode } from "./sync/protocol";
import { Change, Field, Replica, allChanges, diff, materialize, merge } from "./sync/replica";
import { $, addToEveryStep, commitAndRender, doc, onChangeHere, state } from "./app";
import { deviceName, holdsPairingLink, noticeOfRefusal, onlyNewClients, readPairingLink, refusalToWrite, rightsInWords, rightsOf, withClients } from "./clientRules";
import { appAddress, bindClientLines, refreshClientsOnScreen } from "./clients";
import { caretNow } from "./editing";
import { zoomFromHash, zoomTo } from "./navigation";
import { render } from "./render";
import { docIsAtSchema, flushSave, saveDocSoon } from "./storage";
import { toast } from "./chrome";
import { uploadPendingFiles } from "./deviceFiles";
import { askForFileSizesAgain, learnedNewFileSizes } from "./fileSizes";
import { tellGoneFiles } from "./goneFiles";
import { isFileItem } from "./nodeTypes";
import { isSealed } from "./notes";
import { plainText } from "./inline";
import { leaveOnlyWhatIsReached } from "./sync/limitedAnswer";
import { Merged, Outgoing, mergeIncoming, sealOutgoing, sealedIn } from "./sync/privacy";
import { keys } from "./keyring";
import { TRASH_STAYS_MS, contentAgain, emptied, hasContent } from "./trash";
import { loaded } from "./loaded";
import { REMOVE, announceStored, isOutdatedTab, onStoredElsewhere, readStored, reportSaveFailure, updateStored } from "./stateStore";
import { FoundCopy, UnsentChanges, removeCopies, removeOwnCopy, writeOwnCopy } from "./unsavedCopy";
import { SCHEMA } from "./migrations";
import { lookForNewVersion } from "./updates";

/*
 * The app's side of sync (doc/adr/0011, 0012). Every change made here is
 * diffed into field changes, merged into the local replica and queued; the
 * queue goes to the server shortly after, and whatever the server has that
 * is newer comes back and is merged in. Remote changes reset undo history
 * (doc/adr/0015). Tabs of one browser are replicas too (doc/adr/0018).
 */

const PUSH_DELAY_MS = 400;
const POLL_MS = 5000;
const DAY = 24 * 60 * 60 * 1000;

interface Saved extends Endpoint {
  device: string;
  seq: number;
  replica: Replica;
  pending: Change[];
  /** Items this device has sealed or opened, private until made public here (doc/adr/0029). */
  privateItems?: string[];
  /** Which tab wrote this last; a tab that finds another id when it writes merges that state in first. */
  writeId?: string;
  /** The schema this device last ran the migrations for, 0 when missing (doc/adr/0094). */
  schema?: number;
  /** Who the server last said this device is; it manages clients until the server says otherwise (doc/adr/0129). */
  client?: ThisClient;
  /** Set while the replica is all a limited client reaches and not the whole outline (doc/adr/0134). */
  limited?: true;
  /** The row this device added for itself, before it had a token of its own. */
  ownRow?: ItemId;
}

type Status = "off" | "synced" | "pending" | "offline" | "slow" | "refused" | "rejected" | "outdated";

const TAB = newDeviceId();

let saved: Saved | null = null;
let clock: Clock | null = null;
let status: Status = "off";
let statusDetail = "";
let lastSynced: Date | null = null;
let inFlight: Promise<void> | null = null;
let adoptedCopies: FoundCopy[] = [];
let again = false;
let pushTimer: number | undefined;

/** The replica as stored, with the changes closed tabs copied as unsent (doc/adr/0087); a copy for another server, or of an unsynced outline, is dropped. */
export function syncedDoc(): Doc | null {
  saved = restore(loaded.sync);
  if (!saved) return null;
  docIsAtSchema(saved.schema ?? 0);
  const server = saved.server;
  const applies = ({ copy }: FoundCopy) => copy.kind === "sync" && copy.server === server;
  removeCopies(loaded.copies.filter((found) => !applies(found)));
  adoptedCopies = loaded.copies.filter(applies);
  for (const { copy } of adoptedCopies) queueCopied(saved, (copy as UnsentChanges).pending);
  knownWriteId = saved.writeId;
  clock = clockFor(saved);
  return materialize(saved.replica);
}

function queueCopied(state: Saved, changes: Change[]): void {
  merge(state.replica, changes);
  state.pending = latestPerField([...state.pending, ...changes]);
}

/** Copies the queue while the sync state is being written; removes the copy once nothing is left to write. */
export function copyUnsentChanges(): void {
  if (!saved || !writing) return removeOwnCopy("sync");
  writeOwnCopy({ kind: "sync", server: saved.server, pending: saved.pending });
}

export function syncEndpoint(): Endpoint | null {
  return saved && { server: saved.server, token: saved.token };
}

/** The outline as this device holds it, deleted items included; null without a sync server. */
export function heldReplica(): Replica | null {
  return saved?.replica ?? null;
}

/** Where files go from this device; one that only reads sends none. */
export function uploadEndpoint(): Endpoint | null {
  return saved?.client?.access === "read" ? null : syncEndpoint();
}

/** Whether the item is deleted and the server takes it back from no limited device: it gave this one nothing to bring it back from, or is being told that it moved into an encrypted item. */
export function isGoneForGood(item: ItemId): boolean {
  const held = saved?.replica[item];
  return held?.deleted?.value === true && (held.parent === undefined || isBeingEncrypted(item));
}

function isBeingEncrypted(item: ItemId): boolean {
  return beingSent.some((change) => change.item === item && change.field === "deleted") && Object.entries(saved!.replica).some(([id, { deleted }]) => id.endsWith(`~${item}`) && deleted?.value !== true);
}

/** A limited device gives what it may not bring back another id. */
export function mayTakeIdAgain(item: ItemId): boolean {
  return saved?.client?.reach === undefined || !isGoneForGood(item);
}

export function thisDevice(): ThisClient | undefined {
  return saved?.client;
}

export function lastSyncedAt(): number | null {
  return lastSynced?.getTime() ?? null;
}

export function isSyncing(): boolean {
  return saved !== null;
}

export function startSync(): void {
  onChangeHere((before, after) => {
    if (!saved || !clock) return;
    const changes = [...diff(withoutKeptAbouts(before), withoutKeptAbouts(after), saved.replica, () => clock!.tick()), ...readableCopiesDeletedAgain(before, after, saved.replica)];
    if (changes.length === 0) return;
    const isTaken = ({ item }: Change) => refusalToWrite(after.items[item] ? after : before, item, saved!.client) === null;
    const taken = changes.filter(isTaken);
    merge(saved.replica, changes.filter((change) => isTaken(change) || change.field === "collapsed"));
    write();
    if (taken.length === 0) return;
    saved.pending = latestPerField([...saved.pending, ...taken]);
    setStatus(statusWhileQueued());
    window.clearTimeout(pushTimer);
    pushTimer = window.setTimeout(syncNow, PUSH_DELAY_MS);
  });
  onStoredElsewhere("sync", () => void followOtherTab());
  window.setInterval(() => document.visibilityState === "visible" && syncNow(), POLL_MS);
  window.addEventListener("online", () => syncNow());
  window.addEventListener("focus", () => syncNow());
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && syncNow());
  bindSyncDialog();
  bindClientLines();
  setStatus(saved ? "pending" : "off");
  if (adoptedCopies.length > 0) write();
  syncNow();
}

/** An item put back inside an encrypted one left its old id deleted with its text still on it; deleting that again blanks it on the server, as a move there does. */
function readableCopiesDeletedAgain(before: Doc, after: Doc, replica: Replica): Change[] {
  return Object.keys(after.items)
    .filter((id) => id.includes("~") && !before.items[id])
    .map((id) => id.slice(id.indexOf("~") + 1))
    .filter((id) => !before.items[id] && replica[id]?.deleted?.value === true && hasContent(replica, id))
    .map((item) => ({ item, field: "deleted", value: true, clock: clock!.tick() }));
}

let firstRoundDone = false;
const waitingForFirstRound: (() => void)[] = [];

/** Runs `change` once this device holds what the server has, so its fresh clocks do not overwrite newer edits it has not seen. */
export function afterFirstSync(change: () => void): void {
  if (!saved || firstRoundDone) change();
  else waitingForFirstRound.push(change);
}

let migrate: (from: number) => boolean = () => false;

/** `run` migrates this device's outline from the schema it was last run for, after a round on a newer one; it returns false to be asked again after the next round. */
export function migrateAfterSync(run: (from: number) => boolean): void {
  migrate = run;
}

function migrateIfBehind(state: Saved): void {
  const from = state.schema ?? 0;
  if (from >= SCHEMA || !migrate(from) || saved !== state) return;
  state.schema = SCHEMA;
  docIsAtSchema(SCHEMA);
  write();
}

/** Sends what is queued and merges what came back; overlapping calls fold into one more round. */
export function syncNow(): Promise<void> {
  if (!saved || isOutdatedTab() || Date.now() < quietUntil) return Promise.resolve();
  if (inFlight) {
    again = true;
    return inFlight;
  }
  inFlight = roundTrip().finally(() => {
    inFlight = null;
    if (again) {
      again = false;
      void syncNow();
    }
  });
  return inFlight;
}

let quietUntil = 0;

function statusWhileQueued(): Status {
  return Date.now() < quietUntil ? "slow" : "pending";
}

function stayQuiet(seconds: number): void {
  quietUntil = Date.now() + seconds * 1000;
  window.setTimeout(syncNow, seconds * 1000);
  setStatus("slow");
}

const SEND_ATTEMPTS = 3;

/** Waits until what was changed on the item here is on the server. */
export async function sentToServer(item: ItemId): Promise<void> {
  const unsent = () => saved?.pending.some((change) => change.item === item);
  for (let attempt = 0; attempt < SEND_ATTEMPTS && unsent(); attempt++) await syncNow();
  if (unsent()) throw new Error("The server has not taken this item yet; try again once this device is synced");
}

let beingSent: Change[] = [];

async function roundTrip(): Promise<void> {
  const current = saved!;
  try {
    const taken = current.pending.filter(fitsOnServer);
    const outgoing = await sealOutgoing(taken, current.replica, keys(), () => clock!.tick(), knownPrivate(current));
    rememberPrivate(current, outgoing.sealed);
    const sent = outgoing.changes.filter(fitsOnServer);
    beingSent = sent;
    const { answer, client } = await askServer(current, sent).finally(() => (beingSent = []));
    if (saved !== current) return;
    const sealedTooLong = sent.length < outgoing.changes.length;
    const done = taken.filter((change) => (sealedTooLong ? sent.includes(change) : !outgoing.held.includes(change)));
    current.pending = current.pending.filter((change) => !done.some((each) => sameChange(each, change)));
    const { merged, isNewHere } = await take(current, answer, client);
    writeAgainWhatIsBack(current, merged.accepted);
    emptyLongDeleted(current, answer.now);
    write();
    if (isNewHere) showRemoteChanges();
    publishStranded(merged.stranded);
    migrateIfBehind(current);
    firstRoundDone = true;
    for (const change of waitingForFirstRound.splice(0)) change();
    lastSynced = new Date();
    void settleFiles(current);
    showQueueStatus(outgoing, merged.unreadable);
    void askWhoThisIs(current, merged.accepted).then(refreshClientsOnScreen);
  } catch (error) {
    if (saved !== current) return;
    if (isOlderThanOutline(error)) {
      if (status !== "outdated") lookForNewVersion();
      setStatus("outdated");
    } else if (!(error instanceof SyncError) || error.status === undefined) setStatus("offline");
    else if (error.status === 401) setStatus("refused");
    else if (error.retryAfter !== undefined) stayQuiet(error.retryAfter);
    else if (error.reason.endsWith(BAD_CLOCK) && broughtClocksBack(current)) again = true;
    else if (!(await tookServersValues(current, error))) setStatus("rejected", error.message);
  }
}

interface Answered {
  answer: SyncResponse;
  /** Who the server says this device is, asked when its rights may have changed; null when it was not asked. */
  client: ThisClient | null;
}

/** A device asks for all there is while what it holds and what its row lets it reach are not of one kind, limited or whole. */
async function askServer(current: Saved, changes: Change[]): Promise<Answered> {
  const isLimitNew = current.client?.reach !== undefined && !current.limited;
  const newer = await exchange(current, { since: isLimitNew ? 0 : current.seq, changes });
  const isLimitGone = current.limited && !newer.limited && newer.changes.length > 0;
  const answer = isLimitGone ? await exchange(current, { since: 0, changes: [] }) : newer;
  return { answer, client: answer.limited || isLimitGone || isLimitNew ? await thisClient(current) : null };
}

interface Taken {
  merged: Merged;
  /** Whether the outline or what this device may do in it differs from what is on screen. */
  isNewHere: boolean;
}

/** Merges an answer; a limited one is all this device holds from then on. One older than what another tab stored since tells nothing new. */
async function take(current: Saved, answer: SyncResponse, client: ThisClient | null): Promise<Taken> {
  const isOld = () => answer.limited === true && answer.seq < current.seq;
  const wasOld = isOld();
  const changes = wasOld ? [] : answer.changes;
  for (const change of changes) clock!.observe(change.clock);
  const merged = await mergeIncoming(current.replica, changes, keys(), knownPrivate(current));
  const hasOtherRights = client !== null && takeRights(current, client);
  afterMerging(current, merged);
  const tookSomething = answer.limited === true && !isOld() && leaveOnlyReached(current, answer.changes);
  if (answer.limited) current.limited = true;
  else if (answer.changes.length > 0) delete current.limited;
  if (isOld() && !wasOld) askForAllAgain(current);
  else current.seq = Math.max(current.seq, answer.seq);
  return { merged, isNewHere: hasOtherRights || tookSomething || merged.accepted.some(showsInOutline) };
}

/** Who deleted an item, and the emptying of what is long deleted, leave the outline as it is. */
function showsInOutline({ field, clock }: Change): boolean {
  return field !== "deletedBy" && !isOfEmptying(clock);
}

function writeAgainWhatIsBack(state: Saved, accepted: Change[]): void {
  const written = contentAgain(accepted, doc(), state.replica, () => clock!.tick());
  if (written.length === 0) return;
  merge(state.replica, written);
  state.pending = latestPerField([...state.pending, ...written]);
  again = true;
}

let nextEmptying = 0;

/** What the server empties too, and what it cannot see: items inside encrypted ones. */
function emptyLongDeleted(state: Saved, now: number): void {
  if (now < nextEmptying) return;
  nextEmptying = now + DAY;
  const gone = merge(state.replica, emptied(state.replica, now - TRASH_STAYS_MS));
  const roots = new Set(gone.filter(({ item }) => item.includes("~")).map(({ item }) => item.split("~")[0]));
  queueReseal(state, [...roots].filter((root) => doc().items[root] && !isSealedHere(state, root)));
}

function isSealedHere(state: Saved, item: ItemId): boolean {
  const note = state.replica[item]?.note?.value;
  return typeof note === "string" && isSealed(note);
}

/** Another tab stored a later answer while this one was opened, so this one may have brought back what the later one lacks. */
function askForAllAgain(state: Saved): void {
  state.seq = 0;
  again = true;
}

/** Takes what an answer to a limited client lacks off this device; returns whether anything on it went. */
function leaveOnlyReached(state: Saved, answer: Change[]): boolean {
  const { pending, tookSomething } = leaveOnlyWhatIsReached(state.replica, state.pending, answer, state.client?.reach?.only ?? "everything");
  state.pending = pending;
  state.privateItems = state.privateItems?.filter((item) => state.replica[item]);
  return tookSomething;
}

/** Edits queued while this device's clock ran ahead get new stamps once it is right; false when none is too far ahead. */
function broughtClocksBack(state: Saved): boolean {
  const latest = Date.now() + MOST_AHEAD_MS;
  const tooFarAhead = allChanges(state.replica).filter((change) => timeOf(change.clock) > latest && state.pending.some((each) => sameChange(each, change)));
  if (tooFarAhead.length === 0) return false;
  for (const { item, field } of tooFarAhead) delete state.replica[item][field];
  clock = clockFor(state);
  const stampedAgain = tooFarAhead.map((change) => ({ ...change, clock: clock!.tick() }));
  merge(state.replica, stampedAgain);
  state.pending = [...state.pending.filter((change) => timeOf(change.clock) <= latest), ...stampedAgain];
  write();
  return true;
}

/** A refusal gives up here what it names, or all that is queued when this device only reads: the server's values come back, and the rest of the queue goes on. */
async function tookServersValues(current: Saved, { items = [], reason }: SyncError): Promise<boolean> {
  const isNamed = (item: ItemId) => items.some((each) => item === each || item.startsWith(`${each}~`));
  const isGivenUp = (item: ItemId) => (reason === READS_ONLY ? isUnsent(current, item) : isNamed(item) || (isDeletedUnsent(current, item) && placesAbove(current.replica, item).some(isNamed)));
  if (!current.pending.some((change) => isGivenUp(change.item))) return false;
  const [all, client] = await Promise.all([exchange(current, { since: 0, changes: [] }), thisClient(current)]).catch(() => [null, null]);
  if (saved !== current) return true;
  if (!all) return false;
  const givenUp = new Set([...Object.keys(current.replica), ...current.pending.map((change) => change.item)].filter(isGivenUp));
  current.pending = current.pending.filter((change) => !givenUp.has(change.item));
  current.privateItems = current.privateItems?.filter((item) => !givenUp.has(item));
  for (const item of givenUp) delete current.replica[item];
  await take(current, all, client);
  write();
  showRemoteChanges();
  toast(noticeOfRefusal(reason));
  again = true;
  return true;
}

export function isDeletionUnsent(item: ItemId): boolean {
  return saved !== null && isDeletedUnsent(saved, item);
}

/** With an item whose deletion is refused stays what was deleted under it. */
function isDeletedUnsent(state: Saved, item: ItemId): boolean {
  return state.pending.some((change) => change.item === item && change.field === "deleted" && change.value === true);
}

function placesAbove(replica: Replica, item: ItemId): ItemId[] {
  const above: ItemId[] = [];
  for (let parent = replica[item]?.parent?.value; typeof parent === "string" && !above.includes(parent); parent = replica[parent]?.parent?.value) above.push(parent);
  return above;
}

/** Whether the server holds the item as it is here, a file, and so takes its bytes. */
export function isSent(item: ItemId): boolean {
  if (!saved) return false;
  const fields = saved.replica[item];
  const type = fields?.["prop:type"]?.value;
  return typeof type === "string" && isFileItem({ properties: { type } }) && fields.deleted?.value !== true && !isUnsent(saved, item);
}

function isUnsent(state: Saved, item: ItemId): boolean {
  return state.pending.some((change) => change.item === item);
}

async function settleFiles(current: Saved): Promise<void> {
  if (await uploadPendingFiles()) askForFileSizesAgain();
  if (saved !== current) return;
  await showFileSizes(current).catch(() => undefined);
  if (!isRestricted(current.client)) await tellGoneFiles(current, current.replica, (item) => isUnsent(current, item)).catch((error) => console.warn("files of deleted items", error));
}

async function showFileSizes(endpoint: Endpoint): Promise<void> {
  if (await learnedNewFileSizes(doc(), endpoint)) render(caretNow());
}

function showQueueStatus(outgoing: Outgoing = { changes: [], held: [], sealed: [] }, unreadable: string[] = []): void {
  const tooLong = saved!.pending.filter((change) => !fitsOnServer(change)).length;
  const privateTooLong = outgoing.changes.some((change) => !fitsOnServer(change));
  const missingKeys = [...new Set(outgoing.held.map((change) => privateKeyNeededFor(change)).filter(Boolean))];
  if (tooLong > 0) setStatus("rejected", `${tooLong === 1 ? "A note or item is" : `${tooLong} notes or items are`} over ${MAX_TEXT.toLocaleString()} characters, too long to sync; shorten it to send it`);
  else if (privateTooLong) setStatus("rejected", "A private item is too large to sync; move some of what is under it out");
  else if (unreadable.length > 0) setStatus("rejected", "A private item arrived sealed with a different key of the same name; it was not opened. Copy the key from the device that made it in ⋯ → Private keys");
  else if (missingKeys.length > 0) setStatus("rejected", `This device has no key named ${missingKeys.join(", ")}; private items using it stay here until it is added in ⋯ → Private keys`);
  else if (outgoing.held.length > 0) setStatus("rejected", "A private item has lost its private property; what is in it stays on this device until it is set again, or until the item is made public");
  else setStatus(saved!.pending.length > 0 ? statusWhileQueued() : "synced");
}

function privateKeyNeededFor(change: Change): string | null {
  const items = doc().items;
  for (let current: string | null = change.item; current; current = items[current]?.parent ?? null) {
    const key = items[current] ? privateKeyOf(items[current]) : null;
    if (key) return key;
  }
  return null;
}

function knownPrivate(state: Saved): Set<string> {
  return new Set(state.privateItems ?? []);
}

function rememberPrivate(state: Saved, items: string[]): void {
  if (items.length > 0) state.privateItems = [...new Set([...(state.privateItems ?? []), ...items])];
}

/** After "Make public again" here: the item no longer stays private by itself. */
export function forgetPrivate(item: string): void {
  if (!saved?.privateItems) return;
  saved.privateItems = saved.privateItems.filter((each) => each !== item);
  write();
}

/** Keeps track of what is private here: opened items join; one whose plain note arrived was made public elsewhere. */
function afterMerging(state: Saved, merged: Merged): void {
  rememberPrivate(state, merged.opened);
  if (merged.schema < (state.schema ?? 0)) {
    state.schema = merged.schema;
    docIsAtSchema(merged.schema);
  }
  const madePublic = merged.accepted.filter((change) => change.field === "prop:private" && change.value === null);
  if (madePublic.length > 0) state.privateItems = (state.privateItems ?? []).filter((item) => !madePublic.some((change) => change.item === item));
  queueReseal(state, merged.reseal);
}

/** Items this device made public that came back with items inside from a device that did not know yet. */
function publishStranded(items: string[]): void {
  for (const item of items) if (doc().items[item] && refusalToWrite(doc(), item, thisDevice()) === null) commitAndRender(makePublic(doc(), item, mayTakeIdAgain), caretNow());
}

/** Puts private items back in the queue so the next round seals what this device has merged into them. */
function queueReseal(state: Saved, opened: string[]): void {
  const roots = opened.filter((root) => refusalToWrite(doc(), root, state.client) === null);
  for (const root of roots) {
    const note = state.replica[root]?.note;
    if (note) state.pending = latestPerField([...state.pending, { item: root, field: "note", value: note.value, clock: note.clock }]);
  }
  if (roots.length > 0) again = true;
}

/** After a key is added: opens what was sealed with it and shows it. */
export async function openWithNewKeys(): Promise<void> {
  if (!saved) return;
  const current = saved;
  const merged = await mergeIncoming(current.replica, sealedIn(current.replica), keys(), knownPrivate(current));
  afterMerging(current, merged);
  const opened = merged.accepted;
  if (saved !== current || opened.length === 0) return;
  write();
  showRemoteChanges();
  void syncNow();
}

function fitsOnServer(change: Change): boolean {
  return typeof change.value !== "string" || change.value.length <= MAX_TEXT;
}

/** Undo starts over, so it cannot revert what came from elsewhere; a client row added elsewhere joins every step instead. */
function showRemoteChanges(): void {
  const caret = caretNow();
  const next = materialize(saved!.replica, doc());
  const added = onlyNewClients(doc(), next);
  if (added) state.history.amend((step) => withClients(step, added, next));
  else state.history.reset(next);
  saveDocSoon(next);
  const linked = zoomFromHash();
  if (linked !== state.zoom) zoomTo(linked);
  else render(caret);
}

/** Only the latest change to each field needs sending; typing would otherwise queue one per keystroke. */
function latestPerField(changes: Change[]): Change[] {
  const latest = new Map<string, Change>();
  for (const change of changes) {
    const key = `${change.item}\u0000${change.field}`;
    const known = latest.get(key);
    if (!known || known.clock < change.clock) latest.set(key, change);
  }
  return [...latest.values()];
}

function sameChange(a: Change, b: Change): boolean {
  return a.item === b.item && a.field === b.field && a.clock === b.clock;
}

// ---- other tabs of this browser ---------------------------------------------------------------

async function followOtherTab(): Promise<void> {
  const stored = await loadSaved();
  if (isOutdatedTab()) return;
  if (!writing) knownWriteId = stored?.writeId;
  if (!stored) {
    saved = null;
    clock = null;
    setStatus("off");
  } else if (!saved || isAnotherPairing(stored, saved)) {
    takeOver(stored);
    showRemoteChanges();
    showQueueStatus();
  } else if (absorbOtherTabs(stored)) {
    showRemoteChanges();
  }
}

function isAnotherPairing(stored: Saved, mine: Saved): boolean {
  return stored.server !== mine.server || (stored.token !== mine.token && stored.device !== mine.device);
}

function takeOver(stored: Saved): void {
  saved = stored;
  clock = clockFor(stored);
}

/** Merges in what other tabs stored since this tab last read it; returns whether anything is new here. Of a limited outline the later answer says what is held. */
function absorbOtherTabs(stored: Saved | null): boolean {
  if (!saved || !stored || stored.server !== saved.server) return false;
  const [mine, theirs] = [allChanges(saved.replica), allChanges(stored.replica)];
  for (const change of theirs) clock!.observe(change.clock);
  takeTokenOf(saved, stored);
  const isStoredLater = stored.seq > saved.seq || (stored.seq === saved.seq && (stored.limited === true || !saved.limited));
  const latest = isStoredLater ? { held: theirs, limited: stored.limited, client: stored.client } : { held: mine, limited: saved.limited, client: saved.client };
  const isTradedSince = hasOwnToken(saved) && !hasOwnToken(stored);
  const hasOtherRights = latest.client !== undefined && !isTradedSince && takeRights(saved, latest.client);
  if (hasOtherRights) askedWhoFor = null;
  saved.pending = latestPerField([...saved.pending, ...stored.pending]);
  saved.seq = Math.max(saved.seq, stored.seq);
  const accepted = merge(saved.replica, theirs);
  if (!latest.limited) {
    delete saved.limited;
    return hasOtherRights || accepted.some(showsInOutline);
  }
  saved.limited = true;
  const tookSomething = leaveOnlyReached(saved, latest.held);
  return hasOtherRights || tookSomething || accepted.some((change) => showsInOutline(change) && saved!.replica[change.item]?.[change.field]?.clock === change.clock);
}

// ---- who this device is to the server (doc/adr/0129) --------------------------------------------

const SHARED = "shared";
let askedWhoFor: string | null = null;
const OWN_TOKEN_RETRY_MS = 60 * 1000;
let nextTryForOwnToken = 0;

/** Asks once per token, again when this device's own row changed elsewhere, and while it is still on the shared token. */
async function askWhoThisIs(current: Saved, accepted: Change[] = []): Promise<void> {
  const triesForOwnToken = current.client?.id === SHARED && Date.now() >= nextTryForOwnToken;
  if (askedWhoFor === current.token && !triesForOwnToken && !accepted.some((change) => change.item === current.client?.id)) return;
  askedWhoFor = current.token;
  const whenAsked = rightsTaken;
  const client = await thisClient(current).catch(() => undefined);
  if (client === undefined) askedWhoFor = null;
  if (!client || saved !== current || rightsTaken !== whenAsked) return;
  knowThisDeviceAs(current, client);
  if (client.id === SHARED && Date.now() >= nextTryForOwnToken) {
    nextTryForOwnToken = Date.now() + OWN_TOKEN_RETRY_MS;
    await inOneTab(() => getOwnToken(current)).catch(() => undefined);
  }
}

function knowThisDeviceAs(current: Saved, client: ThisClient): void {
  if (JSON.stringify(current.client) === JSON.stringify(client)) return;
  takeRights(current, client);
  write();
  setStatus(status, statusDetail);
  render(caretNow());
}

let rightsTaken = 0;

/** Undo starts over when this device may do more or less than before, so that no step crosses the change; returns whether it did. */
function takeRights(current: Saved, client: ThisClient): boolean {
  rightsTaken++;
  const isOther = rightsOf(current.client) !== rightsOf(client);
  current.client = client;
  if (isOther) state.history.reset(doc());
  return isOther;
}

function inOneTab(run: () => Promise<void>): Promise<void> {
  return navigator.locks ? navigator.locks.request("outliner-own-token", run) : run();
}

/** A device on the shared token adds a row for itself and trades the shared token for the row's. */
async function getOwnToken(current: Saved): Promise<void> {
  if (absorbOtherTabs(await loadSaved())) showRemoteChanges();
  if (saved !== current || hasOwnToken(current)) return;
  current.ownRow = doc().items[current.ownRow ?? ""]?.parent === CLIENTS ? current.ownRow : addOwnRow();
  write();
  await sentToServer(current.ownRow!);
  const token = await newToken(current, current.ownRow!);
  if (saved !== current) return;
  current.token = token;
  current.client = { id: current.ownRow!, name: doc().items[current.ownRow!]?.text ?? "", manages: true };
  write();
  await written;
  render(caretNow());
}

function addOwnRow(): ItemId {
  const row: Item = newItem(CLIENTS, deviceName(navigator.userAgent), { manages: "yes" });
  addToEveryStep((step) => withClients(step, [row]));
  return row.id;
}

function hasOwnToken({ client }: Saved): boolean {
  return client !== undefined && client.id !== SHARED;
}

/** Another tab of this browser may have traded the shared token already. */
function takeTokenOf(mine: Saved, theirs: Saved): void {
  if (theirs.device !== mine.device) return;
  mine.ownRow ??= theirs.ownRow;
  if (!hasOwnToken(theirs) || hasOwnToken(mine)) return;
  mine.token = theirs.token;
  mine.client = theirs.client;
}

// ---- connecting -------------------------------------------------------------------------

type Connected = { outcome: "uploaded" } | { outcome: "joined"; replaced: Doc } | { outcome: "showing"; client: ThisClient } | { outcome: "would replace"; client: ThisClient };

/**
 * Joins this device to a server. If the server already holds an outline, this
 * device switches to it and hands back the outline it replaced; otherwise this
 * device's outline is uploaded. A client that is limited or only reads always
 * switches, and `mayReplace` says that this device's own items may go.
 */
async function connect(endpoint: Endpoint, mayReplace: boolean): Promise<Connected> {
  quietUntil = 0;
  askedWhoFor = null;
  nextTryForOwnToken = 0;
  const response = await exchange(endpoint, { since: 0, changes: [] });
  const client = await thisClient(endpoint);
  if (response.limited && !client) throw new Error("The server did not say what this device reaches; try again");
  const restricted = client && isRestricted(client) ? client : null;
  if (restricted && !mayReplace && holdsItemsOfItsOwn(doc())) return { outcome: "would replace", client: restricted };
  const fresh: Saved = { ...endpoint, device: newDeviceId(), seq: response.seq, replica: {}, pending: [], schema: SCHEMA, ...(client ? { client } : {}), ...(response.limited ? { limited: true } : {}) };
  const newClock = clockFor(fresh);
  for (const change of response.changes) newClock.observe(change.clock);
  afterMerging(fresh, await mergeIncoming(fresh.replica, response.changes, keys()));
  const serverHasOutline = materialize(fresh.replica).items[ROOT].children.some((child) => child !== SETTINGS_ITEM && child !== BOOKMARKS);
  const mine = doc();
  if (!serverHasOutline && !restricted) {
    const upload = diff(emptyDoc(), withoutKeptAbouts(mine), fresh.replica, () => newClock.tick());
    merge(fresh.replica, upload);
    fresh.pending = upload;
  }
  saved = fresh;
  clock = newClock;
  pairedHere = fresh;
  write();
  if (serverHasOutline || restricted) showRemoteChanges();
  await syncNow();
  if (restricted) return { outcome: "showing", client: restricted };
  return serverHasOutline ? { outcome: "joined", replaced: mine } : { outcome: "uploaded" };
}

function holdsItemsOfItsOwn(shown: Doc): boolean {
  return Object.keys(withoutKeptAbouts(shown).items).some((id) => id !== ROOT && !isKeptHeading(id));
}

/** A pairing code is traded once, so the token it gives stays in the field in case connecting fails after that. */
async function tokenFrom(server: string, written: string): Promise<string> {
  const code = readPairingCode(written);
  return code ? (await pair(server, code)).token : written;
}

function disconnect(): void {
  saved = null;
  clock = null;
  write();
  setStatus("off");
  render(caretNow());
}

function addBack(replaced: Doc): void {
  const title = `From this device, ${new Date().toLocaleDateString()}`;
  commitAndRender(appendOutline(doc(), withoutPagesMadeHere(replaced), title).doc, null, "let in");
}

function clockFor(state: Saved): Clock {
  const result = new Clock(`${state.device}.${TAB}`);
  for (const change of allChanges(state.replica)) result.observe(change.clock);
  return result;
}

async function loadSaved(): Promise<Saved | null> {
  try {
    return restore(await readStored("sync"));
  } catch {
    return null;
  }
}

function restore(stored: unknown): Saved | null {
  return stored ? withoutRefusedKeys(stored as Saved) : null;
}

/** An older build could queue a property whose key the server refuses; one such change would stop every round. */
function withoutRefusedKeys(stored: Saved): Saved {
  const accepted = (field: string) => !field.startsWith("prop:") || isPropertyField(field);
  for (const fields of Object.values(stored.replica)) {
    for (const field of Object.keys(fields)) if (!accepted(field)) delete fields[field as Field];
  }
  return { ...stored, pending: stored.pending.filter((change) => accepted(change.field)) };
}

let knownWriteId: string | undefined;
/** A pairing made in this tab that is not stored yet; it replaces the stored one. */
let pairedHere: Saved | null = null;
let writing = false;
let writeAgain = false;
let written = Promise.resolve();

/** Stores the sync state; calls made while a write is under way fold into one more write. */
function write(): void {
  writeAgain = true;
  if (!writing) written = writeWhileWanted();
}

async function writeWhileWanted(): Promise<void> {
  writing = true;
  let lastWriteCommitted = false;
  while (writeAgain) {
    writeAgain = false;
    try {
      await storeSaved();
      lastWriteCommitted = true;
    } catch (error) {
      lastWriteCommitted = false;
      reportSaveFailure("sync state", error);
    }
  }
  writing = false;
  if (lastWriteCommitted) forgetCopies();
}

function forgetCopies(): void {
  removeCopies(adoptedCopies.splice(0));
  removeOwnCopy("sync");
}

/** Another tab may have written since this one last looked; its changes are merged in before this tab's state replaces it, and a pairing it made replaces this tab's. */
async function storeSaved(): Promise<void> {
  let isNewFromTabs = false;
  let tookOver = false;
  let nowStored: Saved | null = null;
  await updateStored("sync", (stored) => {
    if (!saved) return REMOVE;
    const other = saved === pairedHere ? null : restore(stored);
    if (other && isAnotherPairing(other, saved)) {
      tookOver = true;
      takeOver(withUnsentOf(saved, other));
    } else if (other && other.writeId !== knownWriteId) {
      isNewFromTabs = absorbOtherTabs(other);
    }
    knownWriteId = newDeviceId();
    saved.writeId = knownWriteId;
    return (nowStored = saved);
  });
  if (nowStored === pairedHere) pairedHere = null;
  announceStored("sync");
  if (tookOver || isNewFromTabs) showRemoteChanges();
  if (tookOver) showQueueStatus();
}

function withUnsentOf(mine: Saved, other: Saved): Saved {
  if (other.server !== mine.server || isRestricted(other.client)) return other;
  queueCopied(other, mine.pending);
  rememberPrivate(other, mine.privateItems ?? []);
  return other;
}

// ---- status and the sync dialog -------------------------------------------------------------

export const SLOW_TEXT = "The server asked this device to slow down; changes are kept here";

const STATUS_TEXT: Record<Status, string> = {
  off: "Sync is off",
  synced: "Synced",
  pending: "Syncing…",
  offline: "Offline: changes are kept here and sent when the server is reachable",
  slow: SLOW_TEXT,
  refused: "The server refused this device's token. Pair it again with a code from a connected device.",
  rejected: "The server rejected some changes; they are kept here",
  outdated: "This app is older than the outline. Reload it to sync again; edits made here are kept and sent then.",
};

function setStatus(next: Status, detail = ""): void {
  status = next;
  statusDetail = detail;
  const dot = $("sync-status");
  dot.hidden = next === "off";
  dot.dataset.status = next;
  dot.title = lastSynced && next === "synced" ? syncedAt(lastSynced) : detail || STATUS_TEXT[next];
  $("sync-state").textContent = replaceQuestion ?? dot.title;
  $("sync-dialog").dataset.connected = String(next !== "off");
  $("storage-info").textContent = saved ? `Synced with ${saved.server}` : "Stored only in this browser";
}

/** Stands in the dialog until it is answered, whatever the status does meanwhile. */
let replaceQuestion: string | null = null;

function syncedAt(time: Date): string {
  const at = `Synced at ${time.toLocaleTimeString()}`;
  const client = saved?.client;
  return client && client.id !== SHARED ? `${at} as ${nameOf(client)}. ${rightsInWords(client, titleOf)}` : at;
}

function nameOf({ name }: ThisClient): string {
  return plainText(name) || "Untitled";
}

function titleOf(id: ItemId): string {
  return plainText(doc().items[id]?.text ?? "") || "Untitled";
}

/** Fills the dialog from a link that holds a pairing code; nothing connects without a tap, and a dialog closed without one forgets the link. */
export async function openPairingLink(search: string): Promise<void> {
  if (!holdsPairingLink(search)) return;
  if (saved && !(await isRefused())) return toast("This device already syncs. Turn sync off before you pair it again.");
  const link = readPairingLink(search, appAddress());
  if (!link) return;
  const server = $<HTMLInputElement>("sync-server");
  const token = $<HTMLInputElement>("sync-token");
  serverBeforeLink ??= server.value;
  server.value = link.server;
  token.value = link.code;
  $("sync-hint").textContent = `This link connects the device to ${new URL(link.server).host}. Connect only if that is your server.`;
  setStatus(status, statusDetail);
  const dialog = $<HTMLDialogElement>("sync-dialog");
  if (!dialog.open) dialog.showModal();
}

let serverBeforeLink: string | null = null;

function forgetPairingLink(): void {
  if (serverBeforeLink === null) return;
  $<HTMLInputElement>("sync-server").value = serverBeforeLink;
  $<HTMLInputElement>("sync-token").value = "";
  serverBeforeLink = null;
}

async function isRefused(): Promise<boolean> {
  await syncNow();
  return status === "refused";
}

/** The code leaves the address, and with it the history of the browser, before anything else is done with it. */
export function pairFromAddress(): void {
  const { search } = location;
  if (!holdsPairingLink(search)) return;
  history.replaceState(null, "", location.pathname + location.hash);
  void openPairingLink(search);
}

function bindSyncDialog(): void {
  const dialog = $<HTMLDialogElement>("sync-dialog");
  const form = $<HTMLFormElement>("sync-form");
  const server = $<HTMLInputElement>("sync-server");
  const token = $<HTMLInputElement>("sync-token");
  const hint = $("sync-hint").textContent;
  const button = form.querySelector<HTMLButtonElement>("[type=submit]")!;
  /** Asked about and not connected; its pairing code is spent, so the token stays here until it is used. */
  let waiting: Endpoint | null = null;

  const askToReplace = (endpoint: Endpoint, client: ThisClient): void => {
    waiting = endpoint;
    replaceQuestion = `This device's outline will be replaced by what ${nameOf(client)} reaches.`;
    button.textContent = "Replace and connect";
    setStatus(status, statusDetail);
  };

  const forgetQuestion = (): void => {
    replaceQuestion = null;
    button.textContent = "Connect";
  };

  document.addEventListener("click", (event) => {
    if (!(event.target as Element).closest('[data-action="sync"], #sync-status')) return;
    $("menu").hidePopover();
    server.value = (waiting ?? saved)?.server ?? server.value;
    token.value = (waiting ?? saved)?.token ?? "";
    $("sync-hint").textContent = hint;
    setStatus(status, statusDetail);
    dialog.showModal();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    button.disabled = true;
    $("sync-state").textContent = "Connecting…";
    try {
      token.value = await tokenFrom(server.value.trim(), token.value.trim());
      const endpoint = { server: server.value.trim(), token: token.value };
      const isAgreedTo = replaceQuestion !== null && JSON.stringify(waiting) === JSON.stringify(endpoint);
      const connected = await connect(endpoint, isAgreedTo);
      if (connected.outcome === "would replace") return askToReplace(endpoint, connected.client);
      waiting = null;
      dialog.close();
      if (connected.outcome === "uploaded") toast("Connected: this outline is now synced");
      else if (connected.outcome === "showing") toast(`Connected: showing what ${nameOf(connected.client)} reaches`);
      else if (connected.replaced.items[ROOT].children.length === 0) toast("Connected: showing the outline from the server");
      else toast("Connected: showing the outline from the server", { label: "Add mine back", run: () => addBack(connected.replaced) });
    } catch (error) {
      $("sync-state").textContent = (error as Error).message;
    } finally {
      button.disabled = false;
    }
  });

  $("sync-disconnect").addEventListener("click", async () => {
    disconnect();
    await flushSave();
    dialog.close();
    toast("Sync is off; the outline stays on this device");
  });
  $("sync-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    forgetQuestion();
    forgetPairingLink();
  });
}
