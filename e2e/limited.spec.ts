import { Browser, Page, expect, test } from "@playwright/test";
import { clickEnd, editor, freshOutline, openMenu, row, storedValue } from "./helpers";
import { SCHEMA } from "../src/migrations";
import { RunningServer, startSyncServer } from "./sync-server";

const OUTSIDE = "Outside what this device reaches";
const READS_ONLY = "This device only reads";
const ONLY_TODO = "Only: [[id:todo][TODO:]]";
const ONLY_ARGUMENTS = "Only: [[id:arguments][Arguments]]";
const ALL_BUT_SECRET = "Except: [[id:secret][Secret]]";

type Value = string | boolean | null;
interface Change {
  item: string;
  field: string;
  value: Value;
  clock: string;
}

let server: RunningServer;

test.beforeEach(async () => {
  server = await startSyncServer();
  await onServer(
    ...item("work", "root", "Work", "a"),
    ...item("todo", "work", "TODO:", "a"),
    ...item("paint", "todo", "paint the fence", "a"),
    ...item("primer", "paint", "buy primer", "a"),
    ...item("call", "todo", "call the vet", "b"),
    ...item("secret", "work", "Secret", "b"),
    ...item("arguments", "root", "Arguments", "b"),
    ...item("tea", "arguments", "tea over coffee", "a"),
    ...item("garden", "root", "garden", "c"),
  );
});

test.afterEach(async () => {
  await server.stop();
});

