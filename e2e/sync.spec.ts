import { Browser, Page, expect, test } from "@playwright/test";
import { clickEnd, editor, expectOutline, freshOutline, outlineText, row, removeStored, storedValue, storeValue, openMenu } from "./helpers";
import { RunningServer, startSyncServer } from "./sync-server";
import { run } from "../cli/run";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { SCHEMA } from "../src/migrations";
import { keyFromText } from "../src/sync/privacy";
import { emptiedAfter } from "../src/sync/clock";
import { Change, Replica } from "../src/sync/replica";
import { tmpdir } from "node:os";
import { join } from "node:path";

let server: RunningServer;

test.beforeEach(async () => {
  server = await startSyncServer();
});

test.afterEach(async () => {
  await server.stop();
});

async function device(browser: Browser, outline: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await freshOutline(page, outline);
  return page;
}

async function connect(page: Page): Promise<void> {
  await openMenu(page);
  await page.getByRole("button", { name: "Sync…" }).click();
  await page.locator("#sync-server").fill(server.url);
  await page.locator("#sync-token").fill(server.token);
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(page.locator("#sync-dialog")).toBeHidden();
}

/** Pulls now instead of waiting for the next poll, the way switching back to the tab does. */
async function syncNow(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
}

async function synced(page: Page): Promise<void> {
  await expect(page.locator("#sync-status")).toHaveAttribute("data-status", "synced");
}

test("a second device joins the first one's outline and edits flow both ways", async ({ browser }) => {
  const one = await device(browser, "a\nb");
  await connect(one);
  await expect(one.locator("#toast")).toContainText("this outline is now synced");
  await synced(one);

  const two = await device(browser, "something else");
  await connect(two);
  await expect(two.locator("#toast")).toContainText("showing the outline from the server");
  await expectOutline(two, "a\nb");

  await clickEnd(one, "b");
  await one.keyboard.press("Enter");
  await one.keyboard.type("c from one");
  await one.keyboard.press("Tab");
  await synced(one);
  await syncNow(two);
  await expectOutline(two, "a\nb\n  c from one");

  await clickEnd(two, "a");
  await two.keyboard.type(" edited on two");
  await synced(two);
  await syncNow(one);
  await expectOutline(one, "a edited on two\nb\n  c from one");
});

test("a default key changed on one device runs changed on a second", async ({ browser }) => {
  const one = await device(browser, "task");
  await connect(one);
  await synced(one);
  await one.goto("./#/key.Ctrl");
  const ctrlB = one.locator(".row").filter({ has: one.locator(`:scope > .body > .text[data-id="key.Ctrl.b"]`) });
  await ctrlB.locator(`.cell[data-key="command"]`).click();
  await one.keyboard.type("Italic");
  await one.keyboard.press("Enter");
  await expect(ctrlB.locator(`.cell[data-key="command"]`)).toHaveText("Italic");
  await synced(one);

  const two = await device(browser, "something else");
  await connect(two);
  await expectOutline(two, "task");
  await clickEnd(two, "task");
  await two.keyboard.press("Shift+Home");
  await two.keyboard.press("Control+b");
  await expectOutline(two, "*task*");
});

test("edits made offline are sent when the server is reachable again", async ({ browser }) => {
  const one = await device(browser, "a");
  await connect(one);
  await synced(one);
  await one.context().setOffline(true);
  await clickEnd(one, "a");
  await one.keyboard.type(" offline");
  await expect(one.locator("#sync-status")).toHaveAttribute("data-status", "offline");
  await one.reload();
  await expectOutline(one, "a offline");
  await one.context().setOffline(false);
  await syncNow(one);
  await synced(one);

  const two = await device(browser, "x");
  await connect(two);
  await expectOutline(two, "a offline");
});

test("the CLI and the app see each other's changes", async ({ browser }) => {
  const one = await device(browser, "Inbox");
  await connect(one);
  await synced(one);
  const env = { OUTLINE_SERVER: server.url, OUTLINE_TOKEN: server.token };

  const added = await run(["add", "from the CLI", "--under", "Inbox"], env);
  expect(added.code).toBe(0);
  await syncNow(one);
  await expectOutline(one, "Inbox\n  from the CLI");

  await editor(one, "from the CLI").click();
  await one.keyboard.press("ControlOrMeta+Enter");
  await synced(one);
  const shown = await run(["show"], env);
  expect(shown.output).toMatch(/^- Inbox\n {2}- ~~from the CLI~~\n- Settings\n {2}- Bookmarks\n {4}:columns: key\n {4}- About Bookmarks\n/);
});

