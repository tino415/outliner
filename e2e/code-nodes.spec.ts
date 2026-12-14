import { Page, expect, test } from "@playwright/test";
import { clickEnd, editor, expectOutline, freshOutline, outlineText, row, storedValue } from "./helpers";

async function storedNote(page: Page, id: string): Promise<string | undefined> {
  return (await storedValue(page, "doc"))?.items[id]?.note;
}

async function storedProperties(page: Page, id: string): Promise<Record<string, string> | undefined> {
  return (await storedValue(page, "doc"))?.items[id]?.properties;
}

function code(page: Page, title: string) {
  return row(page, title).locator(".note.code");
}

async function runCommand(page: Page, command: string) {
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type(`>${command}`);
  await page.keyboard.press("Enter");
}

async function focusedIsCode(page: Page): Promise<boolean> {
  return page.evaluate(() => document.activeElement?.classList.contains("code") ?? false);
}

test("typing in the code writes it raw as the note; Tab adds two spaces and Enter keeps the indentation", async ({ page }) => {
  await freshOutline(page, "snippet | ```js; ```\nnext");
  await code(page, "snippet").click();
  await page.keyboard.type("if (a) {");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type("go();");
  await page.keyboard.press("Enter");
  await page.keyboard.type("x");
  await expect.poll(() => code(page, "snippet").evaluate((element) => element.textContent)).toBe("if (a) {\n  go();\n  x");
  await expect.poll(() => storedNote(page, "i0")).toBe("if (a) {\n  go();\n  x");
  await expectOutline(page, "snippet\nnext");
});

test("code holding a heading and a list line gets no children when it is left", async ({ page }) => {
  await freshOutline(page, "snippet | ```md; ```\nnext");
  await code(page, "snippet").click();
  await page.keyboard.type("# heading");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- item");
  await editor(page, "next").click();
  await expectOutline(page, "snippet\nnext");
  await expect.poll(() => storedNote(page, "i0")).toBe("# heading\n- item");
  await expect(code(page, "snippet")).toHaveText("# heading\n- item");
});

test("typing a #tag in the code opens no completion list", async ({ page }) => {
  await freshOutline(page, "tagged #tagline\nsnippet | ```sh; ```");
  await code(page, "snippet").click();
  await page.keyboard.type("#tag");
  await expect(page.locator(".completion")).toBeHidden();
  await editor(page, "tagged").click();
  await expect.poll(() => storedNote(page, "i1")).toBe("#tag");
});

test("Code block turns an empty item into a code node", async ({ page }) => {
  await freshOutline(page, "First");
  await clickEnd(page, "First");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+Shift+e");
  await expect(page.locator(".item.code-node")).toHaveCount(1);
  await expect.poll(() => outlineText(page)).toBe("First\n");
  expect(await focusedIsCode(page)).toBe(true);
  await page.keyboard.type("ls");
  await expect(page.locator(".item.code-node .note.code")).toHaveText("ls");
});

test("Code block on a titled item adds a code child, from the title and from the note alike", async ({ page }) => {
  await freshOutline(page, "titled\nnoted | a sentence");
  await clickEnd(page, "titled");
  await page.keyboard.press("ControlOrMeta+Shift+e");
  await expectOutline(page, "titled\n  \nnoted");
  expect(await focusedIsCode(page)).toBe(true);
  await page.keyboard.type("echo");

  await row(page, "noted").locator(".note").click();
  await page.keyboard.press("ControlOrMeta+Shift+e");
  await expect.poll(() => outlineText(page)).toBe("titled\n  \nnoted\n  ");
  await expect(row(page, "noted").locator(".note").first()).toHaveText("a sentence");
  await expect(page.locator(".item.code-node")).toHaveCount(2);
});

test("a title of ```sh and Enter make a code node with the language sh", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, "First");
  await clickEnd(page, "First");
  await page.keyboard.press("Enter");
  await page.keyboard.type("```sh");
  await page.keyboard.press("Enter");
  await expect(page.locator(".item.code-node .code-language")).toHaveText("sh");
  await expect.poll(() => outlineText(page)).toBe("First\n");
  expect(await focusedIsCode(page)).toBe(true);
  await expect.poll(() => storedValue(page, "doc").then((doc) => Object.values(doc!.items).some((item: any) => item.note === "" && item.properties?.language === "sh"))).toBe(true);
});

