import { Page, expect, test } from "@playwright/test";
import { clickEnd, expectOutline, freshOutline } from "./helpers";

const SETTINGS = `
Settings
  Shortcuts | :shortcuts: on; :Bold: Mod+Shift+e; :Code: g; :zoom: Ctrl+]
task
`;

function helpRow(page: Page, label: string | RegExp) {
  return page.locator("#help-grid .help-label").filter({ hasText: label });
}

async function addShortcutRow(page: Page, name: string, keys: string) {
  await page.goto("./#/shortcuts");
  await expect(page.locator("#title")).toHaveText("Shortcuts");
  await clickEnd(page, "About Shortcuts");
  await page.keyboard.press("Enter");
  await page.keyboard.type(name);
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("p");
  await page.keyboard.type("key");
  await page.keyboard.press("Enter");
  await page.keyboard.type(keys);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.goto("./#/");
}

test("a shortcut set in the outline replaces the command's default keys", async ({ page }) => {
  await freshOutline(page, "task");
  await addShortcutRow(page, "Duplicate item", "Mod+j g");
  await clickEnd(page, "task");
  await page.keyboard.press("ControlOrMeta+Shift+d");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("d");
  await expectOutline(page, "task");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("g");
  await expectOutline(page, "task\ntask");
});

test("a set key taken from another command works for the new one only", async ({ page }) => {
  await freshOutline(page, SETTINGS);
  await clickEnd(page, "task");
  await page.keyboard.press("Shift+Home");
  await page.keyboard.press("ControlOrMeta+Shift+e");
  await expectOutline(page, "Settings\n  Shortcuts\n**task**");
  await expect(page.locator(".note:visible")).toHaveCount(0);
});

test("the help names each command once, with its hint, the keys set, the keys taken and the settings refused", async ({ page }) => {
  await freshOutline(page, SETTINGS);
  await addShortcutRow(page, "Duplicate item", "Mod+j g");
  await page.keyboard.press("?");
  await expect(page.locator("#help-grid .help-name")).toHaveCount(0);
  await expect(helpRow(page, /^Duplicate item/).locator("+ .help-keys")).toHaveText("CtrlJ G");
  await expect(helpRow(page, /^Agenda/).locator(".help-hint")).toHaveText("overdue, today and the next 7 days");
  await expect(helpRow(page, /^Agenda/)).toContainText("now runs Duplicate item");
  await expect(helpRow(page, /^Code block/)).toContainText("now runs Bold");
  await expect(helpRow(page, /^Code block/).locator("+ .help-keys")).toHaveText("none");
  const refused = page.locator("#help .help-refused");
  await expect(refused).toContainText("Code: g types a character");
  await expect(refused).toContainText("zoom: Ctrl+] no command has this name");
  await expect(page.locator("#help-grid > :last-child")).toHaveText(
    "Set your own under Settings → Shortcuts: an item named as a command is here, with its keys in the key column, e.g. Add a tag with Mod+j g; several keys separated by commas, none to unbind. An item with the property shortcuts: on still works anywhere: one property per command.",
  );
});

test("a setting typed into the outline applies once the note is left, and the prefix panel shows it", async ({ page }) => {
  await freshOutline(page, "My keys | :shortcuts: on\ntask");
  await clickEnd(page, "My keys");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type(":Agenda: Mod+j y");
  await clickEnd(page, "task");
  await page.keyboard.press("ControlOrMeta+j");
  await expect(page.locator("#prefix-keys")).toContainText("YAgenda");
  await expect(page.locator("#prefix-keys")).not.toContainText("GAgenda");
  await page.keyboard.press("y");
  await expect(page.locator("#agenda")).toBeVisible();
});

test("a row added under Settings / Shortcuts with keys in its key column runs the command by them, without a reload", async ({ page }) => {
  await freshOutline(page, "Plan\n  a");
  await addShortcutRow(page, "Show this page as a tree", "Mod+j s t");
  await page.locator(".row").filter({ hasText: "Plan" }).first().locator(".bullet").click();
  await expect(page.locator("#title")).toHaveText("Plan");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("s");
  await page.keyboard.press("t");
  await expect(page.locator("#tree.sideways")).toBeVisible();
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