test.describe("a limited device", { tag: "@phone" }, () => {
  test("shows the path above its subtree grey and read-only, and typing there changes nothing", async ({ browser }) => {
    const page = await limitedDevice(browser, [ONLY_TODO]);
    await expect(editor(page, "paint the fence")).toBeVisible();
    for (const elsewhere of ["Secret", "Arguments", "garden", "something else"]) await expect(row(page, elsewhere)).toHaveCount(0);
    expect(await isGrey(page, "Work")).toBe(true);
    expect(await isGrey(page, "TODO:")).toBe(false);
    expect(await isGrey(page, "paint the fence")).toBe(false);

    await clickEnd(page, "Work");
    await page.keyboard.type(" at home");
    await expect(page.locator("#toast")).toHaveText(OUTSIDE);
    await expect(editor(page, "Work")).toBeVisible();

    await clickEnd(page, "call the vet");
    await page.keyboard.type(" today");
    await synced(page);
    await expect.poll(async () => (await fromServer("call")).text).toBe("call the vet today");
    expect((await fromServer("work")).text).toBe("Work");
  });

  test("shows the notice on Enter on a path item, and adds nothing", async ({ browser }) => {
    const page = await limitedDevice(browser, [ONLY_TODO]);
    const before = await itemsOnServer();
    const shown = await page.locator(".tree .item").count();
    await clickEnd(page, "Work");
    await page.keyboard.press("Enter");
    await expect(page.locator("#toast")).toHaveText(OUTSIDE);
    await expect(page.locator(".tree .item")).toHaveCount(shown);
    await pullNow(page);
    await synced(page);
    expect((await storedValue(page, "sync")).pending).toEqual([]);
    expect(await itemsOnServer()).toEqual(before);
  });

  test("loses an item that is moved out of its reach elsewhere: from the page, from search and from the copy the browser stores", async ({ browser }) => {
    const page = await limitedDevice(browser, [ONLY_TODO]);
    await expect(editor(page, "buy primer")).toBeVisible();
    await onServer(change("paint", "parent", "garden"));
    await pullNow(page);
    await expect(row(page, "paint the fence")).toHaveCount(0);
    await expect(row(page, "buy primer")).toHaveCount(0);
    await search(page, "primer");
    await expect(page.locator("#search-summary")).toContainText("No matches");
    await expect.poll(() => browserHolds(page, "buy primer")).toBe(false);
    await expect.poll(() => browserHolds(page, "call the vet")).toBe(true);
  });

  test("whose reach shrinks while it holds unsent changes drops those outside it and reaches Synced", async ({ browser }) => {
    const page = await limitedDevice(browser, [ONLY_TODO, ONLY_ARGUMENTS]);
    await page.context().setOffline(true);
    await clickEnd(page, "tea over coffee");
    await page.keyboard.type(", always");
    await page.keyboard.press("Enter");
    await page.keyboard.type("milk first");
    await clickEnd(page, "call the vet");
    await page.keyboard.type(" today");
    await expect(page.locator("#sync-status")).toHaveAttribute("data-status", "offline");
    await onServer(change("rule-2", "deleted", true));

    await page.context().setOffline(false);
    await pullNow(page);
    await expect(page.locator("#toast")).toHaveText(OUTSIDE);
    await synced(page);
    await expect(row(page, "Arguments")).toHaveCount(0);
    await expect.poll(async () => (await fromServer("call")).text).toBe("call the vet today");
    expect((await fromServer("tea")).text).toBe("tea over coffee");
    await expect.poll(async () => (await storedValue(page, "sync")).pending).toEqual([]);
    expect(await browserHolds(page, "milk first")).toBe(false);
  });

  test("that only reads shows the notice on an edit and still folds, which sends nothing", async ({ browser }) => {
    const page = await limitedDevice(browser, [], { access: "read" });
    const { seq } = await onServer();
    await clickEnd(page, "garden");
    await page.keyboard.type(" shed");
    await expect(page.locator("#toast")).toHaveText(READS_ONLY);
    await expect(editor(page, "garden")).toBeVisible();
    expect(await isGrey(page, "garden")).toBe(false);

    await expect(editor(page, "tea over coffee")).toBeVisible();
    await clickEnd(page, "Arguments");
    await page.keyboard.press("ControlOrMeta+ArrowUp");
    await expect(row(page, "tea over coffee")).toHaveCount(0);
    await pullNow(page);
    await synced(page);
    await expect.poll(async () => (await storedValue(page, "sync")).replica.arguments.collapsed?.value).toBe(true);
    await page.reload();
    await synced(page);
    await expect(row(page, "tea over coffee")).toHaveCount(0);
    expect((await onServer()).seq).toBe(seq);
  });

  test("without Settings in its reach starts, a built-in shortcut works, and no kept heading is made", async ({ browser }) => {
    const before = [...(await itemsOnServer()), "tablet", "rule-1"].sort();
    const page = await limitedDevice(browser, [ONLY_TODO]);
    await page.reload();
    await synced(page);
    await expect(editor(page, "paint the fence")).toBeVisible();
    await expect(row(page, "Settings")).toHaveCount(0);

    await clickEnd(page, "paint the fence");
    await page.keyboard.press("ControlOrMeta+ArrowUp");
    await expect(row(page, "buy primer")).toHaveCount(0);
    await expect.poll(async () => (await fromServer("paint")).collapsed).toBe(true);
    await pullNow(page);
    await synced(page);
    expect(await itemsOnServer()).toEqual(before);
  });

  test("is named in the Sync dialog with what it reaches", async ({ browser }) => {
    const page = await limitedDevice(browser, [ONLY_TODO, ONLY_ARGUMENTS]);
    await openSyncDialog(page);
    await expect(page.locator("#sync-state")).toHaveText(/^Synced at .+ as Tablet\. It reaches TODO: and Arguments, and reads and writes\.$/);
    await page.keyboard.press("Escape");

    await onServer(change("rule-1", "text", ALL_BUT_SECRET), change("rule-2", "deleted", true), change("tablet", "prop:access", "read"));
    await pullNow(page);
    await expect(editor(page, "garden")).toBeVisible();
    await openSyncDialog(page);
    await expect(page.locator("#sync-state")).toHaveText(/^Synced at .+ as Tablet\. It reaches everything but 1 subtree, and only reads\.$/);
  });

  test("that holds items when it is paired waits for a second tap, and sends nothing of its old outline", async ({ browser }) => {
    const token = await pairedClient([ONLY_TODO]);
    const before = await itemsOnServer();
    const page = await device(browser);
    await fillSyncDialog(page, token);
    await expect(page.locator("#sync-state")).toHaveText("This device's outline will be replaced by what Tablet reaches.");
    await expect(editor(page, "something else")).toHaveCount(1);
    expect(await storedValue(page, "sync")).toBeFalsy();

    await page.getByRole("button", { name: "Replace and connect" }).click();
    await expect(page.locator("#toast")).toHaveText("Connected: showing what Tablet reaches");
    await expect(editor(page, "paint the fence")).toBeVisible();
    await expect(row(page, "something else")).toHaveCount(0);
    await synced(page);
    expect(await itemsOnServer()).toEqual(before);
  });

  test("shows a search hit on a path item grey, which refuses typing with the notice", async ({ browser }) => {
    const page = await limitedDevice(browser, [ONLY_TODO]);
    await search(page, "work");
    const hit = page.locator(".tree .item.outside > .row .text", { hasText: /^Work$/ });
    await expect(hit).toBeVisible();
    await expect(hit).toHaveCSS("color", await muted(page));
    await hit.click();
    await page.keyboard.press("End");
    await page.keyboard.type(" at home");
    await expect(page.locator("#toast")).toHaveText(OUTSIDE);
    await expect(hit).toHaveText("Work");
  });

  test("forgets the undo steps from before it became read-only", async ({ browser }) => {
    const page = await limitedDevice(browser, [ONLY_TODO]);
    await clickEnd(page, "call the vet");
    await page.keyboard.type(" today");
    await expect.poll(async () => (await fromServer("call")).text).toBe("call the vet today");
    await onServer(change("tablet", "prop:access", "read"));
    await pullNow(page);
    await expect.poll(async () => (await storedValue(page, "sync")).client.access).toBe("read");
    await synced(page);
    await expect(page.locator("#toast")).toBeHidden();
    await clickEnd(page, "call the vet today");
    for (let press = 0; press < 10; press++) await page.keyboard.press("ControlOrMeta+z");
    expect(await page.locator("#toast").isVisible()).toBe(false);
    await expect(editor(page, "call the vet today")).toBeVisible();
  });

  test("keeps the text of a capture the server would refuse in the open dialog", async ({ browser }) => {
    const page = await limitedDevice(browser, [ONLY_TODO]);
    await page.goto("./?capture&text=milk");
    await page.getByRole("button", { name: "Capture", exact: true }).click();
    await expect(page.locator("#capture-dialog #capture-refusal")).toHaveText(OUTSIDE);
    await expect(page.locator("#capture-text")).toHaveValue("milk");
    await expect(page.locator("#capture-dialog")).toBeVisible();
  });
});

