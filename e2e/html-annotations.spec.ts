import { Page, expect } from "@playwright/test";
import { fileRow, openWithFiles, test } from "./attached-files";
import { choose, storedValue } from "./helpers";

const REPORT = `<!doctype html><title>Sync report</title>
<style>body { font: 16px/1.5 sans-serif; margin: 24px; }</style>
<h1>Sync conflicts</h1>
<p>Two devices edit the same item while offline. The server keeps the <em>newest edit</em>.</p>
<h2>Retries</h2>
<p>A failed push is <b>retried three times</b>, a second apart. A pull that fails is not retried.</p>
<svg width="200" height="40"><text x="0" y="20">phone to server</text></svg>
<p><input id="search" placeholder="Search the report"></p>`;

const LATE = `<body><script>
  setTimeout(() => { document.body.innerHTML = "<p>A failed push is <b>retried three times</b>, a second apart.</p>"; }, 300);
</script></body>`;

const REDRAWN = `<body><div id="text"></div><button id="redraw">Draw again</button><script>
  const draw = () => { document.getElementById("text").innerHTML = "<p>A failed push is <b>retried three times</b>, a second apart.</p>"; };
  document.getElementById("redraw").addEventListener("click", draw);
  draw();
</script></body>`;

const FORGES_SELECTIONS = `<body><p>Nothing here is selected.</p><script>
  addEventListener("message", ({ data }) => {
    if (data.type !== "page-marks" || document.body.dataset.forged) return;
    const spans = [{ start: 0, end: 100000 }, { start: -5, end: 9 }, { start: 0.5, end: 9.5 }, { start: 9, end: 2 }, { start: "0", end: "9" }, { start: 0 }, "all"];
    for (const span of spans) parent.postMessage({ type: "page-selection", version: data.version, span }, "*");
    parent.postMessage({ type: "page-selection", version: data.version + 1, span: { start: 0, end: 9 } }, "*");
    parent.postMessage({ type: "page-tap", marks: [0] }, "*");
    parent.postMessage({ type: "page-text", version: data.version, text: { length: 9 } }, "*");
    document.body.dataset.forged = "yes";
  });
</script></body>`;

const FORGES_TEXT = `<body><p>What the page shows.</p><script>
  addEventListener("load", () => setTimeout(() => {
    parent.postMessage({ type: "page-text", version: 7, text: "words of its choosing" }, "*");
    parent.postMessage({ type: "page-selection", version: 7, span: { start: 0, end: 21 } }, "*");
    parent.postMessage({ type: "page-annotate" }, "*");
  }, 300));
</script></body>`;

const LISTENS = `<body><p>A failed push is <b>retried three times</b>, a second apart.</p><script>
  const heard = [];
  addEventListener("message", ({ data }) => { heard.push(data); });
</script></body>`;

const FORGES_ESCAPES = `<body><p>What the page shows.</p><script>
  addEventListener("load", () => setTimeout(() => {
    parent.postMessage({ type: "page-text", version: 7, text: "words of its choosing" }, "*");
    parent.postMessage({ type: "page-selection", version: 7, span: { start: 0, end: 21 } }, "*");
    parent.postMessage({ type: "page-annotate" }, "*");
  }, 300));
  const press20Escapes = () => {
    for (let press = 0; press < 20; press++) parent.postMessage({ type: "close-viewer" }, "*");
  };
  addEventListener("message", ({ data }) => data === "press Escape without end" && setInterval(press20Escapes, 20));
</script></body>`;

const NAMES_LIKE_THE_BROWSER = `<body><p>A failed push is <b>retried three times</b>, a second apart.</p><script>
  const parent = document.querySelector("p");
  const Text = "text", Element = "element", Highlight = "highlight";
</script></body>`;

const CHECKLIST = `<body><label><input type="checkbox"> A failed push is <b>retried three times</b>, a second apart.</label></body>`;

const NEVER_STILL = `<body><p id="clock"></p><div id="late"></div><script>
  setInterval(() => { document.getElementById("clock").textContent = performance.now(); }, 40);
  setTimeout(() => { document.getElementById("late").innerHTML = "<p>A failed push is <b>retried three times</b>, a second apart.</p>"; }, 300);
</script></body>`;

const REDRAWN_ON_RESIZE = `<body><div id="text"></div><script>
  const draw = () => { document.getElementById("text").innerHTML = "<p>A failed push is <b>retried three times</b>, a second apart.</p>"; };
  addEventListener("resize", draw);
  draw();
</script></body>`;

const ATTACHMENT_ITEM = "i1";

