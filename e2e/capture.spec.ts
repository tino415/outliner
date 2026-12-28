import { Page, expect, test } from "@playwright/test";
import { caret, choose, expectOutline, freshOutline, outlineText, row, storedValue, openMenu, menuButton } from "./helpers";

const TEMPLATES = `
Templates
  Meal | :capture: Food/Monday; :ask: kcal; :key: m
  Idea | :capture: Ideas; :at: top; :key: i
Food
  Monday
Ideas
  older idea
`;

test("Ctrl-J N captures with a template picked by its key, asking for its properties", async ({ page }) => {
  await freshOutline(page, TEMPLATES);
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("n");
  await expect(page.locator("#capture-dialog")).toBeVisible();
  await page.keyboard.press("m");
  await expect(page.locator("#capture-text")).toBeFocused();
  await page.keyboard.type("Oats");
  await page.locator('#capture-fields input[data-key="kcal"]').fill("300 kcal");
  await page.keyboard.press("Enter");
  await expect(page.locator("#capture-dialog")).toBeHidden();
  await expect(page.locator("#toast")).toContainText("Captured to “Monday”");
  await expect(row(page, "Oats").locator(".prop-chip")).toHaveText("kcal 300 kcal");
  await expectOutline(page, "Templates\n  Meal\n  Idea\nFood\n  Monday\n    Oats\nIdeas\n  older idea");
});

async function openCaptureFromMenu(page: Page, isMobile: boolean) {
  await choose(menuButton(page), isMobile);
  await choose(page.locator("#menu").getByRole("button", { name: "Capture…" }), isMobile);
  await expect(page.locator("#capture-dialog")).toBeVisible();
}

const grams = (page: Page) => page.locator('#capture-fields input[data-key="grams"]');

test("an asked property with a default opens filled and files it untouched", { tag: "@phone" }, async ({ page, isMobile }) => {
  await freshOutline(page, "Ingredient | :capture: Food; :ask: grams=100 kcal\nFood");
  await openCaptureFromMenu(page, isMobile);
  await expect(grams(page)).toHaveValue("100");
  await expect(page.locator('#capture-fields input[data-key="kcal"]')).toHaveValue("");
  await page.locator("#capture-text").fill("Rice");
  await choose(page.getByRole("button", { name: "Capture", exact: true }), isMobile);
  await expect(row(page, "Rice").locator(".prop-chip")).toHaveText("grams 100");
});

test("typing into a defaulted field replaces the default", { tag: ["@phone", "@keys"] }, async ({ page, isMobile }) => {
  await freshOutline(page, "Ingredient | :capture: Food; :ask: grams=100 kcal\nFood");
  await openCaptureFromMenu(page, isMobile);
  await choose(grams(page), isMobile);
  await page.keyboard.type("250");
  await expect(grams(page)).toHaveValue("250");
});

test("an untouched default follows the template, a typed value stays", async ({ page }) => {
  await freshOutline(page, "Rice | :capture: Food; :ask: grams=100\nOil | :capture: Food; :ask: grams=50\nFood");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("n");
  await expect(grams(page)).toHaveValue("100");
  await page.locator("#capture-templates").getByRole("radio", { name: "Oil" }).click();
  await expect(grams(page)).toHaveValue("50");
  await grams(page).fill("70");
  await page.locator("#capture-templates").getByRole("radio", { name: "Rice" }).click();
  await expect(grams(page)).toHaveValue("70");
});

test("an untouched empty field takes the default of the template switched to", async ({ page }) => {
  await freshOutline(page, "Rice | :capture: Food; :ask: grams\nOil | :capture: Food; :ask: grams=50\nFood");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("n");
  await expect(grams(page)).toHaveValue("");
  await page.locator("#capture-templates").getByRole("radio", { name: "Oil" }).click();
  await expect(grams(page)).toHaveValue("50");
});

test("a template filing at the top, and Go there", async ({ page }) => {
  await freshOutline(page, TEMPLATES);
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("n");
  await page.keyboard.press("i");
  await page.keyboard.type("new idea");
  await page.keyboard.press("Enter");
  await page.locator("#toast button").click();
  await expect(page.locator("#title")).toHaveText("Ideas");
  await expectOutline(page, "new idea\nolder idea");
});

