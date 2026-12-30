import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AddressInfo } from "node:net";
import { Server } from "node:http";
import { MAX_FILE, createSyncServer } from "../server/app";
import { SHARED as EVERYONE } from "../server/clients";
import { Store } from "../server/store";
import { run } from "../cli/run";
import { MIGRATIONS, SCHEMA } from "../src/migrations";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

const token = "cli-test-token-0123456789";
let server: Server;
let store: Store;
let env: Record<string, string>;

beforeEach(async () => {
  store = new Store(":memory:");
  server = createSyncServer({ store, token, origins: ["*"] });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  env = { OUTLINE_SERVER: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, OUTLINE_TOKEN: token };
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  store.close();
});

async function outline(command: string, stdin = "") {
  const result = await run(splitArgs(command), env, stdin);
  if (result.code !== 0) throw new Error(result.output);
  return result.output;
}

/** Every outline holds the Settings system item; the tests that compare a whole outline leave it and what is under it out. */
async function outlineWithoutBookmarks(command: string, stdin = "") {
  const lines = (await outline(command, stdin)).split("\n");
  const indentOf = (line: string) => line.length - line.trimStart().length;
  let skippingBelow = -1;
  return lines
    .filter((line) => {
      if (skippingBelow >= 0 && indentOf(line) > skippingBelow) return false;
      skippingBelow = -1;
      if (!/^\s*(- )?Settings(\s+\[settings\])?\s*(\d.*)?$/.test(line)) return true;
      skippingBelow = indentOf(line);
      return false;
    })
    .join("\n");
}

function splitArgs(command: string): string[] {
  return [...command.matchAll(/"([^"]*)"|(\S+)/g)].map((match) => match[1] ?? match[2]);
}

