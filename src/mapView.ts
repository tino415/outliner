import { state, doc, ui } from "./app";
import { Doc, ItemId, isDescendant, isMap } from "./model";
import { agendaShown } from "./agenda";
import { queryViewShown } from "./queryView";
import { showPageAs } from "./board";
import { Drop, DropPlaces } from "./bullets";
import { sidewaysDrops } from "./sideways";
import { MapNode, layOutMap } from "./mapLayout";

/*
 * The map view (doc/adr/0089): a page with `:view: map` draws its title in
 * the middle and its branches all around it. The nodes are the outline's own
 * rows, kept between renders as in the outline; only where they sit is
 * computed, by `layOutMap`, after every render and whenever a node changes
 * size.
 */

export const MAP_LEVELS = 3;

export function mapShown(): boolean {
  return !agendaShown() && !queryViewShown() && isMap(doc().items[state.zoom]);
}

export function toggleMap(): void {
  showPageAs(isMap(doc().items[state.zoom]) ? "tree" : "map");
}

/** A node on the last level drawn shows its children as "N inside" rather than as nodes. */
export function mapDrawsChildrenOf(id: ItemId): boolean {
  return !mapShown() || levelBelowPage(id) < MAP_LEVELS;
}

function levelBelowPage(id: ItemId): number {
  let level = 0;
  for (let at: ItemId | null = id; at !== state.zoom && at !== null; at = doc().items[at].parent) level++;
  return level;
}

export function mapInsideLink(id: ItemId, inside: number): string {
  return `<a class="map-inside" href="#/${encodeURIComponent(id)}" title="Open this item's page">${inside} inside</a>`;
}

// ---- placing the nodes ---------------------------------------------------------------------

const pageHead = () => ui.title.closest<HTMLElement>(".page-head")!;
const mapLines = () => document.querySelector<SVGSVGElement>("#map-lines")!;

let pageLaidOut: ItemId | null = null;
const sizesPlaced = new WeakMap<Element, string>();
const sizeOf = (box: HTMLElement) => `${box.offsetWidth}×${box.offsetHeight}`;

/** Only a node that grew or shrank since it was placed moves the others; observing a node reports it once whatever its size. */
const resized = new ResizeObserver((entries) => {
  const changed = entries.map((entry) => entry.target as HTMLElement).filter((box) => sizesPlaced.get(box) !== sizeOf(box));
  if (!mapShown() || changed.length === 0) return;
  placeNodes();
  changed.find((box) => box.contains(document.activeElement))?.scrollIntoView({ block: "nearest", inline: "nearest" });
});

/** A page shown as a map opens with its title in the middle of the window; later renders keep the title where it is on screen. */
export function placeMap(shown: boolean): void {
  resized.disconnect();
  if (!shown) return forgetPlaces();
  const opening = pageLaidOut !== state.zoom;
  placeNodes();
  if (opening) centreTitle();
  pageLaidOut = state.zoom;
  resized.observe(pageHead());
  for (const row of ui.tree.querySelectorAll(".item > .row")) resized.observe(row);
}

function placeNodes(): void {
  const head = pageHead();
  const before = head.getBoundingClientRect();
  const layout = layOutMap(drawnNode(state.zoom, head, ui.tree));
  ui.tree.style.width = `${layout.width}px`;
  ui.tree.style.height = `${layout.height}px`;
  for (const [id, corner] of layout.corners) {
    const box = id === state.zoom ? head : rowOf(id);
    box.style.left = `${corner.x}px`;
    box.style.top = `${corner.y}px`;
  }
  const lines = mapLines();
  lines.setAttribute("width", String(layout.width));
  lines.setAttribute("height", String(layout.height));
  lines.innerHTML = layout.lines.map((line) => `<path d="${line}"/>`).join("");
  const after = head.getBoundingClientRect();
  ui.page.scrollBy(after.left - before.left, after.top - before.top);
}

function drawnNode(id: ItemId, box: HTMLElement, list: Element | null): MapNode {
  const items = [...(list?.children ?? [])] as HTMLElement[];
  sizesPlaced.set(box, sizeOf(box));
  return {
    id,
    width: box.offsetWidth,
    height: box.offsetHeight,
    children: items.map((item) => drawnNode(item.dataset.id!, item.querySelector<HTMLElement>(":scope > .row")!, item.querySelector(":scope > .children"))),
  };
}

function rowOf(id: ItemId): HTMLElement {
  return ui.tree.querySelector<HTMLElement>(`.item[data-id="${CSS.escape(id)}"] > .row`)!;
}

function centreTitle(): void {
  window.scrollTo(0, 0);
  const head = pageHead().getBoundingClientRect();
  const page = ui.page.getBoundingClientRect();
  ui.page.scrollBy(head.left + head.width / 2 - (page.left + ui.page.clientWidth / 2), head.top + head.height / 2 - (page.top + ui.page.clientHeight / 2));
}

/** Rows are kept between renders, so the outline would otherwise inherit where the map put them. */
function forgetPlaces(): void {
  if (pageLaidOut === null) return;
  pageLaidOut = null;
  for (const box of [pageHead(), ui.tree, ...ui.tree.querySelectorAll<HTMLElement>(".row")]) {
    box.style.removeProperty("left");
    box.style.removeProperty("top");
    box.style.removeProperty("width");
    box.style.removeProperty("height");
  }
  mapLines().replaceChildren();
}

// ---- dragging ------------------------------------------------------------------------------

/** A drop on a node makes the dragged item its last child; a circle has no before and after, so anywhere else, and on the last level drawn, the drag snaps back. */
export const mapDrops: DropPlaces = {
  dropAt: (x, y, dragged, doc) => dropOnNode(x, y, dragged, doc),
  scrollToward: (x, y) => sidewaysDrops.scrollToward(x, y),
};

function dropOnNode(x: number, y: number, dragged: ItemId, doc: Doc): Drop | null {
  const node = document.elementFromPoint(x, y)?.closest<HTMLElement>(".page-head, .item > .row");
  if (!node || !ui.page.contains(node)) return null;
  const target = node.matches(".page-head") ? state.zoom : node.closest<HTMLElement>(".item")!.dataset.id!;
  if (target === dragged || isDescendant(doc, target, dragged) || !mapDrawsChildrenOf(target)) return null;
  const box = node.getBoundingClientRect();
  return { parent: target, index: doc.items[target].children.length, indicator: { left: box.right + 4, top: box.top, height: box.height } };
}
