import { Page, expect, test } from "@playwright/test";
import { choose, clickEnd, freshOutline, row } from "./helpers";

function childrenOf(page: Page, text: string) {
  return page.locator(".item", { has: page.locator(":scope > .row > .body > .text", { hasText: new RegExp(`^${text}$`) }) }).locator(":scope > .children .text");
}

test.describe("Help", { tag: "@phone" }, () => {
  test("lists a section per feature, and the Logbook section says where each setting is written", async ({ page, isMobile }, info) => {
    await freshOutline(page, "Garden");
    await choose(row(page, "Help").locator(".bullet"), isMobile);
    await expect(page.locator("#title")).toHaveText("Help");
    await expect(row(page, "Logbook").locator(".note")).toHaveText("Records when an item moves from one child of a page to another, as cards move between columns, and the notes logged on it");
    await choose(row(page, "Logbook").locator(".bullet"), isMobile);
    await expect(childrenOf(page, "On a page")).toHaveText(["`logging: moves` log every move into one of its children"]);
    await expect(childrenOf(page, "On one of its children")).toHaveText(["`logging: nil` skip moves into this one"]);
    await page.screenshot({ path: `screenshots/${info.project.name}-help-logbook.png` });
  });

  test("is:setting lists every setting line, and a search for logbook lists no line of Help", async ({ page }) => {
    await freshOutline(page, "Garden logbook");
    await page.locator("#search").fill("is:setting logging");
    await expect(page.locator(".tree .match > .row .text")).toHaveText(["`logging: moves` log every move into one of its children", "`logging: nil` skip moves into this one"]);
    await page.locator("#search").fill("logbook");
    await expect(page.locator(".tree .match > .row .text")).toHaveText(["Garden logbook"]);
  });
});

test("Help cannot be deleted, and says so", async ({ page }) => {
  await freshOutline(page, "Garden");
  await row(page, "Help").locator(".text").click();
  await page.keyboard.press("ControlOrMeta+Shift+Backspace");
  await expect(page.locator("#toast")).toContainText("Help stays");
  await expect(row(page, "Help")).toBeVisible();
});

test("setting a property offers the reserved keys with what they do, and a setting's values each with a line", async ({ page }, info) => {
  await freshOutline(page, "Tasks");
  await clickEnd(page, "Tasks");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("p");
  await page.keyboard.type("loggi");
  await expect(page.locator("#palette li").first().locator(".palette-text")).toHaveText("logging");
  await expect(page.locator("#palette li").first().locator(".palette-path")).toHaveText("Logs moves into the page's children, as org mode logs TODO states");
  await page.keyboard.press("Enter");
  await expect(page.locator("#palette .palette-hint")).toHaveText("Logs moves into the page's children, as org mode logs TODO states");
  await expect(page.locator("#palette li .palette-text")).toHaveText(["moves", "nil", "About logging…"]);
  await expect(page.locator("#palette li .palette-path")).toHaveText(["log every move into one of its children", "skip moves into this one", "Help"]);
  await page.waitForTimeout(200);
  await page.screenshot({ path: `screenshots/${info.project.name}-property-values.png` });
  await page.keyboard.type("mvoes");
  await page.keyboard.press("Enter");
  await expect(page.locator("#palette li")).toHaveText(["Nothing found"]);
  await page.keyboard.press("Escape");
  await expect(row(page, "Tasks").locator(".prop-chip")).toHaveCount(0);
});

test("a setting's chip says what it does on hover, and its palette opens its Help section", async ({ page }) => {
  await freshOutline(page, "Tasks | :logging: moves");
  const chip = row(page, "Tasks").locator(".prop-chip");
  await expect(chip).toHaveAttribute("title", "logging: moves, log every move into one of its children");
  await chip.click();
  await page.locator("#palette li", { hasText: "About logging…" }).click();
  await expect(page.locator("#title")).toHaveText("Logbook");
});

test("typing a setting line in a note offers its values with what they do", async ({ page }) => {
  await freshOutline(page, "Tasks");
  await clickEnd(page, "Tasks");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type(":logging: ");
  const list = page.locator(".completion");
  await expect(list.locator("li .completion-word")).toHaveText(["moves", "nil"]);
  await expect(list.locator("li .completion-detail")).toHaveText(["log every move into one of its children", "skip moves into this one"]);
});
