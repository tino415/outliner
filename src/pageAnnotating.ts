import { ANNOTATE, AnnotatedText, AnnotatedTextListeners, Highlight, wordsAt } from "./annotating";
import { sequencesFor } from "./keys";
import { BLOCKS, TextRange, UNREAD, rangeOfPassage } from "./passages";

/*
 * Comments on the page of an open HTML file (doc/adr/0127). The app cannot
 * reach into the sandboxed frame, so a script the viewer puts ahead of the
 * page reads its text and selection and paints the highlights, and the two
 * talk by messages. The page's own scripts can forge every message to the
 * app, so each is checked and none of them saves anything; the page is told
 * where its commented words are, never a comment or an item's id.
 */

type FromPage =
  | { type: "page-text"; version: number; text: string }
  | { type: "page-selection"; version: number; span: TextRange | null }
  | { type: "page-tap"; drawing: number; marks: number[] }
  | { type: "page-annotate" };

type ToPage =
  | { type: "page-marks"; version: number; drawing: number; marks: (TextRange & { current: boolean })[] }
  | { type: "page-keys"; sequences: string[] }
  | { type: "page-clear-selection" };

interface PageText {
  version: number;
  text: string;
}

/** The highlights last sent to the page, which names a tapped one by its place among them. */
interface Drawing {
  number: number;
  ids: string[];
}

export function annotatedPage(frame: HTMLIFrameElement): AnnotatedText {
  let page: PageText | null = null;
  let selected: TextRange | null = null;
  let highlights: Highlight[] = [];
  let drawing: Drawing = { number: 0, ids: [] };

  const send = (message: ToPage) => frame.contentWindow?.postMessage(message, "*");

  const draw = (next: Highlight[]) => {
    highlights = next;
    if (!page) return;
    const { version, text } = page;
    const found = highlights.flatMap(({ id, passage, current }) => {
      const range = rangeOfPassage(text, passage);
      return range ? [{ id, mark: { ...range, current } }] : [];
    });
    drawing = { number: drawing.number + 1, ids: found.map(({ id }) => id) };
    send({ type: "page-marks", version, drawing: drawing.number, marks: found.map(({ mark }) => mark) });
  };

  const markCurrent = (ids: string[]) => {
    if (highlights.some(({ id, current }) => current !== ids.includes(id))) draw(highlights.map((highlight) => ({ ...highlight, current: ids.includes(highlight.id) })));
  };

  const obey = (message: FromPage, { selectionChanged, tapped, annotateKeyed }: AnnotatedTextListeners) => {
    switch (message.type) {
      case "page-text":
        page = { version: message.version, text: message.text };
        selected = null;
        send({ type: "page-keys", sequences: sequencesFor(ANNOTATE) });
        return draw(highlights);
      case "page-selection":
        selected = message.span;
        return selectionChanged();
      case "page-tap":
        return tapped(message.marks.map((mark) => drawing.ids[mark]));
      case "page-annotate":
        return annotateKeyed();
    }
  };

  /** Firefox drops a move of focus into the frame that is made while a key is being handled. */
  const focusOnceTheKeyIsHandled = () => setTimeout(() => frame.focus({ preventScroll: true }));

  return {
    selectedWords: () => page && selected && wordsAt(page.text, selected),
    clearSelection: () => send({ type: "page-clear-selection" }),
    draw,
    markCurrent,
    focus: focusOnceTheKeyIsHandled,
    listen: (listeners) => {
      const onMessage = (event: MessageEvent) => {
        if (event.source === frame.contentWindow && isMessageOfPage(event.data, page, drawing)) obey(event.data, listeners);
      };
      window.addEventListener("message", onMessage);
      return () => window.removeEventListener("message", onMessage);
    },
  };
}

function isMessageOfPage(data: unknown, page: PageText | null, drawing: Drawing): data is FromPage {
  if (typeof data !== "object" || data === null) return false;
  const message = data as Record<string, unknown>;
  switch (message.type) {
    case "page-text":
      return typeof message.text === "string" && isWholeNumber(message.version);
    case "page-selection":
      return page !== null && message.version === page.version && (message.span === null || isRangeWithin(message.span, page.text.length));
    case "page-tap":
      return message.drawing === drawing.number && Array.isArray(message.marks) && message.marks.every((mark) => isWholeNumber(mark) && mark < drawing.ids.length);
    case "page-annotate":
      return true;
    default:
      return false;
  }
}

function isRangeWithin(span: unknown, length: number): span is TextRange {
  if (typeof span !== "object" || span === null) return false;
  const { start, end } = span as Record<string, unknown>;
  return isWholeNumber(start) && isWholeNumber(end) && start < end && end <= length;
}

