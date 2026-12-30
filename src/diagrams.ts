import type { CodeNode } from "./codeNodes";
import { withDrawingId, zoomWithTwoFingers } from "./drawingZoom";
import { escape } from "./inline";

/*
 * A code node in `mermaid`, and a mermaid block of a Markdown attachment, is a
 * drawable box: its code element and a `.diagram` box the drawing fills
 * (doc/adr/0117). Mermaid is loaded the first time a box is drawn.
 */

export type Drawing = { svg: string } | { error: string } | { offline: true };

type DiagramTheme = "light" | "dark";

const REDRAW_PAUSE_MS = 300;
const KEPT_DRAWINGS = 100;

export function isDiagram(code: CodeNode): boolean {
  return code.language.trim().toLowerCase() === "mermaid";
}

export const EMPTY_DIAGRAM_BOX = `<div class="diagram" contenteditable="false"></div>`;

/** A mermaid block of a Markdown page: its code, shown until the drawing comes. */
export function diagramBlockHtml(code: string): string {
  return `<div class="drawable"><pre class="diagram-code"><code>${escape(code)}</code></pre>${EMPTY_DIAGRAM_BOX}</div>`;
}

/** Fills every drawable box under `root` whose code or theme changed since it was filled. */
export function fillDiagrams(root: ParentNode): void {
  for (const drawable of root.querySelectorAll<HTMLElement>(".drawable")) fillDiagram(drawable);
}

/** Redraws the box after a pause in typing, so each keystroke does not run Mermaid. */
export function redrawAfterPause(drawable: HTMLElement): void {
  window.clearTimeout(redrawTimers.get(drawable));
  redrawTimers.set(
    drawable,
    window.setTimeout(() => fillDiagram(drawable), REDRAW_PAUSE_MS),
  );
}

export function redrawNow(drawable: HTMLElement): void {
  window.clearTimeout(redrawTimers.get(drawable));
  fillDiagram(drawable);
}

/** The box stops being a diagram, as when its language changes. */
export function forgetDiagram(drawable: HTMLElement): void {
  window.clearTimeout(redrawTimers.get(drawable));
  shownKeys.delete(drawable);
  drawable.classList.remove("drawn");
  drawable.style.removeProperty("--drawing-width");
  drawable.querySelector(":scope > .diagram")?.replaceChildren();
}

const redrawTimers = new WeakMap<HTMLElement, number>();
const shownKeys = new WeakMap<HTMLElement, string>();

function fillDiagram(drawable: HTMLElement): void {
  const code = drawable.querySelector(":scope > .diagram-code")?.textContent ?? "";
  const theme = diagramTheme();
  const key = drawingKey(code, theme);
  if (shownKeys.get(drawable) === key) return;
  shownKeys.set(drawable, key);
  if (code.trim() === "") return show(drawable, null);
  const cached = keptDrawing(key);
  if (cached) return show(drawable, cached);
  void drawDiagram(code, theme).then((drawing) => {
    if (shownKeys.get(drawable) !== key) return;
    show(drawable, drawing);
    if ("offline" in drawing) shownKeys.delete(drawable);
  });
}

function show(drawable: HTMLElement, drawing: Drawing | null): void {
  const box = drawable.querySelector<HTMLElement>(":scope > .diagram")!;
  drawable.classList.toggle("drawn", drawing !== null && "svg" in drawing);
  if (drawing === null) {
    drawable.style.removeProperty("--drawing-width");
    return box.replaceChildren();
  }
  if ("svg" in drawing) placeDrawing(drawable, box, drawing.svg);
  else if ("error" in drawing) box.innerHTML = `<div class="diagram-error">${escape(drawing.error)}</div>`;
  else box.innerHTML = `<div class="diagram-offline">Offline: the diagram draws next time the app opens online</div>`;
}

/** Each box gets ids of its own, since an arrowhead's url(#id) finds the first copy, which may be hidden. */
function placeDrawing(drawable: HTMLElement, box: HTMLElement, svg: string): void {
  box.innerHTML = withDrawingId(svg, DRAWN_AS, nextDrawingId());
  const width = box.querySelector("svg")?.viewBox.baseVal?.width;
  drawable.style.setProperty("--drawing-width", width ? `${width}px` : "");
  if (!drawable.closest(".viewer")) zoomWithTwoFingers(box);
}

function diagramTheme(): DiagramTheme {
  const chosen = document.documentElement.dataset.theme;
  if (chosen === "dark" || chosen === "light") return chosen;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function drawingKey(code: string, theme: DiagramTheme): string {
  return `${theme}\n${code}`;
}

const drawings = new Map<string, Drawing>();

export async function drawDiagram(code: string, theme: DiagramTheme): Promise<Drawing> {
  const key = drawingKey(code, theme);
  const kept = keptDrawing(key);
  if (kept) return kept;
  const mermaid = await loadMermaid();
  if (!mermaid) return { offline: true };
  const drawing = await oneAtATime(() => drawWith(mermaid, code, theme));
  if (!("offline" in drawing)) keep(key, drawing);
  return drawing;
}

/** The id Mermaid writes on a drawing and as the prefix of every id inside it, replaced by one of the box's own when shown. */
const DRAWN_AS = "outliner-diagram-0";

let drawingIds = 0;

function nextDrawingId(): string {
  drawingIds += 1;
  return `outliner-diagram-${drawingIds}`;
}

/** Every drawing is made with the same id, so Mermaid draws one at a time. */
function oneAtATime(draw: () => Promise<Drawing>): Promise<Drawing> {
  const drawing = drawingsBefore.then(draw);
  drawingsBefore = drawing;
  return drawing;
}

let drawingsBefore: Promise<unknown> = Promise.resolve();

/** Only Mermaid's verdict on the code is kept; a part of Mermaid that could not be fetched is tried again. */
async function drawWith(mermaid: MermaidModule, code: string, theme: DiagramTheme): Promise<Drawing> {
  try {
    const { svg } = await mermaid.default.render(DRAWN_AS, code, { config: { theme: theme === "dark" ? "dark" : "default", securityLevel: "strict" } });
    return { svg };
  } catch (error) {
    if (isFailedFetch(error) || (error instanceof mermaid.MermaidError && (error.code === "NOT_LOADED" || isFailedFetch(error.cause)))) return { offline: true };
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

/** Every engine fails a module it cannot fetch with a TypeError naming a module. */
function isFailedFetch(error: unknown): boolean {
  return error instanceof TypeError && /module/i.test(error.message);
}

function keptDrawing(key: string): Drawing | undefined {
  const drawing = drawings.get(key);
  if (drawing) keep(key, drawing);
  return drawing;
}

function keep(key: string, drawing: Drawing): void {
  drawings.delete(key);
  drawings.set(key, drawing);
  if (drawings.size > KEPT_DRAWINGS) drawings.delete(drawings.keys().next().value!);
}

type MermaidModule = typeof import("mermaid");

let loading: Promise<MermaidModule | null> | null = null;

/** Mermaid, or null while it cannot be fetched; a failed fetch is tried again on the next drawing. */
function loadMermaid(): Promise<MermaidModule | null> {
  loading ??= import("mermaid").then(
    (module) => module,
    () => {
      loading = null;
      return null;
    },
  );
  return loading;
}
