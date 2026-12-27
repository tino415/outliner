import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { CLIENTS, ItemId, SETTINGS_ITEM, movesKeptOut } from "../src/model";
import { keyNameIn } from "../src/sync/privacy";
import { Field, FieldValue } from "../src/sync/replica";
import { EVERYTHING, Reach, keepsFromManaging, reachOf, readsOnly } from "../src/sync/reach";
import { CODE_LIFE_MS, LAST_MANAGING_CLIENT, MANAGES_CLIENTS, STAYS, ClientList, PairingCode, ThisClient, readPairingCode } from "../src/sync/protocol";

/*
 * The clients of the server (doc/adr/0129): each live item directly under
 * Settings / Clients is one, and what it may do is read from that item. Kept
 * here is only what must not sync: hashes of tokens and pairing codes, and
 * when a token was used.
 */

export const SHARED: ThisClient = { id: "shared", name: "The shared token", manages: true };

const CODE_LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LENGTH = 10;
const USE_NOTED_EVERY_MS = 60 * 1000;

export class Refusal extends Error {
  constructor(
    readonly status: 401 | 403 | 404 | 405 | 409,
    message: string,
    readonly items?: ItemId[],
  ) {
    super(message);
  }
}

/** The outline as its stored fields give it, at one moment. */
export interface Tree {
  read(item: ItemId, field: Field): FieldValue | undefined;
  /** The live items directly under it. */
  childrenOf(item: ItemId): ItemId[];
}

/** What a client may do, as its row says now. */
export interface Rights {
  writes: boolean;
  reach: Reach;
}

const NO_RIGHTS: Rights = { writes: false, reach: { only: [], except: [] } };

/** A batch of changes in a transaction not yet committed: what it changed, and the tree on both sides of it. */
export interface Batch {
  changed: Map<ItemId, Set<Field>>;
  before: Tree;
  after: Tree;
}

export class Clients {
  private sharedHash: string | null = null;
  private now: () => number = Date.now;

  constructor(
    private db: DatabaseSync,
    private outline: Tree,
  ) {
    db.exec(`
      create table if not exists client_tokens (
        item text primary key,
        token_hash text not null unique,
        from_shared integer not null default 0,
        paired integer not null,
        last_used integer
      );
      create table if not exists pairings (
        code_hash text primary key,
        item text not null,
        from_shared integer not null default 0,
        expires integer not null
      );
    `);
  }

  open(sharedToken: string, now: () => number): void {
    this.sharedHash = hashOf(sharedToken);
    this.now = now;
  }

  /** The client a token belongs to; noting its use is what `GET /clients` answers as last used. */
  holding(token: string): ThisClient | null {
    const hash = hashOf(token);
    if (this.sharedWorks() && timingSafeEqual(Buffer.from(hash), Buffer.from(this.sharedHash!))) {
      this.noteSharedUse();
      return SHARED;
    }
    const row = this.db.prepare("select item, last_used as lastUsed from client_tokens where token_hash = ?").get(hash) as { item: ItemId; lastUsed: number | null } | undefined;
    if (!row || !isClient(this.outline, row.item)) return null;
    if (this.now() - (row.lastUsed ?? 0) >= USE_NOTED_EVERY_MS) this.db.prepare("update client_tokens set last_used = ? where item = ?").run(this.now(), row.item);
    return this.describe(row.item);
  }

  /** Read anew for each request: a client may be limited or revoked while it still sends its body. */
  rightsOf(client: ThisClient): Rights {
    if (client === SHARED) return { writes: true, reach: EVERYTHING };
    if (!isClient(this.outline, client.id)) return NO_RIGHTS;
    return { writes: !onlyReads(this.outline, client.id), reach: reachOf(textsUnder(this.outline, client.id)) };
  }

  list(): ClientList {
    const tokens = new Map(this.tokens().map((token) => [token.item, token]));
    const codes = new Map(this.liveCodes().map((code) => [code.item, code.expires]));
    return {
      shared: { works: this.sharedWorks(), lastUsed: this.sharedLastUsed() },
      clients: this.rows().map((id) => ({
        id,
        paired: tokens.has(id),
        lastUsed: tokens.get(id)?.lastUsed ?? null,
        fromShared: tokens.get(id)?.fromShared === 1,
        codeExpires: codes.get(id) ?? null,
      })),
    };
  }

