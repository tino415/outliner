import { commitAndRender, doc, state } from "./app";
import { ItemId, SETTINGS, setItemProperty, tagsOf, tagsProperty } from "./model";
import { tagsIn } from "./completion";
import { checksFor, describeCheck, problemWith } from "./checks";
import { isSealed, propertyKey, sealedKeyOf } from "./notes";
import { PaletteOption, openPalette } from "./palette";
import { declaredColumns } from "./properties";
import { caretNow, followReference } from "./editing";
import { onlyReference } from "./references";
import { choosePrivacy } from "./privateItems";
import { toast } from "./chrome";
import { refusedAsReadOnly } from "./bookmarking";
import { DATE_PROPERTIES } from "./dates";
import { pickDate } from "./datePicker";
import { onlyUrl } from "./inline";
import { goToTargetOfItem } from "./capturing";
import { setQuery } from "./navigation";
import { COMMAND_KEY, NO_COMMAND, isUnderShortcuts } from "./keyTree";
import { COMMAND_NAMES } from "./shortcuts";

/*
 * Setting a property without typing it (doc/adr/0032): pick a key, then a
 * value. Keys offered first are the page's columns, then the keys in use;
 * values offered are the ones that key already has elsewhere. Choosing a key
 * opens the value step in the same palette.
 */

interface Choice extends PaletteOption {
  value: string;
}

const OPEN = "\0open";

const EDITS_A_PROPERTY = ".prop-chip, .type-field";

export function bindPropertyChips(): void {
  document.addEventListener("mousedown", (event) => {
    if ((event.target as Element).closest?.(EDITS_A_PROPERTY)) event.preventDefault();
  });
  document.addEventListener("click", (event) => {
    if ((event.target as Element).closest?.(`:is(${EDITS_A_PROPERTY}) a`)) return;
    const reference = (event.target as Element).closest?.<HTMLElement>(`:is(${EDITS_A_PROPERTY}) .ref`);
    if (reference) return followReference(reference.dataset.ref!);
    const button = (event.target as Element).closest?.<HTMLElement>(EDITS_A_PROPERTY);
    const owner = button?.closest<HTMLElement>("[data-id]");
    if (!button || !owner) return;
    if (button.dataset.tag) setQuery(button.dataset.tag);
    else if (button.dataset.key === "capture" && (event.target as Element).closest(".prop-value")) goToTargetOfItem(owner.dataset.id!);
    else chooseValue(owner.dataset.id!, button.dataset.key!);
  });
}

export function chooseProperty(id: ItemId): void {
  if (sealedHere(id) || refusedAsReadOnly([id], "properties")) return;
  openPalette<Choice>({
    placeholder: "Property…",
    hint: "Pick a property or type a new name; its value comes next",
    candidates: (query) => {
      const wanted = query.trim().toLowerCase();
      const keys = [...new Set([...columnKeys(), ...keysByUse()])].filter((key) => key.includes(wanted));
      const fresh = propertyKey(wanted) === wanted && !keys.includes(wanted) ? [wanted] : [];
      return [...keys, ...fresh].slice(0, 30).map((key) => ({ text: doc().items[id].properties[key] ? `${key}: ${doc().items[id].properties[key]}` : key, path: [], value: key }));
    },
    choose: ({ value }) => chooseValue(id, value),
  });
}

