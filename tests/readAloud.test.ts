import { describe, expect, it } from "vitest";
import { Doc, ItemId, ROOT, setFlags, setItemProperty, setNote } from "../src/model";
import { parseIndentedText } from "../src/transfer";
import { withCode } from "../src/codeNodes";
import { mirrorHere } from "../src/mirrors";
import { CODE_SKIPPED, PRIVATE_SKIPPED, TABLE_SKIPPED, chunks, englishVoice, scriptOf, speechOfMarkdown, speechOfText } from "../src/readAloud";

function outline(text: string): { doc: Doc; idOf: (title: string) => ItemId } {
  const doc = parseIndentedText(text);
  return { doc, idOf: (title) => Object.values(doc.items).find((item) => item.text === title)!.id };
}

const texts = (doc: Doc, id: ItemId, showCompleted = false) => scriptOf(doc, id, showCompleted).map((part) => ("text" in part ? part.text : part.file.name));

describe("what an item reads aloud", () => {
  it("reads the item, then everything under it top to bottom, folded children included", () => {
    const { doc, idOf } = outline("Trip\n  Book the train\n    Seats\n  Pack");
    const folded = setFlags(doc, idOf("Book the train"), { collapsed: true });
    expect(texts(folded, idOf("Trip"))).toEqual(["Trip", "Book the train", "Seats", "Pack"]);
  });

  it("skips a completed item and what is under it while completed items are hidden", () => {
    const { doc, idOf } = outline("Trip\n  Pick the dates\n    Weekend\n  Pack");
    const done = setFlags(doc, idOf("Pick the dates"), { completed: true });
    expect(texts(done, idOf("Trip"))).toEqual(["Trip", "Pack"]);
    expect(texts(done, idOf("Trip"), true)).toEqual(["Trip", "Pick the dates", "Weekend", "Pack"]);
  });

  it("reads the note after the title, leaving out property lines and announcing a fenced block", () => {
    const { doc, idOf } = outline("Trip");
    const noted = setNote(doc, idOf("Trip"), "Two seats.\n:budget: 300\n```\nls -la\n```\nBy the window.");
    expect(texts(noted, idOf("Trip"))).toEqual([`Trip\nTwo seats.\n${CODE_SKIPPED}\nBy the window.`]);
  });

  it("reads a note's list, heading and quote lines without their markers", () => {
    const { doc, idOf } = outline("Trip");
    const noted = setNote(doc, idOf("Trip"), "## Bags\n- socks\n2. boots\n> pack light");
    expect(texts(noted, idOf("Trip"))).toEqual(["Trip\nBags\nsocks\nboots\npack light"]);
  });

  it("reads a mirror as the item it mirrors, every part on the mirror's row", () => {
    const { doc, idOf } = outline("Garden\n  Tomatoes\nToday\n  Water");
    const { doc: mirrored, id } = mirrorHere(doc, idOf("Water"), idOf("Garden"));
    expect(scriptOf(mirrored, idOf("Today"), false)).toEqual([
      { item: idOf("Today"), text: "Today" },
      { item: idOf("Water"), text: "Water" },
      { item: id, text: "Garden" },
      { item: id, text: "Tomatoes" },
    ]);
  });

  it("announces a code node after its caption instead of reading its code", () => {
    const { doc, idOf } = outline("Trip\n  Packing script");
    const coded = withCode(doc, idOf("Packing script"), { language: "bash", code: "echo socks" });
    expect(texts(coded, idOf("Trip"))).toEqual(["Trip", `Packing script\n${CODE_SKIPPED}`]);
  });

  it("reads a tag without its #, a link's text and an item link as the item's title", () => {
    const { doc, idOf } = outline("Train\nAsk #travel about **seats**, see [the map](https://example.com) and [[id:TRAIN][old name]]");
    const linked = doc.items[ROOT].children[1];
    const withTarget = { ...doc, items: { ...doc.items, [linked]: { ...doc.items[linked], text: doc.items[linked].text.replace("TRAIN", idOf("Train")) } } };
    expect(texts(withTarget, linked)).toEqual(["Ask about seats, see the map and Train travel"]);
  });

  it("reads the kind of an item as a word", () => {
    const { doc, idOf } = outline("Question: night train?");
    expect(texts(doc, idOf("Question: night train?"))).toEqual(["Question: night train?"]);
  });

  it("announces a locked private item and does not go into it", () => {
    const { doc, idOf } = outline("Diary");
    const sealed = setNote(doc, idOf("Diary"), "🔒private:1:home:c2VhbGVk");
    expect(texts(sealed, idOf("Diary"))).toEqual([`Diary\n${PRIVATE_SKIPPED}`]);
  });

  it("reads a query's title and not what it finds", () => {
    const { doc, idOf } = outline("Open questions\n  Inside");
    const query = setItemProperty(setItemProperty(doc, idOf("Open questions"), "type", "query"), idOf("Open questions"), "query", "#travel");
    expect(texts(query, idOf("Open questions"))).toEqual(["Open questions"]);
  });

  it("leaves a file attachment to be loaded and reads a picture by its name", () => {
    const hash = "a".repeat(64);
    const { doc, idOf } = outline(`Trip\n  [plan.md](att:${hash})\n  ![map.png](att:${hash})`);
    expect(scriptOf(doc, idOf("Trip"), false)).toEqual([
      { item: idOf("Trip"), text: "Trip" },
      { item: idOf(`[plan.md](att:${hash})`), file: { image: false, video: false, name: "plan.md", hash } },
      { item: idOf(`![map.png](att:${hash})`), text: "map.png" },
    ]);
  });
});

