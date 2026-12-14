/* Lines of an item's note: `:key: value` lines, which become properties when the note is left (doc/adr/0032), and ``` code blocks (doc/adr/0021). */

import type { Item } from "./model";
import { isCodeNode } from "./nodeTypes";

const PROPERTY_LINE = /^:([\p{L}\p{N}_-]+):[ \t]*(.*)$/u;

export function propertyLine(line: string): { key: string; value: string } | null {
  const match = PROPERTY_LINE.exec(line.trim());
  const key = match && propertyKey(match[1]);
  return key ? { key, value: match[2].trim() } : null;
}

/** A property's key as stored and synced, in lower case; null for one the sync server would refuse. */
export function propertyKey(written: string): string | null {
  const key = written.trim().toLowerCase();
  return /^[\p{L}\p{N}_-]{1,64}$/u.test(key) ? key : null;
}

/** Every property in a note, keyed in lower case; a key written twice keeps its last value. */
export function propertiesOf(note: string): Map<string, string> {
  const properties = new Map<string, string>();
  for (const line of linesOutsideCode(note)) {
    const property = propertyLine(line);
    if (property) properties.set(property.key, property.value);
  }
  return properties;
}

function linesOutsideCode(note: string): string[] {
  const lines = note.split("\n");
  const outside = isOutsideCode(lines);
  return lines.filter((_, index) => outside[index]);
}

/** The note without its code blocks: what links, tags and properties are read from. */
export function withoutCode(note: string): string {
  return linesOutsideCode(note).join("\n");
}

/** What links, tags and properties are read from in an item's note: none of a code node's, whose note is code. */
export function noteOutsideCode(item: Pick<Item, "note" | "properties">): string {
  return isCodeNode(item) ? "" : withoutCode(item.note);
}

export function mapLinesOutsideCode(note: string, change: (line: string) => string): string {
  const lines = note.split("\n");
  const outside = isOutsideCode(lines);
  return lines.map((line, index) => (outside[index] ? change(line) : line)).join("\n");
}

/** True when the note text before the caret has opened a ``` fence and not closed it. */
export function isInCode(noteBefore: string): boolean {
  return walkFences(noteBefore.split("\n")).open > 0;
}

/** For each line, whether it is ordinary note text rather than a ``` fence or a line inside one. */
export function isOutsideCode(lines: string[]): boolean[] {
  return walkFences(lines).outside;
}

/** A fence of three or more backticks closes on a line starting with at least as many. */
function walkFences(lines: string[]): { outside: boolean[]; open: number } {
  let open = 0;
  const outside = lines.map((line) => {
    const fence = fenceLength(line);
    if (fence === 0) return open === 0;
    if (open === 0) open = fence;
    else if (fence >= open) open = 0;
    return false;
  });
  return { outside, open };
}

/** The line closing the fence opened at `start`: the next one starting with at least as many backticks, or -1. */
export function closingFenceOf(lines: string[], start: number): number {
  const opened = fenceLength(lines[start]);
  return lines.findIndex((line, index) => index > start && fenceLength(line) >= opened);
}

function fenceLength(line: string): number {
  return /^\s*(`{3,})/.exec(line)?.[1].length ?? 0;
}

/** The `:key: value` lines of a note taken out of it, and the note without them; a line `refused` says no to stays in the note. */
export function splitPropertyLines(note: string, refused: (key: string, value: string) => boolean = () => false): { properties: Map<string, string>; rest: string } {
  const lines = note.split("\n");
  const outside = isOutsideCode(lines);
  const properties = new Map<string, string>();
  const rest = lines.filter((line, index) => {
    const property = outside[index] ? propertyLine(line) : null;
    if (!property || refused(property.key, property.value)) return true;
    properties.set(property.key, property.value);
    return false;
  });
  return { properties, rest: rest.join("\n").replace(/^(?:[ \t]*\n)+/, "").replace(/(?:\n[ \t]*)+$/, "") };
}

/** Properties written as the note lines exports use: `:key: value`, one per line. */
export function propertyLines(properties: Readonly<Record<string, string>>): string[] {
  return Object.entries(properties)
    .filter(([key]) => key !== "tags")
    .map(([key, value]) => `:${key}: ${value}`);
}

/** A private item's note as the sync server and devices without its key have it (doc/adr/0029). */
export const SEALED_NOTE = /^🔒private:1:([^:\n]+):([A-Za-z0-9+/=]+)$/u;

/** The key a sealed note was sealed with. */
export function sealedKeyOf(note: string): string | null {
  return SEALED_NOTE.exec(note)?.[1] ?? null;
}

export function isSealed(note: string): boolean {
  return SEALED_NOTE.test(note);
}

/** The key a note names: sealed with it, or a `:private:` line not yet lifted into the property, typed just now or written by an older build. */
export function privateKeyInNote(note: string): string | null {
  return sealedKeyOf(note) ?? (propertiesOf(note).get("private") || null);
}
