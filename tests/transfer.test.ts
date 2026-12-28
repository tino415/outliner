import { describe, expect, it } from "vitest";
import { emptyDoc, ROOT, setFlags } from "../src/model";
import { exportJson, exportMarkdown, exportOpml, graft, importText, noteListsToChildren, parseIndentedText, subtreesAsText } from "../src/transfer";
import { SCHEMA } from "../src/migrations";
import { renderInline, renderItemText, renderNote, tagsWritten } from "../src/inline";

describe("export", () => {
  const doc = (() => {
    const base = parseIndentedText("Plan & <do>\n  step \"one\"\ndone");
    const done = Object.values(base.items).find((item) => item.text === "done")!.id;
    return setFlags(base, done, { completed: true, note: "with a note" });
  })();

  it("writes nested markdown with notes and completed items struck", () => {
    expect(exportMarkdown(doc, ROOT)).toBe('- Plan & <do>\n  - step "one"\n- ~~done~~\n  with a note\n');
  });

  it("writes OPML with escaped attributes", () => {
    const opml = exportOpml(doc, ROOT);
    expect(opml).toContain('<outline text="Plan &#38; &#60;do&#62;">');
    expect(opml).toContain('<outline text="step &#34;one&#34;"/>');
    expect(opml).toContain('_note="with a note" _complete="true"');
  });
});

describe("links in exports", () => {
  const doc = (() => {
    const base = parseIndentedText("Garden\nSee [[id:GARDEN][the garden]] and [[Garden]]");
    const [garden, see] = base.items[ROOT].children;
    const linked = setFlags(base, see, { note: "also [[id:missing][gone]]\n```\n[[id:kept][raw]]\n```" });
    return { ...linked, items: { ...linked.items, [see]: { ...linked.items[see], text: linked.items[see].text.replace("GARDEN", garden) } } };
  })();

  it("writes each link as its label in Markdown, and leaves code blocks alone", () => {
    expect(exportMarkdown(doc, ROOT)).toBe("- Garden\n- See the garden and Garden\n  also gone\n  ```\n  [[id:kept][raw]]\n  ```\n");
  });

  it("writes each link as its label in OPML", () => {
    const opml = exportOpml(doc, ROOT);
    expect(opml).toContain('text="See the garden and Garden"');
    expect(opml).toContain('_note="also gone&#10;```&#10;[[id:kept][raw]]&#10;```"');
  });

  it("keeps links raw when copying items, so pasting them back keeps the link", () => {
    expect(subtreesAsText(doc, doc.items[ROOT].children)).toContain("[[id:");
  });
});

describe("properties in exports", () => {
  it("writes them as :key: value lines above the note and reads them back as properties", () => {
    const base = parseIndentedText("- Lunch\n  :kcal: 600 kcal\n  soup and bread");
    const lunch = base.items[ROOT].children[0];
    expect(base.items[lunch]).toMatchObject({ note: "soup and bread", properties: { kcal: "600 kcal" } });
    const written = exportMarkdown(base, ROOT);
    expect(written).toBe("- Lunch\n  :kcal: 600 kcal\n  soup and bread\n");
    const again = parseIndentedText(written);
    expect(again.items[again.items[ROOT].children[0]]).toMatchObject({ note: "soup and bread", properties: { kcal: "600 kcal" } });
    expect(exportOpml(base, ROOT)).toContain('_note=":kcal: 600 kcal&#10;soup and bread"');
  });

  it("writes a quote as > words — source and reads it back, while OPML keeps the raw properties", () => {
    const base = parseIndentedText("- > not x — 2026-11-30, payout review\n  :effort: 5m");
    const quote = base.items[ROOT].children[0];
    expect(base.items[quote]).toMatchObject({ text: "not x", properties: { type: "quote", source: "2026-11-30, payout review", effort: "5m" } });
    const written = exportMarkdown(base, ROOT);
    expect(written).toBe("- > not x — 2026-11-30, payout review\n  :effort: 5m\n");
    const again = parseIndentedText(written);
    expect(again.items[again.items[ROOT].children[0]]).toMatchObject({ text: "not x", properties: { type: "quote", source: "2026-11-30, payout review", effort: "5m" } });
    expect(exportOpml(base, ROOT)).toContain('text="not x" _note=":type: quote&#10;:source: 2026-11-30, payout review&#10;:effort: 5m"');
  });

  it("writes a query node as its title and property lines and reads it back as a query node", () => {
    const base = parseIndentedText("- Open bugs\n  :type: query\n  :query: #bug is:open");
    const written = exportMarkdown(base, ROOT);
    expect(written).toBe("- Open bugs\n  :type: query\n  :query: #bug is:open\n");
    const again = parseIndentedText(written);
    expect(again.items[again.items[ROOT].children[0]]).toMatchObject({ text: "Open bugs", properties: { type: "query", query: "#bug is:open" } });
  });
});

