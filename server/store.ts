import { DatabaseSync, StatementSync } from "node:sqlite";
import { Change, Field, FieldValue, Replica, emptyReplica, merge } from "../src/sync/replica";
import { rightAfter, timeOf } from "../src/sync/clock";
import { FileSource, ItemId, contradictsKept } from "../src/model";
import { isSealed } from "../src/notes";
import { isFileItem } from "../src/nodeTypes";
import { attachmentsAsFileItems } from "../src/oldAttachments";
import { ListedFile, NO_SUCH_FILE, NO_SUCH_FILE_ITEM, OUTSIDE_REACH, READS_ONLY, SyncResponse, ThisClient } from "../src/sync/protocol";
import { isLimited } from "../src/sync/reach";
import { MIGRATIONS, Migration, migrationChanges } from "../src/migrations";
import { TRASH_STAYS_MS, emptied, movedIntoPrivate } from "../src/trash";
import { Batch, Clients, Refusal, SHARED } from "./clients";
import { ItemFiles, KeptFile } from "./files";
import { Reached, Snapshot } from "./reached";

const DAY = 24 * 60 * 60 * 1000;

/**
 * The current value of every field, with the clock that wrote it and a
 * sequence number that grows with every accepted write. Clients ask for
 * everything after the last sequence number they saw. The bytes of a file
 * are kept under the id of its item (doc/adr/0133). Opening it runs the
 * migrations the outline has not had yet (doc/adr/0094). What is deleted is
 * emptied after 30 days (doc/adr/0140).
 */

interface Replaced {
  item: ItemId;
  field: Field;
  value: FieldValue | undefined;
}

export class Store {
  readonly clients: Clients;
  private itemFiles: ItemFiles;
  private db: DatabaseSync;
  private readValue: StatementSync;
  private readClock: StatementSync;
  private readPlaced: StatementSync;
  private view: { seq: number; outline: Snapshot; reached: Map<ItemId, Reached> } | null = null;
  private outlineSchema: number;
  private nextEmptying = 0;

