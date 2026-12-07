import { Page, expect, test } from "@playwright/test";
import { caret, editor, expectOutline, freshOutline, row, storedValue, tapToEdit } from "./helpers";

const WEEK = `
Week 41 | :columns: calories{+} protein{+}
  Monday
    Breakfast
      Oats | :calories: 300 kcal; :protein: 10 g
      Coffee | :calories: 20 kcal
    Lunch
      Soup | :calories: 250 kcal; :protein: 12 g
  Tuesday
    Brunch | :calories: 400 kcal; :protein: 20 g
`;

function cell(page: Page, text: string, key: string) {
  return row(page, text).locator(`.cell[data-key="${key}"]`);
}

test("a page with :columns: shows sums per meal, day and week", { tag: "@phone" }, async ({ page }, info) => {
  await freshOutline(page, WEEK);
  await row(page, "Week 41").locator(".bullet").click();
  await expect(page.locator("#columns-head")).toBeVisible();
  await expect(page.locator("#columns-head .column-name")).toHaveText(["calories", "protein"]);
  await expect(page.locator("#columns-head .column-total")).toHaveText(["970 kcal", "42 g"]);
  await expect(cell(page, "Breakfast", "calories")).toHaveText("320 kcal");
  await expect(cell(page, "Breakfast", "calories")).toHaveClass(/rolled/);
  await expect(cell(page, "Monday", "calories")).toHaveText("570 kcal");
  await expect(cell(page, "Oats", "calories")).toHaveText("300 kcal");
  await expect(cell(page, "Coffee", "protein")).toHaveText("");
  await page.waitForTimeout(300);
  await page.screenshot({ path: `screenshots/${info.project.name}-columns.png` });
});

test("editing a cell writes the property and updates every total above it", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, WEEK);
  await row(page, "Week 41").locator(".bullet").click();
  await cell(page, "Coffee", "calories").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("120 kcal");
  await page.keyboard.press("Enter");
  await expect(cell(page, "Coffee", "calories")).toHaveText("120 kcal");
  await expect(cell(page, "Breakfast", "calories")).toHaveText("420 kcal");
  await expect(page.locator("#columns-head .column-total").first()).toHaveText("1070 kcal");
  await expect(row(page, "Coffee").locator(".note")).toBeHidden();

  await cell(page, "Coffee", "protein").click();
  await page.keyboard.type("1 g");
  await page.keyboard.press("Enter");
  await expect(cell(page, "Breakfast", "protein")).toHaveText("11 g");

  await page.keyboard.press("ControlOrMeta+z");
  await expect(cell(page, "Breakfast", "protein")).toHaveText("10 g");
});

test("typing a property into a note updates the columns when the note is left", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, WEEK);
  await row(page, "Week 41").locator(".bullet").click();
  await editor(page, "Soup").click();
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(":calories: 300 kcal");
  await page.keyboard.press("Escape");
  await expect(cell(page, "Lunch", "calories")).toHaveText("300 kcal");
});

test("the menu switches columns on for any page, inferring them from properties", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, "Project\n  Design | :effort: 1h30m\n  Build | :effort: 2d\nPlain");
  await expect(page.locator("#columns-head")).toBeHidden();
  await page.locator("#menu-button").click();
  await page.getByRole("button", { name: "Columns", exact: true }).click();
  await expect(page.locator("#columns-head .column-name")).toHaveText(["effort"]);
  await expect(cell(page, "Project", "effort")).toHaveText("49h 30m");
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("c");
  await expect(page.locator("#columns-head")).toBeHidden();
});

test("properties show as chips of key and value, the note keeps the rest", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, "Oats | from the market; :calories: 300 kcal");
  const property = row(page, "Oats").locator(".prop-chip");
  await expect(property.locator(".prop-key")).toHaveText("calories");
  await expect(property.locator(".prop-value")).toHaveText("300 kcal");
  await expect(row(page, "Oats").locator(".note")).toHaveText("from the market");
});

test("the formula help explains the syntax and adds a working example to the page", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, "Plans");
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type(">formula");
  await page.keyboard.press("Enter");
  const help = page.locator("#formula-help");
  await expect(help).toBeVisible();
  await expect(help).toContainText("before(effort)");
  await help.getByRole("button", { name: "Add to this page" }).first().click();
  await expect(help).toBeHidden();
  await expect(page.locator("#title")).toHaveText("Example: Monday");
  await expect(cell(page, "Lunch", "start")).toHaveText("11:15");
  await expect(cell(page, "Lunch", "end")).toHaveText("12:15");
});

