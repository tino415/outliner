import { Locator, Page, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileRow, openWithFiles, test } from "./attached-files";
import { animationsEnded, expectOutline, freshOutline, row } from "./helpers";

type Point = { x: number; y: number };
type Fingers = { press(point: Point): Promise<void>; moveTo(points: Point[]): Promise<void>; liftOne(): Promise<void> };
type Pair = [Point, Point];

const CALLS = "Phone->>Server: sign in; Server->>Database: look up the account; Database->>Archive: copy the receipt; Archive->>Printer: print two pages";
const TALK = `talk | \`\`\`mermaid; sequenceDiagram; ${CALLS}; \`\`\``;
const TALK_OF_A_FIXED_SIZE = `talk | \`\`\`mermaid; %%{init: {"sequence": {"useMaxWidth": false}}}%%; sequenceDiagram; ${CALLS}; \`\`\``;
const LARGEST_OF_OWN_SIZE = 4;

const drawable = (page: Page, title: string) => row(page, title).locator(".drawable");
const boxOf = (page: Page) => page.locator(".drawable.drawn > .diagram:visible").first();
const drawingIn = (box: Locator) => box.locator(":scope > svg");
const viewer = (page: Page) => page.locator(".viewer");
const zoomed = (page: Page) => page.locator(".viewer-drawing > svg");

async function openTalk(page: Page, outline = TALK): Promise<void> {
  await freshOutline(page, `${outline}\nnext`);
  await expect(drawingIn(boxOf(page))).toBeVisible();
}

