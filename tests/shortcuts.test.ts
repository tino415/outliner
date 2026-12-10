import { describe, expect, it } from "vitest";
import { Doc, ItemId, ROOT, SHORTCUTS, appendChild, moveTo, setItemProperty, toggleCompleted, withSettingsItems } from "../src/model";
import { parseIndentedText } from "../src/transfer";
import { Bound, CommandName, applyShortcuts, chooseShortcuts, readKeys, shortcutSettingsIn } from "../src/shortcuts";

function idOf(doc: Doc, text: string): ItemId {
  return Object.values(doc.items).find((item) => item.text === text)!.id;
}

function withProperties(doc: Doc, text: string, properties: Record<string, string>): Doc {
  return Object.entries(properties).reduce((next, [key, value]) => setItemProperty(next, idOf(next, text), key, value), doc);
}

const FIXED = ["Enter", "Tab", "Ctrl+a", "Ctrl+e", "Ctrl+n"];

function chosen(written: Record<string, string>) {
  return chooseShortcuts(Object.entries(written), FIXED);
}

describe("the shortcuts item", () => {
  it("is any item with shortcuts: on, its other properties the settings", () => {
    let doc = parseIndentedText("Settings\n  Shortcuts\n  Columns");
    doc = withProperties(doc, "Shortcuts", { shortcuts: "on", Bold: "Mod+j g" });
    doc = withProperties(doc, "Columns", { shortcuts: "off", italic: "Mod+g" });
    expect(shortcutSettingsIn(doc)).toEqual([["Bold", "Mod+j g"]]);
  });
});

describe("the Shortcuts heading", () => {
  function withRows(doc: Doc, rows: [string, string][]): Doc {
    return rows.reduce((next, [text, key]) => {
      const added = appendChild(next, SHORTCUTS, text);
      return key ? setItemProperty(added.doc, added.id, "key", key) : added.doc;
    }, doc);
  }

  const settings = () => withSettingsItems(parseIndentedText("Garden"));

  it("gives a row's command the keys in its key column", () => {
    const written = shortcutSettingsIn(withRows(settings(), [["Add a tag", "Mod+j g"]]));
    expect(written).toEqual([["Add a tag", "Mod+j g"]]);
    expect(chosen(Object.fromEntries(written)).keys).toEqual(new Map([["Add a tag", ["Mod+j g"]]]));
  });

  it("trims a row's text and refuses one that is no command", () => {
    const written = shortcutSettingsIn(withRows(settings(), [["  Bold ", "Mod+g"], ["add a tag", "Mod+j t"]]));
    expect(written).toEqual([
      ["Bold", "Mod+g"],
      ["add a tag", "Mod+j t"],
    ]);
    expect(chooseShortcuts(written, FIXED).refused).toEqual([{ name: "add a tag", keys: "Mod+j t", reason: "no command has this name" }]);
  });

  it("takes nothing from a row with an empty key or no text, About Shortcuts or a Checks: child", () => {
    const rows = withRows(settings(), [["Add a tag", ""], ["  ", "Mod+j g"], ["Checks:", "Mod+g"]]);
    const written = shortcutSettingsIn(rows);
    expect(written).toEqual([]);
    expect(chooseShortcuts(written, FIXED).refused).toEqual([]);
  });

  it("reads shortcuts: on on the heading itself without taking its columns for a command", () => {
    const doc = setItemProperty(setItemProperty(settings(), SHORTCUTS, "shortcuts", "on"), SHORTCUTS, "bold", "Mod+j b");
    expect(shortcutSettingsIn(doc)).toEqual([["Bold", "Mod+j b"]]);
  });

  it("counts a completed row", () => {
    const doc = withRows(settings(), [["Add a tag", "Mod+j g"]]);
    const row = doc.items[SHORTCUTS].children.at(-1)!;
    expect(shortcutSettingsIn(toggleCompleted(doc, row))).toEqual([["Add a tag", "Mod+j g"]]);
  });

  it("still reads a shortcuts: on item elsewhere, and of two settings for one command the first in outline order wins", () => {
    let doc = withRows(settings(), [["Bold", "Mod+j g"]]);
    const before = appendChild(doc, ROOT, "Mine");
    doc = setItemProperty(setItemProperty(before.doc, before.id, "shortcuts", "on"), before.id, "bold", "Mod+j b");
    doc = setItemProperty(doc, before.id, "italic", "Mod+j t");
    const above = moveTo(doc, before.id, ROOT, 0);
    expect(shortcutSettingsIn(above)).toEqual([
      ["Bold", "Mod+j b"],
      ["Italic", "Mod+j t"],
      ["Bold", "Mod+j g"],
    ]);
    expect(chooseShortcuts(shortcutSettingsIn(above), FIXED).keys.get("Bold")).toEqual(["Mod+j b"]);
    expect(chooseShortcuts(shortcutSettingsIn(doc), FIXED).keys.get("Bold")).toEqual(["Mod+j g"]);
  });

  it("gives the command named by a row its keys, and refuses a row titled with an old id", () => {
    const written = shortcutSettingsIn(withRows(settings(), [["Show this page as a tree", "Mod+j s t"], ["toggle-sideways", "Mod+j s s"]]));
    const result = chooseShortcuts(written, FIXED);
    expect(result.keys).toEqual(new Map([["Show this page as a tree", ["Mod+j s t"]]]));
    expect(result.refused).toEqual([{ name: "toggle-sideways", keys: "Mod+j s s", reason: "no command has this name" }]);
  });
});