describe("outline CLI", () => {
  it("stores a tag written in a title as the tags property and prints it after the title", async () => {
    await outline('add "a #x b"');
    expect(await outlineWithoutBookmarks("show")).toBe("- a b #x");
    expect(await outline("show --json")).toContain('"tags": "x"');
    expect(await outline("find --query \"#x\"")).toContain("a b #x");
  });

  it("takes and prints a quote as > words — source, while --json keeps the raw text and properties", async () => {
    const id = await outline('add "> not x — 2026-11-30, payout review"');
    expect(JSON.parse(await outline(`show ${id} --json`))).toMatchObject({ text: "not x", properties: { type: "quote", source: "2026-11-30, payout review" } });
    expect(await outline(`show ${id}`)).toBe("- > not x — 2026-11-30, payout review");
    expect(await outline("find --query is:quote")).toBe(`${id}  > not x — 2026-11-30, payout review`);
    await expect(run(["edit", id, "> words — ref\nsecond line"], env)).resolves.toMatchObject({ code: 1 });
    await outline(`edit ${id} "> not y"`);
    expect(JSON.parse(await outline(`show ${id} --json`)).properties).toEqual({ type: "quote" });
    await outline(`edit ${id} "plain words"`);
    expect(await outline(`show ${id}`)).toBe("- > plain words");
  });

  it("prints a query node as its title with :type: query and :query: under it, in no one-line form", async () => {
    const id = await outline('add "Open bugs"');
    await outline(`set ${id} type query`);
    await outline(`set ${id} query is:open`);
    expect(await outline(`show ${id}`)).toBe("- Open bugs\n  :type: query\n  :query: is:open");
  });

  it("prints a comment on a file as its title with :type: annotation and :on: under it, and finds it by is:annotation", async () => {
    const id = await outline('add "Why three? The phone is offline for hours"');
    await outline(`set ${id} type annotation`);
    await outline(`set ${id} on "retried three times"`);
    expect(await outline(`show ${id}`)).toBe("- Why three? The phone is offline for hours\n  :type: annotation\n  :on: retried three times");
    expect(await outline("find --query is:annotation")).toBe(`${id}  Why three? The phone is offline for hours`);
  });

  it("adds items, nests them by path and shows the outline", async () => {
    await outline('add "Projects"');
    await outline('add "Garden" --under Projects');
    await outline('add "Plant tomatoes" --under "Projects/Garden"');
    await outline('add "Inbox" --first');
    expect(await outlineWithoutBookmarks("show")).toBe("- Inbox\n- Projects\n  - Garden\n    - Plant tomatoes");
    expect(await outline("show Projects --depth 1")).toBe("- Projects\n  - Garden");
  });

  it("finds items and edits, completes and moves them by id", async () => {
    await outline('add "Projects"');
    const id = await outline('add "Buy seeds" --under Projects');
    await outline('add "Shopping"');
    const found = JSON.parse(await outline("find seeds --json"));
    expect(found).toEqual([{ id, text: "Buy seeds", path: ["Projects"] }]);
    await outline(`edit ${id} "Buy tomato seeds"`);
    await outline(`done ${id}`);
    await outline(`move ${id} --under Shopping`);
    expect(await outlineWithoutBookmarks("show")).toBe("- Projects\n- Shopping\n  - ~~Buy tomato seeds~~");
  });

  it("finds items with the language of query views", async () => {
    await outline('add "Projects"');
    await outline('add "Outliner" --under Projects');
    const open = await outline('add "Query views #feature" --under Projects/Outliner');
    const done = await outline('add "Agenda #feature" --under Projects/Outliner');
    await outline('add "Draft #feature"');
    await outline(`done ${done}`);
    expect(JSON.parse(await outline('find "#feature under:Projects/Outliner" --query --json'))).toEqual([
      { id: open, text: "Query views #feature", path: ["Projects", "Outliner"] },
      { id: done, text: "Agenda #feature", path: ["Projects", "Outliner"] },
    ]);
    expect(await outline('find "#feature is:open -draft" --query')).toBe(`${open}  Projects / Outliner / Query views #feature`);
  });

  it("follows the page's :new: top and :completed: last", async () => {
    await outline('add "TODO"');
    await outline("set TODO new top");
    await outline("set TODO completed last");
    await outline('add "old" --under TODO');
    const newer = await outline('add "newer" --under TODO');
    await outline(`done ${newer}`);
    await outline('add "newest" --under TODO');
    expect(await outline("show TODO")).toBe("- TODO\n  :new: top\n  :completed: last\n  - newest\n  - old\n  - ~~newer~~");
  });

  describe("a file", () => {
    let folder: string;
    let child: string;
    const mockup = "<html>".padEnd(14 * 1024, "x");
    const files = () => store.filesFor(EVERYONE).map(({ item }) => item);

    beforeEach(async () => {
      folder = mkdtempSync(join(tmpdir(), "outline-cli-"));
      writeFileSync(join(folder, "mockup.html"), mockup);
      await outline('add "Todo"');
      child = await outline(`attach Todo ${join(folder, "mockup.html")}`);
    });

    afterEach(() => rmSync(folder, { recursive: true }));

    it("is attached as a last child, or the first under :new: top, named as the file", async () => {
      await outline('add "older" --under Todo');
      const last = await outline(`attach Todo ${join(folder, "mockup.html")}`);
      await outline("set Todo new top");
      const first = await outline(`attach Todo ${join(folder, "mockup.html")}`);
      const shown = JSON.parse(await outline("show Todo --json"));
      expect(shown.children.map((each: { id: string }) => each.id)).toEqual([first, child, expect.any(String), last]);
      expect(shown.children[0]).toMatchObject({ text: "mockup.html", properties: { type: "file" } });
      expect(files().sort()).toEqual([first, child, last].sort());
    });

    it("shows its size after its name, in text, a table, JSON and find", async () => {
      expect(await outline("show Todo")).toBe(`- Todo\n  - [mockup.html](file:${child})  14 KB`);
      expect(await outline("show Todo --columns")).toBe("\nTodo\n  mockup.html  14 KB");
      expect(JSON.parse(await outline("show Todo --json")).children[0]).toMatchObject({ id: child, size: 14 * 1024 });
      expect(await outline("find mockup")).toBe(`${child}  Todo / [mockup.html](file:${child})  14 KB`);
      expect(JSON.parse(await outline("find mockup --json"))).toEqual([{ id: child, text: "mockup.html", path: ["Todo"], size: 14 * 1024 }]);
    });

    it("shows no file when the server has none, and no size when it cannot say", async () => {
      const missing = await outline('add "[gone.png](file:nowhere)"');
      expect(await outline(`show ${missing}`)).toBe(`- [gone.png](file:${missing})  no file`);
      const real = globalThis.fetch;
      const failing = vi.spyOn(globalThis, "fetch").mockImplementation((url, init) =>
        String(url).endsWith("/files") ? Promise.resolve(new Response("busy", { status: 503 })) : real(url, init),
      );
      expect(await outline("show Todo")).toBe(`- Todo\n  - [mockup.html](file:${child})`);
      failing.mockRestore();
    });

    it("has the server asked for sizes only when a file is shown", async () => {
      await outline('add "Plain"');
      const asked = vi.spyOn(globalThis, "fetch");
      await outline("show Plain");
      expect(asked.mock.calls.filter(([url]) => String(url).endsWith("/files"))).toHaveLength(0);
      await outline("show Todo");
      expect(asked.mock.calls.filter(([url]) => String(url).endsWith("/files"))).toHaveLength(1);
      asked.mockRestore();
    });

    it("is saved by its id into a new temporary folder, printing only the path and size", async () => {
      const printed = await outline(`file ${child}`);
      const [path, size] = printed.split("\n");
      expect(size).toBe("14 KB");
      expect(basename(path)).toBe("mockup.html");
      expect(dirname(path).startsWith(join(tmpdir(), "outline-file-"))).toBe(true);
      expect(readFileSync(path, "utf8")).toBe(mockup);
      rmSync(dirname(path), { recursive: true });
    });

    it("is saved by its id to a given path", async () => {
      const copy = join(folder, "copy.html");
      expect(await outline(`file ${child} ${copy}`)).toBe(`${copy}\n14 KB`);
      expect(readFileSync(copy, "utf8")).toBe(mockup);
    });

    it("is the only item file saves", async () => {
      await expect(outline("file Todo")).rejects.toThrow('"Todo" is not a file');
    });

    it("read back from the line or the JSON show prints is a file of its own", async () => {
      await outline('add "Copies"');
      await outline("add - --under Copies", await outline(`show ${child}`).then((line) => line.replace("  14 KB", "")));
      await outline("add - --under Copies", await outline(`show ${child} --json`));
      const [text, json] = JSON.parse(await outline("show Copies --json")).children.map((each: { id: string }) => each.id);
      expect(files().sort()).toEqual([child, text, json].sort());
      await outline(`rm ${child}`);
      for (const copy of [text, json]) {
        await outline(`file ${copy} ${join(folder, "copy.html")}`);
        expect(readFileSync(join(folder, "copy.html"), "utf8")).toBe(mockup);
      }
    });

    it("keeps its bytes when its line is edited, and takes no other file's", async () => {
      writeFileSync(join(folder, "other.txt"), "other words");
      const other = await outline(`attach Todo ${join(folder, "other.txt")}`);
      await outline(`edit ${child} "[renamed.html](file:${child})"`);
      await expect(outline(`edit ${child} "[other.txt](file:${other})"`)).rejects.toThrow(`${child} holds a file already`);
      expect(await outline(`show ${child}`)).toBe(`- [renamed.html](file:${child})  14 KB`);
    });

    it("that could not be copied is named, after the others were", async () => {
      const real = globalThis.fetch;
      let refusals = 0;
      const refusing = vi.spyOn(globalThis, "fetch").mockImplementation((url, init) =>
        init?.method === "POST" && String(url).includes("/files/") && refusals++ === 0 ? Promise.resolve(new Response(JSON.stringify({ error: "busy" }), { status: 503 })) : real(url, init),
      );
      const line = `- [mockup.html](file:${child})`;
      await expect(outline("add - --under Todo", `${line}\n${line}\n${line}`)).rejects.toThrow("but its file was not copied: the server did not copy the file: 503 busy");
      refusing.mockRestore();
      expect(files()).toHaveLength(3);
    });

    it("is copied once the server has time for it again", async () => {
      const real = globalThis.fetch;
      let refusals = 0;
      const slowing = vi.spyOn(globalThis, "fetch").mockImplementation((url, init) =>
        init?.method === "POST" && String(url).includes("/files/") && refusals++ === 0
          ? Promise.resolve(new Response(JSON.stringify({ error: "slow down", retryAfter: 0.01 }), { status: 429 }))
          : real(url, init),
      );
      const copy = await outline("add - --under Todo", `- [mockup.html](file:${child})`);
      slowing.mockRestore();
      expect(files().sort()).toEqual([child, /\[(\w+)\]/.exec(copy)?.[1] ?? copy].sort());
    });

    it("under a capture template comes with each capture, as a file of its own", async () => {
      await outline('add "Bug" --note ":capture: Bugs"');
      await outline(`move ${child} --under Bug`);
      await outline('capture "It broke" --template Bug');
      const copy = JSON.parse(await outline("show Bugs --json")).children.find((each: { text: string }) => each.text === "mockup.html");
      expect(copy).toMatchObject({ text: "mockup.html", size: 14 * 1024 });
      expect(copy.id).not.toBe(child);
    });

    it("the server refuses takes its child away again", async () => {
      writeFileSync(join(folder, "big.bin"), new Uint8Array(MAX_FILE + 1));
      await expect(outline(`attach Todo ${join(folder, "big.bin")}`)).rejects.toThrow("files are limited to 10 MB");
      expect(await outline("show Todo")).toBe(`- Todo\n  - [mockup.html](file:${child})  14 KB`);
      expect(files()).toEqual([child]);
    });
  });

  it("shows a private item as private and refuses to write into it", async () => {
    await outline('add "Journal"');
    await outline(`note Journal "🔒private:1:personal:${"A".repeat(40)}"`);
    await outline('add "Shopping"');
    expect(await outlineWithoutBookmarks("show")).toBe("- Journal\n  🔒 private, sealed with the key personal\n- Shopping");
    await expect(outline('add "peek" --under Journal')).rejects.toThrow(/Journal is private/);
    await expect(outline("move Shopping --under Journal")).rejects.toThrow(/Journal is private/);
    await expect(outline('note Journal "plain"')).rejects.toThrow(/Journal is private/);
    await expect(outline("set Journal mood good")).rejects.toThrow(/Journal is private/);
    await outline('edit Journal "Diary"');
    expect(await outlineWithoutBookmarks("show")).toContain("- Diary");
  });

  it("exports Markdown with links as their labels", async () => {
    const id = await outline('add "Garden"');
    await outline(`add "See [[id:${id}][the garden]]"`);
    expect(await outlineWithoutBookmarks("export --md")).toBe("- Garden\n- See the garden");
  });

  it("adds items before or after another, beside it", async () => {
    await outline('add "Projects"');
    await outline('add "Garden" --under Projects');
    await outline('add "House" --under Projects');
    await outline('add "Car" --before Projects/House');
    await outline('add "Bike" --after Projects/House');
    await outline('add "Inbox" --before Projects');
    await outline("add - --after Projects/Garden", "- Shed\n  - Tools");
    expect(await outlineWithoutBookmarks("show")).toBe(
      "- Inbox\n- Projects\n  - Garden\n  - Shed\n    - Tools\n  - Car\n  - House\n  - Bike",
    );
  });

  it("moves items before or after another, across parents and within one", async () => {
    await outline('add "a"');
    await outline('add "b"');
    await outline('add "c"');
    await outline('add "x" --under b');
    await outline("move a --after c");
    expect(await outlineWithoutBookmarks("show")).toBe("- b\n  - x\n- c\n- a");
    await outline("move a --before b");
    expect(await outlineWithoutBookmarks("show")).toBe("- a\n- b\n  - x\n- c");
    await outline("move c --before b/x");
    expect(await outlineWithoutBookmarks("show")).toBe("- a\n- b\n  - c\n  - x");
    await outline("move b/x --after a");
    expect(await outlineWithoutBookmarks("show")).toBe("- a\n- x\n- b\n  - c");
  });

  it("refuses places that contradict each other or the item itself", async () => {
    await outline('add "a"');
    await outline('add "b" --under a');
    await outline('add "c"');
    await expect(outline("add d --before c --after c")).rejects.toThrow(/either --before or --after/);
    await expect(outline("add d --before c --under a")).rejects.toThrow(/cannot go with --under or --first/);
    await expect(outline("move c --after a --first")).rejects.toThrow(/cannot go with --under or --first/);
    await expect(outline("add d --after /")).rejects.toThrow(/no place beside it/);
    await expect(outline("move a --before a")).rejects.toThrow(/beside itself/);
    await expect(outline("move a --after a/b")).rejects.toThrow(/under itself/);
    await expect(outline("move c")).rejects.toThrow(/needs --under, --before or --after/);
    expect(await outlineWithoutBookmarks("show")).toBe("- a\n  - b\n- c");
  });

  it("captures with a template from the outline, or into an Inbox", async () => {
    await outline('capture "call mum"');
    await outline('add "Meal" --note ":capture: Food/Monday"');
    await outline('set Meal ask "kcal"');
    await outline('capture "Oats" --template meal --set "kcal=300 kcal"');
    expect(await outlineWithoutBookmarks("show")).toBe("- Inbox\n  - call mum\n- Meal\n  :capture: Food/Monday\n  :ask: kcal\n- Food\n  - Monday\n    - Oats\n      :kcal: 300 kcal");
    await expect(outline('capture "x" --template nope')).rejects.toThrow(/no capture template named nope; there are Meal/);
  });

  it("fills the page a capture creates with the template's children, above the captured item", async () => {
    await outline('add "Day" --note ":capture: Plans/Today\n:at: top"');
    await outline('add "Stretch" --under Day');
    await outline('capture "call mum" --template day');
    await outline('capture "buy milk" --template day');
    expect(await outline("show Plans")).toBe("- Plans\n  - Today\n    - buy milk\n    - call mum\n    - Stretch");
  });

  it("writes an asked default unless --set gives the key", async () => {
    await outline('add "Ingredient" --note ":capture: Food\n:ask: grams=100 kcal"');
    await outline('capture "Rice" --template ingredient');
    await outline('capture "Oil" --template ingredient --set grams=15');
    await outline('capture "Salt" --template ingredient --set grams=');
    expect(await outline("show Food")).toBe("- Food\n  - Rice\n    :grams: 100\n  - Oil\n    :grams: 15\n  - Salt");
  });

  it("picks a capture template by its key letter too", async () => {
    await outline('add "Meal" --note ":capture: Food"');
    await outline("set Meal key m");
    await outline('add "Idea" --note ":capture: Ideas"');
    await outline('capture "Oats" --template m');
    expect(await outline("show Food")).toBe("- Food\n  - Oats");
  });

  describe("writing a subtree", () => {
    it("prints every created item, indented, with its id", async () => {
      const printed = await outline("add -", "- Week\n  - Monday\n  - Tuesday\n- Notes");
      expect(await outlineWithoutBookmarks("show --ids")).toBe(printed);
      expect(printed.split("\n").map((line) => line.replace(/  \[\w+\]$/, ""))).toEqual(["- Week", "  - Monday", "  - Tuesday", "- Notes"]);
    });

    it("refuses a word before - and adds nothing", async () => {
      const id = await outline("add x");
      await expect(outline(`add ${id} -`, "- a")).rejects.toThrow(/--under/);
      await expect(outline("add foo -", "- a")).rejects.toThrow(/outline add - --under foo/);
      expect(await outlineWithoutBookmarks("show")).toBe("- x");
    });

    it("grafts a subtree under the item named by --under", async () => {
      const id = await outline("add x");
      await outline(`add - --under ${id}`, "- a\n  - b");
      expect(await outlineWithoutBookmarks("show")).toBe("- x\n  - a\n    - b");
    });

    it("keeps a quoted title ending in a dash", async () => {
      await outline('add "foo -"');
      expect(await outlineWithoutBookmarks("show")).toBe("- foo -");
    });

    it("prints the tree with --json", async () => {
      const trees = JSON.parse(await outline("add - --json", "- Week\n  - Monday\n- Notes"));
      expect(trees).toHaveLength(2);
      expect(trees[0]).toMatchObject({ text: "Week", path: [], children: [{ text: "Monday", path: ["Week"], children: [] }] });
    });

    it("reads a note and a title from stdin", async () => {
      const id = await outline("add Card");
      await outline(`note ${id} -`, "Line one.\nLine two.\n");
      await outline(`edit ${id} -`, "Renamed\n");
      expect(await outlineWithoutBookmarks("show")).toBe("- Renamed\n  Line one.\n  Line two.");
    });

    it("reads a title from stdin that ends in CRLF without the carriage return", async () => {
      const id = await outline("add Card");
      await outline(`edit ${id} -`, "Renamed\r\n");
      expect(await outlineWithoutBookmarks("show")).toBe("- Renamed");
    });

    it("refuses empty stdin and keeps the note, the title and the outline", async () => {
      const id = await outline("add Card --note Keep");
      for (const empty of ["", "\n", "  \n\n"]) {
        await expect(outline(`note ${id} -`, empty)).rejects.toThrow(/read nothing from stdin/);
        await expect(outline(`edit ${id} -`, empty)).rejects.toThrow(/read nothing from stdin/);
        await expect(outline("add -", empty)).rejects.toThrow(/read nothing from stdin/);
      }
      expect(await outlineWithoutBookmarks("show")).toBe("- Card\n  Keep");
    });

    it("still reads stdin padded with blank lines and still removes a note with an empty argument", async () => {
      const id = await outline("add Card --note Keep");
      await outline(`note ${id} -`, "\nKept\n\n");
      expect(await outlineWithoutBookmarks("show")).toBe("- Card\n  \n  Kept");
      await outline(`note ${id} ""`);
      expect(await outlineWithoutBookmarks("show")).toBe("- Card");
    });

    it("refuses a blank title", async () => {
      const id = await outline("add Card");
      await expect(outline(`edit ${id} " "`)).rejects.toThrow(/needs some text/);
      await expect(outline('add " "')).rejects.toThrow(/needs some text/);
      expect(await outlineWithoutBookmarks("show")).toBe("- Card");
    });

    it("refuses a title with a newline or over 200 characters, and points at children", async () => {
      const id = await outline("add Card");
      const message = /add - --under ITEM/;
      await expect(outline(`add "${"x".repeat(201)}"`)).rejects.toThrow(message);
      await expect(outline(`edit ${id} "${"x".repeat(201)}"`)).rejects.toThrow(message);
      await expect(outline(`edit ${id} -`, "one\ntwo")).rejects.toThrow(message);
      await expect(outline("add -", `- ${"x".repeat(201)}`)).rejects.toThrow(message);
      await expect(run(["add", "a\nb"], env).then((result) => { if (result.code) throw new Error(result.output); })).rejects.toThrow(message);
      await outline(`edit ${id} "${"x".repeat(200)}"`);
    });

    it("refuses list lines and headings in a note, with no way round it", async () => {
      const id = await outline("add Card");
      await expect(outline(`note ${id} -`, "Intro\n- one\n- two")).rejects.toThrow(/prose/);
      await expect(outline(`note ${id} -`, "1. one")).rejects.toThrow(/prose/);
      await expect(outline(`note ${id} -`, "# Title")).rejects.toThrow(/prose/);
      await expect(outline(`note ${id} - --force`, "- one")).rejects.toThrow(/prose/);
      await expect(outline(`add Other --note "- one"`)).rejects.toThrow(/prose/);
      expect(await outlineWithoutBookmarks("show")).toBe("- Card");
    });

    it("lets a note hold code fences", async () => {
      const id = await outline("add Card");
      const note = "Run it:\n```\n- not a list\n# not a heading\n```";
      await outline(`note ${id} -`, note);
      expect(JSON.parse(await outline(`show ${id} --json`)).note).toBe(note);
    });

    it("keeps a fence's lines in the note when add - reads them", async () => {
      await outline("add -", "- Recipe\n  ```\n  - not an item\n  ```\n- Next");
      expect(await outlineWithoutBookmarks("show")).toBe("- Recipe\n  ```\n  - not an item\n  ```\n- Next");
    });

    it("repeats the writing rules under add in the help", async () => {
      expect(await outline("help")).toMatch(/Writing rules:[\s\S]*list is children[\s\S]*edit ITEM TEXT/);
    });
  });

  describe("writing a subtree as JSON", () => {
    it("adds an object with a child under --under and prints both with their ids", async () => {
      const parent = await outline("add Plans");
      const printed = await outline(`add - --under ${parent}`, JSON.stringify({ text: "Week", children: [{ text: "Monday" }] }));
      expect(printed.split("\n").map((line) => line.replace(/  \[\w+\]$/, ""))).toEqual(["- Week", "  - Monday"]);
      expect(await outlineWithoutBookmarks("show")).toBe("- Plans\n  - Week\n    - Monday");
    });

    it("adds an array of two objects as two siblings", async () => {
      await outline("add -", JSON.stringify([{ text: "Week" }, { text: "Notes" }]));
      expect(await outlineWithoutBookmarks("show")).toBe("- Week\n- Notes");
    });

    it("copies show --json output with text, note, completed and properties under new ids", async () => {
      const source = await outline("add Recipe --note Simmer.");
      const step = await outline(`add Chop --under ${source}`);
      await outline(`done ${step}`);
      await outline(`set ${step} minutes 5`);
      const shown = await outline(`show ${source} --json`);
      await outline("add Archive");
      await outline("add - --under Archive", shown);
      const [copy] = JSON.parse(await outline("show Archive --json")).children;
      const original = JSON.parse(shown);
      expect(copy).toMatchObject({ text: "Recipe", note: "Simmer.", children: [{ text: "Chop", completed: true, properties: { minutes: "5" } }] });
      expect(copy.id).not.toBe(original.id);
      expect(copy.children[0].id).not.toBe(original.children[0].id);
    });

    it("refuses a title field and names where it sits", async () => {
      const given = [{ text: "Week", children: [{ text: "Monday" }, { title: "Tuesday" }] }];
      await expect(outline("add -", JSON.stringify(given))).rejects.toThrow(
        new Error('outline: "title" is not a field add can write (at [0].children[1]); it writes text, note, completed, properties and children'),
      );
      expect(await outlineWithoutBookmarks("show")).not.toContain("Week");
    });

    it("refuses completed written as a string", async () => {
      await expect(outline("add -", JSON.stringify({ text: "Week", completed: "yes" }))).rejects.toThrow(
        new Error('outline: "completed" must be true or false (at [0])'),
      );
    });

    it("refuses a private item", async () => {
      await expect(outline("add -", JSON.stringify({ text: "Diary", private: "personal", children: [] }))).rejects.toThrow(
        new Error('outline: "Diary" is private: its sealed note cannot be copied (at [0])'),
      );
    });

    it("refuses stdin that starts with [ but is not JSON", async () => {
      const parseMessage = (() => {
        try {
          JSON.parse("[oops");
          return "";
        } catch (error) {
          return (error as Error).message;
        }
      })();
      await expect(outline("add -", "[oops")).rejects.toThrow(
        new Error(`outline: stdin starts with { or [ but is not JSON: ${parseMessage}; a text subtree starts its lines with "- "`),
      );
    });

    it("writes a tag in the text into the tags property", async () => {
      await outline("add -", JSON.stringify({ text: "Buy milk #errand" }));
      const item = JSON.parse(await outline("show --json")).children.find((child: { text: string }) => child.text === "Buy milk");
      expect(item).toMatchObject({ text: "Buy milk", properties: { tags: "errand" } });
    });

    it("reads a code node back as show --json prints it", async () => {
      const given = { text: "Sum", note: "const sum = 1 + 2;", properties: { type: "code", language: "ts" } };
      await outline("add -", JSON.stringify(given));
      const item = JSON.parse(await outline("show --json")).children.find((child: { text: string }) => child.text === given.text);
      expect(item).toMatchObject(given);
    });

    it("writes property keys in lower case and refuses one that is not a key", async () => {
      await outline("add -", JSON.stringify({ text: "Soup", properties: { Calories: "250" } }));
      const item = JSON.parse(await outline("show --json")).children.find((child: { text: string }) => child.text === "Soup");
      expect(item.properties).toEqual({ calories: "250" });
      await expect(outline("add -", JSON.stringify({ text: "Salad", properties: { "bad key": "1" } }))).rejects.toThrow(
        new Error('outline: property "bad key" is not a key: a key is up to 64 letters, digits, - or _ (at [0])'),
      );
    });

    it("refuses a property value the checks of the parent's board refuse", async () => {
      await outline("add -", "- TODO:\n  - Checks:\n    - estimate: integer");
      await expect(outline("add - --under TODO:", JSON.stringify({ text: "Fix it", properties: { estimate: "3h" } }))).rejects.toThrow(
        new Error('outline: estimate must be an integer (checked under "TODO:")'),
      );
      expect(await outlineWithoutBookmarks("show")).not.toContain("Fix it");
    });

    it("refuses an empty list", async () => {
      await expect(outline("add -", "[]")).rejects.toThrow(new Error("outline: stdin holds an empty list; nothing to add"));
    });

    it("refuses a title over 200 characters with the title rule", async () => {
      const title = "a".repeat(201);
      await expect(outline("add -", JSON.stringify({ text: title }))).rejects.toThrow(
        new Error(
          "outline: a title is at most 200 characters, this one has 201: an item is a heading, so put the rest in children with add - --under ITEM, or in a short note",
        ),
      );
    });
  });

  describe("adding one item", () => {
    it("refuses an item's id as the first word and adds nothing", async () => {
      const id = await outline("add x");
      await expect(outline(`add ${id} "a b"`)).rejects.toThrow(
        new Error(`outline: add takes the parent in --under, not as the first word: outline add 'a b' --under ${id}`),
      );
      expect(await outlineWithoutBookmarks("show")).toBe("- x");
    });

    it("refuses an item's path as the first word and adds nothing", async () => {
      await outline("add Projects");
      await outline("add Garden --under Projects");
      await expect(outline("add Projects/Garden Shed")).rejects.toThrow(
        new Error("outline: add takes the parent in --under, not as the first word: outline add 'Shed' --under Projects/Garden"),
      );
      expect(await outlineWithoutBookmarks("show")).toBe("- Projects\n  - Garden");
    });

    it("keeps an id as text when --under names the parent", async () => {
      const id = await outline("add x");
      const other = await outline("add y");
      await outline(`add ${id} a --under ${other}`);
      expect(await outlineWithoutBookmarks("show")).toBe(`- x\n- y\n  - ${id} a`);
    });

    it("keeps a first word that only matches a title as text", async () => {
      await outline("add Inbox");
      await outline("add Inbox zero");
      expect(await outlineWithoutBookmarks("show")).toBe("- Inbox\n- Inbox zero");
    });

    it("keeps a first word that is a built-in item's word id as text", async () => {
      await outline("add root cause");
      await outline("add settings page");
      expect(await outlineWithoutBookmarks("show")).toBe("- root cause\n- settings page");
    });

    it("keeps a first word with a slash that only starts a title as text", async () => {
      await outline("add Work");
      await outline("add w/ Anna");
      expect(await outlineWithoutBookmarks("show")).toBe("- Work\n- w/ Anna");
    });

    it("prints the --under form shell-quoted, so pasting it adds the same text", async () => {
      await outline("add Projects");
      await outline('add "My Garden" --under Projects');
      const result = await run(["add", "Projects/My Garden", `it's "$HOME"`], env, "");
      expect(result).toEqual({
        code: 1,
        output: `outline: add takes the parent in --under, not as the first word: outline add 'it'\\''s "$HOME"' --under 'Projects/My Garden'`,
      });
      expect(await outlineWithoutBookmarks("show")).toBe("- Projects\n  - My Garden");
    });

    it("prints the - form with every other word as the parent, shell-quoted", async () => {
      await outline("add Projects");
      await outline('add "My Garden" --under Projects');
      const refusal = (parent: string) => `outline: add reads a subtree with "-" alone; put the parent in --under: outline add - --under ${parent}`;
      expect(await run(["add", "Projects/My Garden", "-"], env, "- a")).toEqual({ code: 1, output: refusal("'Projects/My Garden'") });
      expect(await run(["add", "Projects/My", "Garden", "-"], env, "- a")).toEqual({ code: 1, output: refusal("'Projects/My Garden'") });
      expect(await run(["add", "-", "Projects"], env, "- a")).toEqual({ code: 1, output: refusal("Projects") });
      expect(await run(["add", "=todo/Home", "-"], env, "- a")).toEqual({ code: 1, output: refusal("'=todo/Home'") });
      expect(await outlineWithoutBookmarks("show")).toBe("- Projects\n  - My Garden");
    });

    it("carries --note, --first and --json into the --under form", async () => {
      const id = await outline("add Projects");
      const result = await run(["add", id, "Buy", "seeds", "--note", "by Friday's market", "--first", "--json"], env, "");
      expect(result).toEqual({
        code: 1,
        output: `outline: add takes the parent in --under, not as the first word: outline add 'Buy seeds' --under ${id} --note 'by Friday'\\''s market' --first --json`,
      });
      expect(await outlineWithoutBookmarks("show")).toBe("- Projects");
    });

    it("carries --first and --json into the - form, and leaves out --note, which a subtree does not read", async () => {
      const result = await run(["add", "Projects", "-", "--note", "due Friday", "--first", "--json"], env, "- a");
      expect(result).toEqual({
        code: 1,
        output: `outline: add reads a subtree with "-" alone; put the parent in --under: outline add - --under Projects --first --json`,
      });
    });

    it("keeps the placement given in the - form instead of making the other words the parent", async () => {
      const refusal = (placement: string) => `outline: add reads a subtree with "-" alone; put the parent in --under: outline add - ${placement}`;
      expect(await run(["add", "foo", "-", "--under", "My Projects"], env, "- a")).toEqual({ code: 1, output: refusal("--under 'My Projects'") });
      expect(await run(["add", "Garden", "-", "--after", "x1"], env, "- a")).toEqual({ code: 1, output: refusal("--after x1") });
      expect(await run(["add", "Garden", "-", "--before", "x1"], env, "- a")).toEqual({ code: 1, output: refusal("--before x1") });
    });

    it("prints the - form alone when every word is a dash", async () => {
      expect(await run(["add", "-", "-"], env, "- a")).toEqual({
        code: 1,
        output: `outline: add reads a subtree with "-" alone; put the parent in --under: outline add -`,
      });
    });
  });

  it("makes Settings with Bookmarks and Capture templates on first run, once, and keeps them", async () => {
    await outline("show");
    await outline('add "Garden"');
    expect(await outline("find Bookmarks --ids")).toMatch(/^bookmarks {2}Settings \/ Bookmarks\nabout-bookmarks {2}Settings \/ Bookmarks \/ About Bookmarks$/);
    expect(await outline("find Capture templates --ids")).toMatch(/^capture-templates {2}Settings \/ Capture templates\nabout-capture-templates {2}Settings \/ Capture templates \/ About Capture templates$/);
    expect(await outline("show settings")).toMatch(/^- Settings\n {2}- Bookmarks\n(.*\n)*? {2}- Capture templates\n {4}:columns: capture key\n {4}- About Capture templates\n/);
    await outline('add "[[Garden]]" --under bookmarks');
    await expect(outline("rm bookmarks")).rejects.toThrow("Bookmarks stays; empty it instead");
    await expect(outline("rm about-bookmarks")).rejects.toThrow("About Bookmarks is read-only");
    await expect(outline("rm about-bookmarks-1")).rejects.toThrow("About Bookmarks is read-only");
    await expect(outline("move about-bookmarks --under Garden")).rejects.toThrow("About Bookmarks is read-only");
    await expect(outline("move about-bookmarks --under root")).rejects.toThrow("About Bookmarks is read-only");
    await expect(outline("move bookmarks --under Garden")).rejects.toThrow("Bookmarks stays; empty it instead");
    await expect(outline("move bookmarks --under root")).rejects.toThrow("Bookmarks stays; empty it instead");
    await expect(outline("move capture-templates --under root")).rejects.toThrow("Capture templates stays; empty it instead");
    await expect(outline("rm settings")).rejects.toThrow("Settings stays; empty it instead");
    await outline("move Garden --before settings");
    await outline("move settings --before Garden");
    expect((await outline("show --json").then(JSON.parse)).children.map((child: { id: string }) => child.id)[0]).toBe("settings");
    expect(await outline("show bookmarks")).toMatch(/^- Bookmarks\n {2}:columns: key\n {2}- About Bookmarks\n(.*\n)*? {2}- \[\[Garden\]\]$/);
  });

  it("refuses whatever would put anything but a link under Bookmarks, and changes nothing", async () => {
    await outline("show");
    const link = await outline('add "[[Garden]] #daily" --under bookmarks');
    await outline('add "https://example.org" --under bookmarks');
    const garden = await outline('add "Garden"');
    const before = await outline("show bookmarks");
    const refusal = new Error("outline: Bookmarks takes only links, each one link to an item or one web address");
    const path = join(mkdtempSync(join(tmpdir(), "outline-shape-")), "plan.txt");
    writeFileSync(path, "plan");
    await expect(outline('add "Payout plan" --under bookmarks')).rejects.toThrow(refusal);
    await expect(outline("add - --under bookmarks", "- [[Garden]]\n- Payout plan")).rejects.toThrow(refusal);
    await expect(outline(`move ${garden} --under bookmarks`)).rejects.toThrow(refusal);
    await expect(outline(`edit ${link} "Garden"`)).rejects.toThrow(refusal);
    await expect(outline(`attach bookmarks ${path}`)).rejects.toThrow(refusal);
    expect(await outline("show bookmarks")).toBe(before);
    expect(store.filesFor(EVERYONE)).toEqual([]);
  });

  it("refuses a capture whose template files under a page that takes only links", async () => {
    await outline("add -", "- Reading list\n  - Checks:\n    - children: link\n- Read later\n  :capture: Reading list");
    await expect(outline('capture "an article" --template "Read later"')).rejects.toThrow(new Error("outline: Reading list takes only links, each one link to an item or one web address"));
    await outline('capture "https://example.org" --template "Read later"');
    expect(await outline('show "Reading list"')).toBe("- Reading list\n  - Checks:\n    - children: link\n  - https://example.org");
  });

  it("refuses to change what Bookmarks and About Bookmarks fix, and keeps the rest editable", async () => {
    await outline("show");
    await expect(outline("edit bookmarks x")).rejects.toThrow("Bookmarks is read-only");
    await expect(outline("note bookmarks x")).rejects.toThrow("Bookmarks is read-only");
    await expect(outline("done bookmarks")).rejects.toThrow("Bookmarks is read-only");
    await expect(outline("edit about-bookmarks x")).rejects.toThrow("About Bookmarks is read-only");
    await expect(outline("edit about-bookmarks-1-1 x")).rejects.toThrow("About Bookmarks is read-only");
    await expect(outline("set about-bookmarks-1 key 1")).rejects.toThrow("About Bookmarks is read-only");
    await expect(outline('add "x" --under about-bookmarks-1')).rejects.toThrow("About Bookmarks is read-only");
    await outline("set bookmarks columns");
    await outline("show");
    expect(await outline("show bookmarks")).not.toContain(":columns:");
  });

  it("refuses to change what Settings and Capture templates fix", async () => {
    await outline("show");
    await expect(outline("edit capture-templates x")).rejects.toThrow("Capture templates is read-only");
    await expect(outline("edit settings x")).rejects.toThrow("Settings is read-only");
    await expect(outline("edit about-capture-templates-1 x")).rejects.toThrow("About Capture templates is read-only");
    await expect(outline("rm capture-templates")).rejects.toThrow("Capture templates stays; empty it instead");
    expect(await outline("show capture-templates")).toContain("- About Capture templates");
  });

  it("lists the default rows of Shortcuts, and saves one set by outline set", async () => {
    await outline("show");
    expect(await outline("show key.Ctrl.b")).toMatch(/^- b\n {2}:command: Bold\n {2}- Mac\n {4}:command: Back a character$/);
    expect(store.changesAfter(0).some((each) => each.item.startsWith("key."))).toBe(false);
    await outline("set key.Ctrl.b command Italic");
    const saved = store.changesAfter(0).filter((each) => each.item === "key.Ctrl.b");
    expect(saved.find((each) => each.field === "prop:command")?.value).toBe("Italic");
    expect(await outline("show key.Ctrl.b")).toContain(":command: Italic");
  });

  it("makes Plugins under Settings and refuses to remove or rename it", async () => {
    await outline("show");
    expect(await outline("show plugins")).toMatch(/^- Plugins\n {2}:columns: plugin\n {2}- About Plugins\n/);
    await expect(outline("rm plugins")).rejects.toThrow("Plugins stays; empty it instead");
    await expect(outline("edit plugins x")).rejects.toThrow("Plugins is read-only");
    await expect(outline("move plugins --under root")).rejects.toThrow("Plugins stays; empty it instead");
  });

  it("shows a code node between fences, gives its code raw in --json and takes the fenced form in note", async () => {
    const id = await outline('add "build" --note "```sh\nnpm test\n```"');
    expect(await outlineWithoutBookmarks("show")).toBe("- build\n  ```sh\n  npm test\n  ```");
    await outline(`note ${id} "\`\`\`nix\n#include <x>\n:key: value\n\`\`\`"`);
    const node = JSON.parse(await outline(`show ${id} --json`));
    expect(node).toMatchObject({ note: "#include <x>\n:key: value", properties: { type: "code", language: "nix" } });
    await outline(`note ${id} "now prose"`);
    expect(JSON.parse(await outline(`show ${id} --json`))).not.toHaveProperty("properties");
  });

  it("prints the tree as JSON with ids", async () => {
    await outline('add "a" --note "about a"');
    const tree = JSON.parse(await outline("show --json"));
    expect(tree.children[0]).toMatchObject({ id: "settings", text: "Settings" });
    expect(tree.children[1]).toMatchObject({ text: "a", note: "about a", children: [] });
    expect(tree.children[1].id).toMatch(/\w+/);
  });

  it("deletes items and exports what is left", async () => {
    await outline('add "keep"');
    await outline('add "drop"');
    await outline("rm drop");
    expect(await outlineWithoutBookmarks("export --md")).toBe("- keep");
    expect(await outline("export --opml")).toContain('<outline text="keep"/>');
  });

  it("explains what went wrong", async () => {
    await outline('add "Garden"');
    await outline('add "Gardening"');
    await expect(outline("done Gard")).rejects.toThrow(/matches 2 items/);
    await expect(outline("done Nothing")).rejects.toThrow(/no item "Nothing"/);
    await expect(outline("frobnicate")).rejects.toThrow(/unknown command/);
    const wrongToken = await run(["show"], { ...env, OUTLINE_TOKEN: "wrong" });
    expect(wrongToken).toEqual({ output: "outline: the server refused the token", code: 1 });
  });

  it("sets properties and shows them as a table with sums on parents", async () => {
    await outline('add "Monday"');
    await outline('add "Breakfast" --under Monday');
    await outline('add "Oats" --under Monday/Breakfast');
    await outline('add "Coffee" --under Monday/Breakfast');
    await outline('set Monday/Breakfast/Oats calories 300 kcal');
    await outline('set Monday/Breakfast/Coffee calories 20 kcal');
    await outline('set Monday/Breakfast/Coffee effort 5m');
    expect(await outline("show Monday --columns")).toBe(
      [
        "              calories   effort",
        "Monday        320 kcal       5m",
        "  Breakfast   320 kcal       5m",
        "    Oats      300 kcal",
        "    Coffee     20 kcal       5m",
      ].join("\n"),
    );
    const tree = JSON.parse(await outline("show Monday --columns --json"));
    expect(tree.columns).toEqual({ calories: "320 kcal", effort: "5m" });
    expect(tree.children[0].children[0].properties).toEqual({ calories: "300 kcal" });

    await outline("set Monday/Breakfast/Coffee effort");
    expect(await outline("show Monday/Breakfast/Coffee")).toBe("- Coffee\n  :calories: 20 kcal");
  });

  it("refuses a value that breaks a Checks: child, in set and in capture --set", async () => {
    await outline('add "TODO:"');
    const checks = await outline('add "Checks:" --under TODO:');
    const effort = await outline(`add "effort: one of" --under ${checks}`);
    for (const value of ["low", "high"]) await outline(`add ${value} --under ${effort}`);
    const fix = await outline('add "Fix it" --under TODO:');

    await outline(`set ${fix} effort low`);
    const refused = await run(splitArgs(`set ${fix} effort huge`), env);
    expect(refused.code).not.toBe(0);
    expect(refused.output).toContain("effort must be one of low, high");
    expect(await outline(`show ${fix}`)).toContain(":effort: low");
  });

  it("refuses a setting's value it does not take, in set and in capture --set, naming the values", async () => {
    const board = await outline('add "Board"');
    const refused = await run(splitArgs(`set ${board} logging mvoes`), env);
    expect(refused.code).not.toBe(0);
    expect(refused.output).toBe("outline: logging must be one of moves, nil");
    await outline('add "Task" --note ":capture: Inbox"');
    const captured = await run(splitArgs('capture "Fix it" --template task --set view=boardd'), env);
    expect(captured.output).toBe("outline: view must be one of board, tree, map, read, outline");
  });

  it("takes `view read`, which shows a page in Read", async () => {
    const report = await outline('add "Report"');
    await outline(`set ${report} view read`);
    expect(await outline(`show ${report}`)).toContain(":view: read");
  });

  it("prints what a setting does and where it is written, with no server", async () => {
    const printed = await run(["settings", "logging"], {});
    expect(printed).toEqual({
      code: 0,
      output: [
        "logging  on a page",
        "  Logs moves into the page's children, as org mode logs TODO states",
        "  one of these:",
        "    logging: moves  log every move into one of its children",
        "",
        "logging  on one of its children",
        "  Leaves this child out of its page's log",
        "  one of these:",
        "    logging: nil  skip moves into this one",
      ].join("\n"),
    });
    expect(await run(["settings", "manages"], {})).toEqual({
      code: 0,
      output: [
        "manages  on a client, under settings / clients",
        "  Lets the client change what is under Settings / Clients",
        "  one of these:",
        "    manages: yes  the client may add, change and revoke clients",
      ].join("\n"),
    });
    expect(await run(["settings", "nothing"], {})).toEqual({ code: 1, output: "outline: nothing is not a setting; outline settings lists them" });
  });

  it("refuses an asked default that breaks a Checks: child", async () => {
    await outline('add "TODO:"');
    const checks = await outline('add "Checks:" --under TODO:');
    const effort = await outline(`add "effort: one of" --under ${checks}`);
    for (const value of ["low", "high"]) await outline(`add ${value} --under ${effort}`);
    await outline('add "Task" --note ":capture: TODO:\n:ask: effort=huge"');

    const refused = await run(splitArgs('capture "Fix it" --template task'), env);
    expect(refused.code).not.toBe(0);
    expect(refused.output).toContain("effort must be one of low, high");
    expect(await outline("show TODO:")).not.toContain("Fix it");
  });

  it("keeps the table aligned with wide characters", async () => {
    await outline('add "日本語"');
    await outline('add "plain"');
    await outline("set 日本語 n 1");
    await outline("set plain n 22");
    const [, wide, plain] = (await outlineWithoutBookmarks("show --columns")).split("\n");
    const width = (line: string) => [...line].reduce((sum, char) => sum + (/[　-鿿]/.test(char) ? 2 : 1), 0);
    expect(width(wide)).toBe(width(plain));
  });

  it("merges with what other clients changed in the meantime", async () => {
    const id = await outline('add "shared"');
    await outline(`note ${id} "from one client"`);
    await outline(`edit ${id} "renamed by another"`);
    expect(await outlineWithoutBookmarks("show")).toBe("- renamed by another\n  from one client");
  });

  it("watches changes made by others from now on, one JSON line each in the shapes plugins get", async () => {
    await outline('add "Board"');
    const doing = await outline('add "Doing" --under Board');
    const done = await outline('add "Done" --under Board');
    const card = await outline('add "card" --under Board/Doing');
    const lines: string[] = [];
    const stop = new AbortController();
    const watching = run(["watch", "--json", "--every", "0.05"], env, "", { print: (line) => lines.push(line), signal: stop.signal });
    await new Promise((resolve) => setTimeout(resolve, 200));

    await outline(`move ${card} --under ${done}`);
    await outline(`done ${card}`);
    await outline(`edit ${card} "card 2"`);
    const added = await outline(`add "new" --under ${done}`);
    await vi.waitFor(() => expect(lines).toHaveLength(4), { timeout: 3000 });
    stop.abort();
    expect(await watching).toEqual({ output: "", code: 0 });

    expect(lines.map((line) => JSON.parse(line))).toEqual([
      { event: "moved", id: card, from: doing, to: done },
      { event: "completed", id: card, from: null, to: null },
      { event: "changed", id: card, from: null, to: null },
      { event: "added", id: added, from: null, to: done },
    ]);
  });

  it("watches in words without --json", async () => {
    await outline('add "Inbox"');
    const lines: string[] = [];
    const stop = new AbortController();
    const watching = run(["watch", "--every", "0.05"], env, "", { print: (line) => lines.push(line), signal: stop.signal });
    await new Promise((resolve) => setTimeout(resolve, 200));
    const id = await outline('add "Pay rent" --under Inbox');
    await vi.waitFor(() => expect(lines).toEqual([`added ${id}  Pay rent  under Inbox`]), { timeout: 3000 });
    stop.abort();
    await watching;
  });

  it("says nothing of private items, which stay sealed to it", async () => {
    await outline('add "Journal"');
    const lines: string[] = [];
    const stop = new AbortController();
    const watching = run(["watch", "--json", "--every", "0.05"], env, "", { print: (line) => lines.push(line), signal: stop.signal });
    await new Promise((resolve) => setTimeout(resolve, 200));
    await outline(`note Journal "🔒private:1:personal:${"A".repeat(40)}"`);
    const plain = await outline('add "Shopping"');
    await vi.waitFor(() => expect(lines.map((line) => JSON.parse(line).id)).toEqual([plain]), { timeout: 3000 });
    stop.abort();
    await watching;
  });
});

