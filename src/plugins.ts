import { Doc, Item, ItemId } from "./model";
import { codeNodeOf } from "./codeNodes";

/*
 * Plugins (doc/adr/0030): an item with a `plugin` property and js code: a
 * ```js block in its note, its own code or a js code child (doc/adr/0114). A plugin runs only where its code is approved: `approved`
 * holds an HMAC of the code made with the key named "trust", which only
 * trusted devices have. Changing the code, from anywhere, stops it
 * everywhere until a trusted device approves it again.
 */

export const TRUST_KEY = "trust";

export interface Plugin {
  id: ItemId;
  name: string;
  code: string;
  approval: string | null;
}

export function pluginsIn(doc: Doc): Plugin[] {
  return Object.values(doc.items).flatMap((item) => {
    const name = item.properties.plugin;
    const code = name ? pluginCodeOf(doc, item) : null;
    return name && code !== null ? [{ id: item.id, name, code, approval: item.properties.approved ?? null }] : [];
  });
}

function pluginCodeOf(doc: Doc, item: Item): string | null {
  const own = jsCodeOf(item);
  if (own !== null) return own;
  const child = item.children.map((id) => doc.items[id]).find((each) => isJavaScript(codeNodeOf(each)?.language));
  return child ? jsCodeOf(child) : null;
}

/** A js code node's code ends with a line break, as the code of a note's block does. */
function jsCodeOf(item: Item): string | null {
  const node = codeNodeOf(item);
  if (!node) return codeOf(item.note);
  if (!isJavaScript(node.language)) return null;
  return node.code === "" ? "" : `${node.code}\n`;
}

function isJavaScript(language: string | undefined): boolean {
  return language === "js" || language === "javascript";
}

/** The first ```js or ```javascript block of a note. */
export function codeOf(note: string): string | null {
  const match = /^[ \t]*```[ \t]*(?:js|javascript)(?:[ \t][^`\n]*)?\n([\s\S]*?)^[ \t]*```/m.exec(note);
  return match ? match[1] : null;
}

export async function approvalOf(code: string, trustKey: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", Uint8Array.from(atob(trustKey), (char) => char.charCodeAt(0)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(code)));
  return btoa(String.fromCharCode(...signature));
}

export async function isApproved(plugin: Plugin, trustKey: string | undefined): Promise<boolean> {
  return Boolean(trustKey && plugin.approval && plugin.approval === (await approvalOf(plugin.code, trustKey)));
}

/** The events a plugin's code listens to, read from its text so they can be shown before it is approved and runs. */
export function listenedEvents(code: string): string[] {
  return [...new Set([...code.matchAll(/outline\.on\(\s*["'`](\w+)["'`]/g)].map((match) => match[1]))];
}
