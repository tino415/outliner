import { Locator, Page, expect, test } from "@playwright/test";
import { animationsEnded, clickEnd, expectOutline, freshOutline, row } from "./helpers";

function helpRow(page: Page, label: string | RegExp) {
  return page.locator("#help-grid .help-label").filter({ hasText: label });
}

/** A row by its id: under Shortcuts many rows share a key, as i under Ctrl and under Ctrl → j. */
function rowWithId(page: Page, id: string) {
  return page.locator(".row").filter({ has: page.locator(`:scope > .body > .text[data-id="${id}"]`) });
}

function commandCell(target: Locator) {
  return target.locator(`.cell[data-key="command"]`);
}

/** A row added after the row `after` on the page of `parent`, its command picked in its cell. */
async function addKeyRow(page: Page, parent: string, after: string, key: string, command?: string) {
  await page.goto(`./#/${parent}`);
  await page.locator(`.text[data-id="${after}"]`).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type(key);
  await page.keyboard.press("Escape");
  if (command === undefined) return;
  const added = rowWithId(page, (await page.locator(".item.marked > .row > .body > .text").getAttribute("data-id"))!);
  await commandCell(added).click();
  await page.keyboard.type(command);
  await page.keyboard.press("Enter");
  await expect(commandCell(added)).toHaveText(command);
}

test("g added under Ctrl with a command runs it, and the help lists it as Ctrl G", async ({ page }) => {
  await freshOutline(page, "task");
  await addKeyRow(page, "key.Ctrl", "key.Ctrl.i", "g", "Duplicate item");
  await page.goto("./#/");
  await clickEnd(page, "task");
  await page.keyboard.press("Control+g");
  await expectOutline(page, "task\ntask");
  await page.keyboard.press("Escape");
  await page.keyboard.press("?");
  await expect(helpRow(page, /^Duplicate item/).locator("+ .help-keys")).toHaveText("Ctrl⇧DorCtrlGorCtrlJ D");
});

test("Ctrl-N marks the next item with a PC row under Ctrl → n", async ({ page }) => {
  await freshOutline(page, "Bread\nCoffee");
  await addKeyRow(page, "key.Ctrl.n", "key.Ctrl.n.Mac", "PC", "Next item");
  await page.goto("./#/");
  await clickEnd(page, "Bread");
  await page.keyboard.press("Escape");
  const marked = page.locator(".item.marked > .row > .body > .text");
  await expect(marked).toHaveText("Bread");
  await page.keyboard.press("Control+n");
  await expect(marked).toHaveText("Coffee");
});

test("the help says where keys are set", async ({ page }) => {
  await freshOutline(page, "task");
  await page.keyboard.press("?");
  await expect(page.locator("#help-grid > :last-child")).toHaveText(
    "Set your own under Settings → Shortcuts: a row under Ctrl or Cmd is a key, a row under a key the key after it, and the command column says what it runs, e.g. Ctrl → j → u with Show the path; none takes a key away.",
  );
});

test("a row added after d shows before it, and dragging it below d is refused", async ({ page }) => {
  await freshOutline(page, "task");
  await addKeyRow(page, "key.Ctrl.j.i", "key.Ctrl.j.i.d", "c");
  const texts = page.locator("#tree .row .text");
  await expect(texts).toHaveText(["c", "d", "i"]);
  await animationsEnded(page.locator("#tree"));
  const from = (await row(page, "c").locator(".bullet").boundingBox())!;
  const to = (await rowWithId(page, "key.Ctrl.j.i.i").boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 40, to.y + to.height - 2, { steps: 10 });
  await page.mouse.up();
  await expect(page.locator("#toast")).toHaveText("Rows under Shortcuts stay in alphabetical order");
  await expect(texts).toHaveText(["c", "d", "i"]);
});

test("opening a command cell lists the commands and none, and a pick writes its name", async ({ page }) => {
  await freshOutline(page, "task");
  await page.goto("./#/key.Ctrl");
  await commandCell(rowWithId(page, "key.Ctrl.b")).click();
  const options = page.locator("#palette .palette-text");
  await expect(options.first()).toHaveText("Add or leave a note");
  await expect(options.filter({ hasText: /^none$/ })).toHaveCount(1);
  await page.keyboard.type("Italic");
  await expect(options).toHaveText(["Italic", "Remove command"]);
  await page.keyboard.press("Enter");
  await expect(commandCell(rowWithId(page, "key.Ctrl.b"))).toHaveText("Italic");
});

test("a row that cannot be used is marked, and says why under its name", { tag: "@phone" }, async ({ page }) => {
  await freshOutline(page, "task");
  await addKeyRow(page, "key.Ctrl", "key.Ctrl.i", "Hyper");
  await expect(row(page, "Hyper").locator("xpath=..")).toHaveClass(/check-bad/);
  await expect(row(page, "Hyper").locator(".row-problem")).toHaveText("no key has this name");
  await expect(row(page, "Hyper").locator(".row-problem")).toBeVisible();
  await expect(row(page, "Hyper").locator(".text")).toHaveAttribute("title", "no key has this name");
});

test("a row with no name given a command says the key has no name", async ({ page }) => {
  await freshOutline(page, "task");
  await addKeyRow(page, "key.Ctrl", "key.Ctrl.i", "", "Bold");
  const unnamed = page.locator(".row").filter({ has: page.locator(":scope > .body > .text.empty") });
  await expect(unnamed.locator(".row-problem")).toHaveText("the key has no name");
});

test("the palette offers Copy link, and the page's link beside it while an item is edited", async ({ page }) => {
  await freshOutline(page, "Plan\n  task");
  await page.locator(".row").filter({ hasText: "Plan" }).first().locator(".bullet").click();
  await expect(page.locator("#title")).toHaveText("Plan");
  await page.mouse.click(2, page.viewportSize()!.height - 2);
  await expect(page.locator(".item.marked")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type(">copy link");
  await expect(page.locator("#palette .palette-text")).toHaveText(["Copy link"]);
  await page.keyboard.press("Escape");
  await clickEnd(page, "task");
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type(">copy link");
  await expect(page.locator("#palette .palette-text")).toHaveText(["Copy link", "Copy link to this page"]);
});
