import { commitAndRender, doc } from "./app";
import { refusedAsReadOnly } from "./bookmarking";
import { toast } from "./chrome";
import { escape } from "./inline";
import { shortcutFor } from "./keys";
import { ItemId, insertChild, newChildIndex, setFlags } from "./model";
import { zoomTo } from "./navigation";
import { isAnnotation } from "./nodeTypes";
import { BLOCKS, LONGEST_PASSAGE, TextRange, UNREAD, passageAt, rangeOfPassage } from "./passages";
import { MAX_TITLE_LENGTH, TITLE_COUNTER_FROM } from "./writingRules";

/*
 * Comments on the words of an open markdown, text or HTML file (doc/adr/0120
 * and 0127). A comment is a child of the file's item, typed `annotation`, with
 * the words in `on`. A strip at the bottom of the viewer starts one while
 * words are selected, turns into its field, and shows the comments of a tapped
 * highlight. The text itself sits behind `AnnotatedText`: the views of a
 * markdown or text viewer here, the page in the frame in pageAnnotating.ts.
 */

export const ANNOTATE = "Annotate";

type Strip =
  | { kind: "hidden" }
  | { kind: "offer"; words: Selected }
  | { kind: "field"; passage: string }
  | { kind: "comments"; ids: ItemId[] };

/** The words a selection would store, or null when there are too many of them. */
export interface Selected {
  passage: string | null;
}

interface Comment {
  id: ItemId;
  text: string;
  passage: string;
}

export interface Highlight {
  id: string;
  passage: string;
  current: boolean;
}

/** The text a comment is written on: the views of a text viewer, or the page in the frame. */
export interface AnnotatedText {
  selectedWords(): Selected | null;
  clearSelection(): void;
  draw(highlights: Highlight[]): void;
  markCurrent(ids: string[]): void;
  focus(): void;
  listen(listeners: AnnotatedTextListeners): () => void;
}

export interface AnnotatedTextListeners {
  selectionChanged(): void;
  tapped(ids: ItemId[]): void;
  annotateKeyed(): void;
}

const PENDING = "new";

let annotateInOpenViewer: (() => boolean) | null = null;

/** The Annotate command: starts a comment on the words selected in the open file. */
export function annotateSelection(): boolean {
  if (annotateInOpenViewer) return annotateInOpenViewer();
  toast(`${ANNOTATE} works in an open markdown, text or HTML file`);
  return true;
}

