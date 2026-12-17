import { Page, expect } from "@playwright/test";
import { choose, freshOutline, row } from "./helpers";
import { hashOf, openWithFiles, test } from "./attached-files";

/** A voice that records what it is asked to say and never finishes on its own. */
async function fakeVoice(page: Page) {
  await page.addInitScript(() => {
    const spoken: string[] = [];
    class FakeUtterance {
      lang = "";
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(readonly text: string) {}
    }
    Object.defineProperty(window, "spoken", { value: spoken });
    Object.defineProperty(window, "SpeechSynthesisUtterance", { value: FakeUtterance, configurable: true });
    Object.defineProperty(window, "speechSynthesis", {
      value: { speak: (utterance: FakeUtterance) => spoken.push(`${utterance.lang} ${utterance.text}`), cancel: () => {} },
      configurable: true,
    });
  });
}

const spoken = (page: Page) => page.evaluate(() => (window as unknown as { spoken: string[] }).spoken);
const item = (page: Page, text: string) => row(page, text).locator("xpath=..");
const readingBar = (page: Page) => page.locator("#reading-bar");

async function openItemMenu(page: Page, text: string, isMobile: boolean) {
  const bullet = row(page, text).locator(".bullet");
  if (isMobile) {
    const box = (await bullet.boundingBox())!;
    const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, pointerType: "touch", pointerId: 7, isPrimary: true, button: 0 };
    await bullet.dispatchEvent("pointerdown", at);
    await page.waitForTimeout(600);
    await bullet.dispatchEvent("pointerup", at);
  } else await bullet.click({ button: "right" });
  await expect(page.locator("#item-menu")).toBeVisible();
}

test.describe("reading an item aloud", { tag: "@phone" }, () => {
  test.beforeEach(async ({ page, isMobile }) => {
    await fakeVoice(page);
    await freshOutline(page, "Trip\n  Book the train\n  Pack\nHome");
    await openItemMenu(page, "Trip", isMobile);
    if (isMobile) await page.getByRole("button", { name: "More actions" }).tap();
    await choose(page.locator("#item-menu").getByRole("button", { name: "Read aloud" }), isMobile);
  });

  test("the item menu's Read aloud shows the reading bar and highlights the first item", async ({ page }) => {
    await expect(readingBar(page)).toBeVisible();
    await expect(readingBar(page).locator(".reading-label")).toHaveText("Trip");
    await expect(readingBar(page).locator(".reading-where")).toHaveText("Reading · 1 of 3");
    await expect(item(page, "Trip")).toHaveClass(/\breading\b/);
    expect(await spoken(page)).toEqual(["en-US Trip"]);
  });

  test("Skip highlights the next item; Stop hides the bar and the bottom bar comes back", async ({ page, isMobile }) => {
    await choose(readingBar(page).getByRole("button", { name: "Skip" }), isMobile);
    await expect(item(page, "Book the train")).toHaveClass(/\breading\b/);
    await expect(item(page, "Trip")).not.toHaveClass(/\breading\b/);
    expect(await spoken(page)).toEqual(["en-US Trip", "en-US Book the train"]);
    if (isMobile) await expect(page.locator("#page-bar")).toBeHidden();

    await choose(readingBar(page).getByRole("button", { name: "Stop" }), isMobile);
    await expect(readingBar(page)).toBeHidden();
    await expect(page.locator(".item.reading")).toHaveCount(0);
    if (isMobile) await expect(page.locator("#page-bar, #toolbar").filter({ visible: true })).toHaveCount(1);
  });
});

test("Read aloud in a markdown attachment's viewer speaks its heading first", { tag: "@phone" }, async ({ page, isMobile }) => {
  const plan = "# Release plan\n\nThe pin moves once CI is green.\n";
  await fakeVoice(page);
  await openWithFiles(page, `report\n  [plan.md](att:${hashOf(plan)})`, [plan]);
  await choose(page.locator(".item.attachment .att-label", { hasText: "plan.md" }), isMobile);
  await choose(page.locator(".viewer-bar").getByRole("button", { name: "Read aloud" }), isMobile);
  await expect(readingBar(page).locator(".reading-where")).toHaveText("Reading · plan.md");
  expect(await spoken(page)).toEqual(["en-US Release plan"]);
  await page.keyboard.press("Escape");
  await expect(readingBar(page)).toBeHidden();
});
