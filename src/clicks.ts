/** The click a browser sends after a swipe or a tap that changed the page, aimed at whatever is now under the finger. */
export function swallowNextClick(): void {
  swallowNext("click");
}

/** A tap that changed the page is followed by a mousedown at its point, which would focus whatever is now under the finger. */
export function swallowNextPressAndClick(): void {
  swallowNext("mousedown");
  swallowNext("click");
}

function swallowNext(type: "click" | "mousedown"): void {
  const swallow = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const stopSwallowing = () => window.removeEventListener(type, swallow, { capture: true });
  window.addEventListener(type, swallow, { capture: true, once: true });
  window.addEventListener("pointerdown", stopSwallowing, { capture: true, once: true });
  setTimeout(stopSwallowing, 400);
}

/** Chrome flings after a swipe and swallows the tap that stops the fling. Only a listener that was there before the touch may prevent it. */
export function keepChromeFromFlinging(swiped: HTMLElement, isSideways: () => boolean): void {
  swiped.addEventListener("touchmove", (event) => isSideways() && event.preventDefault(), { passive: false });
}

const PRESS_ENDS = ["mouseup", "dragend"];
let isPressed = false;
let lastPressType = "";

export function rememberPresses(): void {
  addEventListener("pointerdown", (event) => (lastPressType = event.pointerType), { capture: true });
  addEventListener("mousedown", () => (isPressed = true), { capture: true });
  for (const end of PRESS_ENDS) addEventListener(end, () => (isPressed = false), { capture: true });
}

/** A finger sets :hover as well, and a tablet can have a mouse beside it, so the style asks which pointer came last. */
export function markHoveringPointer(): void {
  const mark = (event: PointerEvent) => document.body.classList.toggle("with-hovering-pointer", event.pointerType !== "touch");
  for (const type of ["pointermove", "pointerdown"] as const) addEventListener(type, mark, { capture: true });
}

/** What moves away under a pressed pointer loses its click, so a change that moves things waits for it. */
export function onceThePressHasClicked(change: () => void): void {
  if (!isPressed) return change();
  const afterTheClick = () => {
    for (const end of PRESS_ENDS) removeEventListener(end, afterTheClick, { capture: true });
    setTimeout(change);
  };
  for (const end of PRESS_ENDS) addEventListener(end, afterTheClick, { capture: true });
}

/** Safari sends a click as a plain MouseEvent, so the pointer that pressed is remembered from its pointerdown. */
export function isByTouch(click: MouseEvent): boolean {
  if (click instanceof PointerEvent && click.pointerType) return click.pointerType === "touch";
  return click.detail > 0 && lastPressType === "touch";
}
