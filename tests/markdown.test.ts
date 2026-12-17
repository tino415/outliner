import { describe, expect, it } from "vitest";
import { renderMarkdown } from "../src/markdown";

const md = (...lines: string[]) => renderMarkdown(lines.join("\n"));
const NEW_TAB = `target="_blank" rel="noopener noreferrer"`;

describe("renderMarkdown blocks", () => {
  it("renders ATX headings with GitHub's anchors, closing hashes dropped", () => {
    expect(md("# Release notes", "## The `--json` flag ##", "###### Six")).toBe(
      `<h1 data-anchor="release-notes">Release notes</h1>` +
        `<h2 data-anchor="the---json-flag">The <code>--json</code> flag</h2>` +
        `<h6 data-anchor="six">Six</h6>`,
    );
  });

  it("numbers repeated heading anchors as GitHub does", () => {
    expect(md("## Notes", "## Notes", "## Notes-1")).toBe(
      `<h2 data-anchor="notes">Notes</h2><h2 data-anchor="notes-1">Notes</h2><h2 data-anchor="notes-1-1">Notes-1</h2>`,
    );
  });

  it("needs a space after the hashes for a heading", () => {
    expect(md("#hashtag")).toBe("<p>#hashtag</p>");
  });

  it("joins lines into a paragraph and splits paragraphs on blank lines", () => {
    expect(md("one", "two", "", "three")).toBe("<p>one\ntwo</p><p>three</p>");
  });

  it("keeps fenced code as written, with or without a language, in backticks or tildes", () => {
    expect(md("```sh", "outline migrate --to 12", "  <b>", "```", "~~~", "x", "~~~")).toBe(
      `<pre><code>outline migrate --to 12\n  &#60;b&#62;\n</code></pre><pre><code>x\n</code></pre>`,
    );
  });

  it("shows a mermaid block as its code beside an empty diagram box the viewer fills", () => {
    expect(md("```Mermaid title", "graph TD; A-->B", "```")).toBe(
      `<div class="drawable"><pre class="diagram-code"><code>graph TD; A--&#62;B\n</code></pre><div class="diagram" contenteditable="false"></div></div>`,
    );
  });

  it("runs an unclosed fence to the end", () => {
    expect(md("```", "a", "b")).toBe(`<pre><code>a\nb\n</code></pre>`);
  });

  it("renders indented code, which cannot interrupt a paragraph", () => {
    expect(md("    code here", "", "text", "    still text")).toBe(`<pre><code>code here\n</code></pre><p>text\nstill text</p>`);
  });

  it("renders bullet and ordered lists, tight, with an ordered start", () => {
    expect(md("- a", "- b", "", "3. c", "4. d")).toBe(`<ul><li>a</li><li>b</li></ul><ol start="3"><li>c</li><li>d</li></ol>`);
  });

  it("nests lists by indentation", () => {
    expect(md("- a", "  - b", "    - c", "- d")).toBe(`<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li><li>d</li></ul>`);
  });

  it("wraps items in paragraphs when the list is loose", () => {
    expect(md("- a", "", "- b")).toBe(`<ul><li><p>a</p></li><li><p>b</p></li></ul>`);
  });

  it("keeps a fenced block inside an ordered item", () => {
    expect(md("1. Stop the service", "2. Run the migration:", "", "   ```sh", "   outline migrate --to 12", "   ```")).toBe(
      `<ol><li><p>Stop the service</p></li><li><p>Run the migration:</p><pre><code>outline migrate --to 12\n</code></pre></li></ol>`,
    );
  });

  it("continues an item's paragraph on a lazy line", () => {
    expect(md("- a", "b")).toBe(`<ul><li>a\nb</li></ul>`);
  });

  it("renders task list items with read-only boxes", () => {
    expect(md("- [x] Migrate the database", "- [ ] Release the CLI pin")).toBe(
      `<ul><li class="task"><input type="checkbox" disabled checked>Migrate the database</li>` +
        `<li class="task"><input type="checkbox" disabled>Release the CLI pin</li></ul>`,
    );
  });

  it("renders quotes, nested, with lazy lines", () => {
    expect(md("> Old phones keep working", "until they reload.", ">", "> > nested")).toBe(
      `<blockquote><p>Old phones keep working\nuntil they reload.</p><blockquote><p>nested</p></blockquote></blockquote>`,
    );
  });

  it("renders a GFM table with alignment and escaped pipes", () => {
    expect(md("| File | Bytes | Mid |", "| --- | ---: | :-: |", "| app.js | 184,220 | `a\\|b` |", "| short |")).toBe(
      `<table><thead><tr><th>File</th><th class="align-right">Bytes</th><th class="align-center">Mid</th></tr></thead>` +
        `<tbody><tr><td>app.js</td><td class="align-right">184,220</td><td class="align-center"><code>a|b</code></td></tr>` +
        `<tr><td>short</td><td class="align-right"></td><td class="align-center"></td></tr></tbody></table>`,
    );
  });

  it("takes a table straight after a paragraph line", () => {
    expect(md("Sizes:", "a | b", "-- | --", "1 | 2")).toBe(
      `<p>Sizes:</p><table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>`,
    );
  });

  it("does not take a header and delimiter with different column counts as a table", () => {
    expect(md("a | b", "--- |")).toBe(`<p>a | b\n--- |</p>`);
  });

  it("renders thematic breaks", () => {
    expect(md("a", "", "---", "", "* * *", "___")).toBe(`<p>a</p><hr><hr><hr>`);
  });

  it("shows front matter as a muted code block", () => {
    expect(md("---", "name: release-notes", "description: what changed", "---", "", "# Title")).toBe(
      `<pre class="front-matter"><code>name: release-notes\ndescription: what changed</code></pre><h1 data-anchor="title">Title</h1>`,
    );
  });

  it("reads --- with no closing line at the top as a rule", () => {
    expect(md("---", "text")).toBe(`<hr><p>text</p>`);
  });

  it("drops HTML comments, as blocks and inline", () => {
    expect(md("<!-- a", "b -->", "kept <!-- gone --> here")).toBe(`<p>kept  here</p>`);
  });

  it("ends an item at an unindented line after its fenced block", () => {
    expect(md("1. Install:", "   ```", "   npm i", "   ```", "Then run it.")).toBe(
      `<ol><li>Install:<pre><code>npm i\n</code></pre></li></ol><p>Then run it.</p>`,
    );
  });

  it("ends a quote at an unquoted line after a heading", () => {
    expect(md("> ## Note", "next line")).toBe(`<blockquote><h2 data-anchor="note">Note</h2></blockquote><p>next line</p>`);
  });

  it("keeps the outer list tight when only a nested list is loose", () => {
    expect(md("- Phase 1", "  - a", "", "  - b", "- Phase 2")).toBe(
      `<ul><li>Phase 1<ul><li><p>a</p></li><li><p>b</p></li></ul></li><li>Phase 2</li></ul>`,
    );
  });

  it("closes a fence inside an item only on its own kind of fence", () => {
    expect(md("- example:", "  ````", "  ```", "", "  x", "  ```", "  ````")).toBe(
      `<ul><li>example:<pre><code>\`\`\`\n\nx\n\`\`\`\n</code></pre></li></ul>`,
    );
  });

  it("reads a --- first line as a rule when what follows is not front matter", () => {
    expect(md("---", "# Report", "---", "More")).toBe(`<hr><h1 data-anchor="report">Report</h1><hr><p>More</p>`);
  });

  it("reads front matter whose fences carry trailing spaces", () => {
    expect(md("--- ", "title: x", "---  ", "body")).toBe(`<pre class="front-matter"><code>title: x</code></pre><p>body</p>`);
  });

  it("reads CRLF line endings and leading tabs", () => {
    expect(renderMarkdown("- a\r\n\t- b\r\n")).toBe(`<ul><li>a<ul><li>b</li></ul></li></ul>`);
  });
});

