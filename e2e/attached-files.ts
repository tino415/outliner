import { Page, PlaywrightWorkerArgs, TestInfo, test as base } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freshOutline } from "./helpers";

export const test = base.extend({
  page: async ({ page, browserName, playwright }, use, testInfo) => {
    if (browserName !== "webkit") return use(page);
    await withWebKitPageThatKeepsBlobs(playwright, testInfo, use);
  },
});

async function withWebKitPageThatKeepsBlobs(playwright: PlaywrightWorkerArgs["playwright"], testInfo: TestInfo, use: (page: Page) => Promise<void>): Promise<void> {
  const profile = mkdtempSync(join(tmpdir(), "outliner-webkit-"));
  const { baseURL, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = testInfo.project.use;
  const context = await playwright.webkit.launchPersistentContext(profile, { baseURL, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });
  try {
    await use(context.pages()[0] ?? (await context.newPage()));
  } finally {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

export type FileContent = string | Uint8Array;

export const fileRow = (name: string) => `${name} | :type: file`;

/** Opens the outline with the bytes of its file rows, by their names, already on this device and on the server. */
export async function openWithFiles(page: Page, outline: string, files: Record<string, FileContent>): Promise<void> {
  await freshOutline(page, outline);
  const names = outline.replace(/^\n/, "").split("\n").map((line) => line.trim().split(" | ")[0]);
  const stored = Object.entries(files).map(([name, content]) => ({ item: `i${names.indexOf(name)}`, ...(typeof content === "string" ? { text: content } : { bytes: [...content] }) }));
  await page.evaluate(async (files: { item: string; text?: string; bytes?: number[] }[]) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("outliner-lab-item-files", 1);
      request.onupgradeneeded = () => ["files", "copies"].forEach((store) => request.result.createObjectStore(store, { keyPath: "item" }));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const store = database.transaction("files", "readwrite").objectStore("files");
    for (const { item, text, bytes } of files) {
      const blob = new Blob([text ?? new Uint8Array(bytes!)], { type: "application/octet-stream" });
      store.put({ item, type: blob.type, blob, waiting: false });
    }
    await new Promise((resolve, reject) => {
      store.transaction.oncomplete = resolve;
      store.transaction.onabort = () => reject(store.transaction.error);
    });
    database.close();
  }, stored);
  await page.reload();
  await page.locator(".tree .text").first().waitFor();
}
