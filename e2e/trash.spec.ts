import { Browser, Page, expect } from "@playwright/test";
import { test } from "./attached-files";
import { clickEnd, editor, freshOutline, menuButton, openMenu, row, storedValue } from "./helpers";
import { SCHEMA } from "../src/migrations";
import { RunningServer, startSyncServer } from "./sync-server";

type Value = string | boolean | null;
interface Change {
  item: string;
  field: string;
  value: Value;
  clock: string;
}

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

let server: RunningServer;

test.beforeEach(async () => {
  server = await startSyncServer();
  await send(
    ...item("work", "root", "Work", "a"),
    ...item("todo", "work", "TODO:", "a"),
    ...item("paint", "todo", "paint the fence", "a"),
    change("paint", "note", "Two coats, the green one from the shed.", Date.now() - 40 * DAY),
    ...item("primer", "paint", "buy primer", "a"),
    ...item("litres", "primer", "5 litres", "a"),
    ...item("call", "todo", "call the vet", "b"),
    ...item("trips", "root", "Trips", "b"),
    ...item("rome", "trips", "Rome", "a"),
    ...item("hotel", "rome", "Hotel near the station", "a"),
    ...item("breakfast", "hotel", "breakfast until 10", "a"),
    ...item("museum", "rome", "Vatican museum", "b"),
    ...item("phone", "clients", "My phone", "a"),
    ...item("dev", "clients", "CLI on dev", "b"),
  );
});

test.afterEach(async () => {
  await server.stop();
});

