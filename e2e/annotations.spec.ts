import { Page, expect } from "@playwright/test";
import { FileContent, fileRow, openWithFiles, test } from "./attached-files";
import { choose, storedValue } from "./helpers";

const PLAN = `# Plan: sync conflicts

Two devices edit the same item while offline. The server keeps the newest edit.

## Retries

A failed push is retried three times, a second apart. A pull that fails is not retried.

${"lorem ipsum ".repeat(60)}
`;

const LOG = `push failed\nretried three times\npull failed\n${"lorem ipsum ".repeat(60)}\n`;

const ATTACHMENT_ITEM = "i1";

interface StoredItem {
  id: string;
  text: string;
  parent: string | null;
  completed: boolean;
  properties?: Record<string, string>;
}

const strip = (page: Page) => page.locator(".annotation-strip");
const shownView = (page: Page) => page.locator(".viewer-markdown:not([hidden]), .viewer-text:not([hidden])");

async function openFile(page: Page, name: string, content: FileContent, isMobile: boolean): Promise<void> {
  await openWithFiles(page, `report\n  ${fileRow(name)}`, { [name]: content });
  await reopen(page, name, isMobile);
}

async function reopen(page: Page, name: string, isMobile: boolean): Promise<void> {
  await choose(page.locator(".item.attachment .att-label", { hasText: name }), isMobile);
  await expect(shownView(page)).toBeVisible();
}

/** Selects `length` characters of the shown file from where `words` start, as a reader's drag would. */
async function select(page: Page, words: string, length = words.length): Promise<void> {
  await shownView(page).evaluate(
    (view, { words, length }) => {
      const walker = document.createTreeWalker(view, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        const at = node.data.indexOf(words);
        if (at === -1) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + length);
        getSelection()!.removeAllRanges();
        getSelection()!.addRange(range);
        return;
      }
      throw new Error(`"${words}" is not shown`);
    },
    { words, length },
  );
}

async function comment(page: Page, words: string, text: string, isMobile: boolean): Promise<void> {
  await select(page, words);
  await choose(strip(page).getByRole("button", { name: /Annotate/ }), isMobile);
  await page.locator(".annotation-input").fill(text);
  await choose(strip(page).getByRole("button", { name: "Save" }), isMobile);
  await expect(strip(page)).toBeHidden();
}

async function storedComments(page: Page): Promise<StoredItem[]> {
  const doc = await storedValue<{ items: Record<string, StoredItem> }>(page, "doc");
  return Object.values(doc?.items ?? {}).filter((item) => item.properties?.type === "annotation");
}

async function closeViewer(page: Page, isMobile: boolean): Promise<void> {
  await choose(page.locator(".viewer-close"), isMobile);
  await expect(page.locator(".viewer")).toHaveCount(0);
}