describe("round trips", () => {
  it("keeps line breaks in OPML notes", () => {
    const base = parseIndentedText("item");
    const doc = setFlags(base, base.items[ROOT].children[0], { note: "line1\nline2" });
    expect(exportOpml(doc, ROOT)).toContain('_note="line1&#10;line2"');
  });

  it("copies notes and completed state so that a paste restores them", () => {
    let doc = parseIndentedText("a\n  b\nc");
    const [a, c] = doc.items[ROOT].children;
    const b = doc.items[a].children[0];
    doc = setFlags(doc, a, { note: "note of a\nsecond line" });
    doc = setFlags(doc, b, { completed: true });
    const pasted = parseIndentedText(subtreesAsText(doc, [a, c]));
    const [pa, pc] = pasted.items[ROOT].children;
    expect(pasted.items[pa].text).toBe("a");
    expect(pasted.items[pa].note).toBe("note of a\nsecond line");
    expect(pasted.items[pasted.items[pa].children[0]].completed).toBe(true);
    expect(pasted.items[pasted.items[pa].children[0]].text).toBe("b");
    expect(pasted.items[pc].text).toBe("c");
  });
});

describe("empty lines in a note", () => {
  const script = "- Page\n  - Script\n    ```py\n    if ready:\n\n        run()\n    ```";
  it("inside code are read by a paste and written by a copy and by Markdown export", () => {
    const doc = parseIndentedText(script);
    const id = doc.items[doc.items[ROOT].children[0]].children[0];
    expect(doc.items[id].note).toBe("if ready:\n\n    run()");
    expect(subtreesAsText(doc, doc.items[ROOT].children)).toBe(script);
    expect(exportMarkdown(doc, ROOT)).toBe(`${script}\n`);
  });
  it("padded with spaces, as the terminal view prints them, are read as empty", () => {
    const doc = parseIndentedText("- Script\n  ```sh\n  set -e\n  \n  echo done\n  ```");
    expect(doc.items[doc.items[ROOT].children[0]].note).toBe("set -e\n\necho done");
  });
  it("between two paragraphs survive a copy and a paste", () => {
    const text = "- Plan\n  first\n\n  second";
    const doc = parseIndentedText(text);
    expect(doc.items[doc.items[ROOT].children[0]].note).toBe("first\n\nsecond");
    expect(subtreesAsText(doc, doc.items[ROOT].children)).toBe(text);
  });
  it("before the first line or after the last line of a note are not written, as a paste would drop them", () => {
    const doc = parseIndentedText("- Plan");
    doc.items[doc.items[ROOT].children[0]].note = "\nfirst\n\nsecond\n";
    expect(subtreesAsText(doc, doc.items[ROOT].children)).toBe("- Plan\n  first\n\n  second");
  });
  it("between two items, after a note and after an unclosed fence add nothing", () => {
    const doc = parseIndentedText("- a\n  note\n\n- b\n  ```\n  open\n\n- c");
    const [a, b] = doc.items[ROOT].children.map((id) => doc.items[id]);
    expect([a.note, b.note]).toEqual(["note", "```\nopen"]);
  });
});

