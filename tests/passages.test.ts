import { describe, expect, it } from "vitest";
import { passageAt, rangeOfPassage } from "../src/passages";

const selecting = (text: string, words: string, from = 0) => {
  const start = text.indexOf(words, from);
  return passageAt(text, start, start + words.length);
};

describe("the words a comment is about", () => {
  it("are the selected words when they occur once", () => {
    expect(selecting("A failed push is retried three times.", "retried three")).toBe("retried three");
  });

  it("widen by the word after when the selected words occur more than once", () => {
    const text = "one two three. Retried three times";
    expect(selecting(text, "three", text.indexOf("Retried"))).toBe("three times");
  });

  it("widen by the word before next, taking turns with the word after", () => {
    const text = "a b x c d. e b x c f";
    expect(selecting(text, "x", text.indexOf("e"))).toBe("b x c f");
  });

  it("widen by the word before alone when nothing follows", () => {
    expect(selecting("one end. two end", "end", 6)).toBe("two end");
  });

  it("keep a selection across a line break as one space, and are found there again", () => {
    const text = "first line\n\n  second line";
    expect(selecting(text, "line\n\n  second")).toBe("line second");
    expect(rangeOfPassage(text, "line second")).toEqual({ start: 6, end: 20 });
  });

  it("leave out the spaces at either end of the selection", () => {
    expect(selecting("one two three", " two ")).toBe("two");
  });

  it("are refused over 500 characters", () => {
    expect(passageAt(`${"a".repeat(501)} b`, 0, 501)).toBeNull();
    expect(passageAt(`${"a".repeat(500)} b`, 0, 500)).toBe("a".repeat(500));
  });

  it("stop widening before they pass 500 characters, even when they still occur more than once", () => {
    const section = `${"word ".repeat(150)}end.`;
    const text = `${section} ${section}`;
    const widened = passageAt(text, text.lastIndexOf("word"), text.lastIndexOf("word") + 4);
    expect(widened!.length).toBeLessThanOrEqual(500);
    expect(widened!.length).toBeGreaterThan(490);
  });

  it("are none when only space is selected", () => {
    expect(selecting("one   two", "   ")).toBeNull();
  });
});

describe("where a comment's words stand", () => {
  it("is the one place they match", () => {
    expect(rangeOfPassage("one two three", "two three")).toEqual({ start: 4, end: 13 });
  });

  it("is nowhere when they are not in the text", () => {
    expect(rangeOfPassage("one two three", "four")).toBeNull();
  });

  it("is nowhere when they match more than once", () => {
    expect(rangeOfPassage("two and two", "two")).toBeNull();
  });
});
