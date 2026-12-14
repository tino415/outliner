import { describe, expect, it } from "vitest";
import { Doc, ItemId, ROOT, appendChild, emptyDoc, liftNoteProperties, liftTags, privateKeyOf, setItemProperty, setNote } from "../src/model";
import { codeFromFence, codeNodeOf, fencedCode, languagesIn, liftFencedNotes, lineCountLabel, moveCodeBlocksToChildren, withCode, withLanguage, withoutCodeType } from "../src/codeNodes";
import { liftWhatChanged } from "../src/migrations";
import { backlinks } from "../src/references";

function itemWithNote(note: string): { doc: Doc; id: ItemId } {
  const added = appendChild(emptyDoc(), ROOT, "snippet");
  return { doc: setNote(added.doc, added.id, note), id: added.id };
}

function codeItem(language: string, code: string): { doc: Doc; id: ItemId } {
  const added = appendChild(emptyDoc(), ROOT, "snippet");
  return { doc: withCode(added.doc, added.id, { language, code }), id: added.id };
}

describe("a code node", () => {
  it("is an item of type code whose note is its code and whose language is a property", () => {
    const { doc, id } = codeItem("js", "const a = 1;\nconst b = 2;");
    expect(doc.items[id].note).toBe("const a = 1;\nconst b = 2;");
    expect(doc.items[id].properties).toEqual({ type: "code", language: "js" });
    expect(codeNodeOf(doc.items[id])).toEqual({ language: "js", code: "const a = 1;\nconst b = 2;" });
  });

  it("is not an item whose note is a fenced block with no type, a sealed note or a mirror", () => {
    const fenced = itemWithNote("```js\na()\n```");
    expect(codeNodeOf(fenced.doc.items[fenced.id])).toBeNull();
    const sealed = itemWithNote("🔒private:1:home:c2VhbGVk");
    expect(codeNodeOf(setItemProperty(sealed.doc, sealed.id, "type", "code").items[sealed.id])).toBeNull();
    const { doc, id } = codeItem("js", "a()");
    expect(codeNodeOf(setItemProperty(doc, id, "mirror", "elsewhere").items[id])).toBeNull();
  });

  it("keeps the lines #include <x>, :key: value and [[link]] when tags, properties and changes are lifted", () => {
    const code = "#include <x>\n:key: value\n[[target]]";
    const { doc, id } = codeItem("c", code);
    const target = appendChild(doc, ROOT, "target");
    const lifted = liftWhatChanged(emptyDoc(), liftNoteProperties(liftTags(target.doc, [id]), [id]));
    expect(lifted.items[id].note).toBe(code);
    expect(lifted.items[id].properties).toEqual({ type: "code", language: "c" });
    expect(backlinks(lifted, target.id)).toEqual([]);
  });

  it("takes a language, and text or an empty name leaves it with none", () => {
    const { doc, id } = codeItem("", "x");
    expect(withLanguage(doc, id, "nix").items[id].properties).toEqual({ type: "code", language: "nix" });
    expect(withLanguage(withLanguage(doc, id, "js"), id, "text").items[id].properties).toEqual({ type: "code" });
    expect(withLanguage(withLanguage(doc, id, "js"), id, "").items[id].properties).toEqual({ type: "code" });
  });

  it("turns back into an ordinary item whose note is the code, unfenced", () => {
    const { doc, id } = codeItem("sh", "npm test");
    const plain = withoutCodeType(doc, id).items[id];
    expect(plain.note).toBe("npm test");
    expect(plain.properties).toEqual({});
  });

  it("counts no lines in empty code", () => {
    expect(lineCountLabel({ language: "js", code: "" })).toBe("js · 0 lines");
    expect(lineCountLabel({ language: "js", code: "a" })).toBe("js · 1 line");
  });
});

