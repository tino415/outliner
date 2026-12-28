/*
 * Renders an item's raw text as HTML whose textContent is exactly the raw
 * text: markdown markers stay in the DOM inside `.md` spans, which CSS hides
 * until the item is being edited. Caret offsets therefore mean the same thing
 * in the rendered and the raw form.
 */

import { kindOf } from "./kinds";
import type { Item } from "./model";
import { FileItem, fileOf } from "./fileItems";
import { SEALED_NOTE, closingFenceOf } from "./notes";
import { DATE_WRITTEN, dateLabel, inReaderZone, readWrittenDate, today } from "./dates";

/** A tag starts a line, or follows a space or an opening bracket, and has a letter: not `.#flake`, `a#b` or `#123`. */
const TAG = String.raw`(?<=^|[\s(\[])#(?=[\p{N}_-]*\p{L})[\p{L}\p{N}_-]*[\p{L}\p{N}_]`;

/** The tags written in `text`, without their #. */
export function tagsWritten(text: string): string[] {
  return [...text.matchAll(new RegExp(TAG, "gu"))].map((match) => match[0].slice(1));
}

/** `line` without the tags written in it, one space left where each was, and the tags without their #. Tags inside code, links and references stay. */
export function takeTags(line: string): { rest: string; tags: string[] } {
  const tags: string[] = [];
  let rest = "";
  let last = 0;
  for (const match of line.matchAll(TOKEN)) {
    if (!match.groups!.tag || /[(\[]/.test(line[match.index! - 1] ?? "")) continue;
    tags.push(match[0].slice(1));
    rest += line.slice(last, match.index).replace(/[ \t]+$/, "");
    last = match.index! + match[0].length;
  }
  if (tags.length === 0) return { rest: line, tags };
  const indent = /^[ \t]*/.exec(line)![0];
  return { rest: `${indent}${(rest + line.slice(last)).trim()}`, tags };
}

/** A file's name keeps a # written in it: only the tags after the name are taken. */
export function takeTagsAfterName(name: string): { rest: string; tags: string[] } {
  const tags: string[] = [];
  let rest = name;
  for (let last = LAST_TAG.exec(rest); last; last = LAST_TAG.exec(rest)) {
    tags.unshift(last[2].slice(1));
    rest = last[1];
  }
  return { rest, tags };
}

const LAST_TAG = new RegExp(`^(.*\\S)\\s+(${TAG})\\s*$`, "u");

const URL_PATTERN = String.raw`https?:\/\/[^\s<]*[^\s<.,;:!?)\]'"]`;

/** The URL a value is made of, when it is nothing else. */
export function onlyUrl(value: string): string | undefined {
  return WHOLE_URL.test(value) ? value : undefined;
}

/** The address a title is made of, when it is nothing else. No prose follows it, so it may end in a bracket or a dot. */
export function onlyAddress(title: string): string | null {
  const written = title.trim();
  return /^https?:\/\/[^\s/]\S*$/i.test(written) ? written : null;
}

const WHOLE_URL = new RegExp(`^${URL_PATTERN}$`);

const TOKEN = new RegExp(
  [
    String.raw`(?<code>\x60[^\x60\n]+\x60)`,
    String.raw`(?<bold>\*\*[^*\n]+\*\*)`,
    String.raw`(?<italic>(?<![\w*])\*[^*\s](?:[^*\n]*[^*\s])?\*(?![\w*]))`,
    String.raw`(?<ref>\[\[[^\[\]\n]+\](?:\[[^\[\]\n]+\])?\])`,
    String.raw`(?<mdlink>\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))`,
    `(?<url>${URL_PATTERN})`,
    `(?<date>${DATE_WRITTEN})`,
    String.raw`(?<escaped>\\(?=#))`,
    `(?<tag>${TAG})`,
  ].join("|"),
  "gu",
);

export function renderInline(text: string, dates: "as chips" | "as text" = "as chips"): string {
  let html = "";
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    html += escape(text.slice(last, match.index));
    html += dates === "as text" && match.groups!.date ? escape(match[0]) : renderToken(match.groups!, match[0]);
    last = match.index! + match[0].length;
  }
  return html + escape(text.slice(last));
}

/** An item's own text: its kind as a badge (doc/adr/0027), then the rest inline. */
export function renderItemText(text: string): string {
  const kind = kindOf(text);
  if (kind === null) return renderInline(text);
  const badge = `<span class="kind" data-kind="${escape(kind)}">${escape(kind)}${marker(":")}</span>`;
  return badge + renderInline(text.slice(kind.length + 1));
}

/** What an item's row shows of its text: a file as its picture, its player or its name, any other item its text (doc/adr/0133). */
export function renderTextOf(item: Item): string {
  const file = fileOf(item);
  return file ? renderFile(file) : renderItemText(item.text);
}

function renderFile({ id, name, image, video }: FileItem): string {
  const shown = image ? "att-is-image" : video ? "att-is-file att-is-video" : "att-is-file";
  const named = `data-att="${escape(id)}" data-name="${escape(name)}"`;
  const preview = image
    ? `<img class="att-image" ${named} alt="${escape(name)}" contenteditable="false">`
    : video
      ? `<video class="att-video" ${named} aria-label="${escape(name)}" controls playsinline preload="metadata" contenteditable="false"></video>`
      : "";
  return `<span class="att ${shown}" ${named}><span class="att-label">${escape(name)}</span>${preview}</span>`;
}

function renderToken(groups: Record<string, string | undefined>, raw: string): string {
  if (groups.code) return wrapped("code", raw, 1);
  if (groups.bold) return wrapped("strong", raw, 2);
  if (groups.italic) return wrapped("em", raw, 1);
  if (groups.ref) {
    const [, target, label] = /^\[\[([^\]]+)\](?:\[([^\]]+)\])?\]$/.exec(raw)!;
    const opening = label === undefined ? "[[" : `[[${target}][`;
    const shown = label ?? target;
    return `${marker(opening)}<span class="ref" data-ref="${escape(target)}">${escape(shown)}</span>${marker("]]")}`;
  }
  if (groups.mdlink) {
    const [, label, url] = /^\[([^\]]+)\]\((.+)\)$/.exec(raw)!;
    return `${marker("[")}<a class="link" href="${escape(url)}" target="_blank" rel="noopener">${escape(label)}</a>${marker(`](${url})`)}`;
  }
  if (groups.url) return `<a class="link" href="${escape(raw)}" target="_blank" rel="noopener">${escape(raw)}</a>`;
  if (groups.date) return dateChip(raw);
  if (groups.escaped) return marker(raw);
  if (groups.tag) return `<span class="tag" data-tag="${escape(raw.toLowerCase())}"><span class="tag-hash">#</span>${escape(raw.slice(1))}</span>`;
  return escape(raw);
}

