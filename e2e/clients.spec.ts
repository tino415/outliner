import { Browser, Locator, Page, expect, test } from "@playwright/test";
import { clickEnd, editor, freshOutline, openMenu, pasteImage, row, storeValue, storedValue } from "./helpers";
import { SCHEMA } from "../src/migrations";
import { RunningServer, startSyncServer } from "./sync-server";

const READ_ONLY = "Only a client that manages clients changes Clients";
const LAST_STAYS = "The last client that manages clients stays";
const NOT_PRIVATE = "Settings and Clients cannot be private; the sync server reads them";
const RESTRICTED = "This version of the app needs a client that reaches everything and writes";
const SLOW = "The server asked this device to slow down; changes are kept here";
const OWN_ROW = /^\w+ on \w+$/;

let server: RunningServer;

test.beforeEach(async () => {
  server = await startSyncServer();
});

test.afterEach(async () => {
  await server.stop();
});

test.describe("clients", { tag: "@phone" }, () => {
  test("a second browser pairs by a code, then is refused once its row is deleted", async ({ browser }) => {
    const one = await managingDevice(browser);
    await addClient(one, "Tablet");
    const code = await pairingCode(one, "Tablet");
    await expect(line(one, "Tablet")).toContainText(`Works once, for the next 10 minutes. On a new device scan it, or enter the code under ⋯ → Sync…. For the CLI, run outline pair ${code}.`);
    await expect(line(one, "Tablet").locator(".client-qr")).toBeVisible();

    const two = await device(browser, "something else");
    await connect(two, code);
    await expect(editor(two, "garden")).toBeVisible();
    await synced(two);

    await pullNow(one);
    await expect(line(one, "Tablet")).toHaveText("Used just nowPair again");
    await expect(line(one, "Tablet").locator(".client-qr")).toHaveCount(0);

    await deleteRow(one, "Tablet");
    await synced(one);
    await pullNow(two);
    await expect(two.locator("#sync-status")).toHaveAttribute("data-status", "refused");
    await expect(two.locator("#sync-status")).toHaveAttribute("title", "The server refused this device's token. Pair it again with a code from a connected device.");
  });

  test("a device gets a row of its own, which manages and is marked as made with the shared token", async ({ browser }) => {
    const one = await managingDevice(browser);
    await expect(line(one, OWN_ROW)).toHaveText("This device · used just now · made with the shared token");
    expect((await ownRow(one)).properties.manages).toBe("yes");
    expect((await storedValue(one, "sync")).token).toMatch(/^otl_/);
    await expect(one.locator(".title-state")).toContainText("The shared token still works. Last used just now.");
  });

  test("a device that does not manage clients shows no button and refuses an edit", async ({ browser }) => {
    const two = await pairedDevice(browser, await managingDevice(browser));
    await openClients(two);
    await expect(line(two, "Tablet")).toHaveText(/^This device · used just now$/);
    await expect(row(two, ROW_OF_ONE)).toHaveCount(1);
    await expect(two.locator("[data-client-act]")).toHaveCount(0);

    await clickEnd(two, "Tablet");
    await two.keyboard.type(" of mine");
    await expect(two.locator("#toast")).toContainText(READ_ONLY);
    await expect(row(two, "Tablet")).toHaveCount(1);
    expect((await storedValue(two, "sync")).pending).toEqual([]);
  });

  test("Tab on a paired row shows the notice and leaves the row where it is", async ({ browser }) => {
    const one = await managingDevice(browser);
    await pairedDevice(browser, one);
    await pullNow(one);
    await expect(line(one, "Tablet")).toContainText("Used just now");
    await clickEnd(one, "Tablet");
    await one.keyboard.press("Tab");
    await expect(one.locator("#toast")).toContainText("Tablet is paired; delete it to revoke it");
    expect((await itemReading(one, "Tablet")).parent).toBe("clients");
  });

  test("deleting the last client that manages clients is refused", async ({ browser }) => {
    const one = await managingDevice(browser);
    await one.locator(".title-state").getByRole("button", { name: "Retire" }).click();
    await expect(one.locator(".title-state")).toContainText("Every device needs a row of its own first, and each row made with the shared token should be yours.");
    await one.locator(".title-state").getByRole("button", { name: "Retire it" }).click();
    await expect(one.locator("#toast")).toContainText("The shared token is retired");
    await expect(one.locator(".title-state")).toBeEmpty();

    const own = (await ownRow(one)).text;
    await deleteRow(one, own);
    await expect(one.locator("#toast")).toContainText(LAST_STAYS);
    await expect(row(one, own)).toHaveCount(1);
  });

  test("a pairing link fills the Sync dialog, and the address loses the code", async ({ browser }) => {
    const one = await managingDevice(browser);
    await addClient(one, "Tablet");
    const code = await pairingCode(one, "Tablet");

    const two = await device(browser, "something else");
    await two.goto(`./?pair=${code}&server=${encodeURIComponent(server.url)}`);
    await expect(two.locator("#sync-dialog")).toBeVisible();
    await expect(two.locator("#sync-server")).toHaveValue(server.url);
    await expect(two.locator("#sync-token")).toHaveValue(code);
    await expect(two.locator("#sync-dialog")).toContainText(`This link connects the device to ${new URL(server.url).host}. Connect only if that is your server.`);
    expect(two.url()).not.toContain("pair");
    await two.getByRole("button", { name: "Connect" }).click();
    await expect(editor(two, "garden")).toBeVisible();
  });

  test("a pairing link on a device that already syncs shows the notice and changes nothing", async ({ browser }) => {
    const one = await managingDevice(browser);
    const before = (await storedValue(one, "sync")).token;
    await one.goto("./?pair=K7QM2-9XWPD&server=https%3A%2F%2Felsewhere.example");
    await expect(one.locator("#toast")).toContainText("This device already syncs. Turn sync off before you pair it again.");
    await expect(one.locator("#sync-dialog")).toBeHidden();
    expect(one.url()).not.toContain("pair");
    expect((await storedValue(one, "sync")).token).toBe(before);
  });

  test("rules written under a client's row show what it reaches, and why one limits nothing", async ({ browser }) => {
    const one = await managingDevice(browser, "garden\n  beds\n  roses\ntrip");
    await addClient(one, "Agents");
    await expect(line(one, "Agents")).toHaveText("Not pairedPairing codeToken");
    await clickEnd(one, "Agents");
    await one.keyboard.press("Enter");
    await one.keyboard.press("Tab");
    await one.keyboard.type("Only: [[gard");
    await one.keyboard.press("Enter");
    await expect(line(one, "Agents")).toContainText("Not paired · reaches 1 subtree");
    await one.keyboard.press("Enter");
    await one.keyboard.type("Except: [[ros");
    await one.keyboard.press("Enter");
    await expect(line(one, "Agents")).toContainText("Not paired · reaches 1 subtree, 1 left out");
    await one.keyboard.press("Enter");
    await one.keyboard.type("Reads the garden");
    await one.keyboard.press("ArrowUp");
    await expect(reason(one, "Reads the garden")).toHaveText("Not a rule: start it with Only: or Except: and link an item");
    await synced(one);
    await changeClient((await itemReading(one, "Agents")).id, "prop:manages", "yes");
    await pullNow(one);
    await expect(reason(one, "Agents")).toHaveText("A client that manages clients reaches everything; take manages or the limit away");
  });

  test("a device whose client is limited stops syncing, keeps its edits and goes on once the limit is lifted", async ({ browser }) => {
    const one = await managingDevice(browser);
    const two = await pairedDevice(browser, one);
    const tablet = (await storedValue(two, "sync")).client.id;
    for (const [field, value, limit, before] of [["prop:access", "read", "reads only", "garden"], ["rule", "Only: [[id:nowhere][it]]", "reaches nothing", "garden, prop:access"]]) {
      await changeClient(tablet, field, value);
      await pullNow(one);
      await expect(line(one, "Tablet")).toHaveText(`Used just now · ${limit}Pair again`);
      await pullNow(two);
      await expectRestricted(two);
      await clickEnd(two, before);
      await two.keyboard.type(`, ${field}`);
      await pullNow(two);
      await expectRestricted(two);
      expect((await storedValue(two, "sync")).pending).not.toEqual([]);

      await changeClient(tablet, field, null);
      await pullNow(two);
      await synced(two);
      await expect.poll(async () => (await storedValue(two, "sync")).pending).toEqual([]);
    }
    await one.goto("./#/");
    await pullNow(one);
    await expect(editor(one, "garden, prop:access, rule")).toBeVisible();
  });

  test("a device cannot connect as a client that is limited", async ({ browser }) => {
    const one = await managingDevice(browser);
    await addClient(one, "Tablet");
    const code = await pairingCode(one, "Tablet");
    await changeClient((await itemReading(one, "Tablet")).id, "prop:access", "read");
    const two = await device(browser, "something else");
    await fillSyncDialog(two, code);
    await expect(two.locator("#sync-dialog")).toContainText(RESTRICTED);
    await expect(editor(two, "something else")).toHaveCount(1);
    expect(await storedValue(two, "sync")).toBeFalsy();
  });
});

