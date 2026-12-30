import { Locator, Page, expect, test } from "@playwright/test";
import { animationsEnded, caret, choose, editor, expectOutline, freshOutline, openMenu, row, storedValue } from "./helpers";

const SIX_LINES = "Soak the beans overnight.; Drain them.; Fry the onion.; Add the beans.; Cover with water.; Cook for an hour.";

const REPORT = `
Report | :view: read
  Findings
    Contrast | ${SIX_LINES}
    Bullets
      Dots
  Next steps
  Budget
Garden`;

const [REPORT_ID, FINDINGS_ID] = ["i0", "i1"];

async function openPage(page: Page, id: string, title: string) {
  await page.evaluate((hash) => (location.hash = hash), `#/${id}`);
  await expect(page.locator("#title")).toHaveText(title);
  await animationsEnded(page.locator("#tree"));
}

async function openReport(page: Page, outline = REPORT) {
  await freshOutline(page, outline);
  await openPage(page, REPORT_ID, "Report");
}

async function showAs(page: Page, view: "Outline" | "Read" | "Board") {
  await openMenu(page);
  await page.locator("#view-choice").getByRole("radio", { name: view, exact: true }).click();
  await page.keyboard.press("Escape");
}

const readPage = (page: Page) => page.locator(".page.with-read");
const noteOf = (page: Page, title: string) => row(page, title).locator(".note");
const viewOf = async (page: Page, id: string) => (await storedValue(page, "doc"))?.items[id].properties?.view;

async function shownLines(note: Locator): Promise<number> {
  return note.evaluate((field) => {
    const style = getComputedStyle(field);
    const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    return Math.round((field.clientHeight - padding) / parseFloat(style.lineHeight));
  });
}

const weightOf = (page: Page, title: string) => editor(page, title).evaluate((text) => Number(getComputedStyle(text).fontWeight));

test("a row's note of six lines shows all six in Read and three in Outline", { tag: "@phone" }, async ({ page }) => {
  await openReport(page);
  await expect(readPage(page)).toBeVisible();
  expect(await shownLines(noteOf(page, "Contrast"))).toBe(6);
  await showAs(page, "Outline");
  await expect(readPage(page)).toHaveCount(0);
  expect(await shownLines(noteOf(page, "Contrast"))).toBe(3);
});

