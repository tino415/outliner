import type { FileSource, Item } from "./model";

/*
 * Node types (doc/adr/0101): the property `type` names an item's type, and the
 * type's fields are properties of their own. A type this build does not know
 * leaves the item a plain row whose properties show as chips.
 */

export interface TypedLine {
  text: string;
  properties: Record<string, string>;
  /** The file the line names, whose bytes the new item gets a copy of. */
  fileFrom?: FileSource;
}

export interface LineForm {
  read(line: string): TypedLine | null;
  write(title: string, item: Item): string;
}

export interface NodeType {
  name: string;
  rowClass: string;
  bulletHtml: string;
  /** Properties the row draws itself, under the text, instead of as chips. */
  ownKeys: readonly string[];
  /** What an own key with no value shows in its place. */
  placeholders?: Readonly<Record<string, string>>;
  /** Own fields shown as written, with no tag, link or date drawn in them. */
  fieldsAsWritten?: boolean;
  /** Own fields drawn by the note's editor instead of on lines under the text. */
  fieldsInNote?: boolean;
  /** The one line the CLI and Markdown write the item as; a type without one is written as its property lines. */
  line?: LineForm;
}

const SOURCE_SEPARATOR = " — ";
const ESCAPED_SEPARATOR = " \\— ";

const quote: NodeType = {
  name: "quote",
  rowClass: "quote",
  bulletHtml: `<span class="quote-mark">“</span>`,
  ownKeys: ["source"],
  line: { read: readQuoteLine, write: writeQuoteLine },
};

function readQuoteLine(line: string): TypedLine | null {
  const words = line === ">" ? "" : /^> (.*)$/.exec(line)?.[1];
  if (words === undefined) return null;
  const at = words.lastIndexOf(SOURCE_SEPARATOR);
  if (at === -1) return { text: unescaped(words.trim()), properties: { type: "quote" } };
  const source = unescaped(words.slice(at + SOURCE_SEPARATOR.length).trim());
  return { text: unescaped(words.slice(0, at).trim()), properties: { type: "quote", source } };
}

function writeQuoteLine(title: string, item: Item): string {
  const source = item.properties.source;
  return source ? `> ${escaped(title)}${SOURCE_SEPARATOR}${escaped(source)}` : `> ${escaped(title)}`;
}

/** A dash inside the words or the source is written escaped, so only the separator splits the line read back. */
function escaped(text: string): string {
  return text.replaceAll(SOURCE_SEPARATOR, ESCAPED_SEPARATOR);
}

function unescaped(text: string): string {
  return text.replaceAll(ESCAPED_SEPARATOR, SOURCE_SEPARATOR);
}

/** A query node (doc/adr/0108) is the one kind of item whose page lists the items its `query` matches. */
const query: NodeType = {
  name: "query",
  rowClass: "query",
  bulletHtml: `<svg class="query-mark" viewBox="0 0 14 14" aria-hidden="true"><circle cx="6" cy="6" r="4"/><path d="M9.2 9.2L12.5 12.5"/></svg>`,
  ownKeys: ["query"],
  placeholders: { query: "search…" },
  fieldsAsWritten: true,
};

/** A code node (doc/adr/0114) holds its code raw in the note; its language shows in the editor's corner. */
const code: NodeType = {
  name: "code",
  rowClass: "code-node",
  bulletHtml: `<span class="code-mark">‹›</span>`,
  ownKeys: ["language"],
  fieldsInNote: true,
};

/** A comment on words of an attached file (doc/adr/0120): `on` holds the words, the title the comment. */
const annotation: NodeType = {
  name: "annotation",
  rowClass: "annotation",
  bulletHtml: `<svg class="annotation-mark" viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 4.5h13v9h-7l-3.5 3v-3h-2.5z"/></svg>`,
  ownKeys: ["on"],
  fieldsAsWritten: true,
};

/** A file (doc/adr/0133): the text is its name, and its bytes are kept under the item's id. */
const file: NodeType = {
  name: "file",
  rowClass: "attachment",
  bulletHtml: `<span class="clip">📎</span>`,
  ownKeys: [],
  line: { read: readFileLine, write: writeFileLine },
};

const FILE_LINE = /^\[((?:(?!\]\(file:).)*)\]\(file:([^()\s]+)\)((?:\s+#\S+)*)$/;

function readFileLine(line: string): TypedLine | null {
  const read = FILE_LINE.exec(line.trim());
  return read && { text: `${read[1]}${read[3]}`, properties: { type: "file" }, fileFrom: { item: read[2] } };
}

/** The tags of the title go after the link, whose brackets hold the name alone. */
function writeFileLine(title: string, item: Item): string {
  const name = item.text;
  const tags = title.startsWith(name) ? title.slice(name.length).trim() : "";
  return `[${name.replace(/\n/g, " ")}](file:${item.id})${tags && ` ${tags}`}`;
}

export function isFileLine(line: string): boolean {
  return readFileLine(line) !== null;
}

export const NODE_TYPES: readonly NodeType[] = [quote, query, code, annotation, file];

export function isFileItem(item: Pick<Item, "properties">): boolean {
  return typeOf(item) === file;
}

export function isAnnotation(item: Pick<Item, "properties">): boolean {
  return typeOf(item) === annotation;
}

export function isCodeNode(item: Pick<Item, "properties">): boolean {
  return typeOf(item) === code;
}

export function typeOf(item: Pick<Item, "properties">): NodeType | null {
  const name = item.properties.type?.trim().toLowerCase();
  return NODE_TYPES.find((type) => type.name === name) ?? null;
}

/** A line written in a type's line form, as the CLI and Markdown take it, or null for a plain title; a backslash before such a line keeps it plain. */
export function readTypedLine(line: string): TypedLine | null {
  if (line.startsWith("\\") && readTypedLine(line.slice(1))) return { text: line.slice(1), properties: {} };
  for (const type of NODE_TYPES) {
    const read = type.line?.read(line);
    if (read) return read;
  }
  return null;
}

/** The item's title in its type's line form, or the title as it is, escaped when it would read as a typed line. */
export function typedTitle(title: string, item: Item): string {
  const line = typeOf(item)?.line;
  if (line) return line.write(title, item);
  return readTypedLine(title) ? `\\${title}` : title;
}

/** The properties a known type shows in its own way: `type` and the type's fields. */
export function keysDrawnByType(item: Pick<Item, "properties">): ReadonlySet<string> {
  const type = typeOf(item);
  return new Set(type ? ["type", ...type.ownKeys] : []);
}

/** The properties written as property lines, leaving out those the type's line form already carries. */
export function propertiesNotInLineForm(item: Item): Record<string, string> {
  const inLine = typeOf(item)?.line ? keysDrawnByType(item) : new Set<string>();
  return Object.fromEntries(Object.entries(item.properties).filter(([key]) => !inLine.has(key)));
}
