import { Page, expect, test } from "@playwright/test";
import { caret, clickEnd, editor, expectOutline, freshOutline, row } from "./helpers";

async function onAMac(page: Page) {
  await page.addInitScript(() => Object.defineProperty(navigator, "platform", { get: () => "MacIntel" }));
}

test.describe("Emacs keys on a Mac", { tag: "@phone" }, () => {
  test.beforeEach(async ({ page }) => onAMac(page));

  test("Ctrl-A and Ctrl-E go to the start and end of the item", async ({ page }) => {
    await freshOutline(page, "hello world\nnext");
    await clickEnd(page, "hello world");
    await page.keyboard.press("Control+a");
    await page.keyboard.type(">");
    await page.keyboard.press("Control+e");
    await page.keyboard.type("<");
    await expectOutline(page, ">hello world<\nnext");
  });

  test("Ctrl-F and Ctrl-B move a character, and past the end into the next item", async ({ page }) => {
    await freshOutline(page, "ab\ncd");
    await clickEnd(page, "ab");
    await page.keyboard.press("Control+b");
    await page.keyboard.type("1");
    await page.keyboard.press("Control+f");
    await page.keyboard.press("Control+f");
    await page.keyboard.type("2");
    expect(await caret(page)).toEqual({ text: "2cd", offset: 1 });
  });

  test("⌘F still searches and ⌘B still makes bold", async ({ page }) => {
    await freshOutline(page, "word");
    await clickEnd(page, "word");
    await page.keyboard.press("Shift+Home");
    await page.keyboard.press("Meta+b");
    await expectOutline(page, "**word**");
    await page.keyboard.press("Meta+f");
    await expect(page.locator("#search")).toBeFocused();
  });
});

test.describe("Ctrl keys elsewhere", { tag: "@phone" }, () => {
  test("Ctrl-F searches and Ctrl-E formats code, as before", async ({ page }) => {
    await freshOutline(page, "word");
    await clickEnd(page, "word");
    await page.keyboard.press("Shift+Home");
    await page.keyboard.press("Control+e");
    await expectOutline(page, "`word`");
    await page.keyboard.press("Control+f");
    await expect(page.locator("#search")).toBeFocused();
  });

  test("the shortcut list leaves out Ctrl keys that belong to something else here", async ({ page }) => {
    await freshOutline(page, "a");
    await page.keyboard.press("?");
    await expect(page.locator("#help")).toContainText("Next item");
    await expect(page.locator("#help-grid .help-label").filter({ hasText: /^End of the item$/ }).locator("+ .help-keys")).toHaveText("none");
  });
});

test("Ctrl-. folds and unfolds the item", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, "parent\n  child\nother");
  await clickEnd(page, "parent");
  await page.keyboard.press("Control+.");
  await expectOutline(page, "parent\nother");
  await page.keyboard.press("Control+.");
  await expectOutline(page, "parent\n  child\nother");
  expect((await caret(page)).text).toBe("parent");
});

test("Ctrl-Shift-. collapses everything inside the item, and expands it all once nothing inside is open", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, "parent\n  child\n    grandchild\n  leaf\nother");
  await clickEnd(page, "parent");
  await page.keyboard.press("Control+Shift+Period");
  await expectOutline(page, "parent\nother");
  await page.keyboard.press("Control+.");
  await expectOutline(page, "parent\n  child\n  leaf\nother");
  await page.keyboard.press("Control+Shift+Period");
  await expectOutline(page, "parent\n  child\n    grandchild\n  leaf\nother");
  await page.keyboard.press("Control+Shift+Period");
  await expectOutline(page, "parent\nother");
  expect((await caret(page)).text).toBe("parent");
});