test.describe("the View row of the menu", () => {
  test("Read writes `view: read`, and Outline removes it", async ({ page }) => {
    await openReport(page, REPORT.replace(" | :view: read", ""));
    await showAs(page, "Read");
    await expect(readPage(page)).toBeVisible();
    await expect.poll(() => viewOf(page, REPORT_ID)).toBe("read");
    await showAs(page, "Outline");
    await expect(readPage(page)).toHaveCount(0);
    await expect.poll(() => viewOf(page, REPORT_ID)).toBeUndefined();
  });

  test("Outline on a page under a Read page writes `view: outline`, whether its Read was from above or its own", async ({ page }) => {
    await openReport(page);
    await openPage(page, FINDINGS_ID, "Findings");
    await expect(readPage(page)).toBeVisible();
    await showAs(page, "Outline");
    await expect(readPage(page)).toHaveCount(0);
    await expect.poll(() => viewOf(page, FINDINGS_ID)).toBe("outline");

    await showAs(page, "Read");
    await expect.poll(() => viewOf(page, FINDINGS_ID)).toBe("read");
    await showAs(page, "Outline");
    await expect.poll(() => viewOf(page, FINDINGS_ID)).toBe("outline");
  });

  test("Read on a page that is in Read from above leaves the page as it is", async ({ page }) => {
    await openReport(page);
    await openPage(page, FINDINGS_ID, "Findings");
    await showAs(page, "Read");
    await expect(readPage(page)).toBeVisible();
    await showAs(page, "Outline");
    await expect.poll(() => viewOf(page, FINDINGS_ID)).toBe("outline");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(readPage(page)).toBeVisible();
    await expect.poll(() => viewOf(page, FINDINGS_ID)).toBeUndefined();
  });

  test("turning a Board off under a Read page gives the outline", async ({ page }) => {
    await openReport(page);
    await openPage(page, FINDINGS_ID, "Findings");
    await showAs(page, "Board");
    await expect(page.locator("#board")).toBeVisible();
    await showAs(page, "Outline");
    await expect(page.locator("#board")).toBeHidden();
    await expect(readPage(page)).toHaveCount(0);
    await expect.poll(() => viewOf(page, FINDINGS_ID)).toBe("outline");
  });

  test("holds its five views on one line, each word whole", { tag: "@phone" }, async ({ page }) => {
    await openReport(page);
    await openMenu(page);
    const views = page.locator("#view-choice [data-view]");
    await expect(views).toHaveText(["Outline", "Read", "Board", "Tree", "Map"]);
    const shown = await views.evaluateAll((buttons) => buttons.map((button) => ({ top: button.getBoundingClientRect().top, cut: button.scrollWidth > button.clientWidth })));
    expect(new Set(shown.map(({ top }) => top)).size).toBe(1);
    expect(shown.filter(({ cut }) => cut)).toEqual([]);
  });

  async function runShowInRead(page: Page) {
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type(">in Read");
    await page.locator("#palette li", { hasText: "Show this page in Read" }).click();
  }

  test("the palette turns Read on and off, and Columns is not offered there", async ({ page }) => {
    await openReport(page, REPORT.replace(" | :view: read", ""));
    await runShowInRead(page);
    await expect(readPage(page)).toBeVisible();
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type(">columns");
    await expect(page.locator("#palette li", { hasText: "Show / hide columns" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await runShowInRead(page);
    await expect(readPage(page)).toHaveCount(0);
  });

  test("the palette leaves a query page under a Read page as it is", async ({ page }) => {
    await openReport(page, "Report | :view: read\n  Open bugs | :type: query; :query: #bug");
    await openPage(page, "i1", "Open bugs");
    await runShowInRead(page);
    await openPage(page, REPORT_ID, "Report");
    await showAs(page, "Outline");
    await expect.poll(() => viewOf(page, REPORT_ID)).toBeUndefined();
    expect(await viewOf(page, "i1")).toBeUndefined();
  });
});

test("a section opened from a Read page shows no bullet and its notes whole", { tag: "@phone" }, async ({ page }) => {
  await openReport(page);
  await openPage(page, FINDINGS_ID, "Findings");
  await page.mouse.move(0, 0);
  await expect(editor(page, "Contrast")).toBeVisible();
  await expect(page.locator("#tree .bullet").filter({ visible: true })).toHaveCount(0);
  expect(await shownLines(noteOf(page, "Contrast"))).toBe(6);
});

test("the arrow of a heading folds it, and the heading then shows its count", { tag: "@phone" }, async ({ page, isMobile }) => {
  await openReport(page);
  const heading = row(page, "Findings");
  const arrow = (await heading.locator(".toggle").boundingBox())!;
  const text = (await heading.locator(".text").boundingBox())!;
  expect(arrow.x).toBeGreaterThanOrEqual(text.x + text.width);
  await choose(heading.locator(".toggle"), isMobile);
  await expect(editor(page, "Contrast")).toHaveCount(0);
  await expect(heading.locator(".fold-count")).toHaveText("2");
  await expect(row(page, "Next steps").locator(".toggle")).toBeHidden();
});

test("a code node keeps its arrow, which folds its code away and back", { tag: "@phone" }, async ({ page, isMobile }) => {
  await openReport(page, "Report | :view: read\n  Snippet | ```js; let cut = 3; ```");
  const arrow = row(page, "Snippet").locator(".toggle");
  await expect(noteOf(page, "Snippet")).toBeVisible();
  await choose(arrow, isMobile);
  await expect(noteOf(page, "Snippet")).toBeHidden();
  await choose(arrow, isMobile);
  await expect(noteOf(page, "Snippet")).toBeVisible();
});

test("a top heading is heavier than a second one, and that than a list item", async ({ page }) => {
  await openReport(page);
  expect(await Promise.all(["Findings", "Bullets", "Dots"].map((title) => weightOf(page, title)))).toEqual([700, 650, 400]);
});

test("a search shows a match that sits in the fifth line of a note", async ({ page }) => {
  await openReport(page);
  await page.locator("#search").fill("cover with water");
  await expect(editor(page, "Next steps")).toHaveCount(0);
  expect(await shownLines(noteOf(page, "Contrast"))).toBe(6);
  const isInsideTheNote = await noteOf(page, "Contrast").evaluate((note) => {
    const [match] = (CSS as unknown as { highlights: Map<string, Iterable<Range>> }).highlights.get("search")!;
    const [painted, shown] = [match.getBoundingClientRect(), note.getBoundingClientRect()];
    return match.toString() === "Cover" && painted.height > 0 && painted.bottom <= shown.bottom;
  });
  expect(isInsideTheNote).toBe(true);
});

test("a page with `columns` shows no columns head in Read, and the menu has no Columns switch", async ({ page }) => {
  await openReport(page, "Report | :columns: hours\n  Paint | :hours: 3\n  Sand | :hours: 4");
  await expect(page.locator("#columns-head")).toBeVisible();
  await showAs(page, "Read");
  await expect(page.locator("#columns-head")).toBeHidden();
  await expect(row(page, "Paint").locator(".prop-chip")).toHaveText("hours 3");
  await openMenu(page);
  await expect(page.locator("#view-choice")).toBeVisible();
  await expect(page.locator('#menu [data-action="toggle-columns"]')).toBeHidden();
});

test("a section with `columns` of its own opens from a Read page as an outline with them", async ({ page }) => {
  await openReport(page, "Report | :view: read\n  Budget | :columns: hours\n    Paint | :hours: 3");
  await openPage(page, "i1", "Budget");
  await expect(readPage(page)).toHaveCount(0);
  await expect(page.locator("#columns-head")).toBeVisible();
});

test("a tap marks an item, Up in the bar moves it above its sibling, and a second tap puts the caret in it", { tag: "@touch" }, async ({ page }) => {
  await openReport(page);
  const bar = page.locator("#toolbar");
  await editor(page, "Budget").tap();
  await expect(page.locator(".item.marked > .row > .body > .text")).toHaveText("Budget");
  await bar.getByRole("button", { name: "Move up" }).tap();
  await expectOutline(page, "Findings\n  Contrast\n  Bullets\n    Dots\nBudget\nNext steps");
  await editor(page, "Budget").tap();
  await expect(editor(page, "Budget")).toBeFocused();
  expect((await caret(page)).text).toBe("Budget");
});

test.describe("with a mouse, the bullet beside the row under the pointer", () => {
  async function bulletBeside(page: Page, title: string): Promise<Locator> {
    const bullet = row(page, title).locator(".bullet");
    await expect(bullet).toBeHidden();
    await editor(page, title).hover();
    await expect(bullet).toBeVisible();
    const [shown, text] = [(await bullet.boundingBox())!, (await row(page, title).boundingBox())!];
    expect(shown.x + shown.width).toBeLessThanOrEqual(text.x + 0.5);
    return bullet;
  }

  test("opens that item on a click", async ({ page }) => {
    await openReport(page);
    await (await bulletBeside(page, "Bullets")).click();
    await expect(page.locator("#title")).toHaveText("Bullets");
  });

  test("opens its menu on a right click", async ({ page }) => {
    await openReport(page);
    await (await bulletBeside(page, "Next steps")).click({ button: "right" });
    await expect(page.locator("#item-menu")).toBeVisible();
    await expect(page.locator("#item-menu-title")).toHaveText("Next steps");
  });

  async function dragByItsBullet(page: Page, title: string, to: { x: number; y: number }) {
    const from = (await (await bulletBeside(page, title)).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y + 8, { steps: 4 });
    await page.mouse.move(to.x, to.y);
    await page.mouse.up();
  }

  test("drags it", async ({ page }) => {
    await openReport(page);
    const above = (await row(page, "Next steps").boundingBox())!;
    await dragByItsBullet(page, "Budget", { x: above.x + 4, y: above.y + 4 });
    await expectOutline(page, "Findings\n  Contrast\n  Bullets\n    Dots\nBudget\nNext steps");
  });

  test("drops it in the space above a heading", async ({ page }) => {
    await openReport(page);
    const heading = (await row(page, "Bullets").boundingBox())!;
    await dragByItsBullet(page, "Budget", { x: heading.x + 4, y: heading.y - 12 });
    await expectOutline(page, "Findings\n  Contrast\n  Budget\n  Bullets\n    Dots\nNext steps");
  });
});

test("Enter adds an item, Tab indents it, and its parent takes the heading's weight", { tag: "@keys" }, async ({ page }) => {
  await openReport(page);
  const [heading, listItem] = [await weightOf(page, "Findings"), await weightOf(page, "Budget")];
  expect(heading).toBeGreaterThan(listItem);
  await editor(page, "Budget").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Paint");
  await page.keyboard.press("Tab");
  await expectOutline(page, "Findings\n  Contrast\n  Bullets\n    Dots\nNext steps\nBudget\n  Paint");
  expect(await weightOf(page, "Budget")).toBe(heading);
});

test("the rows of a mirror keep their bullets", { tag: "@phone" }, async ({ page }) => {
  await openReport(page, "Report | :view: read\n  Plants | :mirror: i2\nGarden\n  Beds");
  await page.mouse.move(0, 0);
  await expect(page.locator("#tree .mirror .mirror-bullet")).toBeVisible();
});