describe("graft", () => {
  it("copies items with fresh ids at the given position", () => {
    const target = parseIndentedText("first\nlast");
    const incoming = parseIndentedText("a\n  b");
    const result = graft(target, incoming, ROOT, 1);
    const texts = target.items[ROOT].children.length + 1;
    expect(result.doc.items[ROOT].children).toHaveLength(texts);
    expect(result.doc.items[result.ids[0]].text).toBe("a");
    expect(result.doc.items[ROOT].children[1]).toBe(result.ids[0]);
    expect(result.doc.items[result.doc.items[result.ids[0]].children[0]].text).toBe("b");
    expect(result.ids[0]).not.toBe(Object.values(incoming.items).find((item) => item.text === "a")!.id);
  });
});

describe("parseIndentedText", () => {
  it("understands markdown bullets and indentation", () => {
    const doc = parseIndentedText("- a\n  - b\n    * c\n- d");
    const a = doc.items[doc.items[ROOT].children[0]];
    expect(a.text).toBe("a");
    expect(doc.items[a.children[0]].text).toBe("b");
    expect(doc.items[doc.items[a.children[0]].children[0]].text).toBe("c");
    expect(doc.items[doc.items[ROOT].children[1]].text).toBe("d");
  });

  it("reads back a code node written as Markdown, its code holding a line of backticks", () => {
    const doc = parseIndentedText("- Readme\n  ````md\n  Example:\n  ```js\n  ````");
    const id = doc.items[ROOT].children[0];
    expect([doc.items[id].note, doc.items[id].properties]).toEqual(["Example:\n```js", { type: "code", language: "md" }]);
    expect(exportMarkdown(doc, ROOT)).toBe("- Readme\n  ````md\n  Example:\n  ```js\n  ````\n");
  });

  it("reads a note of one code fence as a code node, keeping lines that look like items", () => {
    const doc = parseIndentedText("- Recipe\n  ```\n  - not an item\n    nested\n  ```\n- Next");
    const [recipe, next] = doc.items[ROOT].children.map((id) => doc.items[id]);
    expect(recipe.note).toBe("- not an item\n  nested");
    expect(recipe.properties).toEqual({ type: "code" });
    expect(recipe.children).toEqual([]);
    expect(next.text).toBe("Next");
  });
});

describe("renderInline", () => {
  const textOf = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#(\d+);/g, (_, code) => String.fromCharCode(code));

  it.each([
    "plain **bold** and *it* with `code`",
    "see [docs](https://example.com/a) and https://x.org/path.",
    "#tag at start, mid#nottag, and #two-words",
    "<script>alert('x')</script> & friends",
    "2 * 3 * 4 is not italic",
    "due 2026-10-14, call at 2026-10-15 9:00, not 2026-13-01 or v2026-10-14",
  ])("keeps the raw text as the text content: %s", (text) => {
    expect(textOf(renderInline(text))).toBe(text);
  });

  it.each(["Question: is it **done**?", "Needs you:", "Mon 9:30 standup", "plain"])("keeps an item's raw text with its kind: %s", (text) => {
    expect(textOf(renderItemText(text))).toBe(text);
  });

  it("shows the kind as a badge", () => {
    expect(renderItemText("Needs you: review")).toContain('<span class="kind" data-kind="Needs you">Needs you<span class="md">:</span></span>');
  });

  it("recognises formatting", () => {
    const html = renderInline("**b** *i* `c` #t https://a.b");
    expect(html).toContain("<strong>");
    expect(html).toContain("<em>");
    expect(html).toContain("<code>");
    expect(html).toContain('data-tag="#t"');
    expect(html).toContain('href="https://a.b"');
  });

  it("keeps a note's raw text while showing properties as key and value", () => {
    const note = "Bought at the *market*\n:calories:  350 kcal\n  :effort: 1h";
    const html = renderNote(note);
    expect(textOf(html)).toBe(note);
    expect(html).toContain('<span class="prop-key">calories</span>');
    expect(html).toContain("<em>");
  });

  it.each([
    "```\nlet x = 1 * 2 * 3;\n```",
    "before\n```js\n  if (a) {\n    #notatag\n  }\n```\nafter",
    "```\n```",
    "```",
    "```\nunclosed\n",
    "a\n```\n\n```\n",
  ])("keeps the raw text of code blocks: %j", (note) => {
    const html = renderNote(note);
    expect(textOf(html)).toBe(note);
    expect(html).toContain('<span class="code-block"');
    expect(html).not.toContain("<em>");
    expect(html).not.toContain('class="tag"');
  });

  it("names the language of a code block", () => {
    expect(renderNote("```elixir\nIO.puts 1\n```")).toContain('data-language="elixir"');
  });

  it.each(["nix run .#outline-sync-server", "fixes #123", "mid#nottag", "\\#plain", "`#code`"])("reads no tag in %j", (text) => {
    expect(renderInline(text)).not.toContain('class="tag"');
    expect(textOf(renderInline(text))).toBe(text);
  });

  it("reads a tag at the start, after a space and after a bracket", () => {
    const html = renderInline("#first then #second (#third) [#fourth] #v2");
    for (const tag of ["#first", "#second", "#third", "#fourth", "#v2"]) expect(html).toContain(`data-tag="${tag}"`);
  });

  it("hides the backslash of \\# outside editing, as other markers", () => {
    expect(renderInline("\\#plain")).toContain('<span class="md">\\</span>#plain');
  });

  it("collects the same tags it shows", () => {
    expect(tagsWritten("#a b.#c #123 \\#d (#e)")).toEqual(["a", "e"]);
  });

  it("does not treat multiplication as italic", () => {
    expect(renderInline("2 * 3 * 4")).not.toContain("<em>");
  });
});

