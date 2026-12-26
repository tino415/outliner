import { BOOKMARKS, CAPTURE_TEMPLATES, CLIENTS, Doc, ItemId, NAVIGATION, PLUGINS, SHORTCUTS, isDescendant } from "./model";
import { typeOf } from "./nodeTypes";
import { Place, SETTING_ROWS, SettingRow, SettingValue, rowsOf } from "./settingsHelp";

/* Where each place of the table of settings (doc/adr/0111) is, for one item of an outline. */

const isAt: Record<Place, (doc: Doc, id: ItemId) => boolean> = {
  page: () => true,
  item: () => true,
  state: (doc, id) => loggingOf(doc, doc.items[id].parent) === "moves",
  template: (doc, id) => doc.items[id].parent === CAPTURE_TEMPLATES || "capture" in doc.items[id].properties,
  bookmark: (doc, id) => doc.items[id].parent === BOOKMARKS,
  client: (doc, id) => doc.items[id].parent === CLIENTS,
  plugin: (doc, id) => doc.items[id].parent === PLUGINS || "plugin" in doc.items[id].properties,
  keyRow: (doc, id) => isDescendant(doc, id, SHORTCUTS),
  insertList: (doc, id) => titleOf(doc, doc.items[id].parent) === "insert" && titleOf(doc, doc.items[doc.items[id].parent!]?.parent ?? null) === "_settings",
  queryNode: (doc, id) => typeOf(doc.items[id])?.name === "query",
  navigation: (_doc, id) => id === NAVIGATION,
};

function loggingOf(doc: Doc, id: ItemId | null): string | undefined {
  return id === null ? undefined : doc.items[id]?.properties.logging?.trim().toLowerCase();
}

function titleOf(doc: Doc, id: ItemId | null): string | undefined {
  return id === null ? undefined : doc.items[id]?.text.trim().toLowerCase();
}

export function rowsAt(doc: Doc, id: ItemId): SettingRow[] {
  return SETTING_ROWS.filter((row) => isAt[row.place](doc, id));
}

export function rowsOfKeyAt(doc: Doc, id: ItemId, key: string): SettingRow[] {
  return rowsOf(key).filter((row) => isAt[row.place](doc, id));
}

/** The only values `key` takes on the item, from every row of the key, when one of its rows applies here and fixes them. */
export function fixedValuesAt(doc: Doc, id: ItemId, key: string): SettingValue[] | null {
  if (!rowsOfKeyAt(doc, id, key).some((row) => row.fixed)) return null;
  return rowsOf(key).filter((row) => row.fixed).flatMap((row) => row.values);
}

/** What the key means on the item: its row here, or its first row anywhere. */
export function meaningAt(doc: Doc, id: ItemId, key: string): string | null {
  return (rowsOfKeyAt(doc, id, key)[0] ?? rowsOf(key)[0])?.meaning ?? null;
}

/** The value as the table describes it, from the rows that apply to the item first. */
export function describedValueAt(doc: Doc, id: ItemId, key: string, value: string): SettingValue | null {
  const wanted = value.trim().toLowerCase();
  return [...rowsOfKeyAt(doc, id, key), ...rowsOf(key)].flatMap((row) => row.values).find((each) => each.value.toLowerCase() === wanted) ?? null;
}
