import { Locator, Page, expect } from "@playwright/test";

/** The row whose text is `text`; tags written after the title are the row's tag chips. */
export function row(page: Page, text: string) {
  const withTitle = (title: string) => page.locator(".row").filter({ has: page.locator(":scope > .body > .text", { hasText: exactly(title) }) });
  const [, title, written] = /^(.*?)((?: #[\p{L}\p{N}_-]+)+)$/u.exec(text) ?? [];
  if (!title) return withTitle(text);
  const chips = written.trim().split(" ").reduce((rows, tag) => rows.filter({ has: page.locator(".props .tag-chip", { hasText: exactly(tag) }) }), withTitle(title));
  return withTitle(text).or(chips);
}

function exactly(text: string): RegExp {
  return new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
}

export function editor(page: Page, text: string) {
  return row(page, text).locator(".text");
}

/** Opens the app on a clean origin, seeded with `outline` (indented text) or the welcome outline. */
export async function freshOutline(page: Page, outline?: string) {
  const seed = outline === undefined ? null : JSON.stringify(docFrom(outline));
  await page.addInitScript((doc) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "yes");
    localStorage.clear();
    if (doc) localStorage.setItem("outliner-lab:doc:v1", doc);
  }, seed);
  await page.goto("./");
  await page.locator(".tree .text").first().waitFor();
}

function docFrom(outline: string) {
  const root = { id: "root", text: "Test", note: "", parent: null as string | null, children: [] as string[], collapsed: false, completed: false, updated: 0 };
  const items: Record<string, typeof root> = { root };
  const stack: { indent: number; item: typeof root }[] = [{ indent: -1, item: root }];
  outline
    .replace(/^\n/, "")
    .trimEnd()
    .split("\n")
    .forEach((line, i) => {
      const indent = line.length - line.trimStart().length;
      while (stack.at(-1)!.indent >= indent) stack.pop();
      const parent = stack.at(-1)!.item;
      const [text, note = ""] = line.trim().split(" | ");
      const item = { ...root, id: `i${i}`, text, note: note.replaceAll("; ", "\n"), parent: parent.id, children: [] as string[] };
      items[item.id] = item;
      parent.children.push(item.id);
      stack.push({ indent, item });
    });
  return { items };
}

/** The visible outline as indented text, two spaces per level. */
export async function outlineText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const lines: string[] = [];
    const walk = (list: Element, depth: number) => {
      for (const li of Array.from(list.children)) {
        const field = li.querySelector(":scope > .row .text") as HTMLElement;
        if (field.dataset.id === "settings" || field.dataset.id === "help") continue;
        const chips = Array.from(li.querySelectorAll(":scope > .row .props .tag-chip"), (chip) => ` ${chip.textContent}`).join("");
        const text = field.textContent + chips;
        const done = li.classList.contains("completed") ? " [x]" : "";
        lines.push("  ".repeat(depth) + text + done);
        const children = li.querySelector(":scope > .children");
        if (children) walk(children, depth + 1);
      }
    };
    walk(document.getElementById("tree")!, 0);
    return lines.join("\n");
  });
}

export async function expectOutline(page: Page, expected: string) {
  const normalized = expected.replace(/^\n/, "").replace(/\n\s*$/, "");
  const indent = Math.min(...normalized.split("\n").map((line) => line.length - line.trimStart().length));
  const dedented = normalized
    .split("\n")
    .map((line) => line.slice(indent))
    .join("\n");
  await expect.poll(() => outlineText(page)).toBe(dedented);
}

export async function caret(page: Page) {
  return page.evaluate(() => {
    const active = document.activeElement as HTMLElement;
    const selection = window.getSelection()!;
    const range = document.createRange();
    range.selectNodeContents(active);
    range.setEnd(selection.anchorNode!, selection.anchorOffset);
    return { text: active.textContent, offset: range.toString().length };
  });
}

export async function clickEnd(page: Page, text: string) {
  const target = editor(page, text);
  await target.click();
  await page.keyboard.press("End");
}