test("a row whose code ran out shows Not paired again", async ({ browser }) => {
  const one = await device(browser, "garden");
  await one.clock.install();
  await connect(one, server.token);
  await ownToken(one);
  await openClients(one);
  await addClient(one, "Tablet");
  await pairingCode(one, "Tablet");
  await one.clock.fastForward("10:01");
  await expect(line(one, "Tablet")).toHaveText("Not pairedPairing codeToken");
});

test("a token shows once and is gone after a reload", async ({ browser }) => {
  const one = await managingDevice(browser);
  await addClient(one, "Backup script");
  await press(one, "Backup script", "Token");
  await expect(line(one, "Backup script")).toHaveText(/^otl_\S+Copy ?Shown this once\. The client sends it as Authorization: Bearer …\.$/);
  await synced(one);
  await one.reload();
  await expect(line(one, "Backup script")).toHaveText("Not used yetPair again");
});

for (const { name, open, target, onItsNote } of [
  { name: "Settings", open: "", target: "Settings", onItsNote: "Settings is read-only" },
  { name: "Clients", open: "settings", target: "Clients", onItsNote: "Clients is read-only" },
  { name: "a client row", open: "clients", target: "Tablet", onItsNote: NOT_PRIVATE },
]) {
  test(`making ${name} private shows the notice and seals nothing`, async ({ browser }) => {
    const one = await managingDevice(browser);
    await addClient(one, "Tablet");
    await one.goto(`./#/${open}`);
    await clickEnd(one, target);
    await one.keyboard.press("ControlOrMeta+k");
    await one.keyboard.type(">encrypt");
    await one.keyboard.press("Enter");
    await expect(one.locator("#toast")).toContainText(NOT_PRIVATE);

    await clickEnd(one, target);
    await one.keyboard.press("Shift+Enter");
    await one.keyboard.type(":private: home");
    await one.keyboard.press("Escape");
    await expect(one.locator("#toast")).toContainText(onItsNote);
    const { replica, privateItems = [] } = await storedValue(one, "sync");
    expect(Object.values<any>(replica).filter((fields) => fields["prop:private"]?.value)).toEqual([]);
    expect(privateItems).toEqual([]);
  });
}

