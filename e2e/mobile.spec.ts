import { Locator, Page, expect, test } from "@playwright/test";
import { caret, editor, expectOutline, freshOutline, row, shownCrumbs, tapToEdit, zoomIntoClothes, menuButton, boxAfterAnimations } from "./helpers";

async function virtualKey(page: import("@playwright/test").Page, inputType: string) {
  await page.evaluate((type) => {
    const event = new InputEvent("beforeinput", { inputType: type, bubbles: true, cancelable: true });
    if (document.activeElement!.dispatchEvent(event)) throw new Error(`${type} was not handled`);
  }, inputType);
}

test("the toolbar appears while editing and its buttons act on the item", { tag: "@touch" }, async ({ page }) => {
  await freshOutline(page, "a\nb\nc");
  await expect(page.locator("#toolbar")).toBeHidden();
  await tapToEdit(editor(page, "b"));
  await expect(page.locator("#toolbar")).toBeVisible();

  await page.getByRole("button", { name: "Indent" }).tap();
  await expectOutline(page, "a\n  b\nc");
  await page.getByRole("button", { name: "Outdent" }).tap();
  await page.getByRole("button", { name: "Move up" }).tap();
  await expectOutline(page, "b\na\nc");
  await page.getByRole("button", { name: "Complete" }).tap();
  await expectOutline(page, "b [x]\na\nc");
  await expect.poll(async () => (await caret(page)).text).toBe("b");

  await page.getByRole("button", { name: "Undo" }).tap();
  await expectOutline(page, "b\na\nc");
  await page.getByRole("button", { name: "Done editing" }).tap();
  await expect(page.getByRole("button", { name: "Done editing" })).toBeHidden();
  await expect(page.locator("#toolbar").getByRole("button", { name: "Item menu" })).toBeVisible();
});

test("the toolbar's Property button sets a property without typing a line", { tag: "@touch" }, async ({ page }) => {
  await freshOutline(page, "Oats | :kcal: 300 kcal\nSoup");
  await tapToEdit(editor(page, "Soup"));
  await page.getByRole("button", { name: "Property", exact: true }).tap();
  await page.locator("#palette li", { hasText: "kcal" }).tap();
  await page.locator("#palette li", { hasText: "300 kcal" }).tap();
  await expect(row(page, "Soup").locator(".prop-chip")).toHaveText("kcal 300 kcal");
});

test("typing !! on the phone picks a date, and a tap on its chip changes it", { tag: "@touch" }, async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 19, 12));
  await freshOutline(page, "Soup");
  await tapToEdit(editor(page, "Soup"));
  await page.keyboard.press("End");
  await page.keyboard.type(" !!");
  await page.locator("#palette li", { hasText: "Tue 20 Oct" }).tap();
  await expect.poll(async () => (await caret(page)).text).toBe("Soup 2026-10-20");
  await page.getByRole("button", { name: "Done editing" }).tap();
  await row(page, "Soup 2026-10-20").locator(".date").tap();
  await page.locator("#palette input").fill("fri");
  await page.locator("#palette li").first().tap();
  await expect(row(page, "Soup 2026-10-23").locator(".date")).toHaveAttribute("data-label", "Fri 23 Oct");
});

test("in a query view by date, the phone toolbar does not move items", { tag: "@touch" }, async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 19, 12));
  await freshOutline(page, "This week | :type: query; :query: date:<=+7d; :group: date\nHome\n  Pay rent 2026-10-15\n  Water plants 2026-10-21");
  await page.goto("./#/i0");
  await expect(page.locator("#listing .listed-section h2")).toHaveText(["Overdue", "Wed 21 Oct"]);
  await page.locator("#listing .listed-item .text", { hasText: "Water plants" }).tap({ position: { x: 4, y: 8 } });
  await page.getByRole("button", { name: "Indent" }).tap();
  await page.getByRole("button", { name: "Complete" }).tap();
  await expect(page.locator("#listing .listed-item.completed .text")).toHaveText("Water plants 2026-10-21");
  await page.goto("./#/i1");
  await expectOutline(page, "Pay rent 2026-10-15\nWater plants 2026-10-21 [x]");
});

