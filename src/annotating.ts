import { commitAndRender, doc } from "./app";
import { toast } from "./chrome";
import { escape } from "./inline";
import { shortcutFor } from "./keys";
import { ItemId, insertChild, newChildIndex, setFlags } from "./model";
import { zoomTo } from "./navigation";
import { isAnnotation } from "./nodeTypes";
import { LONGEST_PASSAGE, TextRange, passageAt, rangeOfPassage } from "./passages";
import { MAX_TITLE_LENGTH, TITLE_COUNTER_FROM } from "./writingRules";

/*
 * Comments on the words of an open markdown or text file (doc/adr/0120). A
 * comment is a child of the file's item, typed `annotation`, with the words
 * in `on`. A strip at the bottom of the viewer starts one while words are
 * selected, turns into its field, and shows the comments of a tapped
 * highlight. Highlights are marks around the shown text, never an edit of it.
 */

export const ANNOTATE = "Annotate";

type Strip =
  | { kind: "hidden" }
  | { kind: "offer"; words: Selected }
  | { kind: "field"; passage: string }
  | { kind: "comments"; ids: ItemId[] };

/** The words a selection would store, or null when there are too many of them. */
interface Selected {
  passage: string | null;
}

interface Comment {
  id: ItemId;
  text: string;
  passage: string;
}

interface Highlight {
  id: string;
  passage: string;
  current: boolean;
}

const PENDING = "new";

let annotateInOpenViewer: (() => boolean) | null = null;

/** The Annotate command: starts a comment on the words selected in the open file. */
export function annotateSelection(): boolean {
  if (annotateInOpenViewer) return annotateInOpenViewer();
  toast(`${ANNOTATE} works in an open markdown or text file`);
  return true;
}

/** Lets the open viewer take comments on the file of `itemId`; returns what undoes it when the viewer closes. */
export function bindAnnotating(viewer: HTMLElement, itemId: ItemId, views: HTMLElement[], closeViewer: () => void): () => void {
  const strip = Object.assign(document.createElement("div"), { className: "annotation-strip", hidden: true });
  viewer.append(strip);
  let shown: Strip = { kind: "hidden" };

  const show = (next: Strip) => {
    shown = next;
    drawStrip();
    drawHighlights();
  };

  const offer = (words: Selected | null) => {
    shown = words ? { kind: "offer", words } : { kind: "hidden" };
    drawStrip();
    markCurrent([]);
  };

  const annotate = (): boolean => {
    if (shown.kind === "field") return true;
    const words = selectedWords(shownView(views)) ?? (shown.kind === "offer" ? shown.words : null);
    if (!words) toast("Select the words to annotate first");
    else if (words.passage === null) toast(`Select at most ${LONGEST_PASSAGE} characters`);
    else openField(words.passage);
    return true;
  };

  const openField = (passage: string) => {
    getSelection()?.removeAllRanges();
    history.pushState({ ...history.state, annotating: true }, "");
    show({ kind: "field", passage });
    strip.querySelector<HTMLInputElement>(".annotation-input")!.focus();
  };

  const closeField = () => {
    show({ kind: "hidden" });
    shownView(views).focus({ preventScroll: true });
    if (history.state?.annotating) history.back();
  };

  const save = () => {
    if (shown.kind !== "field") return;
    const text = strip.querySelector<HTMLInputElement>(".annotation-input")!.value.trim();
    if (!text) return;
    if (!doc().items[itemId]) {
      toast("This file is no longer in the outline");
      return closeField();
    }
    const created = insertChild(doc(), itemId, newChildIndex(doc(), itemId), text);
    if (created.id !== itemId) commitAndRender(setFlags(created.doc, created.id, { properties: { type: "annotation", on: shown.passage } }), null);
    closeField();
  };

  const resolve = (id: ItemId) => {
    commitAndRender(setFlags(doc(), id, { completed: true }), null);
    show({ kind: "hidden" });
  };

  const zoomIn = (id: ItemId) => {
    window.addEventListener("popstate", () => zoomTo(id), { once: true });
    closeViewer();
  };

  const drawStrip = () => {
    strip.hidden = shown.kind === "hidden";
    strip.classList.toggle("tall", shown.kind === "field" || shown.kind === "comments");
    strip.innerHTML = stripHtml(shown, openComments(itemId));
  };

  const drawHighlights = () => {
    const highlights = highlightsOf(shown, openComments(itemId));
    for (const view of views) drawMarks(view, highlights);
  };

  const markCurrent = (ids: string[]) => {
    for (const mark of viewer.querySelectorAll<HTMLElement>("mark[data-annotation]")) mark.classList.toggle("current", ids.includes(mark.dataset.annotation!));
  };

  const onSelectionChange = () => {
    if (shown.kind === "field") return;
    const words = selectedWords(shownView(views));
    if (words || shown.kind === "offer") offer(words);
  };

  const onTap = (event: MouseEvent) => {
    if (shown.kind === "field" || getSelection()?.isCollapsed === false) return;
    const ids = annotationsAt(event.target);
    if (ids.length > 0) {
      shown = { kind: "comments", ids };
      drawStrip();
      markCurrent(ids);
    } else if (shown.kind === "comments") show({ kind: "hidden" });
  };

  const onEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || shown.kind !== "field") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    closeField();
  };

  const onBack = () => {
    if (shown.kind === "field" && !history.state?.annotating) show({ kind: "hidden" });
  };

  strip.addEventListener("pointerdown", keepSelectionOnPress);
  strip.addEventListener("mousedown", keepSelectionOnPress);
  strip.addEventListener("click", (event) => {
    const pressed = (event.target as Element).closest<HTMLElement>("button");
    if (!pressed) return;
    const id = pressed.dataset.id!;
    if (pressed.matches(".annotation-offer")) annotate();
    else if (pressed.matches(".annotation-save")) save();
    else if (pressed.matches(".annotation-cancel")) closeField();
    else if (pressed.matches(".annotation-resolve")) resolve(id);
    else if (pressed.matches(".annotation-zoom")) zoomIn(id);
    else if (pressed.matches(".annotation-close")) show({ kind: "hidden" });
  });
  strip.addEventListener("input", (event) => showCounter(event.target as HTMLInputElement));
  strip.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing || !(event.target as Element).matches(".annotation-input")) return;
    event.preventDefault();
    save();
  });
  for (const view of views) view.addEventListener("click", onTap);
  document.addEventListener("selectionchange", onSelectionChange);
  window.addEventListener("keydown", onEscape, true);
  window.addEventListener("popstate", onBack);
  annotateInOpenViewer = annotate;
  drawHighlights();

  return () => {
    document.removeEventListener("selectionchange", onSelectionChange);
    window.removeEventListener("keydown", onEscape, true);
    window.removeEventListener("popstate", onBack);
    if (annotateInOpenViewer === annotate) annotateInOpenViewer = null;
  };
}