  /** A code that is traded once for a token of the client; an earlier code of the same client stops working. */
  newCode(item: ItemId, sender: ThisClient): PairingCode {
    this.mustBeClient(item);
    const code = Array.from(randomBytes(CODE_LENGTH), (byte) => CODE_LETTERS[byte % CODE_LETTERS.length]).join("");
    const expires = this.now() + CODE_LIFE_MS;
    this.db.prepare("delete from pairings where item = ? or expires <= ?").run(item, this.now());
    this.db.prepare("insert into pairings (code_hash, item, from_shared, expires) values (?, ?, ?, ?)").run(hashOf(code), item, Number(sender === SHARED), expires);
    return { code: `${code.slice(0, 5)}-${code.slice(5)}`, expires };
  }

  /** A new token in place of the client's old one. */
  newToken(item: ItemId, sender: ThisClient): string {
    this.mustBeClient(item);
    return this.replaceToken(item, sender === SHARED);
  }

  trade(written: string): { token: string; client: ThisClient } | null {
    const code = readPairingCode(written);
    const found = code && this.liveCodes().find((each) => each.hash === hashOf(code));
    if (!found || !isClient(this.outline, found.item)) return null;
    return { token: this.replaceToken(found.item, found.fromShared === 1), client: this.describe(found.item) };
  }

  retireShared(): void {
    if (!this.tokens().some(({ item }) => manages(this.outline, item))) throw new Refusal(409, LAST_MANAGING_CLIENT, []);
    this.setMeta(`retired-shared-token:${this.sharedHash}`, String(this.now()));
  }

  /** Throws when the batch may not stay: Settings, Clients and paired clients keep their place, and only a client that manages changes clients. */
  check(batch: Batch, sender: ThisClient): void {
    const paired = this.tokens().map(({ item }) => item);
    const moved = [...batch.changed.keys()].filter((item) => leavesItsPlace(batch, item, paired));
    const stays = [...moved, ...madePrivate(batch)];
    if (stays.length > 0) throw new Refusal(409, STAYS, withWhatWasDeletedUnder(stays, batch));

    const touched = sender === SHARED || manages(batch.before, sender.id) ? [] : [...batch.changed].filter(([item, fields]) => touchesClients(batch, item, fields)).map(([item]) => item);
    if (touched.length > 0) throw new Refusal(403, MANAGES_CLIENTS, touched);

    const lost = paired.filter((item) => manages(batch.before, item) && !manages(batch.after, item));
    const nobodyManages = !this.sharedWorks() && !paired.some((item) => manages(batch.after, item));
    if (lost.length > 0 && nobodyManages) throw new Refusal(409, LAST_MANAGING_CLIENT, withWhatChangedUnder(lost, batch));
  }

  /** A token or a code whose item is no longer a client stops working for good, whatever becomes of the item. */
  forgetFormerClients(): void {
    const items = this.db.prepare("select item from client_tokens union select item from pairings").all() as { item: ItemId }[];
    for (const { item } of items) {
      if (isClient(this.outline, item)) continue;
      this.db.prepare("delete from client_tokens where item = ?").run(item);
      this.db.prepare("delete from pairings where item = ?").run(item);
    }
  }

  private replaceToken(item: ItemId, fromShared: boolean): string {
    const token = `otl_${item}_${randomBytes(32).toString("base64url")}`;
    this.db.prepare("delete from pairings where item = ?").run(item);
    this.db
      .prepare("insert or replace into client_tokens (item, token_hash, from_shared, paired, last_used) values (?, ?, ?, ?, null)")
      .run(item, hashOf(token), Number(fromShared), this.now());
    return token;
  }

  private mustBeClient(item: ItemId): void {
    if (!isClient(this.outline, item)) throw new Refusal(404, "no such client");
  }

  private describe(item: ItemId): ThisClient {
    return { id: item, name: String(this.outline.read(item, "text") ?? ""), manages: manages(this.outline, item) };
  }

  private rows(): ItemId[] {
    return this.outline.childrenOf(CLIENTS);
  }

  private tokens() {
    return this.db.prepare("select item, from_shared as fromShared, last_used as lastUsed from client_tokens").all() as unknown as { item: ItemId; fromShared: number; lastUsed: number | null }[];
  }