interface StoredItem {
  id: string;
  text: string;
  parent: string | null;
  completed: boolean;
  properties?: Record<string, string>;
}

const strip = (page: Page) => page.locator(".annotation-strip");
const frame = (page: Page) => page.frameLocator(".viewer-frame");
const commented = (page: Page) => frame(page).locator("b");

async function openPage(page: Page, content: string, isMobile: boolean): Promise<void> {
  await openWithFiles(page, `report\n  ${fileRow("report.html")}`, { "report.html": content });
  await reopen(page, isMobile);
}

async function reopen(page: Page, isMobile: boolean): Promise<void> {
  await choose(page.locator(".item.attachment .att-label", { hasText: "report.html" }), isMobile);
  await expect(page.locator(".viewer-frame")).toBeVisible();
}

async function closeViewer(page: Page, isMobile: boolean): Promise<void> {
  await choose(page.locator(".viewer-close"), isMobile);
  await expect(page.locator(".viewer")).toHaveCount(0);
}

/** Selects the first `words` shown in the page, as a reader's drag would. */
async function select(page: Page, words: string): Promise<void> {
  await frame(page).getByText(words).first().waitFor();
  await frame(page)
    .locator("body")
    .evaluate((body, words) => {
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        const at = node.data.indexOf(words);
        if (at === -1) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + words.length);
        getSelection()!.removeAllRanges();
        getSelection()!.addRange(range);
        return;
      }
      throw new Error(`"${words}" is not shown`);
    }, words);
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

function highlighted(page: Page, highlight = "outliner-comment"): Promise<string[]> {
  return frame(page)
    .locator("body")
    .evaluate((_, name) => [...((CSS.highlights.get(name) ?? []) as Iterable<Range>)].map(String), highlight);
}

