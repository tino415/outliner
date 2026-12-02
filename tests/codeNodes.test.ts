import { describe, expect, it } from "vitest";
import { Doc, ItemId, ROOT, appendChild, emptyDoc, liftNoteProperties, liftTags, setItemProperty, setNote } from "../src/model";
import { codeNodeOf, languagesIn, lineCountLabel, moveCodeBlocksToChildren, noteOfCode, withLanguage } from "../src/codeNodes";

function itemWithNote(note: string): { doc: Doc; id: ItemId } {
  const added = appendChild(emptyDoc(), ROOT, "snippet");
  return { doc: setNote(added.doc, added.id, note), id: added.id };
}

function codeNodeOfNote(note: string) {
  const { doc, id } = itemWithNote(note);
  return codeNodeOf(doc.items[id]);
}

describe("a code node", () => {
  it("is an item whose note is one closed block", () => {
    expect(codeNodeOfNote("```js\nconst a = 1;\nconst b = 2;\n```")).toEqual({ openingLine: "```js", language: "js", code: "const a = 1;\nconst b = 2;" });
    expect(codeNodeOfNote("```\n```")).toEqual({ openingLine: "```", language: "", code: "" });
  });

  it("is not a sentence before the block, an unclosed fence, two blocks, a sealed note or a mirror", () => {
    expect(codeNodeOfNote("What it prints:\n```\nok\n```")).toBeNull();
    expect(codeNodeOfNote("```sh\nnpm test")).toBeNull();
    expect(codeNodeOfNote("```js\na()\n```\n```js\nb()\n```")).toBeNull();
    expect(codeNodeOfNote("🔒private:1:home:c2VhbGVk")).toBeNull();
    const { doc, id } = itemWithNote("```js\na()\n```");
    expect(codeNodeOf(setItemProperty(doc, id, "mirror", "elsewhere").items[id])).toBeNull();
  });

  it("keeps the lines #include <stdio.h> and :key: value when tags and properties are lifted", () => {
    const note = "```c\n#include <stdio.h>\n:key: value\n```";
    const { doc, id } = itemWithNote(note);
    const lifted = liftNoteProperties(liftTags(doc, [id]), [id]);
    expect(lifted.items[id].note).toBe(note);
    expect(lifted.items[id].properties).toEqual({});
  });

  it("writes its code back between the fences it was stored with", () => {
    expect(noteOfCode("```sh", "npm run build\nnpm test")).toBe("```sh\nnpm run build\nnpm test\n```");
    expect(noteOfCode("```", "")).toBe("```\n```");
  });

  it("takes a language, and text or an empty name writes a bare fence", () => {
    expect(withLanguage("```\nx\n```", "nix")).toBe("```nix\nx\n```");
    expect(withLanguage("```js\nx\n```", "text")).toBe("```\nx\n```");
    expect(withLanguage("```js\nx\n```", "")).toBe("```\nx\n```");
  });

  it("keeps the indentation and the rest of the opening line when it takes a language", () => {
    expect(withLanguage("  ```js title=demo\n  x\n  ```", "ts")).toBe("  ```ts title=demo\n  x\n  ```");
    expect(withLanguage("  ```js title=demo\n  x\n  ```", "text")).toBe("  ```\n  x\n  ```");
  });

  it("counts no lines in empty code", () => {
    expect(lineCountLabel(codeNodeOfNote("```js\n```")!)).toBe("js · 0 lines");
    expect(lineCountLabel(codeNodeOfNote("```js\na\n```")!)).toBe("js · 1 line");
  });
});

describe("moving a note's code blocks to children", () => {
  it("moves every block in order into untitled code children and keeps the other lines", () => {
    const { doc, id } = itemWithNote("What the CLI prints.\n```\nrefused\n```\nAnd the fix:\n```sh\nnpm test");
    const moved = moveCodeBlocksToChildren(doc, id);
    const children = moved.items[id].children.map((child) => moved.items[child]);
    expect(moved.items[id].note).toBe("What the CLI prints.\nAnd the fix:");
    expect(children.map((child) => [child.text, child.note])).toEqual([
      ["", "```\nrefused\n```"],
      ["", "```sh\nnpm test\n```"],
    ]);
  });

  it("places the children as new children are, on top when the item says so", () => {
    const { doc, id } = itemWithNote("```js\nx()\n```");
    const withChild = appendChild(setItemProperty(doc, id, "new", "top"), id, "older").doc;
    const moved = moveCodeBlocksToChildren(withChild, id);
    expect(moved.items[id].children.map((child) => moved.items[child].text)).toEqual(["", "older"]);
  });
});

describe("languagesIn", () => {
  it("lists the languages of code nodes, the most used first", () => {
    let doc = emptyDoc();
    for (const note of ["```sh\na\n```", "```js\nb\n```", "```sh\nc\n```", "```\nd\n```", "intro\n```nix\ne\n```"]) {
      const added = appendChild(doc, ROOT, "");
      doc = setNote(added.doc, added.id, note);
    }
    expect(languagesIn(doc)).toEqual(["sh", "js"]);
  });
});