test("a computed column plans start times from the durations before each item", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, "Monday | :start: 9:00; :columns: effort start{=parent.start + before(effort)}\n  Standup | :effort: 15m\n  Write | :effort: 1h30m\n  Lunch | :effort: 1h");
  await row(page, "Monday").locator(".bullet").click();
  await expect(cell(page, "Lunch", "start")).toHaveText("10:45");
  await expect(cell(page, "Lunch", "start")).toHaveClass(/computed/);
  await editor(page, "Standup").click();
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(":effort: 45m");
  await page.keyboard.press("Escape");
  await expect(cell(page, "Lunch", "start")).toHaveText("11:15");
});

test("a column with sum and round shows whole totals per meal and for the day", { tag: "@phone" }, async ({ page }, info) => {
  await freshOutline(
    page,
    [
      "Day | :columns: kcal{sum round = grams * per100 / 100}",
      "  Breakfast",
      "    Yoghurt | :grams: 150; :per100: 59",
      "    Skyr | :grams: 150; :per100: 59",
      "  Lunch",
      "    Pizza | :kcal: 350.5",
      "  Water",
    ].join("\n"),
  );
  await row(page, "Day").locator(".bullet").click();
  await expect(cell(page, "Yoghurt", "kcal")).toHaveText("89");
  await expect(cell(page, "Breakfast", "kcal")).toHaveText("177");
  await expect(page.locator("#columns-head .column-total")).toHaveText(["528"]);
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("formula-sum.png") });
});

test("a cell computed by the item's own formula shows that formula on hover", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, "Shop | :columns: count price\n  Apples | :count: 3; :price: =count * 2");
  await page.locator(".row").filter({ hasText: "Shop" }).first().locator(".bullet").click();
  const cell = row(page, "Apples").locator('.cell[data-key="price"]');
  await expect(cell).toHaveText("6");
  await expect(cell).toHaveAttribute("title", "Computed: =count * 2");
});

test("on desktop a cell is 6.2 times its font size wide", async ({ page }) => {
  await freshOutline(page, WEEK);
  await row(page, "Week 41").locator(".bullet").click();
  const [width, fontSize] = await cell(page, "Oats", "calories").evaluate((element) => [element.getBoundingClientRect().width, parseFloat(getComputedStyle(element).fontSize)]);
  expect(width).toBeCloseTo(6.2 * fontSize, 0);
});

