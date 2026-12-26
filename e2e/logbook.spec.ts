import { Page, expect, test } from "@playwright/test";
import { caret, choose, clickEnd, freshOutline, row } from "./helpers";

const TASKS = "Report\n  Draft\nGarden\n  Beans";

const toast = (page: Page) => page.locator("#toast");
const palette = (page: Page) => page.locator("#palette");
const item = (page: Page, text: string) => row(page, text).locator("xpath=..");
const logbookUnder = (page: Page, text: string) => item(page, text).locator(":scope > .children > .item.logbook");
const columns = (page: Page) => page.locator("#board .board-column-head .text");

async function pressLogANote(page: Page) {
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("z");
}

async function logNote(page: Page, note: string) {
  await pressLogANote(page);
  await expect(palette(page)).toBeVisible();
  await page.keyboard.type(note);
  await page.keyboard.press("Enter");
  await expect(toast(page)).toContainText("Noted in the Logbook");
}

async function openPage(page: Page, id: string, title: string) {
  await page.evaluate((hash) => (location.hash = hash), `#/${id}`);
  await expect(page.locator("#title")).toHaveText(title);
}

async function focusNothing(page: Page) {
  await page.mouse.click(2, page.viewportSize()!.height - 2);
  await expect(page.locator(".item.marked")).toHaveCount(0);
  await expect(page.locator(":focus")).toHaveCount(0);
}

async function openItemMenu(page: Page, text: string, isMobile: boolean) {
  const bullet = row(page, text).locator(".bullet");
  if (!isMobile) await bullet.click({ button: "right" });
  else {
    const box = (await bullet.boundingBox())!;
    const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, pointerType: "touch", pointerId: 7, isPrimary: true, button: 0 };
    await bullet.dispatchEvent("pointerdown", at);
    await page.waitForTimeout(600);
    await bullet.dispatchEvent("pointerup", at);
  }
  await expect(page.locator("#item-menu")).toBeVisible();
}

async function expectRefused(page: Page, sentence: string) {
  await expect(toast(page).locator("span")).toHaveText(sentence);
  await expect(palette(page)).toBeHidden();
}

test("Ctrl-J Z logs a note on the item being edited; Go there opens the line, and undo takes the Logbook away", { tag: "@keys" }, async ({ page }) => {
  await freshOutline(page, TASKS);
  await clickEnd(page, "Report");
  await pressLogANote(page);
  await expect(palette(page).locator("input")).toHaveAttribute("placeholder", "Note on “Report”…");
  await expect(palette(page).locator("input")).toHaveAttribute("maxlength", "200");
  await expect(palette(page).locator(".palette-empty")).toHaveText("Type the note");
  await page.keyboard.type("Waiting for finance");
  await page.keyboard.press("Enter");

  await expect(toast(page).locator("span")).toHaveText("Noted in the Logbook");
  expect(await caret(page)).toEqual({ text: "Report", offset: 6 });
  await expect(logbookUnder(page, "Report").locator(":scope > .row .text")).toHaveText("Logbook:");
  await expect(logbookUnder(page, "Report")).toHaveClass(/folded/);
  await expect(logbookUnder(page, "Report").locator(".fold-count")).toHaveText("1");

  await toast(page).getByRole("button", { name: "Go there" }).click();
  await expect(page.locator("#title")).toHaveText("Logbook:");
  expect(await caret(page)).toEqual({ text: "Waiting for finance", offset: 19 });
  await expect(row(page, "Waiting for finance").locator(".prop-chip")).toHaveAttribute("title", /^noted: \d{4}-\d\d-\d\d \d\d:\d\dZ$/);

  await openPage(page, "i0", "Report");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.locator("#tree .item.logbook")).toHaveCount(0);
  await expect(row(page, "Draft")).toBeVisible();
});

test("a marked item takes the note and stays marked", { tag: "@keys" }, async ({ page }) => {
  await freshOutline(page, TASKS);
  await clickEnd(page, "Garden");
  await page.keyboard.press("Escape");
  await expect(page.locator(".item.marked")).toHaveCount(1);
  await logNote(page, "Watered");
  await expect(logbookUnder(page, "Garden")).toHaveCount(1);
  await expect(page.locator(".item.marked > .row .text")).toHaveText("Garden");
});

