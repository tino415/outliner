import { isUnderShortcuts } from "./keyTree";
import { isUnderClients } from "./clientRules";
import { queryViewShown } from "./queryView";
import {
  Doc,
  ItemId,
  ROOT,
  descendantCount,
  duplicate,
  foldableInside,
  isFoldable,
  indent,
  insertShownChild,
  liftNoteProperties,
  liftTags,
  privateKeyOf,
  indexInParent,
  insertChild,
  isReadOnly,
  readOnlyNotice,
  isBlank,
  isDescendant,
  isExpanded,
  isShown,
  isPrivateItem,
  privateRootAbove,
  mergeInto,
  moveDown,
  moveTo,
  moveUp,
  newChildIndex,
  outdent,
  remove,
  setCollapsed,
  setCollapsedEverywhere,
  setItemProperty,
  setNote,
  setText,
  shownChildren,
  split,
  toggleCompleted,
  tagsOf,
  tagsProperty,
  distinctTags,
  withTagAdded,
  withTagRemoved,
} from "./model";
import { Caret } from "./store";
import { Candidate, findItems } from "./search";
import { PaletteOption, openPalette } from "./palette";
import { keepFile } from "./deviceFiles";
import { nameOfFile, typeFromName } from "./fileItems";
import { choosePrivacy } from "./privateItems";
import { chooseProperty, chooseValue } from "./propertyPicker";
import { pickDate } from "./datePicker";
import { pickLink } from "./linkPicker";
import { openSlashCommands } from "./slashCommands";
import { isKindName, kindOf, kindPrefixLength, kindsIn, withKind } from "./kinds";
import { itemLabel, plainText, renderCode, renderNote, renderTextOf, shortLabel } from "./inline";
import { isFileItem, typeOf } from "./nodeTypes";
import { queryOf } from "./query";
import { NO_LANGUAGE, codeNodeOf, hasCodeBlock, languagesIn, liftFencedNotes, moveCodeBlocksToChildren, typedFenceLanguage, withCode, withLanguage, withoutCodeType } from "./codeNodes";
import { shownNote } from "./noteEditor";
import { privateHolderOf, referenceTo, resolveReference } from "./references";
import { isInCode, isSealed, sealedKeyOf } from "./notes";
import { bearsOnAShape, isCheckRow, isChecksItem, problemWith, refusedInNote, startsAValidType, typePartOf } from "./checks";
import { isMirror, liveMirrorTarget, mirrorHere } from "./mirrors";
import { InsertList, detailOf, ensureInsertLists, inSettings, insertListsFor, insertPick, listProblem, picksOf } from "./insertLists";
import { isCaretOnFirstLine, isCaretOnLastLine, caretRect, offsetAtPoint, select, selectionIn } from "./caret";
import { redrawAfterPause, redrawNow } from "./diagrams";
import { graft, noteListsToChildren, parseIndentedText } from "./transfer";
import { MAX_TITLE_LENGTH, TITLE_COUNTER_FROM } from "./writingRules";
import { bindingFor, bindingForKeys } from "./keys";
import { Focus, commitAndRender, commitShownEdit, doc, filter, refusalOf, state, ui } from "./app";
import { refusedAsKept, refusedAsReadOnly } from "./bookmarking";
import { clearSelection, focusAfterRemoving, markItem, paintSelection, rowsAround, selectWholePage, startSelection } from "./selection";
import { tagsIn } from "./completion";
import { setQuery, zoomTo } from "./navigation";
import { END, drawTitle, editorFor, focusCaret, itemElementFor, render, replayAnimation, rowShowsOpenedNote, textEditorFor, titleFor, treeEditors } from "./render";
import { toast, toastWithUndo } from "./chrome";
import { refreshAfterNoteEdit } from "./columns";
import { boardShown, filterForMoving, foldShows, foldsInsideShow, isColumn, isCard, joinStaysInColumn, moveSideways, otherColumns, pageAbove, showShapeProblemsOnBoard } from "./board";
import { onceThePressHasClicked } from "./clicks";
import { Across, nodeAcross, nodesShownUnder, sidewaysShown } from "./sideways";
import { mapDrawsChildrenOf } from "./mapView";

const notesEdited = new Set<ItemId>();

/** True when it took over the input: text past the limit is cut to what fits, or refused when nothing fits. */
function keepTitleWithinLimit(event: InputEvent, editor: HTMLElement): boolean {
  if (!event.inputType.startsWith("insert") || event.inputType === "insertCompositionText") return false;
  const inserted = (event.data ?? event.dataTransfer?.getData("text/plain") ?? "").replace(/\s*\n\s*/g, " ");
  const length = (editor.textContent ?? "").length;
  const replaced = window.getSelection()?.toString().length ?? 0;
  const room = Math.max(MAX_TITLE_LENGTH, length) - (length - replaced);
  if (inserted.length <= room) return false;
  toast(`A title stops at ${MAX_TITLE_LENGTH} characters: ${length - replaced + room} of ${MAX_TITLE_LENGTH} used`);
  if (room > 0) document.execCommand("insertText", false, inserted.slice(0, room));
  return true;
}

function showTitleCounter(editor: HTMLElement, length: number): void {
  if (length < TITLE_COUNTER_FROM) delete editor.dataset.count;
  else editor.dataset.count = `${length}/${MAX_TITLE_LENGTH}`;
}