function keepSelectionOnPress(event: Event): void {
  if (!(event.target as Element).closest("input")) event.preventDefault();
}

function shownView(views: HTMLElement[]): HTMLElement {
  return views.find((view) => !view.hidden) ?? views[0];
}

function openComments(itemId: ItemId): Comment[] {
  const items = doc().items;
  return (items[itemId]?.children ?? [])
    .map((id) => items[id])
    .filter((item) => item && isAnnotation(item) && !item.completed && item.properties.on?.trim())
    .map((item) => ({ id: item.id, text: item.text, passage: item.properties.on }));
}

function highlightsOf(shown: Strip, comments: Comment[]): Highlight[] {
  const current = shown.kind === "comments" ? shown.ids : [];
  const highlights = comments.map(({ id, passage }) => ({ id, passage, current: current.includes(id) }));
  return shown.kind === "field" ? [...highlights, { id: PENDING, passage: shown.passage, current: true }] : highlights;
}

// ---- the strip -----------------------------------------------------------------------------

const BUBBLE = `<svg class="annotation-bubble" viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 4.5h13v9h-7l-3.5 3v-3h-2.5z"/></svg>`;

function stripHtml(shown: Strip, comments: Comment[]): string {
  switch (shown.kind) {
    case "hidden":
      return "";
    case "offer":
      return offerHtml(shown.words);
    case "field":
      return fieldHtml(shown.passage);
    case "comments":
      return commentsHtml(comments.filter((comment) => shown.ids.includes(comment.id)));
  }
}

function offerHtml(words: Selected): string {
  const quoted = words.passage === null ? "" : `“${escape(words.passage)}”`;
  return (
    `<button class="annotation-offer" type="button">${BUBBLE}<span>${ANNOTATE}</span>` +
    `<span class="annotation-words">${quoted}</span>` +
    `<span class="annotation-keys">${shortcutFor(ANNOTATE)}</span></button>`
  );
}

function fieldHtml(passage: string): string {
  return (
    passageHtml(passage) +
    `<div class="annotation-field">` +
    `<input class="annotation-input" type="text" maxlength="${MAX_TITLE_LENGTH}" aria-label="Comment" placeholder="Comment" enterkeyhint="done">` +
    `<span class="annotation-count" hidden></span>` +
    `<button class="link-button annotation-cancel" type="button">Cancel</button>` +
    `<button class="link-button annotation-save" type="button">Save</button>` +
    `</div>`
  );
}

