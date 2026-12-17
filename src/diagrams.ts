import type { CodeNode } from "./codeNodes";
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
  const cached = drawings.get(key);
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
  if (drawing === null) return box.replaceChildren();
  if ("svg" in drawing) showAtNaturalWidth(box, drawing.svg);
  else if ("error" in drawing) box.innerHTML = `<div class="diagram-error">${escape(drawing.error)}</div>`;
  else box.innerHTML = `<div class="diagram-offline">The diagram draws once the app is online</div>`;
}

/** Mermaid sizes a drawing to the width of its box; at its own width a wide one scrolls as wide code does. */
function showAtNaturalWidth(box: HTMLElement, svg: string): void {
  box.innerHTML = svg;
  const drawing = box.querySelector("svg");
  const width = drawing?.viewBox.baseVal?.width;
  if (drawing && width) drawing.style.width = `${width}px`;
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
  const kept = drawings.get(key);
  if (kept) return kept;
  const mermaid = await loadMermaid();
  if (!mermaid) return { offline: true };
  const drawing = await drawWith(mermaid, code, theme);
  keep(key, drawing);
  return drawing;
}

async function drawWith(mermaid: Mermaid, code: string, theme: DiagramTheme): Promise<Drawing> {
  try {
    const { svg } = await mermaid.render(`diagram-${++drawingsMade}`, code, { config: { theme: theme === "dark" ? "dark" : "default", securityLevel: "strict" } });
    return { svg };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

let drawingsMade = 0;

function keep(key: string, drawing: Drawing): void {
  drawings.delete(key);
  drawings.set(key, drawing);
  if (drawings.size > KEPT_DRAWINGS) drawings.delete(drawings.keys().next().value!);
}

type Mermaid = typeof import("mermaid").default;

let loading: Promise<Mermaid | null> | null = null;

/** Mermaid, or null while it cannot be fetched; a failed fetch is tried again on the next drawing. */
function loadMermaid(): Promise<Mermaid | null> {
  loading ??= import("mermaid").then(
    (module) => module.default,
    () => {
      loading = null;
      return null;
    },
  );
  return loading;
}
