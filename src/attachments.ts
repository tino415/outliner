import { Endpoint, SyncError } from "./sync/client";
import { downloadFile, sha256Hex, uploadFile } from "./sync/files";
import { copyText } from "./clipboard";
import { renderMarkdown } from "./markdown";
import { fileSizeOf } from "./fileSizes";
import { FileToRead, NOT_LOADED, Spoken, canReadAloud, readAloud, speechOfMarkdown, speechOfText, stopReading } from "./readAloud";
import { fillDiagrams } from "./diagrams";
import { annotatedViews, bindAnnotating } from "./annotating";
import { PAGE_ANNOTATING_SCRIPT, PAGE_ANNOTATING_STYLE, annotatedPage } from "./pageAnnotating";
import { ItemId } from "./model";
import { isVideoName } from "./attachmentTitle";
import { attachmentLink, typeFromName } from "./attachmentLinks";
import { SLOW_TEXT } from "./syncing";
import { toast } from "./chrome";

/*
 * Attached files in the browser (doc/adr/0028). A file is kept in IndexedDB
 * under its SHA-256 as soon as it is attached, so it shows offline and on a
 * device without sync; it goes to the sync server on the next sync. A file
 * attached elsewhere is fetched once and then kept here too.
 */

interface StoredFile {
  hash: string;
  type: string;
  blob: Blob;
  uploaded: boolean;
}

let endpointNow: () => Endpoint | null = () => null;
let uploadEndpointNow: () => Endpoint | null = () => null;

