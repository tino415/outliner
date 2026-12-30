import { Locator, Page, expect, test } from "@playwright/test";
import { editor, freshOutline, openMenu, row } from "./helpers";

const FLOW = "flow | ```mermaid; graph TD; A --> B; ```\nnext";
const OFFLINE_LINE = "Offline: the diagram draws next time the app opens online";

function drawable(page: Page, title: string) {
  return row(page, title).locator(".drawable");
}

async function focusedIsCode(page: Page): Promise<boolean> {
  return page.evaluate(() => document.activeElement?.classList.contains("diagram-code") ?? false);
}

test("a mermaid code node draws its diagram in place of its code", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, FLOW);
  await expect(drawable(page, "flow").locator(".diagram svg")).toBeVisible();
  await expect(drawable(page, "flow")).toHaveClass(/\bdrawn\b/);
  await expect(drawable(page, "flow").locator(".code-language")).toHaveText("mermaid");
  expect(await drawable(page, "flow").locator(".note.code").evaluate((code) => code.getBoundingClientRect().height)).toBeLessThanOrEqual(1);
});

test("a click on the drawing opens the code, which redraws as it is typed and shows Mermaid's message for a mistake", async ({ page }) => {
  await freshOutline(page, FLOW);
  const diagram = drawable(page, "flow").locator(".diagram");
  await diagram.locator("svg").click();
  expect(await focusedIsCode(page)).toBe(true);
  await expect(drawable(page, "flow").locator(".note.code")).toBeVisible();
  await expect(diagram.locator("svg")).toBeVisible();

  await page.keyboard.press("Enter");
  await page.keyboard.type("B --> Charlie");
  await expect(diagram.locator("svg")).toContainText("Charlie");

  await page.keyboard.type(" -->");
  await expect(diagram.locator(".diagram-error")).not.toHaveText("");
  await expect(diagram.locator("svg")).toHaveCount(0);

  await editor(page, "next").click();
  await expect(diagram.locator(".diagram-error")).toBeVisible();
  await expect(drawable(page, "flow").locator(".note.code")).toHaveText("graph TD\nA --> B\nB --> Charlie -->");
});

test("a page whose note is mermaid code draws it under its title", async ({ page }) => {
  await freshOutline(page, FLOW);
  await page.goto("./#/i0");
  await expect(page.locator(".page-head .drawable .diagram svg")).toBeVisible();
});

test("a click on the drawing under open code keeps the code open with its caret", async ({ page }) => {
  await freshOutline(page, FLOW);
  const diagram = drawable(page, "flow").locator(".diagram");
  await diagram.locator("svg").click();
  await page.keyboard.press("Enter");
  await page.keyboard.type("B --> Charlie");
  await expect(diagram.locator("svg")).toContainText("Charlie");
  await diagram.locator("svg").click();
  expect(await focusedIsCode(page)).toBe(true);
  await page.keyboard.type("s");
  await expect(drawable(page, "flow").locator(".note.code")).toHaveText("graph TD\nA --> B\nB --> Charlies");
});

test("two nodes drawing the same code give their drawings ids of their own", async ({ page }) => {
  await freshOutline(page, `${FLOW}\nagain | \`\`\`mermaid; graph TD; A --> B; \`\`\``);
  await expect(page.locator(".drawable .diagram svg")).toHaveCount(2);
  const ids = await page.locator(".drawable .diagram svg").evaluateAll((drawings) => drawings.map((drawing) => drawing.id));
  expect(new Set(ids).size).toBe(2);
});

