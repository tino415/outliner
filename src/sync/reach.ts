import { ItemId, ROOT } from "../model";
import { itemsLinkedIn } from "../references";

/*
 * What a client reaches (doc/adr/0132), read from the children of its row
 * under Settings / Clients: `Only: [[id:…][…]]` limits it to an item and what
 * is under it, `Except: [[id:…][…]]` leaves one out.
 */

export interface Reach {
  only: ItemId[] | "everything";
  except: ItemId[];
}

export type ParentOf = (item: ItemId) => ItemId | undefined;

export interface Rule {
  kind: "only" | "except";
  /** Null when the rule links no item by id, which makes it reach nothing. */
  item: ItemId | null;
}

export const EVERYTHING: Reach = { only: "everything", except: [] };

const WRITTEN_RULE = /^\s*(only|except):/i;

export function ruleIn(text: string): Rule | null {
  const kind = WRITTEN_RULE.exec(text)?.[1].toLowerCase() as Rule["kind"] | undefined;
  return kind ? { kind, item: itemsLinkedIn(text)[0] ?? null } : null;
}

/** The reach that the texts of a row's children give; with an Only among them, nothing but what a usable one links. */
export function reachOf(texts: string[]): Reach {
  const rules = texts.map(ruleIn).filter((rule) => rule !== null);
  const linkedBy = (kind: Rule["kind"]) => rules.flatMap((rule) => (rule.kind === kind && rule.item !== null ? [rule.item] : []));
  return { only: rules.some((rule) => rule.kind === "only") ? linkedBy("only") : "everything", except: linkedBy("except") };
}

export function isLimited(reach: Reach): boolean {
  return reach.only !== "everything" || reach.except.length > 0;
}

export function readsOnly(access: unknown): boolean {
  return String(access ?? "").trim().toLowerCase() === "read";
}

/** Whether a row that says so may not manage clients, since only a client that reaches everything and writes does. */
export function keepsFromManaging(access: unknown, texts: string[]): boolean {
  return readsOnly(access) || texts.some((text) => ruleIn(text) !== null);
}

export function reaches(reach: Reach, parentOf: ParentOf, item: ItemId): boolean {
  let included = reach.only === "everything";
  for (let at: ItemId | undefined = item; at !== undefined; at = parentOf(at)) {
    if (reach.except.includes(at)) return false;
    if (reach.only !== "everything" && reach.only.includes(at)) included = true;
    if (at === ROOT) return included;
  }
  return false;
}

/** The subtrees a reach comes to: the ones it includes, and how many are left out of what it would reach without them. */
export interface NamedReach {
  only: ItemId[] | "everything";
  leftOut: number;
}

/** `clientRows` are the rows under Clients, which no limited client reaches. */
export function named({ only, except }: Reach, parentOf: ParentOf, clientRows: ItemId[]): NamedReach {
  return {
    only: only === "everything" ? only : [...new Set(only)].filter((item) => reaches({ only, except: [...except, ...clientRows] }, parentOf, item)),
    leftOut: [...new Set(except)].filter((item) => reaches({ only, except: clientRows }, parentOf, item)).length,
  };
}

export function countOfSubtrees(count: number): string {
  return `${count} ${count === 1 ? "subtree" : "subtrees"}`;
}
