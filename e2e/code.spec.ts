import { expect, test } from "@playwright/test";
import { freshOutline, row } from "./helpers";

test("a code block in a note shows its code without fences or formatting, and in full", async ({ page }) => {
  await freshOutline(page, "s | The loop:; ```; *not italic* #nottag; 1; 2; 3; 4; ```");
  const code = row(page, "s").locator(".note .code-block code");
  await expect(code).toHaveText("*not italic* #nottag\n1\n2\n3\n4");
  await expect(row(page, "s").locator(".note .md").first()).toBeHidden();
  await expect(row(page, "s").locator(".note .tag")).toHaveCount(0);
  const box = await code.boundingBox();
  expect(box!.height).toBeGreaterThan(80);
});
