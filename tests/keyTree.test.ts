import { describe, expect, it } from "vitest";
import { Doc, ItemId, ROOT, SHORTCUTS, SHORTCUTS_ABOUT, appendChild, childrenInOrder, isReadOnly, keptNotice, moveTo, remove, setCollapsed, setItemProperty, setText, withKeptParts, withSettingsItems, withoutKeptAbouts } from "../src/model";
import { parseIndentedText } from "../src/transfer";
import { defaultShortcutRows, keysOn, readKeyTree, refusalOfShortcutRow, shortcutRowId } from "../src/keyTree";
import { propertyChipsHtml } from "../src/propertyChips";

const settings = () => withSettingsItems(parseIndentedText("Garden"));

const CTRL = shortcutRowId(["Ctrl"]);
const CTRL_B = shortcutRowId(["Ctrl", "b"]);
const CTRL_J = shortcutRowId(["Ctrl", "j"]);
const CTRL_C = shortcutRowId(["Ctrl", "c"]);

function withRow(doc: Doc, parent: ItemId, text: string, command?: string): { doc: Doc; id: ItemId } {
  const added = appendChild(doc, parent, text);
  return { doc: command === undefined ? added.doc : setItemProperty(added.doc, added.id, "command", command), id: added.id };
}

function keys(doc: Doc | null, machine: "Mac" | "PC"): Map<string, string> {
  return keysOn(readKeyTree(doc), machine);
}

describe("the keys the app comes with", () => {
  it("give Ctrl and ⌘ the same commands, ⌘ on a Mac only", () => {
    expect([keys(null, "PC").get("Ctrl+b"), keys(null, "Mac").get("Cmd+b")]).toEqual(["Bold", "Bold"]);
    expect([...keys(null, "PC").keys()].some((pressed) => pressed.startsWith("Cmd+"))).toBe(false);
  });

  it("give the Emacs moves the Ctrl keys of a Mac, by a Mac row under the key", () => {
    expect(keys(null, "Mac").get("Ctrl+b")).toBe("Back a character");
    expect(keys(null, "PC").get("Ctrl+b")).toBe("Bold");
  });

  it("are rows under Shortcuts, Ctrl → j → u for Show the path", () => {
    const doc = settings();
    expect(doc.items[shortcutRowId(["Ctrl", "j", "u"])]).toMatchObject({ text: "u", parent: CTRL_J, properties: { command: "Show the path" } });
    expect(keys(doc, "PC").get("Ctrl+j u")).toBe("Show the path");
  });

  it("say in the note of a kept key why the app keeps it", () => {
    expect(settings().items[CTRL_C].note).toBe("copy, cut and paste use it");
  });

  it("are a row for each default key in a new outline", () => {
    const doc = settings();
    expect([...defaultShortcutRows().keys()].filter((id) => !doc.items[id])).toEqual([]);
  });

  it("set nothing from an item with shortcuts: on", () => {
    const mine = appendChild(settings(), ROOT, "My keys");
    const doc = setItemProperty(setItemProperty(mine.doc, mine.id, "shortcuts", "on"), mine.id, "bold", "Ctrl+g");
    expect(keys(doc, "PC")).toEqual(keys(settings(), "PC"));
  });

  it("show shortcuts: on as a plain property, not a setting", () => {
    const mine = appendChild(settings(), ROOT, "My keys");
    const doc = setItemProperty(mine.doc, mine.id, "shortcuts", "on");
    const tag = propertyChipsHtml(doc, doc.items[mine.id]).match(/<[^>]*data-key="shortcuts"[^>]*>/)?.[0] ?? "";
    expect(tag.match(/class="([^"]*)"/)?.[1]).toBe("prop-chip");
  });
});