export function bindAttachments(endpoint: () => Endpoint | null, uploadEndpoint: () => Endpoint | null): void {
  endpointNow = endpoint;
  uploadEndpointNow = uploadEndpoint;
  showPreviewsIn(document.body);
  new MutationObserver((records) => {
    for (const record of records) record.addedNodes.forEach((node) => node instanceof Element && showPreviewsIn(node));
  }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener("mousedown", (event) => {
    if ((event.target as Element).closest?.(".att-image, .att-is-file .att-label")) event.preventDefault();
  });
  document.addEventListener("click", (event) => {
    const attachment = (event.target as Element).closest?.<HTMLElement>(".att");
    const clickedPreview = (event.target as Element).closest?.(".att-image, .att-is-file .att-label");
    if (attachment && clickedPreview) void openAttachment(attachment);
  });
  document.addEventListener("focusin", (event) => {
    for (const video of (event.target as Element).querySelectorAll?.<HTMLVideoElement>(".att-video") ?? []) video.pause();
  });
}

/** Keeps the files and returns the note lines that link them. */
export async function keepFiles(files: File[]): Promise<string[]> {
  const links: string[] = [];
  for (const file of files) {
    const hash = await sha256Hex(await file.arrayBuffer());
    const type = file.type || "application/octet-stream";
    await save({ hash, type, blob: file, uploaded: false });
    links.push(attachmentLink(file.name || "pasted", hash, type));
  }
  void uploadPendingFiles();
  return links;
}

let uploading = false;
let uploadAgain = false;
let slowedDown = { token: "", until: 0 };

/** One run at a time, so that no file goes to the server twice; a call during a run has it look once more. */
export async function uploadPendingFiles(): Promise<void> {
  uploadAgain = true;
  if (uploading) return;
  uploading = true;
  while (uploadAgain) {
    uploadAgain = false;
    await uploadEachPending().catch((error) => console.warn("attachment not uploaded yet", error));
  }
  uploading = false;
}

async function uploadEachPending(): Promise<void> {
  const endpoint = uploadEndpointNow();
  if (!endpoint || (slowedDown.token === endpoint.token && Date.now() < slowedDown.until)) return;
  for (const file of (await allFiles()).filter((stored) => !stored.uploaded)) {
    await uploadFile(endpoint, file.hash, file.type, file.blob).catch((error) => waitWhenSlowedDown(endpoint, error));
    await save({ ...file, uploaded: true });
  }
}

function waitWhenSlowedDown({ token }: Endpoint, error: unknown): never {
  if (error instanceof SyncError && error.retryAfter !== undefined) {
    slowedDown = { token, until: Date.now() + error.retryAfter * 1000 };
    toast(SLOW_TEXT);
  }
  throw error;
}

const urls = new Map<string, Promise<string | null>>();

function urlFor(hash: string): Promise<string | null> {
  if (!urls.has(hash)) {
    const url = blobFor(hash).then((blob) => (blob ? URL.createObjectURL(blob) : null));
    urls.set(hash, url);
    url.then((found) => found ?? urls.delete(hash));
  }
  return urls.get(hash)!;
}

async function blobFor(hash: string): Promise<Blob | null> {
  const local = await load(hash);
  if (local) return local.blob;
  const endpoint = endpointNow();
  if (!endpoint) return null;
  const fetched = await downloadFile(endpoint, hash).catch(() => null);
  if (fetched) await save({ hash, type: fetched.type, blob: fetched, uploaded: true });
  return fetched;
}

/** Safari plays a blob only when its type names a video. */
const videoUrls = new Map<string, Promise<string | null>>();

function videoUrlFor(hash: string, name: string): Promise<string | null> {
  if (!videoUrls.has(hash)) {
    const url = blobFor(hash).then((blob) => (blob ? URL.createObjectURL(new Blob([blob], { type: typeFromName(name) })) : null));
    videoUrls.set(hash, url);
    url.then((found) => found ?? videoUrls.delete(hash));
  }
  return videoUrls.get(hash)!;
}

const unplayable = new Set<string>();

function showPreviewsIn(root: Element): void {
  for (const image of root.querySelectorAll<HTMLImageElement>("img.att-image:not([src])")) {
    void urlFor(image.dataset.att!).then((url) => {
      if (url) image.src = url;
      else image.classList.add("missing");
    });
  }
  for (const video of root.querySelectorAll<HTMLVideoElement>("video.att-video:not([src])")) {
    if (isVideoChild(video) && !video.closest(".picture-folded")) fillPlayer(video);
  }
}

function fillPlayer(video: HTMLVideoElement): void {
  const hash = video.dataset.att!;
  if (unplayable.has(hash)) return video.classList.add("unplayable");
  video.addEventListener("error", () => {
    unplayable.add(hash);
    video.classList.add("unplayable");
  });
  void videoUrlFor(hash, video.dataset.name ?? "").then((url) => {
    if (url) video.src = url;
  });
}

async function openAttachment(attachment: HTMLElement): Promise<void> {
  const opening = cancelledByEscapeOrPageChange();
  try {
    await openUnlessCancelled(attachment, opening.isCancelled);
  } finally {
    opening.stop();
  }
}

async function openUnlessCancelled(attachment: HTMLElement, isCancelled: () => boolean): Promise<void> {
  const hash = attachment.dataset.att!;
  const name = attachment.dataset.name ?? "";
  if (isVideoChild(attachment) && isVideoName(name)) return openVideo(hash, name, isCancelled);
  const url = await urlFor(hash);
  if (!url || isCancelled()) return;
  if (attachment.classList.contains("att-is-image")) return showViewer(url, name);
  const file = isAttachmentChild(attachment) ? await blobFor(hash) : null;
  if (isCancelled()) return;
  const itemId = attachment.closest<HTMLElement>(".item")?.dataset.id ?? null;
  if (file && isPageName(name)) return showPage(file, url, name, itemId, isCancelled).catch(() => download(url, name));
  const text = file ? await textOf(file) : null;
  if (isCancelled()) return;
  if (text !== null) return isMarkdownName(name) ? showMarkdown(text, url, name, itemId) : showText(text, url, name, itemId);
  download(url, name || "file");
}

/** An attachment child as it is read aloud: a markdown or text attachment by its content, any other by its name. A file not kept here is fetched only when the server reports it small enough to be text. */
export async function spokenFile({ item, file }: FileToRead): Promise<Spoken[]> {
  const kept = await load(file.hash).catch(() => undefined);
  const size = kept?.blob.size ?? fileSizeOf(file.hash);
  if (size === undefined || size > LARGEST_SHOWN_TEXT) return [{ item, text: file.name }];
  const blob = kept?.blob ?? (await blobFor(file.hash).catch(() => null));
  if (!blob) return [{ item, text: `${file.name}. ${NOT_LOADED}` }];
  const text = await textOf(blob);
  if (text === null) return [{ item, text: file.name }];
  return [{ item, text: file.name }, ...speechOf(text, file.name).map((part) => ({ item, text: part }))];
}

function speechOf(text: string, name: string): string[] {
  if (!isMarkdownName(name)) return speechOfText(text);
  try {
    return speechOfMarkdown(text);
  } catch (error) {
    console.warn("markdown not read as markdown", error);
    return speechOfText(text);
  }
}

function cancelledByEscapeOrPageChange(): { isCancelled: () => boolean; stop: () => void } {
  const address = location.href;
  let escaped = false;
  const noteEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape") escaped = true;
  };
  document.addEventListener("keydown", noteEscape, true);
  return {
    isCancelled: () => escaped || location.href !== address,
    stop: () => document.removeEventListener("keydown", noteEscape, true),
  };
}