describe("renderMarkdown inline", () => {
  it("renders code, bold, italic and strikethrough", () => {
    expect(md("`x < y` **bold** __b__ *it* _it_ ~~gone~~ ~one~")).toBe(
      `<p><code>x &#60; y</code> <strong>bold</strong> <strong>b</strong> <em>it</em> <em>it</em> <del>gone</del> <del>one</del></p>`,
    );
  });

  it("nests emphasis as CommonMark does", () => {
    expect(md("***both*** and **bold *in* it**")).toBe(`<p><em><strong>both</strong></em> and <strong>bold <em>in</em> it</strong></p>`);
  });

  it("leaves underscores inside words alone", () => {
    expect(md("snake_case_name and my_file.ts")).toBe(`<p>snake_case_name and my_file.ts</p>`);
  });

  it("leaves unmatched markers as text", () => {
    expect(md("2 * 3 * 4, a ** b, ~~~x")).toBe(`<p>2 * 3 * 4, a ** b, ~~~x</p>`);
  });

  it("strips one space from each end of a padded code span, and reads longer fences", () => {
    expect(md("`` `tick` `` and ` a `")).toBe(`<p><code>\`tick\`</code> and <code>a</code></p>`);
  });

  it("opens http, https and mailto links in a new tab", () => {
    expect(md("[issue](https://github.com/example/repo/issues/42) [mail](mailto:a@b.c) [plain](http://x.y)")).toBe(
      `<p><a href="https://github.com/example/repo/issues/42" ${NEW_TAB}>issue</a> ` +
        `<a href="mailto:a@b.c" ${NEW_TAB}>mail</a> <a href="http://x.y" ${NEW_TAB}>plain</a></p>`,
    );
  });

  it("reads a link title and a destination in angle brackets or with parentheses", () => {
    expect(md(`[a](https://x.y/a_(b) "Title") [b](<https://x.y/with space>)`)).toBe(
      `<p><a href="https://x.y/a_(b)" ${NEW_TAB}>a</a> <a href="https://x.y/with space" ${NEW_TAB}>b</a></p>`,
    );
  });

  it("renders markup inside link text", () => {
    expect(md("[**bold** `code`](https://x.y)")).toBe(`<p><a href="https://x.y" ${NEW_TAB}><strong>bold</strong> <code>code</code></a></p>`);
  });

  it("keeps an anchor link in the page", () => {
    expect(md("See [Upgrading](#upgrading).")).toBe(`<p>See <a href="#upgrading">Upgrading</a>.</p>`);
  });

  it("shows a link of any other scheme, or relative, as its text", () => {
    expect(md("[a](ftp://x.y) [b](docs/readme.md) [c](javascript:alert(1)) [d](JaVaScRiPt:alert(1))")).toBe(`<p>a b c d</p>`);
  });

  it("links autolinks and bare URLs, trimming trailing punctuation", () => {
    expect(md("<https://a.b/c> <x@y.z> see https://a.b/d_(e). or www.f.g, (https://h.i)")).toBe(
      `<p><a href="https://a.b/c" ${NEW_TAB}>https://a.b/c</a> <a href="mailto:x@y.z" ${NEW_TAB}>x@y.z</a> ` +
        `see <a href="https://a.b/d_(e)" ${NEW_TAB}>https://a.b/d_(e)</a>. or <a href="http://www.f.g" ${NEW_TAB}>www.f.g</a>, ` +
        `(<a href="https://h.i" ${NEW_TAB}>https://h.i</a>)</p>`,
    );
  });

  it("does not link a URL inside a word or inside link text", () => {
    expect(md("xhttps://a.b [see https://a.b](https://c.d)")).toBe(`<p>xhttps://a.b <a href="https://c.d" ${NEW_TAB}>see https://a.b</a></p>`);
  });

  it("turns two trailing spaces and a backslash at a line's end into hard breaks", () => {
    expect(md("one  ", "two\\", "three")).toBe(`<p>one<br>\ntwo<br>\nthree</p>`);
  });

  it("takes backslash escapes literally", () => {
    expect(md("\\*not em\\* \\[not link\\](x) \\\\ \\a")).toBe(`<p>*not em* [not link](x) \\ \\a</p>`);
  });

  it("shows a linked image, such as a badge, as an image label inside the link", () => {
    expect(md("[![CI](https://img.shields.io/x.svg)](https://ci.example/x)")).toBe(
      `<p><a href="https://ci.example/x" ${NEW_TAB}><span class="image-link">CI</span></a></p>`,
    );
  });

  it("decodes entity references as text, and the heading anchor follows GitHub", () => {
    expect(md("## A &amp; B", "Tom&nbsp;&#8212;&#x41; &unknown; &#0; &lt;b&gt;")).toBe(
      `<h2 data-anchor="a--b">A &#38; B</h2><p>Tom —A &#38;unknown; � &#60;b&#62;</p>`,
    );
  });

  it("escapes quotes and ampersands in text and addresses", () => {
    expect(md(`Tom & "Jerry" [q](https://x.y/?a=1&b="2")`)).toBe(
      `<p>Tom &#38; &#34;Jerry&#34; <a href="https://x.y/?a=1&#38;b=&#34;2&#34;" ${NEW_TAB}>q</a></p>`,
    );
  });
});

