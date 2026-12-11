import { Page, expect, test } from "@playwright/test";
import { clickEnd, freshOutline, storedValue } from "./helpers";

function quoteItem(page: Page, text: string) {
  return page.locator(".tree .item").filter({ has: page.locator(":scope > .row .text", { hasText: text }) });
}

async function storedProperties(page: Page, text: string): Promise<Record<string, string> | undefined> {
  const doc = await storedValue(page, "doc");
  return Object.values<{ text: string; properties?: Record<string, string> }>(doc?.items ?? {}).find((item) => item.text === text)?.properties;
}

test("a quote shows the “ bullet and its source under the words, with no type or source chip", { tag: "@phone" }, async ({ page }, info) => {
  await page.clock.setFixedTime(new Date(2026, 11, 9, 12));
  await freshOutline(page, "Todo\n  not x | :type: quote; :source: 2026-11-30, payout review; :effort: 5m\n  not y either | :type: quote\n  plain");
  const quote = quoteItem(page, "not x");
  await expect(quote).toHaveClass(/\bquote\b/);
  await expect(quote.locator(":scope > .row > .bullet .quote-mark")).toHaveText("“");
  await expect(quote.locator(":scope > .row .type-field")).toHaveText("2026-11-30, payout review");
  await expect(quote.locator(":scope > .row .type-field .date")).toHaveCount(0);
  await expect(quote.locator(":scope > .row .props .prop-chip")).toHaveText(["effort 5m"]);
  await expect(quoteItem(page, "not y either")).toHaveClass(/\bquote\b/);
  await expect(quoteItem(page, "plain")).not.toHaveClass(/\bquote\b/);
  await page.screenshot({ path: info.outputPath(`${info.project.name}-quotes.png`) });
});

test("a click on a quote's source edits the source", async ({ page }) => {
  await freshOutline(page, "not x | :type: quote; :source: payout review");
  await quoteItem(page, "not x").locator(".type-field").click();
  await expect(page.locator("#palette input")).toHaveAttribute("placeholder", "source: payout review");
  await page.keyboard.type("design review");
  await page.keyboard.press("Enter");
  await expect(quoteItem(page, "not x").locator(".type-field")).toHaveText("design review");
});

test("> and a space typed in an empty item make it a quote", async ({ page }) => {
  await freshOutline(page, "First");
  await clickEnd(page, "First");
  await page.keyboard.press("Enter");
  await page.keyboard.type("> ");
  await page.keyboard.type("said so");
  await expect.poll(() => storedProperties(page, "said so")).toEqual({ type: "quote" });
  await expect(quoteItem(page, "said so")).toHaveClass(/\bquote\b/);
});

test("Quote in the / commands turns an item into a quote and back", async ({ page }) => {
  await freshOutline(page, "said so");
  await clickEnd(page, "said so");
  await page.keyboard.type(" /quote");
  await page.keyboard.press("Enter");
  await expect.poll(() => storedProperties(page, "said so ")).toEqual({ type: "quote" });
  await page.keyboard.type("/quote");
  await page.keyboard.press("Enter");
  await expect.poll(() => storedProperties(page, "said so ")).toEqual({});
});

test("is:quote in a query view lists exactly the quote items", async ({ page }) => {
  await freshOutline(page, "Quotes | :type: query; :query: is:quote\nNotes\n  said x | :type: quote\n  plain\n  said y | :type: quote; :source: review\n  other | :type: other");
  await page.goto("./#/i0");
  await expect(page.locator("#listing .listed-item .text")).toHaveText(["said x", "said y"]);
  await expect(page.locator("#listing .listed-item.quote .type-field")).toHaveText(["review"]);
});

test("a folded quote shows its count beside the words and its source under them", async ({ page }) => {
  await freshOutline(page, "said x | :type: quote; :source: review\n  under it");
  const quote = quoteItem(page, "said x");
  await quote.locator(":scope > .row > .toggle").click();
  const words = (await quote.locator(":scope > .row .text").boundingBox())!;
  const count = (await quote.locator(":scope > .row .fold-count").boundingBox())!;
  const source = (await quote.locator(":scope > .row .type-field").boundingBox())!;
  expect(count.y).toBeLessThan(words.y + words.height);
  expect(source.y).toBeGreaterThanOrEqual(words.y + words.height - 1);
});

test("a quote card on a board has the quote's box, with its source under the words", async ({ page }, info) => {
  await freshOutline(page, "Project\n  To do\n    said x | :type: quote; :source: review\n    plain\n      said y | :type: quote; :source: standup");
  await page.locator(".row").filter({ hasText: "Project" }).first().locator(".bullet").click();
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("b");
  for (const [selector, text, source] of [
    [".board-card", "said x", "review"],
    [".board-child", "said y", "standup"],
  ]) {
    const item = page.locator(selector).filter({ has: page.locator(":scope > .row > .text", { hasText: text }) });
    await expect(item).toHaveClass(/\bquote\b/);
    const words = (await item.locator(":scope > .row > .text").boundingBox())!;
    const field = item.locator(":scope > .row > .type-field");
    await expect(field).toHaveText(source);
    expect((await field.boundingBox())!.x).toBeCloseTo(words.x, 0);
  }
  await page.locator("#board").screenshot({ path: info.outputPath(`${info.project.name}-quote-cards.png`) });
});