test.describe("the trash", { tag: "@phone" }, () => {
  test("a deleted item is listed with its client, is looked into, and is put back with everything under it", async ({ browser }, { project }) => {
    const page = await phone(browser, project.use);
    await deleteItem(page, "paint the fence");
    await expect.poll(async () => (await fromServer("paint")).deleted).toBe(true);

    await openTrash(page);
    await expect(page.locator(".trash-explain")).toHaveText("What you delete stays here for 30 days. Then it is erased on the server and on every device.");
    const fence = entry(page, "paint the fence");
    await expect(fence.locator(".trash-from")).toHaveText("Work / TODO:");
    await expect(fence.locator(".trash-when")).toHaveText("just now by My phone · 3 items");
    await expect(page.locator(".mirror-child")).toHaveCount(0);
    await fence.locator(".trash-fold").click();
    await expect(fence.locator(".trash-note")).toHaveText("Two coats, the green one from the shed.");
    await expect(fence.locator(".mirror-child-text")).toHaveText(["buy primer", "5 litres"]);

    await fence.getByRole("button", { name: "Put back" }).click();
    await expect(page.locator("#toast span")).toHaveText("Put back in Work / TODO:");
    await expect(page.locator(".trash-empty")).toHaveText("Nothing here.");
    for (const id of ["paint", "primer", "litres"]) await expect.poll(async () => (await fromServer(id)).deleted).toBe(false);
    await page.locator("#toast").getByRole("button", { name: "Open" }).click();
    await expect(page.locator("#title")).toHaveText("TODO:");
    await expect(page.locator("#tree .text")).toHaveText(["paint the fence", "buy primer", "5 litres", "call the vet"]);
    await expect(page.locator('.item[data-id="paint"]')).toHaveClass(/\bmarked\b/);

    await undo(page);
    await expect(row(page, "paint the fence")).toHaveCount(0);
    await expect.poll(async () => (await fromServer("paint")).deleted).toBe(true);
  });

  test("what another client deletes while the page is open waits for Show, and the search finds it by its client", async ({ browser }, { project }) => {
    const page = await phone(browser, project.use);
    await deleteItem(page, "call the vet");
    await openTrash(page);
    await sendAs("dev", change("rome", "deleted", true), change("hotel", "deleted", true), change("breakfast", "deleted", true), change("museum", "deleted", true));
    await pullNow(page);
    await expect(page.locator(".trash-newer")).toHaveText("1 more was deleted sinceShow");
    await send(change("todo", "deleted", true), change("paint", "deleted", true), change("primer", "deleted", true), change("litres", "deleted", true));
    await pullNow(page);
    await expect(page.locator(".trash-newer")).toHaveText("2 more were deleted sinceShow");
    await expect(page.locator(".trash-title")).toHaveText(["call the vet"]);
    await page.getByRole("button", { name: "Show", exact: true }).click();
    await expect(page.locator(".trash-title")).toHaveText(["TODO:", "Rome", "call the vet"]);
    await expect(entry(page, "Rome").locator(".trash-client")).toHaveText("CLI on dev");
    await expect(entry(page, "TODO:").locator(".trash-client")).toHaveText("The shared token");

    await page.locator("#search").fill("cli DEV");
    await expect(page.locator(".trash-title")).toHaveText(["Rome"]);
    await expect(page.locator("#search-summary")).toBeHidden();
    await page.locator("#search").fill("vet");
    await expect(page.locator(".trash-title")).toHaveText(["call the vet"]);
    await page.locator("#search").fill("s24");
    await expect(page.locator(".trash-empty")).toHaveText("Nothing in the trash matches s24.");
    await page.locator("#search").fill("");
    await expect(page.locator(".trash-title")).toHaveText(["TODO:", "Rome", "call the vet"]);
  });

  test("an item whose old place is gone asks where to put it", async ({ browser }, { project }) => {
    await deletedAgo(7 * DAY, "hotel", "breakfast");
    await deletedAgo(6 * DAY, "rome", "museum");
    const page = await phone(browser, project.use);
    await openTrash(page);
    const hotel = entry(page, "Hotel near the station");
    await expect(hotel.locator(".trash-from")).toHaveText("Trips / Rome");
    await expect(hotel.locator("s")).toHaveText("Rome");

    await hotel.getByRole("button", { name: "Put back" }).click();
    const question = page.locator("#trash-dialog");
    await expect(question.locator("h2")).toHaveText("Its old place is gone");
    await expect(question.locator("#trash-gone")).toHaveText("Hotel near the station was in Trips / Rome. Rome was deleted 6 days ago.");
    await expect(question.locator("#trash-with-path b")).toHaveText("Put back with Rome");
    await expect(question.locator("#trash-with-path span")).toHaveText("Rome comes back in Trips, and this in it. What else was in Rome stays in the trash.");
    await expect(question.locator("#trash-nearest b")).toHaveText("Put back in Trips");
    await expect(question.locator("#trash-nearest span")).toHaveText("The nearest place above that is still there.");
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(question).toBeHidden();
    await expect(page.locator(".trash-title")).toHaveText(["Rome", "Hotel near the station"]);
    expect((await fromServer("hotel")).deleted).toBe(true);

    await hotel.getByRole("button", { name: "Put back" }).click();
    await question.locator("#trash-with-path").click();
    await expect(page.locator("#toast span")).toHaveText("Put back in Trips / Rome");
    await expect(page.locator(".trash-title")).toHaveText(["Vatican museum"]);
    await expect(page.locator(".trash-newer")).toHaveCount(0);
    await page.locator("#toast").getByRole("button", { name: "Open" }).click();
    await expect(page.locator("#title")).toHaveText("Rome");
    await expect(page.locator("#tree .text")).toHaveText(["Hotel near the station", "breakfast until 10"]);
  });

  test("an item whose old place is gone goes to the nearest place above", async ({ browser }, { project }) => {
    await deletedAgo(7 * DAY, "hotel", "breakfast");
    await deletedAgo(6 * DAY, "rome", "museum");
    const page = await phone(browser, project.use);
    await openTrash(page);
    await entry(page, "Hotel near the station").getByRole("button", { name: "Put back" }).click();
    await page.locator("#trash-nearest").click();
    await expect(page.locator("#toast span")).toHaveText("Put back in Trips");
    await page.locator("#toast").getByRole("button", { name: "Open" }).click();
    await expect(page.locator("#title")).toHaveText("Trips");
    await expect(page.locator("#tree .text")).toHaveText(["Hotel near the station", "breakfast until 10"]);
    await expect.poll(async () => (await fromServer("rome")).deleted).toBe(true);
  });

  test("an item with two gone above it comes back with both, or in the nearest place", async ({ browser }, { project }) => {
    await deletedAgo(8 * DAY, "breakfast");
    await deletedAgo(7 * DAY, "hotel");
    await deletedAgo(6 * DAY, "rome", "museum");
    const page = await phone(browser, project.use);
    await openTrash(page);
    await entry(page, "breakfast until 10").getByRole("button", { name: "Put back" }).click();
    await expect(page.locator("#trash-with-path b")).toHaveText("Put back with Rome / Hotel near the station");
    await expect(page.locator("#trash-with-path span")).toHaveText("Rome / Hotel near the station comes back in Trips, and this in it. What else was in them stays in the trash.");
    await page.locator("#trash-with-path").click();
    await expect(page.locator("#toast span")).toHaveText("Put back in Trips / Rome / Hotel near the station");
    await expect(page.locator(".trash-title")).toHaveText(["Vatican museum"]);
  });

  test("an item whose parent is erased is offered the nearest place alone", async ({ browser }, { project }) => {
    await deletedAgo(31 * DAY, "rome", "museum");
    await deletedAgo(7 * DAY, "hotel", "breakfast");
    const page = await phone(browser, project.use);
    await openTrash(page);
    await expect(page.locator(".trash-title")).toHaveText(["Hotel near the station"]);
    await expect(entry(page, "Hotel near the station").locator(".trash-from")).toHaveText("Trips / …");
    await page.getByRole("button", { name: "Put back" }).click();
    await expect(page.locator("#trash-gone")).toHaveText("Hotel near the station was in Trips / …. The item it was in is erased.");
    await expect(page.locator("#trash-with-path")).toBeHidden();
    await page.locator("#trash-nearest").click();
    await expect(page.locator("#toast span")).toHaveText("Put back in Trips");
  });

  test("a deletion not sent yet is named after this device", async ({ browser }, { project }) => {
    const page = await phone(browser, project.use);
    await page.route("**/sync", (route) => route.abort());
    await deleteItem(page, "call the vet");
    await openTrash(page);
    await expect(entry(page, "call the vet").locator(".trash-when")).toHaveText("just now by My phone");
    expect((await fromServer("call")).deleted).not.toBe(true);
  });

  test("a private item without its key here shows its title and that the rest is encrypted", async ({ browser }, { project }) => {
    await send(change("call", "prop:private", "personal"), change("call", "note", "🔒private:1:personal:c2VhbGVk"));
    await send(change("call", "deleted", true));
    const page = await phone(browser, project.use);
    await openTrash(page);
    await entry(page, "call the vet").locator(".trash-fold").click();
    await expect(entry(page, "call the vet").locator(".trash-note")).toHaveText("Encrypted");
  });

  test("the last week says how many days are left", async ({ browser }, { project }) => {
    await deletedAgo(27 * DAY, "call");
    await deletedAgo(22 * DAY, "museum");
    await deletedAgo(29 * DAY, "litres");
    const page = await phone(browser, project.use);
    await openTrash(page);
    await expect(entry(page, "call the vet").locator("b")).toHaveText("3 days left");
    await expect(entry(page, "5 litres").locator("b")).toHaveText("1 day left");
    await expect(entry(page, "Vatican museum").locator("b")).toHaveCount(0);
  });

  test("a device that only reads has no Put back", async ({ browser }, { project }) => {
    await send(change("phone", "prop:access", "read"));
    await deletedAgo(DAY, "call");
    const page = await phone(browser, project.use);
    await openTrash(page);
    await expect(entry(page, "call the vet")).toBeVisible();
    await expect(page.locator(".trash-entry").getByRole("button", { name: "Put back" })).toHaveCount(0);
  });

  test("the search on Home finds nothing that is deleted", async ({ browser }, { project }) => {
    await deletedAgo(DAY, "call");
    const page = await phone(browser, project.use);
    await page.locator("#search").fill("vet");
    await expect(page.locator("#search-summary")).toContainText("No matches for vet");
  });

  test("nothing is wider than a screen of 375px", async ({ browser }, { project }) => {
    const long = "Donaudampfschifffahrtsgesellschaft".repeat(4);
    await send(change("call", "text", long), change("todo", "text", long));
    await deletedAgo(28 * DAY, "call");
    await deletedAgo(2 * DAY, "hotel", "breakfast", "rome");
    await send(change("hotel", "text", long), change("rome", "text", long));
    const page = await phone(browser, { ...project.use, viewport: { width: 375, height: 700 } });
    await openTrash(page);
    await expect(page.locator(".trash-title").first()).toBeVisible();
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await overflow()).toBe(0);
    for (const button of await page.getByRole("button", { name: "Put back" }).all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  });
});

