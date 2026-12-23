import { Locator, Page, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { FileContent, hashOf, openWithFiles, test } from "./attached-files";
import { row } from "./helpers";

const CLIP = new Uint8Array(readFileSync(new URL("./fixtures/clip.webm", import.meta.url)));
const NOT_A_VIDEO = "these bytes are no video";

const childOf = (name: string, content: FileContent) => `[${name}](att:${hashOf(content)})`;
const player = (page: Page) => page.locator(".item.attachment video.att-video");
const label = (page: Page) => page.locator(".item.attachment .att-label");

async function openWithVideos(page: Page, outline: string, files: FileContent[]): Promise<void> {
  await openWithFiles(page, outline, files);
  await page.reload();
}

async function openWithClip(page: Page): Promise<void> {
  await openWithVideos(page, `report\n  ${childOf("clip.webm", CLIP)}`, [CLIP]);
  await expect(player(page)).toBeVisible();
}

test.describe("an attached video", { tag: ["@phone", "@keys"] }, () => {
  test("plays on its row: a paused player with controls, as wide as the row's text", async ({ page }) => {
    await openWithClip(page);
    await expect(player(page)).toHaveAttribute("controls", "");
    await expect(label(page)).toBeHidden();
    await expect.poll(() => player(page).evaluate((video: HTMLVideoElement) => video.readyState)).toBeGreaterThan(0);
    expect(await player(page).evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);
    const textColumn = await page.locator(".item.attachment > .row .text").evaluate((text) => text.clientWidth - parseFloat(getComputedStyle(text).paddingLeft) - parseFloat(getComputedStyle(text).paddingRight));
    const video = await player(page).boundingBox();
    expect(Math.abs(video!.width - textColumn)).toBeLessThan(2);
  });

  test("a click on the player leaves its row out of editing and the player in place", async ({ page }) => {
    await openWithClip(page);
    await player(page).click();
    await expect(page.locator(".item.attachment > .row .text")).not.toBeFocused();
    await expect(player(page)).toBeVisible();
  });

  test("playing on its row, it pauses when its row is edited", async ({ page }) => {
    await openWithClip(page);
    await player(page).evaluate((video: HTMLVideoElement) => {
      video.loop = true;
      return video.play();
    });
    await page.locator(".item.attachment > .row .text").focus();
    await expect.poll(() => player(page).evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);
  });

  test("folds to its name and unfolds to the player again", async ({ page }) => {
    await openWithClip(page);
    const toggle = page.locator(".item.attachment > .row > .toggle");
    await toggle.click();
    await expect(player(page)).toBeHidden();
    await expect(label(page)).toHaveText("clip.webm");
    await expect(page.locator(".item.attachment")).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await expect(player(page)).toBeVisible();
    await expect(label(page)).toBeHidden();
  });

  test("its folded name opens it full screen, playing, and Escape closes it and gives focus back", async ({ page }) => {
    await openWithClip(page);
    await page.locator(".item.attachment > .row > .toggle").click();
    await row(page, "report").locator(".text").click();
    await label(page).click();
    const viewer = page.locator(".viewer");
    await expect(viewer.locator(".viewer-name")).toHaveText("clip.webm");
    await expect(viewer.locator(".viewer-download")).toBeVisible();
    await expect(viewer.locator(".viewer-close")).toBeFocused();
    await expect.poll(() => viewer.locator("video.viewer-video").evaluate((video: HTMLVideoElement) => !video.paused && video.currentTime > 0)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
    await expect(row(page, "report").locator(".text")).toBeFocused();
  });

  test("Download in the full-screen viewer saves the file unchanged", async ({ page }) => {
    await openWithClip(page);
    await page.locator(".item.attachment > .row > .toggle").click();
    await label(page).click();
    const download = page.waitForEvent("download");
    await page.locator(".viewer-download").click();
    expect((await download).suggestedFilename()).toBe("clip.webm");
    expect(new Uint8Array(readFileSync(await (await download).path()))).toEqual(CLIP);
  });

  test("one the browser cannot play shows its name, and a click downloads it", async ({ page }) => {
    await openWithVideos(page, `report\n  ${childOf("broken.webm", NOT_A_VIDEO)}`, [NOT_A_VIDEO]);
    await expect(player(page)).toHaveClass(/unplayable/);
    await expect(player(page)).toBeHidden();
    await expect(label(page)).toHaveText("broken.webm");
    const download = page.waitForEvent("download");
    await label(page).click();
    expect((await download).suggestedFilename()).toBe("broken.webm");
    await expect(page.locator(".viewer")).toHaveCount(0);
  });

  test("a link to it written in a note shows its name and downloads it", async ({ page }) => {
    await openWithFiles(page, `report | see ${childOf("clip.webm", CLIP)}`, [CLIP]);
    const name = page.locator(".note .att-label");
    await expect(name).toHaveText("clip.webm");
    await expect(page.locator(".note video")).toBeHidden();
    const download = page.waitForEvent("download");
    await name.click();
    expect((await download).suggestedFilename()).toBe("clip.webm");
    await expect(page.locator(".viewer")).toHaveCount(0);
  });

  test("zoomed into, its page shows its name with a paused player as wide as the title under it", async ({ page }) => {
    await openWithClip(page);
    await zoomIntoClip(page);
    await expect(titleName(page)).toHaveText("clip.webm");
    await expect(titlePlayer(page)).toHaveAttribute("controls", "");
    await expect.poll(() => titlePlayer(page).evaluate((video: HTMLVideoElement) => video.readyState)).toBeGreaterThan(0);
    expect(await titlePlayer(page).evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);
    const titleWidth = await title(page).evaluate((title) => title.clientWidth - parseFloat(getComputedStyle(title).paddingLeft) - parseFloat(getComputedStyle(title).paddingRight));
    const video = await titlePlayer(page).boundingBox();
    expect(Math.abs(video!.width - titleWidth)).toBeLessThan(2);
  });

  test("folded on its row, it still shows its player on its own page", async ({ page }) => {
    await openWithClip(page);
    await page.locator(".item.attachment > .row > .toggle").click();
    await expect(player(page)).toBeHidden();
    await zoomIntoClip(page);
    await expect(titleName(page)).toHaveText("clip.webm");
    await expect(titlePlayer(page)).toBeVisible();
  });

  test("zoomed into, a click on its name opens it full screen, playing, with no download", async ({ page }) => {
    await openWithClip(page);
    await zoomIntoClip(page);
    let downloaded = false;
    page.on("download", () => (downloaded = true));
    await titleName(page).click();
    const viewer = page.locator(".viewer");
    await expect(viewer.locator(".viewer-name")).toHaveText("clip.webm");
    await expect.poll(() => viewer.locator("video.viewer-video").evaluate((video: HTMLVideoElement) => !video.paused && video.currentTime > 0)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
    expect(downloaded).toBe(false);
  });

  test("zoomed into, a click on the player leaves the title out of editing and the player in place", async ({ page }) => {
    await openWithClip(page);
    await zoomIntoClip(page);
    await titlePlayer(page).click();
    await expect(title(page)).not.toBeFocused();
    await expect(titlePlayer(page)).toBeVisible();
  });

  test("zoomed into, it keeps playing in the same player when a child is added under it", async ({ page }) => {
    await openWithClip(page);
    await zoomIntoClip(page);
    await playInLoop(titlePlayer(page));
    await titlePlayer(page).evaluate((video) => (video.dataset.kept = "yes"));
    await titlePlayer(page).focus();
    await page.locator("#add-item").click();
    await page.keyboard.type("a note on the clip");
    await expect(row(page, "a note on the clip")).toBeVisible();
    await expect(titlePlayer(page)).toHaveAttribute("data-kept", "yes");
    expect(await titlePlayer(page).evaluate((video: HTMLVideoElement) => video.paused)).toBe(false);
  });

  test("zoomed into, its full-screen viewer pauses the player under the name", async ({ page }) => {
    await openWithClip(page);
    await zoomIntoClip(page);
    await playInLoop(titlePlayer(page));
    await titleName(page).click();
    await expect(page.locator(".viewer video.viewer-video")).toBeVisible();
    await expect.poll(() => titlePlayer(page).evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);
  });

  test("zoomed into and renamed in the title, it keeps playing when a child is added", async ({ page }) => {
    await openWithClip(page);
    await zoomIntoClip(page);
    await title(page).focus();
    await caretInName(title(page), "clip".length);
    await page.keyboard.type("s");
    await title(page).evaluate((title) => title.blur());
    await expect(titleName(page)).toHaveText("clips.webm");
    await playInLoop(titlePlayer(page));
    await titlePlayer(page).evaluate((video) => (video.dataset.kept = "yes"));
    await page.locator("#add-item").click();
    await page.keyboard.type("a note on the clip");
    await expect(row(page, "a note on the clip")).toBeVisible();
    await expect(titlePlayer(page)).toHaveAttribute("data-kept", "yes");
    expect(await titlePlayer(page).evaluate((video: HTMLVideoElement) => video.paused)).toBe(false);
  });

  test("zoomed into, words typed after its link in the title take the player away", async ({ page }) => {
    await openWithClip(page);
    await zoomIntoClip(page);
    await title(page).focus();
    await caretAtEnd(title(page));
    await page.keyboard.type(" notes");
    await title(page).evaluate((title) => title.blur());
    await expect(titleName(page)).toHaveText("clip.webm");
    await expect(title(page)).not.toHaveClass(/video-child/);
    await expect(title(page).locator("video")).toBeHidden();
  });

  test("zoomed into, editing the title hides the player and pauses it", async ({ page }) => {
    await openWithClip(page);
    await zoomIntoClip(page);
    await playInLoop(titlePlayer(page));
    await title(page).focus();
    await expect(title(page).locator("video.att-video")).toBeHidden();
    await expect.poll(() => title(page).locator("video.att-video").evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);
  });

  test("zoomed into, one the browser cannot play shows its name, and a click downloads it", async ({ page }) => {
    await openWithVideos(page, `report\n  ${childOf("broken.webm", NOT_A_VIDEO)}`, [NOT_A_VIDEO]);
    await zoomIntoClip(page);
    await expect(titleName(page)).toHaveText("broken.webm");
    await expect(title(page).locator("video.att-video")).toHaveClass(/unplayable/);
    await expect(title(page).locator("video.att-video")).toBeHidden();
    const download = page.waitForEvent("download");
    await titleName(page).click();
    expect((await download).suggestedFilename()).toBe("broken.webm");
    await expect(page.locator(".viewer")).toHaveCount(0);
  });

  test("zoomed into an item whose title links it among other words, the page shows no player", async ({ page }) => {
    await openWithVideos(page, `report\n  see ${childOf("clip.webm", CLIP)} here`, [CLIP]);
    await zoomIntoClip(page);
    await expect(titleName(page)).toHaveText("clip.webm");
    await expect(title(page).locator("video")).toBeHidden();
  });
});

const title = (page: Page) => page.locator("#title");
const titleName = (page: Page) => title(page).locator(".att-label");
const titlePlayer = (page: Page) => title(page).locator("video.att-video");

async function zoomIntoClip(page: Page): Promise<void> {
  await page.evaluate(() => (location.hash = "#/i1"));
  await expect(title(page).locator(".att")).toBeAttached();
}

async function playInLoop(video: Locator): Promise<void> {
  await expect(video).toBeVisible();
  await video.evaluate((video: HTMLVideoElement) => {
    video.loop = true;
    video.muted = true;
    return video.play();
  });
}

async function caretAtEnd(editor: Locator): Promise<void> {
  await editor.evaluate((editor) => {
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  });
}

async function caretInName(editor: Locator, offset: number): Promise<void> {
  await editor.locator(".att-label").evaluate((name, offset) => {
    const range = document.createRange();
    range.setStart(name.firstChild!, offset);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  }, offset);
}
