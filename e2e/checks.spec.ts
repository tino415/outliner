import { Page, expect, test } from "@playwright/test";
import { clickEnd, editor, expectOutline, freshOutline, pasteText, row, openMenu } from "./helpers";

const toast = (page: Page) => page.locator("#toast");

const todoWithEffort = "TODO:\n  Checks:\n    effort: one of\n      low\n      medium\n      epic\n    estimate: integer\n  Fix it";

test("under a Checks: child the effort picker lists the listed values only", async ({ page }) => {
  await freshOutline(page, todoWithEffort);
  await clickEnd(page, "Fix it");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("p");
  await page.keyboard.type("effort");
  await page.keyboard.press("Enter");
  await expect(page.locator("#palette li")).toHaveText(["low", "medium", "epic"]);
  await page.keyboard.type("huge");
  await expect(page.locator("#palette li")).not.toContainText(["Set to huge", "low"]);
  await page.keyboard.press("Escape");
});

test("a value that breaks its check is refused with a toast naming the check", async ({ page }) => {
  await freshOutline(page, todoWithEffort);
  await clickEnd(page, "Fix it");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("p");
  await page.keyboard.type("estimate");
  await page.keyboard.press("Enter");
  await page.keyboard.type("3h");
  await page.keyboard.press("Enter");
  await expect(toast(page)).toContainText('estimate must be an integer (checked under "TODO:")');
  await expect(row(page, "Fix it").locator(".prop-chip")).toHaveCount(0);
});

test("a :key: note line with a refused value stays in the note, with a toast", async ({ page }) => {
  await freshOutline(page, todoWithEffort);
  await clickEnd(page, "Fix it");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type(":estimate: 3h");
  await page.keyboard.press("Escape");
  await expect(toast(page)).toContainText("estimate must be an integer");
  await expect(row(page, "Fix it").locator(".note")).toHaveText(":estimate: 3h");
  await expect(row(page, "Fix it").locator(".prop-chip")).toHaveCount(0);
});

test("a value that already breaks its check shows as a red chip", async ({ page }) => {
  await freshOutline(page, "TODO:\n  Checks:\n    estimate: integer\nOld | :estimate: 3h; :other: x");
  await clickEnd(page, "Old");
  await page.keyboard.press("Tab");
  await expect(row(page, "Old").locator(".prop-chip.bad")).toHaveText("estimate 3h");
  await expect(row(page, "Old").locator(".prop-chip.bad")).toHaveAttribute("title", /must be an integer/);
  await expect(row(page, "Old").locator(".prop-chip:not(.bad)")).toHaveText("other x");
});

test("a note line after :key: offers the values of its enum", async ({ page }) => {
  await freshOutline(page, todoWithEffort);
  await clickEnd(page, "Fix it");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type(":effort: ");
  await expect(page.locator(".completion li")).toHaveText(["low", "medium", "epic"]);
});

test.describe("writing a check", () => {
  test("typing a type offers it, and a keystroke that starts none is refused", async ({ page }) => {
    await freshOutline(page, "TODO:\n  Checks:\n    estimate: \n  Fix it | :estimate: 2");
    await clickEnd(page, "estimate:");
    await page.keyboard.type(" in");
    await expect(page.locator(".completion li")).toHaveText(["integer"]);
    await page.keyboard.type("t");
    await page.keyboard.type("x");
    await expect(editor(page, "estimate: int")).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(editor(page, "estimate: integer")).toBeVisible();
  });

  test("a pasted unknown type shows red and checks nothing", async ({ page }) => {
    await freshOutline(page, "TODO:\n  Checks:\n    estimat: integr\n  Fix it | :estimat: 3h");
    await expect(row(page, "estimat: integr").locator(".text")).toHaveAttribute("title", /Unknown type/);
    await expect(row(page, "Fix it").locator(".prop-chip.bad")).toHaveCount(0);
  });

  test("a mistyped check says under its name what its tooltip says", async ({ page }) => {
    await freshOutline(page, "TODO:\n  Checks:\n    estimat: integr\n  Fix it | :estimat: 3h");
    await expect(row(page, "estimat: integr").locator(".text")).toHaveAttribute("title", /Unknown type/);
    const reason = await row(page, "estimat: integr").locator(".text").getAttribute("title");
    await expect(row(page, "estimat: integr").locator(".row-problem")).toHaveText(reason!);
  });

  test("a check put right by typing loses its reason once left", async ({ page }) => {
    await freshOutline(page, "TODO:\n  Checks:\n    estimat: integr\n  Fix it | :estimat: 3h");
    await clickEnd(page, "estimat: integr");
    for (let i = 0; i < "integr".length; i++) await page.keyboard.press("Backspace");
    await page.keyboard.type("integer");
    await clickEnd(page, "Fix it");
    await expect(row(page, "estimat: integer").locator(".row-problem")).toHaveCount(0);
    await expect(row(page, "estimat: integer").locator("xpath=..")).not.toHaveClass(/check-bad/);
  });

  test("the keys in use under the parent are offered before the colon", async ({ page }) => {
    await freshOutline(page, "TODO:\n  Checks:\n    e\n  Fix it | :effort: low");
    await clickEnd(page, "e");
    await page.keyboard.type("f");
    await expect(page.locator(".completion li")).toHaveText(["effort:"]);
  });

  test("the values used under one of are offered", async ({ page }) => {
    await freshOutline(page, "TODO:\n  Checks:\n    effort: one of\n      low\n      high\n      l\n  Fix it | :effort: low");
    await clickEnd(page, "l");
    await page.keyboard.type("o");
    await expect(page.locator(".completion li")).toHaveText(["low"]);
  });
});

