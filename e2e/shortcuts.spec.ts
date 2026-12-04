import { expect, test } from "@playwright/test";
import { clickEnd, expectOutline, freshOutline } from "./helpers";

const SETTINGS = `
Settings
  Shortcuts | :shortcuts: on; :duplicate: Mod+j g; :bold: Mod+Shift+e; :tag: g; :zoom-inn: Ctrl+]
task
`;

function helpRow(page: import("@playwright/test").Page, label: string | RegExp) {
  return page.locator("#help-grid .help-label").filter({ hasText: label });
}

test("a shortcut set in the outline replaces the command's default keys", async ({ page }) => {
  await freshOutline(page, SETTINGS);
  await clickEnd(page, "task");
  await page.keyboard.press("ControlOrMeta+Shift+d");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("d");
  await expectOutline(page, "Settings\n  Shortcuts\ntask");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("g");
  await expectOutline(page, "Settings\n  Shortcuts\ntask\ntask");
});

test("a set key taken from another command works for the new one only", async ({ page }) => {
  await freshOutline(page, SETTINGS);
  await clickEnd(page, "task");
  await page.keyboard.press("Shift+Home");
  await page.keyboard.press("ControlOrMeta+Shift+e");
  await expectOutline(page, "Settings\n  Shortcuts\n**task**");
  await expect(page.locator(".note:visible")).toHaveCount(0);
});

test("the help shows command names, the keys set, the keys taken and the settings refused", async ({ page }) => {
  await freshOutline(page, SETTINGS);
  await page.keyboard.press("?");
  const duplicate = helpRow(page, "Duplicate item");
  await expect(duplicate.locator(".help-name")).toHaveText("duplicate");
  await expect(duplicate.locator("+ .help-keys")).toHaveText("CtrlJ G");
  await expect(helpRow(page, /^Code block/)).toContainText("now runs bold");
  await expect(helpRow(page, "Agenda")).toContainText("now runs duplicate");
  await expect(helpRow(page, /^Code block/).locator("+ .help-keys")).toHaveText("none");
  const refused = page.locator("#help .help-refused");
  await expect(refused).toContainText("tag: g types a character");
  await expect(refused).toContainText("zoom-inn: Ctrl+] no command has this name");
  await expect(page.locator("#help-grid > :last-child")).toHaveText(
    "Set your own under Settings → Shortcuts: an item named after a command, with its keys in the key column, e.g. tag with Mod+j g; several keys separated by commas, none to unbind. An item with the property shortcuts: on still works anywhere: one property per command.",
  );
});

test("a setting typed into the outline applies once the note is left, and the prefix panel shows it", async ({ page }) => {
  await freshOutline(page, "My keys | :shortcuts: on\ntask");
  await clickEnd(page, "My keys");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type(":kind: Mod+j y");
  await clickEnd(page, "task");
  await page.keyboard.press("ControlOrMeta+j");
  await expect(page.locator("#prefix-keys")).toContainText("YSet the kind");
  await expect(page.locator("#prefix-keys")).not.toContainText("KSet the kind");
  await page.keyboard.press("y");
  await expect(page.locator("#palette .palette-hint")).toContainText("Shown as a badge");
});

test("a row added under Settings / Shortcuts with keys in its key column runs the command by them, without a reload", async ({ page }) => {
  await freshOutline(page, "task");
  await page.goto("./#/shortcuts");
  await expect(page.locator("#title")).toHaveText("Shortcuts");
  await clickEnd(page, "About Shortcuts");
  await page.keyboard.press("Enter");
  await page.keyboard.type("duplicate");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("p");
  await page.keyboard.type("key");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Mod+j g");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.goto("./#/");
  await clickEnd(page, "task");
  await page.keyboard.press("ControlOrMeta+j");
  await page.keyboard.press("g");
  await expectOutline(page, "task\ntask");
});