describe("outline CLI and the logbook", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T09:00:00Z"));
    await outline('add "Board"');
    await outline("set Board logging moves");
    await outline('add "Inbox:" --under Board');
    await outline('add "Next:" --under Board');
    await outline('add "card" --under Board/Inbox:');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("move writes a line in the card's Logbook", async () => {
    vi.setSystemTime(new Date("2026-12-09T14:03:00Z"));
    await outline("move Board/Inbox:/card --under Board/Next:");
    const inbox = JSON.parse(await outline("show Board/Inbox: --json")).id;
    const card = JSON.parse(await outline("show Board/Next:/card --json --logbook"));
    const logbook = card.children[card.children.length - 1];
    expect(logbook.text).toBe("Logbook:");
    expect(logbook.children[0]).toMatchObject({ text: "Next:", properties: { entered: "2026-12-09 14:03Z", from: `[[id:${inbox}][Inbox:]]` } });
  });

  it("show leaves the Logbook out without --logbook", async () => {
    expect(await outline("show Board/Inbox:/card")).toBe("- card");
  });

  const linesOf = async (item: string) => {
    const shown = JSON.parse(await outline(`show ${item} --json --logbook`));
    return shown.children.at(-1).children;
  };

  it("a move of a card whose Logbook is private writes no line", async () => {
    await outline('log Board/Inbox:/card "Waiting"');
    await outline(`note Board/Inbox:/card/Logbook: "🔒private:1:personal:${"A".repeat(40)}"`);
    await outline("move Board/Inbox:/card --under Board/Next:");
    expect((await linesOf("Board/Next:/card")).map((line: { text: string }) => line.text)).toEqual(["Waiting", "Inbox:"]);
  });

  it("log writes the note first in the card's Logbook and prints the line's id", async () => {
    await outline("move Board/Inbox:/card --under Board/Next:");
    vi.setSystemTime(new Date("2026-12-25T14:03:20Z"));
    const line = await outline('log Board/Next:/card "Waiting for finance"');
    const lines = await linesOf("Board/Next:/card");
    expect(lines.map((each: { text: string }) => each.text)).toEqual(["Waiting for finance", "Next:", "Inbox:"]);
    expect(lines[0]).toMatchObject({ id: line, properties: { noted: "2026-12-25 14:03Z" } });
    expect(JSON.parse(await outline('log Board/Next:/card "Again" --json'))).toEqual({ id: (await linesOf("Board/Next:/card"))[0].id });
  });

  it("log makes the Logbook of an item without one, last and folded", async () => {
    await outline('add "Garden"');
    await outline('add "Beans" --under Garden');
    await outline('log Garden "Watered"');
    const garden = JSON.parse(await outline("show Garden --json --logbook"));
    expect(garden.children.map((child: { text: string }) => child.text)).toEqual(["Beans", "Logbook:"]);
    const logbook = garden.children[1].id;
    expect(store.changesAfter(0).filter((each) => each.item === logbook && each.field === "collapsed").at(-1)?.value).toBe(true);
  });

  it("log takes a note for the line with --note, and its text from stdin with -", async () => {
    await outline('log Board/Inbox:/card "PR opened" --note "Waits for the review"');
    expect((await linesOf("Board/Inbox:/card"))[0]).toMatchObject({ text: "PR opened", note: "Waits for the review" });
    await outline("log Board/Inbox:/card -", "From stdin\n");
    expect((await linesOf("Board/Inbox:/card"))[0].text).toBe("From stdin");
  });

  it("log refuses the top, a Settings row, a private item and a Logbook line, and writes nothing", async () => {
    const line = await outline('log Board/Inbox:/card "Waiting"');
    await outline('add "Journal"');
    await outline(`note Journal "🔒private:1:personal:${"A".repeat(40)}"`);
    const before = store.changesAfter(0).length;
    const refusals = await Promise.all(["/", "Settings/Bookmarks", "Journal", line].map((item) => run(["log", item, "x"], env)));
    expect(refusals).toEqual([
      { output: "outline: that is the top of the outline, not an item", code: 1 },
      { output: "outline: Settings and its rows take no note", code: 1 },
      { output: "outline: Journal is private: only a device with the key personal can change what is in it", code: 1 },
      { output: "outline: A Logbook and its lines take no note", code: 1 },
    ]);
    expect((await run(["log", "Board"], env)).output).toBe("outline: log needs ITEM TEXT");
    expect((await run(["log", "Board", "x".repeat(201)], env)).output).toBe("outline: a logged note is one line of at most 200 characters, this one has 201: put the rest in --note TEXT");
    expect((await run(["log", "Board", "one\ntwo"], env)).output).toBe("outline: a logged note is one line of at most 200 characters: put the rest in --note TEXT");
    expect(store.changesAfter(0)).toHaveLength(before);
  });

  it("log refuses an item whose Logbook is private, and writes nothing", async () => {
    await outline('log Board/Inbox:/card "Waiting"');
    await outline(`note Board/Inbox:/card/Logbook: "🔒private:1:personal:${"A".repeat(40)}"`);
    const before = store.changesAfter(0).length;
    expect(await run(["log", "Board/Inbox:/card", "x"], env)).toEqual({ output: "outline: Logbook: is private: only a device with the key personal can change what is in it", code: 1 });
    expect(store.changesAfter(0)).toHaveLength(before);
  });

  it("log on a mirror writes the line on the item it mirrors, and refuses a mirror of a deleted one", async () => {
    const card = JSON.parse(await outline("show Board/Inbox:/card --json")).id;
    const mirror = await outline('add "shown here"');
    await outline(`set ${mirror} mirror ${card}`);
    await outline(`log ${mirror} "Seen"`);
    expect((await linesOf(card))[0].text).toBe("Seen");
    expect(JSON.parse(await outline(`show ${mirror} --json --logbook`)).children ?? []).toEqual([]);
    await outline(`rm ${card}`);
    expect(await run(["log", mirror, "Late"], env)).toEqual({ output: "outline: A mirror of a deleted item takes no note", code: 1 });
  });
});