test("a wrong child that arrives by sync shows red, with no toast", async ({ browser }) => {
  const one = await device(browser, "Reading list\n  read this one later");
  await connect(one);
  await synced(one);
  const two = await device(browser, "something else");
  await connect(two);
  await expectOutline(two, "Reading list\n  read this one later");
  await expect(two.locator("#toast")).toBeHidden({ timeout: 10_000 });

  await clickEnd(one, "Reading list");
  await one.keyboard.press("Enter");
  await one.keyboard.type("Checks:");
  await one.keyboard.press("Enter");
  await one.keyboard.press("Tab");
  await one.keyboard.type("children: link");
  await one.keyboard.press("Escape");
  await synced(one);
  await syncNow(two);
  await expect(row(two, "read this one later").locator(".row-problem")).toHaveText("Reading list takes only links, each one link to an item or one web address");
  await expect(row(two, "read this one later").locator("xpath=..")).toHaveClass(/check-bad/);
  await expect(two.locator("#toast")).toBeHidden();
});

test("a property set from the CLI shows as a chip, and one set in the app reaches the CLI", async ({ browser }) => {
  const one = await device(browser, "Soup");
  await connect(one);
  await synced(one);
  const env = { OUTLINE_SERVER: server.url, OUTLINE_TOKEN: server.token };
  expect((await run(["set", "Soup", "kcal", "250 kcal"], env)).code).toBe(0);
  await syncNow(one);
  await expect(row(one, "Soup").locator(".prop-chip")).toHaveText("kcal 250 kcal");
  await clickEnd(one, "Soup");
  await one.keyboard.press("ControlOrMeta+j");
  await one.keyboard.press("p");
  await one.keyboard.type("effort");
  await one.keyboard.press("Enter");
  await one.keyboard.type("15m");
  await one.keyboard.press("Enter");
  await expect(row(one, "Soup").locator(".prop-chip")).toHaveText(["effort 15m", "kcal 250 kcal"]);
  await synced(one);
  const shown = JSON.parse((await run(["show", "--json"], env)).output);
  expect(shown.children[0].properties).toEqual({ kcal: "250 kcal", effort: "15m" });
});

test("note lines left by an older build become properties only after the server's newer values arrived", async ({ browser }) => {
  const one = await device(browser, "Soup");
  await connect(one);
  await synced(one);
  const two = await device(browser, "x");
  await connect(two);
  await synced(two);
  await expect.poll(async () => JSON.stringify(await storedValue(two, "doc"))).toContain("Soup");
  await two.context().setOffline(true);
  const doc = (await storedValue(two, "doc"))!;
  const soupItem = Object.values<{ id: string; text: string; note: string }>(doc.items).find((item) => item.text === "Soup")!;
  soupItem.note = ":effort: 3\nfoo";
  await storeValue(two, "doc", doc, { announce: false });
  const sync = (await storedValue(two, "sync"))!;
  sync.replica[soupItem.id].note = { value: soupItem.note, clock: sync.replica[soupItem.id].text.clock };
  await storeValue(two, "sync", sync, { announce: false });
  const env = { OUTLINE_SERVER: server.url, OUTLINE_TOKEN: server.token };
  expect((await run(["note", "Soup", "rewritten on the Mac"], env)).code).toBe(0);
  expect((await run(["set", "Soup", "effort", "5"], env)).code).toBe(0);
  await two.reload();
  await two.context().setOffline(false);
  await syncNow(two);
  await synced(two);
  await syncNow(two);
  await synced(two);
  const soup = JSON.parse((await run(["show", "--json"], env)).output).children[0];
  expect(soup).toMatchObject({ note: "rewritten on the Mac", properties: { effort: "5" } });
});

