import { Browser, BrowserContextOptions, Page, expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "../cli/run";
import { fileRow } from "./attached-files";
import { clickEnd, editor, expectOutline, freshOutline, openMenu, reloadOnceStored, row, storeValue, storedValue } from "./helpers";
import { RunningServer, startSyncServer } from "./sync-server";

const REPORT = Buffer.from("push failed\nretried three times\n");

let server: RunningServer;

test.beforeEach(async () => {
  server = await startSyncServer();
});

test.afterEach(async () => {
  await server.stop();
});

const files = (page: Page) => page.locator(".item.attachment");
const state = (page: Page, at = 0) => files(page).nth(at).locator(".att-size");

async function device(browser: Browser, outline: string, options: BrowserContextOptions = {}): Promise<Page> {
  const page = await (await browser.newContext(options)).newPage();
  await freshOutline(page, outline);
  return page;
}

async function syncedDevice(browser: Browser, outline: string, options: BrowserContextOptions = {}): Promise<Page> {
  const page = await device(browser, outline, options);
  await connect(page);
  return page;
}

async function connect(page: Page): Promise<void> {
  await openMenu(page);
  await page.getByRole("button", { name: "Sync…" }).click();
  await page.locator("#sync-server").fill(server.url);
  await page.locator("#sync-token").fill(server.token);
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(page.locator("#sync-dialog")).toBeHidden();
  await synced(page);
}

async function synced(page: Page): Promise<void> {
  await expect(page.locator("#sync-status")).toHaveAttribute("data-status", "synced");
}

/** The app asks the server by itself only every 5 seconds, as long as an assertion waits. */
async function pullNow(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
}

async function attach(page: Page, item: string, name = "log.txt", content = REPORT): Promise<void> {
  await editor(page, item).click();
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("a");
  await (await chooser).setFiles({ name, mimeType: "text/plain", buffer: content });
  await expect(files(page).filter({ hasText: name }).first()).toBeVisible();
}

const cli = (...args: string[]) => run(args, { OUTLINE_SERVER: server.url, OUTLINE_TOKEN: server.token });

async function idOf(page: Page, at = 0): Promise<string> {
  return (await files(page).nth(at).getAttribute("data-id"))!;
}

async function bytesOnServer(item: string): Promise<Buffer | null> {
  const saved = join(mkdtempSync(join(tmpdir(), "outline-e2e-")), "saved");
  return (await cli("file", item, saved)).code === 0 ? readFileSync(saved) : null;
}

/** Whether the server goes on keeping the file, or lets go of it in 30 days. */
async function isKept(item: string): Promise<boolean> {
  const { files } = await (await fetch(`${server.url}/files`, { headers: { Authorization: `Bearer ${server.token}` } })).json();
  return files.some((file: { item: string; deleted?: boolean }) => file.item === item && !file.deleted);
}

async function onServer(item: string): Promise<Buffer | null> {
  const response = await fetch(`${server.url}/files/${item}`, { headers: { Authorization: `Bearer ${server.token}` } });
  return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
}

async function pasteText(page: Page, text: string): Promise<void> {
  await page.evaluate((text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

async function makePrivate(page: Page, item: string): Promise<void> {
  await editor(page, item).click();
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("x");
  await page.keyboard.type("personal");
  await expect(page.locator("#palette li.active")).toHaveText("New key: personal");
  await page.keyboard.press("Enter");
  await synced(page);
}

test("an attached file is an item named by the file, and its row edits as its name", async ({ browser }) => {
  const page = await syncedDevice(browser, "report");
  await attach(page, "report");
  await expectOutline(page, "report\n  log.txt");
  await expect(state(page)).toHaveText("32 B");
  await page.keyboard.press("Escape");
  await files(page).locator(".text").focus();
  await page.keyboard.press("End");
  await page.keyboard.type(".old");
  await synced(page);
  await expectOutline(page, "report\n  log.txt.old");
  expect(await bytesOnServer(await idOf(page))).toEqual(REPORT);
});

test("a file attached offline says it waits, and goes up once the server answers", async ({ browser }) => {
  const page = await syncedDevice(browser, "report");
  await page.context().setOffline(true);
  await attach(page, "report");
  await expect(state(page)).toHaveText("waiting to upload");
  await page.context().setOffline(false);
  await pullNow(page);
  await expect(state(page)).toHaveText("32 B");
  expect(await bytesOnServer(await idOf(page))).toEqual(REPORT);
});

test("a duplicate of a file is a file of its own, still readable once the first is deleted", async ({ browser }) => {
  const page = await syncedDevice(browser, "report");
  await attach(page, "report");
  await expect(state(page)).toHaveText("32 B");
  const first = await idOf(page);
  await files(page).locator(".text").focus();
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("d");
  await expect(files(page)).toHaveCount(2);
  await expect(state(page, 1)).toHaveText("32 B");
  const second = await idOf(page, 1);
  expect(second).not.toBe(first);

  await files(page).first().locator(".text").focus();
  await page.keyboard.press("ControlOrMeta+Shift+Backspace");
  await expect(files(page)).toHaveCount(1);
  await synced(page);
  expect(await bytesOnServer(second)).toEqual(REPORT);
  const other = await syncedDevice(browser, "x");
  await files(other).locator(".att-label").click();
  await expect(other.locator(".viewer-text")).toContainText("retried three times");
});

test("a file cut and pasted keeps its file, also from the server alone", async ({ browser }) => {
  const one = await syncedDevice(browser, "report\nlater");
  await attach(one, "report");
  await expect(state(one)).toHaveText("32 B");
  const before = await idOf(one);
  const two = await syncedDevice(browser, "x");
  await expect(state(two)).toHaveText("32 B");

  await files(two).locator(".text").focus();
  await files(two).locator(":scope > .row .bullet").click({ modifiers: ["Shift"] });
  await expect(two.locator(".item.selected")).toHaveCount(1);
  await two.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text: string) => void document.body.setAttribute("data-cut", text) }, configurable: true }));
  await two.keyboard.press("ControlOrMeta+x");
  await expect(two.locator("body")).toHaveAttribute("data-cut", /file/);
  const cut = (await two.locator("body").getAttribute("data-cut"))!;
  expect(cut).toBe(`- [log.txt](file:${before})`);
  await expect(files(two)).toHaveCount(0);
  await synced(two);

  await clickEnd(two, "later");
  await two.keyboard.press("Enter");
  await pasteText(two, cut);
  await expectOutline(two, "report\nlater\nlog.txt");
  await expect(state(two)).toHaveText("32 B");
  const after = await idOf(two);
  expect(after).not.toBe(before);
  expect(await bytesOnServer(after)).toEqual(REPORT);
  expect(await bytesOnServer(before)).toBeNull();
});

