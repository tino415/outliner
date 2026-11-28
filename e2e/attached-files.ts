import { Page, PlaywrightWorkerArgs, TestInfo, test as base } from "@playwright/test";
import { createHash } from "node:crypto";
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
  const { baseURL, viewport, userAgent, deviceScaleFactor } = testInfo.project.use;
  const context = await playwright.webkit.launchPersistentContext(profile, { baseURL, viewport, userAgent, deviceScaleFactor });
  try {
    await use(context.pages()[0] ?? (await context.newPage()));
  } finally {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

export type FileContent = string | Uint8Array;

export const hashOf = (content: FileContent) => createHash("sha256").update(content).digest("hex");

export async function openWithFiles(page: Page, outline: string, files: FileContent[]): Promise<void> {
  await freshOutline(page, outline);
  const stored = files.map((content) => ({ hash: hashOf(content), bytes: typeof content === "string" ? null : [...content], text: typeof content === "string" ? content : null }));
  await page.evaluate(async (files) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("outliner-lab-files", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("files", { keyPath: "hash" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const store = database.transaction("files", "readwrite").objectStore("files");
    for (const { hash, bytes, text } of files) {
      const blob = new Blob([text ?? new Uint8Array(bytes!)], { type: "application/octet-stream" });
      store.put({ hash, type: "application/octet-stream", blob, uploaded: true });
    }
    await new Promise((resolve, reject) => {
      store.transaction.oncomplete = resolve;
      store.transaction.onabort = () => reject(store.transaction.error);
    });
    database.close();
  }, stored);
}