/** Lets the open viewer take comments on the file of `itemId`; returns what undoes it when the viewer closes. */
export function bindAnnotating(viewer: HTMLElement, itemId: ItemId, text: AnnotatedText, closeViewer: () => void): () => void {
  const strip = Object.assign(document.createElement("div"), { className: "annotation-strip", hidden: true });
  viewer.append(strip);
  let shown: Strip = { kind: "hidden" };
  let keyHeldInPage = false;

  const show = (next: Strip) => {
    shown = next;
    drawStrip();
    drawHighlights();
  };

  const offer = (words: Selected | null) => {
    if (words && shown.kind === "offer" && shown.words.passage === words.passage) return;
    shown = words ? { kind: "offer", words } : { kind: "hidden" };
    drawStrip();
    text.markCurrent([]);
  };

  const annotate = (): boolean => {
    if (shown.kind === "field") return true;
    const words = text.selectedWords() ?? (shown.kind === "offer" ? shown.words : null);
    if (!words) toast("Select the words to annotate first");
    else if (words.passage === null) toast(`Select at most ${LONGEST_PASSAGE} characters`);
    else openField(words.passage);
    return true;
  };

  const openField = (passage: string) => {
    text.clearSelection();
    history.pushState({ ...history.state, annotating: true }, "");
    show({ kind: "field", passage });
    strip.querySelector<HTMLInputElement>(".annotation-input")!.focus();
  };

  const closeField = () => {
    show({ kind: "hidden" });
    text.focus();
    if (history.state?.annotating) history.back();
  };

  const save = () => {
    if (shown.kind !== "field") return;
    const comment = strip.querySelector<HTMLInputElement>(".annotation-input")!.value.trim();
    if (!comment) return;
    if (!doc().items[itemId]) {
      toast("This file is no longer in the outline");
      return closeField();
    }
    if (refusedAsReadOnly([itemId], "children")) return;
    const created = insertChild(doc(), itemId, newChildIndex(doc(), itemId), comment);
    commitAndRender(setFlags(created.doc, created.id, { properties: { type: "annotation", on: shown.passage } }), null);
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

  const drawHighlights = () => text.draw(highlightsOf(shown, openComments(itemId)));

  const onSelectionChange = () => {
    if (shown.kind === "field") return;
    const words = text.selectedWords();
    if (words || shown.kind === "offer") offer(words);
  };

  const onTap = (ids: ItemId[]) => {
    if (shown.kind === "field") return;
    if (ids.length > 0) {
      shown = { kind: "comments", ids };
      drawStrip();
      text.markCurrent(ids);
    } else if (shown.kind !== "hidden") show({ kind: "hidden" });
  };

  const onAnnotateKeyed = () => {
    keyHeldInPage = true;
    annotate();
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
    keyHeldInPage &&= event.repeat;
    if (keyHeldInPage) return event.preventDefault();
    if (event.key !== "Enter" || event.isComposing || !(event.target as Element).matches(".annotation-input")) return;
    event.preventDefault();
    save();
  });
  const stopListening = text.listen({ selectionChanged: onSelectionChange, tapped: onTap, annotateKeyed: onAnnotateKeyed });
  window.addEventListener("keydown", onEscape, true);
  window.addEventListener("popstate", onBack);
  annotateInOpenViewer = annotate;
  drawHighlights();

  return () => {
    stopListening();
    window.removeEventListener("keydown", onEscape, true);
    window.removeEventListener("popstate", onBack);
    if (annotateInOpenViewer === annotate) annotateInOpenViewer = null;
  };
}

function keepSelectionOnPress(event: Event): void {
  if (!(event.target as Element).closest("input")) event.preventDefault();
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

/** The views of a markdown or text viewer, of which one shows at a time. */
export function annotatedViews(views: HTMLElement[]): AnnotatedText {
  const shownView = () => views.find((view) => !view.hidden) ?? views[0];
  return {
    selectedWords: () => selectedWords(shownView()),
    clearSelection: () => getSelection()?.removeAllRanges(),
    draw: (highlights) => {
      for (const view of views) drawMarks(view, highlights);
    },
    markCurrent: (ids) => {
      for (const mark of views.flatMap(marksIn)) mark.classList.toggle("current", ids.includes(mark.dataset.annotation!));
    },
    focus: () => shownView().focus({ preventScroll: true }),
    listen: ({ selectionChanged, tapped }) => {
      const onClick = (event: MouseEvent) => {
        if (getSelection()?.isCollapsed !== false) tapped(annotationsAt(event.target));
      };
      for (const view of views) view.addEventListener("click", onClick);
      document.addEventListener("selectionchange", selectionChanged);
      return () => {
        for (const view of views) view.removeEventListener("click", onClick);
        document.removeEventListener("selectionchange", selectionChanged);
      };
    },
  };
}

function marksIn(view: HTMLElement): HTMLElement[] {
  return [...view.querySelectorAll<HTMLElement>("mark[data-annotation]")];
}

/** What a comment on the words from `start` to `end` would store, or null when only space stands there. */
export function wordsAt(text: string, { start, end }: TextRange): Selected | null {
  return text.slice(start, end).trim() ? { passage: passageAt(text, start, end) } : null;
}

/** The text of a view as a reader sees it, a line break between blocks, with the text node each part comes from. */
interface ShownText {
  text: string;
  parts: { node: Text; start: number }[];
}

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
  return span && wordsAt(shown.text, span);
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
  for (const mark of marksIn(view)) mark.replaceWith(...mark.childNodes);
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