test("the item being edited shows a button that adds a property through the Add menu", { tag: "@touch" }, async ({ page }) => {
  await freshOutline(page, "Oats | :kcal: 300 kcal\nSoup");
  await expect(row(page, "Soup").getByRole("button", { name: "Add…" })).toBeHidden();
  await tapToEdit(editor(page, "Soup"));
  await row(page, "Soup").getByRole("button", { name: "Add…" }).tap();
  await page.getByRole("button", { name: "Property…" }).tap();
  await page.locator("#palette li", { hasText: "kcal" }).tap();
  await page.locator("#palette li", { hasText: "300 kcal" }).tap();
  await expect(row(page, "Soup").locator(".prop-chip")).toHaveText("kcal 300 kcal");
});

test("Enter and Backspace from a virtual keyboard split and join items", { tag: "@touch" }, async ({ page }) => {
  await freshOutline(page, "hello world");
  await tapToEdit(editor(page, "hello world"));
  await page.evaluate(() => {
    const target = document.activeElement!;
    const range = document.createRange();
    range.setStart(target.firstChild!, 5);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  });
  await virtualKey(page, "insertParagraph");
  await expectOutline(page, "hello\n world");
  await virtualKey(page, "deleteContentBackward");
  await expectOutline(page, "hello world");
});

test("tapping a board's bullet opens the board, not the column that appears under the finger", { tag: "@touch" }, async ({ page }) => {
  await freshOutline(page, "first\nsecond\nProject\n  To do\n  Doing");
  await row(page, "Project").locator(".bullet").tap();
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("b");
  await expect(page.locator(".board-column")).toHaveCount(2);
  await page.goto("./#/");

  const bullet = (await row(page, "Project").locator(".bullet").boundingBox())!;
  const finger = { x: bullet.x + bullet.width / 2, y: bullet.y + bullet.height / 2 };
  await page.touchscreen.tap(finger.x, finger.y);
  await page.waitForTimeout(300);
  await expect(page.locator("#title")).toHaveText("Project");

  const columnLink = (await page.locator(".board-column-head .bullet").first().boundingBox())!;
  expect(finger.x).toBeGreaterThanOrEqual(columnLink.x);
  expect(finger.x).toBeLessThanOrEqual(columnLink.x + columnLink.width);
  expect(finger.y).toBeGreaterThanOrEqual(columnLink.y);
  expect(finger.y).toBeLessThanOrEqual(columnLink.y + columnLink.height);
});

test("a long press on a bullet opens the item menu instead of zooming", { tag: "@touch" }, async ({ page }) => {
  await freshOutline(page, "projects\n  garden\nother");
  const bullet = row(page, "projects").locator(".bullet");
  const box = (await bullet.boundingBox())!;
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, pointerType: "touch", pointerId: 7, isPrimary: true, button: 0 };
  await bullet.dispatchEvent("pointerdown", at);
  await page.waitForTimeout(600);
  await bullet.dispatchEvent("pointerup", at);
  await expect(page.locator("#item-menu")).toBeVisible();
  await expect(page.locator("#title")).toHaveText("Test");
  await page.locator('[data-item-action="complete"]').tap();
  await expect(row(page, "projects").locator("xpath=..")).toHaveClass(/completed/);
});

test("the item menu stays open after a real long press ends, and its actions leave the keyboard closed", { tag: "@touch" }, async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "real touch input is sent through the Chromium DevTools protocol");
  await freshOutline(page, "projects\nother");
  const box = (await row(page, "projects").locator(".bullet").boundingBox())!;
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await page.waitForTimeout(800);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(300);
  await expect(page.locator("#item-menu")).toBeVisible();
  await page.getByRole("button", { name: "More actions" }).tap();
  await page.locator('[data-item-action="delete"]').tap();
  await expectOutline(page, "other");
  await expect(page.locator("#toolbar")).toBeHidden();
});

async function swipe(page: Page, text: string, distance: number) {
  await swipeWithoutRest(page, text, distance);
  await page.waitForTimeout(250);
}

async function swipeWithoutRest(page: Page, text: string, distance: number, down = 0) {
  const box = (await editor(page, text).boundingBox())!;
  const y = box.y + box.height / 2;
  const x = distance > 0 ? box.x + 30 : box.x + box.width - 10;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let step = 1; step <= 8; step++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (distance * step) / 8, y: y + down }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