test("a device keeps its own undo steps while what it sends comes back", async ({ browser }) => {
  const page = await limitedDevice(browser, [ONLY_TODO]);
  await clickEnd(page, "call the vet");
  await page.keyboard.type(" today");
  await expect.poll(async () => (await fromServer("call")).text).toBe("call the vet today");
  await synced(page);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await fromServer("call")).text).toBe("call the vet");
});

test("a device takes in the rest of the outline once its limit is lifted, and the limit again", async ({ browser }) => {
  const page = await limitedDevice(browser, [ONLY_TODO]);
  await onServer(change("rule-1", "deleted", true));
  await pullNow(page);
  await expect(editor(page, "garden")).toBeVisible();
  expect(await isGrey(page, "Work")).toBe(false);
  await clickEnd(page, "garden");
  await page.keyboard.type(" shed");
  await expect.poll(async () => (await fromServer("garden")).text).toBe("garden shed");

  await onServer(change("rule-1", "deleted", false));
  await pullNow(page);
  await expect(row(page, "garden shed")).toHaveCount(0);
  expect(await isGrey(page, "Work")).toBe(true);
});

test("a second tab lets go of what the first one lost", async ({ browser }) => {
  const page = await limitedDevice(browser, [ONLY_TODO]);
  const tab = await page.context().newPage();
  await tab.goto("./");
  await synced(tab);
  await tab.route("**/sync", (route) => route.abort());
  await onServer(change("paint", "parent", "garden"));
  await pullNow(page);
  await expect(row(page, "paint the fence")).toHaveCount(0);
  await expect(row(tab, "paint the fence")).toHaveCount(0);
  await clickEnd(tab, "call the vet");
  await tab.keyboard.type(" today");
  await expect(editor(page, "call the vet today")).toBeVisible();
  expect(await browserHolds(page, "buy primer")).toBe(false);
});