test("the item menu logs a note, saved by a press on the palette's row", { tag: "@phone" }, async ({ page, isMobile }) => {
  await freshOutline(page, TASKS);
  await openItemMenu(page, "Report", isMobile);
  const shownEntries = page.locator("#item-menu .menu-item").filter({ visible: true });
  const labels = await shownEntries.allTextContents();
  expect(labels[labels.indexOf("Add a note") + 1]).toBe("Log a note…");
  await choose(page.locator('[data-item-action="log"]'), isMobile);
  await page.keyboard.type("Waiting for finance");
  await choose(palette(page).locator("li[data-index]", { hasText: "Waiting for finance" }), isMobile);
  await expect(toast(page).locator("span")).toHaveText("Noted in the Logbook");
  await expect(logbookUnder(page, "Report").locator(".fold-count")).toHaveText("1");
  await choose(toast(page).getByRole("button", { name: "Go there" }), isMobile);
  await expect(page.locator("#title")).toHaveText("Logbook:");
  await expect(row(page, "Waiting for finance")).toBeVisible();
});

test("a tag typed in the note tags its line", async ({ page }) => {
  await freshOutline(page, TASKS);
  await clickEnd(page, "Report");
  await logNote(page, "Waiting #finance");
  await toast(page).getByRole("button", { name: "Go there" }).click();
  await expect(row(page, "Waiting #finance")).toBeVisible();
  expect(await caret(page)).toEqual({ text: "Waiting", offset: 7 });
});

test("with nothing focused the note goes to the item the page shows", async ({ page }) => {
  await freshOutline(page, TASKS);
  await openPage(page, "i2", "Garden");
  await focusNothing(page);
  await logNote(page, "Watered");
  await expect(page.locator("#tree > .item > .row .text")).toHaveText(["Beans", "Logbook:"]);
});

test("a Logbook line takes no note", async ({ page }) => {
  await freshOutline(page, "Report\n  Logbook:\n    Waiting");
  await clickEnd(page, "Waiting");
  await pressLogANote(page);
  await expectRefused(page, "A Logbook and its lines take no note");
});

test("several selected items take no note", async ({ page }) => {
  await freshOutline(page, TASKS);
  await clickEnd(page, "Report");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(page.locator(".item.selected").nth(1)).toBeVisible();
  await pressLogANote(page);
  await expectRefused(page, "Log a note… takes one item");
});

test("a note on a mirror goes to the item it mirrors", async ({ page }) => {
  await freshOutline(page, "Report\nToday\n  shown | :mirror: i0");
  await page.locator(".item.mirror .mirror-text").focus();
  await logNote(page, "Waiting for finance");
  await expect(logbookUnder(page, "Report").locator(".fold-count")).toHaveText("1");
  await expect(page.locator(".item.mirror > .children .item")).toHaveCount(0);
});

test("a mirror of a deleted item takes no note", async ({ page }) => {
  await freshOutline(page, "Today\n  shown | :mirror: gone");
  await page.locator(".item.mirror .mirror-text").focus();
  await pressLogANote(page);
  await expectRefused(page, "A mirror of a deleted item takes no note");
});

test("Home, a row under Bookmarks and Help take no note", async ({ page }) => {
  await freshOutline(page, TASKS);
  await focusNothing(page);
  await pressLogANote(page);
  await expectRefused(page, "Home takes no note");

  await openPage(page, "bookmarks", "Bookmarks");
  await clickEnd(page, "About Bookmarks");
  await pressLogANote(page);
  await expectRefused(page, "Settings and its rows take no note");

  await openPage(page, "help-logbook", "Logbook");
  await focusNothing(page);
  await pressLogANote(page);
  await expectRefused(page, "Help is read-only");
});

test("a private item without its key takes no note", async ({ page }) => {
  await freshOutline(page, `Journal | 🔒private:1:personal:${"A".repeat(40)}`);
  await clickEnd(page, "Journal");
  await pressLogANote(page);
  await expectRefused(page, "This item is private: add the key personal in ⋯ → Private keys to log a note on it");
});