test.describe("swipes on rows", { tag: "@touch" }, () => {
  test.skip(({ browserName }) => browserName !== "chromium", "real touch input is sent through the Chromium DevTools protocol");

  test("swiping right completes an item and swiping right again reopens it", async ({ page }) => {
    await freshOutline(page, "task\nother");
    await swipe(page, "task", 120);
    await expectOutline(page, "task [x]\nother");
    await expect(page.locator("#toolbar")).toBeHidden();
    await swipe(page, "task", 120);
    await expectOutline(page, "task\nother");
  });

  test("swiping left opens the item menu on an item with children, short or long", async ({ page }) => {
    await freshOutline(page, "parent\n  child");
    for (const distance of [-120, -200]) {
      await swipe(page, "parent", distance);
      await expect(page.locator("#item-menu")).toBeVisible();
      await expect(page.locator("#item-menu-title")).toHaveText("parent");
      await expectOutline(page, "parent\n  child");
      await page.keyboard.press("Escape");
      await expect(page.locator("#item-menu")).toBeHidden();
    }
  });

  test("swiping left on an item without children opens its menu", async ({ page }) => {
    await freshOutline(page, "leaf");
    await swipe(page, "leaf", -120);
    await expect(page.locator("#item-menu")).toBeVisible();
    await expect(page.locator("#item-menu-title")).toHaveText("leaf");
  });

  test("on a Read page a swipe to the left opens the item menu level with that row, and its Zoom in opens the item", async ({ page }) => {
    const wideEnoughForAMenuBesideTheRow = { width: 844, height: 1000 };
    await page.setViewportSize(wideEnoughForAMenuBesideTheRow);
    await freshOutline(page, "Report | :view: read\n  Findings\n    Contrast\n  Next steps\n    Paint");
    await page.evaluate(() => (location.hash = "#/i0"));
    await expect(page.locator(".page.with-read")).toBeVisible();
    await swipe(page, "Next steps", -120);
    await expect(page.locator("#item-menu-title")).toHaveText("Next steps");
    const menu = await boxAfterAnimations(page.locator("#item-menu"));
    const swiped = await boxAfterAnimations(row(page, "Next steps"));
    expect(menu.y).toBeGreaterThanOrEqual(swiped.y);
    expect(menu.y).toBeLessThan(swiped.y + swiped.height);
    await page.locator('[data-item-action="zoom"]').tap();
    await expect(page.locator("#title")).toHaveText("Next steps");
  });

  for (const { kind, down } of [
    { kind: "straight", down: 0 },
    { kind: "slanted", down: 15 },
  ]) {
    test(`a tap right after a ${kind} swipe is not swallowed`, async ({ page }) => {
      // Folding reacts to the click, unlike editing.
      await freshOutline(page, "task\nparent\n  child");
      await swipeWithoutRest(page, "task", 200, down);
      await row(page, "parent").locator(".toggle").tap();
      await expectOutline(page, "task [x]\nparent");
    });
  }

  async function expectBandUnderTheSwipedRow(page: Page, title: string) {
    const box = (await editor(page, title).boundingBox())!;
    const point = { x: box.x + 30, y: box.y + box.height / 2 };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    for (let step = 1; step <= 4; step++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: point.x + step * 10, y: point.y }] });
    }
    const band = (await page.locator(".swipe-band").boundingBox())!;
    const swiped = (await row(page, title).boundingBox())!;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    expect(Math.abs(band.y - swiped.y)).toBeLessThan(2);
    expect(Math.abs(band.height - swiped.height)).toBeLessThan(2);
  }

  test("the swipe band lies under the row being swiped, not under its children", async ({ page }) => {
    await freshOutline(page, "first\nsecond\n  child a\n  child b\nthird");
    await expectBandUnderTheSwipedRow(page, "second");
  });

  test("on a Read page the swipe band lies under a second heading, not under the rule above it", async ({ page }) => {
    await freshOutline(page, "Report | :view: read\n  Findings\n    Bullets\n      Dots");
    await page.evaluate(() => (location.hash = "#/i0"));
    await expect(page.locator(".page.with-read")).toBeVisible();
    await expectBandUnderTheSwipedRow(page, "Bullets");
  });

  test("a short swipe does nothing and tapping still edits", async ({ page }) => {
    await freshOutline(page, "task");
    await swipe(page, "task", 40);
    await expectOutline(page, "task");
    await tapToEdit(editor(page, "task"));
    await expect(editor(page, "task")).toBeFocused();
  });

  test("fold targets are on screen and reach left of the chevron", async ({ page }) => {
    await freshOutline(page, "top\n  parent\n    child");
    const top = (await row(page, "top").locator(".toggle").boundingBox())!;
    expect(top.x).toBeGreaterThanOrEqual(0);
    expect(top.width).toBeGreaterThanOrEqual(24);
    const nested = (await row(page, "parent").locator(".toggle").boundingBox())!;
    await page.touchscreen.tap(nested.x - 10, nested.y - 4);
    await expectOutline(page, "top\n  parent");
  });
});

