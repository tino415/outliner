import type { Item, ItemId } from "./model";
import { isFileItem } from "./nodeTypes";

/*
 * A file is an item of type `file` whose text is the file's name; its bytes
 * are kept beside the outline under the item's id (doc/adr/0133). What the row
 * shows is told by the ending of the name.
 */

export interface FileItem {
  id: ItemId;
  name: string;
  image: boolean;
  video: boolean;
}

export function fileOf(item: Item): FileItem | null {
  return isFileItem(item) ? { id: item.id, name: item.text, image: isImageName(item.text), video: isVideoName(item.text) } : null;
}

/** A picture or a video shows on its row and folds to its name. */
export function showsInPlace(file: FileItem | null): boolean {
  return file !== null && (file.image || file.video);
}

export function isImageName(name: string): boolean {
  return /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico|heic|heif)\s*$/i.test(name);
}

export function isVideoName(name: string): boolean {
  return /\.(?:mp4|m4v|webm|mov)\s*$/i.test(name);
}

export function isPageName(name: string): boolean {
  return /\.html?\s*$/i.test(name);
}

const TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  html: "text/html",
  htm: "text/html",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
  heic: "image/heic",
  heif: "image/heif",
};

export const UNKNOWN_TYPE = "application/octet-stream";

export function typeFromName(name: string): string {
  return TYPES[name.trim().toLowerCase().split(".").pop() ?? ""] ?? UNKNOWN_TYPE;
}

/** The name a file gets as an item: on one line, and with the ending that tells a picture, a video or a page where its own has none. */
export function nameOfFile(name: string, type: string): string {
  const oneLine = name.replace(/\s+/g, " ").trim();
  const written = oneLine || (type.startsWith("image/") ? "pasted" : "file");
  const ending = Object.keys(TYPES).find((each) => TYPES[each] === type);
  return ending && !isToldByName(written, type) ? `${written}.${ending}` : written;
}

function isToldByName(name: string, type: string): boolean {
  if (type.startsWith("image/")) return isImageName(name);
  if (type.startsWith("video/")) return isVideoName(name);
  return type !== "text/html" || isPageName(name);
}

/** What a file row says where its size stands when its bytes are nowhere. */
export const NO_FILE = "no file";

export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kilobytes = roundedForSize(bytes / 1024);
  if (kilobytes < 1024) return `${kilobytes} KB`;
  return `${roundedForSize(bytes / 1024 / 1024)} MB`;
}

function roundedForSize(value: number): number {
  return value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
}
