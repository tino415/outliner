/*
 * The words a comment is about (doc/adr/0120). They are stored as words,
 * never as a position, with every run of whitespace read as one space, and
 * widened by neighbouring words until they occur once in the text.
 */

export const LONGEST_PASSAGE = 500;

/** The elements a line break is read around, and the ones whose text is not read. */
export const BLOCKS = new Set(["ARTICLE", "BLOCKQUOTE", "BR", "DD", "DETAILS", "DIV", "DL", "DT", "FIGCAPTION", "FIGURE", "H1", "H2", "H3", "H4", "H5", "H6", "HR", "LI", "OL", "P", "PRE", "SECTION", "SUMMARY", "TABLE", "TBODY", "TD", "TH", "THEAD", "TR", "UL"]);
export const UNREAD = new Set(["svg", "SCRIPT", "STYLE", "BUTTON", "INPUT", "TEMPLATE"]);

export interface TextRange {
  start: number;
  end: number;
}

/** The words selected from `start` to `end`, widened until they occur once or would pass LONGEST_PASSAGE characters; null when nothing but space is selected or more than LONGEST_PASSAGE characters are. */
export function passageAt(text: string, start: number, end: number): string | null {
  const spaced = collapsedSpaces(text);
  let from = firstAtOrAfter(spaced.origins, start);
  let to = firstAtOrAfter(spaced.origins, end);
  while (from < to && spaced.text[from] === " ") from++;
  while (to > from && spaced.text[to - 1] === " ") to--;
  if (from === to || to - from > LONGEST_PASSAGE) return null;
  let wordAfterNext = true;
  while (occursMoreThanOnce(spaced.text, spaced.text.slice(from, to)) && (from > 0 || to < spaced.text.length)) {
    const takesWordAfter = (wordAfterNext && to < spaced.text.length) || from === 0;
    const widened = takesWordAfter ? { from, to: endOfWordAfter(spaced.text, to) } : { from: startOfWordBefore(spaced.text, from), to };
    if (widened.to - widened.from > LONGEST_PASSAGE) break;
    ({ from, to } = widened);
    wordAfterNext = !wordAfterNext;
  }
  return spaced.text.slice(from, to);
}

/** Where in `text` the words of `passage` stand, when they stand there exactly once. */
export function rangeOfPassage(text: string, passage: string): TextRange | null {
  const spaced = collapsedSpaces(text);
  const words = passage.replace(/\s+/g, " ").trim();
  const at = words ? spaced.text.indexOf(words) : -1;
  if (at === -1 || occursMoreThanOnce(spaced.text, words)) return null;
  return { start: spaced.origins[at], end: spaced.origins[at + words.length - 1] + 1 };
}

interface Spaced {
  text: string;
  /** For each character of `text`, where it stands in the text it was read from. */
  origins: number[];
}

let lastSpaced: { from: string; spaced: Spaced } | null = null;

function collapsedSpaces(text: string): Spaced {
  if (lastSpaced?.from === text) return lastSpaced.spaced;
  const kept: string[] = [];
  const origins: number[] = [];
  for (let at = 0; at < text.length; at++) {
    const space = /\s/.test(text[at]);
    if (space && kept.at(-1) === " ") continue;
    kept.push(space ? " " : text[at]);
    origins.push(at);
  }
  const spaced = { text: kept.join(""), origins };
  lastSpaced = { from: text, spaced };
  return spaced;
}

function firstAtOrAfter(origins: number[], position: number): number {
  let low = 0;
  let high = origins.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (origins[middle] < position) low = middle + 1;
    else high = middle;
  }
  return low;
}

function occursMoreThanOnce(text: string, words: string): boolean {
  const first = text.indexOf(words);
  return first !== -1 && text.indexOf(words, first + 1) !== -1;
}

function endOfWordAfter(text: string, end: number): number {
  let at = text[end] === " " ? end + 1 : end;
  while (at < text.length && text[at] !== " ") at++;
  return at;
}

function startOfWordBefore(text: string, start: number): number {
  let at = text[start - 1] === " " ? start - 1 : start;
  while (at > 0 && text[at - 1] !== " ") at--;
  return at;
}
