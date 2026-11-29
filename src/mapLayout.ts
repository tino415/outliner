/*
 * Where the nodes of a map go (doc/adr/0089): the title in the middle, each
 * branch in a slice of the circle as wide as its share of the leaves, and
 * each level on a ring pushed out until none of its boxes touches another.
 */

/** A node as drawn: its box measured, and only the children the map draws. */
export interface MapNode {
  id: string;
  width: number;
  height: number;
  children: MapNode[];
}

export interface Point {
  x: number;
  y: number;
}

export interface MapLayout {
  width: number;
  height: number;
  /** The top left corner of each node's box, from the top left of the map. */
  corners: Map<string, Point>;
  /** An SVG path per line from a node to each of its children, in the same coordinates. */
  lines: string[];
}

/** One node with its place on the circle: the middle of its slice and how wide the slice is. */
export interface Spot {
  node: MapNode;
  depth: number;
  angle: number;
  sweep: number;
  parent: Spot | null;
}

const WIDTH_OVER_HEIGHT = 1.45;
const FIRST_RING = 60;
const RING_STEP = 10;
const FARTHEST_PUSH = RING_STEP * 2 ** 16;
const CLEARANCE = 14;
const MARGIN = 28;
const WIDEST_BRANCH_FAN = Math.PI * 0.8;

export function layOutMap(centre: MapNode): MapLayout {
  const spots = fanOut(centre);
  const rings = ringsWithoutOverlap(spots);
  const centres = new Map(spots.map((spot) => [spot, centreOf(spot, rings)]));
  const left = Math.min(...spots.map((spot) => centres.get(spot)!.x - spot.node.width / 2)) - MARGIN;
  const top = Math.min(...spots.map((spot) => centres.get(spot)!.y - spot.node.height / 2)) - MARGIN;
  const right = Math.max(...spots.map((spot) => centres.get(spot)!.x + spot.node.width / 2)) + MARGIN;
  const bottom = Math.max(...spots.map((spot) => centres.get(spot)!.y + spot.node.height / 2)) + MARGIN;
  const fromCorner = (point: Point): Point => ({ x: point.x - left, y: point.y - top });
  return {
    width: right - left,
    height: bottom - top,
    corners: new Map(spots.map((spot) => [spot.node.id, fromCorner({ x: centres.get(spot)!.x - spot.node.width / 2, y: centres.get(spot)!.y - spot.node.height / 2 })])),
    lines: spots.filter((spot) => spot.parent).map((spot) => linePath(spot, rings, centres, fromCorner)),
  };
}

/** The title takes the whole circle, starting at the top; a branch's children share at most a little under half of it. */
export function fanOut(centre: MapNode): Spot[] {
  const spots: Spot[] = [];
  const place = (node: MapNode, depth: number, from: number, sweep: number, parent: Spot | null) => {
    const spot: Spot = { node, depth, angle: from + sweep / 2, sweep, parent };
    spots.push(spot);
    const fan = depth === 0 ? sweep : Math.min(sweep, WIDEST_BRANCH_FAN);
    const leaves = leavesOf(node);
    let start = spot.angle - fan / 2;
    for (const child of node.children) {
      const share = (fan * leavesOf(child)) / leaves;
      place(child, depth + 1, start, share, spot);
      start += share;
    }
  };
  place(centre, 0, -Math.PI / 2, 2 * Math.PI, null);
  return spots;
}

function leavesOf(node: MapNode): number {
  if (node.children.length === 0) return 1;
  return node.children.reduce((sum, child) => sum + leavesOf(child), 0);
}

function ringsWithoutOverlap(spots: Spot[]): number[] {
  const rings = [0];
  const deepest = Math.max(...spots.map((spot) => spot.depth));
  for (let depth = 1; depth <= deepest; depth++) rings[depth] = smallestClearRing(spots, depth, rings);
  return rings;
}

/** Doubles the push outwards until the ring is clear, then narrows it down to a step of RING_STEP; a ring found clear is never given up. */
function smallestClearRing(spots: Spot[], depth: number, rings: number[]): number {
  const nearest = rings[depth - 1] + FIRST_RING;
  const overlapsAt = (ring: number) => ringOverlaps(spots, depth, [...rings.slice(0, depth), ring]);
  if (!overlapsAt(nearest)) return nearest;
  let push = RING_STEP;
  while (push < FARTHEST_PUSH && overlapsAt(nearest + push)) push *= 2;
  let overlapping = nearest + push / 2;
  let clear = nearest + push;
  while (clear - overlapping > RING_STEP) {
    const middle = (overlapping + clear) / 2;
    if (overlapsAt(middle)) overlapping = middle;
    else clear = middle;
  }
  return clear;
}

function ringOverlaps(spots: Spot[], depth: number, rings: number[]): boolean {
  const settled = spots.filter((spot) => spot.depth <= depth).map((spot) => ({ spot, centre: centreOf(spot, rings) }));
  return settled.some((one) => one.spot.depth === depth && settled.some((other) => other !== one && boxesTouch(one, other)));
}

function boxesTouch(one: { spot: Spot; centre: Point }, other: { spot: Spot; centre: Point }): boolean {
  return (
    Math.abs(one.centre.x - other.centre.x) < (one.spot.node.width + other.spot.node.width) / 2 + CLEARANCE &&
    Math.abs(one.centre.y - other.centre.y) < (one.spot.node.height + other.spot.node.height) / 2 + CLEARANCE
  );
}

/** A node sits outside its ring: the ring passes through the box's edge nearest the title. */
function centreOf(spot: Spot, rings: number[]): Point {
  if (spot.depth === 0) return { x: 0, y: 0 };
  const onRing = ringPoint(spot.angle, rings[spot.depth]);
  return { x: onRing.x + (Math.cos(spot.angle) * spot.node.width) / 2, y: onRing.y + (Math.sin(spot.angle) * spot.node.height) / 2 };
}

function ringPoint(angle: number, ring: number): Point {
  return { x: Math.cos(angle) * ring * WIDTH_OVER_HEIGHT, y: Math.sin(angle) * ring };
}

/** A curve that leaves the parent along the parent's angle and arrives along the child's. */
function linePath(spot: Spot, rings: number[], centres: Map<Spot, Point>, fromCorner: (point: Point) => Point): string {
  const parent = spot.parent!;
  const between = (rings[parent.depth] + rings[spot.depth]) / 2;
  const leaving = fromCorner(ringPoint(parent.depth === 0 ? spot.angle : parent.angle, between));
  const arriving = fromCorner(ringPoint(spot.angle, between));
  const from = fromCorner(centres.get(parent)!);
  const to = fromCorner(centres.get(spot)!);
  return `M${from.x} ${from.y} C${leaving.x} ${leaving.y} ${arriving.x} ${arriving.y} ${to.x} ${to.y}`;
}