export async function pasteImage(page: Page) {
  await page.evaluate(async () => {
    const pixel = await (await fetch("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")).blob();
    const data = new DataTransfer();
    data.items.add(new File([pixel], "shot.png", { type: "image/png" }));
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
}

export async function pasteText(page: Page, text: string) {
  await page.evaluate((pasted) => {
    const data = new DataTransfer();
    data.setData("text/plain", pasted);
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

export type StoredKey = "doc" | "sync";

/** What the app keeps in IndexedDB under `key` (src/stateStore.ts), or null. */
export async function storedValue<T = any>(page: Page, key: StoredKey): Promise<T | null> {
  return page.evaluate(
    (name) =>
      new Promise((resolve, reject) => {
        const opening = indexedDB.open("outliner-lab-state", 1);
        opening.onerror = () => reject(opening.error);
        opening.onupgradeneeded = () => opening.result.createObjectStore("state");
        opening.onsuccess = () => {
          const request = opening.result.transaction("state").objectStore("state").get(name);
          request.onsuccess = () => resolve(request.result ?? null);
          request.onerror = () => reject(request.error);
        };
      }),
    key,
  ) as Promise<T | null>;
}

/** Reloads once the outline in IndexedDB has an item reading `text`, for a test about what IndexedDB holds rather than about the copy made as the page hides (doc/adr/0087). */
export async function reloadOnceStored(page: Page, text: string): Promise<void> {
  await expect.poll(async () => storedTexts(await storedValue(page, "doc"))).toContain(text);
  await page.reload();
}

export function storedTexts(doc: { items: Record<string, { text: string }> } | null): string[] {
  return Object.values(doc?.items ?? {}).map((item) => item.text);
}

/** Writes `value` the way another tab's save does, and tells the tabs of this browser. */
export async function storeValue(page: Page, key: StoredKey, value: unknown, { announce = true } = {}): Promise<void> {
  await page.evaluate(
    ([name, stored, tell]) =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open("outliner-lab-state", 1);
        opening.onerror = () => reject(opening.error);
        opening.onupgradeneeded = () => opening.result.createObjectStore("state");
        opening.onsuccess = () => {
          const transaction = opening.result.transaction("state", "readwrite");
          transaction.objectStore("state").put(stored, name as string);
          transaction.oncomplete = () => {
            if (tell) {
              const channel = new BroadcastChannel("outliner-lab:stored");
              channel.postMessage(name);
              channel.close();
            }
            resolve();
          };
          transaction.onerror = () => reject(transaction.error);
        };
      }),
    [key, value, announce] as const,
  );
}

/** Drops `key` from IndexedDB without telling the app, as if an older build had never moved it there. */
export async function removeStored(page: Page, key: StoredKey): Promise<void> {
  await page.evaluate(
    (name) =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open("outliner-lab-state", 1);
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const transaction = opening.result.transaction("state", "readwrite");
          transaction.objectStore("state").delete(name);
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
        };
      }),
    key,
  );
}

export const TRIP = "Projects\n  Travel\n    Weekend in Vienna\n      Packing\n        Clothes\n          Rain jacket";

export async function zoomIntoClothes(page: Page) {
  await freshOutline(page, TRIP);
  await page.evaluate(() => (location.hash = "#/i4"));
  await expect(page.locator("#title")).toHaveText("Clothes");
}

/** The breadcrumbs a reader sees, Home and the path button by their labels. */
export async function shownCrumbs(page: Page): Promise<string[]> {
  return page
    .locator("#crumbs")
    .evaluate((crumbs) => [...crumbs.querySelectorAll("a, button")].filter((crumb) => crumb.checkVisibility()).map((crumb) => crumb.getAttribute("aria-label") ?? crumb.textContent!));
}

export async function boxAfterAnimations(locator: Locator) {
  await animationsEnded(locator);
  return (await locator.boundingBox())!;
}

export async function animationsEnded(locator: Locator) {
  await locator.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
}

/** A tap on a touch device, a click elsewhere. */
export async function choose(option: Locator, isMobile: boolean) {
  if (isMobile) await option.tap();
  else await option.click();
}

/** On a touch screen a first tap marks an item and a second edits it (doc/adr/0099). */
export async function tapToEdit(target: Locator) {
  await target.tap();
  await expect(target.locator("xpath=ancestor::*[contains(concat(' ', @class, ' '), ' item ')][1]")).toHaveClass(/\bmarked\b/);
  await target.tap();
}

/** The ⋯ button that shows: in the top bar under a mouse, in the page bar on a touch screen. */
export function menuButton(page: Page): Locator {
  return page.locator("#menu-button, #page-bar-menu").filter({ visible: true });
}

/** On a touch screen the ⋯ button is in the page bar, which comes back once no item is edited or marked. */
export async function openMenu(page: Page) {
  for (const name of ["Done editing", "Back to the page tools"]) {
    const leave = page.locator("#toolbar").getByRole("button", { name, exact: true });
    if (await leave.isVisible()) await leave.click();
  }
  await menuButton(page).click();
}
