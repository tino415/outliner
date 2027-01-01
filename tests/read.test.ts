import { describe, expect, it } from "vitest";
import { Doc, isRead, setItemProperty } from "../src/model";
import { parseIndentedText } from "../src/transfer";

const OUTLINE = parseIndentedText("Report\n  Findings\n    Contrast\n  Tasks\n    Next\nGarden");

function idOf(doc: Doc, text: string): string {
  return Object.values(doc.items).find((item) => item.text === text)!.id;
}

function outlineWith(properties: Record<string, [key: string, value: string]>): Doc {
  return Object.entries(properties).reduce((doc, [text, [key, value]]) => setItemProperty(doc, idOf(doc, text), key, value), OUTLINE);
}

function readsAs(doc: Doc, page: string): boolean {
  return isRead(doc, idOf(doc, page));
}

describe("isRead", () => {
  it("is true for a page with `view: read` and for a page under it", () => {
    const doc = outlineWith({ Report: ["view", "read"] });
    expect(readsAs(doc, "Report")).toBe(true);
    expect(readsAs(doc, "Findings")).toBe(true);
    expect(readsAs(doc, "Contrast")).toBe(true);
  });

  it("is false beside a Read page, and where no page above has a view", () => {
    const doc = outlineWith({ Report: ["view", "read"] });
    expect(readsAs(doc, "Garden")).toBe(false);
    expect(readsAs(OUTLINE, "Contrast")).toBe(false);
  });

  it("is false under a Board that lies between them", () => {
    const doc = outlineWith({ Report: ["view", "read"], Tasks: ["view", "board"] });
    expect(readsAs(doc, "Tasks")).toBe(false);
    expect(readsAs(doc, "Next")).toBe(false);
  });

  it("is false under `view: outline`", () => {
    const doc = outlineWith({ Report: ["view", "read"], Findings: ["view", "outline"] });
    expect(readsAs(doc, "Findings")).toBe(false);
    expect(readsAs(doc, "Contrast")).toBe(false);
  });

  it("is false on a page with `columns` of its own, unless its own view is Read", () => {
    const doc = outlineWith({ Report: ["view", "read"], Findings: ["columns", "hours"] });
    expect(readsAs(doc, "Findings")).toBe(false);
    expect(readsAs(setItemProperty(doc, idOf(doc, "Findings"), "view", "read"), "Findings")).toBe(true);
  });

  it("is false under a section with `columns` that lies between them", () => {
    const doc = outlineWith({ Report: ["view", "read"], Findings: ["columns", "hours"] });
    expect(readsAs(doc, "Contrast")).toBe(false);
  });

  it("is true under a section with `view: read` beside its `columns`", () => {
    const doc = outlineWith({ Findings: ["columns", "hours"] });
    expect(readsAs(setItemProperty(doc, idOf(doc, "Findings"), "view", "read"), "Contrast")).toBe(true);
  });
});
