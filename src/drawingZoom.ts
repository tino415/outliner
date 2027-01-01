import { swallowNextClick } from "./clicks";
import { CLOSE_BUTTON, Grip, Zoomable, closeViewer, gripOf, showUntilEscapeOrBack, zoomable } from "./viewer";

/*
 * Two fingers on a diagram's box bring its drawing to the front, in a viewer
 * that zooms it under them (doc/adr/0139). The fingers landed on the page, so
 * the box follows them until they lift; the next ones land in the viewer.
 */

const PINCH_SLOP = 10;
const LARGEST_OF_OWN_SIZE = 4;
/** Safari enlarges a page by itself up to 1.15 when a field with small letters gets the focus. */
const ENLARGED_BY_SOMEONE = 1.2;

let pinch: { start: Grip; zoomed: Zoomable | null } | null = null;

/** Every listener is here before a finger lands: Safari has ignored a `touchmove` listener added during a touch. */
export function zoomWithTwoFingers(box: HTMLElement): void {
  for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"] as const) box.addEventListener(type, followPinch, { passive: false });
}

/** Moves `markup` from the id of one drawing to another; every id inside a drawing starts with its own. */
export function withDrawingId(markup: string, from: string, to: string): string {
  return markup.replace(new RegExp(`\\b${from}(?!\\d)`, "g"), to);
}

function followPinch(event: TouchEvent): void {
  const box = event.currentTarget as HTMLElement;
  const onBox = [...event.touches].filter((touch) => box.contains(touch.target as Node));
  if (event.type === "touchstart" && event.touches.length === 1) pinch = null;
  if (startsPinch(event, box, onBox)) pinch = { start: gripOf(onBox), zoomed: null };
  if (!pinch) return;
  if (event.cancelable) event.preventDefault();
  const now = gripOf(onBox);
  const spreadFarEnough = now.fingers === 2 && Math.abs(now.spread - pinch.start.spread) >= PINCH_SLOP;
  if (!pinch.zoomed && spreadFarEnough && hasDrawingToShow(box)) pinch.zoomed = showDrawing(box, pinch.start);
  pinch.zoomed?.hold(now);
  if (now.fingers === 0) endPinch(pinch.zoomed !== null);
}

function startsPinch(event: TouchEvent, box: HTMLElement, onBox: Touch[]): boolean {
  const pageIsEnlarged = window.visualViewport !== null && window.visualViewport.scale > ENLARGED_BY_SOMEONE;
  const bothOnTheBox = event.touches.length === 2 && onBox.length === 2;
  return event.type === "touchstart" && bothOnTheBox && event.cancelable && !pageIsEnlarged && hasDrawingToShow(box);
}

/** Asked again when the drawing opens: a change from elsewhere may have drawn the row anew under the fingers. */
function hasDrawingToShow(box: HTMLElement): boolean {
  return !closeViewer && box.isConnected && drawingIn(box) !== null;
}

/** The code open above the drawing closes only now, since closing it moves the drawing away under the fingers. */
function endPinch(drawingIsShown: boolean): void {
  pinch = null;
  swallowNextClick();
  if (drawingIsShown) leaveTheCode();
}

function leaveTheCode(): void {
  (document.activeElement as HTMLElement | null)?.blur();
}

function drawingIn(box: HTMLElement): SVGSVGElement | null {
  return box.querySelector<SVGSVGElement>(":scope > svg");
}

function showDrawing(box: HTMLElement, start: Grip): Zoomable {
  const drawing = drawingIn(box)!;
  const onPage = drawing.getBoundingClientRect();
  const { width, height } = ownSize(drawing);
  const viewer = Object.assign(document.createElement("div"), { className: "viewer" });
  viewer.setAttribute("role", "dialog");
  viewer.setAttribute("aria-label", "Diagram");
  viewer.innerHTML = `<div class="viewer-drawing">${withDrawingId(drawing.outerHTML, drawing.id, `${drawing.id}-zoomed`)}</div>${CLOSE_BUTTON}`;
  const paper = viewer.querySelector<HTMLElement>(".viewer-drawing")!;
  paper.style.setProperty("--own-width", String(width));
  paper.style.setProperty("--own-height", String(height));

  const closeAndGoBack = showUntilEscapeOrBack(viewer);
  keepColoursOfNow(paper);
  viewer.addEventListener("pointerup", leaveTheCode);
  viewer.querySelector(".viewer-close")!.addEventListener("click", closeAndGoBack);
  viewer.addEventListener("click", (event) => event.target === viewer && closeAndGoBack());

  const zoomed = zoomable(viewer, paper, () => LARGEST_OF_OWN_SIZE * width);
  zoomed.startAt(onPage);
  zoomed.hold(start);
  return zoomed;
}

/** The drawing is not drawn again when the theme changes, so its paper keeps the theme it was drawn for. */
function keepColoursOfNow(paper: HTMLElement): void {
  const { color, backgroundColor } = getComputedStyle(paper);
  Object.assign(paper.style, { color, backgroundColor });
}

function ownSize(drawing: SVGSVGElement): { width: number; height: number } {
  const { width, height } = drawing.viewBox.baseVal ?? {};
  return width && height ? { width, height } : drawing.getBoundingClientRect();
}