test("a property cannot be set on an item sealed with a key this device lacks", async ({ browser }) => {
  const one = await device(browser, "Journal\nShopping");
  await connect(one);
  await synced(one);
  await editor(one, "Journal").click();
  await one.keyboard.press("ControlOrMeta+j");
  await one.keyboard.press("x");
  await one.keyboard.type("personal");
  await one.keyboard.press("Enter");
  await synced(one);
  const two = await device(browser, "x");
  await connect(two);
  await expect(row(two, "Journal").locator(".sealed")).toBeAttached();
  await clickEnd(two, "Journal");
  await two.keyboard.press("ControlOrMeta+j");
  await two.keyboard.press("p");
  await expect(two.locator("#toast")).toContainText("key personal");
  await expect(two.locator("#palette")).toBeHidden();
});

test("a server whose items were all deleted takes this device's outline instead of an empty one", async ({ browser }) => {
  const env = { OUTLINE_SERVER: server.url, OUTLINE_TOKEN: server.token };
  const id = (await run(["add", "test item"], env)).output;
  await run(["rm", id], env);
  const one = await device(browser, "my notes");
  await connect(one);
  await expect(one.locator("#toast")).toContainText("this outline is now synced");
  await expectOutline(one, "my notes");
});

test("a device that joined keeps the synced outline after turning sync off and reloading", async ({ browser }) => {
  const one = await device(browser, "a\nb");
  await connect(one);
  await synced(one);
  const two = await device(browser, "x");
  await connect(two);
  await clickEnd(one, "a");
  await one.keyboard.type(" remote");
  await synced(one);
  await syncNow(two);
  await expectOutline(two, "a remote\nb");
  await two.locator("#sync-status").click();
  await two.getByRole("button", { name: "Turn sync off" }).click();
  await two.reload();
  await expectOutline(two, "a remote\nb");
});

test("undo brings an item back after the round that sent its deletion", async ({ browser }) => {
  const one = await device(browser, "a\nb\nc");
  await connect(one);
  await synced(one);
  await deleteRow(one, "b");
  await expect.poll(async () => (await heldFields(one, "b")).deletedBy).toBeTruthy();
  await one.keyboard.press("ControlOrMeta+z");
  await expectOutline(one, "a\nb\nc");
  await synced(one);
  await expectOutline(one, "a\nb\nc");
});

test("undo works after the emptying of a long deleted item arrives", async ({ browser }) => {
  const one = await device(browser, "a\nlong gone\nb");
  await connect(one);
  await synced(one);
  await deleteRow(one, "long gone");
  await expect.poll(async () => (await heldFields(one, "long gone")).deletedBy).toBeTruthy();
  await deleteRow(one, "b");
  await synced(one);
  const { item, clock } = await heldFields(one, "long gone");
  await one.route("**/sync", async (route) => {
    const response = await route.fetch();
    const answer = (await response.json()) as { changes: Change[] };
    await route.fulfill({ response, json: { ...answer, changes: [...answer.changes, { item, field: "text", value: "", clock: emptiedAfter(clock) }] } });
  });
  await syncNow(one);
  await expect.poll(async () => (await storedValue(one, "sync")).replica[item].text.value).toBe("");
  await one.keyboard.press("ControlOrMeta+z");
  await expectOutline(one, "a\nb");
  await one.unrouteAll({ behavior: "ignoreErrors" });
});

test("an item that is back gets its content again when its emptying arrives from elsewhere", async ({ browser }) => {
  const one = await device(browser, "a\nb");
  await connect(one);
  await synced(one);
  await deleteRow(one, "b");
  const { item } = await heldFields(one, "b");
  await one.keyboard.press("ControlOrMeta+z");
  await expectOutline(one, "a\nb");
  await synced(one);
  const text = async () => (await storedValue(one, "sync")).replica[item].text as { value: string; clock: string };
  const before = (await text()).clock;
  await one.route("**/sync", async (route) => {
    const response = await route.fetch();
    const answer = (await response.json()) as { changes: Change[] };
    await route.fulfill({ response, json: { ...answer, changes: [...answer.changes, { item, field: "text", value: "", clock: emptiedAfter(before) }] } });
  });
  await syncNow(one);
  await expect.poll(async () => (await text()).clock).not.toBe(before);
  await expect.poll(async () => (await text()).value).toBe("b");
  await one.unrouteAll({ behavior: "ignoreErrors" });
  await synced(one);
  await one.reload();
  await expectOutline(one, "a\nb");
  expect((await run(["show"], { OUTLINE_SERVER: server.url, OUTLINE_TOKEN: server.token })).output).toContain("b");
});

