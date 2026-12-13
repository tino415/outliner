import { describe, expect, it } from "vitest";
import { columnsWindow, fittedWidths } from "../src/columnFit";
import type { Cell } from "../src/properties";

const tenPerCharacter = { name: (key: string) => key.length * 6, value: (text: string) => text.length * 10 };

function cellsOf(...rows: Record<string, string>[]): Map<string, Map<string, Cell>> {
  return new Map(rows.map((row, index) => [`item${index}`, new Map(Object.entries(row).map(([key, text]) => [key, { text, rolled: false }]))]));
}

describe("fittedWidths", () => {
  it("makes a column as wide as its longest value plus 8 px", () => {
    expect(fittedWidths([{ key: "kcal" }], cellsOf({ kcal: "338" }, { kcal: "1718" }), tenPerCharacter)).toEqual([48]);
  });

  it("lets a name longer than every value set the width", () => {
    expect(fittedWidths([{ key: "protein" }], cellsOf({ protein: "122" }), tenPerCharacter)).toEqual([50]);
  });

  it("makes a column with no value as wide as its name", () => {
    expect(fittedWidths([{ key: "fat" }], cellsOf({}, {}), tenPerCharacter)).toEqual([26]);
  });

  it("measures values with every digit as 0, since cells use tabular numbers", () => {
    const measured: string[] = [];
    fittedWidths([{ key: "kcal" }], cellsOf({ kcal: "1718 kcal" }), { ...tenPerCharacter, value: (text) => (measured.push(text), 0) });
    expect(measured).toEqual(["0000 kcal"]);
  });
});

describe("columnsWindow", () => {
  it("gives four food columns half of a 360 px phone's page and scrolls the rest", () => {
    expect(columnsWindow([49, 47, 44, 44], 332, null, 89)).toEqual({ needed: 200, window: 166, range: 34 });
  });

  it("fits four food columns in half of a 412 px phone's page without scrolling", () => {
    expect(columnsWindow([49, 47, 40, 29], 384, null, 89)).toEqual({ needed: 181, window: 181, range: 0 });
  });

  it("takes the width the grip left", () => {
    expect(columnsWindow([49, 47, 44, 44], 332, 96, 89).window).toBe(96);
  });

  it("keeps the room a typed number needs when the grip leaves less", () => {
    expect(columnsWindow([49, 47, 44, 44], 332, 20, 89).window).toBe(89);
  });

  it("gives eight columns no more than three quarters of the page", () => {
    expect(columnsWindow([39, 47, 40, 29, 35, 40, 30, 40], 332, 500, 89)).toEqual({ needed: 324, window: 249, range: 75 });
  });
});
