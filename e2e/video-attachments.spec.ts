import { Page, expect } from "@playwright/test";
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
});