test("a device whose clock runs ahead empties nothing early", async ({ browser }) => {
  const one = await device(browser, "a\nb");
  await connect(one);
  await synced(one);
  await deleteRow(one, "b");
  const { item } = await heldFields(one, "b");
  await synced(one);
  await one.clock.install({ time: Date.now() + 40 * 24 * 60 * 60 * 1000 });
  await one.reload();
  await synced(one);
  await expect.poll(async () => (await storedValue(one, "sync")).replica[item].text.value).toBe("b");
  await syncNow(one);
  await synced(one);
  expect((await storedValue(one, "sync")).replica[item].text.value).toBe("b");
});

async function deleteRow(page: Page, text: string): Promise<void> {
  await clickEnd(page, text);
  await page.keyboard.press("ControlOrMeta+Shift+Backspace");
  await expect(row(page, text)).toHaveCount(0);
}

/** What the browser's replica holds of the item with that title, with the id and the clock of its deletion. */
async function heldFields(page: Page, text: string): Promise<{ item: string; clock: string; deletedBy: unknown }> {
  const replica = (await storedValue(page, "sync")).replica as Replica;
  const [item, fields] = Object.entries(replica).find(([, { text: title }]) => title?.value === text)!;
  return { item, clock: fields.deleted?.clock ?? "", deletedBy: fields.deletedBy?.value };
}

test("two tabs of one browser offline keep both tabs' edits", async ({ browser }) => {
  const tabA = await device(browser, "a\nb");
  await connect(tabA);
  await synced(tabA);
  const tabB = await tabA.context().newPage();
  await tabB.goto("./");
  await expectOutline(tabB, "a\nb");
  await tabA.context().setOffline(true);
  await clickEnd(tabA, "a");
  await tabA.keyboard.type(" fromA");
  await tabA.waitForTimeout(800);
  await clickEnd(tabB, "b");
  await tabB.keyboard.type(" fromB");
  await tabB.waitForTimeout(800);
  await tabA.reload();
  await expectOutline(tabA, "a fromA\nb fromB");
  await tabA.context().setOffline(false);
  await syncNow(tabA);
  await syncNow(tabB);
  const other = await device(browser, "x");
  await connect(other);
  await expectOutline(other, "a fromA\nb fromB");
});

test("joining a server keeps this device's outline within reach", async ({ browser }) => {
  const one = await device(browser, "server item");
  await connect(one);
  await synced(one);
  const two = await device(browser, "my own notes");
  await connect(two);
  await expectOutline(two, "server item");
  await two.locator("#toast").getByRole("button", { name: "Add mine back" }).click();
  await expect(two.locator(".text", { hasText: "my own notes" })).toBeVisible();
  await synced(two);
  await syncNow(one);
  await expect(one.locator(".text", { hasText: "my own notes" })).toBeVisible();
});

test("a note too long to sync is reported and does not hold back other changes", async ({ browser }) => {
  const one = await device(browser, "a\nb");
  await connect(one);
  await synced(one);
  const two = await device(browser, "x");
  await connect(two);
  await one.evaluate(() => {
    const note = document.querySelector<HTMLElement>(".note")!;
    note.hidden = false;
    note.focus();
    document.execCommand("insertText", false, "x".repeat(100_001));
  });
  await clickEnd(one, "b");
  await one.keyboard.type(" still syncs");
  await expect(one.locator("#sync-status")).toHaveAttribute("data-status", "rejected");
  await syncNow(two);
  await expectOutline(two, "a\nb still syncs");
});

test("a file attached on one device shows on another and reaches the CLI", async ({ browser }) => {
  const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const one = await device(browser, "glitch report");
  await connect(one);
  await synced(one);
  await editor(one, "glitch report").click();
  const chooser = one.waitForEvent("filechooser");
  await one.keyboard.press("ControlOrMeta+j");
  await one.keyboard.press("a");
  await (await chooser).setFiles({ name: "glitch.png", mimeType: "image/png", buffer: pixel });
  const preview = one.locator(".att-image");
  await expect(preview).toHaveAttribute("src", /^blob:/);
  expect(await outlineText(one)).toBe("glitch report\n  glitch.png");
  const file = (await one.locator(".item.attachment").getAttribute("data-id"))!;
  await synced(one);

  const two = await device(browser, "x");
  await connect(two);
  await expect(two.locator(".att-image")).toHaveJSProperty("naturalWidth", 1);

  const env = { OUTLINE_SERVER: server.url, OUTLINE_TOKEN: server.token };
  const saved = join(mkdtempSync(join(tmpdir(), "outline-e2e-")), "copy.png");
  expect((await run(["file", file, saved], env)).code).toBe(0);
  expect(readFileSync(saved)).toEqual(pixel);
});

