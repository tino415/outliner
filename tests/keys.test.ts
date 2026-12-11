import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/editing", () => ({ actions: {} }));
vi.mock("../src/selection", () => ({ selectionActions: {} }));
vi.mock("../src/chrome", () => ({ globalActions: {} }));
const view = vi.hoisted(() => ({ shown: "tree", withColumns: false }));

vi.mock("../src/board", () => ({ shownView: () => view.shown, toggleBoard: () => {} }));
vi.mock("../src/agenda", () => ({ openAgenda: () => {} }));
vi.mock("../src/sideways", () => ({ toggleSideways: () => {} }));
vi.mock("../src/mapView", () => ({ toggleMap: () => {} }));
vi.mock("../src/links", () => ({ copyLink: () => {}, copyLinkToPage: () => {} }));
vi.mock("../src/bookmarking", () => ({ openBookmark: () => {}, openBookmarkList: () => {}, bookmarkThisPage: () => {} }));
vi.mock("../src/attachments", () => ({ selectShownText: () => {} }));
vi.mock("../src/render", () => ({ treeWithColumnsShown: () => view.withColumns }));
vi.mock("../src/columns", () => ({ walkFromText: () => {}, walkBackFromText: () => {} }));

const { bindingFor, bindingForKeys, describeKeys, extendSequence, isPrefix, keyCommands, keyString, keysAfter, sequenceContinues } = await import("../src/keys");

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

describe("Ctrl on Linux and Windows, where Ctrl is Mod", () => {
  it("gives a Ctrl key to the Mod binding that wants it", () => {
    expect(bindingFor(ctrl("b"), "editor", "other")?.label).toBe("Bold");
    expect(bindingFor(ctrl("e"), "editor", "other")?.label).toBe("Code");
    expect(bindingFor(ctrl("a"), "editor", "other")?.label).toBe("Select all items");
  });

  it("leaves Ctrl-F to the global search instead of moving the caret", () => {
    expect(bindingFor(ctrl("f"), "editor", "other")).toBeNull();
    expect(bindingFor(ctrl("f"), "global", "other")?.label).toBe("Search");
  });

  it("gives the Emacs binding the Ctrl keys no Mod binding wants", () => {
    expect(bindingFor(ctrl("n"), "editor", "other")?.label).toBe("Next item");
  });
});

