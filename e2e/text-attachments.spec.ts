import { Page, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { FileContent, hashOf, openWithFiles, test } from "./attached-files";

const MARKUP = `<b>bold</b> & <script>window.ran = 1</script>\nsecond line`;
const CRLF = "one\r\ntwo\r\n";
const NOT_UTF8 = new Uint8Array([0x68, 0x69, 0xc3, 0x28, 0x0a]);
const WITH_NUL = "before\0after";
const LARGEST_SHOWN = "a".repeat(1_000_000);
const TOO_LARGE = "a".repeat(1_000_001);

const childOf = (name: string, content: FileContent) => `[${name}](att:${hashOf(content)})`;
const label = (page: Page, name: string) => page.locator(".item.attachment .att-label", { hasText: name });
const shown = (page: Page) => page.locator(".viewer-text");

async function openText(page: Page, name: string, content: FileContent): Promise<void> {
  await openWithFiles(page, `report\n  ${childOf(name, content)}`, [content]);
  await label(page, name).click();
  await expect(shown(page)).toBeVisible();
}

async function expectDownloadOnClick(page: Page, name: string): Promise<void> {
  const download = page.waitForEvent("download");
  await label(page, name).click();
  expect((await download).suggestedFilename()).toBe(name);
  await expect(page.locator(".viewer")).toHaveCount(0);
}

async function recordClipboard(page: Page) {
  await page.addInitScript(() => {
    const written: string[] = [];
    (window as unknown as { written: string[] }).written = written;
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text: string) => void written.push(text) }, configurable: true });
  });
}

async function holdBlobReads(page: Page) {
  await page.addInitScript(() => {
    const held = window as unknown as { readsWaiting: number; releaseReads: () => void };
    let release: () => void = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    held.readsWaiting = 0;
    held.releaseReads = () => release();
    const read = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = async function (this: Blob) {
      held.readsWaiting += 1;
      await released;
      return read.call(this);
    };
  });
}

