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
  await freshOutline(page, "Quotes | :query: is:quote\nNotes\n  said x | :type: quote\n  plain\n  said y | :type: quote; :source: review\n  other | :type: other");
  await page.goto("./#/i0");
  await expect(page.locator("#agenda .agenda-item .text")).toHaveText(["said x", "said y"]);
  await expect(page.locator("#agenda .agenda-item.quote .type-field")).toHaveText(["review"]);
});