function wrapped(tag: string, raw: string, markerLength: number): string {
  const open = raw.slice(0, markerLength);
  const inner = raw.slice(markerLength, raw.length - markerLength);
  return `<${tag}>${marker(open)}${escape(inner)}${marker(open)}</${tag}>`;
}

/** The ISO text stays in the DOM and shows while editing; otherwise the chip shows its label (doc/adr/0036). */
function dateChip(raw: string): string {
  const read = readWrittenDate(raw);
  if (!read) return escape(raw);
  const written = inReaderZone(read);
  const now = today();
  const when = written.day < now ? " past" : written.day === now ? " today" : "";
  return `<span class="date${when}" data-date="${escape(raw)}" data-label="${escape(dateLabel(written, now))}"><span class="date-raw">${escape(raw)}</span></span>`;
}

function marker(text: string): string {
  return `<span class="md">${escape(text)}</span>`;
}

const PROPERTY = /^(\s*)(:)([\p{L}\p{N}_-]+)(:[ \t]*)(.*)$/u;

const FENCE = /^\s*```/;

/**
 * A note: like item text, but `:key: value` lines show as a key and a value
 * (doc/adr/0020), and lines between ``` fences as a code block (doc/adr/0021).
 */
export function renderNote(note: string): string {
  const sealed = SEALED_NOTE.exec(note);
  if (sealed) return `<span class="sealed" data-key="${escape(sealed[1])}">${marker(note)}</span>`;
  const lines = note.split("\n");
  let html = "";
  for (let index = 0; index < lines.length; index++) {
    const close = FENCE.test(lines[index]) ? closingFenceOf(lines, index) : null;
    const fenceEnd = close === -1 ? lines.length - 1 : close;
    const end = fenceEnd ?? index;
    const lineBreak = end < lines.length - 1 ? "\n" : "";
    html +=
      fenceEnd === null
        ? renderNoteLine(lines[index], lineBreak)
        : renderCodeBlock(lines.slice(index, end + 1), close !== -1) + lineBreak;
    index = end;
  }
  return html;
}