test.describe("a comment on an attached file", { tag: "@phone" }, () => {
  test("starts from selected words and is kept as a child of the file's item, highlighted when the file opens again", async ({ page, isMobile }) => {
    await openFile(page, "plan.md", PLAN, isMobile);
    await expect(strip(page)).toBeHidden();
    await select(page, "retried three times");
    await expect(strip(page)).toBeVisible();
    await expect(strip(page)).toContainText("Annotate");
    await expect(strip(page).locator(".annotation-words")).toHaveText("“retried three times”");

    await choose(strip(page).getByRole("button", { name: /Annotate/ }), isMobile);
    await expect(strip(page).locator(".annotation-passage")).toHaveText("“retried three times”");
    await expect(page.locator(".annotation-input")).toBeFocused();
    await page.locator(".annotation-input").fill("Why three? The phone is offline for hours");
    await choose(strip(page).getByRole("button", { name: "Save" }), isMobile);

    await expect.poll(() => storedComments(page)).toMatchObject([{ text: "Why three? The phone is offline for hours", parent: ATTACHMENT_ITEM, completed: false, properties: { type: "annotation", on: "retried three times" } }]);
    await expect(page.locator(".viewer")).toHaveCount(1);
    await expect(page.locator(".viewer-markdown mark")).toHaveText("retried three times");

    await closeViewer(page, isMobile);
    await expect(page.locator(".item.annotation .type-field.annotation")).toHaveText("retried three times");
    await reopen(page, "plan.md", isMobile);
    await expect(page.locator(".viewer-markdown mark")).toHaveText("retried three times");
    await choose(page.locator(".viewer-source"), isMobile);
    await expect(page.locator(".viewer-text mark")).toHaveText("retried three times");
  });

  test("on a file opened in a mirror goes under the file itself", async ({ page, isMobile }) => {
    await openWithFiles(page, `report\n  ${fileRow("plan.md")}\nagain | :mirror: i0`, { "plan.md": PLAN });
    await choose(page.locator(".item.mirror .att-label", { hasText: "plan.md" }), isMobile);
    await expect(shownView(page)).toBeVisible();
    await comment(page, "retried three times", "Why three?", isMobile);
    await expect.poll(() => storedComments(page)).toMatchObject([{ text: "Why three?", parent: ATTACHMENT_ITEM }]);
  });

  test("a tap on a highlight shows its comment, and Resolve completes it and drops the highlight", async ({ page, isMobile }) => {
    await openFile(page, "plan.md", PLAN, isMobile);
    await comment(page, "retried three times", "Why three?", isMobile);

    await choose(page.locator(".viewer-markdown mark"), isMobile);
    await expect(strip(page).locator(".annotation-comment")).toHaveText("Why three?");
    await expect(strip(page).getByRole("button")).toHaveText(["Resolve", "Zoom in", "Close"]);
    await choose(strip(page).getByRole("button", { name: "Resolve" }), isMobile);

    await expect.poll(() => storedComments(page)).toMatchObject([{ text: "Why three?", completed: true }]);
    await expect(page.locator(".viewer mark")).toHaveCount(0);
    await expect(strip(page)).toBeHidden();
  });

  test("Zoom in closes the file and opens the comment as the page", async ({ page, isMobile }) => {
    await openFile(page, "plan.md", PLAN, isMobile);
    await comment(page, "retried three times", "Why three?", isMobile);

    await choose(page.locator(".viewer-markdown mark"), isMobile);
    await choose(strip(page).getByRole("button", { name: "Zoom in" }), isMobile);

    await expect(page.locator(".viewer")).toHaveCount(0);
    await expect(page.locator("#title")).toHaveText("Why three?");
    const [saved] = await storedComments(page);
    await expect(page).toHaveURL(new RegExp(`#/${saved.id}$`));
  });

  test("Esc in the field drops the comment and leaves the file open", async ({ page, isMobile }) => {
    await openFile(page, "plan.md", PLAN, isMobile);
    await select(page, "retried three times");
    await choose(strip(page).getByRole("button", { name: /Annotate/ }), isMobile);
    await page.locator(".annotation-input").fill("never kept");
    await page.keyboard.press("Escape");

    await expect(strip(page)).toBeHidden();
    await expect(page.locator(".viewer")).toHaveCount(1);
    await expect(page.locator(".viewer mark")).toHaveCount(0);
    expect(await storedComments(page)).toEqual([]);
  });

  test("Back in the field drops the comment and leaves the file open, and Back again closes it", async ({ page, isMobile }) => {
    await openFile(page, "plan.md", PLAN, isMobile);
    await select(page, "retried three times");
    await choose(strip(page).getByRole("button", { name: /Annotate/ }), isMobile);
    await page.goBack();

    await expect(strip(page)).toBeHidden();
    await expect(page.locator(".viewer")).toHaveCount(1);
    await page.goBack();
    await expect(page.locator(".viewer")).toHaveCount(0);
  });

  test("the close button while writing closes the file and leaves no step of it in Back", async ({ page, isMobile }) => {
    await openFile(page, "plan.md", PLAN, isMobile);
    await select(page, "retried three times");
    await choose(strip(page).getByRole("button", { name: /Annotate/ }), isMobile);
    await closeViewer(page, isMobile);

    await expect.poll(() => page.evaluate(() => history.state?.viewer ?? null)).toBeNull();
    await reopen(page, "plan.md", isMobile);
    await page.goBack();
    await expect(page.locator(".viewer")).toHaveCount(0);
  });

  test("a tap on a highlight while writing keeps the comment being written", async ({ page, isMobile }) => {
    await openFile(page, "plan.md", PLAN, isMobile);
    await comment(page, "newest edit", "Whose clock?", isMobile);
    await select(page, "retried three times");
    await choose(strip(page).getByRole("button", { name: /Annotate/ }), isMobile);
    await page.locator(".annotation-input").fill("half written");
    await choose(page.locator(".viewer-markdown mark", { hasText: "newest edit" }), isMobile);

    await expect(page.locator(".annotation-input")).toHaveValue("half written");
    await expect(strip(page).locator(".annotation-passage")).toHaveText("“retried three times”");
  });

  test("a selection over 500 characters is refused with a toast", async ({ page, isMobile }) => {
    await openFile(page, "plan.md", PLAN, isMobile);
    await select(page, "lorem ipsum", 501);
    await choose(strip(page).getByRole("button", { name: /Annotate/ }), isMobile);

    await expect(page.locator("#toast")).toHaveText("Select at most 500 characters");
    await expect(page.locator(".annotation-input")).toHaveCount(0);
  });

  test("words that occur more than once are widened before the comment is saved", async ({ page, isMobile }) => {
    await openFile(page, "plan.md", PLAN, isMobile);
    await select(page, "retried.");
    await expect(strip(page).locator(".annotation-words")).toHaveText("“retried.”");
    await select(page, "retried");
    await expect(strip(page).locator(".annotation-words")).toHaveText("“retried three”");
  });

  test("a text file takes comments the same way", async ({ page, isMobile }) => {
    await openFile(page, "sync.log", LOG, isMobile);
    await comment(page, "retried three times", "Why three?", isMobile);

    await expect.poll(() => storedComments(page)).toMatchObject([{ parent: ATTACHMENT_ITEM, properties: { type: "annotation", on: "retried three times" } }]);
    await closeViewer(page, isMobile);
    await reopen(page, "sync.log", isMobile);
    await expect(page.locator(".viewer-text mark")).toHaveText("retried three times");
  });
});

test("Ctrl or Cmd J then E starts a comment on the selected words, and Enter keeps it", async ({ page }) => {
  await openFile(page, "plan.md", PLAN, false);
  await select(page, "retried three times");
  await expect(strip(page).locator(".annotation-keys")).not.toBeEmpty();
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("e");
  await expect(page.locator(".annotation-input")).toBeFocused();
  await page.keyboard.type("Why three?");
  await page.keyboard.press("Enter");

  await expect.poll(() => storedComments(page)).toMatchObject([{ text: "Why three?", properties: { type: "annotation", on: "retried three times" } }]);
  await expect(page.locator(".viewer-markdown mark")).toHaveText("retried three times");
  await expect(page.locator(".viewer")).toHaveCount(1);
});

test("Ctrl or Cmd J then E in a file that takes no comments says where it works", async ({ page }) => {
  const picture = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
  await openWithFiles(page, `report\n  ${fileRow("dot.png")}`, { "dot.png": picture });
  await page.locator(".item.attachment .att-image").dispatchEvent("click");
  await expect(page.locator(".viewer img")).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("e");

  await expect(page.locator("#toast")).toHaveText("Annotate works in an open markdown, text or HTML file");
  await expect(page.locator(".viewer")).toHaveCount(1);
});