describe("outline CLI and the outline's schema", () => {
  it("exits 1 when the outline is at a schema above the CLI's", async () => {
    const ahead = new Store(":memory:", [...MIGRATIONS, (doc) => doc]);
    const aheadServer = createSyncServer({ store: ahead, token, origins: ["*"] });
    await new Promise<void>((resolve) => aheadServer.listen(0, "127.0.0.1", resolve));
    const result = await run(["show"], { OUTLINE_SERVER: `http://127.0.0.1:${(aheadServer.address() as AddressInfo).port}`, OUTLINE_TOKEN: token });
    await new Promise((resolve) => aheadServer.close(resolve));
    ahead.close();
    expect(result).toEqual({ output: `outline: this outline CLI is older than the outline (CLI schema ${SCHEMA}, outline schema ${SCHEMA + 1}). Update it.`, code: 1 });
  });

  it("lifts the tags of the item it adds and leaves a tag another item still writes in its title", async () => {
    store.write([
      { item: "old", field: "text", value: "Old #b", clock: "0" },
      { item: "old", field: "parent", value: "root", clock: "0" },
      { item: "old", field: "position", value: "a", clock: "0" },
    ]);
    const added = (await outline('add "New #a"')).trim().split(/\s+/)[0];
    const fields = (item: string) => Object.fromEntries(store.changesAfter(0).filter((each) => each.item === item).map((each) => [each.field, each.value]));
    expect(fields(added)).toMatchObject({ text: "New", "prop:tags": "a" });
    expect(fields("old").text).toBe("Old #b");
    expect(fields("old")["prop:tags"]).toBeUndefined();
  });
});