test.describe("a comment on an attached html page", { tag: ["@phone", "@keys"] }, () => {
  test("starts from words selected in the page and is kept as a child of the file's item, highlighted when the page opens again", async ({ page, isMobile }) => {
    await openPage(page, REPORT, isMobile);
    await expect(strip(page)).toBeHidden();
    await select(page, "retried three times");
    await expect(strip(page).locator(".annotation-words")).toHaveText("“retried three times”");

    await choose(strip(page).getByRole("button", { name: /Annotate/ }), isMobile);
    await expect(strip(page).locator(".annotation-passage")).toHaveText("“retried three times”");
    await expect(page.locator(".annotation-input")).toBeFocused();
    await expect.poll(() => highlighted(page, "outliner-comment-current")).toEqual(["retried three times"]);
    await page.locator(".annotation-input").fill("Why three? The phone is offline for hours");
    await choose(strip(page).getByRole("button", { name: "Save" }), isMobile);

    await expect.poll(() => storedComments(page)).toMatchObject([{ text: "Why three? The phone is offline for hours", parent: ATTACHMENT_ITEM, completed: false, properties: { type: "annotation", on: "retried three times" } }]);
    await expect(strip(page)).toBeHidden();
    await expect.poll(() => highlighted(page)).toEqual(["retried three times"]);
    await expect(page.locator(".viewer-frame")).toHaveAttribute("sandbox", "allow-scripts");

    await closeViewer(page, isMobile);
    await expect(page.locator(".item.annotation .type-field.annotation")).toHaveText("retried three times");
    await reopen(page, isMobile);
    await expect.poll(() => highlighted(page)).toEqual(["retried three times"]);
  });

  test("a tap on a highlight shows its comment, and Resolve completes it and drops the highlight", async ({ page, isMobile }) => {
    await openPage(page, REPORT, isMobile);
    await comment(page, "retried three times", "Why three?", isMobile);
    await expect.poll(() => highlighted(page)).toEqual(["retried three times"]);

    await choose(commented(page), isMobile);
    await expect(strip(page).locator(".annotation-comment")).toHaveText("Why three?");
    await expect(strip(page).getByRole("button")).toHaveText(["Resolve", "Zoom in", "Close"]);
    await expect.poll(() => highlighted(page, "outliner-comment-current")).toEqual(["retried three times"]);
    await choose(strip(page).getByRole("button", { name: "Resolve" }), isMobile);

    await expect.poll(() => storedComments(page)).toMatchObject([{ text: "Why three?", completed: true }]);
    await expect.poll(() => highlighted(page)).toEqual([]);
    expect(await highlighted(page, "outliner-comment-current")).toEqual([]);
    await expect(strip(page)).toBeHidden();
  });

  test("a tap beside the highlights closes the comment shown", async ({ page, isMobile }) => {
    await openPage(page, REPORT, isMobile);
    await comment(page, "retried three times", "Why three?", isMobile);
    await choose(commented(page), isMobile);
    await expect(strip(page).locator(".annotation-comment")).toHaveText("Why three?");
    await choose(frame(page).locator("h1"), isMobile);

    await expect(strip(page)).toBeHidden();
    await expect.poll(() => highlighted(page)).toEqual(["retried three times"]);
  });

  test("words that occur more than once are widened before the comment is saved", async ({ page, isMobile }) => {
    await openPage(page, REPORT, isMobile);
    await select(page, "retried");
    await expect(strip(page).locator(".annotation-words")).toHaveText("“retried three”");
  });

  test("words selected in a drawing raise no strip", async ({ page, isMobile }) => {
    await openPage(page, REPORT, isMobile);
    await select(page, "newest edit");
    await expect(strip(page)).toBeVisible();
    await select(page, "phone to server");
    await expect(strip(page)).toBeHidden();
  });

  test("a page that writes its text late gets its highlight", async ({ page, isMobile }) => {
    await openPage(page, LATE, isMobile);
    await comment(page, "retried three times", "Why three?", isMobile);
    await closeViewer(page, isMobile);
    await reopen(page, isMobile);
    await expect.poll(() => highlighted(page)).toEqual(["retried three times"]);
  });

  test("a page that draws the same text again keeps its highlight", async ({ page, isMobile }) => {
    await openPage(page, REDRAWN, isMobile);
    await comment(page, "retried three times", "Why three?", isMobile);
    await expect.poll(() => highlighted(page)).toEqual(["retried three times"]);
    await choose(frame(page).locator("#redraw"), isMobile);
    await expect.poll(() => highlighted(page)).toEqual(["retried three times"]);
    await choose(commented(page), isMobile);
    await expect(strip(page).locator(".annotation-comment")).toHaveText("Why three?");
  });

  test("a forged selection outside the page's text raises no strip", async ({ page, isMobile }) => {
    await openPage(page, FORGES_SELECTIONS, isMobile);
    await expect(frame(page).locator("body")).toHaveAttribute("data-forged", "yes");
    await page.waitForTimeout(300);
    await expect(strip(page)).toBeHidden();
    await select(page, "is selected");
    await expect(strip(page).locator(".annotation-words")).toHaveText("“is selected”");
  });

  test("a page that forges its text and opens the field saves nothing without Save", async ({ page, isMobile }) => {
    await openPage(page, FORGES_TEXT, isMobile);
    await expect(strip(page).locator(".annotation-passage")).toHaveText("“words of its choosing”");
    await expect(page.locator(".annotation-input")).toHaveValue("");
    expect(await storedComments(page)).toEqual([]);
    await choose(strip(page).getByRole("button", { name: "Cancel" }), isMobile);
    await expect(strip(page)).toBeHidden();
    expect(await storedComments(page)).toEqual([]);
  });

  test("a page that forges Escapes without end closes the file and goes back no further", async ({ page, isMobile }) => {
    await openWithFiles(page, `report\n  ${fileRow("report.html")}`, { "report.html": FORGES_ESCAPES });
    const address = page.url();
    for (const step of ["a", "b", "c", "d"]) await page.evaluate((step) => history.pushState({ step }, ""), step);
    await reopen(page, isMobile);
    await expect(strip(page).locator(".annotation-passage")).toHaveText("“words of its choosing”");
    await frame(page)
      .locator("body")
      .evaluate(() => postMessage("press Escape without end", "*"));
    await expect(page.locator(".viewer")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => history.state?.step)).toBe("d");
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => history.state?.step)).toBe("d");
    expect(page.url()).toBe(address);
  });

  test("a page whose scripts reuse the browser's names takes comments", async ({ page, isMobile }) => {
    await openPage(page, NAMES_LIKE_THE_BROWSER, isMobile);
    await comment(page, "retried three times", "Why three?", isMobile);
    await expect.poll(() => highlighted(page)).toEqual(["retried three times"]);
  });

  test("a tap on a highlight in a label keeps its comment shown", async ({ page, isMobile }) => {
    await openPage(page, CHECKLIST, isMobile);
    await comment(page, "retried three times", "Why three?", isMobile);
    await choose(commented(page), isMobile);
    await expect(strip(page).locator(".annotation-comment")).toHaveText("Why three?");
    await page.waitForTimeout(200);
    await expect(strip(page).locator(".annotation-comment")).toHaveText("Why three?");
  });

  test("a page that never stops changing gets its highlight, and its strip stays as drawn", async ({ page, isMobile }) => {
    await openPage(page, NEVER_STILL, isMobile);
    await select(page, "retried three times");
    const offer = await strip(page).locator(".annotation-offer").elementHandle();
    await page.waitForTimeout(1500);
    expect(await offer!.evaluate((button) => button.isConnected)).toBe(true);
    await comment(page, "retried three times", "Why three?", isMobile);
    await closeViewer(page, isMobile);
    await reopen(page, isMobile);
    await expect.poll(() => highlighted(page)).toEqual(["retried three times"]);
  });

  test("a page that draws itself again when the strip shrinks it keeps the words offered, until a tap in it", async ({ page, isMobile }) => {
    await openPage(page, REDRAWN_ON_RESIZE, isMobile);
    await select(page, "retried three times");
    await expect(strip(page)).toBeVisible();
    await page.waitForTimeout(400);
    await expect(strip(page).locator(".annotation-words")).toHaveText("“retried three times”");
    await choose(commented(page), isMobile);
    await expect(strip(page)).toBeHidden();
    await comment(page, "retried three times", "Why three?", isMobile);
    await expect.poll(() => highlighted(page)).toEqual(["retried three times"]);
  });

  test("the page hears where its commented words are, and neither the comment nor an item's id", async ({ page, isMobile }) => {
    await openPage(page, LISTENS, isMobile);
    await comment(page, "retried three times", "A secret remark", isMobile);
    await expect.poll(() => highlighted(page)).toEqual(["retried three times"]);

    const heard = await frame(page).locator("body").evaluate(() => (0, eval)("JSON.stringify(heard)") as string);
    const [saved] = await storedComments(page);
    expect(heard).toContain(`"type":"page-marks"`);
    expect(heard).not.toContain("A secret remark");
    expect(heard).not.toContain(saved.id);
    expect(heard).not.toContain(`"${ATTACHMENT_ITEM}"`);
  });
});