test.describe("two fingers on a drawing", { tag: "@touch" }, () => {
  test("spreading open it in the viewer, the same spot of it under each finger", async ({ page }) => {
    await openTalk(page);
    const drawing = drawingIn(boxOf(page));
    const landed = await pairOn(boxOf(page), 40);
    const spots = await spotsUnder(drawing, landed);
    const spread = await pairOn(boxOf(page), 75);
    await pinch(eventsOn(drawing), landed, spread);
    await expectSpotsUnder(zoomed(page), spots, spread);
    expect((await sizeOf(zoomed(page))).width).toBeGreaterThan((await sizeOf(drawing)).width * 1.5);
    expect(await zoomed(page).evaluate((svg) => document.querySelectorAll(`[id="${svg.id}"]`).length)).toBe(1);
  });

  test("open it only once they are 10 px further apart or closer together", async ({ page }) => {
    await openTalk(page);
    const fingers = eventsOn(drawingIn(boxOf(page)));
    const [{ x, y }] = await pairOn(boxOf(page), 0);
    const apart = (distance: number, down = 0): Pair => [{ x: Math.round(x) - 40, y: y + down }, { x: Math.round(x) - 40 + distance, y: y + down }];
    for (const [notYet, enough] of [[89, 90], [71, 70]]) {
      await pinch(fingers, apart(80), apart(notYet));
      await fingers.moveTo(apart(80, 30));
      await liftBoth(fingers);
      await expect(viewer(page)).toHaveCount(0);
      expect(await focusedIsCode(page)).toBe(false);

      await pinch(fingers, apart(80), apart(enough));
      await expect(viewer(page)).toBeVisible();
      await liftBoth(fingers);
      await page.keyboard.press("Escape");
      await expect(viewer(page)).toHaveCount(0);
    }
  });

  for (const [kind, outline] of [["", TALK], [" whose code fixes its own size", TALK_OF_A_FIXED_SIZE]]) {
    test(`brought together show the whole drawing${kind} inside the window, and no smaller`, async ({ page }) => {
      await openTalk(page, outline);
      const fingers = eventsOn(drawingIn(boxOf(page)));
      const landed = await pairOn(boxOf(page), 90);
      await pinch(fingers, landed, await pairOn(boxOf(page), 5));
      await liftBoth(fingers);
      const { width, height } = page.viewportSize()!;
      await expect.poll(async () => (await sizeOf(zoomed(page))).width).toBeCloseTo(width - 24, 0);
      const shown = (await zoomed(page).boundingBox())!;
      expect(shown.x).toBeCloseTo(12, 0);
      expect(shown.y + shown.height / 2).toBeCloseTo(height / 2, 0);
      const own = await ownSize(zoomed(page));
      expect(shown.width / shown.height).toBeCloseTo(own.width / own.height, 1);
    });
  }

  const WAYS_TO_CLOSE: [string, (page: Page) => Promise<unknown>][] = [
    ["its ×", (page) => viewer(page).getByRole("button", { name: "Close" }).tap()],
    ["Back", (page) => page.goBack()],
    ["Esc", (page) => page.keyboard.press("Escape")],
    ["a tap beside the drawing", (page) => page.touchscreen.tap(30, 60)],
  ];

  for (const [way, close] of WAYS_TO_CLOSE) {
    test(`open a viewer that ${way} closes, the code still closed and the outline unchanged`, async ({ page }) => {
      await openTalk(page);
      const address = page.url();
      const code = await drawable(page, "talk").locator(".note.code").textContent();
      const fingers = eventsOn(drawingIn(boxOf(page)));
      await pinch(fingers, await pairOn(boxOf(page), 90), await pairOn(boxOf(page), 5));
      await liftBoth(fingers);
      await expect.poll(async () => (await zoomed(page).boundingBox())!.y).toBeGreaterThan(100);
      await close(page);
      await expect(viewer(page)).toHaveCount(0);
      expect(await focusedIsCode(page)).toBe(false);
      expect(page.url()).toBe(address);
      await expectOutline(page, "talk\nnext");
      await expect(drawable(page, "talk").locator(".note.code")).toHaveText(code!);
    });
  }

  test("with the code open and a word typed and drawn, open the drawing and leave the code, and the word stays", async ({ page }) => {
    await openTalk(page);
    await drawingIn(boxOf(page)).tap();
    await expect.poll(() => focusedIsCode(page)).toBe(true);
    await page.keyboard.press("Enter");
    await page.keyboard.type("Printer->>Phone: finished");
    await expect(drawingIn(boxOf(page))).toContainText("finished");
    await boxOf(page).evaluate((box) => box.scrollIntoView({ block: "center" }));

    const fingers = eventsOn(drawingIn(boxOf(page)));
    const landed = await pairOn(boxOf(page), 40);
    await pinch(fingers, landed, await pairOn(boxOf(page), 75));
    await expect(zoomed(page)).toContainText("finished");
    expect(await focusedIsCode(page)).toBe(true);
    await liftBoth(fingers);
    await expect.poll(() => focusedIsCode(page)).toBe(false);
    await expect(viewer(page)).toBeVisible();

    await page.goBack();
    await expect(viewer(page)).toHaveCount(0);
    await expect(drawable(page, "talk").locator(".note.code")).toContainText("Printer->>Phone: finished");
    await expect(drawingIn(boxOf(page))).toContainText("finished");
  });

  test("open nothing when the row was drawn anew after they landed", async ({ page }) => {
    await openTalk(page);
    const landed = await pairOn(boxOf(page), 40);
    const spread = await pairOn(boxOf(page), 75);
    const fingers = eventsOn((await drawingIn(boxOf(page)).elementHandle())!);
    await fingers.press(landed[0]);
    await fingers.press(landed[1]);
    await boxOf(page).evaluate((box) => box.replaceWith(box.cloneNode(true)));
    await fingers.moveTo(spread);
    await liftBoth(fingers);
    await expect(viewer(page)).toHaveCount(0);
  });

  test("leave the drawing as large when the phone is turned, and a sideways wheel changes nothing", async ({ page }) => {
    await openTalk(page);
    await liftBoth(await openWithoutLifting(page));
    await animationsEnded(page.locator(".viewer-drawing"));
    const { width } = await sizeOf(zoomed(page));
    await page.setViewportSize({ width: 839, height: 412 });
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(839);
    await expect.poll(async () => (await sizeOf(zoomed(page))).width).toBeCloseTo(width, 0);
    await zoomed(page).dispatchEvent("wheel", { deltaX: 60, deltaY: 0 });
    await animationsEnded(page.locator(".viewer-drawing"));
    expect((await sizeOf(zoomed(page))).width).toBeCloseTo(width, 0);
  });

  test("show the drawing on the paper it was drawn for after the theme changes", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await openTalk(page);
    await liftBoth(await openWithoutLifting(page));
    const paper = () => page.locator(".viewer-drawing").evaluate((element) => [getComputedStyle(element, "::before").backgroundColor, getComputedStyle(element).color]);
    const before = await paper();
    await page.emulateMedia({ colorScheme: "dark" });
    await expect.poll(() => page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches)).toBe(true);
    expect(await paper()).toEqual(before);
  });

  test("show the drawing on a paper whose margin a tap does not close", async ({ page }) => {
    await openTalk(page);
    const fingers = eventsOn(drawingIn(boxOf(page)));
    await pinch(fingers, await pairOn(boxOf(page), 90), await pairOn(boxOf(page), 5));
    await liftBoth(fingers);
    await animationsEnded(page.locator(".viewer-drawing"));
    const { x, y } = (await zoomed(page).boundingBox())!;
    await page.touchscreen.tap(x + 60, y - 6);
    await page.waitForTimeout(400);
    await expect(viewer(page)).toBeVisible();
  });

  test("on Mermaid's error text open nothing", async ({ page }) => {
    await freshOutline(page, "broken | ```mermaid; graph TD; A -->; ```\nnext");
    const error = page.locator(".diagram-error");
    await expect(error).toBeVisible();
    const fingers = eventsOn(error);
    await pinch(fingers, await pairOn(error, 10), await pairOn(error, 60));
    await liftBoth(fingers);
    await expect(viewer(page)).toHaveCount(0);
  });

  test("on a diagram in an opened Markdown file open nothing", async ({ page }) => {
    await openWithFiles(page, `report\n  ${fileRow("flows.md")}`, { "flows.md": "```mermaid\ngraph TD\n  A --> B\n```\n" });
    await page.locator(".att-label", { hasText: "flows.md" }).click();
    const box = page.locator(".viewer-markdown .drawable.drawn > .diagram");
    await expect(drawingIn(box)).toBeVisible();
    const fingers = eventsOn(drawingIn(box));
    await pinch(fingers, await pairOn(box, 10), await pairOn(box, 40));
    await liftBoth(fingers);
    await expect(viewer(page)).toHaveCount(1);
    await expect(zoomed(page)).toHaveCount(0);
  });
});

