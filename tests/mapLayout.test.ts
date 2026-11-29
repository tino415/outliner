import { describe, expect, it } from "vitest";
import { MapNode, fanOut, layOutMap } from "../src/mapLayout";

let lastId = 0;

function node(width: number, height: number, children: MapNode[] = []): MapNode {
  return { id: String(++lastId), width, height, children };
}

const box = (children: MapNode[] = []) => node(180, 34, children);
const wideBox = (children: MapNode[] = []) => node(250, 58, children);

const argumentMap = () =>
  node(210, 58, [
    wideBox([box(), wideBox(), box()]),
    wideBox([box(), box()]),
    wideBox([wideBox([box()]), wideBox()]),
    wideBox([wideBox()]),
  ]);

function grown(shape: number[], depth = 0): MapNode[] {
  if (depth === shape.length) return [];
  return Array.from({ length: shape[depth] }, (_, index) => (index % 2 ? wideBox : box)(grown(shape, depth + 1)));
}

const plan = () => node(210, 34, grown([5, 4]));
const largePage = () => node(210, 34, grown([5, 4, 2]));
const hugePage = () => node(210, 34, grown([10, 10, 5]));

function count(node: MapNode): number {
  return 1 + node.children.reduce((sum, child) => sum + count(child), 0);
}

function boxesOf(centre: MapNode): { left: number; top: number; right: number; bottom: number }[] {
  const layout = layOutMap(centre);
  const all: MapNode[] = [];
  const walk = (each: MapNode) => {
    all.push(each);
    each.children.forEach(walk);
  };
  walk(centre);
  return all.map((each) => {
    const corner = layout.corners.get(each.id)!;
    return { left: corner.x, top: corner.y, right: corner.x + each.width, bottom: corner.y + each.height };
  });
}

describe("the map's layout", () => {
  it.each([
    ["the argument map", argumentMap, 14],
    ["a plan", plan, 26],
    ["a large page", largePage, 66],
    ["a page whose last ring lies thousands of pixels out", hugePage, 611],
  ])("no two boxes of %s touch", (_name, page, drawn) => {
    const centre = page();
    expect(count(centre)).toBe(drawn);
    const boxes = boxesOf(centre);
    const touching = boxes.flatMap((one, index) =>
      boxes.slice(index + 1).filter((other) => !(one.right <= other.left || other.right <= one.left || one.bottom <= other.top || other.bottom <= one.top)),
    );
    expect(touching).toEqual([]);
  });

  it("puts every box inside the map", () => {
    const centre = largePage();
    const layout = layOutMap(centre);
    for (const each of boxesOf(centre)) {
      expect(each.left).toBeGreaterThanOrEqual(0);
      expect(each.top).toBeGreaterThanOrEqual(0);
      expect(each.right).toBeLessThanOrEqual(layout.width);
      expect(each.bottom).toBeLessThanOrEqual(layout.height);
    }
  });

  it("draws a line from every node but the title to its parent", () => {
    expect(layOutMap(argumentMap()).lines).toHaveLength(13);
  });

  it("gives a branch its share of the shown leaves, a folded branch counting as one", () => {
    const threeLeaves = box([box(), box(), box()]);
    const folded = box();
    const centre = box([threeLeaves, folded]);
    const sweeps = new Map(fanOut(centre).map((spot) => [spot.node.id, spot.sweep]));
    expect(sweeps.get(threeLeaves.id)).toBeCloseTo((2 * Math.PI * 3) / 4);
    expect(sweeps.get(folded.id)).toBeCloseTo((2 * Math.PI) / 4);
  });
});
