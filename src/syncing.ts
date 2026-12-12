import { BOOKMARKS, Doc, ROOT, SETTINGS_ITEM, appendOutline, emptyDoc, makePublic, privateKeyOf, withoutHelp, withoutKeptAbouts } from "./model";
import { Clock, newDeviceId } from "./sync/clock";
import { Endpoint, SyncError, exchange, isOlderThanOutline } from "./sync/client";
import { MAX_TEXT, isPropertyField } from "./sync/protocol";
import { Change, Field, Replica, allChanges, diff, materialize, merge } from "./sync/replica";
import { $, commitAndRender, doc, onChangeHere, state } from "./app";
import { caretNow } from "./editing";
import { zoomFromHash, zoomTo } from "./navigation";
import { render } from "./render";
import { docIsAtSchema, flushSave, saveDocSoon } from "./storage";
import { toast } from "./chrome";
import { uploadPendingFiles } from "./attachments";
import { learnedNewFileSizes } from "./fileSizes";
import { Merged, Outgoing, mergeIncoming, sealOutgoing, sealedIn } from "./sync/privacy";
import { keys } from "./keyring";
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
}

type Status = "off" | "synced" | "pending" | "offline" | "refused" | "rejected" | "outdated";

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

export function isSyncing(): boolean {
  return saved !== null;
}

export function startSync(): void {
  onChangeHere((before, after) => {
    if (!saved || !clock) return;
    const changes = diff(withoutKeptAbouts(before), withoutKeptAbouts(after), saved.replica, () => clock!.tick());
    if (changes.length === 0) return;
    merge(saved.replica, changes);
    saved.pending = latestPerField([...saved.pending, ...changes]);
    write();
    setStatus("pending");
    window.clearTimeout(pushTimer);
    pushTimer = window.setTimeout(syncNow, PUSH_DELAY_MS);
  });
  onStoredElsewhere("sync", () => void followOtherTab());
  window.setInterval(() => document.visibilityState === "visible" && syncNow(), POLL_MS);
  window.addEventListener("online", () => syncNow());
  window.addEventListener("focus", () => syncNow());
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && syncNow());
  bindSyncDialog();
  setStatus(saved ? "pending" : "off");
  if (adoptedCopies.length > 0) write();
  syncNow();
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
  if (!saved || isOutdatedTab()) return Promise.resolve();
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

async function roundTrip(): Promise<void> {
  const current = saved!;
  const taken = current.pending.filter(fitsOnServer);
  try {
    const outgoing = await sealOutgoing(taken, current.replica, keys(), () => clock!.tick(), knownPrivate(current));
    rememberPrivate(current, outgoing.sealed);
    const sent = outgoing.changes.filter(fitsOnServer);
    const response = await exchange(current, { since: current.seq, changes: sent });
    if (saved !== current) return;
    const sealedTooLong = sent.length < outgoing.changes.length;
    const done = taken.filter((change) => (sealedTooLong ? sent.includes(change) : !outgoing.held.includes(change)));
    current.pending = current.pending.filter((change) => !done.some((each) => sameChange(each, change)));
    for (const change of response.changes) clock!.observe(change.clock);
    const merged = await mergeIncoming(current.replica, response.changes, keys(), knownPrivate(current));
    afterMerging(current, merged);
    current.seq = Math.max(current.seq, response.seq);
    write();
    if (merged.accepted.length > 0) showRemoteChanges();
    publishStranded(merged.stranded);
    migrateIfBehind(current);
    firstRoundDone = true;
    for (const change of waitingForFirstRound.splice(0)) change();
    lastSynced = new Date();
    void uploadPendingFiles();
    void showFileSizes(current);
    showQueueStatus(outgoing, merged.unreadable);
  } catch (error) {
    if (isOlderThanOutline(error)) {
      if (status !== "outdated") lookForNewVersion();
      setStatus("outdated");
    } else if (!(error instanceof SyncError) || error.status === undefined) setStatus("offline");
    else if (error.status === 401) setStatus("refused");
    else setStatus("rejected", error.message);
  }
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
  else setStatus(saved!.pending.length > 0 ? "pending" : "synced");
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
  for (const item of items) if (doc().items[item]) commitAndRender(makePublic(doc(), item), caretNow());
}

/** Puts private items back in the queue so the next round seals what this device has merged into them. */
function queueReseal(state: Saved, roots: string[]): void {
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

function showRemoteChanges(): void {
  const caret = caretNow();
  const next = materialize(saved!.replica, doc());
  state.history.reset(next);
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
  } else if (!saved || stored.server !== saved.server || stored.token !== saved.token) {
    saved = stored;
    clock = clockFor(stored);
    showRemoteChanges();
    showQueueStatus();
  } else if (absorbOtherTabs(stored).length > 0) {
    showRemoteChanges();
  }
}