test.describe("real fingers on a drawing", { tag: "@touch" }, () => {
  test.skip(({ browserName }) => browserName !== "chromium", "real touch input is sent through the Chromium DevTools protocol");

  const DEVICES = [
    { device: "a phone", viewport: { width: 412, height: 839 } },
    { device: "a touch tablet", viewport: { width: 875, height: 1320 } },
  ];

  for (const { device, viewport } of DEVICES) {
    test.describe(`on ${device}`, () => {
      test.use({ viewport });

      for (const place of ["a row", "an opened page"]) {
        test(`two of them on ${place} open the drawing and the page is not enlarged`, async ({ page }) => {
          await openTalk(page);
          if (place === "an opened page") await openPageOfTalk(page);
          await expectRealFingersToOpen(page);
        });
      }
    });
  }

  for (const [view, shown] of [["board", ".page.with-board"], ["tree", ".page.with-sideways"], ["map", ".page.with-map"]]) {
    test(`two of them on a drawing on a page shown as a ${view} open it and the page is not enlarged`, async ({ page }) => {
      await freshOutline(page, `plan | :view: ${view}\n  doing\n    ${TALK}`);
      await page.evaluate(() => (location.hash = "#/i0"));
      await expect(page.locator(shown)).toBeVisible();
      await expect(drawingIn(boxOf(page))).toBeVisible();
      await expectRealFingersToOpen(page);
    });
  }

  test("two of them on a drawing in a search result open it", async ({ page }) => {
    await openTalk(page);
    await page.locator("#search").fill("talk");
    await expect(page.locator(".page.with-search-summary")).toBeVisible();
    await expect(drawingIn(boxOf(page))).toBeVisible();
    await expectRealFingersToOpen(page);
  });

  test("two of them beside the drawing of an opened page still enlarge the page", async ({ page }) => {
    await openTalk(page);
    await openPageOfTalk(page);
    const fingers = await fingersOn(page);
    const box = (await boxOf(page).boundingBox())!;
    const below = { x: 200, y: box.y + box.height + 150 };
    await pinch(fingers, pairAround(below, 40), pairAround(below, 90));
    await liftBoth(fingers);
    await expect.poll(() => pageEnlargement(page)).toBeGreaterThan(1.2);
    await expect(viewer(page)).toHaveCount(0);
  });

  test("in the viewer two of them stop at four times its own size, and one at its edge", async ({ page }) => {
    await openTalk(page);
    const fingers = await fingersOn(page);
    await pinch(fingers, await pairOn(boxOf(page), 40), await pairOn(boxOf(page), 80));
    await liftBoth(fingers);
    const middle = { x: 206, y: 420 };
    for (let round = 0; round < 4; round++) {
      await pinch(fingers, pairAround(middle, 40), pairAround(middle, 160));
      await liftBoth(fingers);
    }
    const largest = LARGEST_OF_OWN_SIZE * (await ownSize(zoomed(page))).width;
    expect((await sizeOf(zoomed(page))).width / largest).toBeCloseTo(1, 2);

    for (let round = 0; round < 20; round++) await drag(fingers, { x: 40, y: 420 }, { x: 390, y: 420 });
    expect((await zoomed(page).boundingBox())!.x).toBeCloseTo(0, 0);
    await expect(viewer(page)).toBeVisible();
  });

  test("one of them moving the drawing leaves the code when a redraw ended the opening early", async ({ page }) => {
    await openTalk(page);
    await drawingIn(boxOf(page)).tap();
    await expect.poll(() => focusedIsCode(page)).toBe(true);
    await openWithoutLifting(page);
    await boxOf(page).evaluate((box) => box.replaceChildren(box.firstElementChild!.cloneNode(true)));
    expect(await focusedIsCode(page)).toBe(true);
    await drag(await fingersOn(page), { x: 200, y: 420 }, { x: 240, y: 440 });
    await expect.poll(() => focusedIsCode(page)).toBe(false);
    await expect(viewer(page)).toBeVisible();
  });

  test("one of them scrolls a wide drawing in its box, and a tap opens the code", async ({ page }) => {
    await openTalk(page);
    const fingers = await fingersOn(page);
    const box = (await boxOf(page).boundingBox())!;
    const y = box.y + box.height / 2;
    await fingers.press({ x: box.x + box.width - 40, y });
    for (let x = box.x + box.width - 50; x >= box.x + 60; x -= 20) await fingers.moveTo([{ x, y }]);
    // Resting before it lifts, the finger flings nothing, since Chrome swallows a tap that stops a fling.
    await page.waitForTimeout(300);
    await fingers.liftOne();
    await expect.poll(() => boxOf(page).evaluate((element) => element.scrollLeft)).toBeGreaterThan(50);
    await expect(viewer(page)).toHaveCount(0);
    await page.touchscreen.tap(box.x + 100, y);
    await expect.poll(() => focusedIsCode(page)).toBe(true);
  });

  test("two of them on an opened image keep the same spot of it under each finger", async ({ page }) => {
    await openWithFiles(page, `report\n  ${fileRow("icon.png")}`, { "icon.png": readFileSync("public/icons/icon-512.png") });
    await page.locator(".att-image").tap();
    const picture = page.locator(".viewer img");
    await expect(picture).toBeVisible();
    await page.waitForTimeout(400);
    const fingers = await fingersOn(page);
    const offTheMiddle = { x: 150, y: 400 };
    const landed = pairAround(offTheMiddle, 30);
    const spots = await spotsUnder(picture, landed);
    const spread = pairAround(offTheMiddle, 75);
    await pinch(fingers, landed, spread);
    await expectSpotsUnder(picture, spots, spread);
    await liftBoth(fingers);
    await expectSpotsUnder(picture, spots, spread);
  });
});