function isWholeNumber(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

// ---- inside the frame ----------------------------------------------------------------------

export const PAGE_ANNOTATING_STYLE =
  "::highlight(outliner-comment) { background-color: #fdf1c4; color: #1c1c1c; }" +
  "::highlight(outliner-comment-current) { background-color: #fbe38e; color: #1c1c1c; }";

const BLOCKS_IN_PAGE = [...BLOCKS, "ADDRESS", "ASIDE", "CAPTION", "FIELDSET", "FOOTER", "FORM", "HEADER", "LEGEND", "MAIN", "NAV", "TFOOT"];
const UNREAD_IN_PAGE = [...UNREAD, "NOSCRIPT", "TEXTAREA", "SELECT"];
const REDRAWN_AFTER_MS = 150;
const REDRAWN_AT_LATEST_AFTER_MS = 1000;

export const PAGE_ANNOTATING_SCRIPT = `
(() => {
  const { parent, Text, Element, Highlight, CSS } = window;
  const blocks = new Set(${JSON.stringify(BLOCKS_IN_PAGE)});
  const unread = new Set(${JSON.stringify(UNREAD_IN_PAGE)});
  const post = (message) => parent.postMessage(message, "*");

  let shown = { text: "", parts: [] };
  let stale = true;
  let version = 0;
  let drawing = 0;
  let marks = [];
  let painted = [];

  const readText = () => {
    const read = { text: "", parts: [] };
    const readChildren = (node) => {
      for (const child of node.childNodes) {
        if (child instanceof Text) {
          read.parts.push({ node: child, start: read.text.length });
          read.text += child.data;
        } else if (child instanceof Element && !unread.has(child.tagName)) {
          const block = blocks.has(child.tagName);
          if (block) read.text += "\\n";
          readChildren(child);
          if (block) read.text += "\\n";
        }
      }
    };
    if (document.body) readChildren(document.body);
    return read;
  };

  const postTextIfChanged = () => {
    if (!stale) return;
    stale = false;
    const before = shown.text;
    shown = readText();
    if (version > 0 && shown.text === before) return paint();
    version++;
    post({ type: "page-text", version, text: shown.text });
    if (selectedSpan()) postSelection();
  };

  const postSelection = () => post({ type: "page-selection", version, span: selectedSpan() });

  const selectedSpan = () => {
    const selection = document.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    const inside = shown.parts.filter(({ node }) => range.intersectsNode(node));
    if (inside.length === 0) return null;
    const first = inside[0];
    const last = inside[inside.length - 1];
    const start = first.start + (first.node === range.startContainer ? range.startOffset : 0);
    const end = last.start + (last.node === range.endContainer ? range.endOffset : last.node.length);
    return start < end ? { start, end } : null;
  };

  const paint = () => {
    if (!CSS.highlights) return;
    painted = marks.map(rangesOf);
    for (const range of painted.flat()) range.startContainer.parentElement.addEventListener("click", makesATapClickOnIOS);
    const rangesWhere = (current) => painted.filter((_, mark) => marks[mark].current === current).flat();
    CSS.highlights.set("outliner-comment", new Highlight(...rangesWhere(false)));
    CSS.highlights.set("outliner-comment-current", Object.assign(new Highlight(...rangesWhere(true)), { priority: 1 }));
  };

  const makesATapClickOnIOS = () => {};

  const rangesOf = ({ start, end }) =>
    shown.parts.flatMap(({ node, start: from }) => {
      const first = Math.max(start - from, 0);
      const last = Math.min(end - from, node.length);
      if (first >= last) return [];
      const range = document.createRange();
      range.setStart(node, first);
      range.setEnd(node, last);
      return [range];
    });

  const isUnder = (event, range) =>
    event.target.contains(range.startContainer) &&
    [...range.getClientRects()].some(({ left, right, top, bottom }) => event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom);

  let redraw;
  let changedSince = 0;
  new MutationObserver(() => {
    if (!stale) changedSince = Date.now();
    stale = true;
    clearTimeout(redraw);
    redraw = setTimeout(postTextIfChanged, Math.min(${REDRAWN_AFTER_MS}, changedSince + ${REDRAWN_AT_LATEST_AFTER_MS} - Date.now()));
  }).observe(document, { childList: true, characterData: true, subtree: true });
  addEventListener("DOMContentLoaded", postTextIfChanged);
  addEventListener("load", postTextIfChanged);

  document.addEventListener("selectionchange", () => {
    const redrawn = stale;
    postTextIfChanged();
    if (selectedSpan() || !redrawn) postSelection();
  });

  let readerPressed = false;
  addEventListener("pointerdown", () => (readerPressed = true), true);
  addEventListener("click", (event) => {
    if (!readerPressed) return;
    readerPressed = false;
    const selection = document.getSelection();
    if (selection && !selection.isCollapsed) return;
    post({ type: "page-tap", drawing, marks: [...painted.keys()].filter((mark) => painted[mark].some((range) => isUnder(event, range))) });
  }, true);

  addEventListener("message", ({ source, data }) => {
    if (source !== parent) return;
    if (data.type === "page-marks" && data.version === version) {
      ({ drawing, marks } = data);
      paint();
    }
    if (data.type === "page-keys") sequences = data.sequences;
    if (data.type === "page-clear-selection") document.getSelection()?.removeAllRanges();
  });

  let sequences = [];
  let pressed = "";

  const chordOf = (event) => {
    const position = /^Key[A-Z]$/.test(event.code) || (event.altKey && /^Digit[0-9]$/.test(event.code)) ? event.code.slice(-1) : "";
    const key = /^[a-z0-9]$/i.test(event.key) ? event.key : position;
    if (!key) return null;
    const held = [event.ctrlKey && "Ctrl", event.metaKey && "Cmd", event.altKey && "Alt"].filter(Boolean);
    return [...held, event.shiftKey ? key.toUpperCase() : key.toLowerCase()].join("+");
  };

  const takeKey = (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  addEventListener("keydown", (event) => {
    if (event.isComposing || ["Shift", "Control", "Meta", "Alt", "AltGraph", "CapsLock"].includes(event.key)) return;
    if (pressed && event.key === "Escape") {
      pressed = "";
      return takeKey(event);
    }
    const chord = chordOf(event);
    const leadsOn = (keys) => sequences.some((sequence) => sequence === keys || sequence.startsWith(keys + " "));
    pressed = [pressed && pressed + " " + chord, chord].find((keys) => keys && leadsOn(keys)) ?? "";
    if (!pressed) return;
    takeKey(event);
    if (!sequences.includes(pressed)) return;
    pressed = "";
    post({ type: "page-annotate" });
  }, true);
  for (const type of ["mousedown", "focusin", "blur"]) addEventListener(type, () => (pressed = ""), true);
})();`;