test("in the Tree the code of a drawn diagram takes no room", async ({ page }) => {
  await freshOutline(page, "Plan\n  flow | ```mermaid; graph TD; A --> B; ```");
  await page.locator(".row").filter({ hasText: "Plan" }).first().locator(".bullet").click();
  await openMenu(page);
  await page.locator("#view-choice").getByRole("radio", { name: "Tree", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#tree.sideways .drawable.drawn svg")).toBeVisible();
  expect(await page.locator("#tree.sideways .drawable .note.code").evaluate((code) => code.getBoundingClientRect().width)).toBeLessThanOrEqual(1);
});

test.describe("an opened page's diagram", () => {
  const TALK = "talk | ```mermaid; sequenceDiagram; Phone->>Server: sign in; Server->>Database: look up; Database->>Archive: copy; ```";
  const LAPTOP = { width: 1400, height: 795 };
  const TABLET_UPRIGHT = { width: 875, height: 1320 };
  const PHONE_UPRIGHT = { width: 412, height: 839 };
  const opened = (page: Page) => page.locator(".page-head > .drawable");
  const openedCode = (page: Page) => page.locator("#title-note");

  async function openTalk(page: Page, viewport: { width: number; height: number }, outline = TALK) {
    await page.setViewportSize(viewport);
    await freshOutline(page, `${outline}\nnext`);
    await openPage(page, "i0");
    await expect(opened(page).locator(".diagram svg")).toBeVisible();
  }

  async function openPage(page: Page, id: string) {
    await page.evaluate((hash) => (location.hash = hash), `#/${id}`);
    await expect(openedCode(page)).toHaveAttribute("data-id", id);
  }

  async function chooseView(page: Page, name: string) {
    await openMenu(page);
    await page.locator("#view-choice").getByRole("radio", { name, exact: true }).click();
    await page.keyboard.press("Escape");
  }

  async function widthOf(locator: Locator): Promise<number> {
    return locator.evaluate((element) => element.getBoundingClientRect().width);
  }

  async function sizes(page: Page) {
    return opened(page)
      .locator(".diagram")
      .evaluate((box) => {
        const drawing = box.querySelector("svg")!;
        return {
          own: drawing.viewBox.baseVal.width,
          shown: drawing.getBoundingClientRect().width,
          scrolls: box.scrollWidth > box.clientWidth,
          pageScrolls: document.scrollingElement!.scrollWidth > document.documentElement.clientWidth,
        };
      });
  }

  test("wider than the column shows whole at its own size in a wide window", { tag: "@keys" }, async ({ page }) => {
    await openTalk(page, LAPTOP);
    const { own, shown, scrolls, pageScrolls } = await sizes(page);
    expect(own).toBeGreaterThan(await widthOf(page.locator(".title-line")));
    expect(shown).toBeCloseTo(own, 0);
    expect(scrolls).toBe(false);
    expect(pageScrolls).toBe(false);
  });

  test("that fits at three quarters of its size or more shrinks to fit and does not scroll", { tag: ["@keys", "@phone"] }, async ({ page }) => {
    await openTalk(page, TABLET_UPRIGHT);
    const { own, shown, scrolls, pageScrolls } = await sizes(page);
    expect(shown).toBeLessThan(own);
    expect(shown).toBeGreaterThanOrEqual(0.75 * own);
    expect(shown).toBeGreaterThan(await widthOf(page.locator(".title-line")));
    expect(scrolls).toBe(false);
    expect(pageScrolls).toBe(false);
  });

  test("that shrinks leaves no blank band when its code fixes the drawing's height", async ({ page }) => {
    await openTalk(page, TABLET_UPRIGHT, TALK.replace("sequenceDiagram", '%%{init: {"sequence": {"useMaxWidth": false}}}%%; sequenceDiagram'));
    const drawing = opened(page).locator(".diagram svg");
    const own = await drawing.evaluate((svg: SVGSVGElement) => svg.viewBox.baseVal.width / svg.viewBox.baseVal.height);
    const shown = (await drawing.boundingBox())!;
    expect(shown.width / shown.height).toBeCloseTo(own, 1);
  });

  test("opens its code on a click in a box as wide as the drawing's", async ({ page }) => {
    await openTalk(page, LAPTOP);
    const drawingBox = await widthOf(opened(page).locator(".diagram"));
    expect(drawingBox).toBeGreaterThan(await widthOf(page.locator(".title-line")));
    await opened(page).locator(".diagram svg").click();
    expect(await focusedIsCode(page)).toBe(true);
    expect(await widthOf(openedCode(page))).toBeCloseTo(drawingBox, 0);
  });

  test("keeps its box wide through a mistake in the code, and a broken diagram opened next has the column's width", async ({ page }) => {
    await openTalk(page, LAPTOP, `${TALK}\nbroken | \`\`\`mermaid; graph TD; A -->; \`\`\``);
    const column = await widthOf(page.locator(".title-line"));
    await opened(page).locator(".diagram svg").click();
    await page.keyboard.press("Enter");
    await page.keyboard.type("Phone->>");
    await expect(opened(page).locator(".diagram-error")).toBeVisible();
    expect(await widthOf(openedCode(page))).toBeGreaterThan(column);

    await openPage(page, "i1");
    await expect(opened(page).locator(".diagram-error")).toBeVisible();
    expect(await widthOf(opened(page))).toBeCloseTo(column, 0);
  });

  test("gives its box the column's width again once its code is emptied", async ({ page }) => {
    await openTalk(page, LAPTOP);
    await opened(page).locator(".diagram svg").click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Delete");
    await expect(opened(page).locator(".diagram svg")).toHaveCount(0);
    expect(await widthOf(opened(page))).toBeCloseTo(await widthOf(page.locator(".title-line")), 0);
  });

  test("that would shrink more keeps its own size and scrolls, and the page does not", { tag: "@phone" }, async ({ page }) => {
    await openTalk(page, PHONE_UPRIGHT);
    const { own, shown, scrolls, pageScrolls } = await sizes(page);
    expect(shown).toBeCloseTo(own, 0);
    expect(scrolls).toBe(true);
    expect(pageScrolls).toBe(false);
  });

  test("leaves a diagram in a row inside the column in a wide window", async ({ page }) => {
    await page.setViewportSize(LAPTOP);
    await freshOutline(page, `${TALK}\nnext`);
    await expect(drawable(page, "talk").locator(".diagram svg")).toBeVisible();
    const box = drawable(page, "talk").locator(".diagram");
    expect(await widthOf(box)).toBeLessThanOrEqual(await widthOf(page.locator("#tree")));
    expect(await box.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  });

  test("has a language button that opens the list of languages, with the code closed and with it open", async ({ page }) => {
    await openTalk(page, LAPTOP);
    const languages = page.locator("#palette input");
    const button = page.locator("#title-code-language");
    const besideDrawing = await button.boundingBox();
    await button.click();
    await expect(languages).toHaveAttribute("placeholder", "Language…");
    await page.keyboard.press("Escape");
    await expect(languages).toBeHidden();

    await opened(page).locator(".diagram svg").click();
    expect(await focusedIsCode(page)).toBe(true);
    expect(await button.boundingBox()).toEqual(besideDrawing);
    await button.click();
    await expect(languages).toHaveAttribute("placeholder", "Language…");
  });

  for (const view of ["Tree", "Map"]) {
    test(`stays inside the title's node on a ${view} page`, async ({ page }) => {
      await openTalk(page, LAPTOP, `${TALK}\n  child`);
      await chooseView(page, view);
      await expect(page.locator(".page:is(.with-sideways, .with-map)")).toBeVisible();
      const node = (await page.locator(".page-head").boundingBox())!;
      const box = (await opened(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(node.x);
      expect(box.x + box.width).toBeLessThanOrEqual(node.x + node.width);
    });
  }

  test("stays wide on a Board page and while a search is on", async ({ page }) => {
    await openTalk(page, LAPTOP, `${TALK}\n  child`);
    const wide = await widthOf(opened(page));
    expect(wide).toBeGreaterThan(await widthOf(page.locator(".title-line")));
    await page.locator("#search").fill("child");
    await expect(page.locator(".page.with-search-summary")).toBeVisible();
    expect(await widthOf(opened(page))).toBeCloseTo(wide, 0);
    await page.locator("#search").fill("");
    await chooseView(page, "Board");
    await expect(page.locator(".page.with-board")).toBeVisible();
    expect(await widthOf(opened(page))).toBeCloseTo(wide, 0);
  });
});

test.describe("a part of Mermaid that cannot be fetched", { tag: "@keys" }, () => {
  test.use({ serviceWorkers: "block" });

  test("leaves the code with the offline line", async ({ page, browserName }) => {
    await page.route("**/assets/mermaid/**", (route) => route.abort());
    await freshOutline(page, FLOW);
    await expect(drawable(page, "flow").locator(".diagram-offline")).toHaveText(OFFLINE_LINE);
    await expect(drawable(page, "flow").locator(".note.code")).toBeVisible();
    if (browserName !== "firefox") return;
    await page.unroute("**/assets/mermaid/**");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(drawable(page, "flow").locator(".diagram svg")).toBeVisible();
  });

  test("for a diagram type not drawn before shows the offline line, not an error", async ({ page }) => {
    let fetching = true;
    await page.route("**/assets/mermaid/**", (route) => (fetching ? route.continue() : route.abort()));
    await freshOutline(page, `${FLOW}\ntalk`);
    await expect(drawable(page, "flow").locator(".diagram svg")).toBeVisible();
    fetching = false;
    await editor(page, "talk").click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("```mermaid");
    await page.keyboard.press("Enter");
    await page.keyboard.type("sequenceDiagram\nAlice->>Bob: hi");
    await expect(page.locator(".drawable .diagram-offline")).toHaveText(OFFLINE_LINE);
    await expect(page.locator(".drawable .diagram-error")).toHaveCount(0);
  });
});