describe("parsing a large outline", () => {
  it("reads 6,000 items with a property line each in linear time", () => {
    const rows = Array.from({ length: 6000 }, (_, i) => `- task ${i}\n  :effort: 10m`);
    const started = performance.now();
    const doc = parseIndentedText(rows.join("\n"));
    expect(performance.now() - started).toBeLessThan(1000);
    expect(doc.items[ROOT].children).toHaveLength(6000);
    expect(doc.items[doc.items[ROOT].children[5999]].properties).toEqual({ effort: "10m" });
  }, 60_000);
});

describe("noteListsToChildren", () => {
  const withNote = (note: string) => {
    const base = parseIndentedText("Card");
    const id = base.items[ROOT].children[0];
    return { doc: setFlags(base, id, { note }), id };
  };
  const titles = (doc: ReturnType<typeof parseIndentedText>, id: string): string[] => doc.items[id].children.map((child) => doc.items[child].text);

  it("turns list lines into children and keeps prose", () => {
    const { doc, id } = withNote("intro\n- one\n- two\noutro");
    const lifted = noteListsToChildren(doc, id);
    expect(titles(lifted, id)).toEqual(["one", "two"]);
    expect(lifted.items[id].note).toBe("intro\noutro");
  });

  it("nests indented lines", () => {
    const { doc, id } = withNote("- a\n  - b\n- c");
    const lifted = noteListsToChildren(doc, id);
    expect(titles(lifted, id)).toEqual(["a", "c"]);
    expect(titles(lifted, lifted.items[id].children[0])).toEqual(["b"]);
  });

  it("makes a heading a child with the lines under it as its children", () => {
    const { doc, id } = withNote("## Fruit\n- apple\n- pear");
    const lifted = noteListsToChildren(doc, id);
    expect(titles(lifted, id)).toEqual(["Fruit"]);
    expect(titles(lifted, lifted.items[id].children[0])).toEqual(["apple", "pear"]);
    expect(lifted.items[id].note).toBe("");
  });

  it("leaves a fenced code block alone", () => {
    const note = "```\n- not a child\n# nor this\n```";
    const { doc, id } = withNote(note);
    expect(noteListsToChildren(doc, id)).toBe(doc);
  });
});