describe("reading keys", () => {
  it.each([
    ["Mod+j g", "Mod+j g"],
    ["mod+J G", "Mod+j g"],
    ["Mod+j Mod+g", "Mod+j g"],
    ["Mod+j i d", "Mod+j i d"],
    ["mod+j Mod+i Mod+d", "Mod+j i d"],
    ["Cmd+Shift+K", "Mod+Shift+k"],
    ["⌘+⇧+K", "Mod+Shift+k"],
    ["shift+ctrl+x", "Ctrl+Shift+x"],
    ["control+]", "Ctrl+]"],
    ["Ctrl+]", "Ctrl+]"],
    ["Mod+Up", "Mod+ArrowUp"],
    ["Option+Mod+Return", "Mod+Alt+Enter"],
    ["Mod++", "Mod++"],
  ])("reads %s as %s", (written, keys) => {
    expect(readKeys(written)).toEqual({ keys });
  });

  it.each(["Hyper+k", "Mod+Wheel", "Mod+j a b c", "Mod+Ctrl+k", "Mod+Shift+/"])("cannot read %s", (written) => {
    expect(readKeys(written)).toHaveProperty("reason");
  });
});

describe("choosing shortcuts", () => {
  it("takes several keys separated by commas", () => {
    expect(chosen({ "Zoom in": "Ctrl+], Mod+j z" }).keys).toEqual(new Map([["Zoom in", ["Ctrl+]", "Mod+j z"]]]));
  });

  it("unbinds a command set to none", () => {
    expect(chosen({ "Duplicate item": "none" }).keys).toEqual(new Map([["Duplicate item", []]]));
  });

  it.each([
    ["g", "types a character"],
    ["Shift+g", "types a character"],
    ["Alt+Shift+k", "types a character"],
    ["Mod+Alt+k", "Alt with a letter"],
    ["Mod+n", "the browser keeps it"],
    ["Ctrl+Shift+t", "the browser keeps it"],
    ["Mod+w", "the browser keeps it"],
    ["Mod+j", "stays the prefix"],
    ["Mod+j Escape", "Escape cancels the prefix"],
    ["Mod+k Mod+g", "only Mod+j can start a sequence"],
    ["Mod+v", "copy, cut and paste"],
    ["Ctrl+a", "typing or moving the caret"],
  ])("refuses %s: %s", (keys, reason) => {
    const result = chosen({ "Add a tag": keys });
    expect(result.keys.has("Add a tag")).toBe(false);
    expect(result.refused).toEqual([{ name: "Add a tag", keys, reason: expect.stringContaining(reason) }]);
  });

  it("keeps the keys that can be used when others in the same setting are refused", () => {
    const result = chosen({ "Add a tag": "g, Mod+j g" });
    expect(result.keys.get("Add a tag")).toEqual(["Mod+j g"]);
    expect(result.refused.map((each) => each.keys)).toEqual(["g"]);
  });

  it("lists unknown names and changes nothing for them", () => {
    const result = chosen({ "Zoom inn": "Ctrl+]" });
    expect(result.keys.size).toBe(0);
    expect(result.refused).toEqual([{ name: "Zoom inn", keys: "Ctrl+]", reason: "no command has this name" }]);
  });

  it("gives keys set twice to the first command that set them", () => {
    const result = chosen({ "Add a tag": "Mod+g", Bold: "Mod+g" });
    expect(result.keys).toEqual(new Map([["Add a tag", ["Mod+g"]]]));
    expect(result.refused).toEqual([{ name: "Bold", keys: "Mod+g", reason: "already set for Add a tag" }]);
  });
});

