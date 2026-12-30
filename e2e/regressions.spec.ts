import { Page, expect, test } from "@playwright/test";
import { animationsEnded, boxAfterAnimations, caret, choose, clickEnd, editor, expectOutline, freshOutline, outlineText, pasteImage, row, storedTexts, storedValue, storeValue, tapToEdit, openMenu } from "./helpers";
import { startSyncServer } from "./sync-server";

async function selectDown(page: import("@playwright/test").Page, from: string, steps: number) {
  await clickEnd(page, from);
  for (let i = 0; i < steps; i++) await page.keyboard.press("Shift+ArrowDown");
}

async function pasteText(page: import("@playwright/test").Page, text: string) {
  await page.evaluate((value) => {
    const data = new DataTransfer();
    data.setData("text/plain", value);
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

test("keys typed into the search box do not act on a selection", async ({ page }) => {
  await freshOutline(page, "a\nb\nc");
  await selectDown(page, "b", 1);
  await page.keyboard.press("ControlOrMeta+f");
  await page.keyboard.press("Backspace");
  await expectOutline(page, "a\nb\nc");
});

test("keys typed into the palette do not act on a selection", async ({ page }) => {
  await freshOutline(page, "a\nb\nc");
  await selectDown(page, "b", 1);
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  await expectOutline(page, "a\nb\nc");
});

test("undo while the page title has focus shows the undone title", async ({ page }) => {
  await freshOutline(page, "Page\n  child");
  await row(page, "Page").locator(".bullet").click();
  await page.locator("#title").click();
  await page.keyboard.press("End");
  await page.keyboard.type("XYZ");
  await page.waitForTimeout(1300);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.locator("#title")).toHaveText("Page");
  await page.keyboard.type("!");
  await expect(page.locator("#title")).toHaveText("Page!");
});

test("pasting lines into the page title adds them at the top of the page", async ({ page }) => {
  await freshOutline(page, "P\n  c\nQ");
  await page.locator("#title").click();
  await pasteText(page, "x\ny");
  await expectOutline(page, "x\ny\nP\n  c\nQ");

  await row(page, "P").locator(".bullet").click();
  await page.locator("#title").click();
  await pasteText(page, "x2\ny2");
  await expectOutline(page, "x2\ny2\nc");
});

test("deleting a selection that starts at the first item and ends inside a subtree", async ({ page }) => {
  await freshOutline(page, "A\n  A1\n  A2\nB");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await selectDown(page, "A", 1);
  await page.keyboard.press("Backspace");
  await expectOutline(page, "B");
  expect(errors).toEqual([]);
});

test("Enter during a search keeps the new item on screen with the caret in it", async ({ page }) => {
  await freshOutline(page, "apple pie\nbanana");
  await page.locator("#search").fill("apple");
  await editor(page, "apple pie").click();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Q");
  await expectOutline(page, "apple p\nQie");
});

test("completing an expanded item while completed items are hidden moves the caret past its children", async ({ page }) => {
  await freshOutline(page, "P\n  c1\n  c2\nQ");
  await page.keyboard.press("ControlOrMeta+o");
  await clickEnd(page, "P");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expectOutline(page, "Q");
  expect((await caret(page)).text).toBe("Q");
});

test("Ctrl-O toggles completed items while editing", async ({ page }) => {
  await freshOutline(page, "a\nb");
  await clickEnd(page, "a");
  await page.keyboard.press("ControlOrMeta+Enter");
  await page.keyboard.press("ControlOrMeta+o");
  await expectOutline(page, "b");
});

test("shortcuts follow the typed letter, not the key position (QWERTZ)", async ({ page }) => {
  await freshOutline(page, "a");
  await clickEnd(page, "a");
  await page.keyboard.type("bc");
  await page.waitForTimeout(1300);
  await page.keyboard.type("d");
  await page.evaluate(() => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "z", code: "KeyY", ctrlKey: true, bubbles: true, cancelable: true }),
    );
  });
  await expectOutline(page, "abc");
});

test("Backspace on an empty item with a note keeps the note", async ({ page }) => {
  await freshOutline(page, "a\nb");
  await clickEnd(page, "b");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("important note");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expectOutline(page, "a");
  await expect(row(page, "a").locator(".note")).toHaveText("important note");
});

test("a change from another tab is not overwritten by this tab's pending save", async ({ context }) => {
  const first = await context.newPage();
  await freshOutline(first, "a");
  const second = await context.newPage();
  await second.goto("./");
  await second.locator(".tree .text").first().waitFor();

  await first.waitForTimeout(400);
  await clickEnd(first, "a");
  await first.keyboard.type("1");
  const doc = (await storedValue(second, "doc"))!;
  doc.items.i0.text = "from the other tab";
  await storeValue(second, "doc", doc);
  await first.waitForTimeout(600);

  const stored = (await storedValue(first, "doc"))!.items.i0.text;
  expect(stored).toBe("from the other tab");
  expect(await outlineText(first)).toBe(stored);
});

test("a malformed address still opens the outline", async ({ page }) => {
  await freshOutline(page, "a");
  await page.goto("./#/%");
  await page.reload();
  await expectOutline(page, "a");
});

test("deleting the first item on a page moves the caret to the next one", async ({ page }) => {
  await freshOutline(page, "a\nb");
  await clickEnd(page, "a");
  await page.keyboard.press("ControlOrMeta+Shift+Backspace");
  await expectOutline(page, "b");
  expect((await caret(page)).text).toBe("b");
});

test("Enter while items are selected leaves the selection", async ({ page }) => {
  await freshOutline(page, "a\nb\nc");
  await selectDown(page, "a", 1);
  await page.keyboard.press("Enter");
  await expect(page.locator(".item.selected")).toHaveCount(0);
});

test("undo after Ctrl-B shows the text without the markers", async ({ page }) => {
  await freshOutline(page, "alpha\nbeta");
  await clickEnd(page, "alpha");
  await page.keyboard.press("Shift+Home");
  await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.press("ControlOrMeta+z");
  await expectOutline(page, "alpha\nbeta");
  await page.keyboard.press("End");
  await page.keyboard.type("X");
  await expectOutline(page, "alphaX\nbeta");
});

for (const surface of ["help", "menu", "item-menu"] as const) {
  test(`Escape closes the ${surface}`, async ({ page }) => {
    await freshOutline(page, "a");
    if (surface === "help") await page.keyboard.press("?");
    if (surface === "menu") await openMenu(page);
    if (surface === "item-menu") await row(page, "a").locator(".bullet").click({ button: "right" });
    const opened = page.locator({ help: "#help", menu: "#menu", "item-menu": "#item-menu" }[surface]);
    await expect(opened).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(opened).toBeHidden();
  });
}

test("folding is unavailable during a search and the outline is unchanged after it", async ({ page }) => {
  await freshOutline(page, "parent apple\n  child\nother");
  await page.locator("#search").fill("apple");
  await expect(row(page, "parent apple").locator(".toggle")).toBeHidden();
  await editor(page, "parent apple").click();
  await page.keyboard.press("ControlOrMeta+ArrowUp");
  await page.keyboard.press("Escape");
  await page.locator("#search").fill("");
  await expectOutline(page, "parent apple\n  child\nother");
});

test("an item edited during a search stays in the results", async ({ page }) => {
  await freshOutline(page, "apple one\napple two\nbanana");
  await page.locator("#search").fill("apple");
  await editor(page, "apple one").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("xyz");
  await clickEnd(page, "apple two");
  await page.keyboard.press("Enter");
  await page.keyboard.type("new");
  await expectOutline(page, "xyz\napple two\nnew");
});

test("searching the id of an item with children shows them under it", async ({ page }) => {
  await freshOutline(page, "projects\n  garden\n    tomatoes\n    beans\n  kitchen\nother");
  const id = await row(page, "garden").locator(".text").getAttribute("data-id");
  await page.keyboard.press("/");
  await page.keyboard.type(id!);
  await expectOutline(page, "projects\n  garden\n    tomatoes\n    beans");
  await expect(page.locator("#search-summary")).toContainText("1 match");
});

test("searching the link of the open page shows the page whole and names it", async ({ page }) => {
  await freshOutline(page, "projects\n  garden\n    tomatoes\n  kitchen\nother");
  const id = await row(page, "projects").locator(".text").getAttribute("data-id");
  await row(page, "projects").locator(".bullet").click();
  await expect(page.locator("#title")).toHaveText("projects");
  await page.keyboard.press("/");
  await page.keyboard.type(`https://example.test/#/${id}`);
  await expectOutline(page, "garden\n  tomatoes\nkitchen");
  await expect(page.locator("#search-summary span")).toHaveText("This page: projects");
  await expect(page.locator("#tree")).not.toHaveClass(/searching/);
  await expect(page.locator("#add-item")).toBeVisible();
  await page.locator("#search-summary [data-action='clear-search']").click();
  await expect(page.locator("#search")).toHaveValue("");
  await expect(page.locator("#search-summary")).toBeHidden();
});

test("renaming the open page while its id is searched renames it in the summary", async ({ page }) => {
  await freshOutline(page, "projects\n  garden");
  const id = await row(page, "projects").locator(".text").getAttribute("data-id");
  await row(page, "projects").locator(".bullet").click();
  await expect(page.locator("#title")).toHaveText("projects");
  await page.locator("#search").fill(id!);
  await expect(page.locator("#search-summary span")).toHaveText("This page: projects");
  await page.locator("#title").click();
  await page.keyboard.press("End");
  await page.keyboard.type("2");
  await expect(page.locator("#search-summary span")).toHaveText("This page: projects2");
});

