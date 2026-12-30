import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/editing", () => ({ actions: {} }));
vi.mock("../src/selection", () => ({ selectionActions: {} }));
vi.mock("../src/chrome", () => ({ globalActions: {} }));
const view = vi.hoisted(() => ({ shown: "tree", withColumns: false }));

vi.mock("../src/board", () => ({ shownView: () => view.shown, toggleBoard: () => {} }));
vi.mock("../src/sideways", () => ({ toggleSideways: () => {} }));
vi.mock("../src/mapView", () => ({ toggleMap: () => {} }));
vi.mock("../src/readView", () => ({ toggleRead: () => {} }));
vi.mock("../src/links", () => ({ copyLink: () => {}, copyLinkToPage: () => {} }));
vi.mock("../src/logNote", () => ({ logNoteOn: () => {}, logNoteOnPage: () => {} }));
vi.mock("../src/bookmarking", () => ({ openBookmark: () => {}, openBookmarkList: () => {}, bookmarkThisPage: () => {} }));
vi.mock("../src/attachments", () => ({ selectShownText: () => {} }));
vi.mock("../src/annotating", () => ({ annotateSelection: () => {} }));
vi.mock("../src/render", () => ({ treeWithColumnsShown: () => view.withColumns }));
vi.mock("../src/columns", () => ({ walkFromText: () => {}, walkBackFromText: () => {} }));

const { bindingFor, bindingForKeys, describeKeys, extendSequence, followShortcutSettings, keyCommands, keyString, keysAfter, sequenceContinues, sequencesFor } = await import("../src/keys");
const { appendChild, setItemProperty, withSettingsItems } = await import("../src/model");
const { parseIndentedText } = await import("../src/transfer");
const { shortcutRowId } = await import("../src/keyTree");

interface Press {
  key: string;
  code?: string;
  ctrl?: boolean;
  meta?: boolean;
  alt?: boolean;
  shift?: boolean;
}

function press({ key, code, ctrl = false, meta = false, alt = false, shift = false }: Press): KeyboardEvent {
  const physical = code ?? (/^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key);
  return { key, code: physical, ctrlKey: ctrl, metaKey: meta, altKey: alt, shiftKey: shift } as KeyboardEvent;
}

const ctrl = (key: string, code?: string) => press({ key, code, ctrl: true });
const command = (key: string) => press({ key, meta: true });

describe("Ctrl on Linux and Windows", () => {
  it("gives Ctrl its commands", () => {
    expect(bindingFor(ctrl("b"), "editor", "other")?.label).toBe("Bold");
    expect(bindingFor(ctrl("e"), "editor", "other")?.label).toBe("Code");
    expect(bindingFor(ctrl("a"), "editor", "other")?.label).toBe("Select all items");
  });

  it("leaves Ctrl-F to the global search instead of moving the caret", () => {
    expect(bindingFor(ctrl("f"), "editor", "other")).toBeNull();
    expect(bindingFor(ctrl("f"), "global", "other")?.label).toBe("Search");
  });

  it("leaves Ctrl-N unbound on a PC by default", () => {
    expect(bindingFor(ctrl("n"), "editor", "other")).toBeNull();
    expect(bindingFor(ctrl("n"), "editor", "mac")?.label).toBe("Next item");
  });
});

describe("the keys to a sibling's page", () => {
  it("run the two commands in every context", () => {
    for (const context of ["editor", "selection", "global"] as const) {
      expect(bindingForKeys("Ctrl+Shift+]", context)?.name).toBe("Zoom to the next sibling");
      expect(bindingForKeys("Ctrl+Shift+[", context)?.name).toBe("Zoom to the previous sibling");
    }
  });

  it("read the bracket by its position while Shift is held", () => {
    expect(bindingFor(press({ key: "}", code: "BracketRight", ctrl: true, shift: true }), "editor", "other")?.label).toBe("Zoom to the next sibling");
  });

  it("offer both commands with no item being edited", () => {
    const labels = keyCommands(null).map((command) => command.label);
    expect(labels).toContain("Zoom to the next sibling");
    expect(labels).toContain("Zoom to the previous sibling");
  });
});