const PLAN = `
Templates
  Plan | :capture: Plan/{date}; :key: p
  Idea | :capture: Ideas; :key: i
Plan | :new: top
  older day
Ideas
  older idea
`;

async function expectToday(page: Page) {
  await expect(page.locator("#title")).toHaveText(new RegExp(String.raw`^\d{4}-\d{2}-\d{2}$`));
  await expectOutline(page, "");
}

test("Ctrl-J W then a template's key goes to its target, creating today first and filing nothing", async ({ page }) => {
  await freshOutline(page, PLAN);
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("w");
  await expect(page.locator("#capture-dialog")).toBeVisible();
  await expect(page.locator("#capture-text")).toBeHidden();
  await page.keyboard.press("p");
  await expect(page.locator("#capture-dialog")).toBeHidden();
  await expectToday(page);
});

test("Ctrl-J W on a {tomorrow} template opens the next day's page", async ({ page }) => {
  await freshOutline(page, "Templates\n  Plan | :capture: Plan/{tomorrow}; :key: p\nPlan");
  const expected = await page.evaluate(() => {
    const next = new Date();
    next.setDate(next.getDate() + 1);
    const pad = (value: number) => String(value).padStart(2, "0");
    return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
  });
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("w");
  await page.keyboard.press("p");
  await expect(page.locator("#title")).toHaveText(expected);
});

test("Ctrl-J W on a {current-week} template opens the day under its week", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 10, 27, 12));
  await freshOutline(page, "Templates\n  Plan | :capture: Plan/{current-week}/{date}; :key: p\nPlan");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("w");
  await page.keyboard.press("p");
  await expect(page.locator("#title")).toHaveText("2026-11-27");
  await expect(page.locator("#crumbs .crumb:not(.home)")).toHaveText(["Plan", "2026-W48"]);
});

test("Ctrl-J W on a {current-weekday} template opens the day under its week", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 10, 27, 12));
  await freshOutline(page, "Templates\n  Plan | :capture: Plan/{current-week}/{current-weekday}; :key: p\nPlan");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("w");
  await page.keyboard.press("p");
  await expect(page.locator("#title")).toHaveText("Friday");
  await expect(page.locator("#crumbs .crumb:not(.home)")).toHaveText(["Plan", "2026-W48"]);
});

test("Go there in the Capture dialog opens the target without capturing", async ({ page }) => {
  await freshOutline(page, PLAN);
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("n");
  await page.keyboard.press("i");
  await page.keyboard.type("not filed");
  await page.getByRole("button", { name: "Go there" }).click();
  await expect(page.locator("#title")).toHaveText("Ideas");
  await expectOutline(page, "older idea");
});

test("Ctrl-K offers Go to target for each template", async ({ page }) => {
  await freshOutline(page, PLAN);
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type(">go to target: idea");
  await page.keyboard.press("Enter");
  await expect(page.locator("#title")).toHaveText("Ideas");
});

test("a click on the value of a :capture: chip goes to its target, the key still edits", async ({ page }) => {
  await freshOutline(page, PLAN);
  await row(page, "Idea").locator('.prop-chip[data-key="capture"] .prop-key').click();
  await expect(page.locator("#palette")).toBeVisible();
  await page.keyboard.press("Escape");
  await row(page, "Idea").locator('.prop-chip[data-key="capture"] .prop-value').click();
  await expect(page.locator("#title")).toHaveText("Ideas");
});

test("?capture=Plan&go opens today's page under a parent keeping new pages on top", async ({ page }) => {
  await freshOutline(page, PLAN);
  await page.goto("./?capture=Plan&go");
  await expectToday(page);
  expect(new URL(page.url()).search).toBe("");
  await page.keyboard.press("Control+[");
  await expect(page.locator("#title")).toHaveText("Plan");
  await expect.poll(() => outlineText(page)).toMatch(/^\d{4}-\d{2}-\d{2}\nolder day$/);
});

test("a share opens capture with the shared text, into an Inbox when there are no templates", async ({ page }) => {
  await freshOutline(page, "a");
  await page.goto("./?title=Local-first&text=Local-first&url=https%3A%2F%2Finkandswitch.com");
  await expect(page.locator("#capture-text")).toHaveValue("Local-first https://inkandswitch.com");
  expect(new URL(page.url()).search).toBe("");
  await expect(page.locator("#capture-target")).toHaveText("Goes to Inbox");
  await page.keyboard.press("Enter");
  await expectOutline(page, "a\nInbox\n  Local-first https://inkandswitch.com");
});