test("the palette and the item menu collapse and expand everything inside, where there is more than one level", { tag: "@phone" }, async ({ page, isMobile }) => {
  await freshOutline(page, "parent\n  child\n    grandchild\nother\n  only child");
  await clickEnd(page, "parent");
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type(">collapse everything");
  await expect(page.locator("#palette li").first()).toContainText("Collapse / expand everything inside");
  await page.locator("#palette li").filter({ hasText: /^Collapse everything inside/ }).click();
  await expectOutline(page, "parent\nother\n  only child");

  await row(page, "parent").locator(".bullet").click({ button: "right" });
  if (isMobile) await page.getByRole("button", { name: "More actions" }).tap();
  await page.locator("#item-menu").getByRole("button", { name: "Expand everything inside" }).click();
  await expectOutline(page, "parent\n  child\n    grandchild\nother\n  only child");

  await row(page, "other").locator(".bullet").click({ button: "right" });
  await expect(page.locator("#item-menu").getByRole("button", { name: "Collapse", exact: true })).toBeVisible();
  if (isMobile) await page.getByRole("button", { name: "More actions" }).tap();
  await expect(page.locator("#item-menu").getByRole("button", { name: "Collapse everything inside" })).toBeHidden();
  await expect(page.locator("#item-menu").getByRole("button", { name: "Expand everything inside" })).toBeHidden();
});

test("Ctrl-U goes up to the parent item, from a note to its own item, and from the top to the page title", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, "parent\n  child | a note");
  await row(page, "child").locator(".note").click();
  await page.keyboard.press("Control+u");
  expect((await caret(page)).text).toBe("child");
  await page.keyboard.press("Control+u");
  expect((await caret(page)).text).toBe("parent");
  await page.keyboard.press("Control+u");
  await expect(page.locator("#title")).toBeFocused();
});

test("⌥→ no longer zooms in, it moves by word on a Mac", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, "projects\n  garden");
  await clickEnd(page, "projects");
  await page.keyboard.press("Alt+ArrowRight");
  await expect(page.locator("#title")).toHaveText("Test");
});

test.describe("Ctrl-K", { tag: "@phone" }, () => {
  test("runs a command on the item being edited and shows its shortcut", async ({ page }) => {
    await freshOutline(page, "a\nb");
    await clickEnd(page, "b");
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type(">indent");
    const option = page.locator("#palette li.active");
    await expect(option).toContainText("Indent");
    await expect(option.locator(".palette-shortcut")).toContainText("Tab");
    await page.keyboard.press("Enter");
    await expectOutline(page, "a\n  b");
    expect((await caret(page)).text).toBe("b");
  });

  test("pasting an item's id puts that item first and Enter zooms there", async ({ page }) => {
    await freshOutline(page, "Collapse the garden\n  tomatoes\nother");
    const id = await row(page, "tomatoes").locator(".text").getAttribute("data-id");
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type(`https://example.test/#/${id}`);
    await expect(page.locator("#palette li").first()).toContainText("tomatoes");
    await page.keyboard.press("Enter");
    await expect(page.locator("#title")).toHaveText("tomatoes");
  });

  test("lists menu commands after the items, so Enter still jumps", async ({ page }) => {
    await freshOutline(page, "Collapse the garden\n  x");
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type("collapse");
    await expect(page.locator("#palette li").first()).toContainText("Collapse the garden");
    await expect(page.locator("#palette li").last()).toContainText("Collapse all");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await expectOutline(page, "Collapse the garden");
  });

  test("Ctrl-N and Ctrl-P choose", async ({ page }) => {
    await freshOutline(page, "apple one\napple two\napple three");
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type("apple");
    await page.keyboard.press("Control+n");
    await page.keyboard.press("Control+n");
    await page.keyboard.press("Control+p");
    await page.keyboard.press("Enter");
    await expect(page.locator("#title")).toHaveText("apple two");
  });
});

test("Ctrl-J C toggles columns from the palette too", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, "a");
  await editor(page, "a").click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type(">columns");
  await expect(page.locator("#palette li.active .palette-shortcut")).not.toBeEmpty();
  await page.keyboard.press("Enter");
  await expect(row(page, "a")).toBeVisible();
  await expect(page.locator("#columns-head")).toBeVisible();
});