test("a board whose item has a Checks: child shows no Checks: column, and its button zooms into it", async ({ page }) => {
  await freshOutline(page, "Project | :view: board\n  Checks:\n    effort: integer\n  To do\n    write");
  await page.locator(".row").filter({ hasText: "Project" }).first().locator(".bullet").click();
  await expect(page.locator("#board")).toBeVisible();
  await expect(page.locator("#board .board-column-head .text")).toHaveText(["To do"]);
  await page.locator("[data-board-checks]").click();
  await expect(page.locator("#title")).toHaveText("Checks:");
});

test("the board's Checks button makes the Checks: child when there is none", async ({ page }) => {
  await freshOutline(page, "Project | :view: board\n  To do");
  await page.locator(".row").filter({ hasText: "Project" }).first().locator(".bullet").click();
  await page.locator("[data-board-checks]").click();
  await expect(page.locator("#title")).toHaveText("Checks:");
  await page.goBack();
  await expect(page.locator("#board .board-column-head .text")).toHaveText(["To do"]);
});

test("Ctrl-K, checks, Enter makes a Checks: child and zooms into it", async ({ page }) => {
  await freshOutline(page, "Garden\n  Tomatoes");
  await row(page, "Garden").locator(".bullet").click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.locator("#palette input").fill("checks");
  await page.keyboard.press("Enter");
  await expect(page.locator("#title")).toHaveText("Checks:");
  await page.goBack();
  await expect(page.locator("#tree .text")).toHaveText(["Tomatoes", "Checks:"]);
});