test.describe("writing on a short screen", { tag: "@touch" }, () => {
  async function toolbarHeight(page: import("@playwright/test").Page) {
    return (await page.locator("#toolbar").boundingBox())!.height;
  }

  test("a phone held sideways hides the top bar and slims the toolbar until Done", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await freshOutline(page, "a\nb");
    await tapToEdit(editor(page, "b"));
    await expect(page.locator("#toolbar")).toBeVisible();
    await expect(page.locator(".topbar")).toBeHidden();
    expect(await toolbarHeight(page)).toBe(37);

    await page.getByRole("button", { name: "Done editing" }).tap();
    await expect(page.locator(".topbar")).toBeVisible();
  });

  test("a phone held sideways keeps no room for the hidden top bar when the caret scrolls into view", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await freshOutline(page, "a\nb");
    await tapToEdit(editor(page, "b"));
    await expect(page.locator(".topbar")).toBeHidden();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingTop)).toBe("8px");
  });

  test("a phone held upright keeps the top bar and the full toolbar", async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 915 });
    await freshOutline(page, "a\nb");
    await tapToEdit(editor(page, "b"));
    await expect(page.locator("#toolbar")).toBeVisible();
    await expect(page.locator(".topbar")).toBeVisible();
    expect(await toolbarHeight(page)).toBe(53);
  });
});

test.describe("menus on a short screen", { tag: "@touch" }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 420 });
  });

  async function reachable(page: import("@playwright/test").Page, selector: string) {
    const target = page.locator(selector);
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(420);
  }

  test("the main menu scrolls to its last line", async ({ page }) => {
    await freshOutline(page, "a");
    await menuButton(page).tap();
    await reachable(page, "#build-info");
  });

  test("the item menu keeps Back visible while scrolling to Delete and resets on reopen", async ({ page }) => {
    await freshOutline(page, "a\nb | a note");
    const bullet = row(page, "a").locator(".bullet");
    const box = (await bullet.boundingBox())!;
    const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, pointerType: "touch", pointerId: 7, isPrimary: true, button: 0 };
    await bullet.dispatchEvent("pointerdown", at);
    await page.waitForTimeout(600);
    await bullet.dispatchEvent("pointerup", at);
    await expect(page.locator("#item-menu")).toBeVisible();
    await reachable(page, "#item-menu-title");
    const menu = page.locator("#item-menu");
    const more = menu.getByRole("button", { name: "More actions" });
    await expect(menu.locator('[data-item-action="delete"]')).toBeHidden();
    await more.tap();
    const back = menu.getByRole("button", { name: "Back" });
    await expect(back).toBeFocused();
    const boxAfter = (await menu.boundingBox())!;
    expect(boxAfter.height).toBeLessThanOrEqual(336);
    expect(boxAfter.x + boxAfter.width / 2).toBeCloseTo(206);
    await expect(menu.locator('[data-item-action="delete"]')).not.toBeInViewport();
    await reachable(page, '[data-item-action="delete"]');
    await expect(back).toBeInViewport({ ratio: 1 });
    await back.tap();
    await expect(more).toBeFocused();
    await more.tap();
    await page.touchscreen.tap(3, 3);
    await expect(menu).toBeHidden();
    await row(page, "b").locator(".bullet").click({ button: "right" });
    await expect(menu.getByRole("button", { name: "Zoom in" })).toBeFocused();
    await expect(menu.getByRole("button", { name: "Edit note" })).toBeVisible();
    await expect(back).toBeHidden();
  });
});