test("the menu and Ctrl-K open capture", async ({ page }) => {
  await freshOutline(page, "a");
  await openMenu(page);
  await page.locator("#menu").getByRole("button", { name: "Capture…" }).click();
  await expect(page.locator("#capture-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type(">capture");
  await page.keyboard.press("Enter");
  await expect(page.locator("#capture-dialog")).toBeVisible();
});

test("Capture from the app's icon while the app is already open opens capture there", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const launches: { targetURL: string }[] = [{ targetURL: location.href }];
    let consumer: ((params: { targetURL: string }) => void) | null = null;
    Object.defineProperty(window, "launchQueue", { value: { setConsumer: (each: typeof consumer) => ((consumer = each), launches.splice(0).forEach((params) => consumer!(params))) } });
    Object.defineProperty(window, "launchAgain", { value: (url: string) => (consumer ? consumer({ targetURL: url }) : launches.push({ targetURL: url })) });
  });
  await freshOutline(page, "Inbox");
  await expect(page.locator("#capture-dialog")).toBeHidden();
  await page.evaluate(() => (window as unknown as { launchAgain: (url: string) => void }).launchAgain(new URL("./?capture&text=from the dock", location.href).href));
  await expect(page.locator("#capture-dialog")).toBeVisible();
  await expect(page.locator("#capture-text")).toHaveValue("from the dock");
  await page.evaluate(() => (window as unknown as { launchAgain: (url: string) => void }).launchAgain(new URL("./?capture", location.href).href));
  await expect(page.locator("#capture-dialog")).toBeVisible();
  expect(errors).toEqual([]);
});

test("Capture from the app's icon when the app was closed opens capture once", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await freshOutline(page, "Inbox");
  await page.addInitScript(() => {
    Object.defineProperty(window, "launchQueue", { value: { setConsumer: (consumer: (params: { targetURL: string }) => void) => consumer({ targetURL: location.href }) } });
  });
  await page.goto("./?capture&text=cold start");
  await expect(page.locator("#capture-dialog")).toBeVisible();
  await expect(page.locator("#capture-text")).toHaveValue("cold start");
  expect(errors).toEqual([]);
});

test("?capture=Day&go opens a new page holding the template's children, one undo removes it", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, "Day | :capture: Plans/Today\n  Stretch\n  Review\nPlans");
  await page.goto("./?capture=Day&go");
  await expect(page.locator("#title")).toHaveText("Today");
  await expectOutline(page, "Stretch\nReview");
  await page.keyboard.press("Control+[");
  await expect(page.locator("#title")).toHaveText("Plans");
  await page.keyboard.press("Control+[");
  await expectOutline(page, "Day\n  Stretch\n  Review\nPlans\n  Today\n    Stretch\n    Review");
  await page.keyboard.press("ControlOrMeta+z");
  await expectOutline(page, "Day\n  Stretch\n  Review\nPlans");
});

const LINKING = "Meal | :capture: Food/Monday; :ask: food; :key: m\nFood\n  Oat flakes\n  Monday";
const MEAL = "Meal | :capture: Food/Monday; :ask: kcal; :key: m\nFood\n  Monday\nNotes";
const food = (page: Page) => page.locator('#capture-fields input[data-key="food"]');
const kcal = (page: Page) => page.locator('#capture-fields input[data-key="kcal"]');
const captureText = (page: Page) => page.locator("#capture-text");
const palette = (page: Page) => page.locator("#palette");

interface StoredItem {
  text: string;
  children: string[];
  properties?: Record<string, string>;
}

async function storedItem(page: Page, text: string): Promise<(StoredItem & { id: string }) | undefined> {
  const stored = await storedValue<{ items: Record<string, StoredItem> }>(page, "doc");
  const found = Object.entries(stored?.items ?? {}).find(([, item]) => item.text === text);
  return found && { id: found[0], ...found[1] };
}

async function openCaptureByKeys(page: Page) {
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("n");
  await expect(captureText(page)).toBeFocused();
}

