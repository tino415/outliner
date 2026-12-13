import { describe, expect, it } from "vitest";
import { byDate, byParent, groupingOf, parseQuery, queryMatches, queryOf } from "../src/query";
import { Doc, ROOT, setFlags, setItemProperty, setNote, titleWithTags } from "../src/model";
import { parseIndentedText } from "../src/transfer";
import { withCode } from "../src/codeNodes";

const MONDAY = "2026-10-19";

const OUTLINE = [
  "Projects",
  "  Outliner",
  "    Query views #feature",
  "    Crash on paste #bug",
  "    Agenda #feature",
  "  Garden",
  "    Fence 2026-10-15 #todo",
  "    Seeds 2026-10-21 #todo",
  "Inbox",
  "  Draft #feature",
  "  Call mum",
].join("\n");

function outline(text = OUTLINE, change: (doc: Doc, idOf: (text: string) => string) => Doc = (doc) => doc): Doc {
  const doc = parseIndentedText(text);
  return change(doc, (wanted) => Object.values(doc.items).find((item) => titleWithTags(item) === wanted)!.id);
}

function found(doc: Doc, query: string, showCompleted = true): string[] {
  return queryMatches(doc, ROOT, parseQuery(query, MONDAY), { showCompleted }).map((id) => titleWithTags(doc.items[id]));
}

describe("the query language", () => {
  it("finds tagged items anywhere, in reading order", () => {
    expect(found(outline(), "#feature")).toEqual(["Query views #feature", "Agenda #feature", "Draft #feature"]);
  });

  it("needs every word of an alternative, and any one alternative", () => {
    expect(found(outline(), "#feature query")).toEqual(["Query views #feature"]);
    expect(found(outline(), "#bug OR call")).toEqual(["Crash on paste #bug", "Call mum"]);
  });

  it("leaves out items with a word written after a minus", () => {
    expect(found(outline(), "#feature -draft -agenda")).toEqual(["Query views #feature"]);
  });

  it("keeps items below a path, given whole or by its last parts", () => {
    expect(found(outline(), 'under:"Projects/Outliner" #feature')).toEqual(["Query views #feature", "Agenda #feature"]);
    expect(found(outline(), "under:garden")).toEqual(["Fence 2026-10-15 #todo", "Seeds 2026-10-21 #todo"]);
    expect(found(outline(), "under:Projects/Garden")).toEqual(["Fence 2026-10-15 #todo", "Seeds 2026-10-21 #todo"]);
    expect(found(outline(), "under:Inbox/Outliner")).toEqual([]);
  });

  it("tells open items from done ones", () => {
    const doc = outline(OUTLINE, (doc, idOf) => setFlags(doc, idOf("Agenda #feature"), { completed: true }));
    expect(found(doc, "#feature is:open")).toEqual(["Query views #feature", "Draft #feature"]);
    expect(found(doc, "#feature is:done")).toEqual(["Agenda #feature"]);
  });

  it("filters by the date words of search", () => {
    expect(found(outline(), "is:overdue")).toEqual(["Fence 2026-10-15 #todo"]);
    expect(found(outline(), "#todo date:>=today")).toEqual(["Seeds 2026-10-21 #todo"]);
    expect(found(outline(), "date:this-week")).toEqual(["Seeds 2026-10-21 #todo"]);
  });

  it("finds items with a property set", () => {
    const doc = outline(OUTLINE, (doc, idOf) => setItemProperty(doc, idOf("Call mum"), "effort", "15m"));
    expect(found(doc, "has:effort")).toEqual(["Call mum"]);
  });

  it("finds the items of a type by is:<type>, after the date words", () => {
    const doc = outline(OUTLINE, (doc, idOf) => setItemProperty(setItemProperty(doc, idOf("Call mum"), "type", "quote"), idOf("Draft #feature"), "type", "other"));
    expect(found(doc, "is:quote")).toEqual(["Call mum"]);
    expect(found(doc, "is:other OR is:quote")).toEqual(["Draft #feature", "Call mum"]);
    expect(found(doc, "is:overdue")).toEqual(["Fence 2026-10-15 #todo"]);
  });

  it("finds code nodes, not items whose note mixes a sentence and a block", () => {
    const doc = outline(OUTLINE, (doc, idOf) => setNote(withCode(doc, idOf("Call mum"), { language: "sh", code: "call mum" }), idOf("Draft #feature"), "The draft:\n```\ntext\n```"));
    expect(found(doc, "is:code")).toEqual(["Call mum"]);
  });

  it("does not look into what the Show completed switch hides", () => {
    const doc = outline(OUTLINE, (doc, idOf) => setFlags(doc, idOf("Garden"), { completed: true }));
    expect(found(doc, "#todo", false)).toEqual([]);
    expect(found(doc, "#todo", true)).toEqual(["Fence 2026-10-15 #todo", "Seeds 2026-10-21 #todo"]);
  });

  it("matches nothing when empty", () => {
    expect(found(outline(), "  ")).toEqual([]);
    expect(found(outline(), "OR")).toEqual([]);
  });
});

