import { Doc, ItemId, titleWithTags } from "./model";
import { AttachmentTitle, attachmentTitle, showsInPlace } from "./attachmentTitle";
import { codeNodeOf } from "./codeNodes";
import { typeOf } from "./nodeTypes";
import { closingFenceOf, isSealed } from "./notes";
import { linksAsTitles } from "./references";
import { spokenText } from "./inline";
import { renderMarkdown } from "./markdown";
import { liveMirrorTarget } from "./mirrors";

/*
 * An item, everything under it and an open text file, read aloud by the
 * browser's own voice in English (doc/adr/0116). Nothing runs on the server,
 * so the reading stops where the browser stops speaking: a locked phone or an
 * app in the background.
 */

export interface Spoken {
  item: ItemId | null;
  text: string;
}

/** An attachment child, read once its file is loaded. */
export interface FileToRead {
  item: ItemId;
  file: AttachmentTitle;
}

export type Part = Spoken | FileToRead;

export const CODE_SKIPPED = "Code skipped.";
export const TABLE_SKIPPED = "Table skipped.";
export const PRIVATE_SKIPPED = "Private item skipped.";
export const NOT_LOADED = "Attachment not loaded.";

// ---- what is read ------------------------------------------------------------------------

export function scriptOf(doc: Doc, id: ItemId, showCompleted: boolean): Part[] {
  return scriptUnder(doc, id, showCompleted, new Set());
}

/** A mirror reads as its target, every part on the mirror's row; a mirror met again inside its own target is not read twice. */
function scriptUnder(doc: Doc, id: ItemId, showCompleted: boolean, mirrored: ReadonlySet<ItemId>): Part[] {
  const target = liveMirrorTarget(doc, id);
  if (target) return mirrored.has(target) ? [] : scriptUnder(doc, target, showCompleted, new Set([...mirrored, target])).map((part) => ({ ...part, item: id }));
  const item = doc.items[id];
  const attachment = attachmentTitle(item.text);
  const own: Part[] = attachment ? [showsInPlace(attachment) ? { item: id, text: attachment.name } : { item: id, file: attachment }] : spokenItem(doc, id);
  if (isSealed(item.note) || typeOf(item)?.name === "query") return own;
  const children = item.children.filter((child) => showCompleted || !doc.items[child].completed);
  return [...own, ...children.flatMap((child) => scriptUnder(doc, child, showCompleted, mirrored))];
}

function spokenItem(doc: Doc, id: ItemId): Spoken[] {
  const item = doc.items[id];
  const title = spokenLine(doc, titleWithTags(item));
  const rest = isSealed(item.note) ? [PRIVATE_SKIPPED] : codeNodeOf(item) ? [CODE_SKIPPED] : typeOf(item)?.name === "query" ? [] : spokenNote(doc, item.note);
  const text = [title, ...rest].filter((line) => line.trim() !== "").join("\n");
  return text ? [{ item: id, text }] : [];
}

