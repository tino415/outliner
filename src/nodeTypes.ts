import type { Item } from "./model";

/*
 * Node types (doc/adr/0101): the property `type` names an item's type, and the
 * type's fields are properties of their own. A type this build does not know
 * leaves the item a plain row whose properties show as chips.
 */

export interface TypedLine {
  text: string;
  properties: Record<string, string>;
}

export interface NodeType {
  name: string;
  rowClass: string;
  bulletHtml: string;
  /** Properties the row draws itself, under the text, instead of as chips. */
  ownKeys: readonly string[];
  readLine(line: string): TypedLine | null;
  writeLine(title: string, item: Item): string;
}

const SOURCE_SEPARATOR = " — ";
const ESCAPED_SEPARATOR = " \\— ";

const quote: NodeType = {
  name: "quote",
  rowClass: "quote",
  bulletHtml: `<span class="quote-mark">“</span>`,
  ownKeys: ["source"],
  readLine(line): TypedLine | null {
    const words = line === ">" ? "" : /^> (.*)$/.exec(line)?.[1];
    if (words === undefined) return null;
    const at = words.lastIndexOf(SOURCE_SEPARATOR);
    if (at === -1) return { text: unescaped(words.trim()), properties: { type: "quote" } };
    const source = unescaped(words.slice(at + SOURCE_SEPARATOR.length).trim());
    return { text: unescaped(words.slice(0, at).trim()), properties: { type: "quote", source } };
  },
  writeLine(title, item) {
    const source = item.properties.source;
    return source ? `> ${escaped(title)}${SOURCE_SEPARATOR}${escaped(source)}` : `> ${escaped(title)}`;
  },
};

/** A dash inside the words or the source is written escaped, so only the separator splits the line read back. */
function escaped(text: string): string {
  return text.replaceAll(SOURCE_SEPARATOR, ESCAPED_SEPARATOR);
}

function unescaped(text: string): string {
  return text.replaceAll(ESCAPED_SEPARATOR, SOURCE_SEPARATOR);
}

export const NODE_TYPES: readonly NodeType[] = [quote];

export function typeOf(item: Pick<Item, "properties">): NodeType | null {
  const name = item.properties.type?.trim().toLowerCase();
  return NODE_TYPES.find((type) => type.name === name) ?? null;
}

/** A line written in a type's line form, as the CLI and Markdown take it, or null for a plain title; a backslash before such a line keeps it plain. */
export function readTypedLine(line: string): TypedLine | null {
  if (line.startsWith("\\") && readTypedLine(line.slice(1))) return { text: line.slice(1), properties: {} };
  for (const type of NODE_TYPES) {
    const read = type.readLine(line);
    if (read) return read;
  }
  return null;
}

/** The item's title in its type's line form, or the title as it is, escaped when it would read as a typed line. */
export function typedTitle(title: string, item: Item): string {
  const type = typeOf(item);
  if (type) return type.writeLine(title, item);
  return readTypedLine(title) ? `\\${title}` : title;
}

/** The properties a known type shows in its own way: `type` and the type's fields. */
export function keysDrawnByType(item: Pick<Item, "properties">): ReadonlySet<string> {
  const type = typeOf(item);
  return new Set(type ? ["type", ...type.ownKeys] : []);
}

export function propertiesNotDrawnByType(item: Item): Record<string, string> {
  const drawn = keysDrawnByType(item);
  return Object.fromEntries(Object.entries(item.properties).filter(([key]) => !drawn.has(key)));
}