describe("a query item", () => {
  it("is an item of type query, its search the query property, grouped by parent unless :group: says date", () => {
    const doc = outline("- Features\n  :type: query\n  :query: #feature\n  :group: Date\n- Unset\n  :type: Query\n- Plain");
    const item = (text: string) => Object.values(doc.items).find((each) => each.text === text)!;
    expect(queryOf(item("Features"))).toBe("#feature");
    expect(groupingOf(item("Features"))).toBe("date");
    expect(queryOf(item("Unset"))).toBe("");
    expect(queryOf(item("Plain"))).toBeNull();
    expect(groupingOf(item("Plain"))).toBe("parent");
  });

  it("is never an item with a :query: and no type", () => {
    const doc = outline("- Debug\n  :query: is:open");
    expect(queryOf(Object.values(doc.items).find((item) => item.text === "Debug")!)).toBeNull();
  });

  it("is what is:query matches, and nothing else", () => {
    const doc = outline("- Bugs\n  :type: query\n  :query: #bug\n- Debug\n  :query: is:open\n- Quote\n  :type: quote\n- Plain");
    expect(found(doc, "is:query")).toEqual(["Bugs"]);
  });

  it("does not list itself", () => {
    const doc = outline("Features #feature\nAgenda #feature");
    const view = Object.values(doc.items).find((item) => titleWithTags(item) === "Features #feature")!.id;
    expect(queryMatches(doc, ROOT, parseQuery("#feature"), { showCompleted: true }, view).map((id) => titleWithTags(doc.items[id]))).toEqual(["Agenda #feature"]);
  });

  it("groups by parent in the order the parents first appear", () => {
    const doc = outline();
    const ids = queryMatches(doc, ROOT, parseQuery("#feature OR #todo"), { showCompleted: true });
    expect(byParent(doc, ids).map(({ section, ids }) => [doc.items[section].text, ids.map((id) => titleWithTags(doc.items[id]))])).toEqual([
      ["Outliner", ["Query views #feature", "Agenda #feature"]],
      ["Garden", ["Fence 2026-10-15 #todo", "Seeds 2026-10-21 #todo"]],
      ["Inbox", ["Draft #feature"]],
    ]);
  });

  it("groups by date: overdue, each day, undated, then done items dated earlier", () => {
    const doc = outline("Old 2026-10-01\nLater 2026-10-30\nSoon 2026-10-20\nUndated\nFinished 2026-10-02", (doc, idOf) => setFlags(doc, idOf("Finished 2026-10-02"), { completed: true }));
    const ids = queryMatches(doc, ROOT, parseQuery("-nothing"), { showCompleted: true });
    expect(byDate(doc, ids, MONDAY).map(({ section, ids }) => [section.kind === "day" ? section.day : section.kind, ids.map((id) => titleWithTags(doc.items[id]))])).toEqual([
      ["overdue", ["Old 2026-10-01"]],
      ["2026-10-20", ["Soon 2026-10-20"]],
      ["2026-10-30", ["Later 2026-10-30"]],
      ["undated", ["Undated"]],
      ["past", ["Finished 2026-10-02"]],
    ]);
  });

  it("orders a day by the time written, untimed items last", () => {
    const doc = outline("Lunch 2026-10-19 12:30\nAll day 2026-10-19\nStandup 2026-10-19 9:15");
    const ids = queryMatches(doc, ROOT, parseQuery("-nothing"), { showCompleted: true });
    expect(byDate(doc, ids, MONDAY).map(({ ids }) => ids.map((id) => titleWithTags(doc.items[id])))).toEqual([["Standup 2026-10-19 9:15", "Lunch 2026-10-19 12:30", "All day 2026-10-19"]]);
  });
});
