import { Item, ItemId } from "./model";
import { CodeNode, codeNodeOf, shownLanguage } from "./codeNodes";
import { escape, renderCode, renderNote } from "./inline";
import { isSealed } from "./notes";

/** The note of a row: the code alone for a code node (doc/adr/0093), else the note with its markers. */
export function noteEditorHtml(item: Item, open: boolean): string {
  const code = codeShownFor(item);
  if (code) return codeEditorHtml(item, code);
  return `<div class="note" contenteditable="${isSealed(item.note) ? "false" : "plaintext-only"}" spellcheck="true" data-id="${escape(item.id)}"${open ? "" : " hidden"}>${renderNote(item.note)}</div>`;
}

function codeEditorHtml(item: Item, code: CodeNode): string {
  return (
    `<div class="code-wrap">${codeLanguageButton(code)}` +
    `<div class="note code" contenteditable="plaintext-only" ${CODE_EDITOR_ATTRIBUTES} data-id="${escape(item.id)}">${renderCode(code.code)}</div></div>`
  );
}

export function codeLanguageButton(code: CodeNode): string {
  return `<button type="button" class="code-language" tabindex="-1" title="Language">${escape(shownLanguage(code))}</button>`;
}

const CODE_EDITOR_ATTRIBUTES = `spellcheck="false" autocapitalize="off" autocorrect="off"`;

/** The item's note as its editor shows it. */
export function shownNote(item: Item): string {
  return codeShownFor(item)?.code ?? item.note;
}

export function codeShownFor(item: Item): CodeNode | null {
  return isTypedAsNote(item.id) ? null : codeNodeOf(item);
}

function isTypedAsNote(id: ItemId): boolean {
  const active = document.activeElement;
  return active instanceof HTMLElement && active.classList.contains("note") && !active.classList.contains("code") && active.dataset.id === id;
}