test("Bookmarks with key: unique one of 1..9 refuses a second key 1, naming the first bookmark", async ({ page }) => {
  await freshOutline(page, "Garden\nShed");
  for (const name of ["Garden", "Shed"]) {
    await row(page, name).locator(".bullet").click();
    await openMenu(page);
    await page.locator('[data-action="bookmark-page"]').click();
    await page.goBack();
  }
  await page.goto("./#/bookmarks");
  await page.keyboard.press("ControlOrMeta+k");
  await page.locator("#palette input").fill("checks");
  await page.keyboard.press("Enter");
  await page.locator("#add-item").click();
  await page.keyboard.type("key: unique one of 1..9");
  await page.keyboard.press("Escape");
  await page.goBack();
  const bookmarks = page.locator("#tree .text").filter({ hasText: /^\[\[/ });
  for (const bookmark of [bookmarks.first(), bookmarks.last()]) {
    await bookmark.click();
    await page.keyboard.press("ControlOrMeta+j");
    await page.keyboard.press("p");
    await page.keyboard.type("key");
    await page.keyboard.press("Enter");
    await page.keyboard.type("1");
    await page.keyboard.press("Enter");
  }
  await expect(toast(page)).toContainText('key 1 is already on "[[id:');
});

test("under a page with children: link, pasted plain items are refused and pasted links are not", async ({ page, browserName }) => {
  test.skip(browserName === "firefox", "Firefox ignores clipboardData on a synthetic paste event");
  const list = "Reading list\n  Checks:\n    children: link\n  [[Garden]]\nGarden";
  await freshOutline(page, list);
  await clickEnd(page, "[[Garden]]");
  await pasteText(page, "- Garden\n- Shed");
  await expect(toast(page).locator("span")).toHaveText("Reading list takes only links, each one link to an item or one web address");
  await expectOutline(page, list);
  await pasteText(page, "- https://example.org\n- [[Shed]]");
  await expectOutline(page, "Reading list\n  Checks:\n    children: link\n  [[Garden]]\n  https://example.org\n  [[Shed]]\nGarden");
});

test("once its Checks: child is renamed and left, a page asks nothing of its children", async ({ page }) => {
  await freshOutline(page, "Reading list\n  Checks:\n    children: link\n  read this one later\nGarden");
  await expect(row(page, "read this one later").locator(".row-problem")).toHaveCount(1);
  await clickEnd(page, "Checks:");
  await page.keyboard.press("Backspace");
  await clickEnd(page, "Garden");
  await expect(page.locator(".row-problem")).toHaveCount(0);
});

test("under a board with children: link, leaving one card for another keeps the caret", async ({ page }) => {
  await freshOutline(page, "Tasks | :view: board\n  Doing\n    Checks:\n      children: link\n    one\n    two");
  await page.goto("./#/i0");
  const cards = page.locator("#board .text").filter({ hasText: /^(one|two)$/ });
  await cards.first().click();
  await cards.last().click();
  await expect(cards.last()).toBeFocused();
});

const TAKES_ONLY_LINKS = "Reading list takes only links, each one link to an item or one web address";

test("one plain line pasted into a link is refused, and a pasted address is not", async ({ page, browserName }) => {
  test.skip(browserName === "firefox", "Firefox ignores clipboardData on a synthetic paste event");
  const list = "Reading list\n  Checks:\n    children: link\n  [[Garden]]\nGarden";
  await freshOutline(page, list);
  await clickEnd(page, "[[Garden]]");
  expect(await pasteOneLine(page, " and the shed")).toBe("refused");
  await expect(toast(page).locator("span")).toHaveText(TAKES_ONLY_LINKS);
  await expectOutline(page, list);
  await page.keyboard.press("ControlOrMeta+a");
  expect(await pasteOneLine(page, "https://example.org")).toBe("left to the browser");
});

test("one plain line pasted into an empty row that takes a link is refused, and into a half-typed one is not", async ({ page, browserName }) => {
  test.skip(browserName === "firefox", "Firefox ignores clipboardData on a synthetic paste event");
  await freshOutline(page, "Reading list\n  Checks:\n    children: link\n  [[Garden]]\nGarden");
  await clickEnd(page, "[[Garden]]");
  await page.keyboard.press("Enter");
  expect(await pasteOneLine(page, "the shed")).toBe("refused");
  await expect(toast(page).locator("span")).toHaveText(TAKES_ONLY_LINKS);
  await page.keyboard.type("https:/");
  expect(await pasteOneLine(page, "/example.org")).toBe("left to the browser");
});

test("a pasted address with a tag is a link, as it is once typed", async ({ page, browserName }) => {
  test.skip(browserName === "firefox", "Firefox ignores clipboardData on a synthetic paste event");
  await freshOutline(page, "Reading list\n  Checks:\n    children: link\n  [[Garden]]\nGarden");
  await clickEnd(page, "[[Garden]]");
  expect(await pasteOneLine(page, " #read")).toBe("left to the browser");
  await page.keyboard.press("Enter");
  expect(await pasteOneLine(page, "https://example.org #read")).toBe("left to the browser");
});

test("the button right under a line that turns red takes the click that left the line", async ({ page }) => {
  await freshOutline(page, "Reading list\n  Checks:\n    children: link\n  [[Garden]]\nGarden");
  await page.goto("./#/i0");
  await clickEnd(page, "[[Garden]]");
  await page.keyboard.press("Enter");
  await page.keyboard.type("read this");
  await page.locator("#add-item").click();
  await expect(row(page, "read this").locator(".row-problem")).toHaveText(TAKES_ONLY_LINKS);
  await expect(page.locator("#tree > .item:last-child > .row > .body > .text")).toHaveText("");
  await expect(page.locator("#tree > .item:last-child > .row > .body > .text")).toBeFocused();
});

/** A synthetic paste types nothing, so what tells is whether the app stopped it. */
function pasteOneLine(page: Page, text: string): Promise<"refused" | "left to the browser"> {
  return page.evaluate((text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    const paste = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
    return document.activeElement!.dispatchEvent(paste) ? "left to the browser" : "refused";
  }, text);
}

test("a mirror among links says under its name why it is red", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, "Reading list\n  Checks:\n    children: link\n  shown | :mirror: i4\nGarden\n  Tomatoes");
  const mirror = page.locator("#tree .item.mirror");
  await expect(mirror).toHaveClass(/check-bad/);
  await expect(mirror.locator(".row-problem")).toHaveText(TAKES_ONLY_LINKS);
  const [name, reason, child] = await Promise.all([".mirror-text", ".row-problem", ".mirror-children"].map((part) => mirror.locator(part).boundingBox()));
  expect(reason!.y).toBeGreaterThanOrEqual(name!.y + name!.height);
  expect(child!.y).toBeGreaterThanOrEqual(reason!.y + reason!.height);
});