test("tapping a bullet zooms in and the home crumb zooms out", { tag: "@touch" }, async ({ page }) => {
  await freshOutline(page, "projects\n  garden");
  await row(page, "projects").locator(".bullet").tap();
  await expect(page.locator("#title")).toHaveText("projects");
  await page.locator(".crumb.home").tap();
  await expect(page.locator("#title")).toHaveText("Test");
});

test.describe("the path of a deep page", { tag: "@touch" }, () => {
  test.beforeEach(async ({ page }) => zoomIntoClothes(page));

  test("the breadcrumbs keep Home and the whole parent, with the levels between behind a button", async ({ page }) => {
    await expect.poll(() => shownCrumbs(page)).toEqual(["Home", "Whole path", "Packing"]);
    const parent = page.locator("#crumbs .crumb", { hasText: "Packing" });
    expect(await parent.evaluate((crumb) => crumb.scrollWidth <= crumb.clientWidth)).toBe(true);
  });

  test("the button lists the whole path, this page last", async ({ page }) => {
    await page.getByRole("button", { name: "Whole path" }).tap();
    await expect(page.locator("#path-menu .path-level > span:first-of-type")).toHaveText(["Home", "Projects", "Travel", "Weekend in Vienna", "Packing", "Clothes"]);
  });

  test("a tap on a level in the list shows its page, whose path fits", async ({ page }) => {
    await page.getByRole("button", { name: "Whole path" }).tap();
    await page.locator("#path-menu").getByRole("button", { name: "Travel" }).tap();
    await expect(page.locator("#title")).toHaveText("Travel");
    await expect.poll(() => shownCrumbs(page)).toEqual(["Home", "Projects"]);
  });
});

test("capture from the menu files into the Inbox", { tag: "@touch" }, async ({ page }) => {
  await freshOutline(page, "a");
  await menuButton(page).tap();
  await page.locator("#menu").getByRole("button", { name: "Capture…" }).tap();
  await page.locator("#capture-text").fill("call the plumber");
  await page.getByRole("button", { name: "Capture", exact: true }).tap();
  await expectOutline(page, "a\nInbox\n  call the plumber");
});

test("a virtual keyboard's Enter in a note starts a new line", { tag: "@touch" }, async ({ page }) => {
  await freshOutline(page, "item | first");
  await tapToEdit(row(page, "item").locator(".note"));
  await page.keyboard.press("End");
  await virtualKey(page, "insertParagraph");
  await page.keyboard.type("second");
  await expect(row(page, "item").locator(".note")).toHaveText("first\nsecond");
});

test("the Private keys dialog fits a narrow phone, keys and buttons included", { tag: "@touch" }, async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await freshOutline(page, "a");
  await menuButton(page).tap();
  await page.getByRole("button", { name: "Private keys…" }).tap();
  await page.locator("#key-new-name").fill("personal");
  await page.getByRole("button", { name: "Make" }).tap();
  await expect(page.locator("#key-list input")).toHaveCount(1);
  const overflow = await page.locator("#keys-dialog").evaluate((dialog) => {
    const edge = dialog.getBoundingClientRect().right;
    return [...dialog.querySelectorAll("*")].filter((element) => element.getBoundingClientRect().right > edge + 1).map((element) => element.tagName + "." + element.className);
  });
  expect(overflow).toEqual([]);
  await page.screenshot({ path: `screenshots/${info.project.name}-private-keys.png` });
});

test("a fresh page on a phone marks no item", { tag: "@touch" }, async ({ page }) => {
  await freshOutline(page, "one\ntwo");
  await expect(editor(page, "two")).toBeVisible();
  await expect(page.locator(".item.marked")).toHaveCount(0);
});