function isAttachmentChild(element: Element): boolean {
  return element.closest(".attachment > .row .text") !== null;
}

function isVideoChild(element: Element): boolean {
  return element.closest(".video-child > .row .text, .title.video-child") !== null;
}

function isPageName(name: string): boolean {
  return /\.html?$/i.test(name);
}

function isMarkdownName(name: string): boolean {
  return /\.(?:md|markdown)$/i.test(name);
}

const LARGEST_SHOWN_TEXT = 1_000_000;

async function textOf(file: Blob): Promise<string | null> {
  if (file.size > LARGEST_SHOWN_TEXT) return null;
  const bytes = await file.arrayBuffer().catch(() => null);
  const text = bytes === null ? null : decodedAsUtf8(bytes);
  return text === null || text.includes("\0") ? null : text;
}

function decodedAsUtf8(bytes: ArrayBuffer): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function download(url: string, name: string): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
}

// ---- the viewers -------------------------------------------------------------------------

let closeViewer: (() => void) | null = null;

function showViewer(url: string, name: string): void {
  if (closeViewer) return;
  const viewer = Object.assign(document.createElement("div"), { className: "viewer" });
  viewer.setAttribute("role", "dialog");
  viewer.setAttribute("aria-label", name || "Picture");
  const picture = Object.assign(document.createElement("img"), { src: url, alt: name });
  viewer.append(picture);
  const closeAndGoBack = showUntilEscapeOrBack(viewer);

  const view = { scale: 1, x: 0, y: 0 };
  const paint = () => (picture.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`);
  const zoomBy = (factor: number) => {
    view.scale = Math.min(8, Math.max(1, view.scale * factor));
    keepOnScreen();
  };
  const keepOnScreen = () => {
    const reachX = (picture.offsetWidth * (view.scale - 1)) / 2;
    const reachY = (picture.offsetHeight * (view.scale - 1)) / 2;
    view.x = Math.min(reachX, Math.max(-reachX, view.x));
    view.y = Math.min(reachY, Math.max(-reachY, view.y));
    paint();
  };
  viewer.addEventListener("wheel", (event) => {
    event.preventDefault();
    zoomBy(event.deltaY < 0 ? 1.15 : 1 / 1.15);
  }, { passive: false });

  const pointers = new Map<number, { x: number; y: number }>();
  picture.addEventListener("pointerdown", (event) => {
    picture.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  });
  picture.addEventListener("pointermove", (event) => {
    const before = pointers.get(event.pointerId);
    if (!before) return;
    const others = [...pointers].filter(([id]) => id !== event.pointerId).map(([, point]) => point);
    if (others.length === 1) zoomBy(Math.hypot(event.clientX - others[0].x, event.clientY - others[0].y) / Math.hypot(before.x - others[0].x, before.y - others[0].y));
    else if (view.scale > 1) Object.assign(view, { x: view.x + event.clientX - before.x, y: view.y + event.clientY - before.y });
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    keepOnScreen();
  });
  for (const type of ["pointerup", "pointercancel"]) picture.addEventListener(type, (event) => pointers.delete((event as PointerEvent).pointerId));

  viewer.addEventListener("click", (event) => event.target === viewer && closeAndGoBack());
}

const LARGEST_DATA_URL_PAGE = 1_400_000;

async function showPage(file: Blob, fileUrl: string, name: string, itemId: ItemId | null, isCancelled: () => boolean): Promise<void> {
  const page = new Blob([PAGE_PREFIX, file], { type: "text/html;charset=utf-8" });
  const dataUrl = file.size > LARGEST_DATA_URL_PAGE ? null : await dataUrlOf(page);
  if (closeViewer || isCancelled()) return;
  const blobUrl = dataUrl === null ? URL.createObjectURL(page) : null;
  const viewer = viewerWithBar(name, "");
  const frame = Object.assign(document.createElement("iframe"), { className: "viewer-frame", title: name, referrerPolicy: "no-referrer" });
  frame.setAttribute("sandbox", "allow-scripts");
  frame.src = dataUrl ?? blobUrl!;
  viewer.append(frame);

  let droppingComment = false;
  const closeOnMessage = (event: MessageEvent) => {
    if (event.source !== frame.contentWindow || event.data?.type !== "close-viewer" || droppingComment) return;
    if (!history.state?.annotating) return closeAndGoBack();
    droppingComment = true;
    window.addEventListener("popstate", () => (droppingComment = false), { once: true });
    history.back();
  };
  window.addEventListener("message", closeOnMessage);
  const focusedBefore = document.activeElement as HTMLElement | null;
  let stopAnnotating = () => {};
  const closeAndGoBack = showUntilEscapeOrBack(viewer, () => {
    window.removeEventListener("message", closeOnMessage);
    stopAnnotating();
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    focusedBefore?.focus();
  });
  bindBar(viewer, fileUrl, name, closeAndGoBack);
  if (itemId) stopAnnotating = bindAnnotating(viewer, itemId, annotatedPage(frame), closeAndGoBack);
  viewer.querySelector<HTMLElement>(".viewer-close")!.focus();
}

async function openVideo(hash: string, name: string, isCancelled: () => boolean): Promise<void> {
  const url = await videoUrlFor(hash, name);
  if (!url || isCancelled()) return;
  if (unplayable.has(hash)) return download(url, name);
  showVideo(hash, url, name);
}

function showVideo(hash: string, url: string, name: string): void {
  if (closeViewer) return;
  for (const player of document.querySelectorAll<HTMLVideoElement>("video.att-video")) player.pause();
  const viewer = viewerWithBar(name, "");
  const video = Object.assign(document.createElement("video"), { className: "viewer-video", src: url, controls: true, playsInline: true });
  video.setAttribute("aria-label", name);
  viewer.append(video);
  const focusedBefore = document.activeElement as HTMLElement | null;
  const downloadUnplayable = () => {
    unplayable.add(hash);
    closeAndGoBack();
    download(url, name);
  };
  const closeAndGoBack = showUntilEscapeOrBack(viewer, () => {
    video.removeEventListener("error", downloadUnplayable);
    video.pause();
    focusedBefore?.focus();
  });
  bindBar(viewer, url, name, closeAndGoBack);
  video.addEventListener("error", downloadUnplayable);
  viewer.querySelector<HTMLElement>(".viewer-close")!.focus();
  video.play().catch(() => {});
}

const READ_BUTTON = `<button class="link-button viewer-read" type="button">Read aloud</button>`;
const SOURCE_BUTTON = `<button class="link-button viewer-toggle viewer-source" type="button" aria-pressed="false">Source</button>`;
const WRAP_BUTTON = `<button class="link-button viewer-toggle viewer-wrap" type="button" aria-pressed="true">Wrap</button>`;
const COPY_BUTTON = `<button class="link-button viewer-copy" type="button">Copy</button>`;

const COPIED_SHOWS_FOR_MS = 2000;

function showText(text: string, fileUrl: string, name: string, itemId: ItemId | null): void {
  if (closeViewer) return;
  const viewer = viewerWithBar(name, READ_BUTTON + WRAP_BUTTON + COPY_BUTTON);
  const source = sourceViewOf(text);
  viewer.append(source);
  bindTextViewer(viewer, text, fileUrl, name, () => speechOfText(text), { itemId, views: [source] });
  source.focus();
}

function showMarkdown(text: string, fileUrl: string, name: string, itemId: ItemId | null): void {
  if (closeViewer) return;
  const html = renderedOrNull(text);
  if (html === null) return showText(text, fileUrl, name, itemId);
  const viewer = viewerWithBar(name, READ_BUTTON + SOURCE_BUTTON + WRAP_BUTTON + COPY_BUTTON);
  const rendered = Object.assign(document.createElement("article"), { className: "viewer-markdown", tabIndex: 0, innerHTML: html });
  const source = Object.assign(sourceViewOf(text), { hidden: true });
  viewer.querySelector<HTMLElement>(".viewer-wrap")!.hidden = true;
  viewer.append(rendered, source);
  bindTextViewer(viewer, text, fileUrl, name, () => speechOfMarkdown(text), { itemId, views: [rendered, source] });
  bindSourceSwitch(viewer, rendered, source);
  scrollToHeadingsOnAnchorLinks(rendered);
  fillDiagrams(rendered);
  rendered.focus();
}

function renderedOrNull(text: string): string | null {
  try {
    return renderMarkdown(text);
  } catch (error) {
    console.warn("markdown not rendered", error);
    return null;
  }
}

function sourceViewOf(text: string): HTMLElement {
  return Object.assign(document.createElement("pre"), { className: "viewer-text", tabIndex: 0, textContent: text });
}

interface Annotated {
  itemId: ItemId | null;
  views: HTMLElement[];
}

function bindTextViewer(viewer: HTMLElement, text: string, fileUrl: string, name: string, speech: () => string[], annotated: Annotated): void {
  const focusedBefore = document.activeElement as HTMLElement | null;
  let reading: number | null = null;
  let stopAnnotating = () => {};
  const closeAndGoBack = showUntilEscapeOrBack(viewer, () => {
    if (reading !== null) stopReading(reading);
    stopAnnotating();
    focusedBefore?.focus();
  });
  bindBar(viewer, fileUrl, name, closeAndGoBack);
  if (annotated.itemId) stopAnnotating = bindAnnotating(viewer, annotated.itemId, annotatedViews(annotated.views), closeAndGoBack);

  const read = viewer.querySelector<HTMLElement>(".viewer-read")!;
  read.hidden = !canReadAloud();
  read.addEventListener("click", () => {
    reading = readAloud(speech().map((part) => ({ item: null, text: part })), { source: name });
  });

  const wrap = viewer.querySelector<HTMLElement>(".viewer-wrap")!;
  wrap.addEventListener("click", () => {
    const wrapped = wrap.getAttribute("aria-pressed") !== "true";
    wrap.setAttribute("aria-pressed", String(wrapped));
    viewer.querySelector(".viewer-text")!.classList.toggle("unwrapped", !wrapped);
  });

  const copy = viewer.querySelector<HTMLElement>(".viewer-copy")!;
  let copiedTimer: number | undefined;
  copy.addEventListener("click", () => {
    copyText(text);
    copy.textContent = "Copied";
    clearTimeout(copiedTimer);
    copiedTimer = window.setTimeout(() => (copy.textContent = "Copy"), COPIED_SHOWS_FOR_MS);
  });
}

function bindSourceSwitch(viewer: HTMLElement, rendered: HTMLElement, source: HTMLElement): void {
  const toggle = viewer.querySelector<HTMLElement>(".viewer-source")!;
  const wrap = viewer.querySelector<HTMLElement>(".viewer-wrap")!;
  const scrollOf = new Map([rendered, source].map((view) => [view, { top: 0, left: 0 }]));
  toggle.addEventListener("click", () => {
    const showingSource = toggle.getAttribute("aria-pressed") !== "true";
    const [leaving, entering] = showingSource ? [rendered, source] : [source, rendered];
    scrollOf.set(leaving, { top: leaving.scrollTop, left: leaving.scrollLeft });
    leaving.hidden = true;
    entering.hidden = false;
    wrap.hidden = !showingSource;
    toggle.setAttribute("aria-pressed", String(showingSource));
    entering.scrollTop = scrollOf.get(entering)!.top;
    entering.scrollLeft = scrollOf.get(entering)!.left;
    entering.focus({ preventScroll: true });
  });
}

function scrollToHeadingsOnAnchorLinks(rendered: HTMLElement): void {
  rendered.addEventListener("click", (event) => {
    const href = (event.target as Element).closest?.("a")?.getAttribute("href");
    if (!href?.startsWith("#")) return;
    event.preventDefault();
    const heading = headingFor(rendered, href.slice(1));
    if (heading) rendered.scrollTop += heading.getBoundingClientRect().top - rendered.getBoundingClientRect().top;
  });
}

function headingFor(rendered: HTMLElement, fragment: string): HTMLElement | null {
  const anchor = decodedFragment(fragment);
  const headingWith = (name: string) => rendered.querySelector<HTMLElement>(`[data-anchor="${CSS.escape(name)}"]`);
  return headingWith(anchor) ?? headingWith(anchor.toLowerCase());
}

function decodedFragment(fragment: string): string {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
}

export function selectShownText(): boolean {
  if (document.activeElement instanceof HTMLInputElement) return false;
  const shown = document.querySelector(".viewer-text:not([hidden]), .viewer-markdown:not([hidden])");
  if (!shown) return false;
  getSelection()?.selectAllChildren(shown);
  return true;
}

function viewerWithBar(name: string, buttonsBeforeDownload: string): HTMLElement {
  const viewer = Object.assign(document.createElement("div"), { className: "viewer viewer-page" });
  viewer.setAttribute("role", "dialog");
  viewer.setAttribute("aria-label", name);
  const bar = Object.assign(document.createElement("header"), { className: "viewer-bar" });
  bar.innerHTML =
    `<span class="viewer-name"></span>` +
    buttonsBeforeDownload +
    `<button class="link-button viewer-download" type="button">Download</button>` +
    `<button class="icon-button viewer-close" type="button" aria-label="Close"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" /></svg></button>`;
  bar.querySelector(".viewer-name")!.textContent = name;
  viewer.append(bar);
  return viewer;
}

function bindBar(viewer: HTMLElement, fileUrl: string, name: string, closeAndGoBack: () => void): void {
  viewer.querySelector(".viewer-close")!.addEventListener("click", closeAndGoBack);
  viewer.querySelector(".viewer-download")!.addEventListener("click", () => download(fileUrl, name || "file"));
}

const PAGE_CSP =
  "default-src 'none'; script-src 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'";

const PAGE_SCRIPT = `
addEventListener("click", (event) => {
  const link = event.target.closest && event.target.closest("a, area");
  const href = link && (link.getAttribute("href") ?? link.getAttributeNS("http://www.w3.org/1999/xlink", "href"));
  if (typeof href !== "string") return;
  event.preventDefault();
  if (href[0] !== "#") return;
  const id = decodeURIComponent(href.slice(1));
  const target = id === "" ? document.documentElement : document.getElementById(id) || document.getElementsByName(id)[0];
  if (target) target.scrollIntoView();
}, true);
addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !event.defaultPrevented) parent.postMessage({ type: "close-viewer" }, "*");
});`;

const PAGE_PREFIX =
  `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer">` +
  `<meta http-equiv="Content-Security-Policy" content="${PAGE_CSP}">` +
  `<style>${PAGE_ANNOTATING_STYLE}</style>` +
  `<script>${PAGE_SCRIPT}${PAGE_ANNOTATING_SCRIPT}</script>`;

function dataUrlOf(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Back closes the viewer, unless it only leaves a step the viewer pushed on top of its own, such as a comment being written. */
function showUntilEscapeOrBack(viewer: HTMLElement, onClose: () => void = () => {}): () => void {
  document.body.append(viewer);
  const opened = `${Date.now()}-${Math.random()}`;
  history.pushState({ viewer: opened }, "");
  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    closeAndGoBack();
  };
  const remove = () => {
    viewer.remove();
    document.removeEventListener("keydown", closeOnEscape, true);
    window.removeEventListener("popstate", removeUnlessStillOpened);
    onClose();
    closeViewer = null;
  };
  const removeUnlessStillOpened = () => {
    if (history.state?.viewer !== opened) remove();
  };
  const closeAndGoBack = () => {
    const stepsOnTop = history.state?.viewer === opened && history.state.annotating ? 1 : 0;
    remove();
    history.go(-1 - stepsOnTop);
  };
  document.addEventListener("keydown", closeOnEscape, true);
  window.addEventListener("popstate", removeUnlessStillOpened);
  closeViewer = remove;
  return closeAndGoBack;
}

// ---- IndexedDB ---------------------------------------------------------------------------

let opened: Promise<IDBDatabase> | null = null;

function database(): Promise<IDBDatabase> {
  opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("outliner-lab-files", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("files", { keyPath: "hash" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opened;
}

async function inStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const store = (await database()).transaction("files", mode).objectStore("files");
  return new Promise((resolve, reject) => {
    const request = run(store);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const save = (file: StoredFile) => inStore("readwrite", (store) => store.put(file));
const load = (hash: string) => inStore<StoredFile | undefined>("readonly", (store) => store.get(hash));
const allFiles = () => inStore<StoredFile[]>("readonly", (store) => store.getAll());

export async function storedFileBytes(): Promise<number> {
  const store = (await database()).transaction("files").objectStore("files");
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const walking = store.openCursor();
    walking.onsuccess = () => {
      const cursor = walking.result;
      if (!cursor) return resolve(bytes);
      bytes += (cursor.value as StoredFile).blob.size;
      cursor.continue();
    };
    walking.onerror = () => reject(walking.error);
  });
}
