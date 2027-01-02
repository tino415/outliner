import { $, commitAndRender, doc, state, ui } from "./app";
import { pageAbove } from "./board";
import { itemCount, toast } from "./chrome";
import { ago } from "./clientRules";
import { escape, plainText, renderCode, renderNote, renderTextOf } from "./inline";
import { MIRROR, mirrorTargetOf } from "./mirrors";
import { Doc, Item, ItemId, ROOT, TRASH, withPrivateIds } from "./model";
import { zoomTo } from "./navigation";
import { codeShownFor } from "./noteEditor";
import { isSealed } from "./notes";
import { typeOf } from "./nodeTypes";
import { bulletMark, render } from "./render";
import { pathOf, searchTerms } from "./search";
import { markItem } from "./selection";
import { timeOf } from "./sync/clock";
import { keyNameIn } from "./sync/privacy";
import { Replica } from "./sync/replica";
import { heldReplica, isDeletionUnsent, mayTakeIdAgain, thisDevice } from "./syncing";
import { TrashEntry, Way, contentOf, goneSince, putBack, trashIn } from "./trash";

/*
 * The page of Trash (doc/adr/0140). Its rows are no items of the outline, so
 * they carry `data-entry`, and editing, selecting and dragging pass them by.
 */

const MOST_AT_ONCE = 100;
const DAY = 24 * 60 * 60 * 1000;
const DAYS_LEFT_SHOWN_FROM = 7;

const listed = new Set<ItemId>();
const unfolded = new Set<ItemId>();
let shownAtMost = MOST_AT_ONCE;

export function trashShown(): boolean {
  return state.zoom === TRASH;
}

export function bindTrash(): void {
  ui.listing.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target.closest("a")) return;
    const entry = target.closest<HTMLElement>(".trash-entry")?.dataset.entry;
    if (entry && target.closest(".trash-put-back")) askOrPutBack(entry);
    else if (entry && target.closest(".trash-foldable > .trash-row")) foldOrUnfold(entry);
    else if (target.closest(".trash-show-newer")) showWhatCameSince();
    else if (target.closest(".trash-show-older")) showOlder();
  });
  bindQuestion();
}

/** The list stays as it was when the page opened, less what came back since, so that no row moves under a finger. */
export function renderTrash(): void {
  const replica = heldReplica();
  if (!replica) {
    ui.listing.innerHTML = `<p class="trash-explain">The trash needs a sync server. Connect this device under ⋯ → Sync…</p>`;
    return;
  }
  const entries = trashIn(replica, doc(), Date.now());
  if (!ui.listing.querySelector(".trash")) startOverWith(entries);
  ui.listing.innerHTML = pageHtml(replica, entries);
}

function startOverWith(entries: TrashEntry[]): void {
  unfolded.clear();
  shownAtMost = MOST_AT_ONCE;
  listAll(entries);
}

/** With each entry what is in it, which becomes an entry of its own when the item above it is put back alone. */
function listAll(entries: TrashEntry[]): void {
  listed.clear();
  for (const id of entries.flatMap(({ ids }) => ids)) listed.add(id);
}

function showWhatCameSince(): void {
  listAll(entriesNow());
  render(null);
}

function showOlder(): void {
  shownAtMost += MOST_AT_ONCE;
  render(null);
}

function foldOrUnfold(id: ItemId): void {
  if (!unfolded.delete(id)) unfolded.add(id);
  render(null);
  ui.listing.querySelector<HTMLElement>(`[data-entry="${CSS.escape(id)}"] .trash-fold`)?.focus({ preventScroll: true });
}

function entriesNow(): TrashEntry[] {
  return trashIn(heldReplica()!, doc(), Date.now());
}

function entryNow(id: ItemId): TrashEntry | undefined {
  return entriesNow().find((entry) => entry.id === id);
}

// ---- the page ------------------------------------------------------------------------------

function pageHtml(replica: Replica, entries: TrashEntry[]): string {
  const known = entries.filter(({ id }) => listed.has(id));
  const found = known.filter((entry) => matchesSearch(replica, entry));
  return (
    `<div class="trash"><p class="trash-explain">${explanation()}</p>` +
    newerHtml(entries.length - known.length) +
    (found.length > 0 ? `<ul class="trash-entries">${found.slice(0, shownAtMost).map((entry) => entryHtml(replica, entry)).join("")}</ul>` : `<p class="trash-empty">${emptyText()}</p>`) +
    (found.length > shownAtMost ? `<button type="button" class="link-button trash-show-older">Show older</button>` : "") +
    `</div>`
  );
}

function isLimitedHere(): boolean {
  return thisDevice()?.reach !== undefined;
}

