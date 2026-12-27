import { DatabaseSync, StatementSync } from "node:sqlite";
import { Change, Field, FieldValue, Replica, emptyReplica, merge } from "../src/sync/replica";
import { timeOf } from "../src/sync/clock";
import { ItemId, contradictsKept } from "../src/model";
import { OUTSIDE_REACH, READS_ONLY, SyncResponse, ThisClient } from "../src/sync/protocol";
import { isLimited } from "../src/sync/reach";
import { MIGRATIONS, Migration, migrationChanges } from "../src/migrations";
import { Batch, Clients, Refusal, SHARED } from "./clients";
import { Reached, Snapshot } from "./reached";

/**
 * The current value of every field, with the clock that wrote it and a
 * sequence number that grows with every accepted write. Clients ask for
 * everything after the last sequence number they saw. Attached files are
 * kept by the SHA-256 of their content (doc/adr/0028). Opening it runs the
 * migrations the outline has not had yet (doc/adr/0094).
 */
export interface StoredFile {
  hash: string;
  size: number;
  type: string;
}

interface Replaced {
  item: ItemId;
  field: Field;
  value: FieldValue | undefined;
}

export class Store {
  readonly clients: Clients;
  private db: DatabaseSync;
  private readValue: StatementSync;
  private readPlaced: StatementSync;
  private view: { seq: number; outline: Snapshot; reached: Map<ItemId, Reached> } | null = null;
  private outlineSchema: number;

  constructor(path: string, migrations: readonly Migration[] = MIGRATIONS) {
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
      create table if not exists files (
        hash text primary key,
        type text not null,
        bytes blob not null
      );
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
    this.readPlaced = this.db.prepare("select item from fields where field = 'parent' and value = ?");
    this.clients = new Clients(this.db, { read: (item, field) => this.valueOf(item, field), childrenOf: (item) => this.childrenOf(item) });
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

  saveFile(hash: string, type: string, bytes: Uint8Array): void {
    this.db.prepare("insert into files (hash, type, bytes) values (?, ?, ?) on conflict (hash) do nothing").run(hash, type, bytes);
  }

  file(hash: string): { type: string; bytes: Uint8Array } | null {
    const row = this.db.prepare("select type, bytes from files where hash = ?").get(hash) as { type: string; bytes: Uint8Array } | undefined;
    return row ?? null;
  }

  hasFile(hash: string): boolean {
    return this.db.prepare("select 1 from files where hash = ?").get(hash) !== undefined;
  }

  files(): StoredFile[] {
    return this.db.prepare("select hash, length(bytes) as size, type from files order by hash").all() as unknown as StoredFile[];
  }

  deleteFile(hash: string): boolean {
    return this.db.prepare("delete from files where hash = ?").run(hash).changes > 0;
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
      const replaced = this.keep(changes);
      const refused = reached?.refusedIn(changes.map((change) => change.item), new Snapshot(this.replica())) ?? [];
      if (refused.length > 0) throw new Refusal(403, OUTSIDE_REACH, refused);
      this.clients.check(this.batchOf(replaced), sender);
      this.clients.forgetFormerClients();
      return replaced.length;
    });
  }

  /** What is newer than `since`, or for a limited client all it reaches once anything is. */
  answerTo(client: ThisClient, since: number): SyncResponse {
    const answer = { seq: this.latestSeq(), schema: this.schema() };
    if (since >= answer.seq) return { ...answer, changes: [] };
    const reached = this.reachedBy(client);
    return reached ? { ...answer, changes: reached.changes(), limited: true } : { ...answer, changes: this.changesAfter(since) };
  }

  /** The part of the outline a limited client reaches, or null for a client that reaches all of it. */
  reachedBy(client: ThisClient): Reached | null {
    const { reach } = this.clients.rightsOf(client);
    if (!isLimited(reach)) return null;
    const seq = this.latestSeq();
    if (this.view?.seq !== seq) this.view = { seq, outline: new Snapshot(this.replica()), reached: new Map() };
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
      this.keep(migrationChanges(this.replica(), from, migrations));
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
