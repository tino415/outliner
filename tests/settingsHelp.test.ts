import { describe, expect, it } from "vitest";
import {
  BOOKMARKS,
  CAPTURE_TEMPLATES,
  CLIENTS,
  Doc,
  HELP,
  TRASH,
  ItemId,
  NAVIGATION,
  ROOT,
  SETTINGS,
  SETTINGS_ITEM,
  appendChild,
  buildDoc,
  isReadOnly,
  keptNotice,
  keptStays,
  moveDown,
  moveTo,
  moveUp,
  readOnlyNotice,
  remove,
  setItemProperty,
  withKeptParts,
  withSettingsItems,
  withoutKeptAbouts,
  withoutPagesMadeHere,
} from "../src/model";
import { problemWith, problemsOfItem } from "../src/checks";
import { SETTING_ROWS, rowsOf } from "../src/settingsHelp";
import { fixedValuesAt, meaningAt, rowsAt } from "../src/settingPlaces";
import { parseQuery, queryMatches } from "../src/query";
import { findItems, search } from "../src/search";
import { resolveReference } from "../src/references";
import { propertyChipsHtml } from "../src/propertyChips";
import { exportJson } from "../src/transfer";

function add(doc: Doc, parent: ItemId, text: string, properties: Record<string, string> = {}): { doc: Doc; id: ItemId } {
  const created = appendChild(doc, parent, text);
  const written = Object.entries(properties).reduce((next, [key, value]) => setItemProperty(next, created.id, key, value), created.doc);
  return { doc: written, id: created.id };
}

function withHelp(): Doc {
  return withSettingsItems(buildDoc((root, append) => append(root, "Garden")));
}

describe("the table of settings", () => {
  it("has a row for every key the app reads", () => {
    const read = ["columns", "view", "logging", "completed", "new", "capture", "key", "ask", "at", "private", "mirror", "insert", "link-base", "plugin", "approved", "command", "manages", "access", "type", "query", "group", "due", "scheduled", "siblings"];
    expect(read.filter((key) => rowsOf(key).length === 0)).toEqual([]);
  });

  it("reserves its keys but the ones written as any property, and no key without a row", () => {
    expect([...SETTINGS].sort()).toEqual(["access", "approved", "ask", "at", "capture", "columns", "command", "completed", "insert", "key", "link-base", "logging", "manages", "mirror", "new", "plugin", "private", "siblings", "view"]);
    expect([...SETTINGS].filter((key) => !SETTING_ROWS.some((row) => row.key === key))).toEqual([]);
  });

  it("says what logging means on a page and on one of its children", () => {
    const board = add(withHelp(), ROOT, "Board", { logging: "moves" });
    const column = add(board.doc, board.id, "Someday");
    expect(meaningAt(column.doc, board.id, "logging")).toBe("Logs moves into the page's children, as org mode logs TODO states");
    expect(meaningAt(column.doc, column.id, "logging")).toBe("Logs moves into the page's children, as org mode logs TODO states");
    expect(rowsAt(column.doc, column.id).filter((row) => row.key === "logging").map((row) => row.place)).toEqual(["page", "state"]);
    expect(fixedValuesAt(column.doc, column.id, "logging")).toEqual([
      { value: "moves", meaning: "log every move into one of its children" },
      { value: "nil", meaning: "skip moves into this one" },
    ]);
  });
});

describe("access on a client's row", () => {
  it("says what it means and takes read alone", () => {
    const client = add(withHelp(), CLIENTS, "Agents", { access: "read" });
    expect(meaningAt(client.doc, client.id, "access")).toBe("What the client may do with what it reaches; without it, read and write");
    expect(fixedValuesAt(client.doc, client.id, "access")).toEqual([{ value: "read", meaning: "the client reads and never writes" }]);
  });
});