test.describe("Tab in column view", { tag: "@keys" }, () => {
  async function openWeek(page: Page) {
    await freshOutline(page, WEEK);
    await row(page, "Week 41").locator(".bullet").click();
    await expect(page.locator("#columns-head")).toBeVisible();
  }

  async function storedPropertiesOf(page: Page, text: string): Promise<Record<string, string> | undefined> {
    const doc = await storedValue<{ items: Record<string, { text: string; properties?: Record<string, string> }> }>(page, "doc");
    return Object.values(doc?.items ?? {}).find((item) => item.text === text)?.properties;
  }

  async function expectCaretAtEndOf(page: Page, text: string) {
    await expect(editor(page, text)).toBeFocused();
    expect(await caret(page)).toEqual({ text, offset: text.length });
  }

  test("walks from an item's text through its cells to the next item's text, writing what was typed", async ({ page }) => {
    await openWeek(page);
    await editor(page, "Oats").click();
    await page.keyboard.press("Tab");
    await expect(cell(page, "Oats", "calories").locator("input")).toBeFocused();
    await page.keyboard.type("310 kcal");
    await page.keyboard.press("Tab");
    await expect(cell(page, "Oats", "protein").locator("input")).toBeFocused();
    await page.keyboard.type("11 g");
    await page.keyboard.press("Tab");
    await expectCaretAtEndOf(page, "Coffee");
    await expect(cell(page, "Oats", "calories")).toHaveText("310 kcal");
    await expect(cell(page, "Oats", "protein")).toHaveText("11 g");
    await expect.poll(() => storedPropertiesOf(page, "Oats")).toEqual({ calories: "310 kcal", protein: "11 g" });
  });

  test("Shift-Tab walks back from an item's text to the previous item's last cell, then to its text", async ({ page }) => {
    await openWeek(page);
    await editor(page, "Coffee").click();
    await page.keyboard.press("Shift+Tab");
    await expect(cell(page, "Oats", "protein").locator("input")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(cell(page, "Oats", "calories").locator("input")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expectCaretAtEndOf(page, "Oats");
  });

  test("passes over a parent's rolled-up totals to the next item's text", async ({ page }) => {
    await openWeek(page);
    await editor(page, "Breakfast").click();
    await page.keyboard.press("Tab");
    await expectCaretAtEndOf(page, "Oats");
    await editor(page, "Coffee").click();
    await page.keyboard.press("Tab");
    await expect(cell(page, "Coffee", "calories").locator("input")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(cell(page, "Coffee", "protein").locator("input")).toBeFocused();
    await page.keyboard.press("Tab");
    await expectCaretAtEndOf(page, "Lunch");
    await page.keyboard.press("Tab");
    await expectCaretAtEndOf(page, "Soup");
  });

  test("opens the cell after a tag typed into the text is lifted", async ({ page }) => {
    await openWeek(page);
    await editor(page, "Oats").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" #food");
    await page.keyboard.press("Tab");
    await expect(row(page, "Oats #food")).toBeVisible();
    await expect(cell(page, "Oats", "calories").locator("input")).toBeFocused();
    await page.keyboard.type("310 kcal");
    await page.keyboard.press("Enter");
    await expect(cell(page, "Oats", "calories")).toHaveText("310 kcal");
  });

  test("Tab still indents on a page whose columns are on but which has no properties", async ({ page }) => {
    await freshOutline(page, "Plain\n  one\n  two");
    await row(page, "Plain").locator(".bullet").click();
    await page.keyboard.press("ControlOrMeta+j");
    await page.keyboard.press("c");
    await expect(page.locator("#columns-head .columns-empty")).toBeVisible();
    await editor(page, "two").click();
    await page.keyboard.press("Tab");
    await expectOutline(page, "one\n  two");
  });

  test("Mod-J Tab and Mod-J Shift-Tab indent and outdent, and Tab indents again with the columns off", async ({ page }) => {
    const week = "Monday\n  Breakfast\n    Oats\n    Coffee\n  Lunch\n    Soup\nTuesday\n  Brunch";
    await openWeek(page);
    await editor(page, "Coffee").click();
    await page.keyboard.press("ControlOrMeta+j");
    await page.keyboard.press("Tab");
    await expectOutline(page, week.replace("    Coffee", "      Coffee"));
    await page.keyboard.press("ControlOrMeta+j");
    await page.keyboard.press("Shift+Tab");
    await expectOutline(page, week);

    await page.keyboard.press("ControlOrMeta+j");
    await page.keyboard.press("c");
    await expect(page.locator("#columns-head")).toBeHidden();
    await expect(editor(page, "Coffee")).toBeFocused();
    await page.keyboard.press("Tab");
    await expectOutline(page, week.replace("    Coffee", "      Coffee"));
  });

  test("the help lists Tab for the next cell and Mod-J Tab for indenting", async ({ page }) => {
    await openWeek(page);
    await page.keyboard.press("ControlOrMeta+/");
    const help = page.locator("#help-grid");
    await expect(help.locator(".help-label", { hasText: "Next cell" }).locator("+ .help-keys")).toHaveText("Tab");
    await expect(help.locator(".help-label", { hasText: /^Indent$/ }).locator("+ .help-keys")).toHaveText(/^(Ctrl|⌘)J Tab$/);
  });
});

test("the toolbar's indent button indents a row in column view", { tag: "@touch" }, async ({ page }) => {
  await freshOutline(page, WEEK);
  await row(page, "Week 41").locator(".bullet").tap();
  await expect(page.locator("#columns-head")).toBeVisible();
  await tapToEdit(editor(page, "Coffee"));
  await page.getByRole("button", { name: "Indent" }).tap();
  await expectOutline(page, "Monday\n  Breakfast\n    Oats\n      Coffee\n  Lunch\n    Soup\nTuesday\n  Brunch");
});