test("an undone delete brings a file back with its bytes", async ({ browser }) => {
  const page = await syncedDevice(browser, "report");
  await attach(page, "report");
  await expect(state(page)).toHaveText("32 B");
  const file = await idOf(page);
  await files(page).locator(".text").focus();
  await page.keyboard.press("ControlOrMeta+Shift+Backspace");
  await expect(files(page)).toHaveCount(0);
  await synced(page);
  await expect.poll(() => bytesOnServer(file)).toBeNull();
  await page.locator("#toast button").click();
  await expect(files(page)).toHaveCount(1);
  await synced(page);
  await expect.poll(() => bytesOnServer(file)).toEqual(REPORT);
});

test("an exported outline brings its files back, and a file the server never had says no file", async ({ browser }) => {
  const page = await syncedDevice(browser, "report");
  await attach(page, "report");
  await expect(state(page)).toHaveText("32 B");
  const { doc } = await storedDocOnceIt(page, "log.txt");
  const strange = JSON.parse(JSON.stringify(doc).replaceAll(await idOf(page), "neverstored1"));
  for (const [name, outline] of [["own.json", doc], ["strange.json", strange]] as const) {
    await page.locator("#import-file").setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ format: "outliner-lab", version: 1, schema: 5, doc: outline })) });
    await expect(page.locator("#toast")).toContainText(`from ${name}`);
  }
  await expect(files(page)).toHaveCount(3);
  const states = () => files(page).locator(".att-size").allTextContents();
  await expect.poll(async () => (await states()).sort()).toEqual(["32 B", "32 B", "no file"]);
});