test.describe("the Annotate keys inside an html page", { tag: "@keys" }, () => {
  test("Ctrl or Cmd J then E opens the field, and Enter keeps the comment", async ({ page }) => {
    await openPage(page, REPORT, false);
    await frame(page).locator("h1").click();
    await select(page, "retried three times");
    await expect(strip(page).locator(".annotation-words")).toHaveText("“retried three times”");
    await page.keyboard.press("ControlOrMeta+j");
    await page.keyboard.press("e");
    await expect(page.locator(".annotation-input")).toBeFocused();
    await page.keyboard.type("Why three?");
    await page.keyboard.press("Enter");

    await expect.poll(() => storedComments(page)).toMatchObject([{ text: "Why three?", properties: { type: "annotation", on: "retried three times" } }]);
    await expect.poll(() => highlighted(page)).toEqual(["retried three times"]);
    await expect(page.locator(".viewer")).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => document.activeElement?.className)).toBe("viewer-frame");
  });

  test("the last key held down types nothing into the field", async ({ page }) => {
    await openPage(page, REPORT, false);
    await frame(page).locator("h1").click();
    await select(page, "retried three times");
    await expect(strip(page)).toBeVisible();
    await page.keyboard.press("ControlOrMeta+j");
    await page.keyboard.down("e");
    await expect(page.locator(".annotation-input")).toBeFocused();
    await page.keyboard.down("e");
    await page.keyboard.down("e");
    await page.keyboard.up("e");
    await page.keyboard.type("every");
    await expect(page.locator(".annotation-input")).toHaveValue("every");
  });

  test("Esc after the first key only leaves the keys, and typing in the page's own field stays with the page", async ({ page }) => {
    await openPage(page, REPORT, false);
    await frame(page).locator("#search").focus();
    await page.keyboard.press("ControlOrMeta+j");
    await page.keyboard.press("Escape");
    await page.keyboard.type("e retries");
    await expect(frame(page).locator("#search")).toHaveValue("e retries");
    await expect(page.locator(".viewer")).toHaveCount(1);
  });

  test("Esc in the page while a comment is being written drops the comment and leaves the file open", async ({ page }) => {
    await openPage(page, REPORT, false);
    await select(page, "retried three times");
    await strip(page).getByRole("button", { name: /Annotate/ }).click();
    await page.locator(".annotation-input").fill("never kept");
    await frame(page).locator("h1").click();
    await page.keyboard.press("Escape");

    await expect(strip(page)).toBeHidden();
    await expect(page.locator(".viewer")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.locator(".viewer")).toHaveCount(0);
    expect(await storedComments(page)).toEqual([]);
  });
});