export function bindEditorEvents(): void {
  let caretBeforeInput: Caret | null = null;

  document.addEventListener("beforeinput", (event) => {
    const editor = editorOf(event.target);
    if (!editor) return;
    caretBeforeInput = caretNow();
    if (handledAsKey(event, editor) || startsNoValidType(event, editor)) event.preventDefault();
    else if (isReadOnlyEditor(editor) && !/^insert(Paragraph|LineBreak|CompositionText)/.test(event.inputType)) {
      event.preventDefault();
      toast(readOnlyNotice(editor.dataset.id!));
    } else if (!isNoteEditor(editor) && keepTitleWithinLimit(event as InputEvent, editor)) event.preventDefault();
  });

  document.addEventListener("input", (event) => {
    const editor = editorOf(event.target);
    if (!editor) return;
    const id = editor.dataset.id!;
    const value = editor.textContent ?? "";
    if (isReadOnlyEditor(editor)) return void putBackReadOnly(editor, caretBeforeInput);
    if (isCodeEditor(editor)) {
      commitShownEdit(setNote(doc(), id, value), id, caretBeforeInput, `${id}:note`);
      const drawable = drawableOf(editor);
      if (drawable) redrawAfterPause(drawable);
    } else if (isNoteEditor(editor)) {
      notesEdited.add(id);
      commitShownEdit(setNote(doc(), id, value), id, caretBeforeInput, `${id}:note`);
    } else {
      commitShownEdit(setText(doc(), id, value), id, caretBeforeInput, id);
      if (id === state.zoom) document.title = titleFor(id);
      editor.classList.toggle("empty", value === "");
      showTitleCounter(editor, value.length);
    }
    const context = editorContext(editor);
    const before = value.slice(0, context.start);
    if (isCodeEditor(editor)) return;
    if (startsAQuote(event as InputEvent, context, value)) return void turnIntoQuote(id);
    if ((event as InputEvent).data === "[" && before.endsWith("[[") && !(context.inNote && isInCode(before))) pickReference(context, 2);
    if ((event as InputEvent).data === "!" && before.endsWith("!!") && !(context.inNote && isInCode(before))) pickDateAt(context, 2);
    if ((event as InputEvent).data === "/" && !context.inNote && before.endsWith("/") && startsAWord(before.slice(0, -1)) && !inInlineCode(before)) openSlashCommands(context);
  });

  document.addEventListener("focusout", (event) => {
    if (document.activeElement === event.target) return;
    if (!editorOf(event.relatedTarget)) {
      ui.toolbar.classList.remove("active");
      clearFocusedRow();
    }
    const editor = editorOf(event.target);
    if (editor && isCodeEditor(editor)) return void leaveCodeEditor(editor);
    if (editor && isNoteEditor(editor)) {
      dropTrailingBlankLines(editor.dataset.id!);
      liftTypedProperties(editor.dataset.id!);
    }
    if (editor) liftTypedLists(editor.dataset.id!);
    if (editor) liftTypedTags(editor.dataset.id!);
    if (editor) liftTypedCode(editor.dataset.id!);
    if (editor) showReasonsOnceLeft(editor.dataset.id!);
    const item = editor && doc().items[editor.dataset.id!];
    if (!editor || !item || isMirrorText(editor)) return;
    if (isNoteEditor(editor) && codeNodeOf(item)) return renderAfterThisEvent();
    if (editor === ui.title) drawTitle(item);
    else editor.innerHTML = isNoteEditor(editor) ? renderNote(item.note) : renderTextOf(item);
    if (isNoteEditor(editor)) refreshAfterNoteEdit();
    if (isNoteEditor(editor) && item.note === "") {
      state.openNotes.delete(item.id);
      editor.hidden = true;
    }
  });

  document.addEventListener("focusin", (event) => {
    const editor = editorOf(event.target);
    ui.toolbar.classList.toggle("active", Boolean(editor));
    clearFocusedRow();
    editor?.closest(".row")?.classList.add("focused");
  });

  document.addEventListener("keydown", (event) => {
    const editor = editorOf(event.target);
    if (!editor || event.isComposing) return;
    const binding = bindingFor(event, "editor");
    if (binding && binding.run(editorContext(editor)) !== false) event.preventDefault();
  });

  document.addEventListener("mousedown", (event) => {
    const target = event.target as HTMLElement;
    if (pressesDrawingOfFocusedCode(target)) return event.preventDefault();
    const editor = editorOf(target);
    const clickedRow = editor && inSelectableRows(editor) && !isNoteEditor(editor) ? editor : null;
    if (event.shiftKey && clickedRow && shiftClickRow(clickedRow)) return event.preventDefault();
    if (!target.closest("#toolbar, #toast, #palette, .item.marked > .row .prop-chip")) clearSelection();
    if (!editor || document.activeElement === editor) return;
    if (target.closest("a.link, .tag, .kind, .ref, .date")) event.preventDefault();
    else if (isNoteEditor(editor) && editor.querySelector(".prop-line")) placeCaretBeforeLinesAppear(event, editor);
  });

  document.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const editor = editorOf(target);
    if (state.selection) return;
    const codeWithLanguage = target.closest(".code-language")?.parentElement?.querySelector<HTMLElement>(".note[data-id]");
    if (codeWithLanguage) return pickCodeLanguage(codeWithLanguage.dataset.id!);
    const drawnCode = target.closest(".drawable > .diagram")?.parentElement?.querySelector<HTMLElement>(":scope > .note[data-id]");
    if (drawnCode) return openDrawnCode(drawnCode);
    if (editor && isMirrorText(editor)) return openMirrored(editor.dataset.id!);
    if (!editor || document.activeElement === editor) return;
    const link = target.closest<HTMLAnchorElement>("a.link");
    const tag = target.closest<HTMLElement>(".tag");
    const kind = target.closest<HTMLElement>(".kind");
    const reference = target.closest<HTMLElement>(".ref");
    const date = target.closest<HTMLElement>(".date");
    if (link) {
      event.preventDefault();
      window.open(link.href, "_blank", "noopener");
    } else if (kind) {
      setQuery(`${kind.dataset.kind!}:`);
    } else if (tag) {
      setQuery(tag.dataset.tag!);
    } else if (reference) {
      followReference(reference.dataset.ref!);
    } else if (date) {
      changeDate(editor, date);
    }
  });

  document.addEventListener("paste", (event) => {
    const editor = editorOf(event.target);
    if (editor && isReadOnlyEditor(editor)) {
      event.preventDefault();
      toast(readOnlyNotice(editor.dataset.id!));
      return;
    }
    const files = [...(event.clipboardData?.files ?? [])];
    if (editor && files.length > 0) {
      event.preventDefault();
      attachFilesTo(editor.dataset.id!, files.map(namedAsPasted), noteSpotOf(editor));
      return;
    }
    const text = event.clipboardData?.getData("text/plain") ?? "";
    if (!editor || isNoteEditor(editor)) return;
    if (pastesAsItems(text)) {
      event.preventDefault();
      return pasteLines(editor.dataset.id!, text);
    }
    const refusal = refusalOfPastedLine(editorContext(editor), text);
    if (!refusal) return;
    event.preventDefault();
    toast(refusal);
  });

  for (const outline of [ui.tree, ui.board]) {
    outline.addEventListener("click", (event) => {
      const toggle = (event.target as HTMLElement).closest<HTMLElement>(".toggle");
      if (toggle) toggleFold(toggle.closest<HTMLElement>(".item")!.dataset.id!);
    });
    outline.addEventListener("dragover", (event) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    });
    outline.addEventListener("drop", (event) => {
      const files = [...(event.dataTransfer?.files ?? [])];
      const item = (event.target as HTMLElement).closest<HTMLElement>(".item");
      if (files.length === 0 || !item) return;
      event.preventDefault();
      attachFilesTo(item.dataset.id!, files);
    });
  }
}

/** One line goes into the text it is pasted in, unless it is a file, which only an item can be. */
function pastesAsItems(text: string): boolean {
  return text.includes("\n") || (text.includes("](file:") && Object.values(parseIndentedText(text).items).some((item) => item.fileFrom));
}

/** A pasted line that turns a right child wrong is refused; typed letters are not, since a half-typed link is wrong on its way. */
function refusalOfPastedLine({ editor, id, start, end }: EditorContext, line: string): string | null {
  const title = editor.textContent ?? "";
  return refusalOf(setText(doc(), id, title.slice(0, start) + line + title.slice(end)));
}

/** A browser hands over a copied picture as image.png. */
function namedAsPasted(file: File): File {
  return file.name === "image.png" ? new File([file], "pasted.png", { type: file.type }) : file;
}

/** Where in which note the files were attached from, so their links land there even when focus has moved on. */
interface NoteSpot {
  id: ItemId;
  offset: number;
}

function noteSpotOf(editor: HTMLElement | null): NoteSpot | undefined {
  if (!editor || !isNoteEditor(editor) || isCodeEditor(editor)) return undefined;
  return { id: editor.dataset.id!, offset: selectionIn(editor)?.start ?? (editor.textContent ?? "").length };
}

export function attachFilesTo(id: ItemId, files: File[], linkAt?: NoteSpot): void {
  if (!doc().items[id]) return;
  if (isReadOnly(id, "children")) return void toast(readOnlyNotice(id));
  const first = newChildIndex(doc(), id);
  let next = setCollapsed(doc(), id, false);
  const attached = files.map((file, index) => {
    const type = file.type || typeFromName(file.name);
    const name = nameOfFile(file.name, type);
    const added = insertChild(next, id, first + index, name);
    next = setItemProperty(added.doc, added.id, "type", "file");
    return { id: added.id, file, type, reference: referenceTo(added.id, name) };
  });
  const refusal = refusalOf(next);
  if (refusal) return void toast(refusal);
  const kept = attached.map((each) => keepFile(each.id, each.file, each.type));
  const references = attached.map((each) => each.reference);
  const noted = linkAt && next.items[linkAt.id] && !isReadOnly(linkAt.id, "note") ? linkAtSpot(next, linkAt, references.join(" ")) : null;
  const before = doc();
  commitAndRender(noted?.doc ?? next, noted ? noted.caret : caretNow());
  if (doc() !== before) void sayAttached(files, kept);
}

/** A file that could not be stored has a notice of its own. */
async function sayAttached(files: File[], kept: Promise<boolean>[]): Promise<void> {
  if ((await Promise.all(kept)).includes(false)) return;
  toast(files.length === 1 ? `Attached ${nameOfFile(files[0].name, files[0].type)}` : `Attached ${files.length} files`);
}