test.describe("an attached text file", { tag: "@keys" }, () => {
  test("opens as plain text with the text focused", async ({ page }) => {
    await openText(page, "notes.txt", MARKUP);
    expect(await shown(page).evaluate((pre) => pre.textContent)).toBe(MARKUP);
    await expect(page.locator(".viewer b, .viewer script, .viewer iframe")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { ran?: number }).ran)).toBeUndefined();
    await expect(page.locator(".viewer-name")).toHaveText("notes.txt");
    await expect(shown(page)).toBeFocused();
  });

  test("a file with an unknown extension opens when its content is text", async ({ page }) => {
    await openText(page, "run.output", MARKUP);
    expect(await shown(page).evaluate((pre) => pre.textContent)).toBe(MARKUP);
  });

  test("a file that is not UTF-8 downloads and opens no viewer", async ({ page }) => {
    await openWithFiles(page, `report\n  ${childOf("latin.txt", NOT_UTF8)}`, [NOT_UTF8]);
    await expectDownloadOnClick(page, "latin.txt");
  });

  test("a text file with a NUL character downloads and opens no viewer", async ({ page }) => {
    await openWithFiles(page, `report\n  ${childOf("nul.txt", WITH_NUL)}`, [WITH_NUL]);
    await expectDownloadOnClick(page, "nul.txt");
  });

  test("a text file of 1,000,000 bytes opens and one of 1,000,001 downloads", async ({ page }) => {
    await openWithFiles(page, `report\n  ${childOf("largest.txt", LARGEST_SHOWN)}\n  ${childOf("too-large.txt", TOO_LARGE)}`, [LARGEST_SHOWN, TOO_LARGE]);
    await label(page, "largest.txt").click();
    await expect(shown(page)).toBeVisible();
    expect(await shown(page).evaluate((pre) => pre.textContent!.length)).toBe(1_000_000);
    await page.locator(".viewer-close").click();
    await expect(page.locator(".viewer")).toHaveCount(0);
    await expectDownloadOnClick(page, "too-large.txt");
  });

  test("Copy puts the file's text on the clipboard and reads Copied for two seconds", async ({ page }) => {
    await recordClipboard(page);
    await openText(page, "lines.txt", CRLF);
    const copy = page.locator(".viewer-copy");
    await expect(copy).toHaveText("Copy");
    await copy.click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { written: string[] }).written.at(-1))).toBe(CRLF);
    await expect(copy).toHaveText("Copied");
    await page.waitForTimeout(1500);
    await expect(copy).toHaveText("Copied", { timeout: 0 });
    await expect(copy).toHaveText("Copy");
  });

  test("Copy keeps \\r\\n when the page has no navigator.clipboard", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
      const copied: string[] = [];
      (window as unknown as { copied: string[] }).copied = copied;
      addEventListener("copy", (event) => copied.push(event.clipboardData!.getData("text/plain")));
    });
    await openText(page, "lines.txt", CRLF);
    await page.locator(".viewer-copy").click();
    expect(await page.evaluate(() => (window as unknown as { copied: string[] }).copied)).toEqual([CRLF]);
    await expect(page.locator(".viewer-copy")).toHaveText("Copied");
  });

  for (const [way, interrupt] of [
    ["Escape", (page: Page) => page.keyboard.press("Escape")],
    ["a page change", (page: Page) => page.evaluate(() => (location.hash = "#/i1"))],
  ] as const) {
    test(`${way} while the file is read opens no viewer`, async ({ page }) => {
      await holdBlobReads(page);
      await openWithFiles(page, `report\n  ${childOf("notes.txt", MARKUP)}`, [MARKUP]);
      await label(page, "notes.txt").click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { readsWaiting: number }).readsWaiting)).toBeGreaterThan(0);
      await interrupt(page);
      await page.evaluate(() => (window as unknown as { releaseReads: () => void }).releaseReads());
      await page.waitForTimeout(500);
      await expect(page.locator(".viewer")).toHaveCount(0);
    });
  }

  test("Wrap is on when the viewer opens, and the switch turns it off for that file", async ({ page }) => {
    await openText(page, "notes.txt", MARKUP);
    const wrap = page.locator(".viewer-wrap");
    await expect(wrap).toHaveAttribute("aria-pressed", "true");
    await expect(shown(page)).toHaveCSS("white-space", "pre-wrap");
    await wrap.click();
    await expect(wrap).toHaveAttribute("aria-pressed", "false");
    await expect(shown(page)).toHaveCSS("white-space", "pre");
    await page.locator(".viewer-close").click();
    await expect(page.locator(".viewer")).toHaveCount(0);
    await label(page, "notes.txt").click();
    await expect(shown(page)).toHaveCSS("white-space", "pre-wrap");
    await expect(page.locator(".viewer-wrap")).toHaveAttribute("aria-pressed", "true");
  });

  for (const [way, close] of [
    ["Close", (page: Page) => page.locator(".viewer-close").click()],
    ["Escape", (page: Page) => page.keyboard.press("Escape")],
    ["Back", (page: Page) => page.goBack()],
  ] as const) {
    test(`closes on ${way} and keeps the address`, async ({ page }) => {
      await openText(page, "notes.txt", MARKUP);
      const address = page.url();
      await close(page);
      await expect(page.locator(".viewer")).toHaveCount(0);
      expect(page.url()).toBe(address);
      await expect(page.locator(".item.attachment")).toBeVisible();
    });
  }

  test("keys pressed while it is open do not reach the outline behind it", async ({ page }) => {
    await openText(page, "notes.txt", MARKUP);
    await page.keyboard.press("?");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(shown(page)).toBeFocused();
  });

  test("keys pressed after a click on the bar do not reach the outline behind it", async ({ page }) => {
    await openText(page, "notes.txt", MARKUP);
    await page.locator(".viewer-name").click();
    await page.keyboard.press("?");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  });

  test("Mod+A selects the file's text alone", async ({ page }) => {
    await openText(page, "notes.txt", MARKUP);
    await page.keyboard.press("ControlOrMeta+a");
    expect(await page.evaluate(() => getSelection()?.toString())).toBe(MARKUP);
  });

  test("Mod+A after a click on the bar still selects the file's text alone", async ({ page }) => {
    await openText(page, "notes.txt", MARKUP);
    await page.locator(".viewer-name").click();
    await page.keyboard.press("ControlOrMeta+a");
    expect(await page.evaluate(() => getSelection()?.toString())).toBe(MARKUP);
  });

  test("Download saves the attached file unchanged", async ({ page }) => {
    await openText(page, "lines.txt", CRLF);
    const download = page.waitForEvent("download");
    await page.locator(".viewer-download").click();
    expect((await download).suggestedFilename()).toBe("lines.txt");
    expect(readFileSync(await (await download).path()).toString()).toBe(CRLF);
  });

  test("a link to it written in a note downloads it and opens no viewer", async ({ page }) => {
    await openWithFiles(page, `report | see ${childOf("notes.txt", MARKUP)}`, [MARKUP]);
    const download = page.waitForEvent("download");
    await page.locator(".note .att-label").click();
    expect((await download).suggestedFilename()).toBe("notes.txt");
    await expect(page.locator(".viewer")).toHaveCount(0);
  });
});