test("a deletion refused for what is left out under it brings the item and what was under it back", async ({ browser }) => {
  const page = await limitedDevice(browser, ["Except: [[id:primer][buy primer]]"]);
  await clickEnd(page, "TODO:");
  await page.keyboard.press("ControlOrMeta+Shift+Backspace");
  await expect(page.locator("#toast")).toHaveText(OUTSIDE);
  await synced(page);
  await expect(editor(page, "TODO:")).toBeVisible();
  await expect(editor(page, "call the vet")).toBeVisible();
  expect((await fromServer("call")).deleted).not.toBe(true);
});

test("bookmarking and the list of bookmarks show the notice on a device that does not reach them", async ({ browser }) => {
  const page = await limitedDevice(browser, [ONLY_TODO]);
  await page.goto("./#/todo");
  await runCommand(page, "bookmark this page");
  await expect(page.locator("#toast")).toHaveText(OUTSIDE);
  await expect(row(page, "Bookmarks")).toHaveCount(0);
  await expect(page.locator("#title")).toHaveText("TODO:");
});

test("the title of a zoomed path item is grey, and so is what mirrors one in the list and on a board", async ({ browser }) => {
  await onServer(...item("mirror", "todo", "", "c"), change("mirror", "prop:mirror", "work"), ...item("inside", "call", "", "a"), change("inside", "prop:mirror", "work"));
  const page = await limitedDevice(browser, [ONLY_TODO]);
  const grey = await muted(page);
  const shown = (id: string) => page.locator(`.outside > .row [data-id="${id}"][data-target="work"]`);
  await expect(shown("mirror")).toHaveCSS("color", grey);
  await page.goto("./#/work");
  await expect(page.locator("#title")).toHaveText("Work");
  await expect(page.locator("#title")).toHaveCSS("color", grey);

  await onServer(change("todo", "prop:view", "board"));
  await pullNow(page);
  await page.goto("./#/todo");
  await expect(page.locator("#title")).not.toHaveCSS("color", grey);
  for (const text of [".board-column.outside > .row > .text", ".board-card.outside > .row > .text"]) {
    await expect(page.locator(text)).toHaveCount(1);
    await expect(page.locator(text)).toHaveCSS("color", grey);
  }
});

test("a query lists a path item grey", async ({ browser }) => {
  await onServer(...item("query", "todo", "Open", "c"), change("query", "prop:type", "query"), change("query", "prop:query", "is:open"));
  const page = await limitedDevice(browser, [ONLY_TODO]);
  await page.goto("./#/query");
  await expect(page.locator(".listed-item.outside .text", { hasText: /^Work$/ })).toHaveCSS("color", await muted(page));
});

test("moving an item to a place outside the reach shows the notice and moves nothing", async ({ browser }) => {
  const page = await limitedDevice(browser, [ONLY_TODO]);
  await clickEnd(page, "call the vet");
  await runCommand(page, "Move to");
  await page.keyboard.type("Work");
  await page.keyboard.press("Enter");
  await expect(page.locator("#toast")).toHaveText(OUTSIDE);
  await synced(page);
  expect((await fromServer("call")).parent).toBe("todo");
});

