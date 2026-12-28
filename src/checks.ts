import { Doc, Item, ItemId, ROOT, ancestors, appendChild, isKept, keptChildShape, setCollapsed, setText } from "./model";
import { propertyKey, splitPropertyLines } from "./notes";
import { formulaIn } from "./properties";
import { linksAsLabels, onlyReference } from "./references";
import { onlyAddress } from "./inline";
import { isMirror } from "./mirrors";
import { isLogbookItem } from "./logbook";
import { isSettingsItem } from "./insertLists";
import { readWrittenDate } from "./dates";
import { fixedValuesAt } from "./settingPlaces";
import { SETTING_ROWS } from "./settingsHelp";

/*
 * A `Checks:` child types the properties under its parent (doc/adr/0071):
 * one child per property, written `key: type`, with the allowed values of
 * `one of` as its children. The nearest `Checks:` up the tree decides a key.
 * A row written `children: link` speaks of the direct children of the parent
 * instead (doc/adr/0135).
 */

export const CHECKS_TITLE = "Checks:";

export type CheckType = { kind: "integer" | "date" | "time" | "text" } | { kind: "oneOf"; values: string[]; range?: string };

export interface Check {
  id: ItemId;
  key: string;
  unique: boolean;
  type: CheckType;
  /** The item whose `Checks:` holds it; null for a built-in check of a setting (doc/adr/0111). */
  ruled: ItemId | null;
}

const CHILDREN_KEY = "children";
export const CHILD_SHAPES: readonly string[] = ["link"];

const SIMPLE_TYPES = ["integer", "date", "time", "text"] as const;
const WORDS = [...SIMPLE_TYPES, "one of"];
const MOST_RANGE_VALUES = 1000;
const WRITTEN_CHECK = /^([\p{L}\p{N}_-]+):[ \t]*(.*)$/u;
const RANGE = /^one of (-?\d+)\.\.(-?\d+)$/;

export function isChecksItem(item: Item | undefined): boolean {
  return item?.text.trim().toLowerCase() === CHECKS_TITLE.toLowerCase();
}

const checksItems = new WeakMap<Doc, Map<ItemId, ItemId | undefined>>();

export function checksItemOf(doc: Doc, ruled: ItemId): ItemId | undefined {
  const known = checksItems.get(doc) ?? new Map<ItemId, ItemId | undefined>();
  checksItems.set(doc, known);
  if (!known.has(ruled)) known.set(ruled, doc.items[ruled]?.children.find((child) => isChecksItem(doc.items[child])));
  return known.get(ruled);
}

/** The item is a `Checks:` item or lies under one: what is written there is a check, not a value to check. */
export function inChecks(doc: Doc, id: ItemId): boolean {
  return [...ancestors(doc, id), id].some((each) => isChecksItem(doc.items[each]));
}

export function ensureChecks(doc: Doc, page: ItemId): { doc: Doc; id: ItemId } {
  const present = checksItemOf(doc, page);
  if (present) return { doc, id: present };
  const added = appendChild(doc, page, "");
  return { doc: setCollapsed(setText(added.doc, added.id, CHECKS_TITLE), added.id, true), id: added.id };
}

// ---- reading the checks ---------------------------------------------------------------------

interface ReadChecks {
  checks: Check[];
  childShape: string | null;
  problems: Map<ItemId, string>;
}

/** The checks of the item's keys: the nearest `Checks:` up the tree, then the built-in ones of the settings whose values are fixed. */
export function checksFor(doc: Doc, id: ItemId): Map<string, Check> {
  const found = new Map<string, Check>();
  if (inChecks(doc, id)) return found;
  for (const above of ancestors(doc, id).reverse()) {
    const checksId = checksItemOf(doc, above);
    if (!checksId) continue;
    for (const check of readChecks(doc, checksId).checks) if (!found.has(check.key)) found.set(check.key, check);
  }
  for (const key of FIXED_KEYS) {
    const values = found.has(key) ? null : fixedValuesAt(doc, id, key);
    if (values) found.set(key, { id: "", key, unique: false, type: { kind: "oneOf", values: values.map(({ value }) => value) }, ruled: null });
  }
  return found;
}

const FIXED_KEYS = [...new Set(SETTING_ROWS.filter((row) => row.fixed).map((row) => row.key))];

/** What is wrong with each row under a `Checks:` item; a row with a problem checks nothing. */
export function problemsInChecks(doc: Doc, checksId: ItemId): Map<ItemId, string> {
  return readChecks(doc, checksId).problems;
}

