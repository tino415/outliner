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

let lastPressType = "";

export function rememberPressTypes(): void {
  addEventListener("pointerdown", (event) => (lastPressType = event.pointerType), { capture: true });
}

/** Safari sends a click as a plain MouseEvent, so the pointer that pressed is remembered from its pointerdown. */
export function isByTouch(click: MouseEvent): boolean {
  if (click instanceof PointerEvent && click.pointerType) return click.pointerType === "touch";
  return click.detail > 0 && lastPressType === "touch";
}
