import { Page, expect, test } from "@playwright/test";
import { caret, clickEnd, freshOutline, row, storedValue } from "./helpers";

const OUTLINE = [
  "Open features | :type: query; :query: #feature is:open -draft",
  "Projects",
  "  Outliner",
  "    Query views #feature",
  "    Crash on paste #bug",
  "    Agenda #feature",
  "  Garden",
  "    Fence #feature 2026-10-15",
  "Inbox",
  "  Draft #feature",
  "This week | :type: query; :query: #feature; :group: date",
].join("\n");

const queryRow = (page: Page, text: string) => page.locator("#listing .listed-item").filter({ has: page.locator(".text", { hasText: text }) });

async function openView(page: Page, id: string) {
  await page.clock.setFixedTime(new Date(2026, 9, 19, 12));
  await freshOutline(page, OUTLINE);
  await page.goto(`./#/${id}`);
}

test("a query node lists the matching items from all over the outline, under where they live", { tag: "@phone" }, async ({ page }, info) => {
  await openView(page, "i0");
  await expect(page.locator("#title")).toHaveText("Open features");
  await expect(page.locator("#title-props .type-field.query")).toHaveText("#feature is:open -draft");
  await expect(page.locator("#title-props .type-field .tag")).toHaveCount(0);
  await expect(page.locator("#tree")).toBeHidden();
  await expect(page.locator("#listing .listed-section h2")).toHaveText(["Projects / Outliner", "Projects / Garden"]);
  await expect(page.locator("#listing .listed-item .text")).toHaveText(["Query views", "Agenda", "Fence 2026-10-15"]);
  await page.screenshot({ path: `screenshots/${info.project.name}-query-view.png` });
  await page.locator("#listing .listed-section h2 a", { hasText: "Projects / Garden" }).click();
  await expect(page.locator("#title")).toHaveText("Garden");
  await expect(page.locator(".tree .text")).toHaveText(["Fence 2026-10-15"]);
});

test("items in a query view are edited and completed where they live, and leave a view that wants them open", async ({ page }) => {
  await openView(page, "i0");
  const feature = queryRow(page, "Agenda").locator(".text");
  await feature.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" built in");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.locator("#listing .listed-item .text")).toHaveText(["Query views", "Fence 2026-10-15"]);
  await page.goto("./#/i2");
  await expect(page.locator(".tree .completed > .row .text")).toHaveText(["Agenda built in"]);
});

test("a query view with :group: date lists the overdue items, then by day, then those without a date", async ({ page }) => {
  await openView(page, "i10");
  await expect(page.locator("#listing .listed-section h2")).toHaveText(["Overdue", "Without a date"]);
  await expect(page.locator("#listing .listed-section").first().locator(".text")).toHaveText(["Fence 2026-10-15"]);
  await expect(queryRow(page, "Fence").locator(".listed-path")).toHaveText("Projects / Garden");
});

test("Enter in a query view's title adds no child", async ({ page }) => {
  await openView(page, "i0");
  await page.locator("#title").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(page.locator("#title")).not.toBeFocused();
  await expect(page.locator("#listing .listed-item")).toHaveCount(3);
});

test("a query that matches nothing says what it looked for", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 19, 12));
  await freshOutline(page, "Bugs | :type: query; :query: #bug\nGroceries");
  await page.goto("./#/i0");
  await expect(page.locator("#listing .listed-empty")).toHaveText("Nothing matches #bug.");
});

test("in a query view, keys that would move an item in the outline do nothing", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 19, 12));
  await freshOutline(page, "This week | :type: query; :query: date:<=+7d; :group: date\nHome\n  Pay rent 2026-10-15\n  Water plants 2026-10-21");
  await page.goto("./#/i0");
  const water = queryRow(page, "Water plants").locator(".text");
  await water.click();
  await page.keyboard.press("End");
  for (const key of ["Tab", "Shift+Tab", "Alt+Shift+ArrowUp", "Alt+Shift+Enter", "Enter"]) await page.keyboard.press(key);
  await expect(water).not.toBeFocused();
  await water.click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Backspace");
  expect(await caret(page)).toEqual({ text: "Water plants 2026-10-21", offset: 0 });
  await page.goto("./#/i1");
  await expect(page.locator(".tree > .item > .row .text")).toHaveText(["Pay rent 2026-10-15", "Water plants 2026-10-21"]);
});

