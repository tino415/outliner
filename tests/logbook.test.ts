import { describe, expect, it } from "vitest";
import { BOOKMARKS, Doc, ItemId, ROOT, SETTINGS_ITEM, appendChild, moveTo, setItemProperty, setNote, withSettingsItems } from "../src/model";
import { parseIndentedText } from "../src/transfer";
import { noteRefusal, withMovesLogged, withNoteLogged } from "../src/logbook";

const AT = new Date("2026-12-09T14:03:00Z");
const LATER = new Date("2026-12-10T08:30:00Z");
const SEALED = `🔒private:1:personal:${"A".repeat(40)}`;

const plain = parseIndentedText("Board\n  Inbox:\n    card\n      Why\n  Next:\n  Done:\n  Checks:\n  _settings\n  Logbook:\nElsewhere");
const board = setItemProperty(plain, id(plain, "Board"), "logging", "moves");

function id(doc: Doc, text: string): ItemId {
  return Object.values(doc.items).find((item) => item.text === text)!.id;
}

function moved(doc: Doc, text: string, to: string, now = AT): Doc {
  return withMovesLogged(doc, moveTo(doc, id(doc, text), id(doc, to), 0), now);
}

function logbookOf(doc: Doc, text: string) {
  const card = doc.items[id(doc, text)];
  const logbook = doc.items[card.children[card.children.length - 1]];
  return { logbook, lines: logbook.children.map((line) => doc.items[line]) };
}

describe("the logbook", () => {
  it("an item moved between the children of a logging node gets a line", () => {
    const after = moved(board, "card", "Next:");
    const { logbook, lines } = logbookOf(after, "card");
    expect(logbook.text).toBe("Logbook:");
    expect(logbook.collapsed).toBe(true);
    expect(lines[0].text).toBe("Next:");
    expect(lines[0].properties).toEqual({ entered: "2026-12-09 14:03Z", from: `[[id:${id(board, "Inbox:")}][Inbox:]]` });
  });

  it("an added item gets a line without from", () => {
    const added = appendChild(board, id(board, "Inbox:"), "new card");
    const after = withMovesLogged(board, added.doc, AT);
    const { lines } = logbookOf(after, "new card");
    expect(lines.map((line) => line.text)).toEqual(["Inbox:"]);
    expect(lines[0].properties).toEqual({ entered: "2026-12-09 14:03Z" });
  });

  it("a second move puts its line first", () => {
    const after = moved(moved(board, "card", "Next:"), "card", "Done:", LATER);
    const { lines } = logbookOf(after, "card");
    expect(lines.map((line) => [line.text, line.properties.entered])).toEqual([
      ["Done:", "2026-12-10 08:30Z"],
      ["Next:", "2026-12-09 14:03Z"],
    ]);
    expect(after.items[id(after, "card")].children.filter((child) => after.items[child].text === "Logbook:")).toHaveLength(1);
  });

  it("a state with logging nil gets no line", () => {
    const skipping = setItemProperty(board, id(board, "Next:"), "logging", "nil");
    const after = moved(skipping, "card", "Next:");
    expect(after.items[id(after, "card")].children.map((child) => after.items[child].text)).toEqual(["Why"]);
  });

  it("a move under a node without logging returns the same outline", () => {
    const next = moveTo(plain, id(plain, "card"), id(plain, "Next:"), 0);
    expect(withMovesLogged(plain, next, AT)).toBe(next);
  });

  it("a Checks:, _settings or Logbook: child is not a state", () => {
    for (const marker of ["Checks:", "_settings", "Logbook:"]) {
      const next = moveTo(board, id(board, "card"), id(board, marker), 0);
      expect(withMovesLogged(board, next, AT)).toBe(next);
    }
  });

  it("an item moved out of the logging node gets no line", () => {
    const next = moveTo(board, id(board, "card"), id(board, "Elsewhere"), 0);
    expect(withMovesLogged(board, next, AT)).toBe(next);
  });

  it("a blank item added to a state waits for its first move", () => {
    const added = appendChild(board, id(board, "Inbox:"));
    expect(withMovesLogged(board, added.doc, AT)).toBe(added.doc);
  });

  it("a line leaves out from when the parent left is private and the card no longer is", () => {
    const withSecret = appendChild(board, id(board, "Elsewhere"), "secret plans");
    const secret = setItemProperty(withSecret.doc, withSecret.id, "private", "mine");
    const inside = moveTo(secret, id(secret, "card"), withSecret.id, 0);
    const after = moved(inside, "card", "Next:");
    expect(logbookOf(after, "card").lines[0].properties).toEqual({ entered: "2026-12-09 14:03Z" });
  });

  it("a move of a card whose Logbook is sealed writes no line", () => {
    const logged = moved(board, "card", "Next:");
    const sealed = setNote(logged, logbookOf(logged, "card").logbook.id, SEALED);
    const next = moveTo(sealed, id(sealed, "card"), id(sealed, "Done:"), 0);
    expect(withMovesLogged(sealed, next, LATER)).toBe(next);
  });

  it("a move of a card whose private Logbook is open here writes its line inside it", () => {
    const logged = moved(board, "card", "Next:");
    const logbook = logbookOf(logged, "card").logbook.id;
    const open = setItemProperty(logged, logbook, "private", "personal");
    const { lines } = logbookOf(moved(open, "card", "Done:", LATER), "card");
    expect(lines[0].text).toBe("Done:");
    expect(lines[0].id.startsWith(`${logbook}~`)).toBe(true);
  });
});