for (const theme of ["light", "dark"] as const) {
  test(`screenshots of the trash ${theme}`, { tag: "@phone" }, async ({ browser }, { project }) => {
    await deletedAgo(27 * DAY, "call");
    await deletedAgo(7 * DAY, "hotel", "breakfast");
    await deletedAgo(6 * DAY, "rome", "museum");
    await sendAs("dev", change("paint", "deleted", true, Date.now() - 20 * MINUTE), change("primer", "deleted", true, Date.now() - 20 * MINUTE), change("litres", "deleted", true, Date.now() - 20 * MINUTE));
    const page = await phone(browser, { ...project.use, colorScheme: theme });
    const shot = (name: string) => page.screenshot({ path: `screenshots/${project.name}-${theme}-${name}.png` });
    await openTrash(page);
    await entry(page, "paint the fence").locator(".trash-fold").click();
    await expect(page.locator("#toast")).toBeHidden({ timeout: 7000 });
    await page.mouse.move(0, 0);
    await shot("trash");
    await entry(page, "Hotel near the station").getByRole("button", { name: "Put back" }).click();
    await page.waitForTimeout(200);
    await shot("trash-question");
  });
}

test("a file put back shows its picture again", async ({ browser }, { project }) => {
  const page = await phone(browser, project.use);
  await editor(page, "call the vet").click();
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("a");
  await (await chooser).setFiles({ name: "roof.png", mimeType: "image/png", buffer: picture() });
  const roof = page.locator(".item.attachment");
  await expect(roof.locator("img")).toBeVisible();
  await synced(page);
  await roof.locator(".text").click();
  await page.keyboard.press("ControlOrMeta+Shift+Backspace");
  await expect(roof).toHaveCount(0);
  await synced(page);
  await openTrash(page);
  await expect(entry(page, "roof.png").locator(".clip")).toBeVisible();
  await entry(page, "roof.png").getByRole("button", { name: "Put back" }).click();
  await page.locator("#toast").getByRole("button", { name: "Open" }).click();
  await expect(roof.locator("img")).toBeVisible();
  await expect.poll(() => roof.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1);
});

