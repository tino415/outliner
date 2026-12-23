import { Doc, Item, ItemId, ROOT, ViewFilter, ancestors, isHelpItem, isHelpLine, isSettingLine, isShown, shownChildren, titleWithTags } from "./model";
import { dateFilter } from "./dates";
import { itemNamedBy } from "./itemLink";

export interface Candidate {
  id: ItemId;
  text: string;
  path: string[];
}

/**
 * Items anywhere in the outline matching the query, best first: text starting
 * with the query, then shallower items, then reading order. Matching means
 * containing every term, or for a path query (see `pathTier`) matching the
 * item's ancestors too.
 */
export function findItems(doc: Doc, query: string, limit: number, exclude: (id: ItemId) => boolean = () => false): Candidate[] {
  const terms = searchTerms(query);
  const path = isPathQuery(query) ? pathTier(query) : null;
  const quality = matchQuality(path ? path.ownPart : query);
  const leftOut = isPathQuery(query) && /^\s*\/?\s*help\s*\//i.test(query) ? exclude : (id: ItemId) => isHelpLine(id) || exclude(id);
  const found: { id: ItemId; score: number }[] = [];
  const above: string[] = [];
  let order = 0;
  const walk = (id: ItemId, depth: number) => {
    for (const child of doc.items[id].children) {
      order += 1;
      if (leftOut(child)) continue;
      const text = doc.items[child].text;
      const lower = text.trim().toLowerCase();
      const tier = lower ? path?.tierOf(lower, above) ?? literalTier(lower, terms) : null;
      if (tier !== null) found.push({ id: child, score: tier * PATH_TIER + quality(lower) + depth * 100 + order / 1e6 });
      above.push(lower);
      walk(child, depth + 1);
      above.pop();
    }
  };
  walk(ROOT, 0);
  return found
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map(({ id }) => ({ id, text: doc.items[id].text, path: pathOf(doc, id) }));
}

const PATH_TIER = 1e6;
const STRICT = 0;
const LOOSE = 1;
const LITERAL = 2;

function literalTier(lower: string, terms: string[]): number | null {
  return terms.every((term) => lower.includes(term)) ? LITERAL : null;
}

/**
 * A slash separates levels. Strict: the parts are a substring of the path,
 * so the first ends an ancestor's title, middle ones equal whole titles and
 * the last starts the item's own. Loose: the parts appear in titles top to
 * bottom, levels may be skipped. A leading or trailing slash is strict only.
 */
function pathTier(query: string): { ownPart: string; tierOf: (lower: string, above: string[]) => number | null } {
  const parts = query.toLowerCase().split("/").map((part) => part.trim());
  const anchored = parts[0] === "" || parts[parts.length - 1] === "";
  const strictParts = parts.length > 1 && parts[0] === "" ? parts.slice(1) : parts;
  const looseTerms = parts.map(searchTerms);
  const tierOf = (lower: string, above: string[]) => {
    if (isStrictPath(strictParts, lower, above)) return STRICT;
    if (!anchored && isLoosePath(looseTerms, lower, above)) return LOOSE;
    return null;
  };
  return { ownPart: parts[parts.length - 1], tierOf };
}

export function isPathQuery(query: string): boolean {
  return query.includes("/") && query.split("/").some((part) => part.trim());
}

function isStrictPath(parts: string[], lower: string, above: string[]): boolean {
  const last = parts[parts.length - 1];
  const parents = parts.slice(0, -1);
  if (!lower.startsWith(last) || above.length < parents.length) return false;
  const nearest = above.slice(above.length - parents.length);
  return parents.every((part, i) => (i === 0 ? nearest[i].endsWith(part) : nearest[i] === part));
}

function isLoosePath(parts: string[][], lower: string, above: string[]): boolean {
  const containsAll = (terms: string[], title: string) => terms.every((term) => title.includes(term));
  if (!containsAll(parts[parts.length - 1], lower)) return false;
  let next = 0;
  for (const title of above) {
    if (next < parts.length - 1 && containsAll(parts[next], title)) next += 1;
  }
  return next === parts.length - 1;
}