test.describe("a board whose cards are links", () => {
  const DOING_TAKES_ONLY_LINKS = "Doing takes only links, each one link to an item or one web address";
  const card = (page: Page, title: string) => page.locator("#board .board-card").filter({ has: page.locator(".text", { hasText: title }) });

  test("shows a wrong card red, with the reason under its name", { tag: "@phone" }, async ({ page }) => {
    await freshOutline(page, "Tasks | :view: board\n  Doing\n    Checks:\n      children: link\n    read this\n    [[Garden]]\nGarden");
    await page.goto("./#/i0");
    await expect(card(page, "read this")).toHaveClass(/check-bad/);
    await expect(card(page, "read this").locator(".row-problem")).toHaveText(DOING_TAKES_ONLY_LINKS);
    await expect(card(page, "Garden")).not.toHaveClass(/check-bad/);
    await expect(page.locator("#board .row-problem")).toHaveCount(1);
  });

  test("shows a typed card red once it is left for another, which keeps the caret, and right again as a link", async ({ page }) => {
    await freshOutline(page, "Tasks | :view: board\n  Doing\n    Checks:\n      children: link\n    https://example.org\n    two");
    await page.goto("./#/i0");
    const typed = page.locator("#board .board-card").first();
    const other = page.locator("#board .board-card").last();
    await typed.locator(".text").focus();
    await page.keyboard.press("Home");
    await page.keyboard.type("see ");
    await expect(typed.locator(".row-problem")).toHaveCount(0);
    await other.locator(".text").click();
    await expect(typed).toHaveClass(/check-bad/);
    await expect(typed.locator(".row-problem")).toHaveText(DOING_TAKES_ONLY_LINKS);
    await expect(other.locator(".text")).toBeFocused();

    await typed.locator(".text").focus();
    await page.keyboard.press("Home");
    for (let each = 0; each < "see ".length; each++) await page.keyboard.press("Delete");
    await other.locator(".text").click();
    await expect(typed).not.toHaveClass(/check-bad/);
    await expect(typed.locator(".row-problem")).toHaveCount(0);
  });

  test("a new card is added by the click that leaves a card turning red", async ({ page }) => {
    await freshOutline(page, "Tasks | :view: board\n  Doing\n    Checks:\n      children: link\n    https://example.org");
    await page.goto("./#/i0");
    const cards = page.locator("#board .board-card");
    await cards.first().locator(".text").focus();
    await page.keyboard.press("Home");
    await page.keyboard.type("see ");
    await page.getByRole("button", { name: "+ Add a card" }).click();
    await expect(cards).toHaveCount(2);
    await expect(cards.first().locator(".row-problem")).toHaveText(DOING_TAKES_ONLY_LINKS);
    await expect(cards.last().locator(".text")).toBeFocused();
  });

  test("names a renamed column in the reason of its cards", async ({ page }) => {
    await freshOutline(page, "Tasks | :view: board\n  Doing\n    Checks:\n      children: link\n    one\n    two");
    await page.goto("./#/i0");
    await page.locator("#board .board-column-head .text").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" now");
    await page.locator("#board .board-card .text").first().click();
    await expect(page.locator("#board .board-card .row-problem").last()).toHaveText("Doing now takes only links, each one link to an item or one web address");
  });

  test("shows a wrong column and a wrong row on a card red too", async ({ page }) => {
    await freshOutline(page, "Tasks | :view: board\n  Checks:\n    children: link\n  Doing\n    Cards\n      Checks:\n        children: link\n      read this\n");
    await page.goto("./#/i0");
    await expect(page.locator("#board .board-column > .row > .row-problem")).toHaveText("Tasks takes only links, each one link to an item or one web address");
    await expect(page.locator("#board .board-child.check-bad > .row > .row-problem")).toHaveText("Cards takes only links, each one link to an item or one web address");
  });
});

test("under Checks: children is offered as a key, and link as its shape", async ({ page }) => {
  await freshOutline(page, "Reading list\n  Checks:");
  await clickEnd(page, "Checks:");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type("chi");
  await expect(page.locator(".completion li")).toHaveText(["children:"]);
  await page.keyboard.press("Enter");
  await expect(page.locator(".completion li")).toHaveText(["link"]);
  await page.keyboard.press("Enter");
  await expect(row(page, "children: link")).toBeVisible();
});