const RELEASE_NOTES = [
  "---",
  "name: release-notes",
  "---",
  "",
  "# Release notes",
  "",
  "See [Upgrading](#upgrading) below, or the [tracking issue](https://github.com/example/repo/issues/42).",
  "",
  ...Array.from({ length: 60 }, (_, index) => `Paragraph ${index + 1} of the changes.\n`),
  "## Upgrading",
  "",
  "1. Stop the service",
  "2. Run `outline migrate --to 12`",
  "",
  ...Array.from({ length: 30 }, (_, index) => `After the upgrade ${index + 1}.\n`),
  "",
  "<script>window.ran = 1</script>",
].join("\n");

const rendered = (page: Page) => page.locator(".viewer-markdown");
const sourceSwitch = (page: Page) => page.locator(".viewer-source");

async function openMarkdown(page: Page, name = "release-notes.md"): Promise<void> {
  await openWithFiles(page, `report\n  ${childOf(name, RELEASE_NOTES)}`, [RELEASE_NOTES]);
  await label(page, name).click();
  await expect(rendered(page)).toBeVisible();
}

test.describe("an attached markdown file", { tag: "@keys" }, () => {
  test("opens rendered with its heading shown and nothing run", async ({ page }) => {
    await openMarkdown(page);
    await expect(rendered(page).locator("h1")).toHaveText("Release notes");
    await expect(rendered(page).locator("pre.front-matter")).toHaveText("name: release-notes");
    await expect(rendered(page)).toContainText("<script>window.ran = 1</script>");
    await expect(page.locator(".viewer script")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { ran?: number }).ran)).toBeUndefined();
    await expect(rendered(page)).toBeFocused();
    await expect(shown(page)).toBeHidden();
    await expect(sourceSwitch(page)).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator(".viewer-wrap")).toBeHidden();
  });

  test("Source shows the file's text and Wrap, and pressed again shows it rendered", async ({ page }) => {
    await openMarkdown(page);
    await sourceSwitch(page).click();
    await expect(sourceSwitch(page)).toHaveAttribute("aria-pressed", "true");
    await expect(rendered(page)).toBeHidden();
    expect(await shown(page).evaluate((pre) => pre.textContent)).toBe(RELEASE_NOTES);
    await expect(shown(page)).toBeFocused();
    await expect(page.locator(".viewer-wrap")).toBeVisible();
    await expect(page.locator(".viewer-bar button")).toHaveText(["Read aloud", "Source", "Wrap", "Copy", "Download", ""]);
    await sourceSwitch(page).click();
    await expect(rendered(page)).toBeVisible();
    await expect(page.locator(".viewer-wrap")).toBeHidden();
  });

  test("Copy in the rendered view puts the source on the clipboard", async ({ page }) => {
    await recordClipboard(page);
    await openMarkdown(page);
    await page.locator(".viewer-copy").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { written: string[] }).written.at(-1))).toBe(RELEASE_NOTES);
  });

  test("Mod+A selects the text of the view shown", async ({ page }) => {
    await openMarkdown(page);
    await page.keyboard.press("ControlOrMeta+a");
    const selected = await page.evaluate(() => getSelection()!.toString());
    expect(selected).toContain("Release notes");
    expect(selected).not.toContain("# Release notes");
    await sourceSwitch(page).click();
    await page.keyboard.press("ControlOrMeta+a");
    expect(await page.evaluate(() => getSelection()?.toString())).toBe(RELEASE_NOTES);
  });

  test("an anchor link scrolls to its heading, and Back then closes the viewer", async ({ page }) => {
    await openMarkdown(page);
    const address = page.url();
    await rendered(page).getByRole("link", { name: "Upgrading" }).click();
    const heading = rendered(page).locator("h2", { hasText: "Upgrading" });
    await expect.poll(() => heading.evaluate((h2) => Math.abs(h2.getBoundingClientRect().top - h2.parentElement!.getBoundingClientRect().top))).toBeLessThan(1);
    expect(page.url()).toBe(address);
    await page.goBack();
    await expect(page.locator(".viewer")).toHaveCount(0);
    expect(page.url()).toBe(address);
  });

  test("an external link opens in a new tab", async ({ page }) => {
    await openMarkdown(page);
    const link = rendered(page).getByRole("link", { name: "tracking issue" });
    await expect(link).toHaveAttribute("href", "https://github.com/example/repo/issues/42");
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  test("each view keeps its scroll while the viewer is open", async ({ page }) => {
    await openMarkdown(page);
    await rendered(page).evaluate((article) => (article.scrollTop = 300));
    await sourceSwitch(page).click();
    await shown(page).evaluate((pre) => (pre.scrollTop = 120));
    await sourceSwitch(page).click();
    expect(await rendered(page).evaluate((article) => article.scrollTop)).toBe(300);
    await sourceSwitch(page).click();
    expect(await shown(page).evaluate((pre) => pre.scrollTop)).toBe(120);
  });

  test("a mermaid block draws its diagram, and a mistake keeps the code with Mermaid's message", async ({ page }) => {
    const flows = ["# Flows", "", "```mermaid", "graph TD", "  A --> Charlie", "```", "", "```mermaid", "graph TD", "  A -->", "```"].join("\n");
    await openWithFiles(page, `report\n  ${childOf("flows.md", flows)}`, [flows]);
    await label(page, "flows.md").click();
    const [drawn, mistaken] = [rendered(page).locator(".drawable").first(), rendered(page).locator(".drawable").last()];
    await expect(drawn.locator(".diagram svg")).toContainText("Charlie");
    await expect(drawn.locator("pre")).toBeHidden();
    await expect(mistaken.locator(".diagram-error")).toBeVisible();
    await expect(mistaken.locator("pre")).toHaveText("graph TD\n  A -->\n");
  });

  test("a name ending in .MARKDOWN opens rendered too", async ({ page }) => {
    await openMarkdown(page, "NOTES.MARKDOWN");
    await expect(rendered(page).locator("h1")).toHaveText("Release notes");
  });

  test("a .txt file opens as plain text with no Source switch", async ({ page }) => {
    await openText(page, "notes.txt", RELEASE_NOTES);
    await expect(rendered(page)).toHaveCount(0);
    await expect(sourceSwitch(page)).toHaveCount(0);
    await expect(page.locator(".viewer-bar button")).toHaveText(["Read aloud", "Wrap", "Copy", "Download", ""]);
  });
});

test("on a phone every button of the markdown viewer's bar shows, and the name is cut short", { tag: "@touch" }, async ({ page }) => {
  const name = "release-notes-for-the-attachments-migration.md";
  await openMarkdown(page, name);
  const width = page.viewportSize()!.width;
  for (const view of ["rendered", "source"]) {
    for (const button of await page.locator(".viewer-bar button:visible").all()) {
      const box = (await button.boundingBox())!;
      expect(box.x + box.width, `${await button.textContent()} in the ${view} view`).toBeLessThanOrEqual(width);
    }
    expect(await page.locator(".viewer-name").evaluate((span) => span.scrollWidth > span.clientWidth)).toBe(true);
    if (view === "rendered") await sourceSwitch(page).click();
  }
  await expect(page.locator(".viewer-bar button:visible")).toHaveCount(6);
});