test("Alt-Shift with a letter is left to typing: the app takes none of them", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, "item");
  await clickEnd(page, "item");
  const taken = await page.evaluate(() =>
    [..."abcdefghijklmnopqrstuvwxyz"].filter((letter) => {
      const event = new KeyboardEvent("keydown", { key: letter.toUpperCase(), code: `Key${letter.toUpperCase()}`, altKey: true, shiftKey: true, bubbles: true, cancelable: true });
      return !document.activeElement!.dispatchEvent(event);
    }),
  );
  expect(taken).toEqual([]);
});

test.describe("navigating with a mark and no caret", { tag: "@keys" }, () => {
  const marked = (page: Page) => page.locator(".item.marked > .row .text[data-id]");
  const nothingHasFocus = (page: Page) => page.evaluate(() => document.activeElement === document.body);

  test("a fresh page marks its first item with no click and no caret", async ({ page }) => {
    await freshOutline(page, "one\ntwo\nthree");
    await expect(marked(page)).toHaveText("one");
    expect(await nothingHasFocus(page)).toBe(true);
  });

  test("↓ ↓ moves the mark to the third item and a letter changes nothing", async ({ page }) => {
    await freshOutline(page, "one\ntwo\nthree");
    await expect(marked(page)).toHaveText("one");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("x");
    await expect(marked(page)).toHaveText("three");
    await expectOutline(page, "one\ntwo\nthree");
  });

  test("Enter edits the marked item at its end and Escape marks it again", async ({ page }) => {
    await freshOutline(page, "one\ntwo");
    await expect(marked(page)).toHaveText("one");
    await page.keyboard.press("Enter");
    await page.keyboard.press("x");
    await page.keyboard.press("Escape");
    await expect(marked(page)).toHaveText("onex");
    expect(await nothingHasFocus(page)).toBe(true);
  });

  test("→ on a folded item unfolds it and a second → marks its first child", async ({ page }) => {
    await freshOutline(page, "parent\n  child\nnext");
    await expect(marked(page)).toHaveText("parent");
    await page.keyboard.press("Control+Period");
    await expectOutline(page, "parent\nnext");
    await page.keyboard.press("ArrowRight");
    await expectOutline(page, "parent\n  child\nnext");
    await expect(marked(page)).toHaveText("parent");
    await page.keyboard.press("ArrowRight");
    await expect(marked(page)).toHaveText("child");
  });

  test("← on a child marks its parent and a second ← folds the parent", async ({ page }) => {
    await freshOutline(page, "parent\n  child\nnext");
    await expect(marked(page)).toHaveText("parent");
    await page.keyboard.press("ArrowDown");
    await expect(marked(page)).toHaveText("child");
    await page.keyboard.press("ArrowLeft");
    await expect(marked(page)).toHaveText("parent");
    await page.keyboard.press("ArrowLeft");
    await expectOutline(page, "parent\nnext");
    await expect(marked(page)).toHaveText("parent");
  });

  test("Backspace on a marked item changes nothing, and Mod-Enter completes it and keeps the mark", async ({ page }) => {
    await freshOutline(page, "one\ntwo");
    await expect(marked(page)).toHaveText("one");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Delete");
    await expectOutline(page, "one\ntwo");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expectOutline(page, "one [x]\ntwo");
    await expect(marked(page)).toHaveText("one");
  });

  test("with completed items hidden, Mod-Enter on a marked item marks the next row", async ({ page }) => {
    await freshOutline(page, "one\ntwo\nthree");
    await expect(marked(page)).toHaveText("one");
    await page.keyboard.press("ControlOrMeta+o");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expectOutline(page, "one\nthree");
    await expect(marked(page)).toHaveText("three");
    await expect(page.locator("#toast")).toContainText("Completed and hidden");
  });

  test("one item selected with Mod-A is a selection, not a mark, and Backspace deletes it", async ({ page }) => {
    await freshOutline(page, "page\n  only");
    await row(page, "page").locator(".bullet").click();
    await expect(page.locator("#title")).toHaveText("page");
    await clickEnd(page, "only");
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("ControlOrMeta+a");
    await expect(page.locator(".item.selected")).toHaveCount(1);
    await page.keyboard.press("Backspace");
    await expect(editor(page, "only")).toHaveCount(0);
  });

  test("a click into an item's text puts the caret there and marks nothing", async ({ page }) => {
    await freshOutline(page, "one\ntwo");
    await expect(marked(page)).toHaveText("one");
    await editor(page, "two").click();
    await expect(editor(page, "two")).toBeFocused();
    await expect(page.locator(".item.marked")).toHaveCount(0);
  });

  test("Tab on a marked item with open children marks its first child and moves nothing", async ({ page }) => {
    await freshOutline(page, "parent\n  child\nnext");
    await expect(marked(page)).toHaveText("parent");
    await page.keyboard.press("Tab");
    await expect(marked(page)).toHaveText("child");
    await expectOutline(page, "parent\n  child\nnext");
  });

  test("Mod-J T adds a new tag to the marked item, which stays marked with no caret", async ({ page }) => {
    await freshOutline(page, "one\ntwo");
    await expect(marked(page)).toHaveText("one");
    await page.keyboard.press("ControlOrMeta+j");
    await page.keyboard.press("t");
    await expect(page.locator("#palette input")).toHaveAttribute("placeholder", "Add or remove a tag…");
    await page.keyboard.type("urgent");
    await page.keyboard.press("Enter");
    await expect(row(page, "one #urgent")).toBeVisible();
    await expect(editor(page, "one")).toHaveText("one");
    await expect(marked(page)).toHaveText("one");
    expect(await nothingHasFocus(page)).toBe(true);
  });

  test("Mod-J T removes a tag the marked item has, narrowed by typing, and Ctrl-Z brings it back", async ({ page }) => {
    await freshOutline(page, "one | :tags: urgent home\ntwo");
    await expect(marked(page)).toHaveText("one");
    await page.keyboard.press("ControlOrMeta+j");
    await page.keyboard.press("t");
    await expect(page.locator("#palette li")).toHaveText(["Remove #urgent", "Remove #home"]);
    await page.keyboard.type("urgent");
    await expect(page.locator("#palette li")).toHaveText(["Remove #urgent"]);
    await page.keyboard.press("Enter");
    await expect(row(page, "one").locator(".tag-chip")).toHaveText(["#home"]);
    await expect(marked(page)).toHaveText("one");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(row(page, "one").locator(".tag-chip")).toHaveText(["#urgent", "#home"]);
  });

  test("Mod-J T then Escape adds no tag and keeps the mark", async ({ page }) => {
    await freshOutline(page, "one\ntwo");
    await expect(marked(page)).toHaveText("one");
    await page.keyboard.press("ControlOrMeta+j");
    await page.keyboard.press("t");
    await expect(page.locator("#palette")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#palette")).toBeHidden();
    await expect(row(page, "one").locator(".tag-chip")).toHaveCount(0);
    await expect(marked(page)).toHaveText("one");
  });
});

test.describe("the palette on a mark and on several selected items", { tag: "@keys" }, () => {
  const selectFirstThree = async (page: Page) => {
    await freshOutline(page, "a\nb\nc\nd");
    await clickEnd(page, "a");
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+ArrowDown");
    await expect(page.locator(".item.selected")).toHaveCount(3);
  };

  test("Mod-Shift-K keeps three selected items behind it and completes all three", async ({ page }) => {
    await selectFirstThree(page);
    await page.keyboard.press("ControlOrMeta+Shift+k");
    await page.keyboard.type("uncomplete");
    await expect(page.locator(".item.selected")).toHaveCount(3);
    await expect(page.locator("#palette li.active .palette-path")).toHaveText("3 selected items");
    await page.keyboard.press("Enter");
    await expectOutline(page, "a [x]\nb [x]\nc [x]\nd");
    await expect(page.locator(".item.selected")).toHaveCount(3);
  });

  test("Mod-K then Escape leaves three items selected, and Mod-Enter completes them", async ({ page }) => {
    await selectFirstThree(page);
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.locator("#palette")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#palette")).toBeHidden();
    await expect(page.locator(".item.selected")).toHaveCount(3);
    await page.keyboard.press("ControlOrMeta+Enter");
    await expectOutline(page, "a [x]\nb [x]\nc [x]\nd");
  });

  test("Complete / uncomplete from the palette completes the marked item, which stays marked", async ({ page }) => {
    await freshOutline(page, "one\ntwo");
    const marked = page.locator(".item.marked > .row .text[data-id]");
    await expect(marked).toHaveText("one");
    await page.keyboard.press("ControlOrMeta+Shift+k");
    await page.keyboard.type("uncomplete");
    await page.keyboard.press("Enter");
    await expectOutline(page, "one [x]\ntwo");
    await expect(marked).toHaveText("one");
  });
});

test("New first child from the palette on a marked item starts editing the new child", { tag: "@keys" }, async ({ page }) => {
  await freshOutline(page, "one\ntwo");
  await expect(page.locator(".item.marked")).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+Shift+k");
  await page.keyboard.type("first child");
  await page.keyboard.press("Enter");
  await page.keyboard.type("x");
  await expectOutline(page, "one\n  x\ntwo");
  await expect(page.locator(".item.marked")).toHaveCount(0);
});

test("a click on Complete / uncomplete in the palette completes the three selected items", { tag: "@keys" }, async ({ page }) => {
  await freshOutline(page, "a\nb\nc\nd");
  await clickEnd(page, "a");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("ControlOrMeta+Shift+k");
  await page.keyboard.type("uncomplete");
  await page.locator("#palette li.active").click();
  await expectOutline(page, "a [x]\nb [x]\nc [x]\nd");
  await expect(page.locator(".item.selected")).toHaveCount(3);
});

test.describe("selecting from an anchor with Ctrl-Space and picking with Ctrl-M", { tag: "@keys" }, () => {
  const FIVE = "Apples\nBread\nCoffee\nDates\nEggs";
  const texts = (page: Page, look: string) => page.locator(`.item.${look} > .row .text[data-id]`);
  const item = (page: Page, text: string) => row(page, text).locator("..");

  test.beforeEach(async ({ page }) => onAMac(page));

  const markBread = async (page: Page, outline = FIVE) => {
    await freshOutline(page, outline);
    await expect(texts(page, "marked")).toHaveText("Apples");
    await page.keyboard.press("ArrowDown");
    await expect(texts(page, "marked")).toHaveText("Bread");
  };

  test("Ctrl-Space sets the anchor, Ctrl-N and Ctrl-P carry the far end, and a command leaves the range selected", async ({ page }) => {
    await markBread(page);
    await page.keyboard.press("Control+Space");
    await expect(texts(page, "selected")).toHaveText(["Bread"]);
    await expect(texts(page, "head")).toHaveText("Bread");
    await page.keyboard.press("Control+n");
    await page.keyboard.press("Control+n");
    await expect(texts(page, "selected")).toHaveText(["Bread", "Coffee", "Dates"]);
    await expect(texts(page, "head")).toHaveText("Dates");
    await page.keyboard.press("Control+p");
    await expect(texts(page, "selected")).toHaveText(["Bread", "Coffee"]);
    await page.keyboard.press("Meta+Enter");
    await expectOutline(page, "Apples\nBread [x]\nCoffee [x]\nDates\nEggs");
    await expect(texts(page, "selected")).toHaveCount(2);
    await page.keyboard.press("Escape");
    await expect(texts(page, "selected")).toHaveCount(0);
    await expect(texts(page, "marked")).toHaveText("Coffee");
  });

  test("Ctrl-Space again, or Ctrl-G, drops the anchor and leaves the mark", async ({ page }) => {
    await markBread(page);
    await page.keyboard.press("Control+Space");
    await expect(texts(page, "selected")).toHaveText(["Bread"]);
    await page.keyboard.press("Control+Space");
    await expect(texts(page, "marked")).toHaveText("Bread");
    await expect(texts(page, "selected")).toHaveCount(0);
    await page.keyboard.press("Control+Space");
    await expect(texts(page, "selected")).toHaveText(["Bread"]);
    await page.keyboard.press("Control+g");
    await expect(texts(page, "marked")).toHaveText("Bread");
    await expect(texts(page, "selected")).toHaveCount(0);
  });

  test("Ctrl-Space with a caret in an item leaves the text and sets the anchor there", async ({ page }) => {
    await freshOutline(page, FIVE);
    await clickEnd(page, "Bread");
    await page.keyboard.press("Control+Space");
    expect(await page.evaluate(() => document.activeElement?.closest("[contenteditable]") ?? null)).toBeNull();
    await expect(texts(page, "selected")).toHaveText(["Bread"]);
    await page.keyboard.press("Control+n");
    await expect(texts(page, "selected")).toHaveText(["Bread", "Coffee"]);
  });

  test("Ctrl-M picks the marked item and steps on, and a command acts on the picked items only", async ({ page }) => {
    await markBread(page);
    await page.keyboard.press("Control+m");
    await expect(texts(page, "selected")).toHaveText(["Bread"]);
    await expect(texts(page, "head")).toHaveText("Coffee");
    await expect(item(page, "Coffee")).not.toHaveClass(/\bselected\b/);
    await page.keyboard.press("Control+n");
    await page.keyboard.press("Control+m");
    await expect(texts(page, "selected")).toHaveText(["Bread", "Dates"]);
    await expect(texts(page, "head")).toHaveText("Eggs");
    await page.keyboard.press("Meta+Enter");
    await expectOutline(page, "Apples\nBread [x]\nCoffee\nDates [x]\nEggs");
    await page.keyboard.press("Escape");
    await expect(texts(page, "selected")).toHaveCount(0);
    await expect(texts(page, "marked")).toHaveText("Eggs");
  });

  test("Ctrl-M on a picked item unpicks it", async ({ page }) => {
    await markBread(page);
    await page.keyboard.press("Control+m");
    await page.keyboard.press("Control+p");
    await expect(texts(page, "head")).toHaveText("Bread");
    await page.keyboard.press("Control+m");
    await expect(texts(page, "selected")).toHaveCount(0);
    await expect(texts(page, "marked")).toHaveText("Coffee");
  });

  test("Ctrl-M with an anchor set picks the range, and Ctrl-N then moves the ring alone", async ({ page }) => {
    await markBread(page);
    await page.keyboard.press("Control+Space");
    await page.keyboard.press("Control+n");
    await page.keyboard.press("Control+m");
    await expect(texts(page, "selected")).toHaveText(["Bread", "Coffee"]);
    await page.keyboard.press("Control+n");
    await expect(texts(page, "selected")).toHaveText(["Bread", "Coffee"]);
    await expect(texts(page, "head")).toHaveText("Dates");
  });

  test("Shift-click after picking keeps the picked items beside the range", async ({ page }) => {
    await markBread(page);
    await page.keyboard.press("Control+m");
    await page.keyboard.press("Control+n");
    await row(page, "Eggs").click({ modifiers: ["Shift"] });
    await expect(texts(page, "selected")).toHaveText(["Bread", "Dates", "Eggs"]);
  });

  test("hiding the marked row while items are picked puts the ring on the last picked item", async ({ page }) => {
    await markBread(page, "Apples\nBread\nCoffee\nDates");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Meta+Enter");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Control+m");
    await expect(texts(page, "head")).toHaveText("Coffee");
    await page.keyboard.press("Meta+o");
    await expectOutline(page, "Apples\nBread\nDates");
    await expect(texts(page, "head")).toHaveText("Bread");
    await expect(texts(page, "selected")).toHaveText(["Bread"]);
  });

  test("Ctrl-F with an anchor set on a folded parent leaves it folded", async ({ page }) => {
    await freshOutline(page, "Apples\nBread\n  Crumbs\nCoffee");
    await page.keyboard.press("ArrowDown");
    await expect(texts(page, "marked")).toHaveText("Bread");
    await page.keyboard.press("Control+Period");
    await expectOutline(page, "Apples\nBread\nCoffee");
    await page.keyboard.press("Control+Space");
    await page.keyboard.press("Control+f");
    await expectOutline(page, "Apples\nBread\nCoffee");
    await expect(texts(page, "head")).toHaveText("Bread");
  });
});