const GARDEN_AND_ELSEWHERE = "projects\n  garden\n    tomatoes\nother\n  elsewhere";

test("undo under a search for an id elsewhere shows no rows under Not on this page", async ({ page }) => {
  await freshOutline(page, GARDEN_AND_ELSEWHERE);
  const id = await row(page, "elsewhere").locator(".text").getAttribute("data-id");
  await row(page, "projects").locator(".bullet").click();
  await expect(page.locator("#title")).toHaveText("projects");
  await clickEnd(page, "tomatoes");
  await page.keyboard.type("!");
  await page.locator("#search").fill(id!);
  await expect(page.locator("#search-summary")).toContainText("Not on this page: elsewhere");
  await page.locator("#search").blur();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.locator("#search-summary")).toContainText("Not on this page: elsewhere");
  expect(await outlineText(page)).toBe("");
});

test("completing the searched item with completed items hidden shows no rows under Not on this page", async ({ page }) => {
  await freshOutline(page, GARDEN_AND_ELSEWHERE);
  const id = await row(page, "tomatoes").locator(".text").getAttribute("data-id");
  await clickEnd(page, "other");
  await page.keyboard.press("ControlOrMeta+o");
  await page.locator("#search").fill(id!);
  await expect(page.locator("#search-summary")).toContainText("1 match");
  await clickEnd(page, "tomatoes");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.locator("#search-summary")).toContainText("Not on this page: tomatoes");
  expect(await outlineText(page)).toBe("");
});

test("a block of roots from different parents does not move apart", async ({ page }) => {
  await freshOutline(page, "a\n  a1\n  a2\nb\nc");
  await clickEnd(page, "a2");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Alt+Shift+ArrowUp");
  await expectOutline(page, "a\n  a1\n  a2\nb\nc");
});

test("Shift-click extends an existing selection", async ({ page }) => {
  await freshOutline(page, "a\nb\nc\nd");
  await clickEnd(page, "a");
  await page.keyboard.press("Shift+ArrowDown");
  await editor(page, "d").click({ modifiers: ["Shift"] });
  await expect(page.locator(".item.selected")).toHaveCount(4);
});

test("Shift-click with no item focused selects the clicked item, a second Shift-click extends it", { tag: "@keys" }, async ({ page }) => {
  await freshOutline(page, "a\nb\nc\nd");
  await page.mouse.click(2, page.viewportSize()!.height - 2);
  await expect(page.locator(".item.marked")).toHaveCount(0);
  await editor(page, "b").click({ modifiers: ["Shift"] });
  await expect(page.locator(".item.selected")).toHaveCount(1);
  await editor(page, "d").click({ modifiers: ["Shift"] });
  await expect(page.locator(".item.selected")).toHaveCount(3);
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("");
});

test("on a board Shift-click selects the cards between two cards and no text", { tag: "@keys" }, async ({ page }) => {
  await freshOutline(page, "Project\n  To do\n    write\n    test\n  Doing\n    draft\n    review\n  Done");
  await page.locator(".row").filter({ hasText: "Project" }).first().locator(".bullet").click();
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("b");
  await expect(page.locator("#board")).toBeVisible();
  const text = (name: string) => page.locator("#board .board-card > .row > .text", { hasText: new RegExp(`^${name}$`) });
  await text("write").click();
  await text("draft").click({ modifiers: ["Shift"] });
  await expect(page.locator("#board .item.selected")).toHaveCount(4);
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("");
  await page.keyboard.press("Backspace");
  await expect(text("write")).toHaveCount(0);
  await expect(text("draft")).toHaveCount(0);
});

test("Shift-click on a bullet selects the rows and does not zoom", { tag: "@keys" }, async ({ page }) => {
  await freshOutline(page, "a\nb\nc\nd");
  await clickEnd(page, "a");
  const address = page.url();
  await row(page, "c").locator(".bullet").click({ modifiers: ["Shift"] });
  await expect(page.locator(".item.selected")).toHaveCount(3);
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("");
  await expect(row(page, "d")).toBeVisible();
  expect(page.url()).toBe(address);
});

test("with a selection, Shift-click on a bullet extends it", { tag: "@keys" }, async ({ page }) => {
  await freshOutline(page, "a\nb\nc\nd");
  await clickEnd(page, "a");
  await page.keyboard.press("Shift+ArrowDown");
  const address = page.url();
  await row(page, "d").locator(".bullet").click({ modifiers: ["Shift"] });
  await expect(page.locator(".item.selected")).toHaveCount(4);
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("");
  expect(page.url()).toBe(address);
});

test("Shift-click on the bullet of the item being edited selects that item", { tag: "@keys" }, async ({ page }) => {
  await freshOutline(page, "a\nb\nc");
  await clickEnd(page, "b");
  await row(page, "b").locator(".bullet").click({ modifiers: ["Shift"] });
  await expect(page.locator(".item.selected")).toHaveCount(1);
  await expect(row(page, "b").locator("xpath=..")).toHaveClass(/selected/);
});

test("copying a selection without the clipboard API keeps the selection", async ({ page }) => {
  await freshOutline(page, "a\nb\nc");
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await clickEnd(page, "a");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("ControlOrMeta+c");
  await expect(page.locator(".item.selected")).toHaveCount(2);
  await page.keyboard.press("Tab");
  await expectOutline(page, "a\nb\nc");
  await expect(page.locator(".item.selected")).toHaveCount(2);
});

test("a column cell can be edited again after Escape or an unchanged Enter", async ({ page }) => {
  await freshOutline(page, "Plan | :columns: effort\n  task | :effort: 1h");
  await row(page, "Plan").locator(".bullet").click();
  const cell = row(page, "task").locator('.cell[data-key="effort"]');
  await cell.click();
  await page.keyboard.type("5h");
  await page.keyboard.press("Escape");
  await expect(cell).toHaveText("1h");
  await cell.click();
  await page.keyboard.press("Enter");
  await expect(cell).toHaveText("1h");
  await cell.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("7h");
  await page.keyboard.press("Enter");
  await expect(cell).toHaveText("7h");
});

test("clicking a note's text while a property line is hidden types where clicked", async ({ page }) => {
  await freshOutline(page, "Plan | :columns: effort\n  task | :effort: 1h; free text here");
  await row(page, "Plan").locator(".bullet").click();
  const note = row(page, "task").locator(".note");
  const box = (await note.boundingBox())!;
  await page.mouse.click(box.x + box.width - 2, box.y + box.height / 2);
  await page.keyboard.press("End");
  await page.keyboard.type("X");
  await expect(note).toHaveText("free text hereX");
});

test("clicking another item after editing a cell leaves the caret in that item", async ({ page }) => {
  await freshOutline(page, "Plan | :columns: effort\n  Parent\n    Child | :effort: 1h");
  await row(page, "Plan").locator(".bullet").click();
  await row(page, "Child").locator('.cell[data-key="effort"]').click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("2h");
  await editor(page, "Parent").click();
  await expect(row(page, "Parent").locator('.cell[data-key="effort"]')).toHaveText("2h");
  await expect(editor(page, "Parent")).toBeFocused();
});

test("the item menu takes keyboard focus when it opens", async ({ page }) => {
  await freshOutline(page, "a");
  await row(page, "a").locator(".bullet").click({ button: "right" });
  await expect(page.locator('[data-item-action="zoom"]')).toBeFocused();
});

test("undo that removes the zoomed item goes home and updates the address", async ({ page }) => {
  await freshOutline(page, "a");
  await clickEnd(page, "a");
  await page.keyboard.press("Enter");
  await page.keyboard.type("new");
  await page.keyboard.press("Control+]");
  await expect(page.locator("#title")).toHaveText("new");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.locator("#title")).toHaveText("Test");
  expect(new URL(page.url()).hash).toBe("#/");
});

test("Enter in a note starts a new line", async ({ page }) => {
  await freshOutline(page, "item | first");
  await row(page, "item").locator(".note").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("second");
  await expect(row(page, "item").locator(".note")).toHaveText("first\nsecond");
  await expectOutline(page, "item");
});

test("the menu does not say the outline is stored only in this browser while it syncs", async ({ page }) => {
  const server = await startSyncServer();
  try {
    await freshOutline(page, "a");
    await openMenu(page);
    await expect(page.locator("#build-info")).toContainText("Stored only in this browser");
    await page.getByRole("button", { name: "Sync…" }).click();
    await page.locator("#sync-server").fill(server.url);
    await page.locator("#sync-token").fill(server.token);
    await page.getByRole("button", { name: "Connect" }).click();
    await expect(page.locator("#sync-dialog")).toBeHidden();
    await openMenu(page);
    await expect(page.locator("#build-info")).not.toContainText("Stored only in this browser");
    await expect(page.locator("#build-info")).toContainText(`Synced with ${server.url}`);
  } finally {
    await server.stop();
  }
});

test("inside a code block [[ and : are code, not a link picker or key completion", async ({ page }) => {
  await freshOutline(page, "Garden\nsnippet | :kind: x; The code:; ```; ```");
  await row(page, "snippet").locator(".note").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("a = [[1]]");
  await page.keyboard.press("Enter");
  await page.keyboard.type(":k");
  await expect(page.locator("#palette")).toBeHidden();
  await expect(page.locator(".completion")).toBeHidden();
  await expect(row(page, "snippet").locator(".note")).toHaveText("The code:\n```\na = [[1]]\n:k\n```");
});