describe("a file item as text", () => {
  const itemsOf = (doc: ReturnType<typeof importText>) => Object.values(doc.items).filter((item) => item.id !== ROOT);
  const report = (() => {
    const doc = parseIndentedText("glitch\n  glitch [1].png");
    const file = itemsOf(doc).find((item) => item.text === "glitch [1].png")!;
    return { doc: { ...doc, items: { ...doc.items, [file.id]: { ...file, properties: { type: "file" } } } }, file: file.id };
  })();

  it.each([
    ["Markdown", (doc: typeof report.doc) => exportMarkdown(doc, ROOT)],
    ["a copy", (doc: typeof report.doc) => subtreesAsText(doc, doc.items[ROOT].children)],
  ])("is read back from %s as a new file item with a copy of those bytes", (_, write) => {
    const read = itemsOf(importText(write(report.doc))).find((item) => item.properties.type === "file")!;
    expect(read).toMatchObject({ text: "glitch [1].png", properties: { type: "file" }, fileFrom: { item: report.file } });
    expect(read.id).not.toBe(report.file);
  });

  it("is written as [name](file:<item id>)", () => {
    const { doc, file } = withFileNamed("glitch.png");
    expect(subtreesAsText(doc, [file])).toBe(`- [glitch.png](file:${file})`);
    expect(exportOpml(doc, ROOT)).toContain(`<outline text="[glitch.png](file:${file})"/>`);
  });

  it("in a JSON backup names the item its bytes are copied from", () => {
    const read = itemsOf(importText(exportJson(report.doc))).find((item) => item.properties.type === "file")!;
    const placed = Object.values(graft(parseIndentedText(""), importText(exportJson(report.doc)), ROOT, 0).doc.items).filter((item) => item.properties.type === "file");
    expect(read.fileFrom).toEqual({ item: report.file });
    expect(placed).toMatchObject([{ fileFrom: { item: report.file } }]);
  });

  it("in a backup made before the release names the stored file by its hash", () => {
    const hash = "a".repeat(64);
    const old = JSON.stringify({ format: "outliner-lab", version: 1, schema: 4, doc: parseIndentedText(`report\n  ![glitch.png](att:${hash})`) });
    expect(itemsOf(importText(old)).find((item) => item.properties.type === "file")).toMatchObject({ text: "glitch.png", fileFrom: { hash } });
  });

  it("pasted with the item whose note names it is named by that note under its new id", () => {
    const { doc, ids } = graft(emptyDoc(), parseIndentedText("- Report\n  see [[id:cut][glitch.png]]\n  - [glitch.png](file:cut)"), ROOT, 0);
    const [file] = doc.items[ids[0]].children;
    expect(doc.items[file].fileFrom).toEqual({ item: "cut" });
    expect(doc.items[ids[0]].note).toBe(`see [[id:${file}][glitch.png]]`);
  });

  function withFileNamed(name: string) {
    const doc = parseIndentedText(name);
    const file = itemsOf(doc)[0];
    return { doc: { ...doc, items: { ...doc.items, [file.id]: { ...file, properties: { type: "file" } } } }, file: file.id };
  }
});

describe("JSON backups", () => {
  it("name the schema of the outline they hold", () => {
    expect(JSON.parse(exportJson(parseIndentedText("a"))).schema).toBe(SCHEMA);
  });

  it("are migrated on import from the schema they name, 0 when they name none", () => {
    const old = JSON.stringify({ format: "outliner-lab", version: 1, doc: parseIndentedText("Buy milk") }).replace("Buy milk", "Buy milk #errand");
    const imported = importText(old);
    const item = Object.values(imported.items).find((each) => each.text.startsWith("Buy milk"))!;
    expect(item.text).toBe("Buy milk");
    expect(item.properties.tags).toBe("errand");
  });

  it("from a newer build are refused", () => {
    const newer = JSON.stringify({ format: "outliner-lab", version: 1, schema: SCHEMA + 1, doc: parseIndentedText("a") });
    expect(() => importText(newer)).toThrow("the file was exported by a newer version of the app; reload it to import the file");
  });
});
