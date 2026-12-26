import { commitAndRender, doc, state } from "./app";
import { refusedAsReadOnly } from "./bookmarking";
import { toast } from "./chrome";
import { caretNow, sealedHere } from "./editing";
import { itemLabel } from "./inline";
import { logbookOf, noteRefusal, withNoteLogged } from "./logbook";
import { liftWhatChanged } from "./migrations";
import { liveMirrorTarget } from "./mirrors";
import { ItemId } from "./model";
import { zoomTo } from "./navigation";
import { openPalette } from "./palette";
import { selectedRootCount } from "./selection";
import { MAX_TITLE_LENGTH } from "./writingRules";

export function logNoteOnPage(): void {
  if (selectedRootCount() > 0) toast("Log a note… takes one item");
  else logNoteOn(state.zoom);
}

export function logNoteOn(row: ItemId): void {
  const id = liveMirrorTarget(doc(), row) ?? row;
  if (refused(id)) return;
  openPalette({
    placeholder: `Note on “${itemLabel(doc().items[id].text, 30)}”…`,
    hint: "Goes first in the item's Logbook, with the time",
    empty: () => "Type the note",
    maxLength: MAX_TITLE_LENGTH,
    candidates: (query) => (query.trim() ? [{ text: query.trim(), path: [], detail: "Enter logs it" }] : []),
    choose: ({ text }) => logAndTell(id, text),
  });
}

function refused(id: ItemId): boolean {
  const refusal = noteRefusal(doc(), id);
  if (refusal) toast(refusal);
  return refusal !== null || refusedAsReadOnly([id], "children") || sealedHere(id, "log a note on it");
}

function logAndTell(id: ItemId, text: string): void {
  const logged = withNoteLogged(doc(), id, text, new Date());
  if (!logged.line) return;
  commitAndRender(liftWhatChanged(doc(), logged.doc), caretNow());
  toast("Noted in the Logbook", { label: "Go there", run: goToNewestLine(id) });
}

/** The line is found again after the commit, which gives an item inside a private one another id. */
function goToNewestLine(id: ItemId): () => void {
  const logbook = logbookOf(doc(), id)!;
  const line = doc().items[doc().items[logbook].children[0]];
  return () => zoomTo(logbook, { id: line.id, offset: line.text.length });
}