async function expectRealFingersToOpen(page: Page): Promise<void> {
  await animationsEnded(page.locator("#tree"));
  const fingers = await fingersOn(page);
  const landed = await pairOn(boxOf(page), 40);
  const spots = await spotsUnder(drawingIn(boxOf(page)), landed);
  const spread = await pairOn(boxOf(page), 80);
  await pinch(fingers, landed, spread);
  await expectSpotsUnder(zoomed(page), spots, spread);
  await liftBoth(fingers);
  await expect(viewer(page)).toBeVisible();
  expect(await pageEnlargement(page)).toBe(1);
  expect(await focusedIsCode(page)).toBe(false);
}

async function openWithoutLifting(page: Page): Promise<Fingers> {
  const fingers = eventsOn(drawingIn(boxOf(page)));
  await pinch(fingers, await pairOn(boxOf(page), 40), await pairOn(boxOf(page), 75));
  await expect(viewer(page)).toBeVisible();
  return fingers;
}

async function focusedIsCode(page: Page): Promise<boolean> {
  return page.evaluate(() => document.activeElement?.classList.contains("diagram-code") ?? false);
}

async function openPageOfTalk(page: Page): Promise<void> {
  await page.evaluate(() => (location.hash = "#/i0"));
  await expect(page.locator("#title-note")).toHaveAttribute("data-id", "i0");
  await expect(drawingIn(page.locator(".page-head > .drawable > .diagram"))).toBeVisible();
}