test("a capture makes its missing target page inside the reach", async ({ browser }) => {
  await onServer(...item("template", "todo", "Day", "d"), change("template", "prop:capture", "Work / TODO: / Today"));
  const page = await limitedDevice(browser, [ONLY_TODO]);
  await page.goto("./?capture&text=milk");
  await page.getByRole("button", { name: "Capture", exact: true }).click();
  await expect(page.locator("#capture-dialog")).toBeHidden();
  await expect(editor(page, "milk")).toBeVisible();
  await expect.poll(async () => (await onServer()).changes.some(({ field, value }) => field === "text" && value === "milk")).toBe(true);
});

test("a capture whose path leads through a place outside is refused, and files nowhere else", async ({ browser }) => {
  await onServer(...item("template", "todo", "Secret", "d"), change("template", "prop:capture", "Work / Hidden / TODO:"));
  const page = await limitedDevice(browser, [ONLY_TODO]);
  await page.goto("./?capture&text=milk");
  await page.getByRole("button", { name: "Capture", exact: true }).click();
  await expect(page.locator("#capture-refusal")).toHaveText(OUTSIDE);
  await expect(row(page, "milk")).toHaveCount(0);
});

test("a device that reaches a part and only reads shows no item grey", async ({ browser }) => {
  const page = await limitedDevice(browser, [ONLY_TODO], { access: "read" });
  await expect(editor(page, "Work")).toBeVisible();
  expect(await isGrey(page, "Work")).toBe(false);
});

test("several lines pasted inside the reach keep their nesting and notes", async ({ browser }) => {
  const page = await limitedDevice(browser, [ONLY_TODO]);
  await clickEnd(page, "call the vet");
  await page.keyboard.press("Enter");
  await paste(page, "- one\n  - two\n    - three");
  await expect(editor(page, "three")).toBeVisible();
  await expect.poll(async () => (await onServer()).changes.some(({ field, value }) => field === "text" && value === "three")).toBe(true);
});

test("an import into a grey page shows the notice alone", async ({ browser }) => {
  const page = await limitedDevice(browser, [ONLY_TODO]);
  await page.goto("./#/work");
  await expect(page.locator("#title")).toHaveText("Work");
  await page.locator("#import-file").setInputFiles({ name: "notes.md", mimeType: "text/plain", buffer: Buffer.from("- one\n- two") });
  await expect(page.locator("#toast")).toHaveText(OUTSIDE);
});

test("folding a grey item leaves the undo steps as they are", async ({ browser }) => {
  const page = await limitedDevice(browser, [ONLY_TODO]);
  await clickEnd(page, "Work");
  await page.keyboard.press("ControlOrMeta+ArrowUp");
  await expect(row(page, "call the vet")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+ArrowDown");
  await clickEnd(page, "call the vet");
  await page.keyboard.type(" today");
  await expect.poll(async () => (await fromServer("call")).text).toBe("call the vet today");
  await onServer(change("garden", "parent", "arguments"));
  await pullNow(page);
  await synced(page);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await fromServer("call")).text).toBe("call the vet");
});

test("undoing a deletion that is on its way to the server brings the item back, there too", async ({ browser }) => {
  const page = await limitedDevice(browser, [ONLY_TODO]);
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/sync", async (route) => {
    const response = await route.fetch();
    if (route.request().postData()!.includes('"deleted"')) await held;
    await route.fulfill({ response });
  });
  await clickEnd(page, "call the vet");
  const sent = page.waitForRequest((request) => (request.postData() ?? "").includes('"deleted"'));
  await page.keyboard.press("ControlOrMeta+Shift+Backspace");
  await sent;
  await page.keyboard.press("ControlOrMeta+z");
  await expect(row(page, "call the vet")).toBeVisible();
  answer();
  await expect.poll(async () => (await fromServer("call")).deleted).toBe(false);
  await synced(page);
  await expect(row(page, "call the vet")).toBeVisible();
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("undoing a deletion that the server took brings the item back under its id", async ({ browser }) => {
  const page = await limitedDevice(browser, [ONLY_TODO]);
  await clickEnd(page, "paint the fence");
  await page.keyboard.press("ControlOrMeta+Shift+Backspace");
  await expect.poll(async () => (await fromServer("primer")).deleted).toBe(true);
  await synced(page);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(row(page, "buy primer")).toBeVisible();
  for (const id of ["paint", "primer"]) await expect.poll(async () => (await fromServer(id)).deleted).toBe(false);
  await synced(page);
  await expect(row(page, "buy primer")).toBeVisible();
});

