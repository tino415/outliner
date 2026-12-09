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

const quote: NodeType = {
  name: "quote",
  rowClass: "quote",
  bulletHtml: `<span class="quote-mark">“</span>`,
  ownKeys: ["source"],
  readLine(line): TypedLine | null {
    const words = /^> (.*)$/s.exec(line)?.[1];
    if (words === undefined) return null;
    const at = words.lastIndexOf(SOURCE_SEPARATOR);
    if (at === -1) return { text: words.trim(), properties: { type: "quote" } };
    return { text: words.slice(0, at).trim(), properties: { type: "quote", source: words.slice(at + SOURCE_SEPARATOR.length).trim() } };
  },
  writeLine(title, item) {
    const source = item.properties.source;
    return source ? `> ${title}${SOURCE_SEPARATOR}${source}` : `> ${title}`;
  },
};

export const NODE_TYPES: readonly NodeType[] = [quote];

export function typeOf(item: Pick<Item, "properties">): NodeType | null {
  const name = item.properties.type?.trim().toLowerCase();
  return NODE_TYPES.find((type) => type.name === name) ?? null;
}

/** A line written in a type's line form, as the CLI and Markdown take it, or null for a plain title. */
export function readTypedLine(line: string): TypedLine | null {
  for (const type of NODE_TYPES) {
    const read = type.readLine(line);
    if (read) return read;
  }
  return null;
}

/** The item's title in its type's line form, or the title as it is. */
export function typedTitle(title: string, item: Item): string {
  return typeOf(item)?.writeLine(title, item) ?? title;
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
