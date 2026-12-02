import { Doc, Item, ItemId, insertChild, newChildIndex, setCollapsed, setNote } from "./model";
import { isSealed } from "./notes";

/*
 * A code node is an item whose note is one fenced block and nothing else
 * (doc/adr/0093). The fences stay in the stored note; only this module
 * knows how they wrap the code.
 */

export interface CodeNode {
  openingLine: string;
  language: string;
  code: string;
}

export const NO_LANGUAGE = "text";

const FENCE = /^[ \t]*```/;
const OPENING = /^[ \t]*```[ \t]*([^\s`]*)[^`]*$/;
const CLOSING = /^[ \t]*```[ \t]*$/;

export function codeNodeOf(item: Item): CodeNode | null {
  if (item.properties.mirror !== undefined || isSealed(item.note)) return null;
  const lines = item.note.split("\n");
  if (lines.length < 2) return null;
  const opening = OPENING.exec(lines[0]);
  const inside = lines.slice(1, -1);
  if (!opening || !CLOSING.test(lines.at(-1)!) || inside.some((line) => FENCE.test(line))) return null;
  return { openingLine: lines[0], language: opening[1], code: inside.join("\n") };
}

export function shownLanguage(node: CodeNode): string {
  return node.language || NO_LANGUAGE;
}

export function noteOfCode(openingLine: string, code: string): string {
  return [openingLine, ...(code === "" ? [] : [code]), "```"].join("\n");
}

export function withLanguage(note: string, language: string): string {
  const named = language.trim() === NO_LANGUAGE ? "" : language.trim();
  const [opening, ...rest] = note.split("\n");
  const [, fence, info] = /^([ \t]*```)[ \t]*[^\s`]*(.*)$/.exec(opening)!;
  return [fence + named + (named === "" ? "" : info), ...rest].join("\n");
}

export function lineCountLabel(node: CodeNode): string {
  const lines = node.code === "" ? 0 : node.code.split("\n").length;
  return `${shownLanguage(node)} · ${lines} ${lines === 1 ? "line" : "lines"}`;
}

/** The note's blocks as untitled code children, in order, and the note without them; an unclosed block gets its closing fence. */
export function moveCodeBlocksToChildren(doc: Doc, id: ItemId): Doc {
  const { blocks, rest } = splitBlocks(doc.items[id].note);
  if (blocks.length === 0) return doc;
  const first = newChildIndex(doc, id);
  let next = setNote(setCollapsed(doc, id, false), id, rest);
  for (const [index, block] of blocks.entries()) {
    const added = insertChild(next, id, first + index);
    if (added.id === id) return doc;
    next = setNote(added.doc, added.id, block);
  }
  return next;
}

export function hasCodeBlock(note: string): boolean {
  return !isSealed(note) && splitBlocks(note).blocks.length > 0;
}

function splitBlocks(note: string): { blocks: string[]; rest: string } {
  const lines = note.split("\n");
  const blocks: string[] = [];
  const kept: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    if (!FENCE.test(lines[index])) {
      kept.push(lines[index]);
      continue;
    }
    const close = lines.findIndex((line, at) => at > index && FENCE.test(line));
    const end = close === -1 ? lines.length - 1 : close;
    const block = lines.slice(index, end + 1);
    blocks.push((close === -1 ? [...block, "```"] : block).join("\n"));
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

export function emptyCodeNote(language: string): string {
  return noteOfCode("```" + language, "");
}

/** The language of a title typed as ``` and an optional language, on an item with no note and no children; null for any other. */
export function typedFenceLanguage(item: Item): string | null {
  const typed = /^[ \t]*```[ \t]*([^\s`]*)[ \t]*$/.exec(item.text);
  return typed && item.note === "" && item.children.length === 0 ? typed[1] : null;
}