/** Text starting with the query ranks first, then text where every term starts a word, then the rest. */
function matchQuality(query: string): (text: string) => number {
  const needle = query.trim().toLowerCase();
  const wordStarts = searchTerms(needle).map(
    (term) => new RegExp(`(^|[^\\p{L}\\p{N}])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u"),
  );
  return (text) => {
    if (!needle || text.startsWith(needle)) return 0;
    return wordStarts.every((pattern) => pattern.test(text)) ? 1000 : 2000;
  };
}

export function pathOf(doc: Doc, id: ItemId): string[] {
  return ancestors(doc, id)
    .filter((ancestor) => ancestor !== ROOT)
    .map((ancestor) => doc.items[ancestor].text || "Untitled");
}

export interface SearchResult {
  matches: Set<ItemId>;
  shown: Set<ItemId>;
  terms: string[];
  /** An item the query names by its id that this page does not show. */
  elsewhere: ItemId | null;
}

export function searchTerms(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

export function namesThePage(doc: Doc, top: ItemId, query: string): boolean {
  return itemNamedBy(doc, query) === top;
}

/**
 * Items under `top` whose text or note contains every term and that pass
 * every date word (`due:today`, `is:overdue`), plus their ancestors so each
 * match is seen in context.
 */
export function search(doc: Doc, top: ItemId, query: string, filter: ViewFilter): SearchResult {
  const named = itemNamedBy(doc, query);
  if (named && named !== top) return searchForNamed(doc, top, named, filter);
  const { terms, passes, settingsOnly } = readQuery(query);
  const readsHelp = settingsOnly || isHelpItem(top);
  const matches = new Set<ItemId>();
  const shown = new Set<ItemId>();

  const walk = (id: ItemId): boolean => {
    let anyBelow = false;
    for (const child of doc.items[id].children) {
      if (!isShown(doc, child, filter) || (isHelpLine(child) && !readsHelp)) continue;
      const item = doc.items[child];
      const haystack = `${titleWithTags(item)}\n${item.note}`.toLowerCase();
      const isMatch = terms.every((term) => haystack.includes(term)) && passes(item) && (!settingsOnly || isSettingLine(child));
      if (isMatch) matches.add(child);
      if (walk(child) || isMatch) {
        shown.add(child);
        anyBelow = true;
      }
    }
    return anyBelow;
  };
  walk(top);
  return { matches, shown, terms, elsewhere: null };
}

function searchForNamed(doc: Doc, top: ItemId, named: ItemId, filter: ViewFilter): SearchResult {
  const above = ancestors(doc, named);
  const belowTop = above.slice(above.indexOf(top) + 1);
  const onThisPage = above.includes(top) && [...belowTop, named].every((id) => isShown(doc, id, filter));
  if (!onThisPage) return { matches: new Set(), shown: new Set(), terms: [], elsewhere: named };
  const shown = new Set([...belowTop, named, ...unfoldedBelow(doc, named, filter)]);
  return { matches: new Set([named]), shown, terms: [], elsewhere: null };
}

function unfoldedBelow(doc: Doc, id: ItemId, filter: ViewFilter): ItemId[] {
  return shownChildren(doc, id, filter).flatMap((child) => [child, ...(doc.items[child].collapsed ? [] : unfoldedBelow(doc, child, filter))]);
}

const LISTS_SETTINGS = "is:setting";

function readQuery(query: string): { terms: string[]; passes: (item: Item) => boolean; settingsOnly: boolean } {
  const words = query.split(/\s+/).filter(Boolean);
  const settingsOnly = words.some((word) => word.toLowerCase() === LISTS_SETTINGS);
  const searched = words.filter((word) => word.toLowerCase() !== LISTS_SETTINGS);
  const filters = searched.map((word) => dateFilter(word));
  const terms = searched.filter((_, index) => !filters[index]).map((word) => word.toLowerCase());
  const dateFilters = filters.filter((each) => each !== null);
  return { terms, passes: (item) => dateFilters.every((passes) => passes(item)), settingsOnly };
}