test.describe("links, dates and commands typed into the Capture form", () => {
  test("[[ in an asked field links the picked item by id", { tag: ["@phone", "@keys"] }, async ({ page, isMobile }) => {
    await freshOutline(page, LINKING);
    await openCaptureFromMenu(page, isMobile);
    await captureText(page).fill("Breakfast");
    await choose(food(page), isMobile);
    await page.keyboard.type("[[");
    await expect(palette(page)).toBeVisible();
    await expect(page.locator("#palette input")).toHaveAttribute("placeholder", "Link to…");
    await page.keyboard.type("oat");
    await page.keyboard.press("Enter");
    await expect(food(page)).toBeFocused();
    await expect(food(page)).toHaveValue("[[Oat flakes]]");
    await choose(page.getByRole("button", { name: "Capture", exact: true }), isMobile);
    await expect(page.locator("#capture-dialog")).toBeHidden();
    const oatFlakes = (await storedItem(page, "Oat flakes"))!.id;
    await expect.poll(async () => (await storedItem(page, "Breakfast"))?.properties?.food).toBe(`[[id:${oatFlakes}][Oat flakes]]`);
  });

  test("a second item with a label already picked is written by id at once", { tag: "@keys" }, async ({ page }) => {
    await freshOutline(page, "Meal | :capture: Food/Monday\nFood\n  Oat flakes\n  Monday\nPantry\n  Oat flakes");
    await openCaptureByKeys(page);
    await page.keyboard.type("[[");
    await page.keyboard.type("oat");
    await page.keyboard.press("Enter");
    await page.keyboard.type(" [[");
    await page.keyboard.type("oat");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(captureText(page)).toHaveValue("[[Oat flakes]] [[id:i5][Oat flakes]]");
  });

  test("Esc in the link picker keeps the typed [[ and goes back to the field", { tag: "@keys" }, async ({ page }) => {
    await freshOutline(page, LINKING);
    await openCaptureByKeys(page);
    await page.keyboard.type("[[");
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette(page)).toBeHidden();
    await expect(page.locator("#capture-dialog")).toBeVisible();
    await expect(captureText(page)).toBeFocused();
    await expect(captureText(page)).toHaveValue("[[");
  });

  test("[[ in Text writes the picked item's label after what was typed", { tag: "@keys" }, async ({ page }) => {
    await freshOutline(page, LINKING);
    await openCaptureByKeys(page);
    await page.keyboard.type("see [[");
    await expect(palette(page)).toBeVisible();
    await page.keyboard.type("oat");
    await page.keyboard.press("Enter");
    await expect(captureText(page)).toHaveValue("see [[Oat flakes]]");
  });

  test("!! in Text writes the picked date", { tag: "@keys" }, async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 1, 12));
    await freshOutline(page, LINKING);
    await openCaptureByKeys(page);
    await page.keyboard.type("Breakfast !!");
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(captureText(page)).toHaveValue("Breakfast 2026-12-01");
  });

  test("/ in Text opens the commands that write text", { tag: ["@phone", "@keys"] }, async ({ page, isMobile }) => {
    await freshOutline(page, LINKING);
    await openCaptureFromMenu(page, isMobile);
    await choose(captureText(page), isMobile);
    await page.keyboard.type("Breakfast /");
    await expect(palette(page)).toBeVisible();
    await expect(page.locator("#palette input")).toHaveAttribute("placeholder", "Command…");
    await expect(page.locator("#palette .palette-text")).toHaveText(["Insert a date…", "Link to an item", "Bold", "Italic", "Code"]);
    await choose(page.locator("#palette li", { hasText: "Bold" }), isMobile);
    await expect(captureText(page)).toHaveValue("Breakfast ****");
    await expect(captureText(page)).toBeFocused();
    expect(await captureText(page).evaluate((field: HTMLInputElement) => field.selectionStart)).toBe(12);
  });

  test("/ in an asked field, or inside a word, stays a slash", { tag: "@keys" }, async ({ page }) => {
    await freshOutline(page, LINKING);
    await openCaptureByKeys(page);
    await page.keyboard.type("a/b");
    await expect(captureText(page)).toHaveValue("a/b");
    await food(page).click();
    await page.keyboard.type("/b");
    await expect(food(page)).toHaveValue("/b");
    await expect(palette(page)).toBeHidden();
  });
});