describe("a row set by hand", () => {
  it("runs Next item on Ctrl-n with a PC row", () => {
    const { doc, id } = withRow(settings(), shortcutRowId(["Ctrl", "n"]), "PC", "Next item");
    expect(refusalOfShortcutRow(doc, id)).toBe("");
    expect(keys(doc, "PC").get("Ctrl+n")).toBe("Next item");
  });

  it("warns about window and tab keys and accepts commands on them", () => {
    for (const [modifier, machine] of [["Ctrl", "PC"], ["Cmd", "Mac"]] as const) {
      for (const key of ["n", "t", "w", "N", "T", "W"]) {
        const id = shortcutRowId([modifier, key]);
        const doc = setItemProperty(settings(), id, "command", "Bold");
        expect(doc.items[id].note).toBe("a browser tab may take it for windows and tabs; the installed app gets it");
        expect(refusalOfShortcutRow(doc, id)).toBe("");
        expect(keys(doc, machine).get(`${modifier}+${key}`)).toBe("Bold");
      }
    }
  });

  it("updates the warning on a saved key without losing its PC row", () => {
    const id = shortcutRowId(["Ctrl", "n"]);
    const { doc } = withRow(settings(), id, "PC", "Next item");
    const saved = { ...doc, items: { ...doc.items, [id]: { ...doc.items[id], note: "the browser keeps it for windows and tabs" } } };
    const restored = withKeptParts(saved);
    expect(restored.items[id].note).toBe("a browser tab may take it for windows and tabs; the installed app gets it");
    expect(keys(restored, "PC").get("Ctrl+n")).toBe("Next item");
  });

  it("puts a key under a key after it, and Alt under Ctrl with it", () => {
    const after = withRow(settings(), CTRL_J, "q", "Show the path");
    const alt = withRow(after.doc, CTRL, "Alt");
    const doc = withRow(alt.doc, alt.id, "F7", "Bold").doc;
    expect([keys(doc, "PC").get("Ctrl+j q"), keys(doc, "PC").get("Ctrl+Alt+F7")]).toEqual(["Show the path", "Bold"]);
  });

  it("takes a key away with none, and sets it on one machine with a Mac or PC row", () => {
    const none = setItemProperty(settings(), CTRL_B, "command", "none");
    expect(keys(none, "PC").get("Ctrl+b")).toBeUndefined();
    const doc = withRow(settings(), CTRL_B, "PC", "Italic").doc;
    expect([keys(doc, "PC").get("Ctrl+b"), keys(doc, "Mac").get("Ctrl+b")]).toEqual(["Italic", "Back a character"]);
  });

  it("names a key by the character it types, so A is Shift with a", () => {
    const doc = withRow(settings(), CTRL, "A", "Show the path").doc;
    expect([keys(doc, "PC").get("Ctrl+A"), keys(doc, "PC").get("Ctrl+a")]).toEqual(["Show the path", "Select all items"]);
  });
});

describe("a row that cannot be used", () => {
  const refusal = (made: { doc: Doc; id: ItemId }) => refusalOfShortcutRow(made.doc, made.id);

  it("says why", () => {
    expect(refusal(withRow(settings(), CTRL, "Hyper"))).toBe("no key has this name");
    expect(refusal(withRow(settings(), SHORTCUTS, "k", "Bold"))).toBe("add it under Ctrl or Cmd");
    expect(refusal(withRow(settings(), SHORTCUTS, "Alt"))).toBe("Alt goes under Ctrl or Cmd");
    expect(refusal(withRow(settings(), CTRL, "Mac", "Bold"))).toBe("Mac and PC go under a key");
    expect(refusal(withRow(settings(), CTRL, "Cmd"))).toBe("Ctrl or Cmd comes first, Alt under it");
    expect(refusal(withRow(settings(), CTRL, "F7", "Fly"))).toBe("no command has this name");
    expect(refusal(withRow(settings(), CTRL_J, "Escape", "Bold"))).toBe("Escape cancels the keys before it");
    expect(refusal({ doc: setItemProperty(settings(), CTRL, "command", "Bold"), id: CTRL })).toBe("a modifier runs nothing itself");
  });

  it("refuses a command on a key the app keeps, with its reason", () => {
    expect(refusal({ doc: setItemProperty(settings(), CTRL_C, "command", "Bold"), id: CTRL_C })).toBe("copy, cut and paste use it");
  });

  it("refuses the second row of a key, and a command on a key with keys under it", () => {
    const first = withRow(settings(), CTRL, "F7", "Bold");
    expect(refusal(withRow(first.doc, CTRL, "F7", "Italic"))).toBe("already set above");
    expect(refusal({ doc: withRow(settings(), CTRL_B, "x", "Italic").doc, id: CTRL_B })).toBe("starts a sequence, so it runs nothing itself");
  });

  it("refuses Alt above Ctrl", () => {
    const alt = withRow(settings(), SHORTCUTS, "Alt");
    expect(refusal(alt)).toBe("Alt goes under Ctrl or Cmd");
    expect(keys(withRow(withRow(alt.doc, alt.id, "Ctrl").doc, alt.id, "k", "Bold").doc, "PC").has("Alt+Ctrl+k")).toBe(false);
  });

  it("still reserves Ctrl-c for the clipboard on a PC row", () => {
    expect(refusal(withRow(settings(), CTRL_C, "PC", "Next item"))).toBe("copy, cut and paste use it");
  });

  it("refuses a character under Alt, as AltGr types it", () => {
    const alt = withRow(settings(), CTRL, "Alt");
    expect(refusal(withRow(alt.doc, alt.id, "q", "Bold"))).toBe("Alt with a character types one on some keyboards (⌥ on a Mac, AltGr on Windows)");
  });

  it("keeps the command of a key whose row after it cannot be used", () => {
    const doc = withRow(settings(), CTRL_B, "foo").doc;
    expect([keys(doc, "PC").get("Ctrl+b"), refusalOfShortcutRow(doc, CTRL_B)]).toEqual(["Bold", ""]);
  });

  it("refuses a second row of a default key the same way after a reload", () => {
    const added = withRow(settings(), CTRL, "b", "Italic");
    const reloaded = withKeptParts(withoutKeptAbouts(added.doc));
    expect([refusal(added), refusalOfShortcutRow(reloaded, added.id), keys(reloaded, "PC").get("Ctrl+b")]).toEqual(["already set above", "already set above", "Bold"]);
  });

  it("refuses rows under a Mac or PC row", () => {
    const mac = withRow(settings(), CTRL_B, "PC", "Italic");
    expect(refusal(withRow(mac.doc, mac.id, "x"))).toBe("Mac and PC rows hold no rows");
  });

  it("refuses a row with a command and no name", () => {
    expect(refusal(withRow(settings(), CTRL, "", "Bold"))).toBe("the key has no name");
    const mac = withRow(settings(), CTRL_B, "PC", "Italic");
    expect(refusal(withRow(mac.doc, mac.id, "", "Bold"))).toBe("the key has no name");
  });

  it("leaves a row with no name and no command, as one being written", () => {
    expect(refusal(withRow(settings(), CTRL, ""))).toBe("");
  });
});