describe("a client of its own for the CLI", () => {
  let home: string;
  let paired: Record<string, string>;
  let row: string;

  beforeEach(async () => {
    home = mkdtempSync(join(tmpdir(), "outline-pair-"));
    paired = { XDG_CONFIG_HOME: home };
    row = await outline('add "Agents on dev" --under clients');
  });

  afterEach(() => rmSync(home, { recursive: true }));

  const config = () => join(home, "outline", "config");
  const code = () => store.clients.newCode(row, { id: "shared", name: "", manages: true }).code;
  const pair = (written: string, shell: Record<string, string> = paired) => run(["pair", written, "--server", env.OUTLINE_SERVER], { ...shell }, "", undefined, shell);

  it("trades a pairing code for a token, writes it for this user only and never prints it", async () => {
    const result = await pair(code());
    expect(result).toEqual({ output: 'paired as "Agents on dev"', code: 0 });
    expect(result.output).not.toContain("otl_");
    expect(readFileSync(config(), "utf8")).toMatch(new RegExp(`^OUTLINE_SERVER=${env.OUTLINE_SERVER}\nOUTLINE_TOKEN=otl_${row}_\\S+\n$`));
    expect(statSync(config()).mode & 0o777).toBe(0o600);
  });

  it("then says which client it is, and what it may do", async () => {
    await pair(code());
    const token = /OUTLINE_TOKEN=(.*)/.exec(readFileSync(config(), "utf8"))![1];
    expect(await run(["whoami"], { ...env, OUTLINE_TOKEN: token })).toEqual({ output: "Agents on dev: the whole outline, reads and writes", code: 0 });
    expect(await outline("whoami")).toBe("The shared token: the whole outline, reads and writes");
  });

  it("keeps the other lines of a config file and closes one that others could read", async () => {
    mkdirSync(dirname(config()));
    writeFileSync(config(), "# mine\nOUTLINE_TOKEN=old\nEDITOR=vi\n", { mode: 0o644 });
    await pair(code());
    expect(readFileSync(config(), "utf8")).toMatch(/^# mine\nEDITOR=vi\nOUTLINE_SERVER=.*\nOUTLINE_TOKEN=otl_.*\n$/);
    expect(statSync(config()).mode & 0o777).toBe(0o600);
  });

  it("refuses before it trades the code when the config file cannot be written", async () => {
    writeFileSync(join(home, "outline"), "a regular file");
    const written = code();
    expect(await pair(written)).toEqual({ output: `outline: cannot write ${config()}: EEXIST`, code: 1 });
    rmSync(join(home, "outline"));
    expect((await pair(written)).code).toBe(0);
  });

  it("says so when the environment wins over the file", async () => {
    const result = await pair(code(), { ...paired, OUTLINE_TOKEN: token });
    expect(result.output).toBe(`paired as "Agents on dev"\nOUTLINE_TOKEN in the environment wins over ${config()}; unset it to connect as this client`);
  });

  it("refuses a code that is used, and one that is no code", async () => {
    const written = code();
    await pair(written);
    expect(await pair(written)).toEqual({ output: "outline: The server does not know this pairing code. A code works once, for 10 minutes; make a new one.", code: 1 });
    expect((await pair("Agents")).output).toContain("pair needs the code the app shows");
  });

  it("asks for the server when neither the option nor the config names one", async () => {
    expect((await run(["pair", "K7QM2-9XWPD"], paired)).output).toBe("outline: pair needs the address of the sync server in --server");
    expect(existsSync(config())).toBe(false);
  });

  it("prints why the server refused a move of a paired row, and the row stays", async () => {
    await pair(code());
    const moved = await run(["move", row, "--under", "/"], env);
    expect(moved).toEqual({ output: `outline: the server answered 409: stays: ${row}`, code: 1 });
    expect(await outline("show clients")).toContain("Agents on dev");
  });
});

describe("the CLI as a client its row limits", () => {
  let limited: Record<string, string>;
  let row: string;
  let garden: string;
  let trip: string;

  beforeEach(async () => {
    await outline("add - --under /", "- Projects\n  - Garden\n    - Roses\n  - Trip\n    - Rome\n- Diary");
    row = await outline('add "Agents on dev" --under clients');
    [garden, trip] = [await idOf("Garden"), await idOf("Trip")];
    limited = { ...env, OUTLINE_TOKEN: store.clients.newToken(row, { id: "shared", name: "", manages: true }) };
  });

  const idOf = async (text: string) => (await outline(`find "${text}"`)).split("  ")[0];
  const rule = (kind: string, item: string) => outline(`add "${kind}: [[id:${item}][it]]" --under ${row}`);
  const asLimited = (command: string) => run(splitArgs(command), limited);
  const whoami = async () => (await asLimited("whoami")).output;

  it("says what it reaches and whether it writes", async () => {
    const only = await rule("Only", garden);
    expect(await whoami()).toBe("Agents on dev: only Projects/Garden; reads and writes");
    await rule("Only", trip);
    expect(await whoami()).toBe("Agents on dev: only Projects/Garden, Projects/Trip; reads and writes");
    await outline(`edit ${only} "Except: [[id:${await idOf("Rome")}][Rome]]"`);
    expect(await whoami()).toBe("Agents on dev: only Projects/Trip, 1 subtree left out; reads and writes");
  });

  it("says what is left out, that nothing is reached and that it only reads", async () => {
    const except = await rule("Except", garden);
    await outline(`set ${row} access read`);
    expect(await whoami()).toBe("Agents on dev: everything but 1 subtree; reads only");
    await outline(`edit ${except} "Only: [[Garden]]"`);
    expect(await whoami()).toBe("Agents on dev: nothing; reads only");
    await outline(`rm ${except}`);
    expect(await whoami()).toBe("Agents on dev: the whole outline, reads only");
  });

  it("shows only what it reaches, under its path, and sends no change by reading", async () => {
    await rule("Only", garden);
    const seq = store.latestSeq();
    expect(await asLimited("show")).toEqual({ output: "- Projects\n  - Garden\n    - Roses", code: 0 });
    expect(await asLimited("find Diary")).toMatchObject({ output: "" });
    expect(store.latestSeq()).toBe(seq);
    expect(await asLimited('add "Tulips" --under Projects/Garden')).toMatchObject({ code: 0 });
    expect(await outline("show Projects/Garden")).toContain("Tulips");
    expect(store.changesAfter(seq).every((change) => change.item !== "settings" && !change.item.startsWith("clients"))).toBe(true);
  });

  it("names the items of a change that is refused", async () => {
    await rule("Only", garden);
    const seq = store.latestSeq();
    expect(await asLimited('edit Projects "Mine"')).toEqual({ output: 'outline: refused, outside what "Agents on dev" reaches: Mine', code: 1 });
    expect(await asLimited('add "Loose"')).toEqual({ output: 'outline: refused, outside what "Agents on dev" reaches: /, Loose', code: 1 });
    expect(store.latestSeq()).toBe(seq);
  });

  it("only reads when its row says so, also an outline that lacks its Settings", async () => {
    await outline(`set ${row} access read`);
    const [settings] = store.changesAfter(0).filter((change) => change.item === "settings" && change.field === "text");
    store.write([{ ...settings, value: "Renamed", clock: `${(Date.now() + 1000).toString(36).padStart(11, "0")}-00000-other` }]);
    const seq = store.latestSeq();
    expect(await asLimited("show Projects/Garden")).toEqual({ output: "- Garden\n  - Roses", code: 0 });
    expect(await asLimited('add "More"')).toEqual({ output: 'outline: refused, "Agents on dev" only reads', code: 1 });
    expect(store.latestSeq()).toBe(seq);
  });

  it("attaches a file only where it may write, and a refused attach leaves the server's files as they were", async () => {
    const only = await rule("Only", garden);
    const path = join(mkdtempSync(join(tmpdir(), "outline-limited-")), "roses.txt");
    writeFileSync(path, "red");
    const child = (await asLimited(`attach Projects/Garden ${path}`)).output;
    const files = store.filesFor(EVERYONE);
    expect(files).toEqual([{ item: child, size: 3, type: "text/plain" }]);
    expect(await asLimited(`attach Projects ${path}`)).toEqual({ output: 'outline: refused, outside what "Agents on dev" reaches: Projects, roses.txt', code: 1 });
    await outline(`rm ${only}`);
    await outline(`set ${row} access read`);
    expect(await asLimited(`attach Projects/Garden ${path}`)).toEqual({ output: 'outline: refused, "Agents on dev" only reads', code: 1 });
    expect(store.filesFor(EVERYONE)).toEqual(files);
    rmSync(dirname(path), { recursive: true });
  });

  it("drops from what it watches an item that moved out of reach, and takes in all there is when the limit is lifted", async () => {
    const only = await rule("Only", garden);
    const roses = await idOf("Roses");
    const lines: string[] = [];
    const stop = new AbortController();
    const watching = run(["watch", "--every", "0.05"], limited, "", { print: (line) => lines.push(line), signal: stop.signal });
    const aRound = () => new Promise((resolve) => setTimeout(resolve, 200));
    await aRound();

    await outline(`move ${roses} --under Diary`);
    await outline(`edit ${roses} "Red roses"`);
    await aRound();
    expect(lines).toEqual([]);
    await outline(`move ${roses} --under ${garden}`);
    await vi.waitFor(() => expect(lines).toEqual([`added ${roses}  Red roses  under Garden`]), { timeout: 3000 });

    await outline(`rm ${only}`);
    await vi.waitFor(() => expect(lines).toContain(`added ${trip}  Trip  under Projects`), { timeout: 3000 });
    const rome = await idOf("Rome");
    await outline(`edit ${rome} "Roma"`);
    await vi.waitFor(() => expect(lines.at(-1)).toContain(`changed ${rome}  Roma`), { timeout: 3000 });
    stop.abort();
    expect(await watching).toEqual({ output: "", code: 0 });
  });
});