test("the Sync dialog forgets the server of a pairing link once it is closed", async ({ browser }) => {
  const one = await device(browser, "garden");
  await one.goto("./?pair=K7QM2-9XWPD&server=https%3A%2F%2Felsewhere.example");
  await expect(one.locator("#sync-server")).toHaveValue("https://elsewhere.example");
  await one.keyboard.press("Escape");
  await expect(one.locator("#sync-dialog")).toBeHidden();
  await openMenu(one);
  await one.getByRole("button", { name: "Sync…" }).click();
  await expect(one.locator("#sync-server")).toHaveValue("");
  await expect(one.locator("#sync-token")).toHaveValue("");
});

test("a pairing link pairs a device again whose token the server refused", async ({ browser }) => {
  const one = await managingDevice(browser);
  const two = await pairedDevice(browser, one);
  await deleteRow(one, "Tablet");
  await synced(one);
  await two.goto(`./?pair=K7QM2-9XWPD&server=${encodeURIComponent(server.url)}`);
  await expect(two.locator("#sync-dialog")).toBeVisible();
  await expect(two.locator("#sync-token")).toHaveValue("K7QM2-9XWPD");
});

test("a device told to slow down says so while it is edited", async ({ browser }) => {
  const one = await managingDevice(browser);
  await one.route("**/sync", (route) => route.fulfill({ status: 429, json: { error: "slow down", retryAfter: 60 } }));
  await one.goto("./#/");
  await clickEnd(one, "garden");
  await one.keyboard.type(" and shed");
  await expect(one.locator("#sync-status")).toHaveAttribute("data-status", "slow");
  await one.keyboard.type(" and pond");
  await expect(editor(one, "garden and shed and pond")).toBeVisible();
  await expect(one.locator("#sync-status")).toHaveAttribute("data-status", "slow");
});