describe("Ctrl and ⌘ on a Mac", () => {
  it("gives the Ctrl keys of a Mac row to the Emacs moves", () => {
    expect(bindingFor(ctrl("a"), "editor", "mac")?.label).toBe("Start of the item");
    expect(bindingFor(ctrl("e"), "editor", "mac")?.label).toBe("End of the item");
    expect(bindingFor(ctrl("f"), "editor", "mac")?.label).toBe("Forward a character");
    expect(bindingFor(ctrl("b"), "editor", "mac")?.label).toBe("Back a character");
  });

  it("gives ⌘ the commands Ctrl has elsewhere", () => {
    expect(bindingFor(command("a"), "editor", "mac")?.label).toBe("Select all items");
    expect(bindingFor(command("b"), "editor", "mac")?.label).toBe("Bold");
    expect(bindingFor(command("f"), "global", "mac")?.label).toBe("Search");
  });

  it("leaves a Ctrl key with no Mac row its command", () => {
    expect(bindingFor(ctrl("z"), "editor", "mac")?.label).toBe("Undo");
  });
});

describe("moving the mark with Ctrl keys", () => {
  it("gives Ctrl-N, Ctrl-P, Ctrl-F and Ctrl-B on a Mac to the four moves of the mark", () => {
    expect(bindingFor(ctrl("n"), "selection", "mac")?.label).toBe("Next item");
    expect(bindingFor(ctrl("p"), "selection", "mac")?.label).toBe("Previous item");
    expect(bindingFor(ctrl("f"), "selection", "mac")?.label).toBe("Unfold, or to the first child");
    expect(bindingFor(ctrl("b"), "selection", "mac")?.label).toBe("Fold, or to the parent");
  });

  it("leaves Ctrl-F on Linux to the search, not to the mark", () => {
    expect(bindingFor(ctrl("f"), "selection", "other")).toBeNull();
  });
});

describe("selecting from an anchor and picking items", () => {
  const space = () => press({ key: " ", code: "Space", ctrl: true });

  it("gives Ctrl-Space on a Mac to Start / stop selecting, with a caret and with a mark", () => {
    expect(bindingFor(space(), "editor", "mac")?.name).toBe("Start / stop selecting");
    expect(bindingFor(space(), "selection", "mac")?.name).toBe("Start / stop selecting");
  });

  it("gives Ctrl-M with a mark to Pick / unpick", () => {
    expect(bindingFor(ctrl("m"), "selection", "mac")?.label).toBe("Pick / unpick");
  });

  it("keeps Ctrl-G for dropping the anchor, on a Mac and elsewhere", () => {
    expect(bindingFor(ctrl("g"), "selection", "mac")).not.toBeNull();
    expect(bindingFor(ctrl("g"), "selection", "other")).not.toBeNull();
  });
});

describe("sequences", () => {
  it("start on a key under Ctrl with keys under it, and never on a key alone", () => {
    expect(sequenceContinues(keyString(ctrl("j")))).toBe(true);
    expect(sequenceContinues(keyString(ctrl("b")))).toBe(false);
    expect(sequenceContinues(keyString(press({ key: "j" })))).toBe(false);
  });

  it("keeps waiting while a longer sequence can follow, and runs the date on Ctrl+j i d", () => {
    expect(sequenceContinues("Ctrl+j i")).toBe(true);
    expect(sequenceContinues("Ctrl+j i d")).toBe(false);
    expect(bindingForKeys("Ctrl+j i", "editor")).toBeNull();
    expect(bindingForKeys("Ctrl+j i d", "editor")?.label).toBe("Insert a date…");
    expect(extendSequence("Ctrl+j i", press({ key: "d" }))).toBe("Ctrl+j i d");
    expect(bindingForKeys("Ctrl+;", "editor")).toBeNull();
  });

  it("run nothing while Ctrl is still held on the key after it", () => {
    expect(extendSequence("Ctrl+j", press({ key: "d" }))).toBe("Ctrl+j d");
    expect(extendSequence("Ctrl+j", ctrl("d"))).toBe("Ctrl+j Ctrl+d");
    expect(bindingForKeys("Ctrl+j d", "editor")?.label).toBe("Duplicate item");
    expect(bindingForKeys("Ctrl+j Ctrl+d", "editor")).toBeNull();
  });

  it("copies a link to the item being edited, or to the page when no field has the caret", () => {
    expect(bindingForKeys("Ctrl+j y", "editor")?.name).toBe("Copy link");
    expect(bindingForKeys("Ctrl+j y", "global")?.name).toBe("Copy link");
  });

  it("logs a note on the item being edited, or on the page when no field has the caret, on both machines", () => {
    for (const context of ["editor", "global"] as const) {
      expect(bindingForKeys("Ctrl+j z", context, "other")?.name).toBe("Log a note…");
      expect(bindingForKeys("Cmd+j z", context, "mac")?.name).toBe("Log a note…");
    }
    expect(bindingForKeys("Ctrl+j z", "selection", "other")?.name).toBe("Log a note…");
  });

  it("lists Copy link once after the prefix, usable with no item being edited", () => {
    expect(keysAfter("Ctrl+j").filter((entry) => entry.label === "Copy link")).toEqual([{ key: "<kbd>Y</kbd>", label: "Copy link", needsItem: false }]);
  });
});

