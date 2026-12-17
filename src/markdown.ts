import { escape } from "./inline";
import { diagramBlockHtml, isDiagram } from "./diagrams";

/*
 * Markdown as agents write it, rendered for the attachment viewer (doc/adr/0100).
 * Every character of the source reaches the output through escape(), and the
 * only tags are the ones written here, so nothing in a file can run or load.
 */

export function renderMarkdown(source: string): string {
  const lines = source.replace(/\r\n?/g, "\n").split("\n").map(withSpacesForLeadingTabs);
  const context = { slugs: new Map<string, number>(), tight: false };
  const frontMatterEnd = frontMatterEndOf(lines);
  if (frontMatterEnd < 0) return renderBlocks(lines, context);
  const frontMatter = `<pre class="front-matter"><code>${escape(lines.slice(1, frontMatterEnd).join("\n"))}</code></pre>`;
  return frontMatter + renderBlocks(lines.slice(frontMatterEnd + 1), context);
}

interface Context {
  slugs: Map<string, number>;
  tight: boolean;
}

const FRONT_MATTER_KEY = /^[\w-]+[ \t]*:(?:[ \t]|$)/;

function frontMatterEndOf(lines: string[]): number {
  if (lines[0].trimEnd() !== "---" || !FRONT_MATTER_KEY.test(lines[1] ?? "")) return -1;
  return lines.findIndex((line, index) => index > 1 && (line.trimEnd() === "---" || line.trimEnd() === "..."));
}

// ---- blocks ------------------------------------------------------------------------------

const HEADING = /^ {0,3}(#{1,6})(?=[ \t]|$)(.*)$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const QUOTE = /^ {0,3}> ?/;
const COMMENT_START = /^ {0,3}<!--/;
const INDENTED_CODE = /^ {4}/;
const LIST_ITEM = /^( {0,3})([-+*]|(\d{1,9})([.)]))(?:( +)(.*))?$/;
const TASK = /^\[([ xX])\](?: +|$)/;

interface Block {
  start: number;
  next: number;
  render: (context: Context) => string;
  shows?: false;
}

function renderBlocks(lines: string[], context: Context): string {
  return blocksOf(lines).map((block) => block.render(context)).join("");
}

function blocksOf(lines: string[]): Block[] {
  const blocks: Block[] = [];
  for (let at = 0; at < lines.length; at = blocks.at(-1)!.next) {
    blocks.push(blankAt(lines, at) ?? commentAt(lines, at) ?? fenceAt(lines, at) ?? headingAt(lines, at) ?? ruleAt(lines, at)
      ?? quoteAt(lines, at) ?? listAt(lines, at) ?? indentedCodeAt(lines, at) ?? tableAt(lines, at) ?? paragraphAt(lines, at));
  }
  return blocks;
}

function blankAt(lines: string[], at: number): Block | null {
  return isBlank(lines[at]) ? { start: at, next: at + 1, render: () => "", shows: false } : null;
}

function commentAt(lines: string[], at: number): Block | null {
  if (!COMMENT_START.test(lines[at])) return null;
  const end = lines.findIndex((line, index) => index >= at && line.includes("-->", index === at ? line.indexOf("<!--") + 4 : 0));
  return { start: at, next: end < 0 ? lines.length : end + 1, render: () => "", shows: false };
}

function fenceAt(lines: string[], at: number): Block | null {
  const closing = closingFenceFor(lines[at]);
  if (!closing) return null;
  const [, indentation, , info] = FENCE.exec(lines[at])!;
  const indent = indentation.length;
  let end = at + 1;
  while (end < lines.length && !closing.test(lines[end])) end += 1;
  const body = lines.slice(at + 1, end).map((line) => withoutIndent(line, indent) + "\n").join("");
  const language = info.trim().split(/\s/)[0];
  return { start: at, next: end + 1, render: () => (isDiagram({ language, code: body }) ? diagramBlockHtml(body) : `<pre><code>${escape(body)}</code></pre>`) };
}

function closingFenceFor(line: string): RegExp | null {
  const opening = FENCE.exec(line);
  if (!opening || (opening[2][0] === "`" && opening[3].includes("`"))) return null;
  const fence = opening[2];
  return new RegExp(`^ {0,3}${fence[0] === "`" ? "`" : "~"}{${fence.length},}[ \\t]*$`);
}

