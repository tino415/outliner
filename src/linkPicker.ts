import { doc } from "./app";
import { ItemId } from "./model";
import { openPalette } from "./palette";
import { Candidate, findItems } from "./search";

export function pickLink(excluded: (id: ItemId) => boolean, write: (target: Candidate) => void): void {
  openPalette({
    placeholder: "Link to…",
    hint: "The link keeps working when the item is renamed",
    candidates: (query) => findItems(doc(), query, 40, excluded),
    choose: write,
  });
}
