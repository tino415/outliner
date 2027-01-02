import { Locator, Page, expect, test } from "@playwright/test";
import { boxAfterAnimations, choose, clickEnd, freshOutline, openMenu, row } from "./helpers";

const TRIP = "Trip\n  Pack\n    socks\n  Book\n    train\n  Pay\n    hotel";
const PAGES = { Trip: "i0", Pack: "i1", socks: "i2", Book: "i3", Pay: "i5" };
const BOARD = "Project | :view: board\n  To do\n    a\n    b\n  Doing\n    c";

const title = (page: Page) => page.locator("#title");
const names = (page: Page) => page.locator(".page-head .sibling-names");
const namesUnder = (page: Page) => page.locator(".sibling-names.under-page");
const counter = (page: Page) => page.locator("#sibling-counter");
const step = (side: "previous" | "next", within: Locator) => within.locator(`[data-sibling-step="${side === "next" ? 1 : -1}"]`);

async function openPage(page: Page, id: string, shows: string) {
  await page.evaluate((item) => (location.hash = `#/${item}`), id);
  await expect(title(page)).toHaveText(shows);
}

async function openTrip(page: Page, name: keyof typeof PAGES) {
  await freshOutline(page, TRIP);
  await openPage(page, PAGES[name], name);
}

async function chooseHint(page: Page, value: "names" | "counter") {
  await openPage(page, "settings", "Settings");
  const chip = row(page, "Navigation").locator(".prop-chip");
  await chip.click();
  await page.locator("#palette li").filter({ hasText: new RegExp(`^${value}`) }).click();
  await expect(chip).toHaveText(`siblings ${value}`);
}

async function withCounter(page: Page, name: keyof typeof PAGES) {
  await freshOutline(page, TRIP);
  await chooseHint(page, "counter");
  await openPage(page, PAGES[name], name);
}

async function completeBook(page: Page) {
  await openPage(page, PAGES.Trip, "Trip");
  await clickEnd(page, "Book");
  await page.keyboard.press("ControlOrMeta+Enter");
}

async function toggleShowCompleted(page: Page) {
  await openMenu(page);
  await page.locator('[data-action="toggle-completed"]').click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#menu")).toBeHidden();
}

test.describe("keys", { tag: "@keys" }, () => {
  test("step through the siblings and stop at the ends", async ({ page }) => {
    await openTrip(page, "Book");
    await page.keyboard.press("Control+Shift+]");
    await expect(title(page)).toHaveText("Pay");
    await page.keyboard.press("Control+Shift+]");
    await expect(title(page)).toHaveText("Pay");
    await page.keyboard.press("Control+Shift+[");
    await expect(title(page)).toHaveText("Book");
    await page.keyboard.press("Control+Shift+[");
    await expect(title(page)).toHaveText("Pack");
    await page.keyboard.press("Control+Shift+[");
    await expect(title(page)).toHaveText("Pack");
  });
});

test("a step gives up the caret and marks the first item of the new page", async ({ page }) => {
  const places = {
    "a caret in an item": () => clickEnd(page, "train"),
    "a caret in the title": () => title(page).click(),
    "a mark": async () => {
      await clickEnd(page, "train");
      await page.keyboard.press("Escape");
      await expect(page.locator(".item.marked")).toHaveCount(1);
    },
  };
  await freshOutline(page, TRIP);
  for (const [place, start] of Object.entries(places)) {
    await test.step(`from ${place}`, async () => {
      await openPage(page, PAGES.Book, "Book");
      await start();
      await page.keyboard.press("Control+Shift+]");
      await expect(title(page)).toHaveText("Pay");
      await expect(page.locator(".item.marked")).toHaveCount(1);
      await expect(page.locator(".item.marked .text")).toHaveText("hotel");
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    });
  }
});

test("the names above the title open the pages beside and are left out at the ends", { tag: "@phone" }, async ({ page, isMobile }) => {
  await openTrip(page, "Book");
  const previous = step("previous", names(page));
  const next = step("next", names(page));
  await expect(previous).toHaveText("Pack");
  await expect(next).toHaveText("Pay");
  await choose(next, isMobile);
  await expect(title(page)).toHaveText("Pay");
  await expect(next).toBeDisabled();
  await expect(next).toBeHidden();
  await expect(previous).toHaveText("Book");
  await choose(previous, isMobile);
  await expect(title(page)).toHaveText("Book");
  await choose(previous, isMobile);
  await expect(title(page)).toHaveText("Pack");
  await expect(previous).toBeDisabled();
  await expect(previous).toBeHidden();
});