test("jumping by typing an item's first word and Enter opens the item, not a command of that name", async ({ page }) => {
  await freshOutline(page, "Delete old photos\nother");
  await clickEnd(page, "other");
  await page.keyboard.press("Control+k");
  await page.keyboard.type("delete");
  await page.keyboard.press("Enter");
  await expect(page.locator("#title")).toHaveText("Delete old photos");
  await page.goBack();
  await expectOutline(page, "Delete old photos\nother");
});

test("completion: Enter after clicking elsewhere in the same item splits it", async ({ page }) => {
  await freshOutline(page, "a #work\nhello world");
  await clickEnd(page, "hello world");
  await page.keyboard.type(" #wo");
  await expect(page.locator(".completion")).toBeVisible();
  const box = (await editor(page, "hello world #wo").boundingBox())!;
  await page.mouse.click(box.x + 2, box.y + box.height / 2);
  await page.keyboard.press("Enter");
  await expectOutline(page, "a #work\n\nhello world #wo");
});

test("completion leaves Enter alone while an IME is composing", async ({ page }) => {
  await freshOutline(page, "a #work\nc");
  await clickEnd(page, "c");
  await page.keyboard.type(" #w");
  await expect(page.locator(".completion")).toBeVisible();
  await page.evaluate(() =>
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, isComposing: true, bubbles: true, cancelable: true })),
  );
  await expectOutline(page, "a #work\nc #w");
});

test("[[ then Escape keeps the caret where it was", async ({ page }) => {
  await freshOutline(page, "Garden\nsee");
  await clickEnd(page, "see");
  await page.keyboard.type(" [[");
  await expect(page.locator("#palette")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#palette")).toBeHidden();
  await page.keyboard.type("Garden]]");
  await expectOutline(page, "Garden\nsee [[Garden]]");
});

test("a command from Ctrl-K acts with the caret where it was", async ({ page }) => {
  await freshOutline(page, "abc");
  await clickEnd(page, "abc");
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Escape");
  await page.keyboard.type("d");
  await expectOutline(page, "abcd");
});

test("capture asks for properties afresh each time", async ({ page }) => {
  await freshOutline(page, "Spend | :capture: Money; :ask: amount\nMoney");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("n");
  await page.locator("#capture-text").fill("lunch");
  await page.locator("#capture-fields input").fill("12");
  await page.keyboard.press("Enter");
  await expect(page.locator("#toast")).toContainText("Captured");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("n");
  await expect(page.locator("#capture-fields input")).toHaveValue("");
});

test("Shift-Tab inside a code block takes back an indentation instead of outdenting the item", async ({ page }) => {
  await freshOutline(page, "parent\n  child | Indented:; ```;   x; ```");
  await editor(page, "child").click();
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.press("Shift+Tab");
  await expectOutline(page, "parent\n  child");
  await expect(row(page, "child").locator(".note")).toHaveText("Indented:\n```\n x\n```");
});

test("Tab inside a code block in the zoomed page's note indents", async ({ page }) => {
  await freshOutline(page, "Page | Code:; ```; x; ```\nother");
  await editor(page, "Page").click();
  await page.keyboard.press("Control+]");
  await expect(page.locator("#title")).toHaveText("Page");
  await page.locator("#title-note").click();
  await page.evaluate(() => {
    const note = document.getElementById("title-note")!;
    const walker = document.createTreeWalker(note, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let offset = 0;
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const length = node.textContent!.length;
      if (offset + length >= 11) {
        range.setStart(node, 11 - offset);
        break;
      }
      offset += length;
    }
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  });
  await page.keyboard.press("Tab");
  await expect.poll(() => page.evaluate(() => document.getElementById("title-note")!.textContent)).toBe("Code:\n```\nx  \n```");
});

test("on a Mac Ctrl-A and Ctrl-E in a note go to the start and end of the line", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "platform", { get: () => "MacIntel" }));
  await freshOutline(page, "item | one; two; three");
  await editor(page, "item").click();
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Control+a");
  await page.keyboard.type(">");
  await page.keyboard.press("Control+e");
  await page.keyboard.type("<");
  await page.keyboard.press("Escape");
  await expect(row(page, "item").locator(".note")).toHaveText("one\n>two<\nthree");
});

test("a note of only properties shown as columns takes no room, even with a blank line at its end", async ({ page }) => {
  const item = (id: string, text: string, note: string, parent: string | null, children: string[]) => ({ id, text, note, parent, children, collapsed: false, completed: false, updated: 0 });
  const doc = {
    items: {
      root: item("root", "Test", "", null, ["plan"]),
      plan: item("plan", "Plan", ":columns: effort\n", "root", ["a", "b"]),
      a: item("a", "Friday", ":effort: 1h\n", "plan", []),
      b: item("b", "Saturday", ":effort: 2h", "plan", []),
    },
  };
  await page.addInitScript((seed) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "yes");
    localStorage.clear();
    localStorage.setItem("outliner-lab:doc:v1", seed);
  }, JSON.stringify(doc));
  await page.goto("./#/plan");
  await expect(row(page, "Saturday")).toBeVisible();
  const friday = (await row(page, "Friday").boundingBox())!.height;
  const saturday = (await row(page, "Saturday").boundingBox())!.height;
  expect(friday).toBe(saturday);
});

test("leaving a note drops the blank lines at its end", async ({ page }) => {
  await freshOutline(page, "item");
  await editor(page, "item").click();
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("a note");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect.poll(() => row(page, "item").locator(".note").evaluate((note) => note.textContent)).toBe("a note");
});

test("switching to another app and back keeps the caret where it was in a note", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, "item | a **bold** word and more");
  const note = row(page, "item").locator(".note");
  await note.click();
  await page.keyboard.press("End");
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowLeft");
  await switchToAnotherAppAndBack(page);
  await page.keyboard.type("X");
  await expect(note).toHaveText("a **bold** word and Xmore");
});

async function switchToAnotherAppAndBack(page: import("@playwright/test").Page) {
  await page.evaluate(() => {
    const typedIn = document.activeElement!;
    const showVisibility = (visibility: DocumentVisibilityState) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    typedIn.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    window.dispatchEvent(new FocusEvent("blur"));
    showVisibility("hidden");
    showVisibility("visible");
    window.dispatchEvent(new FocusEvent("focus"));
    typedIn.dispatchEvent(new FocusEvent("focusin", { bubbles: true, relatedTarget: null }));
  });
}

test("Backspace on an emptied item with a property removes it, and the property does not move to the item above", async ({ page }) => {
  await freshOutline(page, "Heading\nTask | :effort: 1h");
  await clickEnd(page, "Task");
  for (let i = 0; i < 4; i++) await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expectOutline(page, "Heading");
  await expect(row(page, "Heading").locator(".prop-chip")).toHaveCount(0);
  await expect(page.locator("#toast")).toContainText("effort 1h");
  await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".tree .row").nth(1).locator(".prop-chip")).toHaveText("effort 1h");
});

test("nothing is joined out of a private item, its headline included, so nothing in it goes out in plain", async ({ page }) => {
  await freshOutline(page, "Before\nJournal | :private: personal; my diary\n  secret");
  await editor(page, "Journal").click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Backspace");
  await expect(page.locator("#toast")).toContainText("private");
  await clickEnd(page, "Before");
  await page.keyboard.press("Delete");
  await expectOutline(page, "Before\nJournal\n  secret");
  await editor(page, "secret").click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Backspace");
  await clickEnd(page, "Journal");
  await page.keyboard.press("Delete");
  await expectOutline(page, "Before\nJournal\n  secret");
});

test("Ctrl-J followed by a click elsewhere is cancelled, so the next letter types", async ({ page }) => {
  await freshOutline(page, "one\ntwo");
  await clickEnd(page, "one");
  await page.keyboard.press("ControlOrMeta+j");
  await editor(page, "two").click();
  await page.keyboard.type("x");
  await expect.poll(() => outlineText(page)).toContain("x");
  await expect(page.locator("#palette")).toBeHidden();
});

test("holding Ctrl-J does not take its own repeat as the next key", async ({ page }) => {
  await freshOutline(page, "one");
  await clickEnd(page, "one");
  await page.keyboard.down("ControlOrMeta");
  await page.keyboard.down("j");
  await page.keyboard.down("j");
  await page.keyboard.up("j");
  await page.keyboard.up("ControlOrMeta");
  await expect(page.locator("#palette")).toBeHidden();
});

test("with the tag list open, the key after Ctrl-J goes to the prefix, not to the list", async ({ page }) => {
  await freshOutline(page, "a #project\nb");
  await clickEnd(page, "b");
  await page.keyboard.type(" #pro");
  await expect(page.locator(".completion")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("Escape");
  await page.keyboard.type("x");
  await expectOutline(page, "a #project\nb #prox");
});

test("Ctrl-K never puts a command that deletes above the items, so Enter cannot clear the page by surprise", async ({ page }) => {
  await freshOutline(page, "Unclear requirements\nother");
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("clear");
  await expect(page.locator(".palette-results li").first()).toContainText("Unclear requirements");
});

test("an item whose :private: line is still being typed is private at once, and typing in its note goes on undisturbed", async ({ page }) => {
  await freshOutline(page, "Journal\n  secret");
  await clickEnd(page, "Journal");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type(":private: personal");
  await page.keyboard.press("Enter");
  await page.keyboard.type("my diary");
  await expect(row(page, "secret").locator("xpath=..")).toHaveAttribute("data-id", /^i0~/);
  expect(await caret(page)).toEqual({ text: ":private: personal\nmy diary", offset: 27 });
});

test("a key pressed right after a bullet click acts on the page the click zoomed into", async ({ page }) => {
  await freshOutline(page, "Project\n  Doing\n    write\n  Done");
  await page.evaluate(() => {
    const bullet = document.querySelector<HTMLElement>(".item .bullet")!;
    const pointer = { bubbles: true, button: 0, pointerId: 1, pointerType: "mouse" };
    bullet.dispatchEvent(new PointerEvent("pointerdown", pointer));
    bullet.dispatchEvent(new PointerEvent("pointerup", pointer));
    for (const key of ["j", "b"]) {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key, code: `Key${key.toUpperCase()}`, ctrlKey: key === "j", bubbles: true, cancelable: true }));
    }
  });
  await expect(page.locator(".board-column")).toHaveCount(2);
  await expect(page.locator(".board-card .text")).toHaveText(["write"]);
});

