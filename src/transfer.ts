import { Doc, Item, ItemId, ROOT, appendChild, buildDoc, emptyDoc, insertChild, isFoldable, liftNoteProperties, liftTags, setFlags, setNote, titleWithTags, withLinksRenamed } from "./model";
import { escape } from "./inline";
import { linksAsLabels } from "./references";
import { isInCode, isOutsideCode, mapLinesOutsideCode, propertyLines } from "./notes";
import { parseDoc } from "./parsedDoc";
import { isListLine, listLinesOf } from "./writingRules";
import { SCHEMA, migratedDoc } from "./migrations";
import { fencedForm, liftFencedNotes } from "./codeNodes";
import { isCodeNode, isFileItem, isFileLine, propertiesNotInLineForm, readTypedLine, typedTitle } from "./nodeTypes";
import { attachmentsAsFileItems } from "./oldAttachments";

export function exportJson(doc: Doc): string {
  return JSON.stringify({ format: "outliner-lab", version: 1, schema: SCHEMA, doc }, null, 2);
}

export function exportOpml(doc: Doc, top: ItemId): string {
  const outline = (id: ItemId, depth: number): string => {
    const item = readable(doc, doc.items[id]);
    const pad = "  ".repeat(depth);
    const attributes = [
      `text="${attribute(titleInOpml(item))}"`,
      noteWithProperties(item) ? `_note="${attribute(noteWithProperties(item))}"` : "",
      item.completed ? `_complete="true"` : "",
    ]
      .filter(Boolean)
      .join(" ");
    if (item.children.length === 0) return `${pad}<outline ${attributes}/>\n`;
    return `${pad}<outline ${attributes}>\n${item.children.map((child) => outline(child, depth + 1)).join("")}${pad}</outline>\n`;
  };
  const title = top === ROOT ? "Outline" : doc.items[top].text;
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n  <head><title>${escape(title)}</title></head>\n  <body>\n` +
    doc.items[top].children.map((child) => outline(child, 2)).join("") +
    `  </body>\n</opml>\n`
  );
}

function titleInOpml(item: Item): string {
  return isFileItem(item) ? typedTitle(titleWithTags(item), item) : titleWithTags(item);
}

/** Properties written back as `:key: value` lines above the note, for files read outside the app. */
function noteWithProperties(item: Item): string {
  return [...propertyLines(isFileItem(item) ? propertiesNotInLineForm(item) : item.properties), item.note].filter(Boolean).join("\n");
}

/** XML normalises raw line breaks in attribute values to spaces, so they are written as references. */
function attribute(text: string): string {
  return escape(text).replace(/\n/g, "&#10;").replace(/\r/g, "&#13;").replace(/\t/g, "&#9;");
}

export function exportMarkdown(doc: Doc, top: ItemId): string {
  return subtreesAsText(doc, doc.items[top].children, readable) + "\n";
}

/** Links written as their labels, for readers outside the app; code stays as written. */
function readable(doc: Doc, item: Item): Item {
  const note = isCodeNode(item) ? item.note : mapLinesOutsideCode(item.note, (line) => linksAsLabels(doc, line));
  return { ...item, text: linksAsLabels(doc, item.text), note };
}

/**
 * A Markdown list: completed items struck through, notes as indented lines
 * without a bullet, a code node's code between fences. `parseIndentedText`
 * reads the same shape back.
 */
export function subtreesAsText(doc: Doc, roots: ItemId[], written = (_: Doc, item: Item) => item): string {
  const lines: string[] = [];
  const walk = (id: ItemId, depth: number) => {
    const item = written(doc, doc.items[id]);
    const pad = "  ".repeat(depth);
    const title = typedTitle(titleWithTags(item), item);
    lines.push(`${pad}- ${item.completed ? `~~${title}~~` : title}`);
    const shown = fencedForm(item);
    const note = shown.note.replace(/^\n+|\n+$/g, "");
    const noteLines = note === "" ? [] : note.split("\n");
    for (const noteLine of [...propertyLines(propertiesNotInLineForm({ ...item, properties: shown.properties })), ...noteLines]) lines.push(noteLine === "" ? "" : `${pad}  ${noteLine}`);
    for (const child of item.children) walk(child, depth + 1);
  };
  for (const root of roots) walk(root, 0);
  return lines.join("\n");
}

/** Reads a file's text as either our JSON or OPML; the result replaces nothing, the caller decides. */
export function importText(text: string): Doc {
  const trimmed = text.trimStart();
  if (trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed);
    const schema = typeof parsed.schema === "number" ? parsed.schema : 0;
    if (schema > SCHEMA) throw new Error("the file was exported by a newer version of the app; reload it to import the file");
    return withFilesToCopy(migratedDoc(parseDoc(JSON.stringify(parsed.doc ?? parsed)), schema));
  }
  if (trimmed.startsWith("<")) return importOpml(trimmed);
  return parseIndentedText(text);
}

/** An export holds no bytes: each file asks for those of the item it was exported from. */
function withFilesToCopy(doc: Doc): Doc {
  return { items: Object.fromEntries(Object.entries(doc.items).map(([id, item]) => [id, isFileItem(item) && !item.fileFrom ? { ...item, fileFrom: { item: id } } : item])) };
}

function importOpml(xml: string): Doc {
  const parsed = new DOMParser().parseFromString(xml, "text/xml");
  if (parsed.querySelector("parsererror")) throw new Error("the file is not valid OPML");
  const body = parsed.querySelector("body");
  if (!body) throw new Error("the OPML file has no body");
  let doc = emptyDoc();
  const walk = (element: Element, parent: ItemId) => {
    for (const outline of Array.from(element.children).filter((child) => child.tagName === "outline")) {
      const title = outline.getAttribute("text") ?? "";
      const file = isFileLine(title) ? readTypedLine(title) : null;
      const created = appendChild(doc, parent, file?.text ?? title);
      doc = file ? setFlags(created.doc, created.id, { properties: file.properties, fileFrom: file.fileFrom }) : created.doc;
      const note = outline.getAttribute("_note");
      if (note) doc = setNote(doc, created.id, note);
      if (outline.getAttribute("_complete") === "true") doc = setFlags(doc, created.id, { completed: true });
      walk(outline, created.id);
    }
  };
  walk(body, ROOT);
  return attachmentsAsFileItems(liftFencedNotes(liftTags(liftNoteProperties(doc))));
}

const BULLET = /^([-*+]|\d+[.)])\s+/;

/**
 * Indented lines become nested items. In a bulleted list, a line without a
 * bullet indented under an item is that item's note, and `~~text~~` is a
 * completed item.
 */
export function parseIndentedText(text: string): Doc {
  const parsed = buildDoc((root, append) => {
    const stack: { indent: number; item: Item; bulleted: boolean }[] = [{ indent: -1, item: root, bulleted: false }];
    let emptyLines = 0;
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) {
        emptyLines++;
        continue;
      }
      const gap = "\n".repeat(emptyLines);
      emptyLines = 0;
      const indent = line.length - line.trimStart().length;
      const bulleted = BULLET.test(line.trim());
      const last = stack[stack.length - 1];
      if (isInCode(last.item.note) && last.bulleted && indent > last.indent) {
        const inFence = /^\s*```/.test(line);
        last.item.note += `${gap}\n${inFence ? line.trim() : line.slice(Math.min(indent, last.indent + 2))}`;
        continue;
      }
      if (!bulleted && last.bulleted && indent > last.indent) {
        last.item.note = last.item.note ? `${last.item.note}${gap}\n${line.trim()}` : line.trim();
        continue;
      }
      while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop();
      const content = line.trim().replace(BULLET, "");
      const struck = /^~~(.+)~~$/.exec(content);
      const title = struck ? struck[1] : content;
      const typed = readTypedLine(title);
      const created = append(stack[stack.length - 1].item, typed?.text ?? title);
      created.completed = Boolean(struck);
      if (typed) created.properties = typed.properties;
      if (typed?.fileFrom) created.fileFrom = typed.fileFrom;
      stack.push({ indent, item: created, bulleted });
    }
  });
  return attachmentsAsFileItems(liftFencedNotes(liftTags(liftNoteProperties(parsed))));
}