test.describe("Open in the Capture form", () => {
  test("Open files the item and opens it with the caret after its text", { tag: ["@phone", "@keys"] }, async ({ page, isMobile }) => {
    await freshOutline(page, MEAL);
    await openCaptureFromMenu(page, isMobile);
    await captureText(page).fill("Oats");
    await kcal(page).fill("300 kcal");
    await choose(page.getByRole("button", { name: "Open", exact: true }), isMobile);
    await expect(page.locator("#capture-dialog")).toBeHidden();
    await expect(page.locator("#toast")).toBeHidden();
    await expect(page.locator("#title")).toBeFocused();
    await expect(page.locator("#title")).toHaveText("Oats");
    expect(await caret(page)).toEqual({ text: "Oats", offset: 4 });
    await expect(page.locator("#title-props .prop-chip")).toHaveText("kcal 300 kcal");
  });

  test("Ctrl-Enter in the form does the same as Open", { tag: "@keys" }, async ({ page }) => {
    await freshOutline(page, MEAL);
    await openCaptureByKeys(page);
    await page.keyboard.type("Oats");
    await page.keyboard.press("Control+Enter");
    await expect(page.locator("#capture-dialog")).toBeHidden();
    await expect(page.locator("#title")).toHaveText("Oats");
  });

  test("⌘-Enter in the form does the same as Open", async ({ page }) => {
    await freshOutline(page, MEAL);
    await openCaptureByKeys(page);
    await page.keyboard.type("Oats");
    await page.keyboard.press("Meta+Enter");
    await expect(page.locator("#capture-dialog")).toBeHidden();
    await expect(page.locator("#title")).toHaveText("Oats");
  });

  test("Open with an empty Text files an untitled item and opens it", async ({ page }) => {
    await freshOutline(page, MEAL);
    await openCaptureByKeys(page);
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await expect(page.locator("#title")).toBeFocused();
    await expect(page.locator("#title")).toHaveText("");
    await expect.poll(async () => (await storedItem(page, "Monday"))?.children.length).toBe(1);
  });

  test("after Open, Back shows the page Capture was started from", async ({ page }) => {
    await freshOutline(page, MEAL);
    await page.evaluate(() => (location.hash = "#/i3"));
    await expect(page.locator("#title")).toHaveText("Notes");
    await openCaptureByKeys(page);
    await page.keyboard.type("Oats");
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await expect(page.locator("#title")).toHaveText("Oats");
    await page.goBack();
    await expect(page.locator("#title")).toHaveText("Notes");
  });
});

test("a capture whose text holds a #tag has it as a property at once", async ({ page }) => {
  await freshOutline(page, TEMPLATES);
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("n");
  await page.keyboard.press("i");
  await page.keyboard.type("Paint the fence #garden");
  await page.keyboard.press("Enter");
  await expect(page.locator("#capture-dialog")).toBeHidden();
  await expect(row(page, "Paint the fence").locator(".props .tag-chip")).toHaveText("#garden");
  await expectOutline(page, "Templates\n  Meal\n  Idea\nFood\n  Monday\nIdeas\n  Paint the fence #garden\n  older idea");
});

test("plain words captured into Bookmarks keep the dialog and its text, and the toast says why", { tag: "@phone" }, async ({ page, isMobile }) => {
  await freshOutline(page, "Keep | :capture: Settings/Bookmarks\nGarden");
  await openCaptureFromMenu(page, isMobile);
  await page.locator("#capture-text").fill("read this one later");
  await choose(page.getByRole("button", { name: "Capture", exact: true }), isMobile);
  const toast = page.locator("#toast");
  await expect(toast.locator("span")).toHaveText("Bookmarks takes only links, each one link to an item or one web address");
  await expect(page.locator("#capture-dialog")).toBeVisible();
  await expect(page.locator("#capture-text")).toHaveValue("read this one later");
  await expect(row(page, "read this one later")).toHaveCount(0);
  expect(await toast.evaluate((element) => element.matches(":popover-open"))).toBe(true);

  await page.locator("#capture-text").fill("https://example.org");
  await choose(page.getByRole("button", { name: "Capture", exact: true }), isMobile);
  await expect(page.locator("#capture-dialog")).toBeHidden();
  await expect(toast).toContainText("Captured to “Bookmarks”");
});
