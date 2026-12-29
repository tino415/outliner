import { CLIENTS, ItemId } from "./model";
import { SyncError, listClients, newPairingCode, newToken, retireSharedToken } from "./sync/client";
import { CODE_LIFE_MS, ClientList, LAST_MANAGING_CLIENT, ListedClient, PairingCode, SLOW_DOWN, ThisClient } from "./sync/protocol";
import { ago, mayNotChangeClients, isOutsideReach, isUnderClients, limitsOf, noticeOfRefusal, pairingLink } from "./clientRules";
import { doc, state } from "./app";
import { liveMirrorTarget } from "./mirrors";
import { caretNow } from "./editing";
import { copyText } from "./clipboard";
import { escape } from "./inline";
import { focusCaret, itemElementFor, render } from "./render";
import { qrSvg } from "./qr";
import { SLOW_TEXT, lastSyncedAt, sentToServer, syncEndpoint, thisDevice } from "./syncing";
import { toast } from "./chrome";

/*
 * The line under each row of Settings / Clients (doc/adr/0129): what the
 * server says about the client, and buttons to pair it. A code or a token is
 * held here, in this tab's memory only, and never enters the outline.
 */

let list: ClientList | null = null;
let listOf = "";
let asking = false;
let retiring = false;
const pairingAgain = new Set<ItemId>();
const codes = new Map<ItemId, PairingCode>();
const tokens = new Map<ItemId, string>();

export function knownClientList(): ClientList | null {
  return syncEndpoint()?.token === listOf ? list : null;
}

/** Whether the item, or the one a mirror shows, stands out as one this device may not change; where it may change none, no item does. */
export function isOutside(id: ItemId): boolean {
  return thisDevice()?.access !== "read" && isOutsideReach(doc(), liveMirrorTarget(doc(), id) ?? id, thisDevice());
}