/** Copies every top-level item of `incoming`, with fresh ids, into `parent` starting at `index`; a link between two of them follows its copy, also when it names the file item a line was written from. */
export function graft(doc: Doc, incoming: Doc, parent: ItemId, index: number): { doc: Doc; ids: ItemId[] } {
  let result = doc;
  const copies = new Map<ItemId, ItemId>();
  const copy = (sourceId: ItemId, targetParent: ItemId, at: number): ItemId => {
    const source = incoming.items[sourceId];
    const created = insertChild(result, targetParent, at, source.text);
    result = created.doc;
    if (!doc.items[sourceId]) copies.set(sourceId, created.id);
    if (source.fileFrom && "item" in source.fileFrom) copies.set(source.fileFrom.item, created.id);
    source.children.forEach((child, i) => copy(child, created.id, i));
    result = setFlags(result, created.id, {
      note: source.note,
      properties: source.properties,
      completed: source.completed,
      collapsed: source.collapsed && isFoldable(source),
      ...(source.fileFrom && { fileFrom: source.fileFrom }),
    });
    return created.id;
  };
  const ids = incoming.items[ROOT].children.map((child, i) => copy(child, parent, index + i));
  return { doc: withLinksRenamed(result, copies), ids };
}

export function download(filename: string, mime: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** List lines and headings in an item's note become its last children; prose and code stay in the note. */
export function noteListsToChildren(doc: Doc, id: ItemId): Doc {
  const item = doc.items[id];
  if (!item || isCodeNode(item) || listLinesOf(item.note).length === 0) return doc;
  const lines = item.note.split("\n");
  const outside = isOutsideCode(lines);
  const prose: string[] = [];
  const listed: string[] = [];
  let headingDepth = 0;
  lines.forEach((line, index) => {
    if (!outside[index] || !isListLine(line) || /^\s*([-*+]|\d+[.)]|#{1,6})\s*$/.test(line)) return void prose.push(line);
    const heading = /^\s*#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      listed.push(`- ${heading[1]}`);
      headingDepth = 1;
    } else {
      listed.push(`${"  ".repeat(headingDepth)}${line}`);
    }
  });
  if (listed.length === 0) return doc;
  const incoming = parseIndentedText(listed.join("\n"));
  const kept = setNote(doc, id, prose.join("\n").replace(/^\n+|\n+$/g, ""));
  return graft(kept, incoming, id, kept.items[id].children.length).doc;
}