for (const [what, selector, title] of [
  ["card", ".board-card .bullet", "write"],
  ["column", ".board-column-head .bullet", "To do"],
]) {
  test(`a board's ${what} opens as a page from its bullet`, { tag: "@phone" }, async ({ page }, info) => {
    await freshOutline(page, "Project\n  To do\n    write\n  Doing");
    await page.locator(".row").filter({ hasText: "Project" }).first().locator(".bullet").click();
    await page.keyboard.press("ControlOrMeta+j");
    await page.keyboard.press("b");
    await expect(page.locator("#board .board-card")).toHaveCount(1);

    const bullet = page.locator(selector).first();
    await (info.project.use.hasTouch ? bullet.tap() : bullet.click());
    await expect(page.locator("#title")).toHaveText(title);
  });
}

test("a finger dragged sideways over a board card scrolls the board", { tag: "@phone" }, async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== "chromium" || !isMobile, "real touch input is sent through the Chromium DevTools protocol, on the phone");
  await freshOutline(page, "Project\n  To do\n    write\n  Doing\n  Done");
  await page.locator(".row").filter({ hasText: "Project" }).first().locator(".bullet").click();
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("b");
  await expect(page.locator("#board .board-card")).toHaveCount(1);

  const board = page.locator("#board");
  const before = await board.evaluate((element) => element.scrollLeft);
  const box = (await page.locator(".board-card .text").first().boundingBox())!;
  const y = box.y + box.height / 2;
  const x = box.x + box.width - 20;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let step = 1; step <= 10; step++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - step * 15, y }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

  await expect.poll(() => board.evaluate((element) => element.scrollLeft)).toBeGreaterThan(before + 50);
});

test("a board card's property chip sits under its heading and leaves the heading the card's width", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, "Project\n  To do\n    Show the current block activity #feature | :todoist: 6hpvFW6wW64v9XwX\n  Doing");
  await page.locator(".row").filter({ hasText: "Project" }).first().locator(".bullet").click();
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("b");

  const row = page.locator(".board-card > .row").first();
  const text = await row.locator(":scope > .text").boundingBox();
  const chips = await row.locator(":scope > .props").boundingBox();
  const handle = await row.locator(":scope > .bullet").boundingBox();
  expect(chips!.x).toBeCloseTo(text!.x, 0);
  expect(chips!.y).toBeGreaterThanOrEqual(text!.y + text!.height - 1);
  expect(text!.x).toBeLessThan(handle!.x + handle!.width + 12);
});

test("a board searched for a tag keeps the distance between its columns", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, "Project\n  To do\n    write #web\n  Doing\n    read #web");
  await page.locator(".row").filter({ hasText: "Project" }).first().locator(".bullet").click();
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("b");
  const columnDistance = async () => {
    const first = (await page.locator(".board-column").nth(0).boundingBox())!;
    const second = (await page.locator(".board-column").nth(1).boundingBox())!;
    return second.x - (first.x + first.width);
  };
  const unfiltered = await columnDistance();

  await page.locator("#search").fill("#web");

  await expect(page.locator(".board-card")).toHaveCount(2);
  expect(await columnDistance()).toBe(unfiltered);
  await expect(page.locator(".board-gap").first()).toBeHidden();
});

test("an outline too big for localStorage is saved and survives a reload", async ({ page }) => {
  await freshOutline(page, "first");
  const lines = Array.from({ length: 300 }, (_, i) => `item ${i} ${"lorem ipsum ".repeat(450)}`).join("\n");
  for (const name of ["one.txt", "two.txt", "three.txt", "four.txt"]) {
    await page.locator("#import-file").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(lines) });
    await expect(page.locator("#toast")).toContainText(`Imported 300 items from ${name}`);
  }
  await expect.poll(async () => storedTexts(await storedValue(page, "doc")).filter((text) => text.startsWith("item ")).length).toBe(1200);
  await expect(page.locator("#toast")).not.toContainText("Could not save");

  await page.reload();
  await expect(page.locator(".tree .text", { hasText: "item 299 " })).toHaveCount(4);
  await expect(row(page, "first")).toBeVisible();
});

test("an outline stored by an older build in localStorage moves to IndexedDB and is removed from localStorage", async ({ page }) => {
  await freshOutline(page, "kept\n  child");
  await expect.poll(() => storedValue(page, "doc")).toMatchObject({ items: { i0: { text: "kept" } } });
  expect(await page.evaluate(() => localStorage.getItem("outliner-lab:doc:v1"))).toBeNull();
  await page.reload();
  await expectOutline(page, "kept\n  child");
});

/** From `holdWrites()` on, no IndexedDB write of this page commits: each stays under way until the page unloads. */
async function withIndexedDbWritesHeldBack(page: import("@playwright/test").Page): Promise<{ holdWrites: () => Promise<void> }> {
  await page.addInitScript(() => {
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: Parameters<IDBDatabase["transaction"]>) {
      const opened = transaction.apply(this, args);
      if (args[1] === "readwrite" && (window as { holdWrites?: boolean }).holdWrites) {
        const store = opened.objectStore(opened.objectStoreNames[0]);
        const keepOpen = () => (store.count().onsuccess = keepOpen);
        keepOpen();
      }
      return opened;
    };
  });
  return { holdWrites: () => page.evaluate(() => void ((window as { holdWrites?: boolean }).holdWrites = true)) };
}

async function unsavedCopies(page: import("@playwright/test").Page): Promise<string[]> {
  return page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("outliner-lab:unsaved:")));
}

test("an edit typed just before a reload is kept when the outline's write had not committed", { tag: "@phone" }, async ({ page }) => {
  const { holdWrites } = await withIndexedDbWritesHeldBack(page);
  await freshOutline(page, "a\nb");
  await expect.poll(async () => (await storedValue(page, "doc"))?.items.i0?.text).toBe("a");
  await holdWrites();
  await clickEnd(page, "a");
  await page.keyboard.type("typed");

  await page.reload();
  await expectOutline(page, "atyped\nb");
  await expect.poll(() => unsavedCopies(page)).toEqual([]);
  await page.reload();
  await expectOutline(page, "atyped\nb");
});

test("an edit typed just before a reload is kept and synced when the sync state's write had not committed", { tag: "@phone" }, async ({ page, browser }) => {
  const server = await startSyncServer();
  try {
    const { holdWrites } = await withIndexedDbWritesHeldBack(page);
    await freshOutline(page, "a\nb");
    await openMenu(page);
    await page.getByRole("button", { name: "Sync…" }).click();
    await page.locator("#sync-server").fill(server.url);
    await page.locator("#sync-token").fill(server.token);
    await page.getByRole("button", { name: "Connect" }).click();
    await expect(page.locator("#sync-status")).toHaveAttribute("data-status", "synced");
    await page.route(`${server.url}/**`, (route) => route.abort());
    await holdWrites();
    await clickEnd(page, "a");
    await page.keyboard.type("typed");

    await page.reload();
    await expectOutline(page, "atyped\nb");
    await expect.poll(() => unsavedCopies(page)).toEqual([]);
    await page.unroute(`${server.url}/**`);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.locator("#sync-status")).toHaveAttribute("data-status", "synced");

    const other = await (await browser.newContext()).newPage();
    await freshOutline(other);
    await openMenu(other);
    await other.getByRole("button", { name: "Sync…" }).click();
    await other.locator("#sync-server").fill(server.url);
    await other.locator("#sync-token").fill(server.token);
    await other.getByRole("button", { name: "Connect" }).click();
    await expectOutline(other, "atyped\nb");
  } finally {
    await server.stop();
  }
});

test("a warning shows when storage passes 80% of the quota", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.storage.estimate = async () => ({ usage: 85, quota: 100 });
  });
  await freshOutline(page, "a");
  await clickEnd(page, "a");
  await page.keyboard.type("b");
  await expect(page.locator("#toast")).toContainText("Browser storage is over 80% full");
  await expect(page.locator("#toast")).toContainText("Export a backup");
});

test("no storage warning when the browser's usage is high but the outliner stores little", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.storage.estimate = async () => ({ usage: 850_000_000, quota: 1_000_000_000 });
    const openCursor = IDBObjectStore.prototype.openCursor;
    IDBObjectStore.prototype.openCursor = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["openCursor"]>) {
      const walking = openCursor.apply(this, args);
      if (this.name === "files") walking.addEventListener("success", () => walking.result || document.body.setAttribute("data-files-counted", ""));
      return walking;
    };
  });
  await freshOutline(page, "a\nb\nc");
  await clickEnd(page, "a");
  await page.keyboard.type("x");
  await expect.poll(async () => Object.values((await storedValue(page, "doc"))?.items ?? {}).map((item: any) => item.text)).toContain("ax");
  await expect(page.locator("body[data-files-counted], #toast:has-text('Browser storage')").first()).toBeAttached();
  await expect(page.locator("#toast")).not.toContainText("Browser storage is over 80% full");
});