function headingAt(lines: string[], at: number): Block | null {
  const heading = HEADING.exec(lines[at]);
  if (!heading) return null;
  const level = heading[1].length;
  const content = inlineHtml(heading[2].replace(/(?:^|[ \t]+)#+[ \t]*$/, "").trim());
  const render = (context: Context) => {
    const anchor = uniqueSlug(slugOf(plainTextOf(content)), context.slugs);
    return `<h${level} data-anchor="${escape(anchor)}">${content}</h${level}>`;
  };
  return { start: at, next: at + 1, render };
}

function ruleAt(lines: string[], at: number): Block | null {
  return RULE.test(lines[at]) ? { start: at, next: at + 1, render: () => "<hr>" } : null;
}

function quoteAt(lines: string[], at: number): Block | null {
  if (!QUOTE.test(lines[at])) return null;
  const inner: string[] = [];
  const lazy = lazyLines();
  let end = at;
  while (end < lines.length) {
    const line = lines[end];
    if (QUOTE.test(line)) inner.push(line.replace(QUOTE, ""));
    else if (!isBlank(line) && lazy.canContinue() && !startsBlock(lines, end)) inner.push(line);
    else break;
    lazy.read(inner.at(-1)!);
    end += 1;
  }
  return { start: at, next: end, render: (context) => `<blockquote>${renderBlocks(inner, { ...context, tight: false })}</blockquote>` };
}

function indentedCodeAt(lines: string[], at: number): Block | null {
  if (!INDENTED_CODE.test(lines[at])) return null;
  let end = at;
  while (end < lines.length && (INDENTED_CODE.test(lines[end]) || isBlank(lines[end]))) end += 1;
  while (isBlank(lines[end - 1])) end -= 1;
  const body = lines.slice(at, end).map((line) => withoutIndent(line, 4) + "\n").join("");
  return { start: at, next: end, render: () => `<pre><code>${escape(body)}</code></pre>` };
}

function paragraphAt(lines: string[], at: number): Block {
  let end = at + 1;
  while (end < lines.length && !isBlank(lines[end]) && !startsBlock(lines, end)) end += 1;
  const text = lines.slice(at, end).map((line) => line.trimStart()).join("\n").trimEnd();
  return { start: at, next: end, render: (context) => (context.tight ? inlineHtml(text) : `<p>${inlineHtml(text)}</p>`) };
}

function startsBlock(lines: string[], at: number): boolean {
  const line = lines[at];
  const item = LIST_ITEM.exec(line);
  const listCanInterrupt = item !== null && (item[6] ?? "").trim() !== "" && (item[3] === undefined || item[3] === "1");
  return HEADING.test(line) || RULE.test(line) || FENCE.test(line) || QUOTE.test(line) || COMMENT_START.test(line)
    || listCanInterrupt || isTableStart(lines, at);
}

function lazyLines(): { canContinue: () => boolean; read: (line: string) => void } {
  let closingFence: RegExp | null = null;
  let inParagraph = false;
  return {
    canContinue: () => inParagraph,
    read(line) {
      const opening = closingFence ? null : closingFenceFor(line);
      if (closingFence && closingFence.test(line)) closingFence = null;
      else if (opening) closingFence = opening;
      inParagraph = !closingFence && !opening && !isBlank(line) && !HEADING.test(line) && !RULE.test(line) && !FENCE.test(line)
        && (inParagraph || !INDENTED_CODE.test(line));
    },
  };
}

// ---- lists -------------------------------------------------------------------------------

interface ListMarker {
  ordered: boolean;
  start: number;
  bullet: string;
  contentIndent: number;
  firstLine: string;
}

function listMarkerOf(line: string): ListMarker | null {
  if (RULE.test(line)) return null;
  const item = LIST_ITEM.exec(line);
  if (!item) return null;
  const [, indent, marker, number, delimiter, spaces = "", rest = ""] = item;
  const markerEnd = indent.length + marker.length;
  const ordered = number !== undefined;
  const base = { ordered, start: ordered ? Number(number) : 1, bullet: ordered ? delimiter : marker };
  if (rest.trim() === "") return { ...base, contentIndent: markerEnd + 1, firstLine: "" };
  if (spaces.length > 4) return { ...base, contentIndent: markerEnd + 1, firstLine: " ".repeat(spaces.length - 1) + rest };
  return { ...base, contentIndent: markerEnd + spaces.length, firstLine: rest };
}

function listAt(lines: string[], at: number): Block | null {
  const first = listMarkerOf(lines[at]);
  if (!first) return null;
  const sameList = (marker: ListMarker | null) => marker !== null && marker.ordered === first.ordered && marker.bullet === first.bullet;
  const items: string[][] = [];
  let loose = false;
  let next = at;
  for (let marker: ListMarker | null = first; sameList(marker); ) {
    const item = itemAt(lines, next, marker!);
    items.push(item.lines);
    next = item.next;
    marker = next < lines.length ? listMarkerOf(lines[next]) : null;
    loose ||= hasBlankBetweenBlocks(item.lines) || (item.endsWithBlank && sameList(marker));
  }
  const tag = first.ordered ? "ol" : "ul";
  const start = first.ordered && first.start !== 1 ? ` start="${first.start}"` : "";
  const render = (context: Context) => {
    const rendered = items.map((item) => listItemHtml(item, { ...context, tight: !loose })).join("");
    return `<${tag}${start}>${rendered}</${tag}>`;
  };
  return { start: at, next, render };
}

interface Item {
  lines: string[];
  next: number;
  endsWithBlank: boolean;
}

function itemAt(lines: string[], at: number, marker: ListMarker): Item {
  const content = [marker.firstLine];
  const lazy = lazyLines();
  lazy.read(marker.firstLine);
  let end = at + 1;
  while (end < lines.length) {
    const line = lines[end];
    const indent = line.length - line.trimStart().length;
    if (isBlank(line)) content.push("");
    else if (indent >= marker.contentIndent) content.push(line.slice(marker.contentIndent));
    else if (lazy.canContinue() && !startsBlock(lines, end) && !listMarkerOf(line)) content.push(line);
    else break;
    lazy.read(content.at(-1)!);
    end += 1;
  }
  let trailingBlanks = 0;
  while (content.length > 1 && isBlank(content.at(-1)!)) {
    content.pop();
    trailingBlanks += 1;
  }
  return { lines: content, next: end, endsWithBlank: trailingBlanks > 0 };
}

function hasBlankBetweenBlocks(content: string[]): boolean {
  const shown = blocksOf(content).filter((block) => block.shows !== false);
  return shown.slice(1).some((block) => isBlank(content[block.start - 1]));
}

function listItemHtml(content: string[], context: Context): string {
  const task = TASK.exec(content[0]);
  if (!task) return `<li>${renderBlocks(content, context)}</li>`;
  const box = `<input type="checkbox" disabled${task[1] === " " ? "" : " checked"}>`;
  const inner = renderBlocks([content[0].slice(task[0].length), ...content.slice(1)], context);
  return `<li class="task">${inner.startsWith("<p>") ? `<p>${box}${inner.slice(3)}` : box + inner}</li>`;
}

// ---- tables ------------------------------------------------------------------------------

const DELIMITER_CELL = /^:?-+:?$/;

function isTableStart(lines: string[], at: number): boolean {
  if (at + 1 >= lines.length || !lines[at].includes("|")) return false;
  const delimiters = cellsOf(lines[at + 1]);
  return delimiters.length > 0 && delimiters.every((cell) => DELIMITER_CELL.test(cell)) && cellsOf(lines[at]).length === delimiters.length;
}

function tableAt(lines: string[], at: number): Block | null {
  if (!isTableStart(lines, at)) return null;
  const alignments = cellsOf(lines[at + 1]).map(alignmentOf);
  const row = (line: string, tag: "th" | "td") => {
    const cells = cellsOf(line);
    return `<tr>${alignments.map((align, column) => `<${tag}${align}>${inlineHtml(cells[column] ?? "")}</${tag}>`).join("")}</tr>`;
  };
  let end = at + 2;
  let body = "";
  while (end < lines.length && !isBlank(lines[end]) && !startsBlock(lines, end)) {
    body += row(lines[end], "td");
    end += 1;
  }
  const html = `<table><thead>${row(lines[at], "th")}</thead>${body ? `<tbody>${body}</tbody>` : ""}</table>`;
  return { start: at, next: end, render: () => html };
}

function cellsOf(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  return trimmed.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

function alignmentOf(delimiter: string): string {
  const left = delimiter.startsWith(":");
  const right = delimiter.endsWith(":");
  if (left && right) return ` class="align-center"`;
  return right ? ` class="align-right"` : "";
}

// ---- inline ------------------------------------------------------------------------------

const PUNCTUATION = /^[\p{P}\p{S}]$/u;
const WHITESPACE = /^\s$/u;
const ESCAPABLE = /^[!-/:-@[-`{-~]$/;
const AUTOLINK = /<([a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^\s<>]*)>/y;
const EMAIL_AUTOLINK = /<([a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*)>/y;
const BARE_URL = /(?:https?:\/\/|www\.)[^\s<]+/iy;
const OPENS_IN_NEW_TAB = /^(?:https?:|mailto:)/i;

interface Delimiter {
  char: string;
  length: number;
  original: number;
  canOpen: boolean;
  canClose: boolean;
  opens: string[];
  closes: string[];
}

type Piece = string | Delimiter;

function inlineHtml(text: string, inLink = false): string {
  const pieces: Piece[] = [];
  let plain = "";
  const flush = () => {
    if (plain) pieces.push(escape(plain));
    plain = "";
  };
  const emit = (html: string) => {
    flush();
    pieces.push(html);
  };
  let at = 0;
  while (at < text.length) {
    const char = text[at];
    const span = char === "`" ? codeSpanAt(text, at) : null;
    const commentEnd = text.startsWith("<!--", at) ? text.indexOf("-->", at + 4) : -1;
    const autolink = char === "<" && !inLink ? autolinkAt(text, at) : null;
    const link = (char === "[" && !inLink) || (char === "!" && text[at + 1] === "[") ? linkAt(text, at) : null;
    const entity = char === "&" ? entityAt(text, at) : null;
    const bareUrl = /[hHwW]/.test(char) && !inLink && startsWord(text, at) ? bareUrlAt(text, at) : null;
    if (char === "\\" && ESCAPABLE.test(text[at + 1] ?? "")) {
      plain += text[at + 1];
      at += 2;
    } else if (char === "\\" && text[at + 1] === "\n") {
      emit("<br>\n");
      at += 2;
    } else if (entity) {
      plain += entity.char;
      at = entity.next;
    } else if (char === "\n") {
      const hardBreak = / {2,}$/.test(plain);
      plain = plain.trimEnd();
      emit(hardBreak ? "<br>\n" : "\n");
      at += 1;
    } else if (char === "`") {
      if (span) emit(`<code>${escape(span.code)}</code>`);
      else plain += char.repeat(runLength(text, at));
      at = span ? span.next : at + runLength(text, at);
    } else if (commentEnd >= 0) {
      at = commentEnd + 3;
    } else if (autolink) {
      emit(linkHtml(autolink.destination, escape(autolink.text)));
      at = autolink.next;
    } else if (link) {
      emit(link.image ? imageHtml(link.destination, link.text, inLink) : linkHtml(link.destination, inlineHtml(link.text, true)));
      at = link.next;
    } else if (bareUrl) {
      emit(linkHtml(bareUrl.destination, escape(bareUrl.text)));
      at = bareUrl.next;
    } else if (char === "*" || char === "_" || char === "~") {
      const length = runLength(text, at);
      flush();
      if (char === "~" && length > 2) plain += char.repeat(length);
      else pieces.push(delimiterAt(text, at, length));
      at += length;
    } else {
      plain += char;
      at += 1;
    }
  }
  flush();
  matchEmphasis(pieces.filter((piece): piece is Delimiter => typeof piece !== "string"));
  return pieces.map((piece) => (typeof piece === "string" ? piece : delimiterHtml(piece))).join("");
}

function runLength(text: string, at: number): number {
  let end = at;
  while (text[end] === text[at]) end += 1;
  return end - at;
}

function codeSpanAt(text: string, at: number): { code: string; next: number } | null {
  const length = runLength(text, at);
  for (let search = at + length; search < text.length; ) {
    const close = text.indexOf("`", search);
    if (close < 0) return null;
    const closeLength = runLength(text, close);
    if (closeLength === length) {
      const code = text.slice(at + length, close).replace(/\n/g, " ");
      const padded = code.length > 2 && code.startsWith(" ") && code.endsWith(" ") && code.trim() !== "";
      return { code: padded ? code.slice(1, -1) : code, next: close + length };
    }
    search = close + closeLength;
  }
  return null;
}

interface Link {
  image: boolean;
  text: string;
  destination: string;
  next: number;
}

function linkAt(text: string, at: number): Link | null {
  const image = text[at] === "!";
  const open = image ? at + 1 : at;
  const close = closingBracketOf(text, open);
  if (close < 0 || text[close + 1] !== "(") return null;
  const target = linkTargetAt(text, close + 2);
  return target && { image, text: text.slice(open + 1, close), destination: target.destination, next: target.next };
}

function closingBracketOf(text: string, open: number): number {
  let depth = 0;
  for (let at = open; at < text.length; at += 1) {
    const char = text[at];
    if (char === "\\") at += 1;
    else if (char === "`") at = (codeSpanAt(text, at)?.next ?? at + runLength(text, at)) - 1;
    else if (char === "[") depth += 1;
    else if (char === "]" && --depth === 0) return at;
  }
  return -1;
}

const LINK_TARGET = /^[ \t]*\n?[ \t]*(?:<([^<>\n]*)>|((?:[^\s()\\]|\\.|\((?:[^\s()\\]|\\.)*\))*))(?:[ \t]*\n?[ \t]*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\)))?[ \t]*\n?[ \t]*\)/;