function linkAtSpot(next: Doc, spot: NoteSpot, text: string): { doc: Doc; caret: Caret | null } {
  const note = next.items[spot.id].note;
  const at = Math.min(spot.offset, note.length);
  const typingThere = caretNow()?.id === spot.id && caretNow()?.inNote;
  return {
    doc: setNote(next, spot.id, note.slice(0, at) + text + note.slice(at)),
    caret: typingThere ? { id: spot.id, offset: at + text.length, inNote: true } : caretNow(),
  };
}

export function pickFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement("input"), { type: "file", multiple: true });
    input.addEventListener("change", () => resolve([...(input.files ?? [])]));
    input.click();
  });
}

/** `:key: value` lines typed into a note become properties once the note is left (doc/adr/0032). */
function liftTypedProperties(id: ItemId): void {
  if (!/^[ \t]*:[\p{L}\p{N}_-]+:/mu.test(doc().items[id]?.note ?? "")) return;
  setTimeout(() => {
    const refused = refusedInNote(doc(), id);
    const lifted = liftNoteProperties(doc(), [id], (each, key, value) => problemWith(doc(), each, key, value) !== null);
    if (lifted !== doc()) commitAndRender(lifted, caretNow());
    if (refused.length > 0) toast(refused[0]);
  });
}

/** List lines and headings typed into a note become child items once the note is left; a note only opened is left as it was. */
function liftTypedLists(id: ItemId): void {
  if (!notesEdited.has(id)) return;
  setTimeout(() => {
    if (editorOf(document.activeElement)?.dataset.id === id) return;
    notesEdited.delete(id);
    const lifted = noteListsToChildren(doc(), id);
    if (lifted === doc()) return;
    if (lifted.items[id].note === "") state.openNotes.delete(id);
    commitAndRender(lifted, caretNow());
  });
}

/** `#tag` words typed into a title or note become the tags property once the item is left. */
function liftTypedTags(id: ItemId): void {
  setTimeout(() => {
    if (editorOf(document.activeElement)?.dataset.id === id) return;
    const lifted = liftTags(doc(), [id]);
    if (lifted === doc()) return;
    if (lifted.items[id].note === "") state.openNotes.delete(id);
    commitAndRender(lifted, caretNow());
  });
}

/** A note left as one closed fenced block becomes a code node, after its tags and property lines are lifted (doc/adr/0114). */
function liftTypedCode(id: ItemId): void {
  setTimeout(() => {
    if (editorOf(document.activeElement)?.dataset.id === id) return;
    const lifted = liftFencedNotes(doc(), [id]);
    if (lifted !== doc()) commitAndRender(lifted, caretNow());
  });
}

/** A tag picked from completion goes to the property at once, leaving the caret where the tag was. */
export function liftTagPickedAt(id: ItemId, offset: number): void {
  const lifted = liftTags(doc(), [id]);
  if (lifted === doc()) return;
  const active = editorOf(document.activeElement);
  if (!active) return void commitAndRender(lifted, null);
  const inNote = isNoteEditor(active);
  const length = (inNote ? lifted.items[id].note : lifted.items[id].text).length;
  commitAndRender(lifted, { id, offset: Math.min(offset, length), inNote });
}

function dropTrailingBlankLines(id: ItemId): void {
  const note = doc().items[id]?.note;
  if (note === undefined) return;
  const trimmed = note.replace(/(\n[ \t]*)+$/, "").replace(/^[ \t]+$/, "");
  if (trimmed !== note) commitShownEdit(setNote(doc(), id, trimmed), id, null);
}

/**
 * Virtual keyboards often report Enter and Backspace as an "Unidentified"
 * keydown, so the key bindings never see them. The input they are about to
 * cause still says what was meant.
 */
const keysMeantBy: Record<string, string> = {
  insertParagraph: "Enter",
  insertLineBreak: "Shift+Enter",
  deleteContentBackward: "Backspace",
};

/** In the type part of a check, a typed character that starts no valid type is refused; pasted text is let in and shows red. */
function startsNoValidType(event: InputEvent, editor: HTMLElement): boolean {
  if (event.inputType !== "insertText" || !event.data || isNoteEditor(editor)) return false;
  const item = doc().items[editor.dataset.id!];
  if (!item?.parent || !isChecksItem(doc().items[item.parent])) return false;
  const caret = selectionIn(editor);
  if (!caret) return false;
  const after = item.text.slice(0, caret.start) + event.data + item.text.slice(caret.end);
  const part = typePartOf(after);
  if (!part || caret.start < part.typeStart - 1) return false;
  return !startsAValidType(part.key, after.slice(part.typeStart).trimStart());
}

function handledAsKey(event: InputEvent, editor: HTMLElement): boolean {
  if (insertingText) return false;
  const keys = keysMeantBy[event.inputType];
  const binding = keys ? bindingForKeys(keys, "editor") : null;
  if (!binding) return false;
  const context = editorContext(editor);
  if (event.inputType === "insertLineBreak" && context.inNote) return false;
  return binding.run(context) !== false;
}

let insertingText = false;

/**
 * Types `text` at the caret the way the keyboard would, so it reaches the
 * input handler. Chrome turns a "\n" inside inserted text into a new `<div>`,
 * which `textContent` does not count, so line breaks go in as line breaks;
 * they must not run the Shift-Enter binding on the way.
 */
export function insertText(text: string): void {
  insertingText = true;
  try {
    text.split("\n").forEach((line, index) => {
      if (index > 0) document.execCommand("insertLineBreak");
      if (line) document.execCommand("insertText", false, line);
    });
  } finally {
    insertingText = false;
  }
}

export function shiftClickRow(row: HTMLElement): boolean {
  const focused = editorOf(document.activeElement);
  if (state.selection) {
    const { marked, ...kept } = state.selection;
    state.selection = { ...kept, head: row.dataset.id! };
    paintSelection();
    return true;
  }
  if (!focused) {
    (document.activeElement as HTMLElement | null)?.blur();
    startSelection(row.dataset.id!, row.dataset.id!);
    return true;
  }
  if (inSelectableRows(focused) && focused !== row) {
    startSelection(focused.dataset.id!, row.dataset.id!);
    return true;
  }
  return false;
}

function inSelectableRows(element: HTMLElement): boolean {
  return ui.tree.contains(element) || ui.board.contains(element);
}

export function editorOf(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof HTMLElement)) return null;
  if (target.closest(".att-video")) return null;
  return target.closest<HTMLElement>(".text[data-id], .note[data-id]");
}

function isNoteEditor(editor: HTMLElement): boolean {
  return editor.classList.contains("note");
}

function isCodeEditor(editor: HTMLElement): boolean {
  return editor.classList.contains("code");
}

function leaveCodeEditor(editor: HTMLElement): void {
  const item = doc().items[editor.dataset.id!];
  const code = item && codeNodeOf(item);
  if (!code) return renderAfterThisEvent();
  if (editor.textContent !== shownNote(item)) editor.innerHTML = renderCode(code.code);
  const drawable = drawableOf(editor);
  if (drawable) redrawNow(drawable);
}

function drawableOf(editor: HTMLElement): HTMLElement | null {
  return editor.classList.contains("diagram-code") ? editor.parentElement : null;
}

/** A press on the drawing under open code would take the focus, hide the code and move the drawing under the pointer. */
function pressesDrawingOfFocusedCode(target: HTMLElement): boolean {
  const code = target.closest(".code-wrap.drawable > .diagram")?.parentElement?.querySelector(":scope > .diagram-code");
  return Boolean(code) && code === document.activeElement;
}

/** A click on a drawing shows its code, with the caret at its end. */
function openDrawnCode(editor: HTMLElement): void {
  if (document.activeElement === editor) return;
  editor.focus({ preventScroll: true });
  select(editor, (editor.textContent ?? "").length);
}

function renderAfterThisEvent(): void {
  queueMicrotask(() => render(null));
}

