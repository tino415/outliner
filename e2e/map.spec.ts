import { Page, expect, test } from "@playwright/test";
import { caret, editor, expectOutline, freshOutline, row, storedValue } from "./helpers";

const PLAN = "Plan\n  Pro: one\n    a\n    b\n  Pro: two\n    c\n  Con: three\n    d\n      deep\n        deeper\n    e";

async function openPage(page: Page, outline = PLAN) {
  await freshOutline(page, outline);
  await page.locator(".row").filter({ hasText: "Plan" }).first().locator(".bullet").click();
  await expect(page.locator("#title")).toHaveText("Plan");
}

async function showAs(page: Page, view: "Outline" | "Tree" | "Map") {
  await page.locator("#menu-button").click();
  await page.locator("#view-choice").getByRole("radio", { name: view, exact: true }).click();
  await expect(page.locator("#view-choice").getByRole("radio", { name: view, exact: true })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
}

async function openMap(page: Page, outline = PLAN) {
  await openPage(page, outline);
  await showAs(page, "Map");
  await expect(page.locator("#tree.map")).toBeVisible();
}

async function storedPlan(page: Page) {
  const stored = await storedValue<{ items: Record<string, { text: string; children: string[]; properties?: Record<string, string> }> }>(page, "doc");
  return { items: stored!.items, plan: Object.values(stored!.items).find((item) => item.text === "Plan")! };
}

type Box = { x: number; y: number; width: number; height: number };

function overlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

async function nodeBoxes(page: Page): Promise<Box[]> {
  return page.locator(".page-head, #tree .row").evaluateAll((nodes) => nodes.map((each) => each.getBoundingClientRect().toJSON() as Box));
}

async function expectNoOverlap(page: Page) {
  const nodes = await nodeBoxes(page);
  for (const [index, node] of nodes.entries()) for (const other of nodes.slice(index + 1)) expect(overlap(node, other)).toBe(false);
}

test.describe("the map view", { tag: "@keys" }, () => {
  test("Map in the View row sets the view and draws the title in the middle, its branches all around it", async ({ page }) => {
    await openMap(page);
    await expect.poll(async () => (await storedPlan(page)).plan.properties?.view).toBe("map");
    const title = (await page.locator(".page-head").boundingBox())!;
    const nodes = await page.locator("#tree .row").evaluateAll((rows) => rows.map((each) => each.getBoundingClientRect().toJSON() as Box));
    expect(nodes).toHaveLength(9);
    expect(nodes.some((node) => node.x + node.width < title.x)).toBe(true);
    expect(nodes.some((node) => node.x > title.x + title.width)).toBe(true);
    expect(nodes.some((node) => node.y + node.height < title.y)).toBe(true);
    expect(nodes.some((node) => node.y > title.y + title.height)).toBe(true);
    await expectNoOverlap(page);
  });

  test("typing in a node keeps the caret, and no two nodes overlap afterwards", async ({ page }) => {
    await openMap(page);
    await editor(page, "a").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" branch with a text long enough to wrap onto a second line");
    expect(await caret(page)).toEqual({ text: "a branch with a text long enough to wrap onto a second line", offset: 59 });
    await expectNoOverlap(page);
  });

  test("Enter adds a node, Tab puts it under the node before it and Shift-Tab brings it back", async ({ page }) => {
    await openMap(page);
    await editor(page, "b").click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("new");
    await expectOutline(page, "Pro: one\n  a\n  b\n  new\nPro: two\n  c\nCon: three\n  d\n    deep\n  e");
    await page.keyboard.press("Tab");
    await expectOutline(page, "Pro: one\n  a\n  b\n    new\nPro: two\n  c\nCon: three\n  d\n    deep\n  e");
    await page.keyboard.press("Shift+Tab");
    await expectOutline(page, "Pro: one\n  a\n  b\n  new\nPro: two\n  c\nCon: three\n  d\n    deep\n  e");
    expect(await caret(page)).toEqual({ text: "new", offset: 3 });
    await expectNoOverlap(page);
  });

  test("the fold button hides a branch and shows its count, and the outline shows it folded", async ({ page }) => {
    await openMap(page);
    await row(page, "Con: three").locator(".toggle").click();
    await expect(row(page, "d")).toHaveCount(0);
    await expect(row(page, "Con: three").locator(".fold-count")).toHaveText("2");
    await showAs(page, "Outline");
    await expect(page.locator("#tree.map")).toHaveCount(0);
    await expectOutline(page, "Pro: one\n  a\n  b\nPro: two\n  c\nCon: three");
  });

  test("a third-level node shows what is under it as N inside, which opens its page, and takes no Tab", async ({ page }) => {
    await openMap(page);
    await expect(row(page, "deeper")).toHaveCount(0);
    await expect(row(page, "deep").locator(".toggle")).toBeHidden();
    await editor(page, "deep").click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("next");
    await expectOutline(page, "Pro: one\n  a\n  b\nPro: two\n  c\nCon: three\n  d\n    deep\n    next\n  e");
    await page.keyboard.press("Tab");
    await expectOutline(page, "Pro: one\n  a\n  b\nPro: two\n  c\nCon: three\n  d\n    deep\n    next\n  e");
    await row(page, "deep").getByRole("link", { name: "1 inside" }).click();
    await expect(page.locator("#title")).toHaveText("deep");
    await expectOutline(page, "deeper");
  });

  test("a drag onto a node makes the item its last child, and a drop between nodes snaps back", async ({ page }) => {
    await openMap(page);
    const drag = async (text: string, to: () => Promise<{ x: number; y: number }>) => {
      const from = (await row(page, text).locator(".bullet").boundingBox())!;
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(from.x + 30, from.y + 30, { steps: 4 });
      const point = await to();
      await page.mouse.move(point.x, point.y, { steps: 10 });
      await page.mouse.up();
    };
    const middleOf = (text: string) => async () => {
      const box = (await row(page, text).boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    await drag("a", middleOf("c"));
    await expectOutline(page, "Pro: one\n  b\nPro: two\n  c\n    a\nCon: three\n  d\n    deep\n  e");
    const title = (await page.locator(".page-head").boundingBox())!;
    await drag("e", async () => ({ x: title.x - 40, y: title.y + title.height / 2 }));
    await expectOutline(page, "Pro: one\n  b\nPro: two\n  c\n    a\nCon: three\n  d\n    deep\n  e");
    await drag("e", middleOf("deep"));
    await expectOutline(page, "Pro: one\n  b\nPro: two\n  c\n    a\nCon: three\n  d\n    deep\n  e");
  });

  test("Tree after Map opens the tree with its title half way down", async ({ page }) => {
    const many = Array.from({ length: 30 }, (_, index) => `  branch ${index + 1}`).join("\n");
    await openMap(page, `Plan\n${many}`);
    await showAs(page, "Tree");
    await expect(page.locator("#tree.sideways")).toBeVisible();
    const scroller = (await page.locator("#page").boundingBox())!;
    const title = (await page.locator(".page-head").boundingBox())!;
    expect(Math.abs(title.y + title.height / 2 - (scroller.y + scroller.height / 2))).toBeLessThan(40);
  });

  test("the arrows walk the nodes in the outline's order, from the title on", async ({ page }) => {
    await openMap(page);
    await page.locator("#title").click();
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowDown");
    expect((await caret(page)).text).toBe("Pro: one");
    await page.keyboard.press("ArrowDown");
    expect((await caret(page)).text).toBe("a");
    await editor(page, "b").click();
    await page.keyboard.press("ArrowDown");
    expect((await caret(page)).text).toBe("Pro: two");
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowRight");
    expect(await caret(page)).toEqual({ text: "c", offset: 0 });
    await page.keyboard.press("ArrowLeft");
    expect((await caret(page)).text).toBe("Pro: two");
    await page.keyboard.press("ArrowUp");
    expect((await caret(page)).text).toBe("b");
  });

  test("the palette shows the page as a map, and Columns is not offered there", async ({ page }) => {
    await openPage(page);
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type(">as a map");
    await page.keyboard.press("Enter");
    await expect(page.locator("#tree.map")).toBeVisible();
    await page.locator("#menu-button").click();
    await expect(page.locator("#menu").getByText("Columns", { exact: true })).toBeHidden();
  });
});

test("on a phone a Map page opens with its title in the window, and the node typed in stays in view", { tag: "@phone" }, async ({ page }) => {
  await openMap(page);
  await expect(page.locator(".page-head")).toBeInViewport();
  await editor(page, "deep").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" and a longer text that wraps in its node");
  await expect(editor(page, "deep and a longer text that wraps in its node")).toBeInViewport();
});

test("a finger dragged sideways across a map node scrolls the map and completes nothing", { tag: "@touch" }, async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "real touch input is sent through the Chromium DevTools protocol");
  await openMap(page);
  const scroller = page.locator("#page");
  const before = await scroller.evaluate((element) => element.scrollLeft);
  const box = (await editor(page, "Pro: one").boundingBox())!;
  const y = box.y + box.height / 2;
  const x = box.x + box.width - 4;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let step = 1; step <= 10; step++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - step * 15, y }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => scroller.evaluate((element) => element.scrollLeft)).toBeGreaterThan(before + 50);
  await expect(page.locator(".swipe-band")).toHaveCount(0);
  await expect(page.locator("#item-menu")).toBeHidden();
  await expectOutline(page, "Pro: one\n  a\n  b\nPro: two\n  c\nCon: three\n  d\n    deep\n  e");
});
