import { describe, expect, it } from "vitest";
import { ROOT, appendChild, emptyDoc, setItemProperty } from "../src/model";
import { readTypedLine, typeOf, typedTitle } from "../src/nodeTypes";
import { propertyChipsHtml } from "../src/propertyChips";

function docWith(properties: Record<string, string>, text = "not x") {
  const added = appendChild(emptyDoc(), ROOT, text);
  const doc = Object.entries(properties).reduce((next, [key, value]) => setItemProperty(next, added.id, key, value), added.doc);
  return { doc, item: doc.items[added.id] };
}

function itemWith(properties: Record<string, string>, text = "not x") {
  return docWith(properties, text).item;
}

function chipKeysOf(properties: Record<string, string>): string[] {
  const { doc, item } = docWith(properties);
  return chipKeys(propertyChipsHtml(doc, item));
}

function chipKeys(html: string): string[] {
  return [...html.matchAll(/data-key="([^"]+)"/g)].map((match) => match[1]);
}

describe("node types", () => {
  it("renders an item of a type no build knows as a plain row with both chips", () => {
    const item = itemWith({ type: "unknownthing", source: "2026-11-30, payout review" });
    expect(typeOf(item)).toBeNull();
    expect(chipKeysOf(item.properties)).toEqual(["source", "type"]);
  });

  it("leaves a quote's type and source out of its chips, and keeps its other properties", () => {
    const item = itemWith({ type: "quote", source: "2026-11-30, payout review", effort: "15m" });
    expect(typeOf(item)?.name).toBe("quote");
    expect(chipKeysOf(item.properties)).toEqual(["effort"]);
  });

  it("reads a line that names a file item, and leaves a link to a file on disk as words", () => {
    expect(readTypedLine("[shot.png](file:ab12~cd-34)")).toEqual({ text: "shot.png", properties: { type: "file" }, fileFrom: { item: "ab12~cd-34" } });
    expect(readTypedLine("[notes](file:///home/me/notes.txt)")).toBeNull();
    expect(readTypedLine("[notes](file:notes.txt)")).toBeNull();
  });

  it("reads a quote line, its source after the last dash", () => {
    expect(readTypedLine("> not x — 2026-11-30, payout review")).toEqual({ text: "not x", properties: { type: "quote", source: "2026-11-30, payout review" } });
    expect(readTypedLine("> a — b — c")).toEqual({ text: "a — b", properties: { type: "quote", source: "c" } });
    expect(readTypedLine("> no source here")).toEqual({ text: "no source here", properties: { type: "quote" } });
    expect(readTypedLine(">no space")).toBeNull();
    expect(readTypedLine("plain — title")).toBeNull();
  });

  it("reads back what it writes: dashes inside the words or the source, a title that starts with >, an empty quote", () => {
    const cases = [
      itemWith({ type: "quote" }, "slow — but correct"),
      itemWith({ type: "quote", source: "review — round 2" }, "a — b"),
      itemWith({}, "> 100ms is too slow"),
      itemWith({}, "\\> kept"),
      itemWith({ type: "quote" }, ""),
    ];
    for (const item of cases) {
      const line = typedTitle(item.text, item);
      const read = readTypedLine(line.trim());
      expect(read?.text ?? line).toBe(item.text);
      expect({ ...read?.properties }).toEqual(item.properties);
    }
    expect(typedTitle("slow — but correct", itemWith({ type: "quote" }))).toBe("> slow \\— but correct");
    expect(typedTitle("> 100ms is too slow", itemWith({}))).toBe("\\> 100ms is too slow");
  });

  it("reads a line of two lines as no quote", () => {
    expect(readTypedLine("> words — ref\nsecond line")).toBeNull();
  });

  it("writes a quote's title in its line form, and other titles as they are", () => {
    expect(typedTitle("not x", itemWith({ type: "quote", source: "2026-11-30, payout review" }))).toBe("> not x — 2026-11-30, payout review");
    expect(typedTitle("not x", itemWith({ type: "quote" }))).toBe("> not x");
    expect(typedTitle("not x", itemWith({ type: "unknownthing", source: "s" }))).toBe("not x");
  });
});