/** Merges in what other tabs stored since this tab last read it; returns the field changes that won here. */
function absorbOtherTabs(stored: Saved | null): Change[] {
  if (!saved || !stored || stored.server !== saved.server) return [];
  const theirs = allChanges(stored.replica);
  for (const change of theirs) clock!.observe(change.clock);
  saved.pending = latestPerField([...saved.pending, ...stored.pending]);
  saved.seq = Math.max(saved.seq, stored.seq);
  return merge(saved.replica, theirs);
}

// ---- connecting -------------------------------------------------------------------------

type Connected = { outcome: "uploaded" } | { outcome: "joined"; replaced: Doc };

/**
 * Joins this device to a server. If the server already holds an outline, this
 * device switches to it and hands back the outline it replaced; otherwise this
 * device's outline is uploaded.
 */
async function connect(endpoint: Endpoint): Promise<Connected> {
  const response = await exchange(endpoint, { since: 0, changes: [] });
  const fresh: Saved = { ...endpoint, device: newDeviceId(), seq: response.seq, replica: {}, pending: [], schema: SCHEMA };
  const newClock = clockFor(fresh);
  for (const change of response.changes) newClock.observe(change.clock);
  afterMerging(fresh, await mergeIncoming(fresh.replica, response.changes, keys()));
  const serverHasOutline = materialize(fresh.replica).items[ROOT].children.some((child) => child !== SETTINGS_ITEM && child !== BOOKMARKS);
  const mine = doc();
  if (!serverHasOutline) {
    const upload = diff(emptyDoc(), withoutKeptAbouts(mine), fresh.replica, () => newClock.tick());
    merge(fresh.replica, upload);
    fresh.pending = upload;
  }
  saved = fresh;
  clock = newClock;
  replaceStored = true;
  write();
  if (serverHasOutline) showRemoteChanges();
  await syncNow();
  return serverHasOutline ? { outcome: "joined", replaced: mine } : { outcome: "uploaded" };
}

function disconnect(): void {
  saved = null;
  clock = null;
  write();
  setStatus("off");
}

function addBack(replaced: Doc): void {
  const title = `From this device, ${new Date().toLocaleDateString()}`;
  commitAndRender(appendOutline(doc(), withoutHelp(replaced), title).doc, null);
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
let replaceStored = false;
let writing = false;
let writeAgain = false;

/** Stores the sync state; calls made while a write is under way fold into one more write. */
function write(): void {
  writeAgain = true;
  if (!writing) void writeWhileWanted();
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

/** Another tab may have written since this one last looked; its changes are merged in before this tab's state replaces it. */
async function storeSaved(): Promise<void> {
  let fromTabs: Change[] = [];
  await updateStored("sync", (stored) => {
    if (!saved) return REMOVE;
    const other = replaceStored ? null : restore(stored);
    if (other && other.writeId !== knownWriteId) fromTabs = absorbOtherTabs(other);
    replaceStored = false;
    knownWriteId = newDeviceId();
    saved.writeId = knownWriteId;
    return saved;
  });
  announceStored("sync");
  if (fromTabs.length > 0) showRemoteChanges();
}

// ---- status and the sync dialog -------------------------------------------------------------

const STATUS_TEXT: Record<Status, string> = {
  off: "Sync is off",
  synced: "Synced",
  pending: "Syncing…",
  offline: "Offline: changes are kept here and sent when the server is reachable",
  refused: "The server refused the token",
  rejected: "The server rejected some changes; they are kept here",
  outdated: "This app is older than the outline. Reload it to sync again; edits made here are kept and sent then.",
};

function setStatus(next: Status, detail = ""): void {
  status = next;
  statusDetail = detail;
  const dot = $("sync-status");
  dot.hidden = next === "off";
  dot.dataset.status = next;
  dot.title = lastSynced && next === "synced" ? `Synced at ${lastSynced.toLocaleTimeString()}` : detail || STATUS_TEXT[next];
  $("sync-state").textContent = dot.title;
  $("sync-dialog").dataset.connected = String(next !== "off");
  $("storage-info").textContent = saved ? `Synced with ${saved.server}` : "Stored only in this browser";
}

function bindSyncDialog(): void {
  const dialog = $<HTMLDialogElement>("sync-dialog");
  const form = $<HTMLFormElement>("sync-form");
  const server = $<HTMLInputElement>("sync-server");
  const token = $<HTMLInputElement>("sync-token");

  document.addEventListener("click", (event) => {
    if (!(event.target as Element).closest('[data-action="sync"], #sync-status')) return;
    $("menu").hidePopover();
    server.value = saved?.server ?? server.value;
    token.value = saved?.token ?? "";
    setStatus(status, statusDetail);
    dialog.showModal();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector<HTMLButtonElement>("[type=submit]")!;
    button.disabled = true;
    $("sync-state").textContent = "Connecting…";
    try {
      const connected = await connect({ server: server.value.trim(), token: token.value.trim() });
      dialog.close();
      if (connected.outcome === "uploaded") toast("Connected: this outline is now synced");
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
}