const PROPERTY_LINE = /^\s*:[\p{L}\p{N}_-]+:/u;
const FENCE = /^\s*```/;
const BLOCK_MARKER = /^\s*(?:[-*+]\s+|\d+[.)]\s+|#{1,6}\s+|>\s?)/;

function spokenNote(doc: Doc, note: string): string[] {
  const lines = note.split("\n");
  const spoken: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    if (FENCE.test(lines[index])) {
      spoken.push(CODE_SKIPPED);
      const close = closingFenceOf(lines, index);
      index = close === -1 ? lines.length : close;
    } else if (!PROPERTY_LINE.test(lines[index])) spoken.push(spokenLine(doc, lines[index].replace(BLOCK_MARKER, "")));
  }
  return spoken;
}

function spokenLine(doc: Doc, text: string): string {
  return spokenText(linksAsTitles(doc, text)).trim();
}

/** A markdown file as its parts: one per heading, paragraph or list item; code and tables are announced. */
export function speechOfMarkdown(source: string): string[] {
  const parts: string[] = [];
  const open: { tag: string; text: string; silent: boolean }[] = [];
  const emit = (text: string) => {
    const spoken = text.replace(/\s+/g, " ").trim();
    if (spoken) parts.push(spoken);
  };
  for (const [, closing, tag, attributes, text] of renderMarkdown(source).matchAll(MARKUP)) {
    const silent = open.some((block) => block.silent);
    if (text !== undefined) {
      if (!silent && open.length) open[open.length - 1].text += decoded(text);
    } else if (!READ_BLOCKS.has(tag) && !SKIPPED_BLOCKS.has(tag)) {
      if (tag === "br" && open.length) open[open.length - 1].text += " ";
    } else if (closing) {
      const block = open.pop()!;
      if (!block.silent) emit(block.text);
    } else {
      if (open.length) {
        emit(open[open.length - 1].text);
        open[open.length - 1].text = "";
      }
      if (!silent && SKIPPED_BLOCKS.has(tag) && !attributes.includes("front-matter")) parts.push(tag === "table" ? TABLE_SKIPPED : CODE_SKIPPED);
      open.push({ tag, text: "", silent: SKIPPED_BLOCKS.has(tag) });
    }
  }
  return parts;
}

const MARKUP = /<(\/?)([a-z][a-z0-9]*)([^>]*)>|([^<]+)/g;
const READ_BLOCKS = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "p", "li"]);
const SKIPPED_BLOCKS = new Set(["pre", "table"]);

function decoded(html: string): string {
  return html.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)));
}

/** A plain text file as its paragraphs. */
export function speechOfText(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

const CHUNK_UNDER = 200;

/** A part as sentences short enough for a voice that cuts a long utterance off. */
export function chunks(text: string): string[] {
  return text
    .split(/\n|(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
    .flatMap((sentence) => (sentence.length < CHUNK_UNDER ? [sentence] : byWords(sentence)));
}

function byWords(sentence: string): string[] {
  const pieces: string[] = [];
  let piece = "";
  for (const word of sentence.split(/\s+/).flatMap(shortEnough)) {
    if (piece && piece.length + 1 + word.length >= CHUNK_UNDER) {
      pieces.push(piece);
      piece = "";
    }
    piece = piece ? `${piece} ${word}` : word;
  }
  return piece ? [...pieces, piece] : pieces;
}

function shortEnough(word: string): string[] {
  const pieces: string[] = [];
  for (let at = 0; at < word.length; at += CHUNK_UNDER - 1) pieces.push(word.slice(at, at + CHUNK_UNDER - 1));
  return pieces;
}

// ---- the player --------------------------------------------------------------------------

export interface Reading {
  part: Spoken;
  index: number;
  total: number;
  paused: boolean;
  /** The file being read in the viewer, or null for items. */
  source: string | null;
  /** Why the voice stopped, as the browser named it, until Resume or Skip. */
  failure: SpeechSynthesisErrorCode | null;
}

type Loader = (file: FileToRead) => Promise<Spoken[]>;

interface Playing {
  id: number;
  parts: Part[];
  index: number;
  chunks: string[];
  chunk: number;
  paused: boolean;
  source: string | null;
  failure: SpeechSynthesisErrorCode | null;
  defaultVoice: boolean;
  load: Loader;
}

let playing: Playing | null = null;
let readings = 0;
/** Bumped whenever speech is cut short, so the end of an utterance spoken before does not move the reading on. */
let turn = 0;
const listeners: (() => void)[] = [];

export function canReadAloud(): boolean {
  return typeof globalThis.speechSynthesis !== "undefined" && typeof globalThis.SpeechSynthesisUtterance !== "undefined";
}

export function onReadingChange(listener: () => void): void {
  listeners.push(listener);
}

export function readingNow(): Reading | null {
  const part = playing?.parts[playing.index];
  if (!playing || !part) return null;
  const spoken = "text" in part ? part : { item: part.item, text: part.file.name };
  return { part: spoken, index: playing.index, total: playing.parts.length, paused: playing.paused, source: playing.source, failure: playing.failure };
}

/** Starts reading, in place of any reading before; returns the reading's id. */
export function readAloud(parts: Part[], { source = null, load = notLoaded }: { source?: string | null; load?: Loader } = {}): number {
  stopReading();
  const id = ++readings;
  if (parts.length === 0) return id;
  playing = { id, parts: [...parts], index: 0, chunks: [], chunk: 0, paused: false, source, failure: null, defaultVoice: false, load };
  keepScreenOn();
  void startPart();
  return id;
}

async function notLoaded(file: FileToRead): Promise<Spoken[]> {
  return [{ item: file.item, text: `${file.file.name}. ${NOT_LOADED}` }];
}

export function pauseReading(): void {
  if (!playing || playing.paused) return;
  cutSpeech();
  playing.paused = true;
  letScreenSleep();
  changed();
}

/** Starts the interrupted sentence again, or the part when it was still loading. */
export function resumeReading(): void {
  if (!playing || !playing.paused) return;
  playing.paused = false;
  if (playing.failure) playing.defaultVoice = false;
  playing.failure = null;
  keepScreenOn();
  changed();
  if (playing.chunks.length === 0) void startPart();
  else speakChunk(++turn);
}

export function skipReading(): void {
  if (!playing) return;
  cutSpeech();
  playing.index += 1;
  if (playing.paused) keepScreenOn();
  playing.paused = false;
  playing.failure = null;
  void startPart();
}

export function stopReading(id?: number): void {
  if (!playing || (id !== undefined && playing.id !== id)) return;
  cutSpeech();
  playing = null;
  letScreenSleep();
  changed();
}

async function startPart(): Promise<void> {
  const now = playing;
  if (!now) return;
  const myTurn = ++turn;
  now.chunks = [];
  now.chunk = 0;
  const part = now.parts[now.index];
  if (!part) return stopReading();
  if (!("text" in part)) {
    changed();
    const spoken = await now.load(part).catch(() => notLoaded(part));
    if (myTurn !== turn) return;
    now.parts.splice(now.index, 1, ...spoken);
    return startPart();
  }
  now.chunks = chunks(part.text);
  changed();
  speakChunk(myTurn);
}

function speakChunk(myTurn: number): void {
  const now = playing;
  if (!now || now.paused || myTurn !== turn) return;
  const text = now.chunks[now.chunk];
  if (text === undefined) {
    now.index += 1;
    return void startPart();
  }
  const utterance = new SpeechSynthesisUtterance(text);
  if (now.defaultVoice) inDefaultVoice(utterance);
  else inEnglish(utterance);
  const next = () => {
    if (myTurn !== turn) return;
    now.chunk += 1;
    speakChunk(myTurn);
  };
  utterance.onend = next;
  utterance.onerror = (event) => {
    if (CUT_SHORT.has(event.error)) return next();
    if (myTurn !== turn) return;
    if (NO_SUCH_VOICE.has(event.error) && !now.defaultVoice) {
      now.defaultVoice = true;
      return speakChunk(++turn);
    }
    now.failure = event.error;
    pauseReading();
  };
  speechSynthesis.speak(utterance);
}

const CUT_SHORT = new Set<SpeechSynthesisErrorCode>(["interrupted", "canceled"]);
const NO_SUCH_VOICE = new Set<SpeechSynthesisErrorCode>(["language-unavailable", "voice-unavailable", "synthesis-failed"]);

function inEnglish(utterance: SpeechSynthesisUtterance): void {
  const voice = englishVoice(speechSynthesis.getVoices());
  utterance.lang = voice ? languageOf(voice) : US_ENGLISH;
  if (voice && voice.lang !== US_ENGLISH) utterance.voice = voice;
}

function inDefaultVoice(utterance: SpeechSynthesisUtterance): void {
  const voice = speechSynthesis.getVoices().find((each) => each.default);
  if (!voice) return;
  utterance.voice = voice;
  utterance.lang = languageOf(voice);
}

const US_ENGLISH = "en-US";

export function englishVoice(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  const english = voices.filter((voice) => /^en(-|$)/i.test(languageOf(voice)));
  return english.find((voice) => voice.default) ?? english.find((voice) => languageOf(voice).toLowerCase() === "en-us") ?? english[0];
}

/** Android names a language `en_US`. */
function languageOf(voice: SpeechSynthesisVoice): string {
  return voice.lang.replace("_", "-");
}

function cutSpeech(): void {
  turn += 1;
  speechSynthesis.cancel();
}

function changed(): void {
  for (const listener of listeners) listener();
}

// ---- the screen stays on while reading ---------------------------------------------------

let wakeLock: Promise<WakeLockSentinel | null> | null = null;

function keepScreenOn(): void {
  if (wakeLock || !("wakeLock" in navigator)) return;
  wakeLock = navigator.wakeLock.request("screen").catch(() => null);
}

function letScreenSleep(): void {
  const held = wakeLock;
  wakeLock = null;
  void held?.then((sentinel) => sentinel?.release()).catch(() => {});
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") wakeLock = null;
    else if (playing && !playing.paused) keepScreenOn();
  });
}