for (const [what, title, at] of [
  ["Bookmarks", "Bookmarks", "./"],
  ["About Bookmarks", "About Bookmarks", "./#/bookmarks"],
  ["Capture templates", "Capture templates", "./"],
  ["About Capture templates", "About Capture templates", "./#/capture-templates"],
]) {
  test(`typing in the ${what} title leaves it as it was`, { tag: "@phone" }, async ({ page }) => {
    await freshOutline(page, "Garden");
    await page.goto(at);
    await clickEnd(page, title);
    await page.keyboard.type("x");
    await expect(page.locator("#toast")).toContainText("read-only");
    await expect(editor(page, title)).toHaveText(title);
  });
}

test("a save the browser refuses says so", async ({ page }) => {
  await freshOutline(page, "a");
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await clickEnd(page, "a");
  await page.keyboard.type("b");
  await expect(page.locator("#toast")).toContainText("Could not save the outline");
  await expect(page.locator("#toast")).toContainText("Export a backup");
});

const FOOD_DAY = `
Day | :columns: kcal{+} protein{+} carbs{+} fat{+}
  Breakfast
    Oats | :kcal: 338; :protein: 12; :carbs: 58; :fat: 6
    Milk | :kcal: 122; :protein: 8; :carbs: 12; :fat: 5
  Lunch
    Rice | :kcal: 1258; :protein: 29; :carbs: 270; :fat: 18
`;

const EIGHT_COLUMNS = `
Day | :columns: kcal{+} protein{+} carbs{+} fat{+} fibre{+} sugar{+} salt{+} water{+}
  Breakfast
    Oats | :kcal: 338; :protein: 12; :carbs: 58; :fat: 6; :fibre: 9; :sugar: 4; :salt: 1; :water: 300
  Lunch
    Rice | :kcal: 458; :protein: 29; :carbs: 70; :fat: 18; :fibre: 3; :sugar: 2; :salt: 2; :water: 200
`;

const NESTED_FOOD_DAY = `
Day | :columns: kcal{+} protein{+} carbs{+} fat{+}
  Monday
    Meals
      Breakfast
        Porridge with oats and milk | :grams: 250; :kcal: 3380; :protein: 120; :carbs: 580; :fat: 60
  Tuesday
    Lunch | :kcal: 1258; :protein: 29; :carbs: 270; :fat: 18
`;

async function openDay(page: import("@playwright/test").Page, outline: string) {
  await freshOutline(page, outline);
  await row(page, "Day").locator(".bullet").click();
  await expect(page.locator("#columns-head")).toBeVisible();
}

function rightEdges(cells: import("@playwright/test").Locator) {
  return cells.evaluateAll((elements) => elements.map((element) => Math.round(element.getBoundingClientRect().right)));
}

async function dragGrip(page: import("@playwright/test").Page, dx: number) {
  const box = (await page.locator("#columns-head .columns-grip").boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 5 });
  await page.mouse.up();
}

test.describe("columns on a phone", { tag: "@touch" }, () => {
  test("four columns leave the titles their line and line up with the head", async ({ page }) => {
    await openDay(page, FOOD_DAY);

    const title = editor(page, "Breakfast");
    const [height, lineHeight] = await title.evaluate((element) => [element.getBoundingClientRect().height, parseFloat(getComputedStyle(element).minHeight)]);
    expect(height).toBeLessThanOrEqual(lineHeight + 1);

    const cut = await page.locator(".cell, #columns-head .cell span").evaluateAll((elements) => elements.filter((element) => element.scrollWidth > element.clientWidth).map((element) => element.textContent));
    expect(cut).toEqual([]);

    const head = await rightEdges(page.locator("#columns-head .cell"));
    for (const text of ["Breakfast", "Oats", "Milk", "Lunch", "Rice"]) expect(await rightEdges(row(page, text).locator(".cell"))).toEqual(head);

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await tapToEdit(row(page, "Oats").locator('.cell[data-key="fat"]'));
    const field = page.locator(".cell-input");
    await expect(field).toBeFocused();
    const [width, fontSize] = await field.evaluate((element) => [element.getBoundingClientRect().width, parseFloat(getComputedStyle(element).fontSize)]);
    expect(width).toBeGreaterThanOrEqual(4.6 * fontSize - 0.5);
  });

  test("eight columns take half the page and scroll inside it", async ({ page }) => {
    await openDay(page, EIGHT_COLUMNS);
    await expect(page.locator("#page")).toHaveClass(/columns-scroll/);
    const wanted = await page.locator("#columns-head").evaluate((head) => Math.floor(head.clientWidth * 0.5));
    const width = (await row(page, "Oats").locator(".cells").boundingBox())!.width;
    expect(width).toBeCloseTo(wanted, 0);
  });

  test.describe("on a 360 px phone", () => {
    test.use({ viewport: { width: 360, height: 780 } });

    test("a title three levels down is as high as a top-level one", async ({ page }) => {
      await openDay(page, NESTED_FOOD_DAY);
      const topLevel = (await editor(page, "Monday").boundingBox())!.height;
      expect((await editor(page, "Breakfast").boundingBox())!.height).toBeCloseTo(topLevel, 1);
      expect((await editor(page, "Porridge with oats and milk").boundingBox())!.height).toBeCloseTo(topLevel, 1);
    });

    test("the grip dragged right gives the titles that much more room, and a reload keeps it", async ({ page }) => {
      await openDay(page, NESTED_FOOD_DAY);
      const numbers = row(page, "Monday").locator(".cells");
      const before = (await numbers.boundingBox())!.width;
      await dragGrip(page, 70);
      expect((await numbers.boundingBox())!.width).toBeCloseTo(before - 70, 0);
      await page.reload();
      await expect(page.locator("#columns-head")).toBeVisible();
      expect((await numbers.boundingBox())!.width).toBeCloseTo(before - 70, 0);
    });

    test("the grip dragged far left shows every column whole", async ({ page }) => {
      await openDay(page, NESTED_FOOD_DAY);
      await dragGrip(page, -300);
      await expect(page.locator("#page")).not.toHaveClass(/columns-scroll/);
      const cut = await page.locator(".cell, #columns-head .cell span").evaluateAll((elements) => elements.filter((element) => element.scrollWidth > element.clientWidth).map((element) => element.textContent));
      expect(cut).toEqual([]);
    });

    test("the fade is as wide as what is hidden when under 24 px are", async ({ page }) => {
      await openDay(page, NESTED_FOOD_DAY);
      await dragGrip(page, -300);
      await dragGrip(page, 16);
      await expect(page.locator("#page")).toHaveClass(/columns-more-right/);
      expect(await page.locator("#page").evaluate((element) => element.style.getPropertyValue("--columns-fade"))).toBe("16px");
    });

    test("a drag on a page whose columns all fit leaves other pages half the page", async ({ page }) => {
      await freshOutline(page, `Snack | :columns: kcal{+}\n  Apple | :kcal: 52\n${NESTED_FOOD_DAY}`);
      await row(page, "Snack").locator(".bullet").click();
      await expect(page.locator("#columns-head")).toBeVisible();
      await dragGrip(page, -30);
      await page.goBack();
      await row(page, "Day").locator(".bullet").click();
      await expect(page.locator("#page")).toHaveClass(/columns-scroll/);
      const half = await page.locator("#columns-head").evaluate((head) => Math.floor(head.clientWidth / 2));
      expect((await row(page, "Monday").locator(".cells").boundingBox())!.width).toBeCloseTo(half, 0);
    });

    test("only the marked row shows its chips, and no row keeps room for the +", async ({ page }) => {
      await openDay(page, NESTED_FOOD_DAY);
      const porridge = row(page, "Porridge with oats and milk");
      await expect(porridge.locator(".props")).toBeHidden();
      await expect(porridge.locator(".prop-add")).toBeHidden();
      await editor(page, "Porridge with oats and milk").tap();
      await expect(porridge.locator("xpath=..")).toHaveClass(/\bmarked\b/);
      await expect(porridge.locator(".props")).toBeVisible();
      await expect(porridge.locator(".prop-add")).toBeHidden();
    });

    test("a cut title shows whole on the marked row and on the edited row", async ({ page }) => {
      await openDay(page, NESTED_FOOD_DAY);
      const title = editor(page, "Porridge with oats and milk");
      const isCut = () => title.evaluate((element) => element.scrollWidth > element.clientWidth);
      expect(await isCut()).toBe(true);
      await title.tap();
      await expect(row(page, "Porridge with oats and milk").locator("xpath=..")).toHaveClass(/\bmarked\b/);
      expect(await isCut()).toBe(false);
      await title.tap();
      await expect(title).toBeFocused();
      expect(await isCut()).toBe(false);
    });

    test("a tap on a chip of the marked row changes its value and keeps the mark", async ({ page }) => {
      await openDay(page, NESTED_FOOD_DAY);
      const porridge = row(page, "Porridge with oats and milk");
      await editor(page, "Porridge with oats and milk").tap();
      await expect(porridge.locator("xpath=..")).toHaveClass(/\bmarked\b/);
      await porridge.locator('.prop-chip[data-key="grams"]').tap();
      await expect(page.locator("#palette input")).toHaveAttribute("placeholder", "grams: 250");
      await page.keyboard.type("300");
      await page.keyboard.press("Enter");
      await expect(porridge.locator("xpath=..")).toHaveClass(/\bmarked\b/);
      await expect(porridge.locator('.prop-chip[data-key="grams"]')).toHaveText("grams 300");
    });
  });

  test.describe("sideways drags on scrolling columns", () => {
    test.skip(({ browserName }) => browserName !== "chromium", "real touch input is sent through the Chromium DevTools protocol");

    test("a drag on the numbers scrolls every row and the head, and neither completes the row nor opens its menu", async ({ page }) => {
      await openDay(page, EIGHT_COLUMNS);
      const numbers = row(page, "Oats").locator(".cells");
      const box = (await numbers.boundingBox())!;
      const x = box.x + box.width - 30;
      const y = box.y + box.height / 2;
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let step = 1; step <= 15; step++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - step * 10, y }] });
        await page.waitForTimeout(16);
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(250);

      for (const cells of [numbers, page.locator("#columns-head .cells"), row(page, "Rice").locator(".cells")]) {
        const right = Math.round((await cells.boundingBox())!.x + (await cells.boundingBox())!.width);
        const last = (await rightEdges(cells.locator(".cell"))).at(-1);
        expect(last).toBe(right);
      }
      await expect(row(page, "Oats").locator("xpath=..")).not.toHaveClass(/completed/);
      await expect(page.locator("#item-menu")).toBeHidden();
    });

    test("a tap right after a drag on the numbers is not swallowed", async ({ page }) => {
      await openDay(page, EIGHT_COLUMNS);
      const box = (await row(page, "Oats").locator(".cells").boundingBox())!;
      const x = box.x + box.width - 30;
      const y = box.y + box.height / 2;
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let step = 1; step <= 8; step++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - step * 15, y }] });
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await row(page, "Lunch").locator(".toggle").tap();
      await expect(editor(page, "Rice")).toBeHidden();
    });

    test("a swipe right that starts on a title still completes the row", async ({ page }) => {
      await openDay(page, EIGHT_COLUMNS);
      const box = (await editor(page, "Oats").boundingBox())!;
      const x = box.x + 30;
      const y = box.y + box.height / 2;
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let step = 1; step <= 8; step++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + step * 15, y }] });
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect(row(page, "Oats").locator("xpath=..")).toHaveClass(/completed/);
    });
  });
});

