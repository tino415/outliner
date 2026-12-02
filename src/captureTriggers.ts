import { inInlineCode, insertText, startsAWord } from "./editing";
import { linkLabel, referenceTo } from "./references";
import { plainText } from "./inline";
import { pickDate } from "./datePicker";
import { pickLink } from "./linkPicker";
import { PaletteOption, openPalette } from "./palette";
import { ItemId } from "./model";

/*
 * The Capture form takes the editor's typed triggers: `[[` links an item,
 * `!!` writes a date, `/` at the start of a word in Text opens the commands
 * that write text. A picked link shows as `[[label]]` and is remembered in
 * `picked`, so filing can point it at the item by id.
 */

interface FieldCommand extends PaletteOption {
  run: (field: HTMLInputElement, at: number) => void;
}

const COMMANDS: FieldCommand[] = [
  { text: "Insert a date…", path: [], shortcut: "or type <kbd>!!</kbd>", run: (field, at) => pickDateInto(field, at, at) },
  { text: "Link to an item", path: [], shortcut: "or type <kbd>[[</kbd>", run: (field, at) => pickLinkInto(field, at, at) },
  { text: "Bold", path: [], shortcut: "", run: (field, at) => wrapInto(field, at, "**") },
  { text: "Italic", path: [], shortcut: "", run: (field, at) => wrapInto(field, at, "*") },
  { text: "Code", path: [], shortcut: "", run: (field, at) => wrapInto(field, at, "`") },
];

let picked = new Map<string, ItemId>();

export function bindCaptureTriggers(form: HTMLFormElement, links: Map<string, ItemId>): void {
  picked = links;
  form.addEventListener("input", (event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement) || field.selectionStart === null) return;
    const caret = field.selectionStart;
    const before = field.value.slice(0, caret);
    const typed = (event as InputEvent).data;
    if (typed === "[" && before.endsWith("[[")) pickLinkInto(field, caret - 2, caret);
    if (typed === "!" && before.endsWith("!!")) pickDateInto(field, caret - 2, caret);
    if (typed === "/" && field.id === "capture-text" && startsAWord(before.slice(0, -1)) && !inInlineCode(before)) openCommands(field, caret - 1);
  });
}

function pickLinkInto(field: HTMLInputElement, from: number, to: number): void {
  pickLink(
    () => false,
    (target) => {
      const label = linkLabel(plainText(target.text));
      const known = picked.get(label);
      const byLabel = !label.startsWith("id:") && (known === undefined || known === target.id);
      if (byLabel) picked.set(label, target.id);
      write(field, from, to, byLabel ? `[[${label}]]` : referenceTo(target.id, label));
    },
  );
}

function pickDateInto(field: HTMLInputElement, from: number, to: number): void {
  pickDate({
    placeholder: "Date…",
    write: (written) => {
      const before = field.value.slice(0, from);
      const after = field.value.slice(to);
      const lead = before === "" || /[\s(\[]$/.test(before) ? "" : " ";
      const trail = /^[\p{L}\p{N}]/u.test(after) ? " " : "";
      write(field, from, to, lead + written + trail);
    },
  });
}

function openCommands(field: HTMLInputElement, slash: number): void {
  openPalette<FieldCommand>({
    placeholder: "Command…",
    hint: "↑ ↓ or Ctrl N / P to choose · Enter to run · Esc keeps the /",
    candidates: (query) => matching(query),
    choose: (command) => {
      if (field.value[slash] !== "/") return;
      write(field, slash, slash + 1, "");
      command.run(field, slash);
    },
  });
}

function matching(query: string): FieldCommand[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  return COMMANDS.filter((command) => terms.every((term) => command.text.toLowerCase().includes(term)));
}

function wrapInto(field: HTMLInputElement, at: number, marker: string): void {
  write(field, at, at, marker + marker);
  field.setSelectionRange(at + marker.length, at + marker.length);
}

function write(field: HTMLInputElement, from: number, to: number, text: string): void {
  field.focus();
  field.setSelectionRange(from, to);
  if (text) insertText(text);
  else document.execCommand("delete");
}