test("a file the server has no room for today is not sent again until the wait is over", async ({ browser }) => {
  const one = await managingDevice(browser);
  let sent = 0;
  await one.route("**/files/*", (route) => {
    if (route.request().method() === "PUT") sent++;
    return route.fulfill({ status: 429, json: { error: "slow down", retryAfter: 60 } });
  });
  await one.goto("./#/");
  await clickEnd(one, "garden");
  await pasteImage(one);
  await expect(one.locator("#toast")).toContainText(SLOW);
  await synced(one);
  for (let round = 0; round < 3; round++) await Promise.all([one.waitForResponse("**/sync"), pullNow(one)]);
  expect(sent).toBe(1);
});

test("a device that could not trade the shared token tries again a minute later", async ({ browser }) => {
  const one = await device(browser, "garden");
  await one.clock.install();
  await one.route("**/clients/*/token", (route) => route.abort());
  const tried = one.waitForEvent("requestfailed", (request) => request.url().endsWith("/token"));
  await connect(one, server.token);
  await tried;
  await one.unroute("**/clients/*/token");
  await one.clock.fastForward("01:01");
  await ownToken(one);
});

test("a tab that has not heard of another tab's new pairing takes it over and keeps its own edit", async ({ browser }) => {
  const one = await managingDevice(browser);
  await addClient(one, "Tablet");
  await press(one, "Tablet", "Token");
  const token = (await line(one, "Tablet").locator("code").textContent())!;
  await synced(one);
  await one.goto("./#/");
  await synced(one);
  const { client, ownRow, ...paired } = await storedValue(one, "sync");
  await storeValue(one, "sync", { ...paired, token, device: "paired-again", writeId: "another-tab" }, { announce: false });
  await clickEnd(one, "garden");
  await one.keyboard.type(" and shed");
  await expect.poll(async () => (await storedValue(one, "sync")).client?.name).toBe("Tablet");
  expect((await storedValue(one, "sync")).token).toBe(token);
  await expect(editor(one, "garden and shed")).toBeVisible();
  await synced(one);
  await expect.poll(async () => (await storedValue(one, "sync")).pending).toEqual([]);
});

test("retiring the shared token before a client that manages is paired says what is missing", async ({ browser }) => {
  const one = await managingDevice(browser);
  await one.route("**/clients/shared", (route) => route.fulfill({ status: 409, json: { error: "last managing client", items: [] } }));
  await one.locator(".title-state").getByRole("button", { name: "Retire" }).click();
  await one.locator(".title-state").getByRole("button", { name: "Retire it" }).click();
  await expect(one.locator("#toast")).toContainText("Pair a client that manages clients first");
});

test("a second tab keeps its undo history when the first trades the shared token", async ({ browser }) => {
  const one = await device(browser, "garden");
  await one.route("**/client", (route) => route.abort());
  await connect(one, server.token);
  await synced(one);
  const tab = await one.context().newPage();
  await tab.route("**/client", (route) => route.abort());
  await tab.goto("./");
  await clickEnd(tab, "garden");
  await tab.keyboard.type(" and shed");
  await synced(tab);

  await one.unroute("**/client");
  await pullNow(one);
  await ownToken(one);
  await expect.poll(async () => tab.evaluate(() => document.querySelectorAll('[data-id^="clients"], [data-id="settings"]').length)).toBeGreaterThan(0);
  await expect(editor(tab, "garden and shed")).toBeVisible();
  await tab.keyboard.press("ControlOrMeta+z");
  await expect(editor(tab, "garden")).toBeVisible();
  await synced(tab);
  await openClients(tab);
  await expect(line(tab, OWN_ROW)).toHaveCount(1);
});