test.describe("an attachment on a board", { tag: "@phone" }, () => {
  async function openBoardWithPictures(page: import("@playwright/test").Page, browserName: string) {
    test.skip(browserName !== "chromium", "only Chromium takes files from a synthetic paste event");
    await freshOutline(page, "Project | :view: board\n  To do\n    glitch");
    await editor(page, "glitch").click();
    await pasteImage(page);
    await expect(page.locator(".att-image")).toHaveCount(1);
    await editor(page, "To do").click();
    await pasteImage(page);
    await expect(page.locator(".att-image")).toHaveCount(2);
    await row(page, "Project").locator(".bullet").click();
    await expect(page.locator(".board-card")).toHaveCount(2);
  }

  test("a picture among a card's children folds with its toggle and with Mod+ArrowUp", async ({ page, browserName }) => {
    await openBoardWithPictures(page, browserName);
    const picture = page.locator(".board-child.attachment");
    await expect(picture.locator(":scope > .row .clip")).toHaveText("📎");
    await picture.locator(":scope > .row > .toggle").click();
    await expect(picture).toHaveClass(/picture-folded/);
    await expect(picture.locator(".att-image")).toBeHidden();
    await expect(picture.locator(".att-label")).toHaveText("shot.png");
    await picture.locator(":scope > .row > .toggle").click();
    await expect(picture).not.toHaveClass(/picture-folded/);
    await expect(picture.locator(".att-image")).toBeVisible();
    await picture.locator(":scope > .row > .text").click();
    await page.keyboard.press("ControlOrMeta+ArrowUp");
    await expect(picture).toHaveClass(/picture-folded/);
  });

  test("a picture that is a card folds with the card's toggle", async ({ page, browserName }) => {
    await openBoardWithPictures(page, browserName);
    const picture = page.locator(".board-card.attachment");
    await expect(picture.locator(":scope > .row .clip")).toHaveText("📎");
    await picture.locator(":scope > .row > .toggle").click();
    await expect(picture).toHaveClass(/picture-folded/);
    await expect(picture.locator(".att-label")).toHaveText("shot.png");
    await picture.locator(":scope > .row > .toggle").click();
    await expect(picture).not.toHaveClass(/picture-folded/);
  });

  test("a file among a card's children has the 📎 bullet and no toggle", async ({ page }) => {
    await freshOutline(page, `Project | :view: board\n  To do\n    glitch\n      notes.txt | :type: file`);
    await row(page, "Project").locator(".bullet").click();
    const file = page.locator(".board-child.attachment");
    await expect(file.locator(":scope > .row .clip")).toHaveText("📎");
    await expect(file.locator(":scope > .row > .toggle")).toHaveCount(0);
  });

  test("a picture card with a child folds the picture and the child together with Mod+ArrowUp", async ({ page }) => {
    await freshOutline(page, `Project | :view: board\n  To do\n    shot.png | :type: file\n      step`);
    await row(page, "Project").locator(".bullet").click();
    const picture = page.locator(".board-card.attachment");
    await expect(picture.locator(".board-child")).toHaveCount(1);
    await picture.locator(":scope > .row > .text").focus();
    await page.keyboard.press("ControlOrMeta+ArrowUp");
    await expect(picture).toHaveClass(/picture-folded/);
    await expect(picture.locator(".board-child")).toHaveCount(0);
    await expect(picture.locator(".board-inside")).toHaveText("1 inside");
  });
});

test.describe("touches on a board", { tag: "@touch" }, () => {
  test.skip(({ browserName }) => browserName !== "chromium", "real touch input is sent through the Chromium DevTools protocol");

  type Point = { x: number; y: number };

  async function openBoard(page: import("@playwright/test").Page, columns: string) {
    await freshOutline(page, `Project | :view: board\n${columns}`);
    await row(page, "Project").locator(".bullet").click();
    await expect(page.locator("#board")).toBeVisible();
  }

  function card(page: import("@playwright/test").Page, text: string) {
    return page.locator(".board-card").filter({ has: page.locator(":scope > .row > .text", { hasText: new RegExp(`^${text}$`) }) });
  }

  async function centreOf(locator: import("@playwright/test").Locator): Promise<Point> {
    const box = (await locator.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  async function cardsOnBoard(page: import("@playwright/test").Page): Promise<string> {
    return page.locator("#board .board-column").evaluateAll((columns) =>
      columns.map((column) => [...column.querySelectorAll(".board-card > .row > .text")].map((text) => text.textContent).join(", ")).join(" | "),
    );
  }

  async function touchPath(page: import("@playwright/test").Page, from: Point, to: Point, { holdMs = 0, steps = 12 } = {}) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
    if (holdMs) await page.waitForTimeout(holdMs);
    for (let step = 1; step <= steps; step++) {
      const point = { x: from.x + ((to.x - from.x) * step) / steps, y: from.y + ((to.y - from.y) * step) / steps };
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] });
      await page.waitForTimeout(16);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(250);
  }

  const MANY_CARDS = Array.from({ length: 30 }, (_, i) => `    card ${i + 1}`).join("\n");

  test("a slow vertical swipe that starts on a card's bullet scrolls the page and moves no card", async ({ page }) => {
    await openBoard(page, `  To do\n${MANY_CARDS}\n  Doing\n    draft\n    polish\n  Done`);
    const before = await cardsOnBoard(page);
    const start = await centreOf(card(page, "draft").locator(":scope > .row > .bullet"));
    await touchPath(page, start, { x: start.x, y: start.y - 200 }, { steps: 20 });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(50);
    expect(await cardsOnBoard(page)).toBe(before);
  });

  test("a card held still on its bullet and then moved below the next card drops there", async ({ page }) => {
    await openBoard(page, "  To do\n    write\n    test\n  Doing\n  Done");
    const start = await centreOf(card(page, "write").locator(":scope > .row > .bullet"));
    const below = (await card(page, "test").boundingBox())!;
    await touchPath(page, start, { x: start.x + 20, y: below.y + below.height - 4 }, { holdMs: 600 });
    await expect.poll(() => cardsOnBoard(page)).toBe("test, write |  | ");
  });

  test("a card held still on its bullet and lifted opens the item menu", async ({ page }) => {
    await openBoard(page, "  To do\n    write\n  Doing");
    const point = await centreOf(card(page, "write").locator(":scope > .row > .bullet"));
    await touchPath(page, point, point, { holdMs: 600, steps: 0 });
    await expect(page.locator("#item-menu")).toBeVisible();
    await expect(page.locator("#item-menu-title")).toHaveText("write");
  });

  test("a quick tap on a card's bullet opens the card and puts the caret nowhere", async ({ page }) => {
    await openBoard(page, "  To do\n    write\n      outline\n      draft\n  Doing");
    const point = await centreOf(card(page, "write").locator(":scope > .row > .bullet"));
    await page.touchscreen.tap(point.x, point.y);
    await expect(page.locator("#title")).toHaveText("write");
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  });

  test("a first tap on a card's text marks the card and a second edits it with the caret at the tap", async ({ page }) => {
    await openBoard(page, "  To do\n    write the plan\n  Doing");
    const text = card(page, "write the plan").locator(":scope > .row > .text");
    const box = (await text.boundingBox())!;
    const atStart = { x: box.x + 1, y: box.y + box.height / 2 };
    await page.touchscreen.tap(atStart.x, atStart.y);
    await expect(card(page, "write the plan")).toHaveClass(/\bmarked\b/);
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await page.touchscreen.tap(atStart.x, atStart.y);
    await expect(text).toBeFocused();
    expect(await caret(page)).toEqual({ text: "write the plan", offset: 0 });
  });

  test("a tap on the gap between two columns adds no column", async ({ page }) => {
    await openBoard(page, "  To do\n    write\n  Doing\n  Done");
    const gap = await centreOf(page.locator("#board > .board-gap").nth(1));
    await page.touchscreen.tap(gap.x, gap.y);
    await page.waitForTimeout(300);
    await expect(page.locator("#board .board-column")).toHaveCount(3);
  });
});

