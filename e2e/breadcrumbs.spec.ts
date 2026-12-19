import { expect, test } from "@playwright/test";
import { boxAfterAnimations, editor, freshOutline, shownCrumbs, zoomIntoClothes } from "./helpers";

const LONG_PATH = "Projects that are planned for the coming year\n  Travel to the cities of central Europe\n    Packing list for a long weekend away\n      Clothes for a rainy weekend";

test("a wide window shows the whole path, a narrow one puts the levels that do not fit behind a button", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await zoomIntoClothes(page);
  await expect.poll(() => shownCrumbs(page)).toEqual(["Home", "Projects", "Travel", "Weekend in Vienna", "Packing"]);

  await page.setViewportSize({ width: 420, height: 800 });
  await expect(page.locator("#crumbs").getByRole("button", { name: "Whole path" })).toBeVisible();
});

test("on a touch tablet the path is a card under its button, on a phone a sheet at the bottom", { tag: "@touch" }, async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await freshOutline(page, LONG_PATH);
  await page.evaluate(() => (location.hash = "#/i3"));
  await expect(page.locator("#title")).toHaveText("Clothes for a rainy weekend");
  const pathButton = page.locator("#crumbs").getByRole("button", { name: "Whole path" });
  const pathMenu = page.locator("#path-menu");
  await pathButton.tap();
  await expect(pathMenu).toHaveCSS("width", "340px");
  const button = (await pathButton.boundingBox())!;
  const tabletMenu = await boxAfterAnimations(pathMenu);
  expect(tabletMenu.y - (button.y + button.height)).toBeGreaterThanOrEqual(0);
  expect(tabletMenu.y - (button.y + button.height)).toBeLessThanOrEqual(8);

  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 412, height: 915 });
  await pathButton.tap();
  await expect(pathMenu).toBeVisible();
  const phoneMenu = await boxAfterAnimations(pathMenu);
  const phoneHeight = await page.evaluate(() => window.innerHeight);
  expect(phoneHeight - (phoneMenu.y + phoneMenu.height)).toBeLessThanOrEqual(30);
});

test("on a touch tablet the path card stays clear of the right safe area", { tag: "@touch" }, async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "safe-area insets are set through the Chromium DevTools protocol");
  const rightInset = 620;
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Emulation.setSafeAreaInsetsOverride", { insets: { right: rightInset } });
  await page.setViewportSize({ width: 1024, height: 640 });
  await freshOutline(page, LONG_PATH);
  await page.evaluate(() => (location.hash = "#/i3"));
  await page.locator("#crumbs").getByRole("button", { name: "Whole path" }).tap();
  const card = await boxAfterAnimations(page.locator("#path-menu"));
  const viewportWidth = await page.evaluate(() => window.innerWidth);
  expect(card.x + card.width).toBeLessThanOrEqual(viewportWidth - rightInset);
});

test.describe("Show the path", { tag: "@keys" }, () => {
  test.beforeEach(async ({ page }) => zoomIntoClothes(page));

  test("Mod-J U opens the path on the parent, and Enter shows the parent", async ({ page }) => {
    await page.keyboard.press("ControlOrMeta+j");
    await page.keyboard.press("u");
    await expect(page.locator("#path-menu").getByRole("button", { name: "Packing" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#title")).toHaveText("Packing");
  });

  test("ArrowUp and Enter show the level above the parent, and Escape closes the list on the same page", async ({ page }) => {
    await page.keyboard.press("ControlOrMeta+j");
    await page.keyboard.press("u");
    await expect(page.locator("#path-menu").getByRole("button", { name: "Packing" })).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await expect(page.locator("#title")).toHaveText("Weekend in Vienna");

    await page.keyboard.press("ControlOrMeta+j");
    await page.keyboard.press("u");
    await expect(page.locator("#path-menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#path-menu")).toBeHidden();
    await expect(page.locator("#title")).toHaveText("Weekend in Vienna");
  });

  test("Ctrl-P and Ctrl-N walk the path, and the line walked to is highlighted", async ({ page }) => {
    const level = (name: string) => page.locator("#path-menu").getByRole("button", { name });
    const backgroundOf = (name: string) => level(name).evaluate((each) => getComputedStyle(each).backgroundColor);
    await page.keyboard.press("ControlOrMeta+j");
    await page.keyboard.press("u");
    await expect(level("Packing")).toBeFocused();
    await page.keyboard.press("Control+p");
    await page.keyboard.press("Control+p");
    await expect(level("Travel")).toBeFocused();
    expect(await backgroundOf("Travel")).not.toBe("rgba(0, 0, 0, 0)");
    await page.keyboard.press("Control+n");
    await expect(level("Weekend in Vienna")).toBeFocused();
    expect(await backgroundOf("Weekend in Vienna")).not.toBe("rgba(0, 0, 0, 0)");
    expect(await backgroundOf("Travel")).toBe("rgba(0, 0, 0, 0)");
    await page.keyboard.press("Enter");
    await expect(page.locator("#title")).toHaveText("Weekend in Vienna");
  });

  test("a level picked while an item was being edited does not give focus back to that item", async ({ page }) => {
    await editor(page, "Rain jacket").click();
    await page.keyboard.press("ControlOrMeta+j");
    await page.keyboard.press("u");
    await expect(page.locator("#path-menu").getByRole("button", { name: "Packing" })).toBeFocused();
    await page.evaluate(() => {
      const focused: string[] = [];
      (window as unknown as { editorsFocused: string[] }).editorsFocused = focused;
      document.addEventListener("focusin", (event) => (event.target as Element).matches(".text") && focused.push((event.target as Element).textContent!), true);
    });
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await expect(page.locator("#title")).toHaveText("Travel");
    expect(await page.evaluate(() => (window as unknown as { editorsFocused: string[] }).editorsFocused)).toEqual([]);
  });

  test("the palette finds Zoom out with no item being edited", async ({ page }) => {
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type("zoom");
    await page.locator("#palette li").filter({ hasText: /^Zoom out/ }).click();
    await expect(page.locator("#title")).toHaveText("Packing");
  });
});