test.describe("the bottom bar while nothing is edited", { tag: "@touch" }, () => {
  const pageBar = (page: Page) => page.locator("#page-bar");
  const pageTool = (page: Page, name: string) => pageBar(page).getByRole("button", { name, exact: true });
  const itemTool = (page: Page, name: string) => page.locator("#toolbar").getByRole("button", { name, exact: true });

  async function shownButtons(bar: Locator): Promise<string[]> {
    return bar.locator("button").evaluateAll((buttons) => buttons.filter((button) => button.checkVisibility()).map((button) => button.getAttribute("aria-label")!));
  }

  test("with nothing marked it is the page bar, its buttons in order", async ({ page }) => {
    await freshOutline(page, "a\nb");
    await expect(pageBar(page)).toBeVisible();
    await expect(page.locator("#toolbar")).toBeHidden();
    expect(await shownButtons(pageBar(page))).toEqual(["Zoom out", "Search", "Collapse all", "Undo", "Capture…", "Open Bookmarks", "Search items and commands", "Menu"]);
  });

  test("the ⋯ menu opens from the page bar at the bottom edge", async ({ page }) => {
    await freshOutline(page, "a");
    await expect(page.locator("#menu-button")).toBeHidden();
    await page.locator("#page-bar-menu").tap();
    await expect(page.locator("#menu")).toBeVisible();
    const menu = (await page.locator("#menu").boundingBox())!;
    expect(page.viewportSize()!.height - (menu.y + menu.height)).toBeLessThanOrEqual(30);
  });

  test("on a tablet the ⋯ menu is a card at the right edge above the page bar", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 640 });
    await freshOutline(page, "a");
    await page.locator("#page-bar-menu").tap();
    await expect(page.locator("#menu")).toHaveCSS("width", "340px");
    const menu = await boxAfterAnimations(page.locator("#menu"));
    const bar = (await pageBar(page).boundingBox())!;
    const viewportWidth = await page.evaluate(() => window.innerWidth);
    expect(viewportWidth - (menu.x + menu.width)).toBeLessThanOrEqual(10);
    expect(menu.y + menu.height).toBeLessThan(bar.y);
  });

  test("Collapse all folds every item with children and becomes Expand all", async ({ page }) => {
    await freshOutline(page, "a\n  a1\nb\n  b1\n    b2");
    await pageTool(page, "Collapse all").tap();
    await expectOutline(page, "a\nb");
    await pageTool(page, "Expand all").tap();
    await expectOutline(page, "a\n  a1\nb\n  b1\n    b2");
    await expect(pageTool(page, "Collapse all")).toBeVisible();
  });

  test("Zoom out is disabled on Home and opens the parent of a zoomed page", async ({ page }) => {
    await freshOutline(page, "projects\n  garden");
    await expect(pageTool(page, "Zoom out")).toBeDisabled();
    await row(page, "projects").locator(".bullet").tap();
    await expect(page.locator("#title")).toHaveText("projects");
    await pageTool(page, "Zoom out").tap();
    await expect(page.locator("#title")).toHaveText("Test");
    await expect(pageBar(page)).toBeVisible();
  });

  test("Search puts the caret in the search field and hides the page bar", async ({ page }) => {
    await freshOutline(page, "a");
    await pageTool(page, "Search").tap();
    await expect(page.locator("#search")).toBeFocused();
    await expect(pageBar(page)).toBeHidden();
  });

  test("a tap on an item's text gives the item tools in place of the page bar", async ({ page }) => {
    await freshOutline(page, "a\nb\nc");
    await editor(page, "b").tap();
    await expect(page.locator("#toolbar")).toBeVisible();
    await expect(pageBar(page)).toBeHidden();
    expect(await shownButtons(page.locator("#toolbar"))).toEqual(["Outdent", "Indent", "Move up", "Move down", "Complete", "Undo", "Item menu", "Back to the page tools"]);
  });

  test("Move down moves the marked item and leaves it marked with no keyboard", async ({ page }) => {
    await freshOutline(page, "a\nb\nc");
    await editor(page, "a").tap();
    await itemTool(page, "Move down").tap();
    await expectOutline(page, "b\na\nc");
    await expect(row(page, "a").locator("xpath=..")).toHaveClass(/\bmarked\b/);
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  });

  test("Back to the page tools clears the mark", async ({ page }) => {
    await freshOutline(page, "a\nb");
    await editor(page, "a").tap();
    await itemTool(page, "Back to the page tools").tap();
    await expect(page.locator(".item.marked")).toHaveCount(0);
    await expect(pageBar(page)).toBeVisible();
  });

  test("Item menu opens the marked item's menu, and closing it gives the item tools back", async ({ page }) => {
    await freshOutline(page, "a\nb");
    await editor(page, "b").tap();
    await itemTool(page, "Item menu").tap();
    await expect(page.locator("#item-menu-title")).toHaveText("b");
    await page.waitForTimeout(500);
    await expect(page.locator("#item-menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#item-menu")).toBeHidden();
    await expectOutline(page, "a\nb");
    await expect(row(page, "b").locator("xpath=..")).toHaveClass(/\bmarked\b/);
    await expect(itemTool(page, "Item menu")).toBeVisible();
  });

  test("Back to the page tools does not open the ⋯ menu that takes its place", async ({ page }) => {
    await freshOutline(page, "a\nb");
    await editor(page, "a").tap();
    await itemTool(page, "Back to the page tools").tap();
    await expect(pageBar(page)).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.locator("#menu")).toBeHidden();
  });

  test("a keyboard's Enter runs a page bar button", async ({ page }) => {
    await freshOutline(page, "a\n  a1");
    await pageTool(page, "Collapse all").focus();
    await page.keyboard.press("Enter");
    await expectOutline(page, "a");
  });

  test("a second tap on the marked item gives the editing toolbar", async ({ page }) => {
    await freshOutline(page, "a\nb");
    await tapToEdit(editor(page, "a"));
    await expect.poll(() => shownButtons(page.locator("#toolbar"))).toEqual(["Outdent", "Indent", "Move up", "Move down", "Complete", "Note", "Property", "Undo", "Done editing"]);
  });

  test("on a board Indent moves the marked card to the column on the right", async ({ page }) => {
    await freshOutline(page, "Project | :view: board\n  To do\n    write\n  Doing");
    await page.goto("./#/i0");
    await page.locator(".board-card .text", { hasText: "write" }).tap();
    await itemTool(page, "Indent").tap();
    await expect(page.locator(".board-column").nth(1).locator(".board-card .text")).toHaveText(["write"]);
  });

  test("on a board Indent and Outdent move several selected cards together", async ({ page }) => {
    await freshOutline(page, "Project | :view: board\n  To do\n    write\n    test\n  Doing");
    await page.goto("./#/i0");
    await page.locator(".board-card .text", { hasText: "write" }).tap();
    await page.keyboard.press("Shift+ArrowDown");
    await expect(page.locator("#board .item.selected")).toHaveCount(2);
    await itemTool(page, "Indent").tap();
    await expect(page.locator(".board-column").nth(0).locator(".board-card .text")).toHaveText([]);
    await expect(page.locator(".board-column").nth(1).locator(".board-card .text")).toHaveText(["write", "test"]);
    await itemTool(page, "Outdent").tap();
    await expect(page.locator(".board-column").nth(0).locator(".board-card .text")).toHaveText(["write", "test"]);
  });

  test("a board and a toast end above the page bar", async ({ page }) => {
    await freshOutline(page, "Project | :view: board\n  To do\n    write\n  Doing");
    await page.goto("./#/i0");
    await expect(page.locator("#board")).toBeVisible();
    const barTop = (await pageBar(page).boundingBox())!.y;
    const board = (await page.locator("#board").boundingBox())!;
    expect(board.y + board.height).toBeLessThanOrEqual(barTop + 0.5);

    await page.locator("#page-bar-menu").tap();
    await page.locator("#menu").getByRole("button", { name: "Delete completed" }).tap();
    const toast = (await page.locator("#toast").boundingBox())!;
    expect(toast.y + toast.height).toBeLessThan(barTop);
  });
});