test("on a desktop a click on a board card's text edits it at once", async ({ page }) => {
  await freshOutline(page, "Project | :view: board\n  To do\n    write\n  Doing");
  await row(page, "Project").locator(".bullet").click();
  const text = page.locator(".board-card > .row > .text", { hasText: "write" });
  await text.click();
  await expect(text).toBeFocused();
});

test.describe("code on a board", { tag: "@phone" }, () => {
  const longCommand = `\`\`\`sh; ${"npx playwright test --project=phone ".repeat(4)}; \`\`\``;
  const longDiagram = "```mermaid; graph LR; A[Write the test] --> B[See it fail] --> C[Fix the style] --> D[See it pass] --> E[Open the PR]; ```";
  const code = ".note.code";
  const drawing = ".drawn > .diagram";

  for (const { name, cards, codeOn, scroller } of [
    { name: "code in an open card", cards: `write\n      command | ${longCommand}`, codeOn: ".board-child", scroller: code },
    { name: "a card that is code", cards: `command | ${longCommand}`, codeOn: ".board-card", scroller: code },
    { name: "a drawn diagram in an open card", cards: `write\n      flow | ${longDiagram}`, codeOn: ".board-child", scroller: drawing },
    { name: "a card that is a drawn diagram", cards: `flow | ${longDiagram}`, codeOn: ".board-card", scroller: drawing },
  ]) {
    test(`${name} scrolls sideways under its title and leaves the column as wide as the others`, async ({ page }) => {
      await freshOutline(page, `Project | :view: board\n  To do\n    ${cards}\n  Doing\n    test`);
      await row(page, "Project").locator(".bullet").click();
      const [withCode, without] = [page.locator(".board-column").first(), page.locator(".board-column").last()];
      const node = withCode.locator(`${codeOn} > .row`);
      const box = node.locator(scroller);
      await expect(box).toBeVisible();
      expect((await withCode.boundingBox())!.width).toBe((await without.boundingBox())!.width);

      const [boxAt, titleAt, cardAt] = [(await box.boundingBox())!, (await node.locator(":scope > .text").boundingBox())!, (await withCode.locator(".board-card").boundingBox())!];
      expect(boxAt.x).toBeCloseTo(titleAt.x, 0);
      expect(boxAt.y).toBeGreaterThanOrEqual(titleAt.y + titleAt.height);
      expect(boxAt.x + boxAt.width).toBeLessThanOrEqual(cardAt.x + cardAt.width);

      expect(await box.evaluate((element) => (element.scrollBy(40, 0), element.scrollLeft))).toBe(40);
    });
  }
});

test.describe("Arrow Up back to the first card keeps the caret below the sticky headers", { tag: "@keys" }, () => {
  const titles = Array.from({ length: 40 }, (_, index) => `card ${index + 1}`);

  async function walkToTheLastAndBack(page: import("@playwright/test").Page, text: (title: string) => import("@playwright/test").Locator) {
    await text(titles[0]).click();
    for (const title of titles.slice(1)) {
      await page.keyboard.press("ArrowDown");
      await expect(text(title)).toBeFocused();
    }
    for (const title of titles.slice(0, -1).reverse()) {
      await page.keyboard.press("ArrowUp");
      await expect(text(title)).toBeFocused();
    }
  }

  async function bottomOf(header: import("@playwright/test").Locator) {
    const box = await header.boundingBox();
    return box!.y + box!.height;
  }

  async function topOf(text: import("@playwright/test").Locator) {
    return (await text.boundingBox())!.y;
  }

  test("on a board the first card's caret is below the top bar", async ({ page }) => {
    await freshOutline(page, `Project\n  To do\n${titles.map((title) => `    ${title}`).join("\n")}\n  Done`);
    await row(page, "Project").locator(".bullet").first().click();
    await page.keyboard.press("ControlOrMeta+j");
    await page.keyboard.press("b");
    await expect(page.locator("#board")).toBeVisible();
    const text = (title: string) => page.locator("#board .board-card > .row > .text", { hasText: new RegExp(`^${title}$`) });
    await walkToTheLastAndBack(page, text);
    expect(await topOf(text(titles[0]))).toBeGreaterThanOrEqual(await bottomOf(page.locator(".topbar")));
  });

  test("in the column view the first row's caret is below the column header", async ({ page }) => {
    await freshOutline(page, `Plan | :columns: effort\n${titles.map((title) => `  ${title} | :effort: 1h`).join("\n")}`);
    await row(page, "Plan").locator(".bullet").click();
    await expect(page.locator("#columns-head")).toBeVisible();
    await walkToTheLastAndBack(page, (title) => editor(page, title));
    expect(await topOf(editor(page, titles[0]))).toBeGreaterThanOrEqual(await bottomOf(page.locator("#columns-head")));
  });
});

test("on a touch screen Arrow Down keeps the caret above the toolbar", { tag: "@touch" }, async ({ page }) => {
  const titles = Array.from({ length: 40 }, (_, index) => `line ${index + 1}`);
  await freshOutline(page, titles.join("\n"));
  await tapToEdit(editor(page, titles[0]));
  await expect(page.locator("#toolbar")).toBeVisible();
  for (const title of titles.slice(1, 30)) {
    await page.keyboard.press("ArrowDown");
    await expect(editor(page, title)).toBeFocused();
  }
  const caret = (await editor(page, titles[29]).boundingBox())!;
  const toolbar = (await page.locator("#toolbar").boundingBox())!;
  expect(caret.y + caret.height).toBeLessThanOrEqual(toolbar.y);
});

