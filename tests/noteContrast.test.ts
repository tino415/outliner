import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const THEMES = ["light", "dark"] as const;
const BACKGROUNDS = ["--bg", "--surface", "--surface-2", "--hover", "--accent-soft"];
const READABLE_CONTRAST = 4.5;

const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");

describe.each(THEMES)("a note in the %s theme", (theme) => {
  test.each(BACKGROUNDS)("is readable on %s", (background) => {
    expect(contrast(colour("--note", theme), colour(background, theme))).toBeGreaterThanOrEqual(READABLE_CONTRAST);
  });
});

test.each([".note", ".board-column-head .note"])("%s is drawn in the note colour", (selector) => {
  expect(declarations(selector)).toContain("color: var(--note);");
});

function declarations(selector: string): string[] {
  const rules = css.split("\n}\n").map((rule) => rule.trim().split(" {\n"));
  return rules.filter(([selectors]) => selectors === selector).flatMap(([, body]) => body.split("\n").map((line) => line.trim()));
}

function colour(name: string, theme: (typeof THEMES)[number]): string {
  const declared = css.match(new RegExp(`^\\s*${name}: light-dark\\((#[0-9a-f]{6}), (#[0-9a-f]{6})\\);`, "m"));
  if (!declared) throw new Error(`src/style.css gives ${name} no light and dark colour`);
  return declared[THEMES.indexOf(theme) + 1];
}

function contrast(one: string, other: string): number {
  const [darker, lighter] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (lighter + 0.05) / (darker + 0.05);
}

function luminance(hex: string): number {
  const [red, green, blue] = [1, 3, 5].map((at) => linear(parseInt(hex.slice(at, at + 2), 16) / 255));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function linear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}