test("an attachment child shows its file's size from the server after its title", async ({ browser }) => {
  const env = { OUTLINE_SERVER: server.url, OUTLINE_TOKEN: server.token };
  const mockup = join(mkdtempSync(join(tmpdir(), "outline-e2e-")), "mockup.html");
  writeFileSync(mockup, "<html>".padEnd(14 * 1024, "x"));
  expect((await run(["add", "Todo"], env)).code).toBe(0);
  expect((await run(["attach", "Todo", mockup], env)).code).toBe(0);

  const one = await device(browser, "x");
  await connect(one);
  const attachment = one.locator(".item.attachment");
  await expect(attachment.locator(".att-label")).toHaveText("mockup.html");
  await expect(attachment.locator(".att-size")).toHaveText("14 KB");
  await expect(attachment.locator(".att-size")).not.toHaveAttribute("contenteditable");
});

test("a private item reaches the server sealed and opens only where its key is", async ({ browser }) => {
  const one = await device(browser, "Journal\n  secret one\nShopping");
  await connect(one);
  await synced(one);
  await editor(one, "Journal").click();
  await one.keyboard.press("ControlOrMeta+j");
  await one.keyboard.press("x");
  await one.keyboard.type("personal");
  await expect(one.locator("#palette li.active")).toHaveText("New key: personal");
  await one.keyboard.press("Enter");
  await synced(one);

  const everything = await (await fetch(`${server.url}/sync`, { method: "POST", headers: { Authorization: `Bearer ${server.token}`, "Content-Type": "application/json" }, body: JSON.stringify({ since: 0, changes: [], schema: SCHEMA }) })).text();
  expect(everything).not.toContain("secret one");
  expect(everything).toContain("🔒private:1:personal:");
  const env = { OUTLINE_SERVER: server.url, OUTLINE_TOKEN: server.token };
  expect((await run(["show"], env)).output).toMatch(/^- Journal\n {2}🔒 private, sealed with the key personal\n- Shopping\n- Settings\n {2}- Bookmarks\n/);

  const two = await device(browser, "x");
  await connect(two);
  await expectOutline(two, "Journal\nShopping");
  await expect(row(two, "Journal").locator(".sealed")).toBeAttached();

  await openMenu(one);
  await one.getByRole("button", { name: "Private keys…" }).click();
  const key = await one.locator("#key-list input").inputValue();
  await openMenu(two);
  await two.getByRole("button", { name: "Private keys…" }).click();
  await two.locator("#key-add-text").fill(key);
  await two.getByRole("button", { name: "Add", exact: true }).click();
  await two.keyboard.press("Escape");
  await expectOutline(two, "Journal\n  secret one\nShopping");

  await clickEnd(two, "secret one");
  await two.keyboard.type(", edited on two");
  await synced(two);
  await one.keyboard.press("Escape");
  await syncNow(one);
  await expectOutline(one, "Journal\n  secret one, edited on two\nShopping");
  expect((await run(["export", "--json"], env)).output).not.toContain("edited on two");
});

test("edits made while the device's clock ran days ahead are sent once it is right", async ({ browser }) => {
  const one = await device(browser, "garden");
  await connect(one);
  await synced(one);
  await one.clock.install({ time: Date.now() + 3 * 24 * 60 * 60 * 1000 });
  await one.reload();
  await clickEnd(one, "garden");
  await one.keyboard.type(" and shed");
  await expect(one.locator("#sync-status")).toHaveAttribute("title", /bad clock/);
  await one.clock.setSystemTime(Date.now());
  await one.reload();
  await expect(one.locator("#sync-status")).toHaveAttribute("data-status", "synced");
  await expect(editor(one, "garden and shed")).toBeVisible();
  expect((await run(["show"], { OUTLINE_SERVER: server.url, OUTLINE_TOKEN: server.token })).output).toContain("garden and shed");
});