  constructor(path: string, migrations: readonly Migration[] = MIGRATIONS, private readonly now: () => number = Date.now) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      create table if not exists fields (
        item text not null,
        field text not null,
        value text not null,
        clock text not null,
        seq integer not null,
        primary key (item, field)
      );
      create index if not exists fields_by_seq on fields (seq);
      create index if not exists parents on fields (value) where field = 'parent';
      create table if not exists meta (
        key text primary key,
        value text not null
      );
      create table if not exists fields_before_migration (
        item text not null,
        field text not null,
        value text not null,
        clock text not null,
        seq integer not null,
        primary key (item, field)
      );
    `);
    this.readValue = this.db.prepare("select value from fields where item = ? and field = ?");
    this.readClock = this.db.prepare("select clock from fields where item = ? and field = ?");
    this.readPlaced = this.db.prepare("select item from fields where field = 'parent' and value = ?");
    this.clients = new Clients(this.db, { read: (item, field) => this.valueOf(item, field), childrenOf: (item) => this.childrenOf(item) });
    this.itemFiles = new ItemFiles(this.db, now);
    this.outlineSchema = this.storedSchema();
    try {
      this.migrate(migrations);
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  schema(): number {
    return this.outlineSchema;
  }

  // ---- the files of items (doc/adr/0133) ------------------------------------------------

  filesFor(client: ThisClient): ListedFile[] {
    return this.itemFiles.list().filter(({ item }) => this.mayReadFile(client, item));
  }

  fileFor(client: ThisClient, item: ItemId): KeptFile | null {
    return this.mayReadFile(client, item) ? this.itemFiles.read(item) : null;
  }

  /** Whether the item has its bytes, which are written once. */
  hasFile(item: ItemId): boolean {
    return this.itemFiles.has(item);
  }

  saveFile(client: ThisClient, item: ItemId, type: string, bytes: Uint8Array): void {
    this.requireFileItem(client, item);
    this.itemFiles.save(item, type, bytes);
  }

  /** The file a copy would be made of. */
  fileToCopy(client: ThisClient, source: FileSource): ListedFile {
    const found = this.itemFiles.sizesOf(source).find(({ item }) => this.mayReadFile(client, item));
    if (!found) throw new Refusal(404, NO_SUCH_FILE);
    return found;
  }

  copyFile(client: ThisClient, to: ItemId, from: ItemId): void {
    this.requireFileItem(client, to);
    this.itemFiles.copy(to, from);
  }

  keepFileAgain(client: ThisClient, item: ItemId): void {
    this.requireFileItem(client, item);
    this.itemFiles.keepAgain(item);
  }

  /** Only a device with the key knows which items inside a private one are gone; any other file goes with its item. */
  deletePrivateFile(client: ThisClient, item: ItemId): void {
    this.requireWriter(client);
    if (this.reachedBy(client)) throw new Refusal(403, OUTSIDE_REACH);
    if (!item.includes("~")) throw new Refusal(405, "a file goes with its item");
    if (!this.itemFiles.has(item)) throw new Refusal(404, NO_SUCH_FILE);
    this.itemFiles.markDeleted(item);
  }

  /** Bytes are taken for a live file item the client may write, and inside a private item for one whose holder is live. */
  requireFileItem(client: ThisClient, item: ItemId): void {
    this.requireWriter(client);
    const reached = this.reachedBy(client);
    if (reached && (this.isHidden(item) || !reached.has(item))) throw new Refusal(403, OUTSIDE_REACH);
    const holder = item.split("~")[0];
    const type = this.valueOf(item, "prop:type");
    const takesBytes = this.isSealedItem(holder) || (holder === item && isFileItem({ properties: typeof type === "string" ? { type } : {} }));
    if (!takesBytes || this.valueOf(holder, "parent") === undefined || this.valueOf(holder, "deleted") === true) throw new Refusal(409, NO_SUCH_FILE_ITEM);
  }

  private requireWriter(client: ThisClient): void {
    if (!this.clients.rightsOf(client).writes) throw new Refusal(403, READS_ONLY);
  }

  private mayReadFile(client: ThisClient, item: ItemId): boolean {
    const reached = this.reachedBy(client);
    return !reached || (!this.isHidden(item) && reached.has(item));
  }

  /** Inside a private item, or one itself: its name is sealed, so a limited client gets no file of it. */
  private isHidden(item: ItemId): boolean {
    return item.includes("~") || this.isSealedItem(item);
  }

  private isSealedItem(item: ItemId): boolean {
    const note = this.valueOf(item, "note");
    return typeof note === "string" && isSealed(note);
  }

  private markFilesOf(replaced: Replaced[]): void {
    for (const { item, field, value: before } of replaced) {
      if (field === "deleted" && (before ?? false) !== this.valueOf(item, "deleted")) this.markWithInside(item, this.valueOf(item, "deleted") === true);
      if (field === "note") this.markInsideOnceOpen(item, typeof before === "string" && isSealed(before));
    }
  }

  private markWithInside(item: ItemId, deleted: boolean): void {
    if (deleted) {
      this.itemFiles.markDeleted(item);
      this.itemFiles.markDeletedInside(item);
    } else {
      this.itemFiles.keepAgain(item);
      this.itemFiles.keepAgainInside(item);
    }
  }

  /** An item made public has nothing inside any more: its files were copied to the items' new ids. */
  private markInsideOnceOpen(item: ItemId, wasSealed: boolean): void {
    const isSealedNow = this.isSealedItem(item);
    if (wasSealed && !isSealedNow) this.itemFiles.markDeletedInside(item);
    if (!wasSealed && isSealedNow) this.itemFiles.keepAgainInside(item);
  }

  /** The wall time of the latest clock of all, which a change may always reach. */
  latestTime(): number {
    const { clock } = this.db.prepare("select max(clock) as clock from fields").get() as { clock: string | null };
    return clock === null ? 0 : timeOf(clock);
  }

  latestSeq(): number {
    const row = this.db.prepare("select coalesce(max(seq), 0) as seq from fields").get() as { seq: number };
    return row.seq;
  }

  /** Keeps each change whose clock beats the stored one, or none when the sender may not write one of them; returns how many were kept. */
  write(changes: Change[], sender: ThisClient = SHARED): number {
    if (changes.length > 0 && !this.clients.rightsOf(sender).writes) throw new Refusal(403, READS_ONLY);
    const reached = this.reachedBy(sender);
    return this.inTransaction(() => {
      const moved = changes.filter(({ field, value }) => field === "deleted" && value === true).filter(({ item }) => this.isMovedIntoPrivate(item));
      const replaced = this.keep(changes);
      this.noteWhoDeleted(replaced, sender.id);
      this.keepMovedIntoPrivate(moved.map(({ item }) => item));
      const refused = reached?.refusedIn(changes.map((change) => change.item), new Snapshot(this.replica(), this.now)) ?? [];
      if (refused.length > 0) throw new Refusal(403, OUTSIDE_REACH, refused);
      this.clients.check(this.batchOf(replaced), sender);
      this.clients.forgetFormerClients();
      return replaced.length;
    });
  }

  private noteWhoDeleted(replaced: Replaced[], client: ItemId): void {
    const deleted = replaced.filter(({ item, field }) => field === "deleted" && this.valueOf(item, "deleted") === true);
    this.keep(deleted.map(({ item }) => ({ item, field: "deletedBy", value: client, clock: this.clockOf(item, "deleted") })));
  }

  private isMovedIntoPrivate(item: ItemId): boolean {
    return movedIntoPrivate({ [item]: this.fieldsOf(item) }, item);
  }

  /** A device that does not know of the move may delete the old id again, later than the move blanked it. */
  private keepMovedIntoPrivate(items: ItemId[]): void {
    const deletedAgain = items.filter((item) => this.valueOf(item, "deleted") === true && !this.isMovedIntoPrivate(item));
    this.keep(deletedAgain.map((item) => ({ item, field: "text", value: "", clock: rightAfter(this.clockOf(item, "deleted")) })));
  }

  private fieldsOf(item: ItemId): Replica[ItemId] {
    const fields = (["deleted", "text"] as const).filter((field) => this.valueOf(item, field) !== undefined);
    return Object.fromEntries(fields.map((field) => [field, { value: this.valueOf(item, field)!, clock: this.clockOf(item, field) }]));
  }

  /** What is newer than `since`, or for a limited client all it reaches once any of that may have changed. */
  answerTo(client: ThisClient, since: number): SyncResponse {
    this.emptyLongDeleted();
    const answer = { seq: this.latestSeq(), schema: this.schema(), now: this.now() };
    if (since >= answer.seq) return { ...answer, changes: [] };
    const newer = this.changesAfter(since);
    const reached = this.reachedBy(client);
    if (!reached) return { ...answer, changes: newer };
    if (since > 0 && !newer.some((change) => reached.isToldOf(change, client.id))) return { ...answer, changes: [] };
    return { ...answer, changes: reached.changes(), limited: true };
  }

  private emptyLongDeleted(): void {
    if (this.now() < this.nextEmptying) return;
    this.nextEmptying = this.now() + DAY;
    this.inTransaction(() => {
      const gone = this.keep(emptied(this.replica(), this.now() - TRASH_STAYS_MS));
      for (const item of new Set(gone.map(({ item }) => item))) this.markWithInside(item, true);
    });
  }

  /** The part of the outline a limited client reaches, or null for a client that reaches all of it. */
  reachedBy(client: ThisClient): Reached | null {
    const { reach } = this.clients.rightsOf(client);
    if (!isLimited(reach)) return null;
    const seq = this.latestSeq();
    if (this.view?.seq !== seq) this.view = { seq, outline: new Snapshot(this.replica(), this.now), reached: new Map() };
    const { outline, reached } = this.view;
    if (!reached.has(client.id)) reached.set(client.id, new Reached(outline, reach));
    return reached.get(client.id)!;
  }

  changesAfter(seq: number): Change[] {
    const rows = this.db.prepare("select item, field, value, clock from fields where seq > ? order by seq").all(seq) as {
      item: string;
      field: Field;
      value: string;
      clock: string;
    }[];
    return rows.map((row) => ({ item: row.item, field: row.field, value: JSON.parse(row.value), clock: row.clock }));
  }

  close(): void {
    this.db.close();
  }

  /** In one transaction: the fields as they were go to fields_before_migration, the migrations' changes are written and the schema stored. */
  private migrate(migrations: readonly Migration[]): void {
    const from = this.outlineSchema;
    if (from > migrations.length) throw new Error(`the outline is at schema ${from}, this server writes schema ${migrations.length}`);
    if (from === migrations.length) return;
    this.inTransaction(() => {
      this.db.exec("delete from fields_before_migration; insert into fields_before_migration select * from fields");
      const { changes, copies } = migrationChanges(this.replica(), from, migrations);
      this.keep(changes);
      if (migrations.slice(from).includes(attachmentsAsFileItems)) this.itemFiles.takeOverFilesByHash(copies);
      this.db.prepare("insert into meta (key, value) values ('schema', ?) on conflict (key) do update set value = excluded.value").run(String(migrations.length));
    });
    this.outlineSchema = migrations.length;
  }

  private storedSchema(): number {
    const row = this.db.prepare("select value from meta where key = 'schema'").get() as { value: string } | undefined;
    return row ? Number(row.value) : 0;
  }

  private replica(): Replica {
    const replica = emptyReplica();
    merge(replica, this.changesAfter(0));
    return replica;
  }

  private valueOf(item: ItemId, field: Field): FieldValue | undefined {
    const row = this.readValue.get(item, field) as { value: string } | undefined;
    return row && JSON.parse(row.value);
  }

  private clockOf(item: ItemId, field: Field): string {
    return (this.readClock.get(item, field) as { clock: string }).clock;
  }

  private childrenOf(parent: ItemId): ItemId[] {
    const placed = this.readPlaced.all(JSON.stringify(parent)) as { item: ItemId }[];
    return placed.map(({ item }) => item).filter((item) => this.valueOf(item, "deleted") !== true);
  }

  private batchOf(replaced: Replaced[]): Batch {
    const changed = new Map<ItemId, Set<Field>>();
    const old = new Map<string, FieldValue | undefined>();
    for (const { item, field, value } of replaced) {
      changed.set(item, (changed.get(item) ?? new Set()).add(field));
      if (!old.has(`${item}\u0000${field}`)) old.set(`${item}\u0000${field}`, value);
    }
    const after = { read: (item: ItemId, field: Field) => this.valueOf(item, field), childrenOf: (item: ItemId) => this.childrenOf(item) };
    const readBefore = (item: ItemId, field: Field) => (old.has(`${item}\u0000${field}`) ? old.get(`${item}\u0000${field}`) : after.read(item, field));
    const childrenBefore = (parent: ItemId) =>
      [...new Set([...after.childrenOf(parent), ...changed.keys()])].filter((item) => readBefore(item, "parent") === parent && readBefore(item, "deleted") !== true);
    const before = { read: readBefore, childrenOf: childrenBefore };
    return { changed, before, after };
  }

  /** Writes what beats the stored clocks; returns the fields it replaced, with the values they had. */
  private keep(changes: Change[]): Replaced[] {
    const current = this.db.prepare("select value, clock from fields where item = ? and field = ?");
    const upsert = this.db.prepare(`
      insert into fields (item, field, value, clock, seq) values (?, ?, ?, ?, ?)
      on conflict (item, field) do update set value = excluded.value, clock = excluded.clock, seq = excluded.seq
    `);
    let seq = this.latestSeq();
    const replaced: Replaced[] = [];
    for (const change of changes) {
      if (contradictsKept(change.item, change.field, change.value)) continue;
      const stored = current.get(change.item, change.field) as { value: string; clock: string } | undefined;
      if (stored && stored.clock >= change.clock) continue;
      seq += 1;
      upsert.run(change.item, change.field, JSON.stringify(change.value), change.clock, seq);
      replaced.push({ item: change.item, field: change.field, value: stored && JSON.parse(stored.value) });
    }
    this.markFilesOf(replaced);
    return replaced;
  }

  private inTransaction<T>(work: () => T): T {
    this.db.exec("begin");
    try {
      const result = work();
      this.db.exec("commit");
      return result;
    } catch (error) {
      this.db.exec("rollback");
      throw error;
    }
  }
}