test("a name says which way it goes, and a page with no sibling shows no line", async ({ page }) => {
  await openTrip(page, "Book");
  await expect(step("previous", names(page))).toHaveAttribute("title", "Previous: Pack");
  await expect(step("next", names(page))).toHaveAttribute("title", "Next: Pay");
  const shown = page.locator(".sibling-names, #sibling-counter").filter({ visible: true });
  await openPage(page, PAGES.socks, "socks");
  await expect(shown).toHaveCount(0);
  await openPage(page, "", "Test");
  await expect(shown).toHaveCount(0);
  await openPage(page, PAGES.Pack, "Pack");
  await title(page).fill("");
  await openPage(page, PAGES.Book, "Book");
  await expect(step("previous", names(page))).toHaveText("Untitled");
});

test("the same names stand under the page, after Add an item", { tag: "@phone" }, async ({ page, isMobile }) => {
  await openTrip(page, "Book");
  await expect(namesUnder(page).locator("button")).toHaveText(["Pack", "Pay"]);
  const line = (await namesUnder(page).boundingBox())!;
  const addItem = (await page.locator("#add-item").boundingBox())!;
  expect(line.y).toBeGreaterThanOrEqual(addItem.y + addItem.height);
  await choose(step("next", namesUnder(page)), isMobile);
  await expect(title(page)).toHaveText("Pay");
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("siblings: counter on Navigation swaps the names for the counter", async ({ page }) => {
  await freshOutline(page, TRIP);
  await page.goto("./#/settings");
  const chip = row(page, "Navigation").locator(".prop-chip");
  await expect(chip).toHaveText("siblings names");
  await chip.click();
  await expect(page.locator("#palette li").filter({ hasText: /^names/ })).toHaveCount(1);
  await page.locator("#palette li").filter({ hasText: /^counter/ }).click();
  await expect(chip).toHaveText("siblings counter");

  await openPage(page, PAGES.Book, "Book");
  await expect(counter(page)).toBeVisible();
  await expect(counter(page).locator("span")).toHaveText("2 / 3");
  await expect(page.locator(".sibling-names").filter({ visible: true })).toHaveCount(0);
  const next = step("next", counter(page));
  await expect(next).toHaveAttribute("title", "Next: Pay");
  await next.click();
  await expect(title(page)).toHaveText("Pay");
  await expect(counter(page).locator("span")).toHaveText("3 / 3");
  await expect(next).toBeDisabled();

  await chooseHint(page, "names");
  await openPage(page, PAGES.Book, "Book");
  await expect(names(page)).toBeVisible();
  await expect(namesUnder(page)).toBeVisible();
  await expect(counter(page)).toBeHidden();
});

test("the counter counts the siblings shown, and a hidden page counts itself", async ({ page }) => {
  await withCounter(page, "Trip");
  await completeBook(page);
  await toggleShowCompleted(page);
  await openPage(page, PAGES.Pack, "Pack");
  await expect(counter(page).locator("span")).toHaveText("1 / 2");
  await openPage(page, PAGES.Book, "Book");
  await expect(counter(page).locator("span")).toHaveText("2 / 3");
  await openPage(page, PAGES.socks, "socks");
  await expect(counter(page)).toBeHidden();
  await openPage(page, "", "Test");
  await expect(counter(page)).toBeHidden();
});

test("a completed sibling is skipped while completed items are hidden", async ({ page }) => {
  await freshOutline(page, TRIP);
  await completeBook(page);
  await toggleShowCompleted(page);
  await openPage(page, PAGES.Pack, "Pack");
  const next = step("next", names(page));
  await expect(next).toHaveText("Pay");
  await next.click();
  await expect(title(page)).toHaveText("Pay");
  await openPage(page, PAGES.Pack, "Pack");
  await toggleShowCompleted(page);
  await expect(next).toHaveText("Book");
});

test("from a card's page the step stays in its column", async ({ page }) => {
  await freshOutline(page, BOARD);
  await openPage(page, "i3", "b");
  await expect(step("next", names(page))).toBeDisabled();
  await step("previous", names(page)).click();
  await expect(title(page)).toHaveText("a");
});

test("a Checks: item beside the cards is a stop", async ({ page }) => {
  await freshOutline(page, "Project | :view: board\n  To do\n    a\n    Checks:\n  Doing\n    c");
  await openPage(page, "i2", "a");
  await step("next", names(page)).click();
  await expect(title(page)).toHaveText("Checks:");
});

test("a mirror beside the page is no stop, as it has no page of its own", async ({ page }) => {
  await freshOutline(page, "Trip\n  Pack\n  copy | :mirror: i3\n  Book");
  await openPage(page, "i0", "Trip");
  await expect(page.locator(".item.mirror .mirror-text")).toHaveText("Book");
  await openPage(page, "i1", "Pack");
  await expect(step("next", names(page))).toHaveText("Book");
  await step("next", names(page)).click();
  await expect(page).toHaveURL(/#\/i3$/);
  await expect(step("previous", names(page))).toHaveText("Pack");
});

test("a sibling renamed in the list of a query page is renamed in the lines too", async ({ page }) => {
  await freshOutline(page, "Open #later\nList | :type: query; :query: #later");
  await openPage(page, "i1", "List");
  await expect(step("previous", names(page))).toHaveText("Open");
  await page.locator("#listing .listed-item .text").click();
  await page.keyboard.press("Home");
  await page.keyboard.type("Re");
  await expect(step("previous", names(page))).toHaveText("ReOpen");
});

test("Back returns to the page before the step", async ({ page }) => {
  await openTrip(page, "Book");
  await step("next", names(page)).click();
  await expect(title(page)).toHaveText("Pay");
  await page.goBack();
  await expect(title(page)).toHaveText("Book");
});

test("a step clears a search", async ({ page }) => {
  await openTrip(page, "Book");
  await page.locator("#search").fill("tr");
  await expect(page.locator("#search-summary")).toBeVisible();
  await step("next", names(page)).click();
  await expect(title(page)).toHaveText("Pay");
  await expect(page.locator("#search")).toHaveValue("");
});

test("from the last page of the top level the step opens Settings, then Help and Trash", async ({ page }) => {
  await freshOutline(page, "a\nb");
  await openPage(page, "i1", "b");
  const next = step("next", names(page));
  await next.click();
  await expect(title(page)).toHaveText("Settings");
  await next.click();
  await expect(title(page)).toHaveText("Help");
  await next.click();
  await expect(title(page)).toHaveText("Trash");
  await expect(next).toBeDisabled();
  await step("previous", names(page)).click();
  await expect(title(page)).toHaveText("Help");
  await step("previous", names(page)).click();
  await expect(title(page)).toHaveText("Settings");
});

test("the names and the counter keep the page as wide as the screen, on the title's first line", { tag: "@phone" }, async ({ page }) => {
  const long = "a".repeat(60);
  await freshOutline(page, `${TRIP}\nLong\n  ${long}\n  ${long}\n  ${long}`);
  const pages = [
    [PAGES.Book, "Book"],
    ["i9", long],
  ] as const;
  const widths = () => page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);

  for (const [id, name] of pages) {
    await openPage(page, id, name);
    const line = await boxAfterAnimations(names(page));
    const heading = await boxAfterAnimations(title(page));
    const previous = await boxAfterAnimations(step("previous", names(page)));
    const next = await boxAfterAnimations(step("next", names(page)));
    expect(line.y + line.height).toBeLessThanOrEqual(heading.y);
    expect(previous.x + previous.width).toBeLessThan(next.x);
    const [content, screen] = await widths();
    expect(content).toBe(screen);
  }

  await chooseHint(page, "counter");
  for (const [id, name] of pages) {
    await openPage(page, id, name);
    const heading = await boxAfterAnimations(title(page));
    const pill = await boxAfterAnimations(counter(page));
    const lineHeight = await title(page).evaluate((element) => parseFloat(getComputedStyle(element).lineHeight));
    expect(pill.x).toBeGreaterThanOrEqual(heading.x + heading.width);
    expect(Math.abs(pill.y + pill.height / 2 - (heading.y + lineHeight / 2))).toBeLessThanOrEqual(2);
    const [content, screen] = await widths();
    expect(content).toBe(screen);
  }
});

test("Tree, Map and print show neither, and a board only the line above its title", async ({ page }) => {
  const showAs = async (view: "tree" | "sideways" | "map") => {
    await openMenu(page);
    await page.locator(`#view-choice [data-view="${view}"]`).click();
    await page.keyboard.press("Escape");
    await expect(page.locator("#menu")).toBeHidden();
  };
  const shown = page.locator(".sibling-names, #sibling-counter").filter({ visible: true });
  await openTrip(page, "Book");
  await expect(shown).toHaveCount(2);
  await page.emulateMedia({ media: "print" });
  await expect(shown).toHaveCount(0);
  await page.emulateMedia({ media: "screen" });
  await showAs("sideways");
  await expect(shown).toHaveCount(0);
  await showAs("map");
  await expect(shown).toHaveCount(0);
  await page.keyboard.press("Control+Shift+]");
  await expect(title(page)).toHaveText("Pay");

  await chooseHint(page, "counter");
  await openPage(page, PAGES.Book, "Book");
  await expect(page.locator("#tree")).toHaveClass(/\bmap\b/);
  await expect(shown).toHaveCount(0);
  await showAs("sideways");
  await expect(shown).toHaveCount(0);
  await showAs("tree");
  await expect(shown).toHaveCount(1);
});

test("a board shows the names above its title alone", async ({ page }) => {
  await freshOutline(page, "Project | :view: board\n  To do\n    a");
  await openPage(page, "i0", "Project");
  await expect(step("next", names(page))).toHaveText("Settings");
  await expect(step("next", names(page))).toBeVisible();
  await expect(namesUnder(page)).toBeHidden();
});

test("the ⋯ menu steps to a sibling and closes", { tag: "@phone" }, async ({ page }) => {
  await openTrip(page, "Book");
  const previous = page.locator('#menu [data-action="jump"] ~ [data-action="previous-sibling"]');
  const next = page.locator('#menu [data-action="jump"] ~ [data-action="next-sibling"]');
  await openMenu(page);
  await expect(previous).toBeVisible();
  await expect(next).toBeVisible();
  await expect(previous.locator("span")).toHaveText("Previous sibling");
  await expect(next.locator("span")).toHaveText("Next sibling");
  await next.click();
  await expect(title(page)).toHaveText("Pay");
  await expect(page.locator("#menu")).toBeHidden();
  await openMenu(page);
  await expect(previous).toBeVisible();
  await expect(next).toBeHidden();
  await page.keyboard.press("Escape");
  await openPage(page, "", "Test");
  await openMenu(page);
  await expect(page.locator('#menu [data-action="jump"]')).toBeVisible();
  await expect(previous).toBeHidden();
  await expect(next).toBeHidden();
});

for (const { platform, previous, next } of [
  { platform: "Linux x86_64", previous: "Ctrl Shift [", next: "Ctrl Shift ]" },
  { platform: "MacIntel", previous: "⌃⇧[", next: "⌃⇧]" },
]) {
  test(`the two menu entries show their keys on ${platform}`, async ({ page }) => {
    await page.addInitScript((name) => Object.defineProperty(navigator, "platform", { get: () => name }), platform);
    await openTrip(page, "Book");
    await openMenu(page);
    await expect(page.locator('#menu [data-action="previous-sibling"] kbd')).toHaveText(previous);
    await expect(page.locator('#menu [data-action="next-sibling"] kbd')).toHaveText(next);
  });
}

test("the palette lists each step once", async ({ page }) => {
  await openTrip(page, "Book");
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type(">sibling");
  const listed = page.locator("#palette li");
  await expect(listed).toHaveCount(2);
  await expect(listed.filter({ hasText: "Zoom to the next sibling" })).toHaveCount(1);
  await expect(listed.filter({ hasText: "Zoom to the previous sibling" })).toHaveCount(1);
});

test("Keyboard shortcuts and the slash menu list both commands", async ({ page }) => {
  await openTrip(page, "Book");
  await page.keyboard.press("?");
  const labels = page.locator("#help-grid .help-label");
  await expect(labels.filter({ hasText: /^Zoom to the next sibling$/ })).toHaveCount(1);
  await expect(labels.filter({ hasText: /^Zoom to the previous sibling$/ })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await clickEnd(page, "train");
  await page.keyboard.type(" /sibling");
  const listed = page.locator("#palette li");
  await expect(listed).toHaveCount(2);
  await expect(listed.filter({ hasText: /^Zoom to the next sibling/ })).toHaveCount(1);
  await expect(listed.filter({ hasText: /^Zoom to the previous sibling/ })).toHaveCount(1);
});

test.describe("swipes on the bottom bar", { tag: "@touch" }, () => {
  test.skip(({ browserName }) => browserName !== "chromium", "real touch input is sent through the Chromium DevTools protocol");

  const band = (page: Page) => page.locator(".bar-band");
  const tool = (page: Page, name: string) => page.locator("#page-bar").getByRole("button", { name, exact: true });

  async function centreOf(target: Locator) {
    const box = (await target.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  async function dragSidewaysAndReturnLift(page: Page, from: { x: number; y: number }, distance: number) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
    for (let part = 1; part <= 8; part++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + (distance * part) / 8, y: from.y }] });
    }
    return () => cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }

  async function swipe(page: Page, distance: number, from?: { x: number; y: number }) {
    const lift = await dragSidewaysAndReturnLift(page, from ?? (await centreOf(page.locator("#page-bar"))), distance);
    await lift();
  }

  test("step through the siblings", async ({ page }) => {
    await openTrip(page, "Book");
    for (const [distance, opens] of [[-120, "Pay"], [120, "Book"], [120, "Pack"]] as const) {
      await swipe(page, distance);
      await expect(title(page)).toHaveText(opens);
      await expect(page.locator(".item.marked")).toHaveCount(0);
      await expect(page.locator("#page-bar")).toBeVisible();
    }
  });

  test("name the page under the finger and arm past 72 px", async ({ page }) => {
    await openTrip(page, "Book");
    const middle = await centreOf(page.locator("#page-bar"));
    const liftShort = await dragSidewaysAndReturnLift(page, middle, -40);
    await expect(band(page)).toHaveText("Next: Pay");
    await expect(band(page)).not.toHaveClass(/\barmed\b/);
    await liftShort();
    await expect(band(page)).toHaveCount(0);
    await expect(title(page)).toHaveText("Book");

    const liftNext = await dragSidewaysAndReturnLift(page, middle, -120);
    await expect(band(page)).toHaveClass(/\barmed\b/);
    await liftNext();
    await expect(title(page)).toHaveText("Pay");
    await openPage(page, PAGES.Book, "Book");
    const liftPrevious = await dragSidewaysAndReturnLift(page, middle, 120);
    await expect(band(page)).toHaveText("Previous: Pack");
    await liftPrevious();
    await expect(band(page)).toHaveCount(0);
  });

  test("leave the tap after them alone", async ({ page }) => {
    await openTrip(page, "Book");
    await swipe(page, -120);
    await expect(title(page)).toHaveText("Pay");
    await tool(page, "Menu").tap();
    await expect(page.locator("#menu")).toBeVisible();
  });

  test("open nothing when short", async ({ page }) => {
    await openTrip(page, "Book");
    await swipe(page, -40);
    await page.waitForTimeout(250);
    await expect(title(page)).toHaveText("Book");
  });

  test("say so at the first and the last sibling", async ({ page }) => {
    await openTrip(page, "Pay");
    const middle = await centreOf(page.locator("#page-bar"));
    const lift = await dragSidewaysAndReturnLift(page, middle, -120);
    await expect(band(page)).toHaveText("No next sibling");
    await expect(band(page)).not.toHaveClass(/\barmed\b/);
    await lift();
    await page.waitForTimeout(250);
    await expect(title(page)).toHaveText("Pay");
    await openPage(page, PAGES.Pack, "Pack");
    const liftFirst = await dragSidewaysAndReturnLift(page, middle, 120);
    await expect(band(page)).toHaveText("No previous sibling");
    await liftFirst();
  });

  test("do not run the tool they start on", async ({ page }) => {
    await openTrip(page, "Book");
    await swipe(page, 120, await centreOf(tool(page, "Search")));
    await expect(title(page)).toHaveText("Pack");
    await expect(page.locator("#search")).not.toBeFocused();
    await openPage(page, PAGES.Book, "Book");
    await swipe(page, -120, await centreOf(tool(page, "Menu")));
    await expect(title(page)).toHaveText("Pay");
    await expect(page.locator("#menu")).toBeHidden();
    await openPage(page, PAGES.Book, "Book");
    await swipe(page, 40);
    await tool(page, "Zoom out").tap();
    await expect(title(page)).toHaveText("Trip");
  });

  test("are not taken on Home", async ({ page }) => {
    await freshOutline(page, TRIP);
    const lift = await dragSidewaysAndReturnLift(page, await centreOf(page.locator("#page-bar")), -120);
    await expect(band(page)).toHaveCount(0);
    await lift();
  });

  test("are left alone when they start at the edge of the screen", async ({ page }) => {
    await openTrip(page, "Book");
    const { y } = await centreOf(page.locator("#page-bar"));
    const lift = await dragSidewaysAndReturnLift(page, { x: 10, y }, 120);
    await expect(band(page)).toHaveCount(0);
    await lift();
  });
});
