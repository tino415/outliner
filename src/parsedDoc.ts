import { Doc, Item, ROOT } from "./model";
import { propertyKey } from "./notes";

export function parseDoc(raw: string): Doc {
  return normalizeDoc(JSON.parse(raw) as Doc);
}

export function normalizeDoc(parsed: Doc): Doc {
  if (!parsed?.items?.[ROOT]) throw new Error("not an outline: no root item");
  return { items: Object.fromEntries(Object.entries(parsed.items).map(([id, item]) => [id, normalizeItem(item)])) };
}

export function normalizeItem(item: Item): Item {
  return { ...item, properties: syncableProperties(item.properties ?? {}) };
}

/** Keys as the sync server takes them, in lower case; one it would refuse is left out. */
function syncableProperties(properties: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(properties).flatMap(([key, value]) => (propertyKey(key) && typeof value === "string" ? [[propertyKey(key)!, value]] : [])));
}