function explanation(): string {
  if (isLimitedHere()) return "What was deleted in the part this device reaches stays here for 30 days. Then it is erased.";
  return "What you delete stays here for 30 days. Then it is erased on the server and on every device.";
}

function newerHtml(count: number): string {
  if (count === 0) return "";
  return `<p class="trash-newer">${count} more ${count === 1 ? "was" : "were"} deleted since<button type="button" class="link-button trash-show-newer">Show</button></p>`;
}

function emptyText(): string {
  const query = state.query.trim();
  return query === "" ? "Nothing here." : `Nothing in the trash matches ${escape(query)}.`;
}

function matchesSearch(replica: Replica, entry: TrashEntry): boolean {
  const readFrom = `${titleIn(replica, entry.id)}\n${clientOf(replica, entry) ?? ""}`.toLowerCase();
  return searchTerms(state.query).every((term) => readFrom.includes(term));
}

// ---- a row ------------------------------------------------------------------------------------

function entryHtml(replica: Replica, entry: TrashEntry): string {
  const isFoldable = entry.ids.length > 1 || Boolean(replica[entry.id].note?.value);
  const isOpen = isFoldable && unfolded.has(entry.id);
  const mayPutBack = thisDevice()?.access !== "read";
  return (
    `<li class="trash-entry${isFoldable ? " trash-foldable" : ""}${isOpen ? " unfolded" : ""}" data-entry="${escape(entry.id)}"><div class="trash-row">` +
    (isFoldable ? `<button type="button" class="trash-fold" aria-expanded="${isOpen}" aria-label="What is in it"><svg viewBox="0 0 12 12"><path d="M4.5 3l3 3-3 3"/></svg></button>` : "") +
    `<span class="trash-mark">${markIn(replica, entry.id)}</span>` +
    `<div class="trash-what"><div class="trash-title">${isPrivateIn(replica, entry.id) ? "🔒 " : ""}${escape(titleIn(replica, entry.id))}</div>` +
    `<div class="trash-from">${pathHtml(replica, entry)}</div>` +
    `<div class="trash-when">${whenHtml(replica, entry)}</div></div>` +
    (mayPutBack ? `<button type="button" class="trash-put-back">Put back</button>` : "") +
    `</div>${isOpen ? insideHtml(contentOf(replica, entry), entry.id, replica) : ""}</li>`
  );
}

function markIn(replica: Replica, id: ItemId): string {
  return bulletMark(id, false, typeOf({ properties: { type: textIn(replica, id, "prop:type") } }));
}

function isPrivateIn(replica: Replica, id: ItemId): boolean {
  return keyNameIn((field) => replica[id]?.[field]?.value) !== null;
}

function titleIn(replica: Replica, id: ItemId): string {
  const mirrored = textIn(replica, id, `prop:${MIRROR}`).trim();
  return plainText(textIn(replica, mirrored || id, "text")) || "Untitled";
}

function textIn(replica: Replica, id: ItemId, field: "text" | `prop:${string}`): string {
  const value = replica[id]?.[field]?.value;
  return typeof value === "string" ? value : "";
}

const SOMETHING_ERASED = "…";

function pathHtml(replica: Replica, entry: TrashEntry): string {
  const gone = entry.goneAbove?.map((id) => titleIn(replica, id)) ?? [SOMETHING_ERASED];
  return [...pathTo(entry.place).map(escape), ...gone.map((title) => `<s>${escape(title)}</s>`)].join(" / ") || "Home";
}

function pathTo(place: ItemId): string[] {
  return place === ROOT ? [] : [...pathOf(doc(), place), doc().items[place].text || "Untitled"].map(plainText);
}

function whenHtml(replica: Replica, entry: TrashEntry): string {
  const client = clientOf(replica, entry);
  const daysLeft = Math.ceil((entry.erasedAt - Date.now()) / DAY);
  const parts = [
    `${ago(entry.deletedAt, Date.now())}${client === null ? "" : ` by <span class="trash-client">${escape(client)}</span>`}`,
    entry.ids.length > 1 ? itemCount(entry.ids.length) : "",
    daysLeft <= DAYS_LEFT_SHOWN_FROM ? `<b>${daysLeft} ${daysLeft === 1 ? "day" : "days"} left</b>` : "",
  ];
  return parts.filter(Boolean).map((part) => `<span>${part}</span>`).join(" · ");
}

