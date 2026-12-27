import { Doc, Item, ItemId, buildDoc, childrenInOrder, liftTags } from "../src/model";
import { liftFencedNotes } from "../src/codeNodes";
import { isSealed, propertyKey, sealedKeyOf } from "../src/notes";
import { isFileItem } from "../src/nodeTypes";
import { pathOf } from "../src/search";
import { fileOf } from "../src/fileItems";
import { Cell } from "../src/properties";

/** The bytes of each file the server holds, or null when it was not asked or did not answer. */
export type Sizes = Map<ItemId, number> | null;
export const NOT_ASKED: Sizes = null;

export interface Tree {
  id: ItemId;
  text: string;
  path: string[];
  note?: string;
  completed?: boolean;
  properties?: Record<string, string>;
  size?: number;
  columns?: Record<string, string>;
  children: Tree[];
}

export function tree(doc: Doc, id: ItemId, sizes: Sizes, depth = Infinity, cells?: Map<ItemId, Map<string, Cell>>): Tree {
  const item = doc.items[id];
  const properties = Object.entries(item.properties);
  const row = cells?.get(id);
  return {
    id,
    text: item.text,
    path: pathOf(doc, id),
    ...(isSealed(item.note) ? { private: sealedKeyOf(item.note) } : item.note ? { note: item.note } : {}),
    ...(item.completed ? { completed: true } : {}),
    ...(properties.length > 0 ? { properties: Object.fromEntries(properties) } : {}),
    ...sizeField(doc, id, sizes),
    ...(row && row.size > 0 ? { columns: Object.fromEntries([...row].map(([key, cell]) => [key, cell.text])) } : {}),
    children: depth > 0 ? childrenInOrder(doc, id).map((child) => tree(doc, child, sizes, depth - 1, cells)) : [],
  };
}

export function sizeField(doc: Doc, id: ItemId, sizes: Sizes): { size?: number } {
  const size = sizeOf(doc, id, sizes);
  return size === undefined ? {} : { size };
}

export function sizeOf(doc: Doc, id: ItemId, sizes: Sizes): number | undefined {
  return fileOf(doc.items[id]) ? sizes?.get(id) : undefined;
}

export function treesFromJson(text: string): Doc {
  const parsed = parsedJson(text);
  const trees: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
  if (trees.length === 0) throw new Error("stdin holds an empty list; nothing to add");
  const doc = buildDoc((root, append) => trees.forEach((given, i) => appendTree(root, append, given, `[${i}]`)));
  return liftFencedNotes(liftTags(doc));
}

const WRITTEN_FIELDS = ["text", "note", "completed", "properties", "children"];
const SHOWN_ONLY_FIELDS = ["id", "path", "size", "columns"];

type Append = (parent: Item, text: string) => Item;

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`stdin starts with { or [ but is not JSON: ${(error as Error).message}; a text subtree starts its lines with "- "`);
  }
}

function appendTree(parent: Item, append: Append, given: unknown, at: string): void {
  const fields = writtenFields(given, at);
  const created = append(parent, fields.text);
  created.note = fields.note;
  created.completed = fields.completed;
  created.properties = fields.properties;
  if (isFileItem(created) && fields.id) created.fileFrom = { item: fields.id };
  fields.children.forEach((child, i) => appendTree(created, append, child, `${at}.children[${i}]`));
}

function writtenFields(given: unknown, at: string) {
  if (!isRecord(given)) throw new Error(`an item is an object with text and children (at ${at})`);
  if ("private" in given) throw new Error(`${isString(given.text) ? `"${given.text}"` : "an item"} is private: its sealed note cannot be copied (at ${at})`);
  const unknown = Object.keys(given).find((key) => !WRITTEN_FIELDS.includes(key) && !SHOWN_ONLY_FIELDS.includes(key));
  if (unknown !== undefined) {
    throw new Error(`"${unknown}" is not a field add can write (at ${at}); it writes ${WRITTEN_FIELDS.slice(0, -1).join(", ")} and ${WRITTEN_FIELDS.at(-1)}`);
  }
  return {
    id: isString(given.id) ? given.id : "",
    text: checked(given, "text", "", isString, "a string", at),
    note: checked(given, "note", "", isString, "a string", at),
    completed: checked(given, "completed", false, isBoolean, "true or false", at),
    properties: keyedInLowerCase(checked(given, "properties", {}, isStringRecord, "an object of string values", at), at),
    children: checked<unknown[]>(given, "children", [], isList, "a list of items", at),
  };
}

function keyedInLowerCase(properties: Record<string, string>, at: string): Record<string, string> {
  return Object.fromEntries(
    Object.entries(properties).map(([written, value]) => {
      const key = propertyKey(written);
      if (key === null) throw new Error(`property "${written}" is not a key: a key is up to 64 letters, digits, - or _ (at ${at})`);
      return [key, value];
    }),
  );
}

function checked<T>(given: Record<string, unknown>, field: string, absent: T, fits: (value: unknown) => value is T, expected: string, at: string): T {
  const value = given[field];
  if (value === undefined) return absent;
  if (!fits(value)) throw new Error(`"${field}" must be ${expected} (at ${at})`);
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every(isString);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

function isList(value: unknown): value is unknown[] {
  return Array.isArray(value);
}