test("the trash holds what another client deleted in the part it reaches, as by another client, and nothing else", async ({ browser }) => {
  const page = await limitedDevice(browser, [ONLY_TODO]);
  await onServer(...["paint", "primer", "garden", "secret", "tea"].map((id) => change(id, "deleted", true)));
  await pullNow(page);
  await expect(row(page, "paint the fence")).toHaveCount(0);
  await row(page, "Trash").locator(".bullet").click();
  await expect(page.locator(".trash-explain")).toHaveText("What was deleted in the part this device reaches stays here for 30 days. Then it is erased.");
  await expect(page.locator(".trash-title")).toHaveText(["paint the fence"]);
  await expect(page.locator(".trash-when")).toHaveText("just now by another client · 2 items");
  for (const elsewhere of ["garden", "Secret", "tea over coffee"]) expect(await browserHolds(page, elsewhere)).toBe(false);

  await page.getByRole("button", { name: "Put back" }).click();
  await expect(page.locator("#toast span")).toHaveText("Put back in Work / TODO:");
  for (const id of ["paint", "primer"]) await expect.poll(async () => (await fromServer(id)).deleted).toBe(false);
  await synced(page);
  await page.locator("#toast").getByRole("button", { name: "Open" }).click();
  await expect(row(page, "buy primer")).toBeVisible();
  expect((await fromServer("garden")).deleted).toBe(true);
});

test("undoing an encryption that is on its way to the server shows the notice", async ({ browser }) => {
  const page = await limitedDevice(browser, [ONLY_TODO]);
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/sync", async (route) => {
    const response = await route.fetch();
    if (route.request().postData()!.includes('"deleted"')) await held;
    await route.fulfill({ response });
  });
  await clickEnd(page, "paint the fence");
  const sent = page.waitForRequest((request) => (request.postData() ?? "").includes('"deleted"'));
  await encrypt(page, "home");
  await sent;
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.locator("#toast")).toHaveText(OUTSIDE);
  await expect(row(page, "buy primer")).toBeVisible();
  answer();
  await synced(page);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("what is made private and public again is on the server under ids it takes", async ({ browser }) => {
  const page = await limitedDevice(browser, [ONLY_TODO]);
  await clickEnd(page, "paint the fence");
  await encrypt(page, "home");
  const isReadable = async () => (await onServer()).changes.some(({ field, value }) => field === "text" && value === "buy primer");
  await expect.poll(isReadable).toBe(false);
  await synced(page);
  await clickEnd(page, "paint the fence");
  await encrypt(page, "Make public");
  await expect.poll(isReadable).toBe(true);
  await synced(page);
  await expect(editor(page, "buy primer")).toBeVisible();
});

test("the question before a replacement stays while the status changes, and what it was asked about while the dialog is closed", async ({ browser }) => {
  const question = "This device's outline will be replaced by what Tablet reaches.";
  const page = await limitedDevice(browser, [ONLY_TODO]);
  const token = await pairedClient([ONLY_TODO]);
  await fillSyncDialog(page, token);
  await expect(page.locator("#sync-state")).toHaveText(question);
  await pullNow(page);
  await expect(page.locator("#sync-status")).toHaveAttribute("data-status", "refused");
  await expect(page.locator("#sync-state")).toHaveText(question);

  await page.locator("#sync-close").click();
  await openSyncDialog(page);
  await expect(page.locator("#sync-token")).toHaveValue(token);
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.locator("#sync-state")).toHaveText(question);
});