async function pageEnlargement(page: Page): Promise<number> {
  return page.evaluate(() => window.visualViewport!.scale);
}

function pairAround({ x, y }: Point, reach: number): Pair {
  return [{ x: x - reach, y: y + reach / 2 }, { x: x + reach, y: y - reach / 2 }];
}

/** Two fingers on either side of the middle of what the window shows of `box`, each `reach` away from it sideways. */
async function pairOn(box: Locator, reach: number): Promise<Pair> {
  const { x, y, width, height } = (await box.boundingBox())!;
  const window = box.page().viewportSize()!;
  const middleShown = (start: number, size: number, room: number) => (Math.max(0, start) + Math.min(room, start + size)) / 2;
  return pairAround({ x: middleShown(x, width, window.width), y: middleShown(y, height, window.height) }, reach);
}

async function sizeOf(element: Locator): Promise<{ width: number; height: number }> {
  return (await element.boundingBox())!;
}

async function ownSize(drawing: Locator): Promise<{ width: number; height: number }> {
  return drawing.evaluate((svg: SVGSVGElement) => ({ width: svg.viewBox.baseVal.width, height: svg.viewBox.baseVal.height }));
}

/** Where each finger is on the drawing, as a share of its width and height. */
async function spotsUnder(drawing: Locator, points: Point[]): Promise<Point[]> {
  const { x, y, width, height } = (await drawing.boundingBox())!;
  return points.map((point) => ({ x: (point.x - x) / width, y: (point.y - y) / height }));
}

/** Polled, since a browser hands on a finger's last move with its next frame. */
async function expectSpotsUnder(drawing: Locator, spots: Point[], points: Point[]): Promise<void> {
  const farthestOff = async () => {
    const { x, y, width, height } = (await drawing.boundingBox())!;
    return Math.max(...spots.flatMap((spot, finger) => [Math.abs(x + spot.x * width - points[finger].x), Math.abs(y + spot.y * height - points[finger].y)]));
  };
  await expect.poll(farthestOff).toBeLessThan(2);
}

async function pinch(fingers: Fingers, [first, second]: Pair, to: Pair): Promise<void> {
  await fingers.press(first);
  await fingers.press(second);
  for (let step = 1; step <= 6; step++) await fingers.moveTo([between(first, to[0], step / 6), between(second, to[1], step / 6)]);
}

async function liftBoth(fingers: Fingers): Promise<void> {
  await fingers.liftOne();
  await fingers.liftOne();
}

async function drag(fingers: Fingers, from: Point, to: Point): Promise<void> {
  await fingers.press(from);
  for (let step = 1; step <= 6; step++) await fingers.moveTo([between(from, to, step / 6)]);
  await fingers.liftOne();
}

function between(from: Point, to: Point, share: number): Point {
  return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
}

/** Touch events made by Playwright, sent to `target` as a browser sends them to the element each finger landed on. */
function eventsOn(target: Pick<Locator, "dispatchEvent">): Fingers {
  let held: { identifier: number; clientX: number; clientY: number }[] = [];
  const send = (type: string, changedTouches: typeof held) => target.dispatchEvent(type, { touches: held, targetTouches: held, changedTouches });
  return {
    async press({ x, y }) {
      const landing = { identifier: held.length, clientX: x, clientY: y };
      held = [...held, landing];
      await send("touchstart", [landing]);
    },
    async moveTo(points) {
      held = held.map((touch, finger) => ({ ...touch, clientX: points[finger].x, clientY: points[finger].y }));
      await send("touchmove", held);
    },
    async liftOne() {
      const lifted = held.slice(-1);
      held = held.slice(0, -1);
      await send("touchend", lifted);
    },
  };
}

/** Fingers on the glass, through the Chromium DevTools protocol: the browser scrolls and enlarges the page unless the app stops it. */
async function fingersOn(page: Page): Promise<Fingers> {
  const cdp = await page.context().newCDPSession(page);
  let held: (Point & { id: number })[] = [];
  const send = (type: "touchStart" | "touchMove" | "touchEnd") => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: held });
  return {
    async press(point) {
      held = [...held, { ...point, id: held.length }];
      await send("touchStart");
    },
    async moveTo(points) {
      held = held.map((touch, finger) => ({ ...touch, ...points[finger] }));
      await send("touchMove");
    },
    async liftOne() {
      held = held.slice(0, -1);
      await send("touchEnd");
    },
  };
}
