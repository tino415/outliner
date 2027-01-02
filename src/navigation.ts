import { ItemId, ROOT, SiblingStep, ancestors, nearestShownSibling, shownSiblingsAndItself } from "./model";
import { Candidate, SearchResult, findItems, isPathQuery, namesThePage, pathOf, search } from "./search";
import { openPalette } from "./palette";
import { itemNamedBy } from "./itemLink";
import { plainText } from "./inline";
import { Command, shortcutFor } from "./keys";
import { Bookmark, bookmarksIn } from "./bookmarks";
import { goTo } from "./bookmarking";
import { Focus, doc, filter, isUnder, state, ui } from "./app";
import { render, replayAnimation } from "./render";
import { toast } from "./chrome";
import { trashShown } from "./trashView";
import { caretBecomesMark, markFirstItemUnderAPointer } from "./selection";

export function zoomFromHash(): ItemId {
  const id = linkedId();
  return id && doc().items[id] ? id : ROOT;
}

function linkedId(): string {
  try {
    return decodeURIComponent(location.hash.replace(/^#\/?/, ""));
  } catch {
    return "";
  }
}

/** A link to an item this device has not received stays in the address until the first sync answer; after it, the item is not coming. */
export function leaveLinkToMissingItem(): void {
  if (!linkedId() || zoomFromHash() !== ROOT || doc().items[linkedId()]) return;
  zoomTo(ROOT);
  toast("That item isn't here");
}

let hashShownAhead: string | null = null;

export function zoomTo(id: ItemId, focus: Focus | null = null): void {
  const hash = id === ROOT ? "#/" : `#/${encodeURIComponent(id)}`;
  if (location.hash !== hash && !(id === ROOT && location.hash === "")) {
    hashShownAhead = hash;
    location.hash = hash;
  }
  showZoom(focus);
}

export function siblingsOfPage(): ItemId[] {
  return shownSiblingsAndItself(doc(), state.zoom, filter());
}

export function siblingPage(step: SiblingStep): ItemId | null {
  return nearestShownSibling(doc(), state.zoom, step, filter());
}

export function zoomToSibling(step: SiblingStep): void {
  const sibling = siblingPage(step);
  if (!sibling) return;
  (document.activeElement as HTMLElement | null)?.blur();
  zoomTo(sibling);
}

export function showZoomOfNewHash(): void {
  const shownAhead = location.hash === hashShownAhead;
  hashShownAhead = null;
  if (!shownAhead) showZoom(null);
}

function showZoom(focus: Focus | null): void {
  const changed = state.zoom !== zoomFromHash();
  state.zoom = zoomFromHash();
  if (changed && state.query) changeQuery("");
  if (changed && state.zoom !== ROOT) state.recent = [state.zoom, ...state.recent.filter((id) => id !== state.zoom)].slice(0, 8);
  render(focus);
  if (changed) {
    replayAnimation(ui.tree, "entering");
    if (!focus) markFirstItemAndStayAtTheTop();
    else if (focus.id === state.zoom && caretBecomesMark()) startAtTheTop();
  }
}

/** Marking scrolls to the first item, which a long note puts below the window. */
export function markFirstItemAndStayAtTheTop(): void {
  markFirstItemUnderAPointer();
  startAtTheTop();
}

function startAtTheTop(): void {
  window.scrollTo({ top: 0 });
}

export function setQuery(query: string): void {
  changeQuery(query);
  render(null);
}

function changeQuery(query: string): void {
  state.query = query;
  if (ui.search.value !== query) ui.search.value = query;
  state.keptInResults.clear();
}

/**
 * Search results, plus every item edited while this query is active, so that
 * an item does not vanish under the caret because it stopped matching. None
 * on Trash, which narrows its own list, or while the query names the page
 * itself, and no edited item while it names one elsewhere.
 */
export function searchResults(focus: Focus | null): SearchResult | null {
  if (trashShown() || !state.query.trim() || namesThePage(doc(), state.zoom, state.query)) return null;
  const results = search(doc(), state.zoom, state.query, filter());
  if (results.elsewhere) return results;
  if (focus && focus.id !== state.zoom) state.keptInResults.add(focus.id);
  for (const id of state.keptInResults) {
    if (!doc().items[id] || !isUnder(id, state.zoom)) continue;
    for (const shown of [id, ...ancestors(doc(), id)]) if (shown !== state.zoom && isUnder(shown, state.zoom)) results.shown.add(shown);
  }
  return results;
}

type JumpOption = { item: Candidate; text: string; path: string[] } | { command: Command; text: string; path: string[]; shortcut: string };

export type SearchMode = "All" | "Items" | "Commands";

/** One search for items and commands, as GitHub's Ctrl-K: Tab narrows it to items or commands; ">" still means commands. */
export function searchEverything(commands: Command[], mode: SearchMode = "All"): void {
  openPalette<JumpOption>({
    placeholder: "Search items and commands",
    hint: "Tab: All · Items · Commands · ↑ ↓ or Ctrl N / P to choose · Enter to open",
    modes: ["All", "Items", "Commands"],
    mode,
    candidates: (query, chosen) => {
      if (query.startsWith(">")) return matchingCommands(commands, query.slice(1));
      if (chosen === "Items") return matchingItems(query);
      if (chosen === "Commands") return matchingCommands(commands, query);
      const items = matchingItems(query);
      const found = matchingCommands(commands, query);
      if (!query.trim() || isPathQuery(query) || items.some((option) => startsWithQuery(option.text, query))) return [...items, ...found];
      const strong = found.filter((option) => "command" in option && namesIt(option.command, query) && !DESTROYS.test(option.command.label)).slice(0, 3);
      return [...strong, ...items, ...found.filter((option) => !strong.includes(option))];
    },
    choose: (option) => ("command" in option ? option.command.run() : zoomTo(option.item.id)),
  });
}

function matchingItems(query: string): JumpOption[] {
  const asOption = (item: Candidate): JumpOption => ({ item, text: item.text, path: item.path });
  const named = itemNamedBy(doc(), query);
  if (named) return [asOption(candidateOf(named)), ...findItems(doc(), query, 40, (id) => id === named).map(asOption)];
  if (query.trim()) return findItems(doc(), query, 40).map(asOption);
  const bookmarks = bookmarksIn(doc());
  const bookmarked = bookmarks.map(bookmarkOption);
  const shownAsBookmark = new Set(bookmarks.flatMap((bookmark) => ("zoom" in bookmark.destination ? [bookmark.destination.zoom] : [])));
  const recentIds = state.recent.filter((id) => doc().items[id] && !shownAsBookmark.has(id));
  const recent = recentIds.map(candidateOf);
  const seen = new Set([...state.recent, ...shownAsBookmark]);
  const firstOfEach = bookmarked.filter((option, i) => bookmarked.findIndex((other) => other.text === option.text && other.path.join() === option.path.join()) === i);
  return [...firstOfEach, ...[...recent, ...findItems(doc(), "", 30, (id) => seen.has(id))].map(asOption)];
}

function candidateOf(id: ItemId): Candidate {
  return { id, text: doc().items[id].text, path: pathOf(doc(), id) };
}

function bookmarkOption(bookmark: Bookmark): JumpOption {
  const shortcut = bookmark.digit === null ? "" : shortcutFor(`Open bookmark ${bookmark.digit}`);
  const { destination } = bookmark;
  const label = "zoom" in destination ? doc().items[destination.zoom].text : doc().items[bookmark.child].text;
  const path = "zoom" in destination ? pathOf(doc(), destination.zoom) : [];
  return { command: { label, shortcut, run: () => goTo(destination) }, text: label, path, shortcut };
}

function matchingCommands(commands: Command[], query: string): JumpOption[] {
  const terms = words(query);
  return commands
    .filter((command) => terms.every((term) => command.label.toLowerCase().includes(term)))
    .map((command) => ({ command, text: command.label, path: [], detail: command.detail, shortcut: command.shortcut }));
}

/** Commands Enter must never reach by surprise: they stay below the items, whatever was typed. */
const DESTROYS = /\b(delete|clear|remove)\b/i;

/** An item named by what was typed is what Enter opens, never a command of that name: "delete" must not delete. */
function startsWithQuery(text: string, query: string): boolean {
  return plainText(text).toLowerCase().startsWith(query.trim().toLowerCase());
}

/** Every word typed starts a word of the command's name: "board" names "Show this page as a board". */
function namesIt(command: Command, query: string): boolean {
  const named = words(command.label);
  return words(query).every((term) => named.some((word) => word.startsWith(term)));
}

function words(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