async function storedProperties(page: Page, text: string): Promise<Record<string, string> | undefined> {
  const doc = await storedValue(page, "doc");
  return Object.values<{ text: string; properties?: Record<string, string> }>(doc?.items ?? {}).find((item) => item.text === text)?.properties;
}

test("a query node's row has a magnifier for a bullet and its search on a line under the name, with no type or query chip", { tag: "@phone" }, async ({ page }, info) => {
  await freshOutline(page, "Open work | :type: query; :query: is:open; :group: date\nWaiting | :type: query\nPlain");
  const view = row(page, "Open work");
  await expect(view.locator(":scope > .bullet .query-mark")).toHaveCount(1);
  await expect(view.locator(".type-field")).toHaveText("is:open");
  await expect(view.locator(".props .prop-chip")).toHaveText(["group date"]);
  await expect(row(page, "Waiting").locator(".type-field.placeholder")).toHaveText("search…");
  await expect(row(page, "Plain").locator(".query-mark")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath(`${info.project.name}-query-nodes.png`) });
});

test("the page of an item with a :query: and no type shows its children and no matches", async ({ page }) => {
  await freshOutline(page, "Debug | :query: is:open\n  Step one\nOther");
  await page.goto("./#/i0");
  await expect(page.locator(".tree .text")).toHaveText(["Step one"]);
  await expect(page.locator("#listing .listed-item")).toHaveCount(0);
});

test("Query in the / commands makes the item a query node and opens the value box of its search", async ({ page }) => {
  await freshOutline(page, "Waiting");
  await clickEnd(page, "Waiting");
  await page.keyboard.type(" /query");
  await page.keyboard.press("Enter");
  await expect.poll(() => storedProperties(page, "Waiting ")).toEqual({ type: "query" });
  await expect(page.locator("#palette input")).toHaveAttribute("placeholder", "query: value…");
  await page.keyboard.type("#waiting");
  await page.keyboard.press("Enter");
  await expect.poll(() => storedProperties(page, "Waiting ")).toEqual({ type: "query", query: "#waiting" });
  await expect(page.locator(".tree .type-field.query")).toHaveText("#waiting");
});

test("the page of a query node with no search says how to write one", async ({ page }) => {
  await freshOutline(page, "Waiting | :type: query\nOther");
  await page.goto("./#/i0");
  await expect(page.locator("#listing .listed-empty")).toHaveText("No search yet. Click the line under the title to write one.");
  await expect(page.locator("#title-props .type-field.placeholder")).toHaveText("search…");
});

test("Plain item in the item menu takes the type off a query node and leaves its search a chip", async ({ page }) => {
  await freshOutline(page, "Bugs | :type: query; :query: is:open");
  await row(page, "Bugs").locator(".bullet").click({ button: "right" });
  await page.locator('[data-item-action="query"]', { hasText: "Plain item" }).click();
  await expect.poll(() => storedProperties(page, "Bugs")).toEqual({ query: "is:open" });
  await expect(row(page, "Bugs").locator(".props .prop-chip")).toHaveText(["query is:open"]);
  await expect(row(page, "Bugs").locator(".query-mark")).toHaveCount(0);
});

test("a query node that is a board column shows its search under its name", async ({ page }) => {
  await freshOutline(page, "Project | :view: board\n  Open work | :type: query; :query: is:open\n    card\n  Done");
  await page.goto("./#/i0");
  const column = page.locator(".board-column").filter({ has: page.locator(".board-column-head .text", { hasText: "Open work" }) });
  await expect(column.locator(".board-column-head .type-field.query")).toHaveText("is:open");
});