describe("the rows under Shortcuts", () => {
  it("show About first, then the modifiers, then the keys, a before A", () => {
    const doc = ["A", "b", "a", "Alt"].reduce((next, text) => withRow(next, CTRL, text).doc, settings());
    expect(childrenInOrder(doc, SHORTCUTS)).toEqual([SHORTCUTS_ABOUT, shortcutRowId(["Cmd"]), CTRL]);
    const texts = childrenInOrder(doc, CTRL).map((id) => doc.items[id].text);
    expect(texts[0]).toBe("Alt");
    expect(texts.indexOf("a")).toBeLessThan(texts.indexOf("A"));
    expect(texts.indexOf("A")).toBeLessThan(texts.indexOf("b"));
  });

  it("refuse a drag among their siblings", () => {
    const doc = withRow(settings(), CTRL, "k", "Bold");
    expect(moveTo(doc.doc, doc.id, CTRL, 0)).toBe(doc.doc);
  });

  it("keep a default row's key, the note of a kept key, and the row itself", () => {
    const doc = settings();
    expect([isReadOnly(CTRL_B, "title"), isReadOnly(CTRL_B, "note"), isReadOnly(CTRL_C, "note"), isReadOnly(CTRL_B, "properties")]).toEqual([true, false, true, false]);
    expect(remove(doc, CTRL_B)).toBe(doc);
    expect(setText(doc, CTRL_B, "k")).toBe(doc);
    expect(keptNotice(CTRL_B)).toBe("A key the app comes with stays; none in its command column takes it away");
  });
});

describe("the default rows in the outline saved", () => {
  const saved = (doc: Doc) => Object.keys(withoutKeptAbouts(doc).items).filter((id) => id.startsWith("key."));

  it("are none until one is changed, then that row and the rows above it", () => {
    expect(saved(settings())).toEqual([]);
    expect(saved(setItemProperty(settings(), CTRL_B, "command", "Italic")).sort()).toEqual([CTRL, CTRL_B]);
  });

  it("are none after a row is unfolded", () => {
    expect(saved(setCollapsed(settings(), CTRL, false))).toEqual([]);
  });

  it("are none again once the row is set back to its default", () => {
    const back = setItemProperty(setItemProperty(settings(), CTRL_B, "command", "Italic"), CTRL_B, "command", "Bold");
    expect(saved(back)).toEqual([]);
  });

  it("are the rows above a row added under a default one", () => {
    expect(saved(withRow(settings(), CTRL_J, "q", "Show the path").doc).sort()).toEqual([CTRL, CTRL_J]);
  });
});
