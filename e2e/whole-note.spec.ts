import { Locator, Page, expect, test } from "@playwright/test";
import { freshOutline, openMenu, row } from "./helpers";

const NOTE_LINES = ["Soak the beans overnight.", "Drain them.", "Fry the onion.", "Add the beans.", "Cover with water.", "Cook for an hour.", "Salt at the end.", "Serve with bread."];

const recipeWith = (noteLines: string[]) => `Recipe | ${noteLines.join("; ")}\n  Shopping\n    beans\n  Leftovers`;
const RECIPE = recipeWith(NOTE_LINES);
const TALLER_THAN_THE_WINDOW = recipeWith(Array.from({ length: 80 }, (_, i) => `Step ${i + 1}`));

const titleNote = (page: Page) => page.locator("#title-note");

async function openRecipe(page: Page, outline = RECIPE) {
  await freshOutline(page, outline);
  await page.evaluate(() => (location.hash = "#/i0"));
  await expect(page.locator("#title")).toHaveText("Recipe");
  await expect(titleNote(page)).not.toBeFocused();
}

async function showAs(page: Page, view: "Tree" | "Map") {
  await openMenu(page);
  await page.locator("#view-choice").getByRole("radio", { name: view, exact: true }).click();
  await page.keyboard.press("Escape");
}

async function isCut(note: Locator): Promise<boolean> {
  return note.evaluate((field) => field.scrollHeight > field.clientHeight);
}

async function shownLines(note: Locator): Promise<number> {
  return note.evaluate((field) => {
    const style = getComputedStyle(field);
    const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    return Math.round((field.clientHeight - padding) / parseFloat(style.lineHeight));
  });
}

async function expectWhole(note: Locator) {
  expect(await isCut(note)).toBe(false);
  expect(await shownLines(note)).toBe(NOTE_LINES.length);
}

async function expectCutAtThreeLines(note: Locator) {
  expect(await isCut(note)).toBe(true);
  expect(await shownLines(note)).toBe(3);
}

test("an opened page shows its own note whole", { tag: "@phone" }, async ({ page }) => {
  await openRecipe(page);
  await expectWhole(titleNote(page));
});

for (const [kind, settings] of Object.entries({ board: [":view: board"], query: [":type: query", ":query: beans"] })) {
  test(`a ${kind} page shows its own note whole`, async ({ page }) => {
    await openRecipe(page, recipeWith([...settings, ...NOTE_LINES]));
    await expect(page.locator(`.page.with-${kind}`)).toBeVisible();
    await expectWhole(titleNote(page));
  });
}

test.describe("a page whose note is taller than the window opens at its top", { tag: "@keys" }, () => {
  async function expectOpenedAtTheTop(page: Page) {
    await expect(page.locator("#title")).toHaveText("Recipe");
    await expect(page.locator(".item.marked > .row > .body > .text")).toHaveText("Shopping");
    await expect(page.locator("#title")).toBeInViewport();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  }

  test("from its bullet, and after a reload", async ({ page }) => {
    await freshOutline(page, TALLER_THAN_THE_WINDOW);
    await row(page, "Recipe").locator(".bullet").click();
    await expectOpenedAtTheTop(page);
    await page.reload();
    await expectOpenedAtTheTop(page);
  });

  test("from the key that zooms into the marked item", async ({ page }) => {
    await freshOutline(page, TALLER_THAN_THE_WINDOW);
    await expect(page.locator(".item.marked > .row > .body > .text")).toHaveText("Recipe");
    await page.keyboard.press("Control+]");
    await expectOpenedAtTheTop(page);
  });

  test("from the key that zooms into a marked item with no children, low in a scrolled list", async ({ page }) => {
    const rowsAbove = Array.from({ length: 60 }, (_, i) => `Row ${i + 1}`);
    await freshOutline(page, [...rowsAbove, TALLER_THAN_THE_WINDOW.split("\n")[0]].join("\n"));
    await row(page, "Recipe").locator(".text").click();
    await page.keyboard.press("Escape");
    await expect(page.locator(".item.marked > .row > .body > .text")).toHaveText("Recipe");
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await page.keyboard.press("Control+]");
    await expect(page.locator("#title")).toHaveText("Recipe");
    await expect(page.locator("#title")).toBeInViewport();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
});

test("while a search is on, the page's note is cut, so the matches stay in view", async ({ page }) => {
  await openRecipe(page, TALLER_THAN_THE_WINDOW);
  await page.locator("#search").fill("leftovers");
  await expect(page.locator("#search-summary")).toBeInViewport();
  await expect(row(page, "Leftovers")).toBeInViewport();
  await expectCutAtThreeLines(titleNote(page));
  await page.locator("#search").fill("");
  await expect.poll(() => isCut(titleNote(page))).toBe(false);
});

test("a marked item in a list keeps its note cut at three lines", async ({ page }) => {
  await freshOutline(page, RECIPE);
  await expect(page.locator(".item.marked > .row > .body > .text")).toHaveText("Recipe");
  await expectCutAtThreeLines(row(page, "Recipe").locator(".note"));
});

test("on a Tree page and on a Map page the title's note stays cut at three lines", async ({ page }) => {
  await openRecipe(page);
  await showAs(page, "Tree");
  await expect(page.locator("#tree.sideways")).toBeVisible();
  await expectCutAtThreeLines(titleNote(page));
  await showAs(page, "Map");
  await expect(page.locator("#tree.map")).toBeVisible();
  await expectCutAtThreeLines(titleNote(page));
});
