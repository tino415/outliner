export const ATTACHMENT = /(!?)\[([^\]\n]*)\]\(att:([0-9a-f]{64})\)/;

const WHOLE_TITLE = new RegExp(`^\\s*${ATTACHMENT.source}\\s*$`);

export interface AttachmentTitle {
  image: boolean;
  video: boolean;
  name: string;
  hash: string;
}

/** An attachment child is an item whose whole title is one attachment link (doc/adr/0072). */
export function attachmentTitle(text: string): AttachmentTitle | null {
  const found = WHOLE_TITLE.exec(text);
  return found && { image: found[1] === "!", video: found[1] === "" && isVideoName(found[2]), name: found[2], hash: found[3] };
}

export function isVideoName(name: string): boolean {
  return /\.(?:mp4|m4v|webm|mov)$/i.test(name);
}

/** A picture or a video shows on its row and folds to its name. */
export function showsInPlace(attachment: AttachmentTitle | null): boolean {
  return attachment !== null && (attachment.image || attachment.video);
}