describe("the path of the page", () => {
  it("shows the path on Ctrl+j u", () => {
    expect(bindingForKeys("Ctrl+j u", "global")?.name).toBe("Show the path");
  });

  it("offers Zoom out as a command with no item being edited", () => {
    expect(keyCommands(null).map((command) => command.label)).toContain("Zoom out");
  });
});

describe("the viewer", () => {
  it("selects the text shown on Ctrl+a, and only while a viewer is open", () => {
    const binding = bindingForKeys("Ctrl+a", "global");
    expect(binding?.name).toBe("Select all items");
    expect(binding?.reach).toBe("inViewer");
  });

  it("does not offer it as a command", () => {
    expect(keyCommands(null).map((command) => command.label)).not.toContain("Select all items");
  });
});

describe("bookmark keys", () => {
  it("opens bookmark 1..9 on the prefix and a digit, and the list on 0", () => {
    expect(extendSequence("Ctrl+j", press({ key: "3" }))).toBe("Ctrl+j 3");
    expect(bindingForKeys("Ctrl+j 3", "global")?.name).toBe("Open bookmark 3");
    expect(bindingForKeys("Ctrl+j 0", "global")?.name).toBe("Open Bookmarks");
  });

  it("offers Bookmark this page as a command with no key of its own", () => {
    expect(keyCommands(null).find((command) => command.label === "Bookmark this page")?.shortcut).toBe("");
  });
});

describe("keyboard layouts", () => {
  it("follows the letter on QWERTZ, where Z and Y swap places", () => {
    expect(keyString(ctrl("z", "KeyY"))).toBe("Ctrl+z");
    expect(keyString(ctrl("y", "KeyZ"))).toBe("Ctrl+y");
  });

  it("follows the key's position when it types no Latin letter, as on Cyrillic", () => {
    expect(keyString(ctrl("я", "KeyZ"))).toBe("Ctrl+z");
    expect(bindingFor(ctrl("я", "KeyZ"), "editor", "other")?.label).toBe("Undo");
  });

  it("takes a bracket from its position when the layout has a letter there", () => {
    expect(bindingFor(ctrl("ü", "BracketLeft"), "editor", "other")?.label).toBe("Zoom out");
  });

  it("does not add Shift to a symbol that needs it", () => {
    expect(keyString(press({ key: "?", code: "Slash", shift: true }))).toBe("?");
    expect(bindingFor(press({ key: "?", code: "Slash", shift: true }), "global", "other")?.label).toBe("Show shortcuts");
  });

  it("reads / and ? by what they type, as AZERTY puts them on the period and M", () => {
    expect(keyString(press({ key: "/", code: "Period", shift: true }))).toBe("/");
    expect(keyString(press({ key: "?", code: "KeyM", shift: true }))).toBe("?");
    expect(keyString(press({ key: "/", code: "Period", ctrl: true, shift: true }))).toBe("Ctrl+/");
  });

  it("reads Ctrl-Shift-. as the period key whatever the layout types with Shift there", () => {
    const shiftedPeriod = (key: string) => press({ key, code: "Period", ctrl: true, shift: true });
    expect(keyString(shiftedPeriod(">"))).toBe("Ctrl+Shift+.");
    expect(bindingFor(shiftedPeriod(">"), "editor", "other")?.name).toBe("Collapse / expand everything inside");
    expect(bindingFor(shiftedPeriod(":"), "editor", "other")?.name).toBe("Collapse / expand everything inside");
    expect(bindingFor(shiftedPeriod(">"), "editor", "mac")?.name).toBe("Collapse / expand everything inside");
    expect(bindingFor(ctrl(".", "Period"), "editor", "other")?.name).toBe("Fold / unfold");
  });
});