describe("the fenced form", () => {
  it("writes the code between fences with the language after the opening one", () => {
    expect(fencedCode({ language: "sh", code: "npm run build\nnpm test" })).toBe("```sh\nnpm run build\nnpm test\n```");
    expect(fencedCode({ language: "", code: "" })).toBe("```\n```");
  });

  it("writes code holding a line of backticks with a fence one backtick longer, and reads it back the same", () => {
    const node = { language: "md", code: "Example:\n```js\nx()\n```" };
    expect(fencedCode(node)).toBe("````md\nExample:\n```js\nx()\n```\n````");
    expect(codeFromFence(fencedCode(node))).toEqual(node);
  });

  it("reads one closed block, its language, and none for a bare fence or text", () => {
    expect(codeFromFence("```js\na\n```")).toEqual({ language: "js", code: "a" });
    expect(codeFromFence("```\na\n```")).toEqual({ language: "", code: "a" });
    expect(codeFromFence("```text\na\n```")).toEqual({ language: "", code: "a" });
  });

  it("reads no sentence before the block, an unclosed fence or two blocks", () => {
    expect(codeFromFence("What it prints:\n```\nok\n```")).toBeNull();
    expect(codeFromFence("```sh\nnpm test")).toBeNull();
    expect(codeFromFence("```js\na()\n```\n```js\nb()\n```")).toBeNull();
  });
});

describe("a note written as one closed block", () => {
  it("becomes a code node where tags and properties are lifted", () => {
    const { doc, id } = itemWithNote("```js\na()\n```");
    const lifted = liftFencedNotes(doc, [id]);
    expect(lifted.items[id].note).toBe("a()");
    expect(lifted.items[id].properties).toEqual({ type: "code", language: "js" });
  });

  it("becomes one once a property line above the block is lifted", () => {
    const { doc, id } = itemWithNote(":plugin: hello\n```js\na()\n```");
    const lifted = liftWhatChanged(emptyDoc(), doc);
    expect(lifted.items[id].note).toBe("a()");
    expect(lifted.items[id].properties).toEqual({ plugin: "hello", type: "code", language: "js" });
  });

  it("stays a note on an item of another type, a mirror or with a sealed note", () => {
    const { doc, id } = itemWithNote("```js\na()\n```");
    const quote = setItemProperty(doc, id, "type", "quote");
    expect(liftFencedNotes(quote, [id])).toBe(quote);
    const mirror = setItemProperty(doc, id, "mirror", "elsewhere");
    expect(liftFencedNotes(mirror, [id])).toBe(mirror);
  });
});

describe("a code node's code", () => {
  it("names no private key in a :private: line", () => {
    const { doc, id } = codeItem("org", ":PROPERTIES:\n:private: work\n:END:");
    expect(privateKeyOf(doc.items[id])).toBeNull();
  });

  it("is not cut into children at its ``` lines", () => {
    const { doc, id } = codeItem("md", "Intro\n```sh\nls\n```");
    expect(moveCodeBlocksToChildren(doc, id)).toBe(doc);
  });
});

describe("moving a note's code blocks to children", () => {
  it("closes a block of four backticks only on a line of at least four", () => {
    const { doc, id } = itemWithNote("Intro\n````md\n```js\nx\n```\n````");
    const moved = moveCodeBlocksToChildren(doc, id);
    const [child] = moved.items[id].children.map((each) => moved.items[each]);
    expect([moved.items[id].note, child.note, child.properties]).toEqual(["Intro", "```js\nx\n```", { type: "code", language: "md" }]);
  });

  it("moves every block in order into untitled code children and keeps the other lines", () => {
    const { doc, id } = itemWithNote("What the CLI prints.\n```\nrefused\n```\nAnd the fix:\n```sh\nnpm test");
    const moved = moveCodeBlocksToChildren(doc, id);
    const children = moved.items[id].children.map((child) => moved.items[child]);
    expect(moved.items[id].note).toBe("What the CLI prints.\nAnd the fix:");
    expect(children.map((child) => [child.text, child.note, child.properties])).toEqual([
      ["", "refused", { type: "code" }],
      ["", "npm test", { type: "code", language: "sh" }],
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
    for (const language of ["sh", "js", "sh", ""]) {
      const added = appendChild(doc, ROOT, "");
      doc = withCode(added.doc, added.id, { language, code: "x" });
    }
    const fenced = appendChild(doc, ROOT, "");
    doc = setNote(fenced.doc, fenced.id, "intro\n```nix\ne\n```");
    expect(languagesIn(doc)).toEqual(["sh", "js"]);
  });
});