test("an export made before files were items brings its files back", async ({ browser }) => {
  const page = await device(browser, "report");
  const hash = createHash("sha256").update(REPORT).digest("hex");
  await keepByHash(page, hash, false);
  const item = (id: string, text: string, parent: string | null, children: string[], note = "") => ({ id, text, note, parent, children, collapsed: false, completed: false, updated: 0, properties: {} });
  const doc = { items: { root: item("root", "Outline", null, ["shot", "old"]), shot: item("shot", `[title.txt](att:${hash})`, "root", []), old: item("old", "old report", "root", [], `see [log.txt](att:${hash})`) } };
  await page.locator("#import-file").setInputFiles({ name: "old.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ format: "outliner-lab", version: 1, schema: 4, doc })) });
  await expect(files(page).locator(".att-label")).toHaveText(["title.txt", "log.txt"]);
  await files(page).filter({ hasText: "log.txt" }).locator(".att-label").click();
  await expect(page.locator(".viewer-text")).toContainText("retried three times");
});

test("a file attached inside a private item goes up, and its deletion takes it from the server", async ({ browser }) => {
  const page = await syncedDevice(browser, "Journal\n  entry\nShopping");
  await makePrivate(page, "Journal");
  await attach(page, "entry");
  await expect(state(page)).toHaveText("32 B");
  const file = await idOf(page);
  expect(file).toContain("~");
  expect(await onServer(encodeURIComponent(file))).toEqual(REPORT);
  expect(await isKept(file)).toBe(true);

  await files(page).locator(".text").focus();
  await page.keyboard.press("ControlOrMeta+Shift+Backspace");
  await expect(files(page)).toHaveCount(0);
  await synced(page);
  await expect.poll(() => isKept(file)).toBe(false);
});

test("a file keeps its bytes when its item is made private", async ({ browser }) => {
  const page = await syncedDevice(browser, "Journal");
  await attach(page, "Journal");
  await expect(state(page)).toHaveText("32 B");
  const before = await idOf(page);
  await page.keyboard.press("Escape");
  await makePrivate(page, "Journal");
  await expect.poll(() => idOf(page)).not.toBe(before);
  await expect(state(page)).toHaveText("32 B");
  expect(await onServer(encodeURIComponent(await idOf(page)))).toEqual(REPORT);
  await expect.poll(() => bytesOnServer(before)).toBeNull();
});

test("a file attached without sync outlives a reload and opens from this device", async ({ page }) => {
  await freshOutline(page, "report");
  await attach(page, "report");
  await reloadOnceStored(page, "log.txt");
  await files(page).locator(".att-label").click();
  await expect(page.locator(".viewer-text")).toContainText("retried three times");
  await expect(row(page, "log.txt").locator(".att-size")).toHaveCount(0);
});

/** Puts the report into the store that keeps files by their SHA-256. */
async function keepByHash(page: Page, hash: string, uploaded: boolean): Promise<void> {
  await putInStore(page, { database: "outliner-lab-files", stores: { files: "hash" } }, { hash, uploaded });
}

async function keepUnderItem(page: Page, item: string): Promise<void> {
  await putInStore(page, { database: "outliner-lab-item-files", stores: { files: "item", copies: "item" } }, { item, waiting: true });
}

/** The clean-up of a start lets go of what no item held; once it is over the page holds its lock shared. */
async function startIsCleanedUp(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(async () => (await navigator.locks.query()).held?.map(({ name, mode }) => `${name} ${mode}`))).toContain("outliner-files-in-use shared");
}

async function putInStore(page: Page, place: { database: string; stores: Record<string, string> }, value: object): Promise<void> {
  await startIsCleanedUp(page);
  await page.evaluate(
    async ({ place, value, text }) => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(place.database, 1);
        request.onupgradeneeded = () => Object.entries(place.stores).forEach(([store, keyPath]) => request.result.createObjectStore(store, { keyPath }));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const store = database.transaction("files", "readwrite").objectStore("files");
      store.put({ ...value, type: "text/plain", blob: new Blob([text]) });
      await new Promise((resolve) => (store.transaction.oncomplete = resolve));
      database.close();
    },
    { place, value, text: REPORT.toString() },
  );
}