describe("renderMarkdown keeps the file inert", () => {
  it("shows raw HTML as text", () => {
    expect(md("<script>window.ran = 1</script>", "", "<details>open</details>")).toBe(
      `<p>&#60;script&#62;window.ran = 1&#60;/script&#62;</p><p>&#60;details&#62;open&#60;/details&#62;</p>`,
    );
  });

  it("shows an img tag with onerror as text", () => {
    expect(md(`<img src=x onerror="alert(1)">`)).toBe(`<p>&#60;img src=x onerror=&#34;alert(1)&#34;&#62;</p>`);
  });

  it("never makes a javascript: link, as a link, an autolink or an image", () => {
    const html = md("[a](javascript:alert(1)) <javascript:alert(1)> ![i](javascript:alert(1)) [b](  javascript:x)");
    expect(html).not.toContain("href");
    expect(html).toBe(`<p>a javascript:alert(1) <span class="image-link">i</span> b</p>`);
  });

  it("shows an image as a link to its address and loads nothing", () => {
    expect(md("![diagram.png](https://example.com/diagram.png) ![](https://example.com/x.png) ![local](diagram.png)")).toBe(
      `<p><a class="image-link" href="https://example.com/diagram.png" ${NEW_TAB}>diagram.png</a> ` +
        `<a class="image-link" href="https://example.com/x.png" ${NEW_TAB}>https://example.com/x.png</a> ` +
        `<span class="image-link">local</span></p>`,
    );
  });

  it("escapes a heading anchor and a quote in an address", () => {
    expect(md(`# a"b`, `[x](https://a.b/"onmouseover="alert(1))`)).toBe(
      `<h1 data-anchor="ab">a&#34;b</h1><p><a href="https://a.b/&#34;onmouseover=&#34;alert(1)" ${NEW_TAB}>x</a></p>`,
    );
  });
});
