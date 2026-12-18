import { $, doc, state, ui } from "./app";
import { ItemId, ancestors } from "./model";
import { spokenFile } from "./attachments";
import { Reading, canReadAloud, onReadingChange, pauseReading, readAloud, readingNow, resumeReading, scriptOf, skipReading, stopReading } from "./readAloud";

/*
 * The reading bar: what is being read, Pause, Skip and Stop. On a touch
 * screen it takes the bottom bar's place; on a desktop it is a pill.
 */

export function readItemAloud(id: ItemId): void {
  if (canReadAloud()) readAloud(scriptOf(doc(), id, state.prefs.showCompleted), { load: spokenFile });
}

const bar = () => $("reading-bar");

const READING_ACTIONS: Record<string, () => void> = {
  pause: () => (readingNow()?.paused ? resumeReading() : pauseReading()),
  skip: () => skipReading(),
  stop: () => stopReading(),
};

export function bindReadingBar(): void {
  bar().addEventListener("mousedown", (event) => event.preventDefault());
  bar().addEventListener("click", (event) => {
    const action = (event.target as Element).closest<HTMLElement>("[data-reading-action]")?.dataset.readingAction;
    if (action) READING_ACTIONS[action]();
  });
  let itemShown: ItemId | null = null;
  onReadingChange(() => {
    renderReadingBar();
    paintReading();
    const item = readingNow()?.part.item ?? null;
    if (item === itemShown) return;
    itemShown = item;
    readRow()?.querySelector(":scope > .row")?.scrollIntoView({ block: "nearest" });
  });
}

const PAUSE_PATH = "M7 4.5v11M13 4.5v11";
const RESUME_PATH = "M6.5 4.5l9 5.5-9 5.5z";

function renderReadingBar(): void {
  const reading = readingNow();
  bar().hidden = reading === null;
  document.body.classList.toggle("reading-aloud", reading !== null);
  if (!reading) return;
  bar().querySelector(".reading-label")!.textContent = reading.part.text.split("\n")[0];
  bar().querySelector(".reading-where")!.textContent = `${reading.paused ? "Paused" : "Reading"} · ${whereReading(reading)}`;
  const pause = bar().querySelector<HTMLElement>('[data-reading-action="pause"]')!;
  pause.setAttribute("aria-label", reading.paused ? "Resume" : "Pause");
  pause.querySelector(".bar-label")!.textContent = reading.paused ? "Resume" : "Pause";
  pause.querySelector("path")!.setAttribute("d", reading.paused ? RESUME_PATH : PAUSE_PATH);
}

function whereReading(reading: Reading): string {
  if (reading.failure) return `Voice failed: ${reading.failure}`;
  return reading.source ?? `${reading.index + 1} of ${reading.total}`;
}

/** The row of the item being read, or of its nearest shown ancestor when it is folded away. */
export function paintReading(): void {
  const row = readRow();
  for (const each of ui.page.querySelectorAll(".item.reading")) if (each !== row) each.classList.remove("reading");
  row?.classList.add("reading");
}

function readRow(): HTMLElement | null {
  const id = readingNow()?.part.item;
  if (!id || !doc().items[id]) return null;
  for (const each of [id, ...ancestors(doc(), id).reverse()]) {
    const row = ui.page.querySelector<HTMLElement>(`.item[data-id="${CSS.escape(each)}"]`);
    if (row) return row;
  }
  return null;
}
