import { describe, expect, it } from "vitest";
import { setNoteAsTyped as setNote } from "./typed";
import { parseIndentedText } from "../src/transfer";
import { approvalOf, codeOf, isApproved, listenedEvents, pluginsIn } from "../src/plugins";
import { newKey } from "../src/sync/privacy";
import { appendChild } from "../src/model";
import { moveCodeBlocksToChildren, withCode } from "../src/codeNodes";

const CODE = 'outline.command("Shout", async (item) => outline.setText(item.id, item.text.toUpperCase()));\n';

function withPlugin(note: string) {
  const doc = parseIndentedText("Shout\nother");
  return setNote(doc, doc.items.root.children[0], note);
}

describe("plugins", () => {
  it("are items with :plugin: and a js block in the note", () => {
    const [plugin] = pluginsIn(withPlugin(`:plugin: shout\n\`\`\`js\n${CODE}\`\`\``));
    expect(plugin).toMatchObject({ name: "shout", code: CODE, approval: null });
    expect(pluginsIn(withPlugin(":plugin: shout\nno code"))).toEqual([]);
    expect(codeOf("```javascript\nx()\n```")).toBe("x()\n");
    expect(codeOf("``` js title\nx()\n```")).toBe("x()\n");
  });

  it("run only with an approval made by a trusted device for exactly this code", async () => {
    const trust = newKey();
    const approval = await approvalOf(CODE, trust);
    const [approved] = pluginsIn(withPlugin(`:plugin: shout\n:approved: ${approval}\n\`\`\`js\n${CODE}\`\`\``));
    expect(await isApproved(approved, trust)).toBe(true);
    expect(await isApproved(approved, undefined)).toBe(false);
    expect(await isApproved(approved, newKey())).toBe(false);
    const [changed] = pluginsIn(withPlugin(`:plugin: shout\n:approved: ${approval}\n\`\`\`js\n${CODE}fetch("x")\n\`\`\``));
    expect(await isApproved(changed, trust)).toBe(false);
  });

  it("read the code of a js code child holding a line of backticks", () => {
    const doc = withPlugin(":plugin: shout\nShouts the title.");
    const shout = doc.items.root.children[0];
    const added = appendChild(doc, shout, "");
    const code = "const help = `\n```\n`;";
    const [plugin] = pluginsIn(withCode(added.doc, added.id, { language: "js", code }));
    expect(plugin).toMatchObject({ id: shout, code: `${code}\n` });
  });

  it("read their code from a js code child when their own note has none", () => {
    const doc = withPlugin(":plugin: shout\nShouts the title.");
    const shout = doc.items.root.children[0];
    const added = appendChild(appendChild(doc, shout, "notes").doc, shout, "");
    const [plugin] = pluginsIn(setNote(added.doc, added.id, `\`\`\`js\n${CODE}\`\`\``));
    expect(plugin).toMatchObject({ id: shout, name: "shout", code: CODE });
  });

  it("keep their approval when their block is moved out into a code child", async () => {
    const trust = newKey();
    const doc = withPlugin(`:plugin: shout\nShouts the title.\n\`\`\`js\n${CODE}\`\`\``);
    const shout = doc.items.root.children[0];
    const [before] = pluginsIn(doc);
    const [after] = pluginsIn(moveCodeBlocksToChildren(doc, shout));
    expect(after.code).toBe(before.code);
    expect(await approvalOf(after.code, trust)).toBe(await approvalOf(before.code, trust));
  });

  it("show which events they listen to, read from the code before it runs", () => {
    expect(listenedEvents('outline.on("moved", f); outline.on( \'added\', g); outline.on("moved", h)')).toEqual(["moved", "added"]);
    expect(listenedEvents(CODE)).toEqual([]);
  });
});