describe("built-in checks", () => {
  it("takes names and counter for siblings, on Navigation alone", () => {
    const mine = add(withHelp(), ROOT, "Mine");
    expect(problemWith(mine.doc, NAVIGATION, "siblings", "arrows")).toBe("siblings must be one of names, counter");
    expect(problemWith(mine.doc, NAVIGATION, "siblings", "counter")).toBeNull();
    expect(problemWith(mine.doc, mine.id, "siblings", "arrows")).toBeNull();
  });

  it("refuses a value a setting does not take, naming the values it does", () => {
    const board = add(withHelp(), ROOT, "Board");
    expect(problemWith(board.doc, board.id, "logging", "mvoes")).toBe("logging must be one of moves, nil");
    expect(problemWith(board.doc, board.id, "logging", "Moves")).toBeNull();
    expect(problemWith(board.doc, board.id, "view", "tree")).toBeNull();
  });

  it("shows a bad value that came in another way", () => {
    const board = add(withHelp(), ROOT, "Board", { view: "boardd" });
    expect(problemsOfItem(board.doc, board.id)).toEqual(new Map([["view", "view must be one of board, tree, map, read, outline"]]));
  });

  it("checks a key only where its row applies", () => {
    const template = add(withHelp(), CAPTURE_TEMPLATES, "Meal", { capture: "Food" });
    expect(problemWith(template.doc, template.id, "at", "middle")).toBe("at must be one of top, bottom");
    const plain = add(template.doc, ROOT, "Plain");
    expect(problemWith(plain.doc, plain.id, "at", "home")).toBeNull();
  });

  it("gives way to a Checks: the user wrote", () => {
    const board = add(withHelp(), ROOT, "Board");
    const checks = add(board.doc, board.id, "Checks:");
    const logging = add(checks.doc, checks.id, "logging: one of");
    const value = add(logging.doc, logging.id, "mvoes");
    const card = add(value.doc, board.id, "Card");
    expect(problemWith(card.doc, card.id, "logging", "mvoes")).toBeNull();
    expect(problemWith(card.doc, card.id, "logging", "moves")).toBe('logging must be one of mvoes (checked under "Board")');
  });
});

describe("Help", () => {
  it("sits after Settings, folded, and stays", () => {
    const doc = withHelp();
    expect(doc.items[ROOT].children.slice(-3)).toEqual([SETTINGS_ITEM, HELP, TRASH]);
    expect(doc.items[HELP]).toMatchObject({ text: "Help", collapsed: true });
    expect(remove(doc, HELP)).toBe(doc);
    expect(keptNotice(HELP)).toBe("Help stays");
    expect(isReadOnly(HELP, "children")).toBe(true);
    expect(withKeptParts(moveTo(doc, SETTINGS_ITEM, ROOT, 0)).items[ROOT].children.slice(0, 3)).toEqual([SETTINGS_ITEM, HELP, TRASH]);
  });

  it("is never saved", () => {
    const saved = withoutKeptAbouts(withHelp());
    expect(Object.keys(saved.items).filter((id) => id === HELP || id.startsWith(`${HELP}-`))).toEqual([]);
    expect(saved.items[ROOT].children).not.toContain(HELP);
  });

  it("writes each setting line under its section and place, with an id named after them", () => {
    const doc = withHelp();
    expect(doc.items["help-logbook"]).toMatchObject({ text: "Logbook", note: "Records when an item moves from one child of a page to another, as cards move between columns, and the notes logged on it", parent: HELP });
    expect(doc.items["help-logbook-where"].children).toEqual(["help-logbook-where-on-a-page", "help-logbook-where-on-one-of-its-children"]);
    expect(doc.items["help-logbook-logging-page-moves"]).toMatchObject({ text: "`logging: moves` log every move into one of its children", parent: "help-logbook-where-on-a-page" });
    expect(doc.items["help-logbook-logging-state-nil"].text).toBe("`logging: nil` skip moves into this one");
    expect(isReadOnly("help-logbook-logging-page-moves", "title")).toBe(true);
  });

  it("lists Clients with the setting that lets one manage the others", () => {
    const doc = withHelp();
    expect(doc.items["help-clients"]).toMatchObject({ text: "Clients", parent: HELP });
    const under = (id: ItemId): string[] => [doc.items[id].text, ...doc.items[id].children.flatMap(under)];
    expect(under("help-clients")).toContain("`manages: yes` the client may add, change and revoke clients");
  });

  it("explains siblings under Siblings of a page", () => {
    const doc = withHelp();
    expect(doc.items["help-navigation"].text).toBe("Siblings of a page");
    expect(doc.items["help-navigation-siblings-navigation-counter"]).toMatchObject({
      text: "`siblings: counter` a counter beside the title, as 2 / 4 between two arrows",
      parent: "help-navigation-where-on-navigation-under-settings",
    });
  });

  it("is left out of a search unless it asks for settings or for Help", () => {
    const doc = add(withHelp(), ROOT, "Read the logbook").doc;
    const matched = (query: string) => queryMatches(doc, ROOT, parseQuery(query), { showCompleted: true });
    expect(matched("logbook").map((id) => doc.items[id].text)).toEqual(["Read the logbook"]);
    expect(matched("is:setting logging")).toEqual(["help-logbook-logging-page-moves", "help-logbook-logging-state-nil"]);
    expect(matched('under:Help "logging: moves"')).toEqual(["help-logbook-logging-page-moves", "help-logbook-example-1"]);
    expect(findItems(doc, "logbook", 40).map((found) => found.text)).toEqual(["Read the logbook"]);
    expect(findItems(doc, "help/logbook", 40)[0].id).toBe("help-logbook");
    expect([...search(doc, ROOT, "logbook", { showCompleted: true }).matches].map((id) => doc.items[id].text)).toEqual(["Read the logbook"]);
    expect([...search(doc, ROOT, "is:setting nil", { showCompleted: true }).matches]).toEqual(["help-logbook-logging-state-nil"]);
  });
});

