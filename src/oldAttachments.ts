import { Doc, Item, ItemId, ROOT, isPrivateItem, isReadOnly } from "./model";
import { isOutsideCode, isSealed } from "./notes";
import { isCodeNode } from "./nodeTypes";
import { referenceTo } from "./references";
import { nameOfFile } from "./fileItems";

/*
 * Before files were items (doc/adr/0133) an attachment was a Markdown link to
 * `att:` and the SHA-256 of a stored file. This is the one place that reads
 * them: migration 5 and the import of an export made before it.
 */

const LINK = /(!?)\[([^\]\n]*)\]\(att:([0-9a-f]{64})\)/;
const ONLY_A_LINK = new RegExp(`^\\s*${LINK.source}\\s*$`);
const LINK_OUTSIDE_CODE_SPANS = new RegExp(`\`[^\`\\n]+\`|${LINK.source}`, "g");

interface OldLink {
  name: string;
  hash: string;
}

/** Migration 5: a title that is a link becomes a file item, and any other link a file child, named in its place where it stood in a sentence. */
export function attachmentsAsFileItems(doc: Doc): Doc {
  const items: Record<ItemId, Item> = { ...doc.items };
  for (const item of Object.values(doc.items)) {
    if (!mayHoldLinks(item)) continue;
    if (isSealed(item.note)) keepBytesOfSealed(items, item);
    else liftLinksOf(doc, items, item);
  }
  return Object.keys(items).every((id) => items[id] === doc.items[id]) ? doc : { items };
}

function mayHoldLinks(item: Item): boolean {
  return item.id !== ROOT && item.properties.mirror === undefined && !isReadOnly(item.id, "title") && !isReadOnly(item.id, "note") && !isReadOnly(item.id, "children");
}

/** A device with the key names a sealed item's file; until then its bytes are kept under the item. */
function keepBytesOfSealed(items: Record<ItemId, Item>, item: Item): void {
  const link = onlyLinkIn(item.text);
  if (link) items[item.id] = { ...item, fileFrom: { hash: link.hash } };
}

function liftLinksOf(doc: Doc, items: Record<ItemId, Item>, item: Item): void {
  if (becomesAFile(item)) {
    const { name, hash } = onlyLinkIn(item.text)!;
    items[item.id] = { ...items[item.id], text: name, properties: { ...item.properties, type: "file" }, fileFrom: { hash } };
  }
  const childFor = (link: OldLink) => childThatIsTheFile(doc, item, link.hash) ?? withFileChild(items, item.id, fileChildId(doc, item.id, link.hash), link);
  const named = (text: string) => replaceLinks(text, (link) => referenceTo(childFor(link), link.name));
  const text = becomesAFile(item) ? items[item.id].text : named(item.text);
  const note = isCodeNode(item) ? item.note : withoutLinksInNote(item.note, childFor, named);
  const properties = Object.fromEntries(Object.entries(items[item.id].properties).map(([key, value]) => [key, named(value)]));
  if (text === item.text && note === item.note && Object.keys(properties).every((key) => properties[key] === item.properties[key])) return;
  items[item.id] = { ...items[item.id], text, note, properties };
}

function becomesAFile(item: Item): boolean {
  return onlyLinkIn(item.text) !== null && !item.properties.type;
}

function onlyLinkIn(text: string): OldLink | null {
  const found = ONLY_A_LINK.exec(text);
  return found && linkFrom(found[1], found[2], found[3]);
}

function linkFrom(bang: string, label: string, hash: string): OldLink {
  return { name: nameOfFile(label, bang ? "image/png" : ""), hash };
}

function replaceLinks(text: string, written: (link: OldLink) => string): string {
  return text.replace(LINK_OUTSIDE_CODE_SPANS, (found, bang: string | undefined, label: string, hash: string) => (hash ? written(linkFrom(bang ?? "", label, hash)) : found));
}

/** A link alone on its line leaves the note, since the child shows the file. */
function withoutLinksInNote(note: string, childFor: (link: OldLink) => ItemId, named: (text: string) => string): string {
  const lines = note.split("\n");
  const outside = isOutsideCode(lines);
  return lines
    .flatMap((line, index) => {
      if (!outside[index]) return [line];
      const alone = onlyLinkIn(line);
      if (!alone) return [named(line)];
      childFor(alone);
      return [];
    })
    .join("\n");
}

function childThatIsTheFile(doc: Doc, item: Item, hash: string): ItemId | null {
  return item.children.find((id) => doc.items[id] && mayHoldLinks(doc.items[id]) && becomesAFile(doc.items[id]) && onlyLinkIn(doc.items[id].text)!.hash === hash) ?? null;
}

/** The same id on the server and on every device, so a child each of them makes is one item. */
function fileChildId(doc: Doc, item: ItemId, hash: string): ItemId {
  const id = `${item}-${hash.slice(0, 12)}`;
  return isPrivateItem(doc, item) ? `${item}~${id.slice(id.lastIndexOf("~") + 1)}` : id;
}

function withFileChild(items: Record<ItemId, Item>, parent: ItemId, id: ItemId, { name, hash }: OldLink): ItemId {
  if (items[id]) return id;
  const holder = items[parent];
  items[id] = { id, text: name, note: "", properties: { type: "file" }, parent, children: [], collapsed: false, completed: false, updated: holder.updated, fileFrom: { hash } };
  items[parent] = { ...holder, children: [...holder.children, id] };
  return id;
}