test("a wrong token is reported and nothing is lost", async ({ browser }) => {
  const one = await device(browser, "keep me");
  await openMenu(one);
  await one.getByRole("button", { name: "Sync…" }).click();
  await one.locator("#sync-server").fill(server.url);
  await one.locator("#sync-token").fill("wrong-token-wrong-token");
  await one.getByRole("button", { name: "Connect" }).click();
  await expect(one.locator("#sync-state")).toHaveText("the server refused the token");
  expect(await outlineText(one)).toBe("keep me");
});

test("the migrations a device runs after its first sync on a new schema leave the note being typed in alone", async ({ browser }) => {
  const one = await device(browser, "Soup");
  await connect(one);
  await synced(one);
  await one.context().setOffline(true);
  await storeValue(one, "sync", { ...(await storedValue(one, "sync")), schema: 0 }, { announce: false });
  await one.reload();
  await clickEnd(one, "Soup");
  await one.keyboard.press("Shift+Enter");
  await one.keyboard.type(":effort: 1");
  await one.context().setOffline(false);
  await syncNow(one);
  await synced(one);
  await expect(row(one, "Soup").locator(".note")).toHaveText(":effort: 1");
});

test("a change the server refuses for its key, queued by an older build, is dropped so sync goes on", async ({ browser }) => {
  const one = await device(browser, "Soup");
  await connect(one);
  await synced(one);
  const sync = (await storedValue(one, "sync"))!;
  const id = Object.keys(sync.replica).find((each) => sync.replica[each].text?.value === "Soup")!;
  sync.pending.push({ item: id, field: `prop:${"a".repeat(65)}`, value: "x", clock: sync.replica[id].text.clock });
  await storeValue(one, "sync", sync, { announce: false });
  await one.reload();
  await syncNow(one);
  await synced(one);
});

test("sync state kept in localStorage by an older build moves to IndexedDB with its unsent changes", async ({ browser }) => {
  const one = await device(browser, "Soup");
  await connect(one);
  await synced(one);
  await one.context().setOffline(true);
  await clickEnd(one, "Soup");
  await one.keyboard.type(" hot");
  await expect.poll(async () => (await storedValue(one, "sync"))!.pending.length).toBeGreaterThan(0);

  const sync = (await storedValue(one, "sync"))!;
  const doc = (await storedValue(one, "doc"))!;
  await removeStored(one, "sync");
  await removeStored(one, "doc");
  await one.evaluate(([oldSync, oldDoc]) => {
    localStorage.setItem("outliner-lab:sync:v1", JSON.stringify(oldSync));
    localStorage.setItem("outliner-lab:doc:v1", JSON.stringify(oldDoc));
  }, [sync, doc]);
  await one.reload();

  await expectOutline(one, "Soup hot");
  expect(await one.evaluate(() => [localStorage.getItem("outliner-lab:sync:v1"), localStorage.getItem("outliner-lab:doc:v1")])).toEqual([null, null]);
  expect((await storedValue(one, "sync"))!.pending.length).toBeGreaterThan(0);
  await one.context().setOffline(false);
  await syncNow(one);
  await synced(one);
  const shown = JSON.parse((await run(["show", "--json"], { OUTLINE_SERVER: server.url, OUTLINE_TOKEN: server.token })).output);
  expect(shown.children[0].text).toBe("Soup hot");
});

test("a sync state the browser refuses to store says so", async ({ browser }) => {
  const one = await device(browser, "Soup");
  await connect(one);
  await synced(one);
  await one.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === "sync") throw new DOMException("full", "QuotaExceededError");
      return put.call(this, value, key);
    };
  });
  await clickEnd(one, "Soup");
  await one.keyboard.type("!");
  await expect(one.locator("#toast")).toContainText("Could not save the sync state");
});

test("a link to an item still on its way from the server opens it, and one to an item that never comes falls back to the top", async ({ browser }) => {
  const one = await device(browser, "a");
  await connect(one);
  await synced(one);
  const two = await device(browser, "x");
  await connect(two);
  await expectOutline(two, "a");
  await synced(two);

  await clickEnd(one, "a");
  await one.keyboard.press("Enter");
  await one.keyboard.type("fresh");
  await synced(one);
  const fresh = await row(one, "fresh").locator("xpath=..").getAttribute("data-id");

  await two.evaluate((id) => (location.hash = `#/${id}`), fresh);
  await two.reload();
  await expect(two.locator("#title")).toHaveText("fresh");
  await expect(two.locator("#toast")).toBeHidden();

  await two.evaluate(() => (location.hash = "#/nothing-here"));
  await two.reload();
  await expect(two.locator("#toast")).toContainText("That item isn't here");
  await expect(two.locator("#title")).toHaveText("Test");
  expect(new URL(two.url()).hash).toBe("#/");
});