describe("a note logged on an item", () => {
  const NOTED = new Date("2026-12-25T14:03:20Z");
  const EARLIER = parseIndentedText("card\n  Logbook:\n    Next:\n  Why\n  Logbook:\n    Old");

  it("goes into a new Logbook, last and folded, as a line with the time", () => {
    const { doc, line } = withNoteLogged(board, id(board, "card"), "  Waiting for finance ", NOTED);
    const { logbook, lines } = logbookOf(doc, "card");
    expect(logbook).toMatchObject({ text: "Logbook:", collapsed: true });
    expect(lines.map(({ id, text, properties }) => ({ id, text, properties }))).toEqual([{ id: line, text: "Waiting for finance", properties: { noted: "2026-12-25 14:03Z" } }]);
  });

  it("goes above the line of an earlier move", () => {
    const after = moved(board, "card", "Next:");
    const { lines } = logbookOf(withNoteLogged(after, id(after, "card"), "Waiting for finance", NOTED).doc, "card");
    expect(lines.map((line) => [line.text, Object.keys(line.properties)])).toEqual([
      ["Waiting for finance", ["noted"]],
      ["Next:", ["entered", "from"]],
    ]);
  });

  it("goes into the first of two Logbooks", () => {
    const { doc } = withNoteLogged(EARLIER, id(EARLIER, "card"), "New", NOTED);
    const texts = doc.items[id(doc, "card")].children.map((child) => doc.items[child].children.map((line) => doc.items[line].text));
    expect(texts).toEqual([["New", "Next:"], [], ["Old"]]);
  });

  it("changes nothing for blank text, a sealed item, a Logbook and a line in one", () => {
    const sealed = setNote(EARLIER, id(EARLIER, "Why"), SEALED);
    expect(withNoteLogged(EARLIER, id(EARLIER, "card"), "  ", NOTED)).toEqual({ doc: EARLIER, line: null });
    expect(withNoteLogged(EARLIER, id(EARLIER, "Logbook:"), "New", NOTED)).toEqual({ doc: EARLIER, line: null });
    expect(withNoteLogged(EARLIER, id(EARLIER, "Next:"), "New", NOTED)).toEqual({ doc: EARLIER, line: null });
    const refused = withNoteLogged(sealed, id(sealed, "Why"), "New", NOTED);
    expect(refused.doc).toBe(sealed);
    expect(refused.line).toBeNull();
  });

  it("is refused by Home, Settings and its rows, a Logbook and its lines and a mirror of a deleted item", () => {
    const settled = withSettingsItems(EARLIER);
    const mirrors = setItemProperty(setItemProperty(settled, id(settled, "Why"), "mirror", "gone"), id(settled, "Old"), "mirror", "gone");
    expect(noteRefusal(settled, ROOT)).toBe("Home takes no note");
    expect(noteRefusal(settled, SETTINGS_ITEM)).toBe("Settings and its rows take no note");
    expect(noteRefusal(settled, BOOKMARKS)).toBe("Settings and its rows take no note");
    expect(noteRefusal(settled, id(settled, "Logbook:"))).toBe("A Logbook and its lines take no note");
    expect(noteRefusal(settled, id(settled, "Next:"))).toBe("A Logbook and its lines take no note");
    expect(noteRefusal(mirrors, id(mirrors, "Why"))).toBe("A mirror of a deleted item takes no note");
    expect(noteRefusal(settled, id(settled, "card"))).toBeNull();
  });

  it("changes nothing when the item's Logbook is sealed", () => {
    const sealed = setNote(EARLIER, id(EARLIER, "Logbook:"), SEALED);
    expect(withNoteLogged(sealed, id(sealed, "card"), "New", NOTED)).toEqual({ doc: sealed, line: null });
  });

  it("is refused by Checks:, _settings and the rows under them, whose children are read as entries", () => {
    const setUp = parseIndentedText("Board\n  Checks:\n    effort: integer\n  _settings\n    Insert");
    for (const text of ["Checks:", "effort: integer", "_settings", "Insert"]) {
      expect(noteRefusal(setUp, id(setUp, text))).toBe("Checks:, _settings and their rows take no note");
    }
    expect(noteRefusal(setUp, id(setUp, "Board"))).toBeNull();
  });

  it("is taken by a mirror whose item is there", () => {
    const mirror = setItemProperty(EARLIER, id(EARLIER, "Why"), "mirror", id(EARLIER, "card"));
    expect(noteRefusal(mirror, id(mirror, "Why"))).toBeNull();
  });
});