/** Query rows show no shape, and drawing them anew would take the focus from the one entered. */
function showReasonsOnceLeft(id: ItemId): void {
  if ([isUnderShortcuts, isCheckRow, isUnderClients].some((showsItsReason) => showsItsReason(doc(), id))) unlessAPickerOpens(() => render(null));
  else if (boardShown()) unlessAPickerOpens(() => onceThePressHasClicked(() => showShapeProblemsOnBoard(id)));
  else if (!ui.tree.hidden && bearsOnAShape(doc(), id)) unlessAPickerOpens(() => onceThePressHasClicked(() => render(null)));
}

/** What is picked goes into the editor that was left, so its row stays as it is until then. */
function unlessAPickerOpens(draw: () => void): void {
  queueMicrotask(() => {
    if (!document.querySelector("dialog[open]")) draw();
  });
}

function isReadOnlyEditor(editor: HTMLElement): boolean {
  return isReadOnly(editor.dataset.id!, isNoteEditor(editor) ? "note" : "title");
}

function putBackReadOnly(editor: HTMLElement, caret: Caret | null): void {
  const item = doc().items[editor.dataset.id!];
  editor.innerHTML = isCodeEditor(editor) ? renderCode(shownNote(item)) : isNoteEditor(editor) ? renderNote(item.note) : renderTextOf(item);
  if (caret) focusCaret(caret);
  toast(readOnlyNotice(item.id));
}

function isMirrorText(editor: HTMLElement): boolean {
  return editor.classList.contains("mirror-text");
}

function openMirrored(mirror: ItemId): void {
  const target = liveMirrorTarget(doc(), mirror);
  if (target) zoomTo(target);
}

/**
 * Focusing a note reveals property lines the column view hides, which moves
 * the text under the pointer. The caret goes where the click was, measured
 * before anything moves.
 */
function placeCaretBeforeLinesAppear(event: MouseEvent, note: HTMLElement): void {
  const offset = offsetAtPoint(note, event.clientX, event.clientY);
  if (offset === null) return;
  event.preventDefault();
  note.focus({ preventScroll: true });
  select(note, offset);
}

function clearFocusedRow(): void {
  for (const outline of [ui.tree, ui.board]) outline.querySelector(".row.focused")?.classList.remove("focused");
}

export interface EditorContext {
  editor: HTMLElement;
  id: ItemId;
  inNote: boolean;
  isTitle: boolean;
  inListing: boolean;
  start: number;
  end: number;
  length: number;
  atStart: boolean;
  atEnd: boolean;
}

export function editorContext(editor: HTMLElement): EditorContext {
  const length = (editor.textContent ?? "").length;
  const { start, end } = selectionIn(editor) ?? { start: length, end: length };
  return {
    editor,
    id: editor.dataset.id!,
    inNote: isNoteEditor(editor),
    isTitle: editor === ui.title || editor === ui.titleNote,
    inListing: ui.listing.contains(editor),
    start,
    end,
    length,
    atStart: start === 0 && end === 0,
    atEnd: start === length && end === length,
  };
}

export function caretNow(): Caret | null {
  const editor = editorOf(document.activeElement);
  if (!editor) return null;
  return { id: editor.dataset.id!, offset: selectionIn(editor)?.start ?? 0, inNote: isNoteEditor(editor) };
}

// ---- editing actions ------------------------------------------------------------

type Action = (c: EditorContext) => boolean | void;

/**
 * Joining moves text, note and children into `target`. Only what is under a
 * private item is sealed, not the private item's own headline, so a join
 * that takes something out of there would send it in plain (doc/adr/0029).
 */
function refusedAsPrivate(source: ItemId, target: ItemId): boolean {
  const root = privateRootAbove(doc(), source);
  const publishes = isPrivateItem(doc(), source) || (root !== null && (target === root || !isDescendant(doc(), target, root)));
  if (publishes) toast("Joining would take this out of a private item; move it, or make the item public first");
  return publishes;
}

/** The properties of an item joined into another, which go with it: "effort 1h, kcal 300", or "" for none. */
function propertiesLeftBy(id: ItemId): string {
  return Object.entries(doc().items[id]?.properties ?? {})
    .map(([key, value]) => `${key} ${value}`)
    .join(", ");
}

/** Actions on a row of the outline; on the page title they do nothing. */
const onItem =
  (run: Action): Action =>
  (c) => {
    if (!c.isTitle) return run(c);
  };

/** Actions that change where an item sits; on the page title and in a query view, which shows items from all over, they do nothing. */
const inPlace =
  (run: Action): Action =>
  (c) => {
    if (!c.isTitle && !c.inListing) return run(c);
  };

