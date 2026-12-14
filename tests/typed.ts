import { Doc, ItemId, liftNoteProperties, setNote } from "../src/model";
import { liftFencedNotes } from "../src/codeNodes";

/** A note as typed and then left: its `:key: value` lines become properties, and a note of one closed block a code node, as in the app (doc/adr/0032, 0114). */
export function setNoteAsTyped(doc: Doc, id: ItemId, note: string): Doc {
  return liftFencedNotes(liftNoteProperties(setNote(doc, id, note), [id]), [id]);
}
