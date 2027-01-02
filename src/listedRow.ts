import { doc, state } from "./app";
import { isOutside } from "./clients";
import { ItemId } from "./model";
import { escape, plainText, renderTextOf } from "./inline";
import { noteEditorHtml } from "./noteEditor";
import { propertyChipsHtml } from "./propertyChips";
import { bulletMark, ownFormulaResults, typeFieldsHtml } from "./render";
import { typeOf } from "./nodeTypes";
import { pathOf } from "./search";

export function listedRowHtml(id: ItemId, showPath: boolean): string {
  const item = doc().items[id];
  const noteOpen = item.note !== "" || state.openNotes.has(id);
  const path = pathOf(doc(), id);
  const type = typeOf(item);
  return (
    `<li class="item listed-item${item.completed ? " completed" : ""}${isOutside(id) ? " outside" : ""}${type ? ` ${type.rowClass}` : ""}" data-id="${escape(id)}"><div class="row">` +
    `<button class="bullet" type="button" tabindex="-1" aria-label="Zoom in" title="Zoom in">${bulletMark(id, false, type)}</button>` +
    `<div class="body">` +
    `<div class="text${item.text === "" ? " empty" : ""}" contenteditable="plaintext-only" spellcheck="true" data-id="${escape(id)}">${renderTextOf(item)}</div>` +
    typeFieldsHtml(item, type) +
    propertyChipsHtml(doc(), item, undefined, ownFormulaResults(id)) +
    noteEditorHtml(item, noteOpen) +
    (showPath && path.length ? `<a class="listed-path" href="#/${encodeURIComponent(item.parent!)}">${escape(path.map(plainText).join(" / "))}</a>` : "") +
    `</div></div></li>`
  );
}