async function itemsKeptHere(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open("outliner-lab-item-files", 1);
      request.onsuccess = () => resolve(request.result);
    });
    const kept = await new Promise<IDBValidKey[]>((resolve) => {
      const request = database.transaction("files").objectStore("files").getAllKeys();
      request.onsuccess = () => resolve(request.result);
    });
    database.close();
    return kept as string[];
  });
}

async function storedDocOnceIt(page: Page, holds: string): Promise<{ doc: { items: Record<string, { text: string }> } }> {
  const stored = () => storedValue<{ items: Record<string, { text: string }> }>(page, "doc");
  await expect.poll(async () => Object.values((await stored())?.items ?? {}).some(({ text }) => text === holds)).toBe(true);
  return { doc: (await stored())! };
}

test("a row beside a file is not joined with it, and a blank one gives way", async ({ page }) => {
  await freshOutline(page, `before\n${fileRow("log.txt")}\nafter`);
  await files(page).locator(".text").focus();
  await page.keyboard.press("Home");
  await page.keyboard.press("Backspace");
  await expect(page.locator("#toast")).toContainText("A file is not joined with another item");
  await page.keyboard.press("End");
  await page.keyboard.press("Delete");
  await clickEnd(page, "before");
  await page.keyboard.press("Delete");
  await expectOutline(page, "before\nlog.txt\nafter");

  await page.keyboard.press("Enter");
  await expectOutline(page, "before\n\nlog.txt\nafter");
  await page.keyboard.press("Delete");
  await expectOutline(page, "before\nlog.txt\nafter");
  await expect(files(page)).toHaveAttribute("data-id", "i1");

  await clickEnd(page, "before");
  await page.keyboard.press("Enter");
  await files(page).locator(".text").focus();
  await page.keyboard.press("Home");
  await page.keyboard.press("Backspace");
  await expectOutline(page, "before\nlog.txt\nafter");
  await expect(files(page)).toHaveAttribute("data-id", "i1");
});

test("a file is not made a quote or a query", async ({ page }) => {
  await freshOutline(page, fileRow("log.txt"));
  await files(page).locator(".bullet").click({ button: "right" });
  await expect(page.locator("#item-menu")).toBeVisible();
  await expect(page.locator('[data-item-action="quote"]')).toBeHidden();
  await expect(page.locator('[data-item-action="query"]')).toBeHidden();
});

test("a file the browser has no room for says so, and is not said to be attached", async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.transaction.db.name === "outliner-lab-item-files") request.addEventListener("success", () => this.transaction.abort());
      return request;
    };
  });
  await freshOutline(page, "report");
  await attach(page, "report");
  await expect(page.locator("#toast")).toContainText("Could not save log.txt: browser storage is full");
  await files(page).locator(".att-label").click();
  await expect(page.locator(".viewer-text")).toContainText("retried three times");
});

test("a copy a closing page had only noted is made at the next start", async ({ page }) => {
  await freshOutline(page, fileRow("log.txt"));
  await keepUnderItem(page, "renamed");
  await page.evaluate(() => localStorage.setItem("outliner-lab:file-copies:closed", JSON.stringify([{ to: "i0", from: { item: "renamed" } }])));
  await page.reload();
  await files(page).locator(".att-label").click();
  await expect(page.locator(".viewer-text")).toContainText("retried three times");
  await expect.poll(() => itemsKeptHere(page)).toEqual(["i0"]);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes("file-copies")))).toEqual([]);
});

test("a file attached before the clean-up of a start keeps its bytes", async ({ page }) => {
  await page.addInitScript(() => {
    const ask = navigator.locks.request.bind(navigator.locks) as (...asked: unknown[]) => Promise<unknown>;
    const attached = new Promise((resolve) => addEventListener("attached", resolve));
    Object.assign(navigator.locks, { request: (...asked: unknown[]) => attached.then(() => ask(...asked)) });
  });
  await freshOutline(page, "report");
  await attach(page, "report");
  await expect(page.locator("#toast")).toContainText("Attached log.txt");
  await page.evaluate(() => dispatchEvent(new Event("attached")));
  await startIsCleanedUp(page);
  expect(await itemsKeptHere(page)).toEqual([await idOf(page)]);
});

