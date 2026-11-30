import { Doc } from "./model";
import { attachmentTitle } from "./attachmentTitle";
import { Endpoint } from "./sync/client";
import { fileSizes } from "./sync/files";

const ASK_AGAIN_AFTER_MS = 30_000;

let sizes = new Map<string, number>();
let sizesFrom = "";
let askedAt = Number.NEGATIVE_INFINITY;
let asking = false;

export function fileSizeOf(hash: string): number | undefined {
  return sizes.get(hash);
}

export async function learnedNewFileSizes(doc: Doc, endpoint: Endpoint): Promise<boolean> {
  const sameServer = endpoint.server === sizesFrom;
  if (asking || (sameServer && (performance.now() - askedAt < ASK_AGAIN_AFTER_MS || !someAttachmentLacksSize(doc)))) return false;
  asking = true;
  try {
    const learned = await fileSizes(endpoint);
    askedAt = performance.now();
    sizesFrom = endpoint.server;
    const changed = learned.size !== sizes.size || [...learned].some(([hash, size]) => sizes.get(hash) !== size);
    sizes = learned;
    return changed;
  } catch {
    return false;
  } finally {
    asking = false;
  }
}

function someAttachmentLacksSize(doc: Doc): boolean {
  return Object.values(doc.items).some((item) => {
    const attachment = attachmentTitle(item.text);
    return attachment !== null && !sizes.has(attachment.hash);
  });
}