/** What is wrong with this row if it is a check, or a value listed under one; an empty string when nothing is. */
export function problemInCheckRow(doc: Doc, id: ItemId): string {
  const checks = checksAbove(doc, id);
  return checks ? (problemsInChecks(doc, checks).get(id) ?? "") : "";
}

export function isCheckRow(doc: Doc, id: ItemId): boolean {
  return checksAbove(doc, id) !== null;
}

function checksAbove(doc: Doc, id: ItemId): ItemId | null {
  const parent = doc.items[id]?.parent;
  const grandparent = parent ? doc.items[parent].parent : null;
  if (parent && isChecksItem(doc.items[parent])) return parent;
  if (grandparent && isChecksItem(doc.items[grandparent])) return grandparent;
  return null;
}

const readings = new WeakMap<Doc, Map<ItemId, ReadChecks>>();

/** A doc never changes, so what was read from it once is read again for free while rendering. */
function readChecks(doc: Doc, checksId: ItemId): ReadChecks {
  const known = readings.get(doc) ?? new Map<ItemId, ReadChecks>();
  readings.set(doc, known);
  const cached = known.get(checksId);
  if (cached) return cached;
  const read = readChecksAnew(doc, checksId);
  known.set(checksId, read);
  return read;
}

function readChecksAnew(doc: Doc, checksId: ItemId): ReadChecks {
  const ruled = doc.items[checksId].parent!;
  const checks: Check[] = [];
  let childShape: string | null = null;
  const problems = new Map<ItemId, string>();
  for (const id of doc.items[checksId].children) {
    const read = readCheck(doc, id, ruled);
    if ("problem" in read) problems.set(id, read.problem);
    else if ("childShape" in read && childShape === null) childShape = read.childShape;
    else if ("check" in read && !checks.some((each) => each.key === read.check.key)) checks.push(read.check);
    else problems.set(id, `${"check" in read ? read.check.key : CHILDREN_KEY} is already checked above`);
    for (const [valueId, problem] of valueProblems(doc, id)) problems.set(valueId, problem);
  }
  return { checks, childShape, problems };
}

function readCheck(doc: Doc, id: ItemId, ruled: ItemId): { check: Check } | { childShape: string } | { problem: string } {
  const written = WRITTEN_CHECK.exec(doc.items[id].text.trim());
  const key = written && propertyKey(written[1]);
  if (!written || !key) return { problem: "Write a check as key: type, for instance effort: one of" };
  const unique = /^unique\s/i.test(written[2]);
  const asked = written[2].replace(/^unique\s+/i, "").trim().replace(/\s+/g, " ");
  if (key === CHILDREN_KEY) return readChildShape(doc, id, unique, asked);
  const type = typeOf(doc, id, asked);
  if ("problem" in type) return type;
  return { check: { id, key, unique, type: type.type, ruled } };
}

function readChildShape(doc: Doc, id: ItemId, unique: boolean, written: string): { childShape: string } | { problem: string } {
  if (unique) return { problem: "A shape takes no unique" };
  const childShape = CHILD_SHAPES.find((shape) => shape === written.toLowerCase());
  if (!childShape) return { problem: `Unknown shape ${written}; use ${CHILD_SHAPES.join(", ")}` };
  return doc.items[id].children.length > 0 ? { problem: `A shape takes no values; remove what is under ${CHILDREN_KEY}` } : { childShape };
}

function typeOf(doc: Doc, id: ItemId, written: string): { type: CheckType } | { problem: string } {
  const lower = written.toLowerCase();
  const children = doc.items[id].children;
  const simple = SIMPLE_TYPES.find((type) => type === lower);
  if (simple) return children.length > 0 ? { problem: `Only one of takes values; remove what is under ${written}` } : { type: { kind: simple } };
  const range = RANGE.exec(lower);
  if (range) return rangeOf(Number(range[1]), Number(range[2]), children.length);
  if (lower !== "one of") return { problem: `Unknown type ${written}; use ${WORDS.join(", ")}, each with unique in front` };
  const values = children.map((child) => doc.items[child].text.trim()).filter(Boolean);
  return values.length > 0 ? { type: { kind: "oneOf", values } } : { problem: "List the values of one of as children" };
}

