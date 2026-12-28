import { describe, expect, it } from "vitest";
import { Doc, Item, ItemId, setItemProperty, takeFileCopies } from "../src/model";
import { setNoteAsTyped as setNote } from "./typed";
import { appendChild, emptyDoc, withSettingsItems } from "../src/model";
import { defaultShortcutRows, hasDefaultShortcutNote } from "../src/keyTree";
import { attachmentsAsFileItems } from "../src/oldAttachments";

const hash = "a".repeat(64);
const other = "b".repeat(64);
const childOf = (parent: ItemId, name: string) => `${parent}-${name.slice(0, 12)}`;

function withItem(text: string, note = "", parent = "root", doc: Doc = emptyDoc()): { doc: Doc; id: ItemId } {
  const added = appendChild(doc, parent, text);
  return { doc: note ? setNote(added.doc, added.id, note) : added.doc, id: added.id };
}

const written = ({ text, note, properties, fileFrom }: Item) => ({ text, note, properties, fileFrom });

describe("attachmentsAsFileItems", () => {
  it("makes an item titled with a link a file named by the label, with an ending when a picture has none", () => {
    const { doc, id } = withItem(`![My shot](att:${hash})`, "a note");
    expect(written(attachmentsAsFileItems(doc).items[id])).toEqual({ text: "My shot.png", note: "a note", properties: { type: "file" }, fileFrom: { hash } });
  });

  it("moves a link alone on its line and a link in a sentence into file children", () => {
    const { doc, id } = withItem("Report", `Before\n![shot.png](att:${hash})\nsee [the plan](att:${other}) here`);
    const items = attachmentsAsFileItems(doc).items;
    expect(items[id].note).toBe(`Before\nsee [[id:${childOf(id, other)}][the plan]] here`);
    expect(items[id].children).toEqual([childOf(id, hash), childOf(id, other)]);
    expect(items[id].children.map((child) => written(items[child]))).toEqual([
      { text: "shot.png", note: "", properties: { type: "file" }, fileFrom: { hash } },
      { text: "the plan", note: "", properties: { type: "file" }, fileFrom: { hash: other } },
    ]);
  });

  it("moves a link inside a longer title and in a property into a file child", () => {
    const { doc, id } = withItem(`See [a.md](att:${hash}) first`);
    const items = attachmentsAsFileItems(setItemProperty(doc, id, "source", `[a.md](att:${hash})`)).items;
    const reference = `[[id:${childOf(id, hash)}][a.md]]`;
    expect(items[id].text).toBe(`See ${reference} first`);
    expect(items[id].properties).toEqual({ source: reference });
    expect(items[id].children).toEqual([childOf(id, hash)]);
  });

  it("refers to the child that is the file already", () => {
    const parent = withItem("Report", `see [a.md](att:${hash})`);
    const child = withItem(`[a.md](att:${hash})`, "", parent.id, parent.doc);
    const items = attachmentsAsFileItems(child.doc).items;
    expect(items[parent.id].children).toEqual([child.id]);
    expect(items[parent.id].note).toBe(`see [[id:${child.id}][a.md]]`);
  });

  it("leaves a link in code, and a second run changes nothing", () => {
    const fenced = withItem("Report", `Run it:\n\`\`\`\n![x](att:${hash})\n\`\`\`\nand \`[y](att:${hash})\``).doc;
    expect(attachmentsAsFileItems(fenced)).toBe(fenced);
    const once = takeFileCopies(attachmentsAsFileItems(withItem("Report", `![shot.png](att:${hash})`).doc)).doc;
    expect(attachmentsAsFileItems(once)).toBe(once);
  });

  it("keeps the title of a sealed item and names the file it holds", () => {
    const { doc, id } = withItem(`![x.png](att:${hash})`, "🔒private:1:home:QUJDRA==");
    expect(written(attachmentsAsFileItems(doc).items[id])).toEqual({ ...written(doc.items[id]), fileFrom: { hash } });
  });

  it("moves a link out of the note of a shortcut the app comes with, whose title is fixed", () => {
    const shortcut = [...defaultShortcutRows().keys()].find((id) => !hasDefaultShortcutNote(id))!;
    const settings = withSettingsItems(emptyDoc());
    const items = attachmentsAsFileItems(setNote(settings, shortcut, `![keys.png](att:${hash})`)).items;
    expect(items[shortcut].note).toBe("");
    expect(written(items[childOf(shortcut, hash)])).toMatchObject({ text: "keys.png", fileFrom: { hash } });
  });

  it("gives a file inside a private item an id inside it", () => {
    const { doc, id } = withItem("Journal", `![shot.png](att:${hash})`);
    const items = attachmentsAsFileItems(setItemProperty(doc, id, "private", "home")).items;
    expect(items[id].children).toEqual([`${id}~${childOf(id, hash)}`]);
  });
});