test("an item whose old place was encrypted since is put back inside it, and Open lands on it", async ({ browser }, { project }) => {
  const page = await phone(browser, project.use);
  await deleteItem(page, "call the vet");
  await synced(page);
  await clickEnd(page, "TODO:");
  await page.keyboard.press("Control+j");
  await page.keyboard.press("x");
  await page.keyboard.type("personal");
  await expect(page.locator("#palette li.active")).toHaveText("New key: personal");
  await page.keyboard.press("Enter");
  await synced(page);
  await openTrash(page);
  await entry(page, "call the vet").getByRole("button", { name: "Put back" }).click();
  await page.locator("#toast").getByRole("button", { name: "Open" }).click();
  await expect(page.locator("#title")).toHaveText("TODO:");
  await expect(page.locator("#tree .item.marked .text").first()).toHaveText("call the vet");
  await expect.poll(async () => JSON.stringify(await everything())).not.toContain("call the vet");
});

test("the trash of a device without a sync server says what it needs", async ({ page }) => {
  await freshOutline(page, "a\nb");
  await openTrash(page);
  await expect(page.locator(".trash-explain")).toHaveText("The trash needs a sync server. Connect this device under ⋯ → Sync…");
});

test("the ⋯ menu on Trash has nothing that deletes", async ({ page }) => {
  await freshOutline(page, "a\nb");
  await openMenu(page);
  await expect(page.locator('#menu [data-action="clear-page"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await openTrash(page);
  await menuButton(page).click();
  await expect(page.locator('#menu [data-action="help"]')).toBeVisible();
  for (const action of ["clear-page", "delete-completed"]) await expect(page.locator(`#menu [data-action="${action}"]`)).toBeHidden();
});

// ---- the device and the server -----------------------------------------------------------------

/** A device paired as My phone, which reaches everything. */
async function phone(browser: Browser, options: Parameters<Browser["newContext"]>[0]): Promise<Page> {
  const page = await (await browser.newContext(options)).newPage();
  await freshOutline(page, "something else");
  await openMenu(page);
  await page.getByRole("button", { name: "Sync…" }).click();
  await page.locator("#sync-server").fill(server.url);
  await page.locator("#sync-token").fill(await tokenOf("phone"));
  await page.getByRole("button", { name: "Connect" }).click();
  const replace = page.getByRole("button", { name: "Replace and connect" });
  await expect(replace.or(page.locator("#toast:visible"))).toBeVisible();
  if (await replace.isVisible()) await replace.click();
  await expect(page.locator("#sync-dialog")).toBeHidden();
  await synced(page);
  await expect(editor(page, "Trips")).toBeVisible();
  await expect.poll(async () => (await storedValue(page, "sync")).client?.name).toBe("My phone");
  return page;
}

async function synced(page: Page): Promise<void> {
  await expect(page.locator("#sync-status")).toHaveAttribute("data-status", "synced");
}

async function pullNow(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
}

async function deleteItem(page: Page, text: string): Promise<void> {
  if (await isTouched(page)) {
    await editor(page, text).tap();
    await page.locator("#toolbar").getByRole("button", { name: "Item menu" }).tap();
    await page.getByRole("button", { name: "More actions" }).tap();
    await page.locator('[data-item-action="delete"]').tap();
  } else {
    await editor(page, text).click();
    await page.keyboard.press("ControlOrMeta+Shift+Backspace");
  }
  await expect(row(page, text)).toHaveCount(0);
}

async function undo(page: Page): Promise<void> {
  if (await isTouched(page)) await page.locator("#toolbar, #page-bar").getByRole("button", { name: "Undo" }).filter({ visible: true }).tap();
  else await page.keyboard.press("ControlOrMeta+z");
}

function isTouched(page: Page): Promise<boolean> {
  return page.evaluate(() => navigator.maxTouchPoints > 0);
}

async function openTrash(page: Page): Promise<void> {
  await page.evaluate(() => (location.hash = "#/"));
  await row(page, "Trash").locator(".bullet").click();
  await expect(page.locator("#title")).toHaveText("Trash");
}

function entry(page: Page, title: string) {
  return page.locator(".trash-entry").filter({ has: page.locator(".trash-title", { hasText: title }) });
}

function picture(): Buffer {
  return Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
}

function item(id: string, parent: string, text: string, position: string): Change[] {
  return Object.entries({ text, parent, position }).map(([field, value]) => change(id, field, value, Date.now() - 40 * DAY));
}

function change(id: string, field: string, value: Value, at = Date.now()): Change {
  return { item: id, field, value, clock: `${at.toString(36).padStart(11, "0")}-00000-other` };
}

async function deletedAgo(age: number, ...ids: string[]): Promise<void> {
  await send(...ids.map((id) => change(id, "deleted", true, Date.now() - age)));
}

async function send(...changes: Change[]): Promise<Change[]> {
  return sendWith(server.token, changes);
}

async function sendAs(client: string, ...changes: Change[]): Promise<void> {
  await sendWith(await tokenOf(client), changes);
}

async function sendWith(token: string, changes: Change[]): Promise<Change[]> {
  const response = await fetch(`${server.url}/sync`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ since: 0, schema: SCHEMA, changes }) });
  expect(response.status).toBe(200);
  return ((await response.json()) as { changes: Change[] }).changes;
}

async function tokenOf(client: string): Promise<string> {
  const response = await fetch(`${server.url}/clients/${client}/token`, { method: "POST", headers: { Authorization: `Bearer ${server.token}` } });
  return ((await response.json()) as { token: string }).token;
}

function everything(): Promise<Change[]> {
  return send();
}

async function fromServer(id: string): Promise<Record<string, Value>> {
  return Object.fromEntries((await everything()).filter((each) => each.item === id).map(({ field, value }) => [field, value]));
}