test("a 409 drops the change on the device, which reaches Synced", async ({ browser }) => {
  const [one, two] = await twoManagingDevicesOffline(browser);
  await deleteRow(one, "Laptop");
  await deleteRow(two, "Desk");
  await expect(row(two, "Desk")).toHaveCount(0);
  await one.context().setOffline(false);
  await expect(one.locator("#sync-status")).toHaveAttribute("data-status", "refused");

  await two.context().setOffline(false);
  await expect(two.locator("#toast")).toContainText(LAST_STAYS);
  await synced(two);
  await expect(row(two, "Desk")).toHaveCount(1);
  await expect(row(two, "Laptop")).toHaveCount(0);
});

test("of two devices that delete each other's row offline, the second to sync is refused", async ({ browser }) => {
  const [one, two] = await twoManagingDevicesOffline(browser);
  await deleteRow(one, "Desk");
  await deleteRow(two, "Laptop");
  await one.context().setOffline(false);
  await synced(one);
  await two.context().setOffline(false);
  await expect(two.locator("#sync-status")).toHaveAttribute("data-status", "refused");
  await pullNow(one);
  await synced(one);
  await expect(row(one, "Laptop")).toHaveCount(1);
});

test("a plugin's change to a client row on a device that does not manage records nothing", async ({ browser }) => {
  const plugin = ["Tools | :plugin: tools", "```js", 'outline.command("Shout", async (item) => { await outline.setText(item.id, item.text.toUpperCase()); outline.toast("shouted " + item.text) })', "```"].join("; ");
  const two = await pairedDevice(browser, await managingDevice(browser, `garden\n${plugin}`));
  await approvePlugin(two);
  await runShout(two, "garden");
  await expect(editor(two, "GARDEN")).toBeVisible();
  await synced(two);

  await openClients(two);
  await runShout(two, "Tablet");
  await expect(two.locator("#toast")).toContainText("tools: shouted Tablet");
  await expect(row(two, "Tablet")).toHaveCount(1);
  expect((await storedValue(two, "sync")).pending).toEqual([]);
});

const ROW_OF_ONE = "This laptop";

async function device(browser: Browser, outline: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await freshOutline(page, outline);
  return page;
}

/** A device connected with the shared token, which has traded it for its own and shows Clients. */
async function managingDevice(browser: Browser, outline = "garden"): Promise<Page> {
  const page = await device(browser, outline);
  await connect(page, server.token);
  await ownToken(page);
  await openClients(page);
  return page;
}

/** Laptop and Desk, the only two clients, the shared token being retired. */
async function twoManagingDevicesOffline(browser: Browser): Promise<[Page, Page]> {
  const one = await managingDevice(browser);
  const two = await managingDevice(browser);
  await nameOwnRow(one, "Laptop");
  await synced(one);
  await nameOwnRow(two, "Desk");
  await synced(two);
  await pullNow(one);
  await expect(row(one, "Desk")).toHaveCount(1);
  await one.locator(".title-state").getByRole("button", { name: "Retire" }).click();
  await one.locator(".title-state").getByRole("button", { name: "Retire it" }).click();
  await expect(one.locator("#toast")).toContainText("The shared token is retired");
  await pullNow(two);
  await expect(row(two, "Laptop")).toHaveCount(1);
  await expect(two.locator(".title-state")).toBeEmpty();
  for (const page of [one, two]) await page.context().setOffline(true);
  return [one, two];
}

/** A device paired by a code made on `managing`, in a row that does not manage clients. */
async function pairedDevice(browser: Browser, managing: Page): Promise<Page> {
  await nameOwnRow(managing, ROW_OF_ONE);
  await addClient(managing, "Tablet");
  const page = await device(browser, "something else");
  await connect(page, await pairingCode(managing, "Tablet"));
  await synced(page);
  await expect.poll(async () => (await storedValue(page, "sync")).client?.name).toBe("Tablet");
  return page;
}

async function connect(page: Page, token: string): Promise<void> {
  await fillSyncDialog(page, token);
  await expect(page.locator("#sync-dialog")).toBeHidden();
}

async function fillSyncDialog(page: Page, token: string): Promise<void> {
  await openMenu(page);
  await page.getByRole("button", { name: "Sync…" }).click();
  await page.locator("#sync-server").fill(server.url);
  await page.locator("#sync-token").fill(token);
  await page.getByRole("button", { name: "Connect" }).click();
}