export function appAddress(): string {
  return new URL(".", location.href.split(/[?#]/)[0]).href;
}

// ---- the line ----------------------------------------------------------------------------------

export function clientLineHtml(id: ItemId): string {
  if (id !== CLIENTS && doc().items[id]?.parent !== CLIENTS) return "";
  const inside = id === CLIENTS ? headingLine() : isUnderClients(doc(), id) ? rowLine(id) : "";
  return inside && `<div class="client-state">${inside}</div>`;
}

function headingLine(): string {
  if (!syncEndpoint()) return "Clients belong to a sync server. Connect this device under ⋯ → Sync….";
  const shared = askedList()?.shared;
  if (!shared?.works) return "";
  if (retiring) return `Every device needs a row of its own first, and each row made with the shared token should be yours.${button("retire", CLIENTS, "Retire it")}${button("keep", CLIENTS, "Keep")}`;
  return `The shared token still works. ${shared.lastUsed === null ? "Not used yet." : `Last used ${ago(shared.lastUsed, Date.now())}.`}${button("ask-retire", CLIENTS, "Retire")}`;
}

function rowLine(id: ItemId): string {
  const own = thisDevice();
  if (!own) return "";
  const listed = askedList()?.clients.find((client) => client.id === id);
  if (own.id === id) return ownLine(id, listed);
  if (!own.manages || !askedList()) return "";
  if (tokens.has(id)) return tokenLine(id, tokens.get(id)!);
  if (codes.has(id)) return codeLine(id, codes.get(id)!.code);
  if (!listed?.paired) return `${stated(["Not paired", ...limitsOf(doc(), id)])}${pairingButtons(id)}`;
  return `${stated([used("Used", listed), ...limitsOf(doc(), id)])}${pairingAgain.has(id) ? pairingButtons(id) : button("again", id, "Pair again")}`;
}

function ownLine(id: ItemId, listed: ListedClient | undefined): string {
  return stated(["This device", ownUse(listed), ...limitsOf(doc(), id)]);
}

function ownUse(listed: ListedClient | undefined): string {
  if (listed) return used("used", listed);
  const synced = lastSyncedAt();
  return synced === null ? "" : `used ${ago(synced, Date.now())}`;
}

function stated(parts: string[]): string {
  return parts.filter(Boolean).join(" · ");
}

function used(word: "Used" | "used", { lastUsed, fromShared }: ListedClient): string {
  const when = lastUsed === null ? (word === "Used" ? "Not used yet" : "not used yet") : `${word} ${ago(lastUsed, Date.now())}`;
  return fromShared ? `${when} · made with the shared token` : when;
}

function codeLine(id: ItemId, code: string): string {
  return (
    `<code>${escape(code)}</code>${button("copy-code", id, "Copy code")}${button("copy-link", id, "Copy link")}` +
    qrSvg(linkFor(code)) +
    `<div>Works once, for the next 10 minutes. On a new device scan it, or enter the code under ⋯ → Sync…. For the CLI, run outline pair ${escape(code)}.</div>`
  );
}

function tokenLine(id: ItemId, token: string): string {
  return `<code class="long">${escape(token)}</code>${button("copy-token", id, "Copy")}<div>Shown this once. The client sends it as Authorization: Bearer ….</div>`;
}

function pairingButtons(id: ItemId): string {
  return button("code", id, "Pairing code") + button("token", id, "Token");
}

function button(act: Act, id: ItemId, label: string): string {
  return `<button type="button" class="link-button" tabindex="-1" data-client-act="${act}" data-client="${escape(id)}">${label}</button>`;
}

function linkFor(code: string): string {
  return pairingLink(appAddress(), syncEndpoint()!.server, code);
}

// ---- what the buttons do -------------------------------------------------------------------------

type Act = "code" | "token" | "again" | "copy-code" | "copy-link" | "copy-token" | "ask-retire" | "retire" | "keep";

const ACTS: Record<Act, (id: ItemId) => void | Promise<void>> = {
  code: makeCode,
  token: makeToken,
  again: (id) => void pairingAgain.add(id),
  "copy-code": (id) => copy(codes.get(id)!.code),
  "copy-link": (id) => copy(linkFor(codes.get(id)!.code)),
  "copy-token": (id) => copy(tokens.get(id)!),
  "ask-retire": () => void (retiring = true),
  retire,
  keep: () => void (retiring = false),
};

export function bindClientLines(): void {
  document.addEventListener("click", (event) => {
    const pressed = (event.target as Element).closest<HTMLButtonElement>("[data-client-act]");
    if (pressed) void act(pressed);
  });
}

async function act(pressed: HTMLButtonElement): Promise<void> {
  pressed.disabled = true;
  try {
    await ACTS[pressed.dataset.clientAct as Act](pressed.dataset.client!);
  } catch (error) {
    toast(whyRefused(error as Error));
  }
  pressed.disabled = false;
  redraw();
}

function whyRefused(error: Error): string {
  if (!(error instanceof SyncError) || error.status === undefined) return error.message;
  if (error.reason === SLOW_DOWN) return SLOW_TEXT;
  if (error.reason === LAST_MANAGING_CLIENT) return "Pair a client that manages clients first";
  return error.reason ? noticeOfRefusal(error.reason) : error.message;
}

async function makeCode(id: ItemId): Promise<void> {
  await sentToServer(id);
  const made = await newPairingCode(syncEndpoint()!, id);
  await askForList().catch(() => undefined);
  codes.set(id, made);
  pairingAgain.delete(id);
  window.setTimeout(() => dropCode(id, made), CODE_LIFE_MS);
}

function dropCode(id: ItemId, made: PairingCode): void {
  if (codes.get(id) !== made) return;
  codes.delete(id);
  redraw();
}

async function makeToken(id: ItemId): Promise<void> {
  await sentToServer(id);
  const made = await newToken(syncEndpoint()!, id);
  await askForList().catch(() => undefined);
  tokens.set(id, made);
  pairingAgain.delete(id);
  codes.delete(id);
}

async function retire(): Promise<void> {
  retiring = false;
  await retireSharedToken(syncEndpoint()!);
  await askForList();
  toast("The shared token is retired");
}

function copy(text: string): void {
  copyText(text);
  toast("Copied");
}

// ---- what the server says ----------------------------------------------------------------------------

function askedList(): ClientList | null {
  const known = knownClientList();
  if (!known && mayList(thisDevice())) queueMicrotask(() => void refreshClients());
  return known;
}

function mayList(own: ThisClient | undefined): boolean {
  return own !== undefined && !mayNotChangeClients(own);
}

/** Asks again what the server says of the clients while a line about them is on screen. */
export async function refreshClientsOnScreen(): Promise<void> {
  if (state.zoom === CLIENTS || isUnderClients(doc(), state.zoom) || itemElementFor(CLIENTS)) await refreshClients();
}

async function refreshClients(): Promise<void> {
  if (asking || !syncEndpoint()) return;
  asking = true;
  try {
    if (mayList(thisDevice())) await askForList();
  } catch {
    return;
  } finally {
    asking = false;
  }
  if (linesShown !== linesNow()) redraw();
}

let asked = 0;
let answered = 0;

/** An answer that arrives after a newer one is dropped: it would take away a code or a token made since. */
async function askForList(): Promise<void> {
  const endpoint = syncEndpoint()!;
  const round = ++asked;
  const answer = await listClients(endpoint);
  if (round < answered) return;
  answered = round;
  list = answer;
  listOf = endpoint.token;
  forgetWhatWasUsed(answer);
}

function forgetWhatWasUsed(answer: ClientList): void {
  const listed = new Map(answer.clients.map((client) => [client.id, client]));
  for (const [id, made] of codes) if (listed.get(id)?.codeExpires !== made.expires) codes.delete(id);
  for (const id of tokens.keys()) if (listed.get(id)?.lastUsed !== null) tokens.delete(id);
}

let linesShown = "";

function linesNow(): string {
  return [CLIENTS, ...(doc().items[CLIENTS]?.children ?? [])].map(clientLineHtml).join();
}

/** Draws the lines again and leaves the caret and what is selected alone unless their row was drawn anew. */
function redraw(): void {
  const caret = caretNow();
  linesShown = linesNow();
  render(null);
  if (caret && !caretNow()) focusCaret(caret);
}