/** A deletion the server has not noted yet is this device's own; inside an encrypted item it never notes one. */
function clientOf(replica: Replica, { id, deletedBy }: TrashEntry): string | null {
  const own = thisDevice();
  if (own && (deletedBy === own.id || (!id.includes("~") && isDeletionUnsent(id)))) return own.name;
  if (deletedBy === undefined) return null;
  if (isLimitedHere()) return "another client";
  return deletedBy === "shared" ? "The shared token" : plainText(textIn(replica, deletedBy, "text")) || "another client";
}

function insideHtml(content: Doc, id: ItemId, replica: Replica): string {
  const note = noteHtml(content.items[id]);
  return `<div class="trash-inside">${note && `<div class="trash-note">${note}</div>`}${childrenHtml(content, id, replica)}</div>`;
}

function noteHtml(item: Item): string {
  if (isSealed(item.note)) return "Encrypted";
  const code = codeShownFor(item);
  return code ? renderCode(code.code) : renderNote(item.note);
}

function childrenHtml(content: Doc, parent: ItemId, replica: Replica): string {
  const { children } = content.items[parent];
  return children.length === 0 ? "" : `<ul class="mirror-children">${children.map((child) => childHtml(content, child, replica)).join("")}</ul>`;
}

function childHtml(content: Doc, id: ItemId, replica: Replica): string {
  const item = content.items[id];
  const text = mirrorTargetOf(content, id) ? escape(titleIn(replica, id)) : renderTextOf(item);
  return (
    `<li class="mirror-child${item.completed ? " completed" : ""}">` +
    `<div class="mirror-row"><span class="mirror-bullet">${bulletMark(id, false, typeOf(item))}</span><div class="mirror-child-text">${text}</div></div>` +
    `${childrenHtml(content, id, replica)}</li>`
  );
}

// ---- putting back ------------------------------------------------------------------------------

function askOrPutBack(id: ItemId): void {
  const entry = entryNow(id);
  if (!entry) return render(null);
  if (entry.goneAbove?.length === 0) bringBack(entry, "nearest place");
  else askWhere(entry);
}

function bringBack(entry: TrashEntry, way: Way): void {
  const { doc: next, renamed } = withPrivateIds(putBack(doc(), heldReplica()!, entry, way), mayTakeIdAgain);
  if (commitAndRender(next, null, "let in")) sayItIsBack(renamed.get(entry.id) ?? entry.id);
}

function sayItIsBack(id: ItemId): void {
  const place = pathOf(doc(), id).map(plainText).join(" / ") || "Home";
  toast(`Put back in ${place}`, { label: "Open", run: () => showInItsPlace(id) });
}

function showInItsPlace(id: ItemId): void {
  if (!doc().items[id]) return;
  zoomTo(pageAbove(id));
  if (!markItem(id)) zoomTo(id);
}

// ---- the question for an item whose old place is gone ------------------------------------------

const question = () => $<HTMLDialogElement>("trash-dialog");
let asked: ItemId | null = null;

function bindQuestion(): void {
  question().addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target === question() || target.closest("[data-close-dialog]")) question().close();
  });
  $("trash-with-path").addEventListener("click", () => answer("with its path"));
  $("trash-nearest").addEventListener("click", () => answer("nearest place"));
}

function answer(way: Way): void {
  question().close();
  const entry = asked === null ? undefined : entryNow(asked);
  if (entry) bringBack(entry, way);
  else render(null);
}

function askWhere(entry: TrashEntry): void {
  const replica = heldReplica()!;
  const gone = entry.goneAbove?.map((id) => titleIn(replica, id)).join(" / ");
  const place = pathTo(entry.place).at(-1) ?? "Home";
  asked = entry.id;
  $("trash-gone").textContent = `${titleIn(replica, entry.id)} was in ${[...pathTo(entry.place), gone ?? SOMETHING_ERASED].join(" / ")}. ${whatHappenedAbove(replica, entry, gone)}`;
  $("trash-with-path").hidden = gone === undefined;
  const rest = entry.goneAbove?.length === 1 ? gone : "them";
  sayChoice("trash-with-path", `Put back with ${gone}`, `${gone} comes back in ${place}, and this in it. What else was in ${rest} stays in the trash.`);
  sayChoice("trash-nearest", `Put back in ${place}`, "The nearest place above that is still there.");
  question().showModal();
}

function whatHappenedAbove(replica: Replica, { goneAbove }: TrashEntry, gone: string | undefined): string {
  if (!goneAbove) return "The item it was in is erased.";
  return `${gone} was deleted ${ago(timeOf(goneSince(replica).get(goneAbove.at(-1)!)!), Date.now())}.`;
}

function sayChoice(id: string, title: string, explained: string): void {
  $(id).querySelector("b")!.textContent = title;
  $(id).querySelector("span")!.textContent = explained;
}
