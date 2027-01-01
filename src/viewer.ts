/*
 * What the viewers of pictures, drawings and files share: how they close, and
 * how a picture or a drawing zooms and moves (doc/adr/0139).
 */

export const CLOSE_BUTTON = `<button class="icon-button viewer-close" type="button" aria-label="Close"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" /></svg></button>`;

export let closeViewer: (() => void) | null = null;

/** Back closes the viewer, unless it only leaves a step the viewer pushed on top of its own, such as a comment being written. */
export function showUntilEscapeOrBack(viewer: HTMLElement, onClose: () => void = () => {}): () => void {
  document.body.append(viewer);
  const opened = `${Date.now()}-${Math.random()}`;
  history.pushState({ viewer: opened }, "");
  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    closeAndGoBack();
  };
  const remove = () => {
    viewer.remove();
    document.removeEventListener("keydown", closeOnEscape, true);
    window.removeEventListener("popstate", removeUnlessStillOpened);
    onClose();
    closeViewer = null;
  };
  const removeUnlessStillOpened = () => {
    if (history.state?.viewer !== opened) remove();
  };
  const closeAndGoBack = () => {
    const stepsOnTop = history.state?.viewer === opened && history.state.annotating ? 1 : 0;
    remove();
    history.go(-1 - stepsOnTop);
  };
  document.addEventListener("keydown", closeOnEscape, true);
  window.addEventListener("popstate", removeUnlessStillOpened);
  closeViewer = remove;
  return closeAndGoBack;
}

type Point = { x: number; y: number };

/** The fingers on a picture as one hand: the middle of the first two, and how far apart they are. */
export type Grip = Point & { fingers: number; spread: number };

export type Zoomable = { startAt: (onPage: DOMRect) => void; hold: (now: Grip) => void };

const SMALLEST_WHILE_HELD = 0.5;
const WHEEL_STEP = 1.15;

export function gripOf(points: { clientX: number; clientY: number }[]): Grip {
  const [first, second = first] = points;
  if (!first) return { fingers: 0, x: 0, y: 0, spread: 1 };
  return {
    fingers: points.length,
    x: (first.clientX + second.clientX) / 2,
    y: (first.clientY + second.clientY) / 2,
    spread: Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY) || 1,
  };
}

/** Fingers, the mouse and its wheel zoom and move `shown`, from the whole of it on the screen up to `largestWidth`. */
export function zoomable(viewer: HTMLElement, shown: HTMLElement, largestWidth: () => number): Zoomable {
  const view = { scale: 1, x: 0, y: 0 };
  let last = gripOf([]);
  let widthUnscaled = 0;

  const paint = () => (shown.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`);

  const startAt = (onPage: DOMRect) => {
    view.scale = onPage.width / sizeUnscaled(shown).width;
    view.x = onPage.x + onPage.width / 2 - viewer.clientWidth / 2;
    view.y = onPage.y + onPage.height / 2 - viewer.clientHeight / 2;
    paint();
  };

  const follow = (before: Grip, now: Grip) => {
    const { width } = sizeUnscaled(shown);
    if (width === 0) return;
    shown.classList.remove("settling");
    const wanted = (view.scale * now.spread) / before.spread;
    const scale = Math.min(largestWidth() / width, Math.max(SMALLEST_WHILE_HELD, wanted));
    const grown = scale / view.scale;
    const middle = { x: viewer.clientWidth / 2, y: viewer.clientHeight / 2 };
    view.x = now.x - middle.x - (before.x - middle.x - view.x) * grown;
    view.y = now.y - middle.y - (before.y - middle.y - view.y) * grown;
    view.scale = scale;
    paint();
  };

  const keepOnScreen = () => {
    const { width, height } = sizeUnscaled(shown);
    if (width === 0) return;
    view.scale = Math.max(1, Math.min(largestWidth() / width, view.scale));
    const reachX = Math.max(0, (width * view.scale - viewer.clientWidth) / 2);
    const reachY = Math.max(0, (height * view.scale - viewer.clientHeight) / 2);
    view.x = Math.min(reachX, Math.max(-reachX, view.x));
    view.y = Math.min(reachY, Math.max(-reachY, view.y));
    paint();
  };

  const settle = () => {
    shown.classList.add("settling");
    keepOnScreen();
  };

  const hold = (now: Grip) => {
    if (now.fingers < last.fingers) settle();
    if (now.fingers === last.fingers && now.fingers > 0) follow(last, now);
    if (now.fingers === last.fingers && now.fingers === 1) keepOnScreen();
    last = now;
  };

  const keepSizeInNewWindow = () => {
    const { width } = sizeUnscaled(shown);
    if (view.scale > 1 && width > 0 && widthUnscaled > 0) view.scale *= widthUnscaled / width;
    widthUnscaled = width;
    if (last.fingers > 0) return;
    shown.classList.remove("settling");
    keepOnScreen();
  };

  const windowSize = new ResizeObserver(keepSizeInNewWindow);
  windowSize.observe(viewer);
  windowSize.observe(shown);
  holdWithPointers(viewer, shown, hold);
  viewer.addEventListener("wheel", (event) => {
    event.preventDefault();
    if (event.deltaY === 0) return;
    const at = { fingers: 1, x: event.clientX, y: event.clientY };
    follow({ ...at, spread: 1 }, { ...at, spread: event.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP });
    keepOnScreen();
  }, { passive: false });
  return { startAt, hold };
}

function holdWithPointers(viewer: HTMLElement, shown: HTMLElement, hold: (now: Grip) => void): void {
  const held = new Map<number, PointerEvent>();
  const holdThem = () => hold(gripOf([...held.values()]));

  viewer.addEventListener("pointerdown", (event) => {
    const besideByMouse = event.target === viewer && event.pointerType !== "touch";
    const joinsAGestureOfThePage = !event.isPrimary && held.size === 0;
    if (event.button !== 0 || (event.target as Element).closest("button") || besideByMouse || joinsAGestureOfThePage || held.size === 2) return;
    if (event.target !== viewer) shown.setPointerCapture(event.pointerId);
    held.set(event.pointerId, event);
    holdThem();
  });
  viewer.addEventListener("pointermove", (event) => {
    if (!held.has(event.pointerId)) return;
    held.set(event.pointerId, event);
    holdThem();
  });
  for (const type of ["pointerup", "pointercancel"] as const) {
    viewer.addEventListener(type, (event) => held.delete(event.pointerId) && holdThem());
  }
}

function sizeUnscaled(element: HTMLElement): { width: number; height: number } {
  const { width, height } = getComputedStyle(element);
  return { width: parseFloat(width), height: parseFloat(height) };
}