describe("putting settings over the defaults", () => {
  const defaults: Bound[] = [
    { context: "editor", name: "Move up", keys: ["Alt+Shift+ArrowUp", "Mod+Shift+ArrowUp"] },
    { context: "editor", name: "Delete item", keys: ["Mod+Shift+Backspace"] },
    { context: "editor", name: "Undo", keys: ["Mod+z"] },
    { context: "editor", name: "Up to the parent item", keys: ["Ctrl+u"] },
    { context: "editor", name: "Add a tag", keys: ["Mod+j t"] },
    { context: "selection", name: "Move up", keys: ["Alt+Shift+ArrowUp", "Mod+Shift+ArrowUp"] },
    { context: "selection", name: "Delete item", keys: ["Backspace", "Delete", "Mod+Shift+Backspace"] },
    { context: "global", name: "Search", keys: ["Mod+f"] },
    { context: "global", name: "Search", keys: ["/"] },
    { context: "global", name: "Undo", keys: ["Mod+z"] },
  ];

  function keysOf(bindings: Bound[], context: string, name: CommandName): string[][] {
    return bindings.filter((each) => each.context === context && each.name === name).map((each) => each.keys);
  }

  it("replaces a command's keys, in selection mode too", () => {
    const { bindings } = applyShortcuts(defaults, new Map([["Move up", ["Mod+Alt+ArrowUp"]]]), false);
    expect(keysOf(bindings, "editor", "Move up")).toEqual([["Mod+Alt+ArrowUp"]]);
    expect(keysOf(bindings, "selection", "Move up")).toEqual([["Mod+Alt+ArrowUp"]]);
  });

  it("keeps the keys selection mode has of its own", () => {
    const { bindings } = applyShortcuts(defaults, new Map([["Delete item", ["Mod+Shift+x"]]]), false);
    expect(keysOf(bindings, "selection", "Delete item")).toEqual([["Backspace", "Delete", "Mod+Shift+x"]]);
  });

  it("replaces every default key of a command and puts the new ones on its first binding", () => {
    const { bindings } = applyShortcuts(defaults, new Map([["Search", ["Mod+g"]]]), false);
    expect(keysOf(bindings, "global", "Search")).toEqual([["Mod+g"], []]);
  });

  it("sets a command the same in the editor and outside it", () => {
    const { bindings } = applyShortcuts(defaults, new Map([["Undo", ["Mod+u"]]]), true);
    expect(keysOf(bindings, "editor", "Undo")).toEqual([["Mod+u"]]);
    expect(keysOf(bindings, "global", "Undo")).toEqual([["Mod+u"]]);
  });

  it("unbinds a command set to no keys", () => {
    const { bindings } = applyShortcuts(defaults, new Map([["Add a tag", []]]), false);
    expect(keysOf(bindings, "editor", "Add a tag")).toEqual([[]]);
  });

  it("takes the keys from the command that had them and says so", () => {
    const { bindings, lost } = applyShortcuts(defaults, new Map([["Add a tag", ["Mod+Shift+Backspace"]]]), false);
    expect(keysOf(bindings, "editor", "Delete item")).toEqual([[]]);
    expect(keysOf(bindings, "selection", "Delete item")).toEqual([["Backspace", "Delete"]]);
    expect(lost).toEqual([{ name: "Delete item", keys: "Mod+Shift+Backspace", to: "Add a tag" }]);
  });

  it("outside a Mac, counts Ctrl and Mod as the same key", () => {
    const linux = applyShortcuts(defaults, new Map([["Add a tag", ["Mod+u"]]]), false);
    expect(keysOf(linux.bindings, "editor", "Up to the parent item")).toEqual([[]]);
    expect(linux.lost).toEqual([{ name: "Up to the parent item", keys: "Ctrl+u", to: "Add a tag" }]);
    const mac = applyShortcuts(defaults, new Map([["Add a tag", ["Mod+u"]]]), true);
    expect(keysOf(mac.bindings, "editor", "Up to the parent item")).toEqual([["Ctrl+u"]]);
    expect(mac.lost).toEqual([]);
  });

  it("leaves the defaults alone", () => {
    applyShortcuts(defaults, new Map([["Move up", ["Mod+Alt+ArrowUp"]]]), false);
    expect(defaults[0].keys).toEqual(["Alt+Shift+ArrowUp", "Mod+Shift+ArrowUp"]);
  });
});