test.describe("Tree code nodes", { tag: ["@keys", "@phone"] }, () => {
  const example = "Replace the single T3 model table and hard-coded brief";
  const lines = Array.from({ length: 12 }, (_, i) => `Line ${i + 1} ${"long ".repeat(24)}end`);

  async function openCode(page: import("@playwright/test").Page, title: string, children = "") {
    await freshOutline(page, `Plan | :view: tree\n  ${title} | \`\`\`markdown; ${lines.join("; ")}; \`\`\`${children}`);
    await row(page, "Plan").locator(".bullet").click();
    const node = page.locator("#tree.sideways .code-node > .row");
    await expect(node.locator(".note")).toHaveText(lines.join("\n"));
    await animationsEnded(page.locator("#tree"));
    return node;
  }

  function placement(node: import("@playwright/test").Locator) {
    return node.evaluate((row) => {
      const box = row.getBoundingClientRect();
      const add = row.querySelector(".prop-add")!.getBoundingClientRect();
      return { width: box.width, top: add.top - box.top, right: box.right - add.right };
    });
  }

  test("the folded summary sits below whole words", async ({ page, isMobile }) => {
    const node = await openCode(page, example);
    await node.locator(".toggle").click();
    const summary = node.locator(".fold-count");
    await expect(summary).toHaveText("markdown · 12 lines");
    const title = node.locator(".text");
    const box = (await title.boundingBox())!;
    expect((await summary.boundingBox())!.y).toBeGreaterThanOrEqual(box.y + box.height);
    if (!isMobile) {
      const split = await title.evaluate((el) => {
        const range = document.createRange();
        const words = [];
        for (const match of el.textContent!.matchAll(/\w+/g)) {
          range.setStart(el.firstChild!, match.index);
          range.setEnd(el.firstChild!, match.index + match[0].length);
          if (range.getClientRects().length > 1) words.push(match[0]);
        }
        return words;
      });
      expect(split).toEqual([]);
    }
  });

  for (const title of [example, "Short"]) {
    test(`scrolling and folding keep + beside the title: ${title}`, async ({ page }) => {
      const node = await openCode(page, title);
      const toggle = node.locator(".toggle");
      await toggle.click();
      if (await page.evaluate(() => matchMedia("(hover: hover)").matches)) {
        await node.hover();
        await expect(node.locator(".prop-add")).toBeVisible();
      }
      const folded = await placement(node);
      await toggle.click();
      const note = node.locator(".note");
      const language = (await node.locator(".code-language").boundingBox())!;
      expect((await note.boundingBox())!.y).toBeGreaterThanOrEqual(language.y + language.height);
      const wrap = node.locator(".code-wrap");
      for (const end of [false, true]) {
        const scroll = await wrap.evaluate((el, end) => {
          el.scrollLeft = end ? el.scrollWidth : 0;
          const box = el.getBoundingClientRect();
          const row = el.closest(".row")!.getBoundingClientRect();
          return { left: el.scrollLeft, max: el.scrollWidth - el.clientWidth, inset: Math.min(box.left - row.left, row.right - box.right, row.bottom - box.bottom) };
        }, end);
        expect(scroll.max).toBeGreaterThan(0);
        expect(scroll.left).toBe(end ? scroll.max : 0);
        expect(scroll.inset).toBeGreaterThan(0);
        expect(await placement(node)).toEqual(folded);
      }
      await note.click();
      await expect(note).toBeFocused();
      await expect(note).toHaveCSS("white-space", "pre-wrap");
      expect(await wrap.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      await expect(node.locator(".prop-add")).toBeVisible();
      await note.evaluate((el) => getSelection()!.collapse(el, 0));
      await page.keyboard.type("Edited ");
      await note.blur();
      expect(await note.textContent()).toBe("Edited " + lines.join("\n"));
      await expect(note).toHaveCSS("white-space", "pre");
      await toggle.click();
      await expect(note).toBeHidden();
      expect(await placement(node)).toEqual(folded);
    });
  }

  test("an empty title shares the first line until clicked", async ({ page }) => {
    const node = await openCode(page, "Temporary");
    const title = node.locator(".text");
    const initial = await placement(node);
    for (const folded of [true, false]) {
      await node.locator(".toggle").click();
      await title.fill("");
      await title.blur();
      const label = node.locator(folded ? ".fold-count" : ".code-language");
      await expect(label).toHaveText(folded ? "markdown · 12 lines" : "markdown");
      const first = (await title.boundingBox())!;
      expect((await label.boundingBox())!.y).toBeLessThan(first.y + first.height);
      expect(await placement(node)).toEqual(initial);
      await title.click({ position: { x: 4, y: 8 } });
      await expect(title).toBeFocused();
      await page.keyboard.type("Title");
      await expect(title).toHaveText("Title");
      await title.fill("");
      await title.blur();
      expect((await label.boundingBox())!.y).toBeLessThan((await title.boundingBox())!.y + first.height);
      expect(await placement(node)).toEqual(initial);
    }
    await node.locator(".code-language").click();
    await expect(page.locator("#palette input")).toHaveAttribute("placeholder", "Language…");
    await page.keyboard.type("a-very-long-language-name");
    await page.keyboard.press("Enter");
    await expect(node.locator(".code-language")).toHaveText("a-very-long-language-name");
    await title.click({ position: { x: 4, y: 8 } });
    await expect(title).toBeFocused();
  });

  test("the child count leaves the toggle clickable", async ({ page }) => {
    const node = await openCode(page, example, "\n    Child");
    await node.locator(".toggle").click();
    await expect(node.locator(".fold-count")).toHaveText("1");
    await expect(row(page, "Child")).toBeHidden();
    await node.locator(".toggle").click();
    await expect(row(page, "Child")).toBeVisible();
  });
});

test.describe("keys on Tree and Map pages", { tag: "@keys" }, () => {
  const plan = (view?: string) => `Plan${view ? ` | :view: ${view}` : ""}\n  Pro: one\n    a\n    b\n  Pro: two\n    c\n  Con: three\n    d\n      deep\n    e`;

  async function openPlan(page: import("@playwright/test").Page, view: string) {
    await freshOutline(page, plan(view));
    await page.locator(".row").filter({ hasText: "Plan" }).first().locator(".bullet").click();
    await expect(page.locator("#title")).toHaveText("Plan");
  }

  const backgroundOf = (rows: import("@playwright/test").Locator) => rows.first().evaluate((each) => getComputedStyle(each).backgroundColor);

  for (const view of ["tree", "map"]) {
    test(`after Ctrl-N the marked node of a ${view} page has another background than the rest`, async ({ page }) => {
      await openPlan(page, view);
      await expect(page.locator(`#tree.${view === "tree" ? "sideways" : "map"}`)).toBeVisible();
      await page.keyboard.press("Control+n");
      await expect(page.locator("#tree .item.marked")).toHaveCount(1);
      const unmarked = await backgroundOf(page.locator("#tree .item:not(.marked) > .row"));
      expect(await backgroundOf(page.locator("#tree .item.marked > .row"))).not.toBe(unmarked);
    });
  }

  test("Ctrl-N in a leaf of a Tree page on a Mac puts the caret in the node below", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, "platform", { get: () => "MacIntel" }));
    await openPlan(page, "tree");
    await clickEnd(page, "b");
    await page.keyboard.press("Control+n");
    expect((await caret(page)).text).toBe("c");
  });

  test("closing the ⋯ menu gives the keys back to the page", async ({ page }) => {
    await freshOutline(page, plan());
    await page.locator(".row").filter({ hasText: "Plan" }).first().locator(".bullet").click();
    await openMenu(page);
    await page.locator("#view-choice").getByRole("radio", { name: "Tree", exact: true }).click();
    await expect(page.locator("#tree.sideways")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+n");
    await expect(page.locator("#tree .item.marked")).toHaveCount(1);
    await expect(page.locator("#menu-button")).not.toBeFocused();
  });

  test("an item menu opened over the ⋯ menu keeps its focus", async ({ page }) => {
    await openPlan(page, "tree");
    await openMenu(page);
    await row(page, "b").locator(".bullet").click({ button: "right" });
    await expect(page.locator("#item-menu")).toBeVisible();
    await expect(page.locator("#menu")).toBeHidden();
    await expect(page.locator("#item-menu [data-item-action]").first()).toBeFocused();
    await expect(page.locator("#tree .item.marked")).toHaveCount(0);
  });
});

test.describe("a Read page", () => {
  const REPORT = `
Report | :view: read
  Paint
    Logbook:
      Primed the wall
  Findings
    Contrast
      Check the greys
  Budget`;

  async function openReport(page: Page) {
    await freshOutline(page, REPORT);
    await page.evaluate(() => (location.hash = "#/i0"));
    await expect(page.locator("#title")).toHaveText("Report");
    await expect(page.locator(".page.with-read")).toBeVisible();
    await animationsEnded(page.locator("#tree"));
  }

  const weightOf = (page: Page, title: string) => editor(page, title).evaluate((text) => getComputedStyle(text).fontWeight);
  const arrowOf = (page: Page, title: string) => row(page, title).locator(".toggle");
  const bulletOf = (page: Page, title: string) => row(page, title).locator(".bullet");

  test("shows an item with only a Logbook as a list item, and its Logbook too", { tag: "@phone" }, async ({ page }) => {
    await openReport(page);
    expect(await weightOf(page, "Paint")).toBe("400");
    expect(await weightOf(page, "Logbook:")).toBe("400");
  });

  test("folds a Logbook away with the arrow of its item", { tag: "@phone" }, async ({ page, isMobile }) => {
    await openReport(page);
    await expect(editor(page, "Logbook:")).toBeVisible();
    await choose(arrowOf(page, "Paint"), isMobile);
    await expect(editor(page, "Logbook:")).toHaveCount(0);
  });

  test("keeps a heading whose only item is completed and hidden, without an arrow", { tag: "@phone" }, async ({ page, isMobile }) => {
    await openReport(page);
    if (isMobile) await tapToEdit(editor(page, "Check the greys"));
    else await editor(page, "Check the greys").click();
    await page.keyboard.press("ControlOrMeta+Enter");
    await openMenu(page);
    await page.locator('[data-action="toggle-completed"]').click();
    await page.keyboard.press("Escape");
    await expect(editor(page, "Check the greys")).toHaveCount(0);
    expect(await weightOf(page, "Contrast")).toBe("650");
    await expect(arrowOf(page, "Contrast")).toBeHidden();
  });

  test("shows the bullet of the row under a mouse until a tap, and again once the mouse moves", { tag: "@touch" }, async ({ page }) => {
    await openReport(page);
    await editor(page, "Budget").hover();
    await expect(bulletOf(page, "Budget")).toBeVisible();
    await editor(page, "Contrast").tap();
    await expect(page.locator("#tree .bullet").filter({ visible: true })).toHaveCount(0);

    const { x, y } = (await editor(page, "Budget").boundingBox())!;
    await page.mouse.move(x + 4, y + 4);
    await expect(bulletOf(page, "Budget")).toBeVisible();
    await bulletOf(page, "Budget").click();
    await expect(page.locator("#title")).toHaveText("Budget");
  });

  test("opens the item menu level with the row when a finger holds the bullet a mouse left there", { tag: "@touch" }, async ({ page }) => {
    const wideEnoughForAMenuBesideTheRow = { width: 844, height: 1000 };
    await page.setViewportSize(wideEnoughForAMenuBesideTheRow);
    await openReport(page);
    await editor(page, "Budget").hover();
    const bullet = bulletOf(page, "Budget");
    await expect(bullet).toBeVisible();
    const finger = { pointerType: "touch", pointerId: 7, isPrimary: true, button: 0 };
    await bullet.dispatchEvent("pointerdown", finger);
    await page.waitForTimeout(600);
    await bullet.dispatchEvent("pointerup", finger);
    await expect(page.locator("#item-menu-title")).toHaveText("Budget");
    const [menu, held] = [await boxAfterAnimations(page.locator("#item-menu")), (await row(page, "Budget").boundingBox())!];
    expect(menu.y).toBeGreaterThanOrEqual(held.y);
    expect(menu.y).toBeLessThan(held.y + held.height);
  });

  test("puts away the bullet of the row under the mouse when that row is touched", async ({ page }) => {
    await openReport(page);
    await editor(page, "Budget").hover();
    await expect(bulletOf(page, "Budget")).toBeVisible();
    await editor(page, "Budget").dispatchEvent("pointerdown", { pointerType: "touch", pointerId: 7, isPrimary: true, button: 0 });
    await expect(bulletOf(page, "Budget")).toBeHidden();
  });
});
