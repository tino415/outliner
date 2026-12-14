import { Doc, Item, ItemId, insertChild, isReadOnly, newChildIndex, setCollapsed, setItemProperty, setNote } from "./model";
import { closingFenceOf, isSealed } from "./notes";
import { isCodeNode } from "./nodeTypes";

/*
 * A code node is an item of type `code` whose note is its code, raw, and
 * whose `language` property names the language (doc/adr/0114). Outside the
 * app it is written between fences; only this module knows that form.
 */

export interface CodeNode {
  language: string;
  code: string;
}

export const NO_LANGUAGE = "text";

const FENCE = /^[ \t]*```/;
const OPENING = /^[ \t]*(`{3,})[ \t]*([^\s`]*)[^`]*$/;

export function codeNodeOf(item: Item): CodeNode | null {
  if (!isCodeNode(item) || item.properties.mirror !== undefined || isSealed(item.note)) return null;
  return { language: item.properties.language ?? "", code: item.note };
}

export function shownLanguage(node: CodeNode): string {
  return node.language || NO_LANGUAGE;
}

export function lineCountLabel(node: CodeNode): string {
  const lines = node.code === "" ? 0 : node.code.split("\n").length;
  return `${shownLanguage(node)} · ${lines} ${lines === 1 ? "line" : "lines"}`;
}

/** The code between fences one backtick longer than any run of backticks starting one of its lines. */
export function fencedCode(node: CodeNode): string {
  const fence = "`".repeat(Math.max(3, ...node.code.split("\n").map((line) => leadingBackticks(line) + 1)));
  return [fence + node.language, ...(node.code === "" ? [] : [node.code]), fence].join("\n");
}

/** The properties and note as `outline show` and Markdown write them: a code node's code between fences, which carry its type and language. */
export function fencedForm(item: Item): { properties: Record<string, string>; note: string } {
  const code = codeNodeOf(item);
  if (!code) return { properties: item.properties, note: item.note };
  const { type: _type, language: _language, ...others } = item.properties;
  return { properties: others, note: fencedCode(code) };
}

/** The code of a note written as one closed fenced block, the form `fencedCode` writes; null for any other note. */
export function codeFromFence(note: string): CodeNode | null {
  const lines = note.split("\n");
  const opening = OPENING.exec(lines[0]);
  if (!opening || lines.length < 2) return null;
  const fence = opening[1].length;
  const closing = lines.at(-1)!;
  const inside = lines.slice(1, -1);
  if (leadingBackticks(closing) < fence || closing.trim().replaceAll("`", "") !== "" || inside.some((line) => leadingBackticks(line) >= fence)) return null;
  return { language: namedLanguage(opening[2]), code: inside.join("\n") };
}

function leadingBackticks(line: string): number {
  return /^[ \t]*(`*)/.exec(line)![1].length;
}

function namedLanguage(language: string): string {
  return language.trim() === NO_LANGUAGE ? "" : language.trim();
}

export function withCode(doc: Doc, id: ItemId, node: CodeNode): Doc {
  return withLanguage(setItemProperty(setNote(doc, id, node.code), id, "type", "code"), id, node.language);
}

/** Text or an empty name leaves the code with no language. */
export function withLanguage(doc: Doc, id: ItemId, language: string): Doc {
  return setItemProperty(doc, id, "language", namedLanguage(language));
}

/** An ordinary item again, its code left as the note. */
export function withoutCodeType(doc: Doc, id: ItemId): Doc {
  return setItemProperty(setItemProperty(doc, id, "type", ""), id, "language", "");
}

/** Items of `ids` with no type whose note is one closed fenced block become code nodes, where tags and property lines are lifted. */
export function liftFencedNotes(doc: Doc, ids: ItemId[] = Object.keys(doc.items)): Doc {
  return ids.reduce((next, id) => {
    const item = next.items[id];
    const node = item && canTurnIntoCode(item) && !isReadOnly(id, "note") && !isReadOnly(id, "properties") ? codeFromFence(item.note) : null;
    return node ? withCode(next, id, node) : next;
  }, doc);
}

function canTurnIntoCode(item: Item): boolean {
  return !item.properties.type?.trim() && item.properties.mirror === undefined && !isSealed(item.note);
}

/** The note's blocks as untitled code children, in order, and the note without them; an unclosed block runs to the end of the note. */
export function moveCodeBlocksToChildren(doc: Doc, id: ItemId): Doc {
  if (!hasCodeBlock(doc.items[id])) return doc;
  const { blocks, rest } = splitBlocks(doc.items[id].note);
  const first = newChildIndex(doc, id);
  let next = setNote(setCollapsed(doc, id, false), id, rest);
  for (const [index, block] of blocks.entries()) {
    const added = insertChild(next, id, first + index);
    if (added.id === id) return doc;
    next = withCode(added.doc, added.id, block);
  }
  return next;
}

/** A note with a fenced block in it; a code node's code is code, not blocks. */
export function hasCodeBlock(item: Item): boolean {
  return !isCodeNode(item) && !isSealed(item.note) && splitBlocks(item.note).blocks.length > 0;
}

function splitBlocks(note: string): { blocks: CodeNode[]; rest: string } {
  const lines = note.split("\n");
  const blocks: CodeNode[] = [];
  const kept: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    if (!FENCE.test(lines[index])) {
      kept.push(lines[index]);
      continue;
    }
    const close = closingFenceOf(lines, index);
    const end = close === -1 ? lines.length : close;
    const language = /^[ \t]*`+[ \t]*([^\s`]*)/.exec(lines[index])![1];
    blocks.push({ language: namedLanguage(language), code: lines.slice(index + 1, end).join("\n") });
    index = end;
  }
  return { blocks, rest: kept.join("\n").replace(/^\n+|\n+$/g, "") };
}

/** The languages of the outline's code nodes, the most used first. */
export function languagesIn(doc: Doc): string[] {
  const counts = new Map<string, number>();
  for (const item of Object.values(doc.items)) {
    const language = codeNodeOf(item)?.language;
    if (language) counts.set(language, (counts.get(language) ?? 0) + 1);
  }
  return [...counts].sort(([a, countA], [b, countB]) => countB - countA || a.localeCompare(b)).map(([language]) => language);
}

/** The language of a title typed as ``` and an optional language, on an item with no note and no children; null for any other. */
export function typedFenceLanguage(item: Item): string | null {
  const typed = /^[ \t]*```[ \t]*([^\s`]*)[ \t]*$/.exec(item.text);
  return typed && item.note === "" && item.children.length === 0 ? typed[1] : null;
}
