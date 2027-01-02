import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { FileCopy, FileSource, ItemId } from "../src/model";
import { ListedFile } from "../src/sync/protocol";
import { TRASH_STAYS_MS } from "../src/trash";

/** How long the bytes of a deleted item stay, so an undo, a paste after a cut or Put back from the trash finds them (doc/adr/0133, 0140). */
export const DELETED_FILES_STAY_MS = TRASH_STAYS_MS;

export interface KeptFile {
  item: ItemId;
  type: string;
  bytes: Uint8Array;
}

/** The bytes of file items, one row per item, written once (doc/adr/0133). */
export class ItemFiles {
  constructor(
    private db: DatabaseSync,
    private now: () => number,
  ) {
    db.exec(`
      create table if not exists item_files (
        item text primary key,
        type text not null,
        bytes blob not null,
        hash text not null,
        deleted integer
      );
      create index if not exists item_files_by_hash on item_files (hash);
      create index if not exists deleted_item_files on item_files (deleted) where deleted is not null;
    `);
  }

  has(item: ItemId): boolean {
    this.dropLongDeleted();
    return this.db.prepare("select 1 from item_files where item = ?").get(item) !== undefined;
  }

  read(item: ItemId): KeptFile | null {
    this.dropLongDeleted();
    return (this.db.prepare("select item, type, bytes from item_files where item = ?").get(item) as KeptFile | undefined) ?? null;
  }

  /** The files a source may stand for: the one of that item, or each with that content. */
  sizesOf(source: FileSource): ListedFile[] {
    return this.list().filter("item" in source ? ({ item }) => item === source.item : this.holdsContent(source.hash));
  }

  list(): ListedFile[] {
    this.dropLongDeleted();
    const rows = this.db.prepare("select item, length(bytes) as size, type, deleted from item_files order by item").all() as { item: ItemId; size: number; type: string; deleted: number | null }[];
    return rows.map(({ deleted, ...file }) => (deleted === null ? file : { ...file, deleted: true }));
  }

  save(item: ItemId, type: string, bytes: Uint8Array): void {
    const hash = createHash("sha256").update(bytes).digest("hex");
    this.db.prepare("insert into item_files (item, type, bytes, hash) values (?, ?, ?, ?) on conflict (item) do update set deleted = null").run(item, type, bytes, hash);
  }

  copy(to: ItemId, from: ItemId): void {
    this.db.prepare("insert into item_files (item, type, bytes, hash) select ?, type, bytes, hash from item_files where item = ? on conflict (item) do update set deleted = null").run(to, from);
  }

  keepAgain(item: ItemId): void {
    this.dropLongDeleted();
    this.db.prepare("update item_files set deleted = null where item = ?").run(item);
  }

  markDeleted(item: ItemId): void {
    this.db.prepare("update item_files set deleted = ? where item = ? and deleted is null").run(this.now(), item);
  }

  markDeletedInside(item: ItemId): void {
    this.db.prepare("update item_files set deleted = ? where item > ? and item < ? and deleted is null").run(this.now(), ...insideOf(item));
  }

  keepAgainInside(item: ItemId): void {
    this.dropLongDeleted();
    this.db.prepare("update item_files set deleted = null where item > ? and item < ?").run(...insideOf(item));
  }

  /** Each file of a table keyed by SHA-256 goes to the items that hold it, and the table goes with the rest (doc/adr/0133). */
  takeOverFilesByHash(copies: FileCopy[]): void {
    if (!this.db.prepare("select 1 from sqlite_master where type = 'table' and name = 'files'").get()) return;
    const take = this.db.prepare("insert into item_files (item, type, bytes, hash) select ?, type, bytes, hash from files where hash = ? on conflict (item) do nothing");
    for (const { to, from } of copies) if ("hash" in from) take.run(to, from.hash);
    this.db.exec("drop table files");
  }

  private holdsContent(hash: string): (file: ListedFile) => boolean {
    const items = new Set((this.db.prepare("select item from item_files where hash = ?").all(hash) as { item: ItemId }[]).map(({ item }) => item));
    return ({ item }) => items.has(item);
  }

  private dropLongDeleted(): void {
    this.db.prepare("delete from item_files where deleted <= ?").run(this.now() - DELETED_FILES_STAY_MS);
  }
}

/** The ids that start with the item's own and "~" lie between these two. */
function insideOf(item: ItemId): [string, string] {
  return [`${item}~`, `${item}\u007f`];
}