  private liveCodes() {
    return this.db.prepare("select code_hash as hash, item, from_shared as fromShared, expires from pairings where expires > ?").all(this.now()) as unknown as { hash: string; item: ItemId; fromShared: number; expires: number }[];
  }

  private sharedWorks(): boolean {
    return this.sharedHash !== null && this.meta(`retired-shared-token:${this.sharedHash}`) === null;
  }

  private sharedLastUsed(): number | null {
    const used = this.meta(`shared-token-used:${this.sharedHash}`);
    return used === null ? null : Number(used);
  }

  private noteSharedUse(): void {
    if (this.now() - (this.sharedLastUsed() ?? 0) >= USE_NOTED_EVERY_MS) this.setMeta(`shared-token-used:${this.sharedHash}`, String(this.now()));
  }

  private meta(key: string): string | null {
    return (this.db.prepare("select value from meta where key = ?").get(key) as { value: string } | undefined)?.value ?? null;
  }

  private setMeta(key: string, value: string): void {
    this.db.prepare("insert into meta (key, value) values (?, ?) on conflict (key) do update set value = excluded.value").run(key, value);
  }
}

function hashOf(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

// ---- reading the outline ----------------------------------------------------------------

function isClient(tree: Tree, item: ItemId): boolean {
  return tree.read(item, "parent") === CLIENTS && tree.read(item, "deleted") !== true;
}

function manages(tree: Tree, item: ItemId): boolean {
  return isClient(tree, item) && tree.read(item, "prop:manages") === "yes" && !keepsFromManaging(tree.read(item, "prop:access"), textsUnder(tree, item));
}

function onlyReads(tree: Tree, item: ItemId): boolean {
  return readsOnly(tree.read(item, "prop:access"));
}

function textsUnder(tree: Tree, item: ItemId): string[] {
  return tree.childrenOf(item).map((child) => String(tree.read(child, "text") ?? ""));
}

function isUnder(tree: Tree, item: ItemId, above: ItemId): boolean {
  const seen = new Set<ItemId>();
  for (let parent = tree.read(item, "parent"); typeof parent === "string" && !seen.has(parent); parent = tree.read(parent, "parent")) {
    if (parent === above) return true;
    seen.add(parent);
  }
  return false;
}

function isPrivate(tree: Tree, item: ItemId): boolean {
  return keyNameIn((field) => tree.read(item, field)) !== null;
}

// ---- judging a batch ----------------------------------------------------------------------

function leavesItsPlace({ changed, before, after }: Batch, item: ItemId, paired: ItemId[]): boolean {
  const parent = after.read(item, "parent") ?? null;
  const moved = changed.get(item)!.has("parent") && parent !== before.read(item, "parent");
  if (!isFixedPlace(item)) return moved && paired.includes(item);
  return (changed.get(item)!.has("deleted") && after.read(item, "deleted") === true) || (moved && (parent === null || movesKeptOut(item, String(parent))));
}

function madePrivate({ changed, before, after }: Batch): ItemId[] {
  const sealsWhatIsRead = (tree: Tree, item: ItemId) => isPrivate(tree, item) && (isFixedPlace(item) || isUnder(tree, item, CLIENTS));
  return [...changed.keys()].filter((item) => sealsWhatIsRead(after, item) && !sealsWhatIsRead(before, item));
}

function isFixedPlace(item: ItemId): boolean {
  return item === SETTINGS_ITEM || item === CLIENTS;
}

function touchesClients({ before, after }: Batch, item: ItemId, fields: Set<Field>): boolean {
  if (fields.size === 1 && fields.has("collapsed")) return false;
  return isUnder(before, item, CLIENTS) || isUnder(after, item, CLIENTS);
}

function withWhatWasDeletedUnder(items: ItemId[], { changed, before, after }: Batch): ItemId[] {
  const deleted = [...changed.keys()].filter((item) => after.read(item, "deleted") === true && items.some((above) => isUnder(before, item, above)));
  return [...new Set([...items, ...deleted])];
}

function withWhatChangedUnder(items: ItemId[], { changed, before, after }: Batch): ItemId[] {
  const under = [...changed.keys()].filter((item) => items.some((above) => isUnder(before, item, above) || isUnder(after, item, above)));
  return [...new Set([...items, ...under])];
}