describe("Ctrl and ⌘ on a Mac", () => {
  it("gives the Ctrl key itself to the Emacs bindings", () => {
    expect(bindingFor(ctrl("a"), "editor", "mac")?.label).toBe("Start of the item");
    expect(bindingFor(ctrl("e"), "editor", "mac")?.label).toBe("End of the item");
    expect(bindingFor(ctrl("f"), "editor", "mac")?.label).toBe("Forward a character");
    expect(bindingFor(ctrl("b"), "editor", "mac")?.label).toBe("Back a character");
  });

  it("keeps ⌘ for the Mod bindings", () => {
    expect(bindingFor(command("a"), "editor", "mac")?.label).toBe("Select all items");
    expect(bindingFor(command("b"), "editor", "mac")?.label).toBe("Bold");
    expect(bindingFor(command("f"), "global", "mac")?.label).toBe("Search");
  });

  it("falls back to the Mod binding for a Ctrl key with no Emacs binding", () => {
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

describe("the Ctrl-J prefix", () => {
  it("is Ctrl-J or ⌘J", () => {
    expect(isPrefix(ctrl("j"))).toBe(true);
    expect(isPrefix(command("j"))).toBe(true);
    expect(isPrefix(press({ key: "j" }))).toBe(false);
  });

  it("keeps waiting while a longer sequence can follow, and runs the date on Mod+j i d", () => {
    expect(sequenceContinues("Mod+j i")).toBe(true);
    expect(sequenceContinues("Mod+j i d")).toBe(false);
    expect(bindingForKeys("Mod+j i", "editor")).toBeNull();
    expect(bindingForKeys("Mod+j i d", "editor")?.label).toBe("Insert a date…");
    expect(extendSequence("Mod+j i", press({ key: "d" }))).toBe("Mod+j i d");
    expect(bindingForKeys("Mod+;", "editor")).toBeNull();
  });

  it("takes the next key with or without Ctrl held", () => {
    expect(extendSequence("Mod+j", press({ key: "d" }))).toBe("Mod+j d");
    expect(extendSequence("Mod+j", ctrl("d"))).toBe("Mod+j d");
    expect(bindingForKeys("Mod+j d", "editor")?.label).toBe("Duplicate item");
  });

  it("copies a link to the item being edited, or to the page when no field has the caret", () => {
    expect(bindingForKeys("Mod+j y", "editor")?.name).toBe("Copy link");
    expect(bindingForKeys("Mod+j y", "global")?.name).toBe("Copy link");
  });

  it("lists Copy link once after the prefix, usable with no item being edited", () => {
    expect(keysAfter("Mod+j").filter((entry) => entry.label === "Copy link")).toEqual([{ key: "<kbd>Y</kbd>", label: "Copy link", needsItem: false }]);
  });
});

describe("the path of the page", () => {
  it("shows the path on Mod+j u", () => {
    expect(bindingForKeys("Mod+j u", "global")?.name).toBe("Show the path");
  });

  it("offers Zoom out as a command with no item being edited", () => {
    expect(keyCommands(null).map((command) => command.label)).toContain("Zoom out");
  });
});

describe("the viewer", () => {
  it("selects the text shown on Mod+a, and only while a viewer is open", () => {
    const binding = bindingForKeys("Mod+a", "global");
    expect(binding?.name).toBe("Select all items");
    expect(binding?.reach).toBe("inViewer");
  });

  it("does not offer it as a command", () => {
    expect(keyCommands(null).map((command) => command.label)).not.toContain("Select all items");
  });
});

describe("bookmark keys", () => {
  it("opens bookmark 1..9 on the prefix and a digit, and the list on 0", () => {
    expect(extendSequence("Mod+j", press({ key: "3" }))).toBe("Mod+j 3");
    expect(bindingForKeys("Mod+j 3", "global")?.name).toBe("Open bookmark 3");
    expect(bindingForKeys("Mod+j 0", "global")?.name).toBe("Open Bookmarks");
  });

  it("offers Bookmark this page as a command with no key of its own", () => {
    expect(keyCommands(null).find((command) => command.label === "Bookmark this page")?.shortcut).toBe("");
  });
});

describe("keyboard layouts", () => {
  it("follows the letter on QWERTZ, where Z and Y swap places", () => {
    expect(keyString(ctrl("z", "KeyY"))).toBe("Mod+z");
    expect(keyString(ctrl("y", "KeyZ"))).toBe("Mod+y");
  });

  it("follows the key's position when it types no Latin letter, as on Cyrillic", () => {
    expect(keyString(ctrl("я", "KeyZ"))).toBe("Mod+z");
    expect(bindingFor(ctrl("я", "KeyZ"), "editor", "other")?.label).toBe("Undo");
  });

  it("takes a bracket from its position when the layout has a letter there", () => {
    expect(bindingFor(ctrl("ü", "BracketLeft"), "editor", "other")?.label).toBe("Zoom out");
  });

  it("does not add Shift to a symbol that needs it", () => {
    expect(keyString(press({ key: "?", code: "Slash", shift: true }))).toBe("?");
    expect(bindingFor(press({ key: "?", code: "Slash", shift: true }), "global", "other")?.label).toBe("Show shortcuts");
  });

  it("reads Ctrl-Shift-. as the period key whatever the layout types with Shift there", () => {
    const shiftedPeriod = (key: string) => press({ key, code: "Period", ctrl: true, shift: true });
    expect(keyString(shiftedPeriod(">"))).toBe("Mod+Shift+.");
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

  it("puts Send to column… on Mod-J O on a board only, in the palette and the help too", () => {
    const labels = () => keyCommands(editing).map((command) => command.label);
    expect(bindingForKeys("Mod+j o", "editor")).toBeNull();
    expect(labels()).not.toContain("Send to column…");
    expect(describeKeys()).not.toContain("Send to column…");
    view.shown = "board";
    expect(bindingForKeys("Mod+j o", "editor")?.name).toBe("Send to column…");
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

  it("makes Tab walk the cells in column view and leaves indenting to Mod-J Tab", () => {
    expect(bindingFor(tab, "editor", "other")?.label).toBe("Indent");
    expect(bindingForKeys("Mod+j Tab", "editor")?.label).toBe("Indent");
    view.withColumns = true;
    expect(bindingFor(tab, "editor", "other")?.label).toBe("Next cell");
    expect(bindingFor(shiftTab, "editor", "other")?.label).toBe("Previous cell");
    expect(bindingForKeys("Mod+j Tab", "editor")?.label).toBe("Indent");
    expect(bindingForKeys("Mod+j Shift+Tab", "editor")?.label).toBe("Outdent");
    expect(bindingForKeys("Tab", "selection")).not.toBeNull();
    expect(bindingForKeys("Mod+j c", "global")?.label).toBe("Show / hide columns");
  });

  it("lists Next cell on Tab and Indent on Mod-J Tab in the help of column view", () => {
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