test("the files of an outline that cannot be read are left alone", async ({ page }) => {
  await freshOutline(page, "report");
  await attach(page, "report");
  await reloadOnceStored(page, "log.txt");
  const file = await idOf(page);
  await storeValue(page, "doc", { items: 5 }, { announce: false });
  await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes("unsaved")).forEach((key) => localStorage.removeItem(key)));
  await page.reload();
  await expect(files(page)).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await itemsKeptHere(page)).toEqual([file]);
});

test("every tab says how far a file has come", async ({ browser }) => {
  const page = await syncedDevice(browser, "report");
  const other = await page.context().newPage();
  await other.goto("./");
  await synced(other);
  await page.context().setOffline(true);
  await attach(page, "report");
  for (const tab of [page, other]) await expect(state(tab)).toHaveText("waiting to upload");
  await page.context().setOffline(false);
  await pullNow(page);
  for (const tab of [page, other]) await expect(state(tab)).toHaveText("32 B");
});

test("bytes wait while their item is of another type, and are not sent to be refused", async ({ browser }) => {
  const page = await syncedDevice(browser, "report");
  let sent = 0;
  let open = false;
  await page.route("**/files/*", (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    sent++;
    return open ? route.fallback() : route.fulfill({ status: 503, body: "{}" });
  });
  await attach(page, "report");
  const file = await idOf(page);
  await expect.poll(() => sent).toBeGreaterThan(0);
  await expect.poll(async () => (await cli("set", file, "type", "quote")).code).toBe(0);
  await expect(async () => {
    await pullNow(page);
    await expect(files(page)).toHaveCount(0, { timeout: 500 });
  }).toPass();
  open = true;
  sent = 0;
  for (let round = 0; round < 3; round++) {
    const answered = page.waitForResponse((response) => response.url().endsWith("/sync"));
    await pullNow(page);
    await answered;
  }
  expect(sent).toBe(0);
  await cli("set", file, "type", "file");
  await expect(async () => {
    await pullNow(page);
    await expect(state(page)).toHaveText("32 B", { timeout: 500 });
  }).toPass();
  expect(await bytesOnServer(file)).toEqual(REPORT);
});

test("a file kept by hash inside a private item goes up from the device that has it, after another device made its item", async ({ browser }) => {
  const hash = createHash("sha256").update(REPORT).digest("hex");
  const withoutWorker = { serviceWorkers: "block" } as const;
  const one = await syncedDevice(browser, "Journal\n  entry", withoutWorker);
  await makePrivate(one, "Journal");
  await clickEnd(one, "entry");
  await one.keyboard.press("Enter");
  await one.keyboard.insertText(`[log.txt](att:${hash})`);
  await expect.poll(async () => Object.values((await storedValue(one, "sync"))?.replica ?? {}).some((fields: any) => fields.text?.value.includes("att:"))).toBe(true);
  await synced(one);
  const two = await device(browser, "x", withoutWorker);
  await two.evaluate((keys) => localStorage.setItem("outliner-lab:keys:v1", keys), (await one.evaluate(() => localStorage.getItem("outliner-lab:keys:v1")))!);
  await connect(two);
  await expect(two.locator(".tree")).toContainText("log.txt");

  /** Written on a page where the app does not run, since it saves its own state over this one. */
  const beforeTheRelease = async (page: Page) => {
    await page.route("**/blank", (route) => route.fulfill({ contentType: "text/html", body: "" }));
    await page.goto("./blank");
    const { schema: _schema, ...sync } = await storedValue(page, "sync");
    await storeValue(page, "sync", { ...sync, schema: 4 }, { announce: false });
  };
  await keepByHash(one, hash, true);
  await beforeTheRelease(one);
  await beforeTheRelease(two);
  await two.goto("./");
  await expect(state(two)).toHaveText("no file");
  await synced(two);
  await one.goto("./");
  await expect(state(one)).toHaveText("32 B");
  expect(await onServer(encodeURIComponent(await idOf(one)))).toEqual(REPORT);
});