export const actions = {
  enter(c: EditorContext): void {
    if (c.inNote) {
      const before = (c.editor.textContent ?? "").slice(0, c.start);
      const indentation = inCodeBlock(c) ? /[ \t]*/.exec(before.slice(before.lastIndexOf("\n") + 1))![0] : "";
      insertText("\n" + indentation);
      return;
    }
    if (isMirrorText(c.editor)) return openMirrored(c.id);
    if (c.inListing || (c.isTitle && queryViewShown())) return actions.blur(c);
    if (c.isTitle || isColumn(c.id)) {
      if (refusedAsReadOnly([c.id], "children")) return;
      const created = insertShownChild(doc(), c.id, 0);
      commitAndRender(created.doc, startOf(created.id));
      return;
    }
    const fenced = typedFenceLanguage(doc().items[c.id]);
    if (fenced !== null) return turnIntoCodeNode(c.id, fenced);
    let current = doc();
    if (c.end > c.start && refusedAsReadOnly([c.id], "title")) return;
    if (c.end > c.start) {
      const text = current.items[c.id].text;
      current = setText(current, c.id, text.slice(0, c.start) + text.slice(c.end));
    }
    const item = current.items[c.id];
    const onBoard = boardShown();
    const isLastEmptyNested =
      !onBoard && isBlank(item) && item.parent !== state.zoom && shownChildren(current, item.parent!, filter()).at(-1) === c.id;
    if (isLastEmptyNested) {
      commitAndRender(outdent(current, c.id, state.zoom), startOf(c.id));
      return;
    }
    const result = split(current, c.id, c.start, filter(), !onBoard && mapDrawsChildrenOf(c.id) && isExpanded(current, c.id, filter()));
    if (result.doc === current && refusedAsReadOnly([c.id], "title")) return;
    commitAndRender(result.doc, startOf(result.focus));
  },

  toggleNote(c: EditorContext): void {
    if (c.inNote) {
      focusCaret({ id: c.id, offset: END });
      return;
    }
    state.openNotes.add(c.id);
    const note = editorFor(c.id, "note");
    if (!note) return;
    note.hidden = false;
    rowShowsOpenedNote(c.id);
    focusCaret({ id: c.id, offset: END, inNote: true });
  },

  backspace(c: EditorContext): boolean | void {
    if (!c.atStart || c.isTitle) return false;
    if (c.inNote) {
      if (isCodeEditor(c.editor) && c.length === 0) return dropEmptyCode(c.id);
      if (doc().items[c.id].note !== "") return false;
      actions.toggleNote(c);
      return;
    }
    if (c.inListing) return false;
    const previous = neighbourEditor(c.editor, -1);
    if (isBlank(doc().items[c.id])) {
      if (refusedAsKept([c.id])) return;
      const target = previous ?? neighbourEditor(c.editor, 1);
      if (target) commitAndRender(remove(doc(), c.id), { id: target.dataset.id!, offset: previous ? END : 0 });
      return;
    }
    if (!previous || previous === ui.title || !joinStaysInColumn(c.id, previous.dataset.id!)) return;
    if (refusedAsKept([c.id, previous.dataset.id!])) return;
    if (joinedBesideFile(c.id, previous.dataset.id!)) return;
    if (refusedAsPrivate(c.id, previous.dataset.id!)) return;
    const merged = mergeInto(doc(), c.id, previous.dataset.id!);
    const dropped = propertiesLeftBy(c.id);
    commitAndRender(merged.doc, { id: previous.dataset.id!, offset: merged.offset });
    if (dropped) toastWithUndo(`Removed ${dropped}`);
  },

  deleteForward(c: EditorContext): boolean | void {
    if (c.inNote || c.isTitle || c.inListing || !c.atEnd) return false;
    const next = neighbourEditor(c.editor, 1);
    if (!next || !joinStaysInColumn(next.dataset.id!, c.id)) return;
    if (refusedAsKept([next.dataset.id!, c.id])) return;
    if (joinedBesideFile(next.dataset.id!, c.id)) return;
    if (refusedAsPrivate(next.dataset.id!, c.id)) return;
    const merged = mergeInto(doc(), next.dataset.id!, c.id);
    const dropped = propertiesLeftBy(next.dataset.id!);
    commitAndRender(merged.doc, { id: c.id, offset: merged.offset });
    if (dropped) toastWithUndo(`Removed ${dropped}`);
  },

  arrowUp(c: EditorContext): boolean | void {
    if (c.inNote || !isCaretOnFirstLine(c.editor)) return false;
    if (sidewaysShown()) return focusNodeAcross(c, "up");
    const previous = neighbourEditor(c.editor, -1);
    if (!previous) return false;
    focusAtX(previous, caretX(c.editor), "bottom");
  },

  arrowDown(c: EditorContext): boolean | void {
    if (c.inNote || !isCaretOnLastLine(c.editor)) return false;
    if (sidewaysShown()) return focusNodeAcross(c, "down");
    const next = neighbourEditor(c.editor, 1);
    if (!next) return false;
    focusAtX(next, caretX(c.editor), "top");
  },

  nextItem(c: EditorContext): boolean | void {
    if (sidewaysShown()) return focusNodeAcross(c, "down");
    const next = neighbourEditor(c.editor, 1);
    if (!next) return false;
    focusAtX(next, caretX(c.editor), "top");
  },

  previousItem(c: EditorContext): boolean | void {
    if (sidewaysShown()) return focusNodeAcross(c, "up");
    const previous = neighbourEditor(c.editor, -1);
    if (!previous) return false;
    focusAtX(previous, caretX(c.editor), "bottom");
  },

  forwardChar(c: EditorContext): void {
    if (c.atEnd) actions.arrowRight(c);
    else select(c.editor, Math.min(c.end + 1, c.length));
  },

  backwardChar(c: EditorContext): void {
    if (c.atStart) actions.arrowLeft(c);
    else select(c.editor, Math.max(c.start - 1, 0));
  },

  startOfItem(c: EditorContext): void {
    select(c.editor, lineAround(c).start);
  },

  endOfItem(c: EditorContext): void {
    select(c.editor, lineAround(c).end);
  },

  arrowLeft(c: EditorContext): boolean | void {
    if (c.inNote || !c.atStart) return false;
    if (sidewaysShown()) return focusNodeAcross(c, "left");
    const previous = neighbourEditor(c.editor, -1);
    if (!previous) return false;
    focusCaret({ id: previous.dataset.id!, offset: END });
  },

  arrowRight(c: EditorContext): boolean | void {
    if (c.inNote || !c.atEnd) return false;
    if (sidewaysShown()) return focusNodeAcross(c, "right");
    const next = neighbourEditor(c.editor, 1);
    if (!next) return false;
    focusCaret(startOf(next.dataset.id!));
  },

  indent(c: EditorContext): void {
    if (inCodeBlock(c)) insertText("  ");
    else if (!c.isTitle && !c.inListing && mapDrawsChildrenOf(c.id) && !refusedAsKept([c.id])) commitAndRender(indent(doc(), c.id, filter()), keepCaret(c));
  },

  outdent(c: EditorContext): void {
    if (inCodeBlock(c)) takeBackIndentation(c);
    else if (!c.isTitle && !c.inListing) commitAndRender(outdent(doc(), c.id, state.zoom), keepCaret(c));
  },

  toColumn(c: EditorContext, direction: -1 | 1): void {
    if (inCodeBlock(c)) return direction === 1 ? insertText("  ") : takeBackIndentation(c);
    if (!c.isTitle) moveSideways(c.id, direction, keepCaret(c));
  },

  codeBlock(c: EditorContext): void {
    const item = doc().items[c.id];
    if (codeNodeOf(item)) return turnIntoOrdinaryItem(c.id);
    if (c.id !== ROOT && item.text === "" && item.note === "" && item.children.length === 0) return turnIntoCodeNode(c.id, "");
    if (c.inListing) return;
    if (refusedAsReadOnly([c.id], "children")) return;
    const created = insertChild(setCollapsed(doc(), c.id, false), c.id, newChildIndex(doc(), c.id));
    commitAndRender(withCode(created.doc, created.id, { language: "", code: "" }), { id: created.id, offset: 0, inNote: true });
  },

  codeLanguage(c: EditorContext): void {
    if (!codeNodeOf(doc().items[c.id])) return void toast("This item is not a code block");
    pickCodeLanguage(c.id);
  },

  codeToChildren(c: EditorContext): void {
    if (!hasCodeBlock(doc().items[c.id])) return void toast("This note has no code block");
    if (refusedAsReadOnly([c.id], "note") || refusedAsReadOnly([c.id], "children")) return;
    commitAndRender(moveCodeBlocksToChildren(doc(), c.id), { id: c.id, offset: END });
  },

  moveUp: inPlace((c) => commitAndRender(moveUp(doc(), c.id, filterForMoving(c.id)), keepCaret(c))),

  moveDown: inPlace((c) => commitAndRender(moveDown(doc(), c.id, filterForMoving(c.id)), keepCaret(c))),

  quote: (c: EditorContext) => toggleQuote(c),

  query: (c: EditorContext) => toggleQuery(c),

  complete: onItem((c) => {
    if (refusedAsReadOnly([c.id], "completed")) return;
    const next = toggleCompleted(doc(), c.id);
    const { before, after } = rowsAround([c.id]);
    commitAndRender(next, [keepCaret(c), ...startsOf(after, before)]);
    if (!isShown(next, c.id, filter())) toastWithUndo("Completed and hidden");
  }),

  duplicate: onItem((c) => {
    if (refusedAsReadOnly([doc().items[c.id].parent!], "children")) return;
    const result = duplicate(doc(), c.id);
    commitAndRender(result.doc, { id: result.id, offset: c.start });
  }),

  deleteItem: onItem((c) => {
    if (refusedAsKept([c.id])) return;
    const item = doc().items[c.id];
    const hidden = descendantCount(doc(), c.id);
    commitAndRender(remove(doc(), c.id), focusAfterRemoving([c.id]));
    const label = item.text.trim() ? `“${shortLabel(item.text, 32)}”` : "Item";
    toastWithUndo(hidden > 0 ? `${label} and ${hidden} more deleted` : `${label} deleted`);
  }),

  collapse: inPlace((c) => {
    if (!state.results && foldShows(c.id)) commitAndRender(setCollapsed(doc(), c.id, true), keepCaret(c));
  }),

  expand: inPlace((c) => {
    if (state.results || !foldShows(c.id)) return;
    commitAndRender(setCollapsed(doc(), c.id, false), keepCaret(c));
    animateOpening(c.id);
  }),

  toggleFold: inPlace((c) => {
    if (isFoldable(doc().items[c.id]) && foldShows(c.id)) toggleFold(c.id);
  }),

  collapseInside: inPlace((c) => foldEverythingInside(c, true)),
  expandInside: inPlace((c) => foldEverythingInside(c, false)),
  toggleInside: inPlace((c) => foldEverythingInside(c, collapsesInsideNext(c.id))),

  newFirstChild: inPlace((c) => {
    if (refusedAsReadOnly([c.id], "children")) return;
    const created = insertShownChild(doc(), c.id, 0);
    commitAndRender(created.doc, startOf(created.id));
  }),

  upToParent: onItem((c) => {
    if (c.inNote) focusCaret({ id: c.id, offset: 0 });
    else focusCaret({ id: doc().items[c.id].parent ?? state.zoom, offset: 0 });
  }),

  zoomIn: onItem((c) => zoomTo(c.id, { id: c.id, offset: c.start })),

  zoomOut(c: EditorContext): void {
    if (state.zoom === ROOT) return;
    const former = state.zoom;
    zoomTo(pageAbove(former), { id: former, offset: c.isTitle ? c.start : 0 });
  },

  bold(c: EditorContext): void {
    wrapSelection(c, "**");
  },

  italic(c: EditorContext): void {
    wrapSelection(c, "*");
  },

  code(c: EditorContext): void {
    wrapSelection(c, "`");
  },

  insertReference(c: EditorContext): void {
    pickReference(c, 0);
  },

  mirrorHere: inPlace((c) => {
    if (c.inNote) return;
    const at = c.id;
    const item = doc().items[at];
    if (refusedAsReadOnly([isBlank(item) ? at : item.parent!], "children")) return;
    openPalette({
      placeholder: "Mirror…",
      hint: "Shows the item here, live and read-only; edit it where it lives",
      candidates: (query) => findItems(doc(), query, 40, (id) => id === at),
      choose: (target) => {
        const mirrored = mirrorHere(doc(), at, target.id);
        commitAndRender(mirrored.doc, startOf(mirrored.id));
      },
    });
  }),

  insertFromList(c: EditorContext): void {
    if (!c.inListing) insertFromListOn(c.isTitle ? state.zoom : c.id);
  },

  insertDate(c: EditorContext): void {
    pickDateAt(c, 0);
  },

  addTag(c: EditorContext): void {
    const text = c.editor.textContent ?? "";
    select(c.editor, c.length);
    insertText(text === "" || /\s$/.test(text) ? "#" : " #");
  },

  setProperty(c: EditorContext): void {
    chooseProperty(c.id);
  },

  makePrivate: onItem((c) => choosePrivacy(c.id)),

  attachFile: onItem((c) => {
    const spot = c.inNote && !isCodeEditor(c.editor) ? { id: c.id, offset: c.start } : undefined;
    void pickFiles().then((files) => (files.length > 0 ? attachFilesTo(c.id, files, spot) : undefined));
  }),

  setKind: onItem((c) => {
    if (c.inNote) return;
    const { editor, start } = c;
    const current = kindOf(editor.textContent ?? "");
    openPalette({
      placeholder: "Kind of this item…",
      hint: "Shown as a badge at the start, as “Question: …”",
      candidates: (query) => kindChoices(query, current),
      choose: (choice) => {
        const text = editor.textContent ?? "";
        const before = kindPrefixLength(text);
        const written = withKind(text, choice.kind);
        const after = kindPrefixLength(written);
        editor.focus();
        select(editor, 0, text.length);
        if (written) insertText(written);
        else document.execCommand("delete");
        select(editor, Math.max(after, start - before + after));
      },
    });
  }),

  blur(c: EditorContext): void {
    c.editor.blur();
    if (!c.isTitle && !c.inListing) markItem(c.id);
  },

  moveToPicker: onItem((c) => {
    const id = c.id;
    if (refusedAsKept([id])) return;
    const { before, after } = rowsAround([id]);
    const home: Candidate = { id: ROOT, text: doc().items[ROOT].text || "Home", path: [] };
    openPalette({
      placeholder: `Move “${itemLabel(doc().items[id].text, 30)}” to…`,
      hint: "It goes under the item you choose, last or where the page files new items",
      candidates: (query) => {
        const found = findItems(doc(), query, 40, (other) => other === id || isDescendant(doc(), other, id));
        const homeMatches = !query.trim() || home.text.toLowerCase().includes(query.trim().toLowerCase());
        return homeMatches ? [home, ...found] : found;
      },
      choose: (target) => {
        commitAndRender(moveTo(doc(), id, target.id, newChildIndex(doc(), target.id)), startsOf(id, before, after));
        toast(`Moved to “${shortLabel(target.text, 30)}”`, { label: "Go there", run: () => zoomTo(target.id, startOf(id)) });
      },
    });
  }),

  sendToColumnPicker: onItem((c) => {
    if (!isCard(c.id)) return;
    const id = c.id;
    const columns = (query: string): Candidate[] =>
      otherColumns(id)
        .map((column) => ({ id: column, text: doc().items[column].text || "Untitled", path: [] }))
        .filter((column) => column.text.toLowerCase().includes(query.trim().toLowerCase()));
    openPalette({
      placeholder: `Send “${itemLabel(doc().items[id].text, 30)}” to column…`,
      hint: "It goes where the column files new cards",
      candidates: columns,
      choose: (column) => sendToColumn(id, column.id),
    });
  }),


  selectUp(c: EditorContext): boolean | void {
    if (c.inNote || c.isTitle || c.inListing || c.start !== 0 || !isCaretOnFirstLine(c.editor)) return false;
    const previous = neighbourEditor(c.editor, -1);
    startSelection(c.id, previous && previous !== ui.title ? previous.dataset.id! : c.id);
  },

  selectAll(c: EditorContext): boolean | void {
    const wholeTextSelected = c.start === 0 && c.end === c.length;
    if (c.inNote || c.isTitle || c.inListing || !wholeTextSelected) return false;
    selectWholePage();
  },

  selectDown(c: EditorContext): boolean | void {
    if (c.inNote || c.isTitle || c.inListing || c.end !== c.length || !isCaretOnLastLine(c.editor)) return false;
    startSelection(c.id, neighbourEditor(c.editor, 1)?.dataset.id ?? c.id);
  },

  selectFromHere(c: EditorContext): boolean | void {
    if (c.inNote || c.isTitle || c.inListing) return false;
    startSelection(c.id, c.id, { extending: true });
  },
};