describe("a file read aloud", () => {
  it("reads a markdown file a heading, paragraph or list item at a time, announcing tables and code", () => {
    const source = "# Release plan\n\nThe pin moves once CI is **green**.\n\n- Merge the PR\n  - Wait for CI\n- Run release-check\n\n| step | owner |\n| --- | --- |\n| merge | me |\n\n```\nnix build\n```\n";
    expect(speechOfMarkdown(source)).toEqual(["Release plan", "The pin moves once CI is green.", "Merge the PR", "Wait for CI", "Run release-check", TABLE_SKIPPED, CODE_SKIPPED]);
  });

  it("reads a text file a paragraph at a time", () => {
    expect(speechOfText("First line\nstill first.\n\n\nSecond.")).toEqual(["First line still first.", "Second."]);
  });
});

describe("chunks", () => {
  it("splits a long note into sentences under 200 characters", () => {
    const sentence = "This sentence is about forty characters. ";
    const long = "word ".repeat(80).trim();
    const pieces = chunks(sentence.repeat(10) + long);
    expect(pieces.slice(0, 10)).toEqual(Array(10).fill(sentence.trim()));
    expect(pieces.slice(10).join(" ")).toBe(long);
    expect(pieces.every((piece) => piece.length < 200)).toBe(true);
  });

  it("splits one word longer than 200 characters", () => {
    expect(chunks("x".repeat(450)).map((piece) => piece.length)).toEqual([199, 199, 52]);
  });
});

describe("the voice a reading picks", () => {
  const voices = (...langs: string[]) => langs.map((lang) => ({ name: `Voice ${lang}`, lang }) as SpeechSynthesisVoice);

  it("prefers US English, reading Android's en_US as en-US", () => {
    expect(englishVoice(voices("de_DE", "en_GB", "en_US"))?.lang).toBe("en_US");
  });

  it("takes any English voice when there is no US one", () => {
    expect(englishVoice(voices("fr-FR", "en-GB"))?.lang).toBe("en-GB");
  });

  it("takes the device's default voice when it speaks English", () => {
    const albert = { name: "Albert", lang: "en-US", default: false } as SpeechSynthesisVoice;
    const samantha = { name: "Samantha", lang: "en-US", default: true } as SpeechSynthesisVoice;
    expect(englishVoice([albert, samantha])).toBe(samantha);
  });

  it("finds none in a list without English", () => {
    expect(englishVoice(voices("fr-FR", "de-DE"))).toBeUndefined();
  });
});