// ---- the outline's schema (doc/adr/0094) ------------------------------------------------------

/** A stamp just after `clock`, as the device that wrote it would make next. */
function later(clock: string): string {
  const counter = parseInt(clock.slice(12, 17), 36) + 1;
  return `${clock.slice(0, 12)}${counter.toString(36).padStart(5, "0")}${clock.slice(17)}`;
}

function textItem(sync: { replica: Record<string, { text?: { value: unknown } }> }, text: string): string {
  return Object.keys(sync.replica).find((id) => sync.replica[id].text?.value === text)!;
}

async function onServer(target: RunningServer, changes: Change[] = [], schema = SCHEMA): Promise<{ changes: Change[] }> {
  const response = await fetch(`${target.url}/sync`, { method: "POST", headers: { Authorization: `Bearer ${target.token}`, "Content-Type": "application/json" }, body: JSON.stringify({ since: 0, changes, schema }) });
  return response.json();
}

/** A device whose stored copy is at schema 0, holding a title with a #tag it has not sent yet, reloaded and synced; `offline` runs before it goes back online. */
async function afterFirstSyncOnNewSchema(browser: Browser, offline: (page: Page) => Promise<void> = async () => undefined): Promise<Page> {
  const one = await device(browser, "Soup\nBread");
  await connect(one);
  await synced(one);
  await one.context().setOffline(true);
  const sync = (await storedValue(one, "sync"))!;
  const soup = textItem(sync, "Soup");
  const edit = { item: soup, field: "text", value: "Soup #hot", clock: later(sync.replica[soup].text.clock) };
  sync.replica[soup].text = { value: edit.value, clock: edit.clock };
  sync.pending.push(edit);
  await storeValue(one, "sync", { ...sync, schema: 0 }, { announce: false });
  await one.reload();
  await expectOutline(one, "Soup #hot\nBread");
  await offline(one);
  await one.context().setOffline(false);
  await syncNow(one);
  await synced(one);
  return one;
}

test("an unsent title holding a #tag from a stored copy at schema 0 has the tag as a property after the first sync", async ({ browser }) => {
  const one = await afterFirstSyncOnNewSchema(browser);
  await expect(row(one, "Soup").locator(".props .tag-chip")).toHaveText("#hot");
  await expect.poll(async () => (await storedValue(one, "sync"))!.schema).toBe(SCHEMA);
  await syncNow(one);
  await synced(one);
  const shown = JSON.parse((await run(["show", "--json"], { OUTLINE_SERVER: server.url, OUTLINE_TOKEN: server.token })).output);
  expect(shown.children[0]).toMatchObject({ text: "Soup", properties: { tags: "hot" } });
});

test("undo after a device's migration run does not bring the #tag back into the title", async ({ browser }) => {
  const one = await afterFirstSyncOnNewSchema(browser, async (page) => {
    await clickEnd(page, "Bread");
    await page.keyboard.type(" rolls");
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  });
  await expect(row(one, "Soup").locator(".props .tag-chip")).toHaveText("#hot");
  await one.keyboard.press("ControlOrMeta+z");
  await expectOutline(one, "Soup #hot\nBread rolls");
  await expect(row(one, "Soup").locator(".props .tag-chip")).toHaveText("#hot");
});