function linkTargetAt(text: string, at: number): { destination: string; next: number } | null {
  const target = LINK_TARGET.exec(text.slice(at));
  if (!target) return null;
  const destination = (target[1] ?? target[2]).replace(/\\([!-/:-@[-`{-~])/g, "$1");
  return { destination, next: at + target[0].length };
}

function linkHtml(destination: string, content: string): string {
  if (destination.startsWith("#")) return `<a href="${escape(destination)}">${content}</a>`;
  if (!OPENS_IN_NEW_TAB.test(destination)) return content;
  return `<a href="${escape(destination)}" target="_blank" rel="noopener noreferrer">${content}</a>`;
}

function imageHtml(source: string, alt: string, inLink: boolean): string {
  const label = escape(plainTextOf(inlineHtml(alt, true)) || source);
  if (inLink || !/^https?:/i.test(source)) return `<span class="image-link">${label}</span>`;
  return `<a class="image-link" href="${escape(source)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

const ENTITY = /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,31}));/y;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®", trade: "™", deg: "°",
  hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»",
  bull: "•", middot: "·", times: "×", divide: "÷", plusmn: "±", ne: "≠", le: "≤", ge: "≥", larr: "←", rarr: "→",
  uarr: "↑", darr: "↓", harr: "↔", check: "✓", euro: "€", pound: "£", sect: "§", para: "¶",
};

function entityAt(text: string, at: number): { char: string; next: number } | null {
  const entity = stickyMatch(ENTITY, text, at);
  if (!entity) return null;
  const [whole, decimal, hex, name] = entity;
  const char = name !== undefined ? NAMED_ENTITIES[name] : characterOf(decimal !== undefined ? Number(decimal) : parseInt(hex, 16));
  return char === undefined ? null : { char, next: at + whole.length };
}

function characterOf(code: number): string {
  const valid = code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
  return valid ? String.fromCodePoint(code) : "�";
}

interface Autolink {
  destination: string;
  text: string;
  next: number;
}

function autolinkAt(text: string, at: number): Autolink | null {
  const address = stickyMatch(AUTOLINK, text, at);
  if (address) return { destination: address[1], text: address[1], next: at + address[0].length };
  const email = stickyMatch(EMAIL_AUTOLINK, text, at);
  return email && { destination: `mailto:${email[1]}`, text: email[1], next: at + email[0].length };
}

function bareUrlAt(text: string, at: number): Autolink | null {
  const match = stickyMatch(BARE_URL, text, at);
  if (!match) return null;
  const url = trimmedUrl(match[0]);
  return { destination: /^www\./i.test(url) ? `http://${url}` : url, text: url, next: at + url.length };
}

function stickyMatch(pattern: RegExp, text: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at;
  return pattern.exec(text);
}

function startsWord(text: string, at: number): boolean {
  return at === 0 || /[\s*_~(]/.test(text[at - 1]);
}

function trimmedUrl(url: string): string {
  let trimmed = url.replace(/[?!.,:*_~'"]+$/, "");
  while (trimmed.endsWith(")") && count(trimmed, "(") < count(trimmed, ")")) trimmed = trimmed.slice(0, -1).replace(/[?!.,:*_~'"]+$/, "");
  return trimmed;
}

function count(text: string, char: string): number {
  return text.split(char).length - 1;
}

// ---- emphasis, after the CommonMark delimiter rules ----------------------------------------

function delimiterAt(text: string, at: number, length: number): Delimiter {
  const char = text[at];
  const before = text[at - 1] ?? " ";
  const after = text[at + length] ?? " ";
  const leftFlanking = !isWhitespace(after) && (!isPunctuation(after) || isWhitespace(before) || isPunctuation(before));
  const rightFlanking = !isWhitespace(before) && (!isPunctuation(before) || isWhitespace(after) || isPunctuation(after));
  const underscore = char === "_";
  return {
    char,
    length,
    original: length,
    canOpen: leftFlanking && (!underscore || !rightFlanking || isPunctuation(before)),
    canClose: rightFlanking && (!underscore || !leftFlanking || isPunctuation(after)),
    opens: [],
    closes: [],
  };
}

function matchEmphasis(delimiters: Delimiter[]): void {
  delimiters.forEach((closer, closerAt) => {
    while (closer.canClose && closer.length > 0) {
      const openerAt = openerFor(delimiters, closerAt);
      if (openerAt < 0) return;
      const opener = delimiters[openerAt];
      const used = closer.char === "~" ? closer.length : Math.min(2, opener.length, closer.length);
      const tag = closer.char === "~" ? "del" : used === 2 ? "strong" : "em";
      opener.length -= used;
      closer.length -= used;
      opener.opens.unshift(`<${tag}>`);
      closer.closes.push(`</${tag}>`);
      for (const between of delimiters.slice(openerAt + 1, closerAt)) between.canOpen = between.canClose = false;
    }
  });
}

function openerFor(delimiters: Delimiter[], closerAt: number): number {
  const closer = delimiters[closerAt];
  for (let at = closerAt - 1; at >= 0; at -= 1) {
    const opener = delimiters[at];
    if (opener.char !== closer.char || !opener.canOpen || opener.length === 0) continue;
    if (closer.char === "~" ? opener.length !== closer.length : breaksRuleOfThree(opener, closer)) continue;
    return at;
  }
  return -1;
}

function breaksRuleOfThree(opener: Delimiter, closer: Delimiter): boolean {
  const eitherBothWays = opener.canClose || closer.canOpen;
  const sum = opener.original + closer.original;
  return eitherBothWays && sum % 3 === 0 && !(opener.original % 3 === 0 && closer.original % 3 === 0);
}

function delimiterHtml(delimiter: Delimiter): string {
  return delimiter.closes.join("") + escape(delimiter.char.repeat(delimiter.length)) + delimiter.opens.join("");
}

// ---- helpers -----------------------------------------------------------------------------

function isBlank(line: string): boolean {
  return line.trim() === "";
}

function isWhitespace(char: string): boolean {
  return WHITESPACE.test(char);
}

function isPunctuation(char: string): boolean {
  return PUNCTUATION.test(char);
}

function withSpacesForLeadingTabs(line: string): string {
  const indent = /^[ \t]*/.exec(line)![0];
  if (!indent.includes("\t")) return line;
  let column = 0;
  for (const char of indent) column = char === "\t" ? column + 4 - (column % 4) : column + 1;
  return " ".repeat(column) + line.slice(indent.length);
}

function withoutIndent(line: string, width: number): string {
  const indent = line.length - line.trimStart().length;
  return line.slice(Math.min(indent, width));
}

function plainTextOf(html: string): string {
  return html.replace(/<[^>]*>/g, "").replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function slugOf(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "").replace(/ /g, "-");
}

function uniqueSlug(slug: string, seen: Map<string, number>): string {
  let unique = slug;
  while (seen.has(unique)) {
    seen.set(slug, seen.get(slug)! + 1);
    unique = `${slug}-${seen.get(slug)}`;
  }
  seen.set(unique, 0);
  return unique;
}