test("the caret is back in an item whose typed tag was lifted while the palette was open", async ({ page }) => {
  await freshOutline(page, TASKS);
  await clickEnd(page, "Report");
  await page.keyboard.type(" #home");
  await logNote(page, "Watered");
  expect(await caret(page)).toMatchObject({ text: "Report" });
});

test("Go there after an undo says the note is gone and stays on the page", async ({ page }) => {
  await freshOutline(page, TASKS);
  await clickEnd(page, "Report");
  await logNote(page, "Watered");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(logbookUnder(page, "Report")).toHaveCount(0);
  const address = page.url();
  await toast(page).getByRole("button", { name: "Go there" }).click();
  await expect(toast(page).locator("span")).toHaveText("The note is gone");
  expect(page.url()).toBe(address);
});

test("a note for an item another tab deleted meanwhile says it was not logged", async ({ page, context }) => {
  await freshOutline(page, TASKS);
  const other = await context.newPage();
  await other.goto("./");
  await expect(row(other, "Report")).toBeVisible();
  await clickEnd(page, "Report");
  await pressLogANote(page);
  await page.keyboard.type("Watered");
  await clickEnd(other, "Report");
  await other.keyboard.press("ControlOrMeta+Shift+Backspace");
  await expect(row(page, "Report")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(toast(page).locator("span")).toHaveText("The item is gone, so the note was not logged");
});

test("one selected item takes the note", async ({ page }) => {
  await freshOutline(page, TASKS);
  await clickEnd(page, "Report");
  await page.keyboard.press("Control+Space");
  await expect(page.locator(".item.selected")).toHaveCount(1);
  await logNote(page, "Watered");
  await expect(logbookUnder(page, "Report")).toHaveCount(1);
});

test("the Enter that ends a word of an input method logs nothing", async ({ page }) => {
  await freshOutline(page, TASKS);
  await clickEnd(page, "Report");
  await pressLogANote(page);
  await page.keyboard.type("Half");
  await palette(page).locator("input").evaluate((input) => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true })));
  await expect(palette(page)).toBeVisible();
  await expect(logbookUnder(page, "Report")).toHaveCount(0);
});

test.describe("on a board", () => {
  const BOARD = "Project | :view: board\n  To do\n    write\n  Done";

  test.beforeEach(async ({ page }) => {
    await freshOutline(page, BOARD);
    await openPage(page, "i0", "Project");
    await expect(columns(page)).toHaveText(["To do", "Done"]);
  });

  test("a note on the page adds no column, nor a place to move a card to", async ({ page }) => {
    await focusNothing(page);
    await logNote(page, "Started");
    await expect(columns(page)).toHaveText(["To do", "Done"]);

    await page.locator(".board-card .text", { hasText: "write" }).click();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(page.locator('.board-column[data-id="i3"] .board-card .text')).toHaveText("write");
    await page.locator(".board-card .bullet").click({ button: "right" });
    await expect(page.locator("#item-menu [data-send-to]")).toHaveText(["Send to To do"]);
  });

  test("a note on a column adds no card and leaves its count", async ({ page }) => {
    await columns(page).first().click();
    await logNote(page, "Too long");
    await expect(page.locator(".board-card > .row > .text")).toHaveText(["write"]);
    await expect(page.locator('.board-column[data-id="i1"] .board-count')).toHaveText("1");
  });

  test("a card moves past the column's Logbook in one step", async ({ page }) => {
    const cards = page.locator('.board-column[data-id="i1"] .board-card > .row > .text');
    await columns(page).first().click();
    await logNote(page, "Too long");
    await page.locator('[data-board-new-card="i1"]').click();
    await page.keyboard.type("review");
    await expect(cards).toHaveText(["write", "review"]);
    await page.keyboard.press("Alt+Shift+ArrowUp");
    await expect(cards).toHaveText(["review", "write"]);
    await page.keyboard.press("Alt+Shift+ArrowDown");
    await expect(cards).toHaveText(["write", "review"]);
  });

  test("a note on a card shows as its Logbook on the open card", async ({ page }) => {
    await page.locator(".board-card .text", { hasText: "write" }).click();
    await logNote(page, "Waiting for finance");
    await expect(page.locator(".board-card .item.logbook > .row .text")).toHaveText("Logbook:");
    await expect(page.locator(".board-card .item.logbook .board-inside")).toHaveText("1 inside");
  });
});