function rangeOf(from: number, to: number, children: number): { type: CheckType } | { problem: string } {
  if (children > 0) return { problem: "A range lists no values; remove its children" };
  if (to < from || to - from >= MOST_RANGE_VALUES) return { problem: `A range runs up to ${MOST_RANGE_VALUES} integers, low to high` };
  const values = Array.from({ length: to - from + 1 }, (_, index) => String(from + index));
  return { type: { kind: "oneOf", values, range: `${from}..${to}` } };
}

function valueProblems(doc: Doc, checkId: ItemId): [ItemId, string][] {
  const seen = new Set<string>();
  return doc.items[checkId].children.flatMap((child) => {
    const value = doc.items[child].text.trim().toLowerCase();
    if (!value) return [];
    if (seen.has(value)) return [[child, `${doc.items[child].text.trim()} is listed twice`] as [ItemId, string]];
    seen.add(value);
    return [];
  });
}

// ---- checking a value ---------------------------------------------------------------------

/** Why `value` may not be the `key` of the item, or null when it may. */
export function problemWith(doc: Doc, id: ItemId, key: string, value: string): string | null {
  return problemAgainst(doc, id, checksFor(doc, id).get(key.toLowerCase()), value);
}

function problemAgainst(doc: Doc, id: ItemId, check: Check | undefined, value: string): string | null {
  const written = value.trim();
  if (!check || written === "" || formulaIn(written) !== null) return null;
  const shape = shapeProblem(check, written);
  if (shape) return check.ruled === null ? shape : `${shape} (checked under "${doc.items[check.ruled].text}")`;
  const other = check.unique && check.ruled !== null ? holderOf(doc, check, check.ruled, id, written) : null;
  return other ? `${check.key} ${written} is already on "${doc.items[other].text}" (unique under "${doc.items[check.ruled!].text}")` : null;
}

export function describeCheck(doc: Doc, { type, unique, ruled }: Check): string {
  const plain = { integer: "an integer", date: "a date", time: "a time like 9:30", text: "any text" };
  const what = type.kind === "oneOf" ? `one of ${type.range ?? type.values.join(", ")}` : plain[type.kind];
  const where = ruled === null ? "" : ` (checked under "${doc.items[ruled].text}")`;
  return `${unique ? "Unique, " : ""}${what}${where}`;
}

function shapeProblem({ key, type }: Check, value: string): string | null {
  switch (type.kind) {
    case "integer":
      return /^-?\d+$/.test(value) ? null : `${key} must be an integer`;
    case "time":
      return /^\d{1,2}:[0-5]\d$/.test(value) && Number(value.split(":")[0]) < 24 ? null : `${key} must be a time like 9:30`;
    case "date":
      return readWrittenDate(value) ? null : `${key} must be a date like 2026-11-19`;
    case "text":
      return null;
    case "oneOf":
      return type.values.some((allowed) => allowed.toLowerCase() === value.toLowerCase()) ? null : `${key} must be one of ${type.range ?? type.values.join(", ")}`;
  }
}

function holderOf(doc: Doc, check: Check, ruled: ItemId, except: ItemId, value: string): ItemId | null {
  const wanted = value.toLowerCase();
  const search = (parent: ItemId): ItemId | null => {
    for (const id of doc.items[parent].children) {
      if (isChecksItem(doc.items[id])) continue;
      if (id !== except && doc.items[id].properties[check.key]?.trim().toLowerCase() === wanted) return id;
      const inside = search(id);
      if (inside) return inside;
    }
    return null;
  };
  return search(ruled);
}

/** The properties of the item that break their check, by key. */
export function problemsOfItem(doc: Doc, id: ItemId): Map<string, string> {
  const problems = new Map<string, string>();
  const written = Object.entries(doc.items[id].properties);
  if (written.length === 0) return problems;
  const checks = checksFor(doc, id);
  for (const [key, value] of written) {
    const problem = problemAgainst(doc, id, checks.get(key.toLowerCase()), value);
    if (problem) problems.set(key, problem);
  }
  return problems;
}

/** The `:key: value` lines of a note that its checks refuse, as messages. */
export function refusedInNote(doc: Doc, id: ItemId): string[] {
  const { properties } = splitPropertyLines(doc.items[id].note);
  return [...properties].flatMap(([key, value]) => problemWith(doc, id, key, value) ?? []);
}

// ---- checking the shape of children ----------------------------------------------------------