test("a folded four-line js node shows its language and line count", async ({ page }) => {
  await freshOutline(page, "snippet | ```js; a; b; c; d; ```");
  await expect(code(page, "snippet")).toBeVisible();
  await row(page, "snippet").locator(".toggle").click();
  await expect(row(page, "snippet").locator(".fold-count")).toHaveText("js · 4 lines");
  await expect(code(page, "snippet")).toBeHidden();
});

test("the language picker sets a language from the list and a typed one, and text clears it", async ({ page }) => {
  await freshOutline(page, "other | ```sh; ls; ```\nsnippet | ```js; x; ```");
  const language = row(page, "snippet").locator(".code-language");
  await expect(language).toHaveText("js");

  await language.click();
  await expect(page.locator("#palette input")).toHaveAttribute("placeholder", "Language…");
  await page.locator("#palette li", { hasText: /^sh$/ }).click();
  await expect(language).toHaveText("sh");

  await language.click();
  await page.keyboard.type("nix");
  await page.keyboard.press("Enter");
  await expect(language).toHaveText("nix");
  await expect.poll(() => storedProperties(page, "i1")).toEqual({ type: "code", language: "nix" });

  await language.click();
  await page.locator("#palette li", { hasText: /^text$/ }).click();
  await expect(language).toHaveText("text");
  await expect.poll(() => storedProperties(page, "i1")).toEqual({ type: "code" });
});

test("Move code blocks to children moves two blocks in order, and one undo brings the note back", async ({ page }) => {
  const note = "What it prints.\n```\nrefused\n```\nThen:\n```sh\nnpm test\n```";
  await freshOutline(page, `errors | ${note.replaceAll("\n", "; ")}`);
  await clickEnd(page, "errors");
  await runCommand(page, "Move code blocks to children");
  await expect.poll(() => outlineText(page)).toBe("errors\n  \n  ");
  await expect(row(page, "errors").locator(":scope > .body .note")).toHaveText("What it prints.\nThen:");
  await expect(page.locator(".item.code-node .note.code")).toHaveText(["refused", "npm test"]);
  await expect(page.locator(".item.code-node .code-language")).toHaveText(["text", "sh"]);

  await page.keyboard.press("ControlOrMeta+z");
  await expectOutline(page, "errors");
  await expect.poll(() => storedNote(page, "i0")).toBe(note);
});

test("a ``` line typed inside the code stays code, and the item stays a code node when it is left", async ({ page }) => {
  await freshOutline(page, "snippet | ```md; Example:; ```\nnext");
  await code(page, "snippet").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("```");
  await expect(page.locator(".item.code-node")).toHaveCount(1);
  await editor(page, "next").click();
  await expect(code(page, "snippet")).toHaveText("Example:\n```");
  await expect.poll(() => storedNote(page, "i0")).toBe("Example:\n```");
  await expect.poll(() => storedProperties(page, "i0")).toEqual({ type: "code", language: "md" });
});

test("Code block on a code node makes it an ordinary item whose note is the code", async ({ page }) => {
  await freshOutline(page, "snippet | ```sh; npm test; ```\nnext");
  await code(page, "snippet").click();
  await page.keyboard.press("ControlOrMeta+Shift+e");
  await expect(page.locator(".item.code-node")).toHaveCount(0);
  await expect(row(page, "snippet").locator(".note")).toHaveText("npm test");
  await expect.poll(() => storedProperties(page, "i0")).toEqual({});
});

test("a note typed as one closed block becomes a code node when it is left", async ({ page }) => {
  await freshOutline(page, "snippet\nnext");
  await clickEnd(page, "snippet");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("```js\nrun();\n```");
  await editor(page, "next").click();
  await expect(code(page, "snippet")).toHaveText("run();");
  await expect.poll(() => storedNote(page, "i0")).toBe("run();");
  await expect.poll(() => storedProperties(page, "i0")).toEqual({ type: "code", language: "js" });
});

test("Backspace in empty code makes the item an ordinary one, the caret in its title", async ({ page }) => {
  await freshOutline(page, "snippet | ```js; ```\nnext");
  await code(page, "snippet").click();
  await page.keyboard.press("Backspace");
  await expect(page.locator(".item.code-node")).toHaveCount(0);
  await expect.poll(() => storedNote(page, "i0")).toBe("");
  await expect.poll(() => storedProperties(page, "i0")).toEqual({});
  await page.keyboard.type("!");
  await expectOutline(page, "snippet!\nnext");
});