/** The code of a code node: no markers, no formatting, no tags (doc/adr/0114). */
export function renderCode(code: string): string {
  return escape(code);
}

/** The line that closes the fence opened at `start`, or the last line when it is never closed. */
function renderCodeBlock(lines: string[], closed: boolean): string {
  const [opening, ...rest] = lines;
  const code = closed ? rest.slice(0, -1) : rest;
  const closing = closed ? marker((code.length ? "\n" : "") + rest.at(-1)!) : "";
  const language = opening.trim().slice(3).trim();
  return (
    `<span class="code-block"${language ? ` data-language="${escape(language)}"` : ""}>` +
    `${marker(opening + (rest.length ? "\n" : ""))}<code>${escape(code.join("\n"))}</code>${closing}</span>`
  );
}

function renderNoteLine(line: string, lineBreak: string): string {
  const property = PROPERTY.exec(line);
  if (!property) return renderInline(line) + lineBreak;
  const [, lead, opening, key, separator, value] = property;
  return (
    `<span class="prop-line" data-key="${escape(key.toLowerCase())}">${escape(lead)}<span class="prop">` +
    `${marker(opening)}<span class="prop-key">${escape(key)}</span>${marker(separator)}<span class="prop-value">${renderInline(value)}</span>` +
    `</span>${lineBreak}</span>`
  );
}

/** The text as a reader sees it, without markdown markers: for breadcrumbs, titles and labels. */
export function plainText(text: string): string {
  const container = document.createElement("div");
  container.innerHTML = renderInline(text);
  container.querySelectorAll(".md").forEach((marker) => marker.remove());
  return container.textContent ?? "";
}

/** The text as a reader hears it: like plainText, with a tag's # dropped and a date as its chip shows it. */
export function spokenText(text: string): string {
  let spoken = "";
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    spoken += text.slice(last, match.index) + spokenToken(match.groups!, match[0]);
    last = match.index! + match[0].length;
  }
  return spoken + text.slice(last);
}

function spokenToken(groups: Record<string, string | undefined>, raw: string): string {
  if (groups.code) return raw.slice(1, -1);
  if (groups.bold) return raw.slice(2, -2);
  if (groups.italic) return raw.slice(1, -1);
  if (groups.ref) {
    const [, target, label] = /^\[\[([^\]]+)\](?:\[([^\]]+)\])?\]$/.exec(raw)!;
    return label ?? target;
  }
  if (groups.mdlink) return /^\[([^\]]+)\]/.exec(raw)![1];
  if (groups.date) return spokenDate(raw);
  if (groups.escaped) return "";
  if (groups.tag) return raw.slice(1);
  return raw;
}

function spokenDate(raw: string): string {
  const read = readWrittenDate(raw);
  return read ? dateLabel(inReaderZone(read), today()) : raw;
}

export function shortLabel(text: string, length: number): string {
  const plain = plainText(text).trim();
  return plain.length > length ? `${plain.slice(0, length - 1).trimEnd()}…` : plain;
}

export function itemLabel(text: string, length: number): string {
  return shortLabel(text, length) || "Untitled";
}

export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

export function escape(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}