/** The shape asked of the direct children of `parent`: its own `children:` row, else the built-in one of a kept item. What the app writes under a Logbook: or a _settings is asked nothing. */
export function childShapeOf(doc: Doc, parent: ItemId): string | null {
  if (isLogbookItem(doc.items[parent]) || isSettingsItem(doc.items[parent])) return null;
  const checksId = checksItemOf(doc, parent);
  return (checksId && readChecks(doc, checksId).childShape) || keptChildShape(parent);
}

function isUnderAShape(doc: Doc, id: ItemId): boolean {
  const parent = doc.items[id]?.parent;
  return Boolean(parent) && childShapeOf(doc, parent!) !== null;
}

/** Whether an edit of the item can turn a row red or right: it is asked for a shape, or holds the row that asks. */
export function bearsOnAShape(doc: Doc, id: ItemId): boolean {
  return isUnderAShape(doc, id) || Boolean(doc.items[id]?.children.some((child) => speaksOfChildren(WRITTEN_CHECK.exec(doc.items[child].text.trim())?.[1] ?? "")));
}

/** Why the item breaks the shape its parent asks of its children; "" when it does not. */
export function problemWithShape(doc: Doc, id: ItemId): string {
  return breaksItsShape(doc, id) ? takesOnlyLinks(doc, doc.items[id].parent!) : "";
}

function breaksItsShape(doc: Doc, id: ItemId): boolean {
  return isUnderAShape(doc, id) && !fitsAShape(doc, id);
}

function takesOnlyLinks(doc: Doc, parent: ItemId): string {
  const title = linksAsLabels(doc, doc.items[parent].text).trim() || (parent === ROOT ? "Home" : "Untitled");
  return `${title} takes only links, each one link to an item or one web address`;
}

/** Why the step puts a wrong item under a parent or turns a right child wrong, or null. A parent the step brings, as an import or a copy does, comes with its children as they are. */
export function shapeRefusalOfStep(before: Doc, after: Doc): string | null {
  for (const item of Object.values(after.items)) {
    if (item === before.items[item.id] || !item.parent || !before.items[item.parent]) continue;
    if (breaksItsShape(after, item.id) && !wasThereAndWrong(before, after, item)) return takesOnlyLinks(before, item.parent);
  }
  return null;
}

/** By its id, or by its title once its row is gone: a private item made public renames its children, and a join keeps the row above. */
function wasThereAndWrong(before: Doc, after: Doc, { id, parent, text }: Item): boolean {
  const same = (child: ItemId) => child === id || (after.items[child]?.parent !== parent && before.items[child].text === text);
  return before.items[parent!].children.some((child) => same(child) && !fitsAShape(before, child));
}

/** Every shape is a link today. What the app itself keeps under a page is never asked. */
function fitsAShape(doc: Doc, id: ItemId): boolean {
  const item = doc.items[id];
  if (isKept(id) || isChecksItem(item) || isLogbookItem(item) || isSettingsItem(item)) return true;
  return !isMirror(doc, id) && (item.text.trim() === "" || isOneLink(item.text));
}

function isOneLink(title: string): boolean {
  return onlyReference(title) !== null || onlyAddress(title) !== null;
}

// ---- writing a check ---------------------------------------------------------------------

/** The words offered after `key: ` while a check is written. */
export function typeWordsOffered(key: string): string[] {
  if (speaksOfChildren(key)) return [...CHILD_SHAPES];
  return [...WORDS, ...WORDS.map((word) => `unique ${word}`)];
}

export function keysOffered(inUse: string[]): string[] {
  return [...inUse.filter((key) => !speaksOfChildren(key)), CHILDREN_KEY];
}

function speaksOfChildren(key: string): boolean {
  return key.toLowerCase() === CHILDREN_KEY;
}

/** What follows `key: ` so far starts some valid type: typing anything else is refused. */
export function startsAValidType(key: string, rest: string): boolean {
  const lower = rest.toLowerCase();
  if (typeWordsOffered(key).some((word) => word.startsWith(lower))) return true;
  return !speaksOfChildren(key) && /^(?:unique )?one of (?:-?\d*(?:\.{1,2}-?\d*)?)$/.test(lower);
}

/** The key being checked on one row of a `Checks:` item, and where its type begins in the text. */
export function typePartOf(text: string): { key: string; typeStart: number } | null {
  const written = /^([\p{L}\p{N}_-]+):( ?)/u.exec(text);
  return written ? { key: written[1], typeStart: written[0].length } : null;
}