describe("the view shown", () => {
  const tab = press({ key: "Tab" });
  const shiftTab = press({ key: "Tab", shift: true });
  const editing = {} as Parameters<typeof keyCommands>[0];

  afterEach(() => {
    view.shown = "tree";
    view.withColumns = false;
  });

  it("makes Tab indent in the outline and move a card to the next column on a board", () => {
    expect(bindingFor(tab, "editor", "other")?.label).toBe("Indent");
    expect(bindingFor(shiftTab, "editor", "other")?.label).toBe("Outdent");
    view.shown = "board";
    expect(bindingFor(tab, "editor", "other")?.label).toBe("To the column on the right");
    expect(bindingFor(shiftTab, "editor", "other")?.label).toBe("To the column on the left");
  });

  it("folds in both views and leaves the column keys to the board", () => {
    expect(bindingFor(ctrl("."), "editor", "other")?.label).toBe("Fold / unfold");
    expect(bindingFor(press({ key: "ArrowRight", alt: true, shift: true }), "editor", "other")).toBeNull();
    view.shown = "board";
    expect(bindingFor(ctrl("."), "editor", "other")?.label).toBe("Fold / unfold");
    expect(bindingFor(press({ key: "ArrowRight", alt: true, shift: true }), "editor", "other")?.label).toBe("To the column on the right");
  });

  it("offers in the palette and the help only what applies there", () => {
    const labels = () => keyCommands(editing).map((command) => command.label);
    expect(labels()).toContain("Indent");
    expect(labels()).toContain("Show / hide columns");
    expect(labels()).not.toContain("To the column on the right");
    view.shown = "board";
    expect(labels()).toEqual(expect.arrayContaining(["To the column on the right", "To the column on the left"]));
    expect(labels()).not.toEqual(expect.arrayContaining(["Indent"]));
    expect(labels()).toContain("Fold / unfold");
    expect(labels()).not.toContain("Show / hide columns");
    expect(describeKeys()).toContain("To the column on the right");
    expect(describeKeys()).not.toContain("Indent");
  });

  it("puts Send to column… on Ctrl-J O on a board only, in the palette and the help too", () => {
    const labels = () => keyCommands(editing).map((command) => command.label);
    expect(bindingForKeys("Ctrl+j o", "editor")).toBeNull();
    expect(labels()).not.toContain("Send to column…");
    expect(describeKeys()).not.toContain("Send to column…");
    view.shown = "board";
    expect(bindingForKeys("Ctrl+j o", "editor")?.name).toBe("Send to column…");
    expect(labels()).toContain("Send to column…");
    expect(describeKeys()).toContain("Send to column…");
  });

  it("lists Tab and Alt-Shift-→ for the move on a board, in one row", () => {
    view.shown = "board";
    const row = describeKeys().split(`<div class="help-label">`).find((each) => each.startsWith("To the column on the right"))!;
    expect(row).toContain("<kbd>Tab</kbd>");
    expect(row).toContain("<kbd>→</kbd>");
  });

  it("makes Tab indent on a Tree page, and offers no columns there", () => {
    view.shown = "sideways";
    const labels = () => keyCommands(editing).map((command) => command.label);
    expect(bindingFor(tab, "editor", "other")?.label).toBe("Indent");
    expect(bindingFor(shiftTab, "editor", "other")?.label).toBe("Outdent");
    expect(bindingForKeys("Tab", "selection")).not.toBeNull();
    expect(labels()).not.toContain("Show / hide columns");
    expect(labels()).toContain("Show this page as a tree");
    expect(labels()).toContain("Show this page as a board");
  });

  it("makes Tab walk the cells in column view and leaves indenting to Ctrl-J Tab", () => {
    expect(bindingFor(tab, "editor", "other")?.label).toBe("Indent");
    expect(bindingForKeys("Ctrl+j Tab", "editor")?.label).toBe("Indent");
    view.withColumns = true;
    expect(bindingFor(tab, "editor", "other")?.label).toBe("Next cell");
    expect(bindingFor(shiftTab, "editor", "other")?.label).toBe("Previous cell");
    expect(bindingForKeys("Ctrl+j Tab", "editor")?.label).toBe("Indent");
    expect(bindingForKeys("Ctrl+j Shift+Tab", "editor")?.label).toBe("Outdent");
    expect(bindingForKeys("Tab", "selection")).not.toBeNull();
    expect(bindingForKeys("Ctrl+j c", "global")?.label).toBe("Show / hide columns");
  });

  it("lists Next cell on Tab and Indent on Ctrl-J Tab in the help of column view", () => {
    view.withColumns = true;
    const rows = describeKeys().split(`<div class="help-label">`);
    const indent = rows.find((each) => each.startsWith("Indent"))!;
    expect(rows.find((each) => each.startsWith("Next cell"))).toContain("<kbd>Tab</kbd>");
    expect(indent).toContain(`<kbd>Ctrl</kbd><kbd>J</kbd> <kbd>Tab</kbd>`);
    expect(indent).not.toMatch(/help-keys"><kbd>Tab<\/kbd>/);
  });
});

describe("the palette on a mark and on several selected items", () => {
  const labels = (commands: ReturnType<typeof keyCommands>) => commands.map((command) => command.label);
  const named = (commands: ReturnType<typeof keyCommands>, label: string) => commands.find((command) => command.label === label);

  it("offers the item's commands on a mark, but not the ones that wrap text at the caret", () => {
    const commands = labels(keyCommands(null, "id"));
    expect(commands).toContain("Complete / uncomplete");
    expect(commands).toContain("Duplicate item");
    expect(commands).not.toContain("Bold");
  });

  it("offers on several selected items only the commands whose keys act on several", () => {
    const commands = labels(keyCommands(null, null, 4));
    expect(commands).toEqual(expect.arrayContaining(["Complete / uncomplete", "Move up", "Move down", "Delete item", "Select all items"]));
    expect(commands).not.toContain("Duplicate item");
    expect(commands).not.toContain("Add a tag");
  });

  it("shows how many items a command changes where an item shows its path", () => {
    const commands = keyCommands(null, null, 4);
    expect(named(commands, "Complete / uncomplete")?.detail).toBe("4 selected items");
    expect(named(commands, "Select all items")?.detail).toBeUndefined();
    expect(named(commands, "Show / hide completed")?.detail).toBeUndefined();
  });

  it("counts one selected item in the singular", () => {
    expect(named(keyCommands(null, null, 1), "Complete / uncomplete")?.detail).toBe("1 selected item");
  });

  it("offers Start / stop selecting and Pick / unpick on a mark and on selected items, with no count", () => {
    expect(labels(keyCommands(null, "id"))).toEqual(expect.arrayContaining(["Start / stop selecting", "Pick / unpick"]));
    const onSeveral = keyCommands(null, null, 2);
    expect(named(onSeveral, "Start / stop selecting")?.detail).toBeUndefined();
    expect(named(onSeveral, "Pick / unpick")?.detail).toBeUndefined();
  });

  it("leaves Pick / unpick out with nothing marked or selected", () => {
    expect(labels(keyCommands(null))).not.toContain("Pick / unpick");
  });
});

describe("the palette on a mark with columns shown", () => {
  afterEach(() => {
    view.withColumns = false;
  });

  it("leaves out the cell commands, which walk the caret", () => {
    view.withColumns = true;
    const commands = keyCommands(null, "id").map((command) => command.label);
    expect(commands).not.toContain("Next cell");
    expect(commands).not.toContain("Previous cell");
  });
});

describe("naming a press as the rows do", () => {
  it("names Shift with a letter by the capital, and Shift with a named key as one key", () => {
    expect(keyString(press({ key: "A", ctrl: true, shift: true }))).toBe("Ctrl+A");
    expect(keyString(press({ key: "Tab", ctrl: true, shift: true }))).toBe("Ctrl+Shift+Tab");
    expect(keyString(press({ key: " ", code: "Space", ctrl: true }))).toBe("Ctrl+Space");
    expect(keyString(press({ key: "k", meta: true, alt: true }))).toBe("Cmd+Alt+k");
  });

  it("reads a digit by its position while Alt is held, as Alt with a digit types a symbol on a Mac", () => {
    expect(keyString(press({ key: "¡", code: "Digit1", ctrl: true, alt: true }))).toBe("Ctrl+Alt+1");
  });
});

describe("keys set under Settings / Shortcuts", () => {
  afterEach(() => followShortcutSettings(withSettingsItems(parseIndentedText("Garden"))));

  function withKey(path: string[], command: string): void {
    const row = path.reduce(
      ({ doc, id }, piece, depth) => {
        const known = shortcutRowId(path.slice(0, depth + 1));
        return doc.items[known] ? { doc, id: known } : appendChild(doc, id, piece);
      },
      { doc: withSettingsItems(parseIndentedText("Garden")), id: "shortcuts" },
    );
    followShortcutSettings(setItemProperty(row.doc, row.id, "command", command));
  }

  it("run their command in the editor, on a marked item and outside an item", () => {
    withKey(["Ctrl", "j", "q"], "Delete item");
    expect(bindingForKeys("Ctrl+j q", "editor", "other")?.label).toBe("Delete item");
    expect(bindingForKeys("Ctrl+j q", "selection", "other")?.name).toBe("Delete item");
    withKey(["Ctrl", "j", "q"], "Show the path");
    expect(bindingForKeys("Ctrl+j q", "global", "other")?.label).toBe("Show the path");
  });

  it("take a key from the command that came with it, and none takes it from every command", () => {
    withKey(["Ctrl", "b"], "Italic");
    expect(bindingFor(ctrl("b"), "editor", "other")?.label).toBe("Italic");
    withKey(["Ctrl", "b"], "none");
    expect(bindingFor(ctrl("b"), "editor", "other")).toBeNull();
    expect(bindingFor(ctrl("b"), "editor", "mac")?.label).toBe("Back a character");
  });

  it("run Ctrl → j → s → t on Ctrl+j, s, t and not when Ctrl is held on s", () => {
    withKey(["Ctrl", "j", "s", "t"], "Show this page as a tree");
    const released = extendSequence(extendSequence(keyString(ctrl("j")), press({ key: "s" })), press({ key: "t" }));
    const held = extendSequence(extendSequence(keyString(ctrl("j")), ctrl("s")), press({ key: "t" }));
    expect(bindingForKeys(released, "global", "other")?.label).toBe("Show this page as a tree");
    expect(bindingForKeys(held, "global", "other")).toBeNull();
  });

  it("run Cmd → A on Cmd with Shift and a, and Cmd → 1 on a press that types 1 with Shift held", () => {
    withKey(["Cmd", "A"], "Show the path");
    expect(bindingFor(press({ key: "A", meta: true, shift: true }), "global", "mac")?.label).toBe("Show the path");
    withKey(["Cmd", "1"], "Show the path");
    expect(bindingFor(press({ key: "1", code: "Digit1", meta: true, shift: true }), "global", "mac")?.label).toBe("Show the path");
  });

  it("run Ctrl → Shift+Tab on Ctrl with Shift and Tab, and Ctrl → j → Space on Ctrl+j, Space", () => {
    withKey(["Ctrl", "Shift+Tab"], "Show the path");
    expect(bindingFor(press({ key: "Tab", ctrl: true, shift: true }), "global", "other")?.label).toBe("Show the path");
    withKey(["Ctrl", "j", "Space"], "Show the path");
    expect(bindingForKeys(extendSequence("Ctrl+j", press({ key: " ", code: "Space" })), "global", "other")?.label).toBe("Show the path");
  });

  it("show in the help and the palette as the new keys", () => {
    withKey(["Ctrl", "j", "q"], "Bookmark this page");
    expect(keyCommands(null).find((command) => command.label === "Bookmark this page")?.shortcut).toBe("<kbd>Ctrl</kbd><kbd>J</kbd> <kbd>Q</kbd>");
    withKey(["Ctrl", "Q"], "Bookmark this page");
    expect(keyCommands(null).find((command) => command.label === "Bookmark this page")?.shortcut).toBe("<kbd>Ctrl</kbd><kbd>⇧</kbd><kbd>Q</kbd>");
  });

  it("are named with the default ones for a page that takes them itself", () => {
    expect(sequencesFor("Annotate", "other")).toEqual(["Ctrl+j e"]);
    expect(sequencesFor("Annotate", "mac")).toEqual(["Cmd+j e", "Ctrl+j e"]);
    withKey(["Ctrl", "m"], "Annotate");
    expect(sequencesFor("Annotate", "other")).toEqual(["Ctrl+j e", "Ctrl+m"]);
  });
});
