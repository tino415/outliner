import { commitAndRender, doc, state } from "./app";
import { refusedAsReadOnly } from "./bookmarking";
import { toast } from "./chrome";
import { caretNow, sealedHere } from "./editing";
import { itemLabel } from "./inline";
import { logbookOf, noteRefusal, sealedForNotes, withNoteLogged } from "./logbook";
import { liftWhatChanged } from "./migrations";
import { liveMirrorTarget } from "./mirrors";
import { ItemId } from "./model";
import { zoomTo } from "./navigation";
import { openPalette } from "./palette";
import { selectedRoots } from "./selection";
import { Caret } from "./store";
import { MAX_TITLE_LENGTH } from "./writingRules";

export function logNoteOnPage(): void {
  const selected = selectedRoots();
  if (selected.length > 1) toast("Log a note… takes one item");
  else logNoteOn(selected[0] ?? state.zoom);
}

export function logNoteOn(row: ItemId): void {
  const id = liveMirrorTarget(doc(), row) ?? row;
  if (refused(id)) return;
  const caretBefore = caretNow();
  openPalette({
    placeholder: `Note on “${itemLabel(doc().items[id].text, 30)}”…`,
    hint: "Goes first in the item's Logbook, with the time",
    empty: () => "Type the note",
    maxLength: MAX_TITLE_LENGTH,
    candidates: (query) => (query.trim() ? [{ text: query.trim(), path: [], detail: "Enter logs it" }] : []),
    choose: ({ text }) => logAndTell(id, text, caretBefore),
  });
}

function refused(id: ItemId): boolean {
  const refusal = noteRefusal(doc(), id);
  if (refusal) toast(refusal);
  return refusal !== null || refusedAsReadOnly([id], "children") || sealedHere(sealedForNotes(doc(), id) ?? id, "log a note on it");
}

function logAndTell(id: ItemId, text: string, caretBefore: Caret | null): void {
  if (!doc().items[id]) return toast("The item is gone, so the note was not logged");
  if (refused(id)) return;
  const logged = withNoteLogged(doc(), id, text, new Date());
  commitAndRender(liftWhatChanged(doc(), logged.doc), caretNow() ?? caretBefore);
  toast("Noted in the Logbook", { label: "Go there", run: goToNewestLine(id) });
}

function goToNewestLine(id: ItemId): () => void {
  const logbook = logbookOf(doc(), id)!;
  const line = doc().items[doc().items[logbook].children[0]];
  return () => {
    if (doc().items[line.id]) zoomTo(logbook, { id: line.id, offset: line.text.length });
    else toast("The note is gone");
  };
}