async function expectRestricted(page: Page): Promise<void> {
  await expect(page.locator("#sync-status")).toHaveAttribute("data-status", "restricted");
  await expect(page.locator("#sync-status")).toHaveAttribute("title", RESTRICTED);
}

async function ownToken(page: Page): Promise<void> {
  await expect.poll(async () => (await storedValue(page, "sync")).token).toMatch(/^otl_/);
  await synced(page);
}

async function synced(page: Page): Promise<void> {
  await expect(page.locator("#sync-status")).toHaveAttribute("data-status", "synced");
}

/** Pulls now instead of waiting for the next poll, the way switching back to the tab does. */
async function pullNow(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
}

async function openClients(page: Page): Promise<void> {
  await page.evaluate(() => (location.hash = "#/clients"));
  await expect(page.locator("#title")).toHaveText("Clients");
}

function line(page: Page, client: string | RegExp): Locator {
  const named = typeof client === "string" ? row(page, client) : page.locator(".row").filter({ has: page.locator(":scope > .body > .text", { hasText: client }) });
  return named.locator(".client-state");
}

function reason(page: Page, item: string): Locator {
  return row(page, item).locator(":scope > .body > .row-problem");
}

/** Writes a property of a client's row, or with `rule` the text of a child, the way another device that manages does; null takes it away. */
async function changeClient(client: string, field: string, value: string | null): Promise<void> {
  const clock = `${Date.now().toString(36).padStart(11, "0")}-00000-other`;
  const child = { text: value, parent: client, position: "a", deleted: value === null };
  const changes = field === "rule" ? Object.entries(child).flatMap(([field, value]) => (value === null ? [] : [{ item: "rule", field, value, clock }])) : [{ item: client, field, value, clock }];
  const response = await fetch(`${server.url}/sync`, { method: "POST", headers: { Authorization: `Bearer ${server.token}` }, body: JSON.stringify({ since: 0, schema: SCHEMA, changes }) });
  expect(response.status).toBe(200);
}

async function press(page: Page, client: string, label: string): Promise<void> {
  await line(page, client).getByRole("button", { name: label, exact: true }).click();
}

async function addClient(page: Page, name: string): Promise<void> {
  await clickEnd(page, (await ownRow(page)).text);
  await page.keyboard.press("Enter");
  await page.keyboard.type(name);
  await expect(line(page, name)).toContainText("Not paired");
}

async function pairingCode(page: Page, client: string): Promise<string> {
  await press(page, client, "Pairing code");
  const code = line(page, client).locator("code");
  await expect(code).toHaveText(/^\w{5}-\w{5}$/);
  return (await code.textContent())!;
}

async function deleteRow(page: Page, client: string): Promise<void> {
  await clickEnd(page, client);
  await page.keyboard.press("ControlOrMeta+Shift+Backspace");
}

async function nameOwnRow(page: Page, name: string): Promise<void> {
  await page.locator(`.text[data-id="${(await ownRow(page)).id}"]`).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(name);
  await expect(row(page, name)).toHaveCount(1);
}

type StoredItem = { id: string; text: string; parent: string; properties: Record<string, string> };

async function ownRow(page: Page): Promise<StoredItem> {
  const { client } = await storedValue(page, "sync");
  return page.evaluate((id) => ({ text: document.querySelector(`.text[data-id="${id}"]`)!.textContent!, id }), client.id).then(async (shown) => ({ ...(await storedValue(page, "doc")).items[client.id], ...shown }));
}

async function itemReading(page: Page, text: string): Promise<StoredItem> {
  const { items } = await storedValue<{ items: Record<string, StoredItem> }>(page, "doc").then((doc) => doc!);
  return Object.values(items).find((item) => item.text === text)!;
}

async function approvePlugin(page: Page): Promise<void> {
  await openMenu(page);
  await page.getByRole("button", { name: "Plugins…" }).click();
  await page.locator("#plugins-dialog").getByRole("button", { name: "Make it trusted" }).click();
  await page.locator("#plugins-dialog").getByRole("button", { name: "Approve this code" }).click();
  await expect(page.locator("#plugins-dialog")).toContainText("Approved, running here");
  await page.keyboard.press("Escape");
}

async function runShout(page: Page, item: string): Promise<void> {
  await clickEnd(page, item);
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type(">shout");
  await page.keyboard.press("Enter");
}