export function chooseTag(id: ItemId): void {
  if (sealedHere(id) || refusedAsReadOnly([id], "properties")) return;
  openPalette<Choice>({
    placeholder: "Tag…",
    hint: "Pick a tag or type a new one",
    candidates: (query) => {
      const typed = query.trim().replace(/^#+/, "");
      const known = tagsIn(doc()).filter((tag) => tag.toLowerCase().includes(typed.toLowerCase()));
      const isNew = /^\S+$/.test(typed) && !known.some((tag) => tag.toLowerCase() === typed.toLowerCase());
      return [...(isNew ? [typed] : []), ...known].slice(0, 30).map((tag) => ({ text: `#${tag}`, path: [], value: tag }));
    },
    choose: ({ value }) => addTag(id, value),
  });
}

function addTag(id: ItemId, tag: string): void {
  const item = doc().items[id];
  if (tagsOf(item).some((present) => present.toLowerCase() === tag.toLowerCase())) return toast(`Already tagged #${tag}`);
  const tags = [...tagsProperty(item).filter(Boolean), tag].join(" ");
  commitAndRender(setItemProperty(doc(), id, "tags", tags), caretNow());
}

export function chooseValue(id: ItemId, key: string): void {
  if (refusedAsReadOnly([id], "properties")) return;
  if (key === "private") return choosePrivacy(id);
  if (sealedHere(id)) return;
  const current = doc().items[id]?.properties[key];
  const check = checksFor(doc(), id).get(key);
  if (isDateProperty(key) || check?.type.kind === "date") return chooseDate(id, key, current);
  const listed = check?.type.kind === "oneOf" ? check.type.values : commandsFor(id, key);
  openPalette<Choice>({
    placeholder: `${key}: ${current ?? "value…"}`,
    hint: check ? describeCheck(doc(), check) : hintFor(key),
    candidates: (query) => {
      const typed = query.trim();
      const known = (listed ?? valuesOf(key)).filter((value) => value.toLowerCase().includes(typed.toLowerCase()) && (listed !== null || value !== typed));
      const opened = current === undefined ? undefined : (onlyUrl(current) ?? onlyReference(current)?.label);
      const open = opened ? [{ text: `Open ${opened}`, path: [], value: OPEN }] : [];
      const choices: Choice[] = [
        ...(typed && !listed ? [{ text: `Set to ${typed}`, path: [], value: typed }] : []),
        ...open,
        ...known.slice(0, listed ? known.length : 12).map((value) => ({ text: value, path: [], value })),
      ];
      return current !== undefined ? [...choices, { text: `Remove ${key}`, path: [], value: "" }] : choices;
    },
    choose: ({ value }) => {
      if (value === OPEN) openValue(current!);
      else writeChecked(id, key, value);
    },
  });
}

/** A key row under Settings / Shortcuts runs one command, or none to take the key away. */
function commandsFor(id: ItemId, key: string): string[] | null {
  return key === COMMAND_KEY && isUnderShortcuts(doc(), id) ? [...COMMAND_NAMES, NO_COMMAND] : null;
}

function openValue(value: string): void {
  const reference = onlyReference(value);
  if (reference) followReference(reference.target);
  else window.open(value, "_blank", "noopener");
}

function writeChecked(id: ItemId, key: string, value: string): void {
  const problem = problemWith(doc(), id, key, value);
  if (problem) return toast(problem);
  commitAndRender(setItemProperty(doc(), id, key, value), caretNow());
}

function isDateProperty(key: string): boolean {
  return (DATE_PROPERTIES as readonly string[]).includes(key);
}

function chooseDate(id: ItemId, key: string, current: string | undefined): void {
  const write = (value: string) => writeChecked(id, key, value);
  pickDate({
    current,
    placeholder: `${key}: ${current ?? "date…"}`,
    write,
    remove: current === undefined ? undefined : { label: `Remove ${key}`, run: () => write("") },
  });
}

/** A private item this device has no key for: its properties are inside the seal, and a change could never be sent. */
function sealedHere(id: ItemId): boolean {
  const note = doc().items[id]?.note ?? "";
  if (!isSealed(note)) return false;
  toast(`This item is private: add the key ${sealedKeyOf(note)} in ⋯ → Private keys to change its properties`);
  return true;
}

function hintFor(key: string): string {
  if (SETTINGS.has(key)) return "A setting of this page; see the README for its values";
  return "A number with a unit (350 kcal), a duration (1h30m) or a time (9:00), or any text";
}

function columnKeys(): string[] {
  return (declaredColumns(doc(), state.zoom) ?? []).map((column) => column.key);
}

function keysByUse(): string[] {
  const counts = new Map<string, number>();
  for (const item of Object.values(doc().items)) for (const key of Object.keys(item.properties)) counts.set(key, (counts.get(key) ?? 0) + 1);
  return [...counts].filter(([key]) => key !== "approved").sort((a, b) => b[1] - a[1]).map(([key]) => key);
}

function valuesOf(key: string): string[] {
  const counts = new Map<string, number>();
  for (const item of Object.values(doc().items)) {
    const value = item.properties[key];
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([value]) => value);
}