describe("Trash", () => {
  it("stands after Help, stays, and takes no items", () => {
    const doc = withHelp();
    const garden = doc.items[ROOT].children[0];
    expect(doc.items[TRASH]).toMatchObject({ text: "Trash", parent: ROOT, children: [] });
    expect(remove(doc, TRASH)).toBe(doc);
    expect(keptNotice(TRASH)).toBe("Trash stays");
    expect(keptStays([TRASH])).toBe("Trash stays");
    for (const part of ["title", "note", "completed", "properties", "children"] as const) expect(isReadOnly(TRASH, part)).toBe(true);
    expect(readOnlyNotice(TRASH)).toBe("Trash is read-only");
    expect(moveTo(doc, garden, TRASH, 0)).toBe(doc);
  });

  it("goes with Settings when that moves, and back when it was moved away", () => {
    const doc = withHelp();
    expect(withKeptParts(moveTo(doc, SETTINGS_ITEM, ROOT, 0)).items[ROOT].children.slice(0, 3)).toEqual([SETTINGS_ITEM, HELP, TRASH]);
    const root = doc.items[ROOT];
    const moved = { items: { ...doc.items, [ROOT]: { ...root, children: [TRASH, ...root.children.filter((id) => id !== TRASH)] } } };
    expect(withKeptParts(moved).items[ROOT].children).toEqual(root.children);
  });

  it("is in nothing saved or exported", () => {
    const doc = withHelp();
    expect(withoutKeptAbouts(doc).items[TRASH]).toBeUndefined();
    expect(withoutKeptAbouts(doc).items[ROOT].children).not.toContain(TRASH);
    expect(exportJson(withoutPagesMadeHere(doc))).not.toContain("Trash");
  });
});

describe("Help among the user's items", () => {
  const all = { showCompleted: true };

  it("does not answer a link by title", () => {
    const tasks = add(withHelp(), ROOT, "Todo");
    expect(resolveReference(tasks.doc, "Todo")).toBe(tasks.id);
  });

  it("is stepped over by a move, and follows Settings", () => {
    const after = add(withHelp(), ROOT, "Shed");
    const garden = after.doc.items[ROOT].children[0];
    expect(withKeptParts(moveUp(after.doc, after.id, all)).items[ROOT].children).toEqual([garden, after.id, SETTINGS_ITEM, HELP, TRASH]);
    expect(withKeptParts(moveDown(after.doc, SETTINGS_ITEM, all)).items[ROOT].children).toEqual([garden, after.id, SETTINGS_ITEM, HELP, TRASH]);
  });

  it("is read only by the alternative of a query that asks for it", () => {
    const { doc, id: games } = add(withHelp(), ROOT, "Board games");
    const matched = queryMatches(doc, ROOT, parseQuery("board OR under:Help/Logbook"), all);
    expect(matched.filter((id) => id.startsWith(`${HELP}-`) && !id.startsWith(`${HELP}-logbook`))).toEqual([]);
    expect(matched).toContain(games);
    expect(matched).toContain("help-logbook-logging-page-moves");
  });

  it("names on a setting's chip what the key does where it is written", () => {
    const bookmark = add(withHelp(), BOOKMARKS, "[[Garden]]", { key: "2" });
    expect(propertyChipsHtml(bookmark.doc, bookmark.doc.items[bookmark.id])).toContain('title="key: 2, The digit that opens this bookmark from the keyboard"');
  });
});
