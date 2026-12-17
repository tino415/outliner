import { Page, expect, test } from "@playwright/test";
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