/** Picks an item and writes a reference to it at the caret, over the `typed` characters before it (the "[[" that asked). */
function pickReference(c: EditorContext, typed: number): void {
  const { editor, start, end } = c;
  pickLink(
    (id) => id === c.id,
    (target) => {
      editor.focus();
      select(editor, start - typed, end);
      insertText(referenceTo(target.id, plainText(target.text)));
    },
  );
}

interface ListPick extends PaletteOption {
  id: ItemId;
}

export function canInsertFromList(at: ItemId): boolean {
  return !queryViewShown() && insertListsFor(doc(), at) !== null;
}

/** Opens the picker over the Insert lists above `at`; a pick adds under `at` what its list says. */
export function insertFromListOn(at: ItemId): void {
  if (queryViewShown()) return;
  const lists = insertListsFor(doc(), at);
  if (!lists) return void toast("No Insert lists above this item");
  if (refusedAsReadOnly([at], "children")) return;
  const tabs = distinct(lists.map((list) => itemLabel(list.title, 40)));
  const listIn = (mode: string) => lists[Math.max(0, tabs.indexOf(mode))];
  const label = itemLabel(doc().items[at].text, 30);
  openPalette<ListPick>({
    placeholder: `Insert under “${label}”…`,
    hint: (mode) => insertHint(listIn(mode), label),
    modes: lists.length > 1 ? tabs : undefined,
    empty: (mode) => listProblem(listIn(mode)) ?? "Nothing found",
    candidates: (typed, mode) => {
      const list = listIn(mode);
      return picksOf(doc(), list, at, typed).map((id) => ({ id, text: doc().items[id].text, path: [], detail: detailOf(doc(), list, id) }));
    },
    choose: (pick, mode) => {
      const { how } = listIn(mode);
      if ("problem" in how) return;
      const added = insertPick(doc(), how, at, pick.id, plainText);
      if (added) commitAndRender(added.doc, startOf(added.id));
      else toast(`Nothing in “${itemLabel(pick.text, 30)}” to copy`);
    },
  });
}

function insertHint({ how }: InsertList, label: string): string {
  if ("problem" in how) return "";
  if (how.kind === "link") return `Adds a line under “${label}” that links it`;
  if (how.kind === "copy") return `Adds a copy under “${label}”, with everything in it`;
  return `Adds copies of what is in it under “${label}”`;
}

/** Tab labels a tab can be told apart by: a second "Foods" becomes "Foods 2". */
function distinct(labels: string[]): string[] {
  return labels.map((label, index) => {
    const before = labels.slice(0, index).filter((other) => other === label).length;
    return before === 0 ? label : `${label} ${before + 1}`;
  });
}