test.describe("names under the icons of the bottom bar", { tag: "@touch" }, () => {
  const pageBar = (page: Page) => page.locator("#page-bar");
  const itemTools = (page: Page) => page.locator("#toolbar");

  async function shownLabels(bar: Locator): Promise<string[]> {
    return bar.locator(".bar-label").evaluateAll((labels) => labels.filter((label) => label.checkVisibility()).map((label) => label.textContent!));
  }

  async function buttonHeight(bar: Locator): Promise<number> {
    return (await bar.locator("button").first().boundingBox())!.height;
  }

  async function cutLabels(bar: Locator): Promise<string[]> {
    return bar.locator(".bar-label").evaluateAll((labels) => labels.filter((label) => label.checkVisibility() && label.scrollWidth > label.clientWidth).map((label) => label.textContent!));
  }

  async function labelsOutsideTheirButtons(bar: Locator): Promise<string[]> {
    return bar.locator(".bar-label").evaluateAll((labels) =>
      labels
        .filter((label) => label.checkVisibility())
        .filter((label) => {
          const shown = label.getBoundingClientRect();
          const button = label.closest("button")!.getBoundingClientRect();
          return shown.left < button.left || shown.right > button.right;
        })
        .map((label) => label.textContent!),
    );
  }

  async function overlappingLabels(bar: Locator): Promise<string[]> {
    return bar.locator(".bar-label").evaluateAll((labels) => {
      const boxes = labels.filter((label) => label.checkVisibility()).map((label) => ({ text: label.textContent!, box: label.getBoundingClientRect() }));
      return boxes.slice(1).flatMap((next, i) => (boxes[i].box.right > next.box.left ? [`${boxes[i].text}/${next.text}`] : []));
    });
  }

  test("the page bar names its buttons", async ({ page }) => {
    await freshOutline(page, "a\nb");
    expect(await shownLabels(pageBar(page))).toEqual(["Parent", "Search", "Collapse", "Undo", "Capture", "Bkmrks", "Jump", "Menu"]);
  });

  test("the fold button's name follows what a tap on it does", async ({ page }) => {
    await freshOutline(page, "a\n  a1\nb");
    const fold = pageBar(page).locator('[data-page-action="fold-all"] .bar-label');
    await fold.tap();
    await expect(fold).toHaveText("Expand");
    await fold.tap();
    await expect(fold).toHaveText("Collapse");
  });

  test("the item tools name their buttons", async ({ page }) => {
    await freshOutline(page, "a\nb");
    await editor(page, "a").tap();
    expect(await shownLabels(itemTools(page))).toEqual(["Outdent", "Indent", "Up", "Down", "Complete", "Undo", "More", "Close"]);
  });

  test("the editing toolbar shows no names", async ({ page }) => {
    await freshOutline(page, "a\nb");
    await tapToEdit(editor(page, "a"));
    await expect(itemTools(page).locator('[data-action="done"]')).toBeVisible();
    expect(await shownLabels(itemTools(page))).toEqual([]);
  });

  test("the page bar and the item tools are one height", async ({ page }) => {
    await freshOutline(page, "a\nb");
    const pageBarButton = await buttonHeight(pageBar(page));
    const pageBarHeight = (await pageBar(page).boundingBox())!.height;
    await editor(page, "a").tap();
    expect(await buttonHeight(itemTools(page))).toBe(48);
    expect(pageBarButton).toBe(48);
    expect((await itemTools(page).boundingBox())!.height).toBe(pageBarHeight);
  });

  test("on a 360 px wide phone no two names overlap", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await freshOutline(page, "a\nb");
    expect(await overlappingLabels(pageBar(page))).toEqual([]);
    expect(await cutLabels(pageBar(page))).toEqual([]);
    await editor(page, "a").tap();
    expect(await shownLabels(itemTools(page))).toHaveLength(8);
    expect(await overlappingLabels(itemTools(page))).toEqual([]);
    expect(await cutLabels(itemTools(page))).toEqual([]);
  });

  test("on a phone narrower than 360 px a name is cut short inside its button", async ({ page }) => {
    await page.setViewportSize({ width: 300, height: 640 });
    await freshOutline(page, "a\nb");
    expect(await labelsOutsideTheirButtons(pageBar(page))).toEqual([]);
    await editor(page, "a").tap();
    expect(await labelsOutsideTheirButtons(itemTools(page))).toEqual([]);
  });
});