function commentsHtml(comments: Comment[]): string {
  return comments
    .map(
      (comment, index) =>
        `<div class="annotation-shown">` +
        passageHtml(comment.passage) +
        `<div class="annotation-comment">${escape(comment.text)}</div>` +
        `<div class="annotation-actions">` +
        `<button class="link-button annotation-resolve" type="button" data-id="${escape(comment.id)}">Resolve</button>` +
        `<button class="link-button annotation-zoom" type="button" data-id="${escape(comment.id)}">Zoom in</button>` +
        (index === comments.length - 1 ? `<button class="link-button annotation-close" type="button">Close</button>` : "") +
        `</div></div>`,
    )
    .join("");
}

function passageHtml(passage: string): string {
  return `<div class="annotation-passage">“${escape(passage)}”</div>`;
}

function showCounter(input: HTMLInputElement): void {
  const counter = input.parentElement!.querySelector<HTMLElement>(".annotation-count")!;
  counter.hidden = input.value.length < TITLE_COUNTER_FROM;
  counter.textContent = `${input.value.length}/${MAX_TITLE_LENGTH}`;
}

// ---- the text shown, and the marks in it ---------------------------------------------------

/** The text of a view as a reader sees it, a line break between blocks, with the text node each part comes from. */
interface ShownText {
  text: string;
  parts: { node: Text; start: number }[];
}

const BLOCKS = new Set(["ARTICLE", "BLOCKQUOTE", "BR", "DD", "DETAILS", "DIV", "DL", "DT", "FIGCAPTION", "FIGURE", "H1", "H2", "H3", "H4", "H5", "H6", "HR", "LI", "OL", "P", "PRE", "SECTION", "SUMMARY", "TABLE", "TBODY", "TD", "TH", "THEAD", "TR", "UL"]);
const UNREAD = new Set(["svg", "SCRIPT", "STYLE", "BUTTON", "INPUT", "TEMPLATE"]);

function shownTextOf(view: HTMLElement): ShownText {
  const shown: ShownText = { text: "", parts: [] };
  const read = (node: Node) => {
    for (const child of node.childNodes) {
      if (child instanceof Text) {
        shown.parts.push({ node: child, start: shown.text.length });
        shown.text += child.data;
      } else if (child instanceof Element && !UNREAD.has(child.tagName)) {
        const block = BLOCKS.has(child.tagName);
        if (block) shown.text += "\n";
        read(child);
        if (block) shown.text += "\n";
      }
    }
  };
  read(view);
  return shown;
}

function selectedWords(view: HTMLElement): Selected | null {
  const selection = getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!view.contains(range.commonAncestorContainer)) return null;
  const shown = shownTextOf(view);
  const span = spanOfRange(shown, range);
  if (!span || !shown.text.slice(span.start, span.end).trim()) return null;
  return { passage: passageAt(shown.text, span.start, span.end) };
}

function spanOfRange(shown: ShownText, range: Range): TextRange | null {
  const inside = shown.parts.filter(({ node }) => range.intersectsNode(node));
  if (inside.length === 0) return null;
  const first = inside[0];
  const last = inside.at(-1)!;
  return {
    start: first.start + (first.node === range.startContainer ? range.startOffset : 0),
    end: last.start + (last.node === range.endContainer ? range.endOffset : last.node.length),
  };
}

function drawMarks(view: HTMLElement, highlights: Highlight[]): void {
  for (const mark of view.querySelectorAll("mark[data-annotation]")) mark.replaceWith(...mark.childNodes);
  view.normalize();
  for (const highlight of highlights) {
    const shown = shownTextOf(view);
    const range = rangeOfPassage(shown.text, highlight.passage);
    if (range) markRange(shown, range, highlight);
  }
}

function markRange(shown: ShownText, range: TextRange, highlight: Highlight): void {
  const pieces = shown.parts
    .map(({ node, start }) => ({ node, from: Math.max(range.start - start, 0), to: Math.min(range.end - start, node.length) }))
    .filter(({ from, to }) => from < to);
  for (const { node, from, to } of pieces) {
    const marked = from > 0 ? node.splitText(from) : node;
    if (to - from < marked.length) marked.splitText(to - from);
    const mark = Object.assign(document.createElement("mark"), { className: highlight.current ? "current" : "" });
    mark.dataset.annotation = highlight.id;
    marked.replaceWith(mark);
    mark.append(marked);
  }
}

function annotationsAt(target: EventTarget | null): ItemId[] {
  const ids: ItemId[] = [];
  for (let mark = (target as Element).closest?.<HTMLElement>("mark[data-annotation]") ?? null; mark; mark = mark.parentElement?.closest<HTMLElement>("mark[data-annotation]") ?? null) {
    if (mark.dataset.annotation !== PENDING) ids.unshift(mark.dataset.annotation!);
  }
  return ids;
}