/** Paired as Tablet, whose row holds `rules`; it replaced an outline that read "something else". */
async function limitedDevice(browser: Browser, rules: string[], { access }: { access?: "read" } = {}): Promise<Page> {
  const page = await device(browser);
  await fillSyncDialog(page, await pairedClient(rules, access));
  await page.getByRole("button", { name: "Replace and connect" }).click();
  await expect(page.locator("#sync-dialog")).toBeHidden();
  await synced(page);
  return page;
}

async function device(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await freshOutline(page, "something else");
  return page;
}

async function pairedClient(rules: string[], access: "read" | null = null): Promise<string> {
  await onServer(...item("tablet", "clients", "Tablet", "a"), ...(access ? [change("tablet", "prop:access", access)] : []), ...rules.flatMap((rule, index) => item(`rule-${index + 1}`, "tablet", rule, `a${index}`)));
  const response = await fetch(`${server.url}/clients/tablet/token`, { method: "POST", headers: { Authorization: `Bearer ${server.token}` } });
  return ((await response.json()) as { token: string }).token;
}

function item(id: string, parent: string, text: string, position: string): Change[] {
  return Object.entries({ text, parent, position }).map(([field, value]) => change(id, field, value));
}

function change(id: string, field: string, value: Value): Change {
  return { item: id, field, value, clock: `${Date.now().toString(36).padStart(11, "0")}-00000-other` };
}

/** Sends changes the way another device that reaches everything does, and gives what the server holds then. */
async function onServer(...changes: Change[]): Promise<{ seq: number; changes: Change[] }> {
  const response = await fetch(`${server.url}/sync`, { method: "POST", headers: { Authorization: `Bearer ${server.token}` }, body: JSON.stringify({ since: 0, schema: SCHEMA, changes }) });
  expect(response.status).toBe(200);
  return response.json();
}

async function fromServer(id: string): Promise<Record<string, Value>> {
  const { changes } = await onServer();
  return Object.fromEntries(changes.filter((each) => each.item === id).map(({ field, value }) => [field, value]));
}

async function itemsOnServer(): Promise<string[]> {
  return [...new Set((await onServer()).changes.map((each) => each.item))].sort();
}

async function openSyncDialog(page: Page): Promise<void> {
  await openMenu(page);
  await page.getByRole("button", { name: "Sync…" }).click();
}

async function fillSyncDialog(page: Page, token: string): Promise<void> {
  await openSyncDialog(page);
  await page.locator("#sync-server").fill(server.url);
  await page.locator("#sync-token").fill(token);
  await page.getByRole("button", { name: "Connect" }).click();
}

async function synced(page: Page): Promise<void> {
  await expect(page.locator("#sync-status")).toHaveAttribute("data-status", "synced");
}

/** Pulls now instead of waiting for the next poll, the way switching back to the tab does. */
async function pullNow(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
}

async function search(page: Page, words: string): Promise<void> {
  await page.keyboard.press("Escape");
  await page.locator("#search").fill(words);
}

async function runCommand(page: Page, command: string): Promise<void> {
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type(`>${command}`);
  await page.keyboard.press("Enter");
}

/** Chooses `choice` where a key for the item with the caret is asked for. */
async function encrypt(page: Page, choice: string): Promise<void> {
  await page.keyboard.press("Control+j");
  await page.keyboard.press("x");
  await page.keyboard.type(choice);
  await page.keyboard.press("Enter");
}

async function paste(page: Page, text: string): Promise<void> {
  await page.evaluate((pasted) => {
    const data = new DataTransfer();
    data.setData("text/plain", pasted);
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

async function browserHolds(page: Page, text: string): Promise<boolean> {
  return JSON.stringify([await storedValue(page, "doc"), await storedValue(page, "sync")]).includes(text);
}

async function isGrey(page: Page, text: string): Promise<boolean> {
  return (await editor(page, text).evaluate((shown) => getComputedStyle(shown).color)) === (await muted(page));
}

function muted(page: Page): Promise<string> {
  return page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("span"));
    probe.style.color = "var(--muted)";
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  });
}