test("a private item sealed at schema 0 with a #tag in a title inside has it as a property once opened", async ({ browser }) => {
  const one = await device(browser, "Journal\n  secret one\nShopping");
  await connect(one);
  await synced(one);
  await editor(one, "Journal").click();
  await one.keyboard.press("ControlOrMeta+j");
  await one.keyboard.press("x");
  await one.keyboard.type("personal");
  await one.keyboard.press("Enter");
  await synced(one);
  await openMenu(one);
  await one.getByRole("button", { name: "Private keys…" }).click();
  const keyLine = await one.locator("#key-list input").inputValue();
  await one.context().close();

  const sealedNote = (await onServer(server)).changes.find((change) => change.field === "note" && String(change.value).startsWith("🔒private:1:personal:"))!;
  const { key } = keyFromText(keyLine)!;
  const inside = (await openedSeal(sealedNote.item, key, String(sealedNote.value))).changes.map((change) => (change.field === "text" && change.value === "secret one" ? { ...change, value: "secret one #diary" } : change));
  await onServer(server, [{ ...sealedNote, value: await sealedAsBareList(sealedNote.item, "personal", key, inside), clock: later(sealedNote.clock) }]);

  const two = await device(browser, "x");
  await connect(two);
  await expectOutline(two, "Journal\nShopping");
  await openMenu(two);
  await two.getByRole("button", { name: "Private keys…" }).click();
  await two.locator("#key-add-text").fill(keyLine);
  await two.getByRole("button", { name: "Add", exact: true }).click();
  await two.keyboard.press("Escape");
  await syncNow(two);
  await expectOutline(two, "Journal\n  secret one #diary\nShopping");
  await expect(row(two, "secret one").locator(".props .tag-chip")).toHaveText("#diary");
});

test("an app older than the outline says so in the Sync dialog and sends nothing", { tag: "@phone" }, async ({ page }, info) => {
  await freshOutline(page, "Soup");
  await connect(page);
  await synced(page);
  await page.context().setOffline(true);
  await clickEnd(page, "Soup");
  await page.keyboard.type(" and bread");
  await expect.poll(async () => (await storedValue(page, "sync"))!.pending.length).toBeGreaterThan(0);
  const ahead = await startSyncServer({ migrationsAhead: 1 });
  try {
    await storeValue(page, "sync", { ...(await storedValue(page, "sync")), server: ahead.url, token: ahead.token }, { announce: false });
    await page.reload();
    await page.context().setOffline(false);
    await syncNow(page);
    await expect(page.locator("#sync-status")).toHaveAttribute("data-status", "outdated");
    await openMenu(page);
    await page.getByRole("button", { name: "Sync…" }).click();
    await expect(page.locator("#sync-state")).toHaveText("This app is older than the outline. Reload it to sync again; edits made here are kept and sent then.");
    await page.screenshot({ path: info.outputPath("outdated-sync-dialog.png") });
    expect((await onServer(ahead, [], SCHEMA + 1)).changes).toEqual([]);
    expect((await storedValue(page, "sync"))!.pending.length).toBeGreaterThan(0);
  } finally {
    await ahead.stop();
  }
});

test("a tab older than the outline another tab stored says so and stops saving", async ({ page }, info) => {
  await freshOutline(page, "Soup");
  const stored = (await storedValue(page, "doc"))!;
  await storeValue(page, "doc", { ...stored, schema: SCHEMA + 1 });
  await expect(page.locator("#toast")).toContainText("This tab runs an older version and no longer saves");
  await expect(page.locator("#toast").getByRole("button", { name: "Reload" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("older-tab-toast.png") });
  await clickEnd(page, "Soup");
  await page.keyboard.type(" and bread");
  await expectOutline(page, "Soup and bread");
  await page.waitForTimeout(500);
  const texts = Object.values((await storedValue<{ items: Record<string, { text: string }> }>(page, "doc"))!.items).map((item) => item.text);
  expect(texts).toContain("Soup");
  expect(texts).not.toContain("Soup and bread");
});

/** A seal opened the way the app opens one: decrypted with the key, then gunzipped. */
async function openedSeal(root: string, key: string, sealed: string): Promise<{ schema: number; changes: Change[] }> {
  const bytes = Uint8Array.from(atob(sealed.split(":").at(-1)!), (char) => char.charCodeAt(0));
  const imported = await crypto.subtle.importKey("raw", Uint8Array.from(atob(key), (char) => char.charCodeAt(0)), "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode(root) }, imported, bytes.slice(12));
  return JSON.parse(await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
}

/** A seal as builds before schemas wrote it: the changes themselves, gzipped and encrypted. */
async function sealedAsBareList(root: string, name: string, key: string, changes: Change[]): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const packed = new Uint8Array(await new Response(new Blob([JSON.stringify(changes)]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  const imported = await crypto.subtle.importKey("raw", Uint8Array.from(atob(key), (char) => char.charCodeAt(0)), "AES-GCM", false, ["encrypt"]);
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(root) }, imported, packed));
  return `🔒private:1:${name}:${btoa(String.fromCharCode(...iv, ...encrypted))}`;
}
