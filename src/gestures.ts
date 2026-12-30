import { ItemId, ROOT, SiblingStep, toggleCompleted, isShown } from "./model";
import { commitAndRender, doc, filter, state } from "./app";
import { menuPlaceIn, openItemMenu, siblingStepLabel, toastWithUndo } from "./chrome";
import { siblingPage, zoomToSibling } from "./navigation";
import { flashRow } from "./render";
import { keepChromeFromFlinging, swallowNextClick } from "./clicks";
import { refusedAsReadOnly } from "./bookmarking";
import { columnsScrollUnder } from "./columnFit";
import { sidewaysShown } from "./sideways";
import { mapShown } from "./mapView";

/*
 * Swipes for touch screens. On a row, right completes and left opens the item menu (doc/adr/0016, 0048).
 * Along the page bar, left opens the page of the next sibling and right that of the previous one.
 */

const SLOP = 10;
const THRESHOLD = 72;
const SCREEN_EDGE = 24;

type SwipeAction = "complete" | "reopen" | "menu";

const LABELS: Record<SwipeAction, string> = {
  complete: "Complete",
  reopen: "Reopen",
  menu: "More…",
};

export function enableRowSwipes(tree: HTMLElement): void {
  keepChromeFromFlinging(tree, () => isSideways);

  tree.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "touch" || !event.isPrimary || state.results || sidewaysShown() || mapShown()) return;
    if (event.clientX < SCREEN_EDGE || event.clientX > window.innerWidth - SCREEN_EDGE) return;
    const target = event.target as Element;
    const row = target.closest<HTMLElement>(".row");
    if (!row || target.closest(".bullet, .toggle, .code-wrap, .code-block") || columnsScrollUnder(target)) return;
    followSwipe(event, row);
  });
}

export function enableSiblingSwipes(bar: HTMLElement): void {
  keepChromeFromFlinging(bar, () => isSideways);

  bar.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "touch" || !event.isPrimary || state.zoom === ROOT) return;
    if (event.clientX < SCREEN_EDGE || event.clientX > window.innerWidth - SCREEN_EDGE) return;
    followSiblingSwipe(event, bar);
  });
}

let isSideways = false;

function followSiblingSwipe(start: PointerEvent, bar: HTMLElement): void {
  let band: HTMLElement | null = null;
  let armed = false;
  let step: SiblingStep = 1;

  const move = (event: PointerEvent) => {
    if (event.pointerId !== start.pointerId) return;
    const dx = event.clientX - start.clientX;
    const dy = event.clientY - start.clientY;
    if (!band) {
      if (Math.abs(dy) > SLOP && Math.abs(dy) >= Math.abs(dx)) return stop();
      isSideways = Math.abs(dx) >= SLOP && Math.abs(dx) > Math.abs(dy);
      if (!isSideways || Math.abs(dx) < 2 * Math.abs(dy)) return;
      band = showSiblingBand(bar);
    }
    const previous = step;
    step = dx < 0 ? 1 : -1;
    const sibling = siblingPage(step);
    const nowArmed = Math.abs(dx) >= THRESHOLD && sibling !== null;
    if (nowArmed && (!armed || step !== previous)) navigator.vibrate?.(8);
    armed = nowArmed;
    band.dataset.side = step === 1 ? "right" : "left";
    band.classList.toggle("armed", armed);
    band.querySelector("span")!.textContent = siblingStepLabel(step, sibling);
  };

  const end = (event: PointerEvent) => {
    if (event.pointerId !== start.pointerId) return;
    const swiped = band !== null;
    stop();
    if (!swiped) return;
    event.preventDefault();
    swallowNextClick();
    if (armed && event.type === "pointerup") zoomToSibling(step);
  };

  const stop = () => {
    isSideways = false;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end, true);
    window.removeEventListener("pointercancel", end, true);
    band?.remove();
  };

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end, true);
  window.addEventListener("pointercancel", end, true);
}

function showSiblingBand(bar: HTMLElement): HTMLElement {
  const band = document.createElement("div");
  band.className = "bar-band";
  band.innerHTML = "<span></span>";
  bar.append(band);
  return band;
}

function followSwipe(start: PointerEvent, row: HTMLElement): void {
  const item = row.parentElement as HTMLElement;
  const id = item.dataset.id!;
  let band: HTMLElement | null = null;
  let armed = false;
  let action: SwipeAction | null = null;

  const move = (event: PointerEvent) => {
    if (event.pointerId !== start.pointerId) return;
    const dx = event.clientX - start.clientX;
    const dy = event.clientY - start.clientY;
    if (!band) {
      if (Math.abs(dy) > SLOP && Math.abs(dy) >= Math.abs(dx)) return stop();
      isSideways = Math.abs(dx) >= SLOP && Math.abs(dx) > Math.abs(dy);
      if (!isSideways || Math.abs(dx) < 2 * Math.abs(dy)) return;
      band = showBand(item, row);
    }
    const previous = action;
    action = dx > 0 ? (doc().items[id].completed ? "reopen" : "complete") : "menu";
    const nowArmed = Math.abs(dx) >= THRESHOLD;
    if (nowArmed && (!armed || action !== previous)) navigator.vibrate?.(8);
    armed = nowArmed;
    band.dataset.action = action;
    band.dataset.side = dx > 0 ? "left" : "right";
    band.classList.toggle("armed", armed);
    band.querySelector("span")!.textContent = LABELS[action];
    row.style.transform = `translateX(${dx}px)`;
  };

  const end = (event: PointerEvent) => {
    if (event.pointerId !== start.pointerId) return;
    const swiped = band !== null;
    stop();
    if (!swiped) return;
    swallowNextClick();
    const chosen = action;
    if (armed && chosen && event.type === "pointerup") setTimeout(() => perform(chosen, id, row));
  };

  const stop = () => {
    isSideways = false;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
    if (band) {
      row.style.transition = "transform 0.18s ease-out";
      row.style.transform = "";
      const finished = band;
      setTimeout(() => {
        finished.remove();
        row.style.transition = "";
      }, 180);
    }
  };

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
}

function showBand(item: HTMLElement, row: HTMLElement): HTMLElement {
  const band = document.createElement("div");
  band.className = "swipe-band";
  band.innerHTML = "<span></span>";
  band.style.height = `${row.offsetHeight}px`;
  item.prepend(band);
  return band;
}

function perform(action: SwipeAction, id: ItemId, row: HTMLElement): void {
  if (action === "menu") {
    openItemMenu(id, menuPlaceIn(row), true);
    return;
  }
  if (refusedAsReadOnly([id], "completed")) return;
  const next = toggleCompleted(doc(), id);
  commitAndRender(next, null);
  if (isShown(next, id, filter())) flashRow(id);
  else toastWithUndo("Completed and hidden");
}