/** Zooms into the page's `_settings` > `Insert`, making them when missing. */
export function editInsertListsOfPage(): void {
  if (inSettings(doc(), state.zoom) || refusedAsReadOnly([state.zoom], "children")) return;
  const lists = ensureInsertLists(doc(), state.zoom);
  if (lists.doc !== doc()) commitAndRender(lists.doc, null);
  zoomTo(lists.id);
}

export function startsAWord(before: string): boolean {
  return before === "" || /\s$/.test(before);
}

export function inInlineCode(before: string): boolean {
  return (before.match(/`/g)?.length ?? 0) % 2 === 1;
}

/** Picks a date and writes it at the caret, over the `typed` characters before it (the "!!" that asked), apart from the words around it. */
function pickDateAt(c: EditorContext, typed: number): void {
  const { editor, start, end } = c;
  pickDate({
    placeholder: "Date…",
    write: (written) => {
      const text = editor.textContent ?? "";
      editor.focus();
      select(editor, start - typed, end);
      insertText(apartFromWords(written, text.slice(0, start - typed), text.slice(end)));
    },
  });
}

export function apartFromWords(written: string, before: string, after: string): string {
  const lead = before === "" || /[\s(\[]$/.test(before) ? "" : " ";
  const trail = /^[\p{L}\p{N}]/u.test(after) ? " " : "";
  return lead + written + trail;
}

/** A click on a date chip outside editing changes or removes that date. */
function changeDate(editor: HTMLElement, chip: HTMLElement): void {
  const id = editor.dataset.id!;
  const inNote = isNoteEditor(editor);
  const raw = chip.dataset.date!;
  const start = offsetBefore(editor, chip);
  const replace = (written: string) => {
    const current = inNote ? doc().items[id]?.note : doc().items[id]?.text;
    if (current?.slice(start, start + raw.length) !== raw) return;
    let before = current.slice(0, start);
    let after = current.slice(start + raw.length);
    if (written === "" && before.endsWith(" ")) before = before.slice(0, -1);
    else if (written === "" && after.startsWith(" ")) after = after.slice(1);
    const next = before + written + after;
    commitAndRender(inNote ? setNote(doc(), id, next) : setText(doc(), id, next), null);
  };
  pickDate({ current: raw, placeholder: `Change ${raw} to…`, write: replace, remove: { label: "Remove the date", run: () => replace("") } });
}

function offsetBefore(editor: HTMLElement, node: Node): number {
  const range = document.createRange();
  range.setStart(editor, 0);
  range.setEndBefore(node);
  return range.toString().length;
}

interface KindChoice extends PaletteOption {
  kind: string;
}

function kindChoices(query: string, current: string | null): KindChoice[] {
  const wanted = query.trim();
  const choice = (kind: string, text = kind): KindChoice => ({ text, path: [], kind });
  const inUse = kindsIn(doc()).filter((kind) => kind.toLowerCase().includes(wanted.toLowerCase()));
  const isNew = isKindName(wanted) && !inUse.some((kind) => kind.toLowerCase() === wanted.toLowerCase());
  return [...(isNew ? [choice(wanted, `New kind: ${wanted}`)] : []), ...inUse.map((kind) => choice(kind)), ...(current ? [choice("", "No kind")] : [])];
}

export interface TagChoice extends PaletteOption {
  tag: string;
  removes: boolean;
}

export function chooseTagFor(id: ItemId): void {
  if (sealedHere(id) || refusedAsReadOnly([id], "properties")) return;
  openPalette<TagChoice>({
    placeholder: "Add or remove a tag…",
    hint: "Adds a tag, or removes one the item has; the item stays marked",
    candidates: (query) => [...tagChoices(query, tagsOf(doc().items[id])), ...tagRemovals(id, query)],
    choose: (choice) => commitAndRender(withTagChosen(doc(), id, choice), null),
  });
}

export function withTagChosen(current: Doc, id: ItemId, choice: TagChoice): Doc {
  return choice.removes ? withTagRemoved(current, id, choice.tag) : withTagAdded(current, id, choice.tag);
}

export function tagRemovals(id: ItemId, query: string): TagChoice[] {
  const typed = typedTag(query).toLowerCase();
  const removable = distinctTags(tagsProperty(doc().items[id])).filter((tag) => tag.toLowerCase().includes(typed));
  return removable.map((tag) => ({ text: `Remove #${tag}`, path: [], tag, removes: true }));
}

export function typedTag(query: string): string {
  return query.trim().replace(/^#+/, "");
}

/** A private item this device has no key for: its properties are inside the seal, and a change could never be sent. */
export function sealedHere(id: ItemId, wanted = "change its properties"): boolean {
  const note = doc().items[id]?.note ?? "";
  if (!isSealed(note)) return false;
  toast(`This item is private: add the key ${sealedKeyOf(note)} in ⋯ → Private keys to ${wanted}`);
  return true;
}

function tagChoices(query: string, carried: string[]): TagChoice[] {
  const typed = typedTag(query);
  const lower = (tag: string) => tag.toLowerCase();
  const offered = tagsIn(doc()).filter((tag) => !carried.map(lower).includes(lower(tag)));
  const matching = offered.filter((tag) => lower(tag).includes(lower(typed)));
  const isNew = /^\S+$/.test(typed) && !tagsIn(doc()).some((tag) => lower(tag) === lower(typed));
  const adding = (text: string, tag: string): TagChoice => ({ text, path: [], tag, removes: false });
  return [...matching.map((tag) => adding(`#${tag}`, tag)), ...(isNew ? [adding(`New tag #${typed}`, typed)] : [])];
}

export function followReference(target: string): void {
  const id = resolveReference(doc(), target);
  if (id) zoomTo(id);
  else if (privateHolderOf(doc(), target)) privateLinkExplained(privateHolderOf(doc(), target)!);
  else toast(`Nothing called “${target}” yet`);
}

function privateLinkExplained(holder: ItemId): void {
  const key = privateKeyOf(doc().items[holder]);
  toast(`That item is private, inside “${shortLabel(doc().items[holder].text, 30)}”: it needs the key ${key} on this device`, {
    label: "Go there",
    run: () => zoomTo(holder),
  });
}

/** `>` and a space typed at the start of an empty item, as ``` on Enter makes code. */
function startsAQuote(event: InputEvent, c: EditorContext, value: string): boolean {
  return event.data === " " && !c.inNote && value === "> " && canTakeType(c.id) && !doc().items[c.id].properties.type;
}

/** A mirror shows the text of its target, so a type of its own would not show, and a file with another type is no file. */
export function canTakeType(id: ItemId): boolean {
  return id !== ROOT && !isMirror(doc(), id) && !isFileItem(doc().items[id]);
}

/** Joining would lose a file or put other words into its name, so of two neighbours only a blank one gives way; answers false when neither is a file. */
function joinedBesideFile(from: ItemId, into: ItemId): boolean {
  const pair = [from, into];
  if (!pair.some((id) => isFileItem(doc().items[id]))) return false;
  const blank = pair.find((id) => isBlank(doc().items[id]));
  if (blank === undefined) toast("A file is not joined with another item");
  else commitAndRender(remove(doc(), blank), blank === into ? startOf(from) : { id: into, offset: END });
  return true;
}

function turnIntoQuote(id: ItemId): void {
  if (refusedAsReadOnly([id], "properties")) return;
  commitAndRender(setItemProperty(setText(doc(), id, ""), id, "type", "quote"), { id, offset: 0 });
}

function toggleQuote(c: EditorContext): void {
  if (!canTakeType(c.id) || refusedAsReadOnly([c.id], "properties")) return;
  const quoted = typeOf(doc().items[c.id])?.name === "quote";
  commitAndRender(setItemProperty(doc(), c.id, "type", quoted ? "" : "quote"), keepCaret(c));
}

function toggleQuery(c: EditorContext): void {
  if (!canTakeType(c.id) || refusedAsReadOnly([c.id], "properties")) return;
  const wasQuery = typeOf(doc().items[c.id])?.name === "query";
  commitAndRender(setItemProperty(doc(), c.id, "type", wasQuery ? "" : "query"), keepCaret(c));
  if (queryOf(doc().items[c.id]) === "") chooseValue(c.id, "query");
}

function turnIntoCodeNode(id: ItemId, language: string): void {
  if (refusedAsReadOnly([id], "note") || refusedAsReadOnly([id], "properties")) return;
  commitAndRender(withCode(setText(doc(), id, ""), id, { language, code: "" }), { id, offset: 0, inNote: true });
}

/** The code stays as the note, unfenced. */
function turnIntoOrdinaryItem(id: ItemId): void {
  if (refusedAsReadOnly([id], "properties")) return;
  const note = doc().items[id].note;
  commitAndRender(withoutCodeType(doc(), id), note === "" ? { id, offset: END } : { id, offset: note.length, inNote: true });
}

function dropEmptyCode(id: ItemId): void {
  if (refusedAsReadOnly([id], "properties")) return;
  commitAndRender(withoutCodeType(setNote(doc(), id, ""), id), { id, offset: END });
}

interface LanguageChoice extends PaletteOption {
  language: string;
}

export function pickCodeLanguage(id: ItemId): void {
  if (refusedAsReadOnly([id], "properties")) return;
  openPalette({
    placeholder: "Language…",
    hint: "↑ ↓ or Ctrl N / P to choose · Enter to set",
    candidates: (query) => languageChoices(query),
    choose: (choice: LanguageChoice) => {
      const item = doc().items[id];
      if (item && codeNodeOf(item)) commitAndRender(withLanguage(doc(), id, choice.language), caretNow());
    },
  });
}

function languageChoices(query: string): LanguageChoice[] {
  const wanted = query.trim().toLowerCase();
  const known = [...languagesIn(doc()).filter((language) => language !== NO_LANGUAGE), NO_LANGUAGE];
  const matching = known.filter((language) => language.toLowerCase().includes(wanted));
  const typed = /^[^\s`]+$/.test(wanted) && !known.some((language) => language.toLowerCase() === wanted) ? [query.trim()] : [];
  return [...typed, ...matching].map((language) => ({ text: language, path: [], language }));
}

function inCodeBlock(c: EditorContext): boolean {
  return c.inNote && (isCodeEditor(c.editor) || isInCode((c.editor.textContent ?? "").slice(0, c.start)));
}

/** The line the caret is on: in a note one line of it, in item text the whole text. */
function lineAround(c: EditorContext): { start: number; end: number } {
  const text = c.editor.textContent ?? "";
  if (!c.inNote) return { start: 0, end: text.length };
  const end = text.indexOf("\n", c.start);
  return { start: text.lastIndexOf("\n", c.start - 1) + 1, end: end === -1 ? text.length : end };
}

function takeBackIndentation(c: EditorContext): void {
  const { start } = lineAround(c);
  const spaces = /^ {1,2}/.exec((c.editor.textContent ?? "").slice(start))?.[0].length ?? 0;
  if (spaces === 0) return;
  select(c.editor, start, start + spaces);
  document.execCommand("delete");
  select(c.editor, Math.max(start, c.start - spaces));
}

function keepCaret(c: EditorContext): Focus {
  return { id: c.id, offset: c.start, inNote: c.inNote };
}

function startOf(id: ItemId): Focus {
  return { id, offset: 0 };
}

function startsOf(...ids: (ItemId | null)[]): Focus[] {
  return ids.filter((id): id is ItemId => id !== null).map(startOf);
}

function wrapSelection(c: EditorContext, marker: string): void {
  if (refusedAsReadOnly([c.id], c.inNote ? "note" : "title")) return;
  const text = c.editor.textContent ?? "";
  const next = text.slice(0, c.start) + marker + text.slice(c.start, c.end) + marker + text.slice(c.end);
  commitShownEdit(c.inNote ? setNote(doc(), c.id, next) : setText(doc(), c.id, next), c.id, caretNow());
  c.editor.textContent = next;
  select(c.editor, c.start + marker.length, c.end + marker.length);
}

/** Lines pasted into an item go after it (replacing it if empty); into the page title, to the top of the page. */
function pasteLines(id: ItemId, text: string): void {
  const item = doc().items[id];
  const intoTitle = id === state.zoom;
  const replacesEmptyItem = !intoTitle && isBlank(item);
  const parent = intoTitle ? id : item.parent!;
  const at = intoTitle ? 0 : indexInParent(doc(), id) + (replacesEmptyItem ? 0 : 1);
  const result = graft(doc(), parseIndentedText(text), parent, at);
  const next = replacesEmptyItem ? remove(result.doc, id) : result.doc;
  const last = result.ids.at(-1);
  commitAndRender(next, last ? { id: last, offset: END } : null);
}

function toggleFold(id: ItemId): void {
  if (state.results) return;
  const opening = doc().items[id].collapsed;
  commitAndRender(setCollapsed(doc(), id, !opening), caretNow());
  if (opening) animateOpening(id);
}

/** The item and everything under it; on a board a column's cards, since the column itself shows no fold. */
function foldEverythingInside(c: EditorContext, collapsed: boolean): void {
  if (state.results || !foldsInsideShow(c.id)) return;
  const inside = setCollapsedEverywhere(doc(), c.id, collapsed);
  const foldsItself = foldShows(c.id) && isFoldable(doc().items[c.id]);
  commitAndRender(foldsItself ? setCollapsed(inside, c.id, collapsed) : inside, keepCaret(c));
}

/** Ctrl-Shift-. collapses while anything shown under the item is open, and expands an item that is folded or holds only folded items. */
function collapsesInsideNext(id: ItemId): boolean {
  const inside = foldableInside(doc(), id);
  const itemOpen = !foldShows(id) || !doc().items[id].collapsed;
  return itemOpen && (inside.length === 0 || inside.some((each) => !doc().items[each].collapsed));
}

function animateOpening(id: ItemId): void {
  const children = itemElementFor(id)?.querySelector(":scope > .children");
  if (children) replayAnimation(children, "opening");
}

function neighbourEditor(editor: HTMLElement, direction: -1 | 1): HTMLElement | null {
  const editors = ui.listing.contains(editor) ? treeEditors() : [ui.title, ...treeEditors()];
  const textEditor = isNoteEditor(editor) ? (textEditorFor(editor.dataset.id!) ?? editor) : editor;
  return editors[editors.indexOf(textEditor) + direction] ?? null;
}

/** On a Tree page the arrows follow the drawing; with no node that way the key does nothing. */
function focusNodeAcross(c: EditorContext, way: Across): void {
  const next = nodeAcross(doc(), state.zoom, c.id, way, nodesShownUnder);
  const editor = next && textEditorFor(next);
  if (!editor) return;
  if (way === "up") focusAtX(editor, caretX(c.editor), "bottom");
  else if (way === "down") focusAtX(editor, caretX(c.editor), "top");
  else focusCaret({ id: next, offset: way === "right" ? 0 : END });
}

function caretX(editor: HTMLElement): number {
  return caretRect()?.left ?? editor.getBoundingClientRect().left;
}

function focusAtX(editor: HTMLElement, x: number, edge: "top" | "bottom"): void {
  editor.focus({ preventScroll: true });
  const rect = editor.getBoundingClientRect();
  const y = edge === "top" ? rect.top + 6 : rect.bottom - 6;
  const length = (editor.textContent ?? "").length;
  const offset = offsetAtPoint(editor, x, y) ?? (edge === "top" ? 0 : length);
  select(editor, Math.min(offset, length));
  editor.scrollIntoView({ block: "nearest" });
}

export function sendToColumn(id: ItemId, column: ItemId): void {
  const { before, after } = rowsAround([id]);
  commitAndRender(moveTo(doc(), id, column, newChildIndex(doc(), column)), startsOf(id, before, after));
  toastWithUndo(`Sent to “${shortLabel(doc().items[column].text || "Untitled", 30)}”`);
}
