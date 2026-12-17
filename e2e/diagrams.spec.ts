import { Page, expect, test } from "@playwright/test";
import { editor, freshOutline, row } from "./helpers";

const FLOW = "flow | ```mermaid; graph TD; A --> B; ```\nnext";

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
