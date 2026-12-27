import {
  Doc,
  ItemId,
  ROOT,
  WORD_IDS,
  Part,
  isAboutItem,
  isKept,
  isReadOnly,
  keptNotice,
  movesKeptOut,
  readOnlyNotice,
  withSettingsItems,
  withoutKeptAbouts,
  withoutHelp,
  ancestors,
  childrenInOrder,
  indexInParent,
  insertChild,
  titleWithTags,
  isDescendant,
  moveTo,
  newChildIndex,
  remove,
  setFlags,
  setItemProperty,
  setNote,
  setText,
} from "../src/model";
import { TypedLine, isCodeNode, propertiesNotInLineForm, readTypedLine, typeOf, typedTitle } from "../src/nodeTypes";
import { fencedForm, withoutCodeType } from "../src/codeNodes";
import { exportJson, exportMarkdown, exportOpml, graft, parseIndentedText } from "../src/transfer";
import { attachmentChildren, attachmentLink, attachmentsToChildren, linksAttachment, sizeText, typeFromName, withoutAttachment, withoutAttachmentChildren } from "../src/attachmentLinks";
import { attachmentTitle } from "../src/attachmentTitle";
import { deleteFile, downloadFile, fileSizes, sha256Hex, uploadFile } from "../src/sync/files";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Candidate, findItems, pathOf } from "../src/search";
import { parseQuery, queryMatches } from "../src/query";
import { Template, capture, captureTemplates, defaultsOf } from "../src/capture";
import { Cell, columnCells, declaredColumns, inferredColumns } from "../src/properties";
import { isSealed, propertyKey, propertyLines, sealedKeyOf } from "../src/notes";
import { Clock, newDeviceId } from "../src/sync/clock";
import { Endpoint, SyncError, exchange, isOlderThanOutline, pair, thisClient } from "../src/sync/client";
import { OUTSIDE_REACH, READS_ONLY, ThisClient, readPairingCode } from "../src/sync/protocol";
import { countOfSubtrees } from "../src/sync/reach";
import { SCHEMA, liftWhatChanged } from "../src/migrations";
import { Replica, diff, materialize, merge } from "../src/sync/replica";
import { MAX_TITLE_LENGTH, noteProblem, titleProblem } from "../src/writingRules";
import { problemWith } from "../src/checks";
import { SETTING_ROWS, rowsOf, settingsAsText } from "../src/settingsHelp";
import { configPath, saveConnection, writableConfig } from "./config";
import { watch } from "./watch";
import { Sizes, sizeField, sizeOf, tree, treesFromJson } from "./trees";
import { isLogbookItem, noteRefusal, sealedForNotes, withMovesLogged, withNoteLogged } from "../src/logbook";
import { liveMirrorTarget } from "../src/mirrors";

export const USAGE = `outline: read and change the synced outline

usage: outline <command> [arguments] [options]

commands:
  show [ITEM]              the outline, or one item and everything under it;
                           an attached file's size follows its title
  find QUERY               items whose text contains every word of QUERY
                           (--query: QUERY in the language of query views, as
                           #tag is:open under:"A/B" has:KEY -word OR due:<+7d)
  add TEXT                 a new item; TEXT "-" alone reads a subtree from
                           stdin, as indented "- " lines or, when it starts
                           with { or [, as the JSON show --json prints, and
                           prints each new item with its id (--json: the
                           tree); the parent goes in --under, never before
                           the text or "-"
                           Writing rules: a title is one line of at most 200
                           characters, best under 80; one idea per item. A
                           list is children, never lines in a note: write a
                           subtree with one add - --under ITEM. A note is a
                           short paragraph with no list lines or headings;
                           code fences and attachment links are fine.
                           An item whose note is one code fence is a code
                           node; its title is the caption. --json gives its
                           code without the fences, with the properties
                           type: code and language.
                           A quote is "> words — source": the words are
                           its title, the source its property; a plain
                           title that starts with > is written \\>.
  edit ITEM TEXT           replace an item's text (TEXT "-" reads it from
                           stdin, which must not be empty)
  note ITEM TEXT           replace an item's note ("" removes it, "-" reads
                           it from stdin, which must not be empty)
  log ITEM TEXT            add TEXT as a line with the time, first in ITEM's
                           Logbook: child, which it makes when ITEM has
                           none (TEXT "-" reads it from stdin); prints the
                           line's id; --note TEXT gives the line a note
  done ITEM / undone ITEM  complete or reopen an item
  move ITEM --under ITEM   move an item and everything under it; --before
                           or --after ITEM put it beside ITEM instead
  set ITEM KEY VALUE       set a property of an item; an empty VALUE
                           removes it
  capture TEXT             file TEXT with a capture template (--template NAME,
                           the first by default) and --set KEY=VALUE properties;
                           an asked default (:ask: grams=100) is written
                           unless --set gives its key
  rm ITEM                  delete an item and everything under it
  attach ITEM FILE         upload FILE and add it as a child of ITEM, placed
                           like any new child, titled with its link; prints
                           the child's id
  detach [ITEM] HASH       take the attachment's link out of ITEM's note and
                           its children, then delete the file unless another
                           item links it too; without ITEM, only delete the
                           file (same check)
  lift-attachments         move the attachment links in notes into children
                           of their items, once for the whole outline
  file ITEM [PATH]         save the file of ITEM, a child titled with its
                           att: link, to PATH or into a new temporary
                           directory under its own name; prints the path
                           and, on the next line, the size
  file HASH PATH           save the attached file with that hash to PATH
  export [ITEM]            --md (default), --opml or --json
  settings [KEY]           what each setting key does, where it is written
                           and the values it takes, or those of KEY
  pair CODE                connect this machine: trades the pairing code of an
                           item under Settings / Clients for a token and
                           writes it with the server to the config file, as
                           outline pair K7QM2-9XWPD --server URL
  whoami                   which client this is and what it may do
  watch                    keep running and print a line per change made
                           anywhere from now on: added, moved, completed
                           (or reopened), changed; --json for scripts

ITEM is an item id, or a path of item texts separated by "/", like
"Projects/Garden". "/" alone is the top of the outline.

options:
  --json         print JSON instead of text
  --ids          show item ids in text output
  --columns      show: a table of properties, parents summing their
                 children (columns from a ":columns:" property, or all)
  --logbook      show the Logbook: children, the columns an item entered and
                 when, and the notes logged on it
  --depth N      show only N levels
  --under ITEM   where add puts the new item (default: the top)
  --first        add or move to the first place instead of the last
  --before ITEM  add or move to just before ITEM, beside it
  --after ITEM   add or move to just after ITEM, beside it
  --note TEXT    a note for the item add or log creates
  --template T   the capture template named T, or with :key: T
  --set K=V      a property for capture; repeat for more
  --limit N      how many items find prints (default 20)
  --every N      how many seconds watch waits between asking (default 5)
  --server URL   the sync server (default: $OUTLINE_SERVER)
  --token TOKEN  its token (default: $OUTLINE_TOKEN)

OUTLINE_SERVER and OUTLINE_TOKEN can also be KEY=value lines in
$XDG_CONFIG_HOME/outline/config (~/.config/outline/config); the
environment wins over the file.
`;

export interface Outcome {
  output: string;
  code: number;
}

interface Options {
  json: boolean;
  logbook: boolean;
  columns: boolean;
  ids: boolean;
  first: boolean;
  query: boolean;
  depth?: number;
  under?: string;
  before?: string;
  after?: string;
  note?: string;
  template?: string;
  set: string[];
  limit: number;
  every: number;
  format: "md" | "opml" | "json";
  server?: string;
  token?: string;
}

export interface Streaming {
  print: (line: string) => void;
  signal?: AbortSignal;
}

const toStdout: Streaming = { print: (line) => process.stdout.write(`${line}\n`) };

type Env = Record<string, string | undefined>;

/** `env` holds the config file's values too; `shell` is the environment alone, which wins over the file. */
export async function run(argv: string[], env: Env, stdin = "", streaming = toStdout, shell = env): Promise<Outcome> {
  try {
    const { words, options } = parseArguments(argv);
    const [command, ...args] = words;
    if (!command || command === "help" || argv.includes("--help")) return { output: USAGE, code: command ? 0 : 1 };
    const endpoint = { server: options.server ?? env.OUTLINE_SERVER ?? "", token: options.token ?? env.OUTLINE_TOKEN ?? "" };
    if (command === "settings") return settingsOutcome(args[0], options.json);
    if (command === "pair") return await pairThisMachine(args[0], endpoint.server, shell);
    if (!endpoint.server || !endpoint.token) return fail("set OUTLINE_SERVER and OUTLINE_TOKEN in the environment or ~/.config/outline/config, or pass --server and --token");
    if (command === "watch") {
      await watch(endpoint, { ...streaming, json: options.json, intervalMs: options.every * 1000 });
      return { output: "", code: 0 };
    }
    if (command === "whoami") return await whoami(endpoint);
    const outline = await Outline.fetch(endpoint);
    const output = await perform(command, args, options, outline, stdin);
    return { output, code: 0 };
  } catch (error) {
    if (isOlderThanOutline(error)) return fail(`this outline CLI is older than the outline (CLI schema ${SCHEMA}, outline schema ${error.schema}). Update it.`);
    return fail((error as Error).message);
  }
}

async function pairThisMachine(written: string | undefined, server: string, shell: Env): Promise<Outcome> {
  const code = readPairingCode(written ?? "");
  if (!code) return fail("pair needs the code the app shows under an item of Settings / Clients, as in outline pair K7QM2-9XWPD --server URL");
  if (!server) return fail("pair needs the address of the sync server in --server");
  const path = configPath(shell);
  writableConfig(path);
  const { token, client } = await pair(server, code);
  saveConnection(path, { server, token });
  const winning = ["OUTLINE_SERVER", "OUTLINE_TOKEN"].filter((name) => shell[name]);
  const warning = winning.length > 0 ? `\n${winning.join(" and ")} in the environment ${winning.length > 1 ? "win" : "wins"} over ${path}; unset ${winning.length > 1 ? "them" : "it"} to connect as this client` : "";
  return { output: `paired as "${client.name}"${warning}`, code: 0 };
}

async function whoami(endpoint: Endpoint): Promise<Outcome> {
  const client = await thisClient(endpoint);
  if (!client) return fail("the server is older than this CLI and does not say who a token belongs to");
  const what = await reachInWords(endpoint, client);
  return { output: `${client.name}: ${what}${client.reach ? ";" : ","} ${client.access === "read" ? "reads only" : "reads and writes"}`, code: 0 };
}

async function reachInWords(endpoint: Endpoint, { reach }: ThisClient): Promise<string> {
  if (!reach) return "the whole outline";
  const { only, leftOut } = reach;
  if (only === "everything") return leftOut === 0 ? "the whole outline" : `everything but ${countOfSubtrees(leftOut)}`;
  if (only.length === 0) return "nothing";
  const { doc } = await Outline.fetch(endpoint);
  const paths = only.map((id) => (doc.items[id] ? pathNamed(doc, id) : id));
  return `only ${paths.join(", ")}${leftOut === 0 ? "" : `, ${countOfSubtrees(leftOut)} left out`}`;
}

function pathNamed(doc: Doc, id: ItemId): string {
  return id === ROOT ? "/" : [...ancestors(doc, id).filter((above) => above !== ROOT), id].map((each) => doc.items[each].text).join("/");
}

function settingsOutcome(key: string | undefined, asJson: boolean): Outcome {
  const rows = key ? rowsOf(key) : SETTING_ROWS;
  if (rows.length === 0) return fail(`${key} is not a setting; outline settings lists them`);
  return { output: asJson ? json(rows) : settingsAsText(key), code: 0 };
}

async function perform(command: string, args: string[], options: Options, outline: Outline, stdin: string): Promise<string> {
  const doc = outline.doc;
  switch (command) {
    case "show": {
      const top = resolve(doc, args[0] ?? "/");
      const shown = options.logbook ? doc : withoutLogbooks(doc);
      const sizes = await sizesOfAttachments(outline, subtreeIds(shown, top, options.depth));
      if (options.json) return json(tree(shown, top, sizes, options.depth, options.columns ? columnsOf(shown, top).cells : undefined));
      return options.columns ? showTable(shown, top, sizes, options) : showText(shown, top, sizes, options);
    }
    case "find": {
      const matched = options.query ? queryResults(doc, args.join(" "), options.limit) : findItems(doc, args.join(" "), options.limit);
      const sizes = await sizesOfAttachments(outline, matched.map((item) => item.id));
      const found = matched.map((item) => ({ ...item, text: titleWithTags(doc.items[item.id]), ...sizeField(doc, item.id, sizes) }));
      if (options.json) return json(found);
      return found.map((item) => `${item.id}  ${[...item.path, typedTitle(item.text, doc.items[item.id])].join(" / ")}${sizeAfterTitle(doc, item.id, sizes)}`).join("\n");
    }
    case "add": {
      if (args.length > 1 && args.includes("-")) {
        throw new Error(`add reads a subtree with "-" alone; put the parent in --under: ${subtreeCommand(args, options)}`);
      }
      refuseParentAsFirstWord(doc, args, options);
      const { parent, at } = place(doc, options);
      const text = args.join(" ");
      if (text === "-") {
        const incoming = readSubtree(requireStdin(stdin, ""));
        requireWellFormed(incoming);
        const result = graft(doc, incoming, parent, at);
        requireChecksPassed(result.doc, result.ids);
        await outline.save(result.doc);
        return options.json ? json(result.ids.map((id) => tree(result.doc, id, new Map()))) : createdLines(result.doc, result.ids);
      }
      if (!text) throw new Error("add needs some text");
      const typed = readTypedLine(text);
      const title = typed?.text ?? text;
      requireTitle(title);
      if (options.note) requireNote(options.note);
      const created = insertChild(doc, parent, at, title);
      const withNote = options.note ? setNote(created.doc, created.id, options.note) : created.doc;
      await outline.save(withTypedLine(withNote, created.id, typed));
      return options.json ? json({ id: created.id }) : created.id;
    }
    case "edit": {
      const written = textFrom(requireText(args, "edit"), stdin, "a title needs some text");
      const typed = readTypedLine(written);
      const title = typed?.text ?? written;
      requireTitle(title);
      return changeItem(outline, args, (next, id) => withTypedLine(setText(next, id, title), id, typed), "title");
    }
    case "note": {
      if (args[0]) writable(doc, resolve(doc, args[0]));
      const note = textFrom(args.slice(1).join(" "), stdin, 'note ITEM "" removes a note');
      requireNote(note);
      return changeItem(outline, args, (next, id) => setNote(isCodeNode(next.items[id]) ? withoutCodeType(next, id) : next, id, note), "note");
    }
    case "log": {
      const text = textFrom(args.slice(1).join(" "), stdin, "a note needs some text");
      if (!args[0] || !text) throw new Error("log needs ITEM TEXT");
      requireLoggedNote(text);
      if (options.note) requireNote(options.note);
      const id = takerOfNote(doc, args[0]);
      const logged = withNoteLogged(doc, id, text, new Date());
      if (!logged.line) throw new Error(`${doc.items[id].text} takes no note`);
      await outline.save(options.note ? setNote(logged.doc, logged.line, options.note) : logged.doc);
      return options.json ? json({ id: logged.line }) : logged.line;
    }
    case "done":
      return changeItem(outline, args, (next, id) => setFlags(next, id, { completed: true }), "completed");
    case "undone":
      return changeItem(outline, args, (next, id) => setFlags(next, id, { completed: false }), "completed");
    case "move": {
      if (!options.under && besideOf(options) === undefined) throw new Error("move needs --under, --before or --after ITEM");
      const { parent, at, beside } = place(doc, options);
      return changeItem(outline, args, (next, id) => {
        if (id === beside) throw new Error("cannot move an item beside itself");
        if (id === parent || isDescendant(next, parent, id)) throw new Error("cannot move an item under itself");
        if (movesKeptOut(id, parent) || isAboutItem(id)) throw new Error(keptNotice(id));
        return moveTo(next, id, parent, at);
      });
    }
    case "set": {
      if (args[0]) writable(doc, resolve(doc, args[0]));
      const [, key, ...words] = args;
      if (!key || !propertyKey(key)) throw new Error("set needs ITEM KEY VALUE; KEY is up to 64 letters, digits, - or _");
      return changeItem(
        outline,
        args,
        (next, id) => {
          requireChecked(next, id, key, words.join(" "));
          return setItemProperty(next, id, key, words.join(" "));
        },
        "properties",
      );
    }
    case "capture": {
      const text = args.join(" ");
      if (!text) throw new Error("capture needs some text");
      const templates = captureTemplates(doc);
      const template = options.template ? templateNamed(templates, options.template) : templates[0];
      if (!template) throw new Error(`no capture template named ${options.template}; there are ${templates.map((each) => each.name).join(", ")}`);
      const assigned = { ...byLowerKey(defaultsOf(template)), ...byLowerKey(propertiesFrom(options.set)) };
      const result = capture(doc, template, text, assigned, new Date());
      for (const [key, value] of Object.entries(assigned)) requireChecked(result.doc, result.id, key, value);
      for (const id of [result.target, ...ancestors(result.doc, result.target)]) writable(result.doc, id);
      await outline.save(result.doc);
      return options.json ? json({ id: result.id, under: result.target }) : result.id;
    }
    case "rm":
      return changeItem(outline, args, (next, id) => {
        if (isKept(id)) throw new Error(keptNotice(id));
        return remove(next, id);
      });
    case "attach": {
      const [item, path] = args;
      if (item) writable(outline.doc, resolve(outline.doc, item));
      if (!item || !path) throw new Error("attach needs ITEM FILE");
      const bytes = readLocalFile(path);
      const hash = await sha256Hex(bytes);
      const type = typeFromName(path);
      await uploadFile(outline.endpoint, hash, type, bytes).catch(inWordsOf(outline.endpoint, outline.doc.items));
      const parent = editable(resolve(outline.doc, item), "children");
      const child = insertChild(outline.doc, parent, newChildIndex(outline.doc, parent), attachmentLink(basename(path), hash, type));
      await outline.save(child.doc);
      return child.id;
    }
    case "detach":
      return detach(outline, args);
    case "lift-attachments": {
      const { doc: lifted, lifted: ids } = attachmentsToChildren(outline.doc);
      await outline.save(lifted);
      return ids.map((id) => `${id} ${describe(lifted, id)}`).join("\n");
    }
    case "file":
      return isHash(args[0]) ? saveFileByHash(outline, args) : saveAttachment(outline, args);
    case "export": {
      const top = resolve(doc, args[0] ?? "/");
      if (options.format === "opml") return exportOpml(doc, top);
      if (options.format === "json") return exportJson(doc);
      return exportMarkdown(doc, top).trimEnd();
    }
    default:
      throw new Error(`unknown command ${command}; run outline help`);
  }
}

const isHash = (word: string | undefined) => /^[0-9a-f]{64}$/.test(word ?? "");

async function saveFileByHash(outline: Outline, [hash, path]: string[]): Promise<string> {
  if (!path) throw new Error("file needs HASH PATH, or ITEM [PATH]; HASH is the 64 letters after att: in a note");
  writeFileSync(path, await downloaded(outline, hash));
  return path;
}

async function saveAttachment(outline: Outline, [item, given]: string[]): Promise<string> {
  if (!item) throw new Error("file needs ITEM [PATH], ITEM being the child titled with the attachment's link");
  const id = resolve(outline.doc, item);
  const attachment = attachmentTitle(outline.doc.items[id].text);
  if (!attachment) throw new Error(`${describe(outline.doc, id)} is not an attachment; file takes the child titled with an att: link`);
  const bytes = await downloaded(outline, attachment.hash);
  const path = given ?? join(mkdtempSync(join(tmpdir(), "outline-file-")), safeFileName(attachment.name));
  writeFileSync(path, bytes);
  return `${path}\n${sizeText(bytes.length)}`;
}

async function downloaded(outline: Outline, hash: string): Promise<Uint8Array> {
  const blob = await downloadFile(outline.endpoint, hash);
  if (!blob) throw new Error(`no file ${hash} on the server`);
  return new Uint8Array(await blob.arrayBuffer());
}

function safeFileName(name: string): string {
  const flat = name.replace(/[/\\]/g, "_").trim();
  return /^\.*$/.test(flat) ? "file" : flat;
}

async function detach(outline: Outline, args: string[]): Promise<string> {
  const [item, hash] = args.length === 1 ? [undefined, args[0]] : args;
  if (args.length > 2 || !/^[0-9a-f]{64}$/.test(hash ?? "")) throw new Error("detach needs [ITEM] HASH; HASH is the 64 letters after att: in a note");
  if (item) await unlinkAttachment(outline, resolveLinking(outline.doc, item, hash), hash);
  const current = await Outline.fetch(outline.endpoint);
  const { linkedFrom, unchecked } = otherUses(current.doc, hash, item ? resolve(current.doc, item) : undefined);
  if (linkedFrom.length) return linkedFrom.map((id) => `kept ${hash}, still linked from ${id} ${describe(current.doc, id)}`).join("\n");
  const deleted = await deleteFile(outline.endpoint, hash).catch((error: Error) => {
    if (!item) throw error;
    if (error instanceof SyncError && error.reason === OUTSIDE_REACH) return "kept";
    throw new Error(`unlinked ${hash} from the note, but ${error.message}; outline detach ${hash} deletes the file later`);
  });
  if (deleted === "kept") return `unlinked ${hash}; the file stays on the server, since a client with a limit deletes none`;
  if (!deleted && !item) throw new Error(`no file ${hash} on the server`);
  const report = deleted ? `deleted ${hash}` : `no file ${hash} on the server`;
  return unchecked ? `${report}\n${unchecked} private items were not checked for a link to it` : report;
}

function resolveLinking(doc: Doc, item: string, hash: string): ItemId {
  const id = writable(doc, resolve(doc, item));
  if (!linksAttachment(doc.items[id].note, hash) && attachmentChildren(doc, id, hash).length === 0) throw new Error(`${describe(doc, id)} has no link to att:${hash}`);
  return id;
}

async function unlinkAttachment(outline: Outline, id: ItemId, hash: string): Promise<void> {
  const unlinked = setNote(outline.doc, id, withoutAttachment(outline.doc.items[id].note, hash));
  await outline.save(withoutAttachmentChildren(unlinked, id, hash));
}

function otherUses(doc: Doc, hash: string, except: ItemId | undefined): { linkedFrom: ItemId[]; unchecked: number } {
  const others = Object.keys(doc.items).filter((id) => id !== ROOT && id !== except);
  return {
    linkedFrom: others.filter((id) => linksAttachment(doc.items[id].note, hash) || linksAttachment(doc.items[id].text, hash)),
    unchecked: others.filter((id) => isSealed(doc.items[id].note)).length,
  };
}

interface Place {
  parent: ItemId;
  at: number;
  beside?: ItemId;
}

function place(doc: Doc, options: Options): Place {
  const beside = besideOf(options);
  if (beside === undefined) {
    const parent = editable(writable(doc, resolve(doc, options.under ?? "/")), "children");
    return { parent, at: options.first ? 0 : newChildIndex(doc, parent) };
  }
  if (options.under !== undefined || options.first) throw new Error("--before and --after cannot go with --under or --first");
  const sibling = resolve(doc, beside);
  if (sibling === ROOT) throw new Error("the top of the outline has no place beside it");
  const at = indexInParent(doc, sibling) + (options.after !== undefined ? 1 : 0);
  return { parent: editable(writable(doc, doc.items[sibling].parent!), "children"), at, beside: sibling };
}

function refuseParentAsFirstWord(doc: Doc, args: string[], options: Options): void {
  const [first, ...rest] = args;
  const placed = options.under !== undefined || options.before !== undefined || options.after !== undefined;
  if (rest.length === 0 || placed || !namesItem(doc, first)) return;
  const command = commandLine("outline add", shellQuoted(rest.join(" ")), `--under ${shellWord(first)}`, noteOption(options), ...flags(options));
  throw new Error(`add takes the parent in --under, not as the first word: ${command}`);
}

function subtreeCommand(args: string[], options: Options): string {
  const words = args.filter((word) => word !== "-").join(" ");
  const placement = givenPlacement(options);
  const parent = placement.length > 0 ? placement : words ? [`--under ${shellWord(words)}`] : [];
  return commandLine("outline add -", ...parent, ...flags(options));
}

function givenPlacement(options: Options): string[] {
  const given: [string, string | undefined][] = [
    ["--under", options.under],
    ["--before", options.before],
    ["--after", options.after],
  ];
  return given.flatMap(([flag, item]) => (item === undefined ? [] : [`${flag} ${shellWord(item)}`]));
}

const noteOption = (options: Options) => (options.note === undefined ? "" : `--note ${shellQuoted(options.note)}`);
const flags = (options: Options) => [options.first ? "--first" : "", options.json ? "--json" : ""];
const commandLine = (...parts: string[]) => parts.filter(Boolean).join(" ");

const shellWord = (word: string) => (/^[\w./:@%+-]+$/.test(word) ? word : shellQuoted(word));
const shellQuoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

function namesItem(doc: Doc, word: string): boolean {
  if (Object.hasOwn(doc.items, word)) return word !== ROOT && !WORD_IDS.has(word);
  if (!word.includes("/")) return false;
  const named = itemAtExactPath(doc, word);
  return named !== undefined && named !== ROOT;
}

function itemAtExactPath(doc: Doc, path: string): ItemId | undefined {
  let current = ROOT;
  for (const step of pathSteps(path)) {
    const matches = doc.items[current].children.filter((child) => titledExactly(doc, child, step));
    if (matches.length !== 1) return undefined;
    current = matches[0];
  }
  return current;
}

function besideOf(options: Options): string | undefined {
  if (options.before !== undefined && options.after !== undefined) throw new Error("give either --before or --after, not both");
  return options.before ?? options.after;
}

/** The item, unless it is private: what is inside one can only change on a device with its key (doc/adr/0029). */
function writable(doc: Doc, id: ItemId): ItemId {
  if (isSealed(doc.items[id].note)) throw new Error(`${doc.items[id].text} is private: only a device with the key ${sealedKeyOf(doc.items[id].note)} can change what is in it`);
  return id;
}

function takerOfNote(doc: Doc, reference: string): ItemId {
  const named = resolve(doc, reference);
  if (named === ROOT) throw new Error("that is the top of the outline, not an item");
  const id = liveMirrorTarget(doc, named) ?? named;
  const refusal = noteRefusal(doc, id);
  if (refusal) throw new Error(refusal);
  writable(doc, sealedForNotes(doc, id) ?? id);
  return editable(id, "children");
}

function requireLoggedNote(text: string): void {
  const limit = `a logged note is one line of at most ${MAX_TITLE_LENGTH} characters`;
  if (text.includes("\n")) throw new Error(`${limit}: put the rest in --note TEXT`);
  if (text.length > MAX_TITLE_LENGTH) throw new Error(`${limit}, this one has ${text.length}: put the rest in --note TEXT`);
}

function readLocalFile(path: string): Uint8Array<ArrayBuffer> {
  try {
    return new Uint8Array(readFileSync(path));
  } catch (error) {
    throw new Error(`cannot read ${path}: ${(error as NodeJS.ErrnoException).code ?? (error as Error).message}`);
  }
}

function editable(id: ItemId, part: Part): ItemId {
  if (isReadOnly(id, part)) throw new Error(readOnlyNotice(id));
  return id;
}

async function changeItem(outline: Outline, args: string[], change: (doc: Doc, id: ItemId) => Doc, part?: Part): Promise<string> {
  if (!args[0]) throw new Error("which item? give an id or a path");
  const id = resolve(outline.doc, args[0]);
  if (id === ROOT) throw new Error("that is the top of the outline, not an item");
  if (part) editable(id, part);
  await outline.save(change(outline.doc, id));
  return id;
}

function templateNamed(templates: Template[], wanted: string): Template | undefined {
  const name = wanted.toLowerCase();
  return templates.find((template) => template.name.toLowerCase() === name) ?? templates.find((template) => template.key === name);
}

function propertiesFrom(assignments: string[]): Record<string, string> {
  return Object.fromEntries(
    assignments.map((assignment) => {
      const match = /^([\p{L}\p{N}_-]+)=(.*)$/u.exec(assignment);
      if (!match) throw new Error(`--set needs KEY=VALUE, not ${assignment}`);
      return [match[1], match[2]];
    }),
  );
}

function byLowerKey(properties: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(properties).map(([key, value]) => [key.toLowerCase(), value]));
}

function textFrom(argument: string, stdin: string, whenEmpty: string): string {
  return argument === "-" ? requireStdin(stdin, whenEmpty).replace(/[\r\n]+$/, "") : argument;
}

function readSubtree(stdin: string): Doc {
  const text = stdin.replace(/^\uFEFF/, "");
  return /^\s*[{[]/.test(text) ? treesFromJson(text) : parseIndentedText(text);
}

function requireStdin(stdin: string, whenEmpty: string): string {
  if (!stdin.trim()) throw new Error(`read nothing from stdin${whenEmpty ? `; ${whenEmpty}` : ""}`);
  return stdin;
}

function requireChecked(doc: Doc, id: ItemId, key: string, value: string): void {
  const problem = problemWith(doc, id, key, value);
  if (problem) throw new Error(problem);
}

function requireChecksPassed(doc: Doc, tops: ItemId[]): void {
  for (const id of tops.flatMap((top) => subtreeIds(doc, top))) {
    for (const [key, value] of Object.entries(doc.items[id].properties)) requireChecked(doc, id, key, value);
  }
}

/** A title written in a type's line form sets the type and its fields; a field the line leaves out is removed. */
function withTypedLine(doc: Doc, id: ItemId, typed: TypedLine | null): Doc {
  const type = typed && typeOf(typed);
  if (!typed || !type) return doc;
  return ["type", ...type.ownKeys].reduce((next, key) => setItemProperty(next, id, key, typed.properties[key] ?? ""), doc);
}

function requireTitle(title: string): void {
  const problem = titleProblem(title);
  if (problem) throw new Error(problem);
}

function requireNote(note: string): void {
  const problem = noteProblem(note);
  if (problem) throw new Error(problem);
}

function requireWellFormed(incoming: Doc): void {
  for (const [id, item] of Object.entries(incoming.items)) {
    if (id === ROOT) continue;
    requireTitle(item.text);
    if (!isCodeNode(item)) requireNote(item.note);
  }
}

function createdLines(doc: Doc, ids: ItemId[]): string {
  const lines: string[] = [];
  const walk = (id: ItemId, depth: number) => {
    lines.push(`${"  ".repeat(depth)}- ${typedTitle(doc.items[id].text, doc.items[id])}  [${id}]`);
    for (const child of childrenInOrder(doc, id)) walk(child, depth + 1);
  };
  ids.forEach((id) => walk(id, 0));
  return lines.join("\n");
}

function requireText(args: string[], command: string): string {
  const text = args.slice(1).join(" ");
  if (!text) throw new Error(`${command} needs the new text`);
  return text;
}

// ---- the outline on the server --------------------------------------------------------

/** What this client reaches of the outline, fetched from the server; `save` sends what changed and nothing else. */
class Outline {
  private constructor(
    readonly endpoint: Endpoint,
    private replica: Replica,
    private clock: Clock,
    readonly doc: Doc,
  ) {}

  static async fetch(endpoint: Endpoint): Promise<Outline> {
    const { changes, limited } = await exchange(endpoint, { since: 0, changes: [] });
    const replica: Replica = {};
    merge(replica, changes);
    const clock = new Clock(`cli-${newDeviceId()}`);
    for (const change of changes) clock.observe(change.clock);
    const fetched = materialize(replica);
    if (limited) return new Outline(endpoint, replica, clock, fetched);
    const withList = withoutHelp(withSettingsItems(fetched));
    await new Outline(endpoint, replica, clock, fetched).send(withList).catch(unlessItOnlyReads);
    return new Outline(endpoint, replica, clock, withList);
  }

  async save(next: Doc): Promise<void> {
    await this.send(next).catch(inWordsOf(this.endpoint, { ...this.doc.items, ...next.items }));
  }

  private async send(next: Doc): Promise<void> {
    const logged = withMovesLogged(this.doc, liftWhatChanged(this.doc, next), new Date());
    const changes = diff(withoutKeptAbouts(this.doc), withoutKeptAbouts(logged), this.replica, () => this.clock.tick());
    if (changes.length > 0) await exchange(this.endpoint, { since: Number.MAX_SAFE_INTEGER, changes });
  }
}

function unlessItOnlyReads(error: Error): void {
  if (!(error instanceof SyncError) || error.reason !== READS_ONLY) throw error;
}

function inWordsOf(endpoint: Endpoint, items: Doc["items"]): (error: Error) => Promise<never> {
  return async (error) => {
    throw (await reachRefusal(endpoint, items, error)) ?? error;
  };
}

/** The refusal of a change past what this client may do, in words that name the client and the items. */
async function reachRefusal(endpoint: Endpoint, items: Doc["items"], error: Error): Promise<Error | null> {
  if (!(error instanceof SyncError) || (error.reason !== OUTSIDE_REACH && error.reason !== READS_ONLY)) return null;
  const name = (await thisClient(endpoint).catch(() => null))?.name ?? "this client";
  if (error.reason === READS_ONLY) return new Error(`refused, "${name}" only reads`);
  const refused = (error.items ?? []).map((id) => (id === ROOT ? "/" : items[id]?.text || id));
  return new Error(`refused, outside what "${name}" reaches: ${refused.join(", ")}`);
}

// ---- items by id or path --------------------------------------------------------------

function resolve(doc: Doc, reference: string): ItemId {
  if (reference === "/" || reference === "") return ROOT;
  if (doc.items[reference]) return reference;
  let current = ROOT;
  for (const step of pathSteps(reference)) {
    const children = doc.items[current].children;
    const exact = children.filter((child) => titledExactly(doc, child, step));
    const matches = exact.length > 0 ? exact : children.filter((child) => startsWith(doc.items[child].text, step));
    if (matches.length === 0) throw new Error(`no item "${step}" under ${describe(doc, current)}`);
    if (matches.length > 1) {
      const options = matches.map((id) => `  ${id}  ${doc.items[id].text}`).join("\n");
      throw new Error(`"${step}" matches ${matches.length} items under ${describe(doc, current)}; use an id:\n${options}`);
    }
    current = matches[0];
  }
  return current;
}

const pathSteps = (path: string) => path.split("/").map((part) => part.trim()).filter(Boolean);
const titledExactly = (doc: Doc, id: ItemId, step: string) => sameText(doc.items[id].text, step) || sameText(titleWithTags(doc.items[id]), step);
const comparable = (text: string) => text.trim().toLowerCase();
const sameText = (text: string, step: string) => comparable(text) === comparable(step);
const startsWith = (text: string, step: string) => comparable(text).startsWith(comparable(step));

function describe(doc: Doc, id: ItemId): string {
  if (id === ROOT) return "the top";
  return [...ancestors(doc, id).filter((a) => a !== ROOT), id].map((a) => `"${doc.items[a].text}"`).join(" / ");
}

// ---- output -----------------------------------------------------------------------------

async function sizesOfAttachments(outline: Outline, shown: ItemId[]): Promise<Sizes> {
  const showsAttachment = shown.some((id) => attachmentTitle(outline.doc.items[id].text) !== null);
  return showsAttachment ? fileSizes(outline.endpoint).catch(() => new Map()) : new Map();
}

function withoutLogbooks(doc: Doc): Doc {
  const items = Object.fromEntries(
    Object.entries(doc.items).map(([id, item]) => [id, { ...item, children: item.children.filter((child) => !isLogbookItem(doc.items[child])) }]),
  );
  return { items };
}

function subtreeIds(doc: Doc, top: ItemId, depth = Infinity): ItemId[] {
  const below = depth > 0 ? doc.items[top].children.flatMap((child) => subtreeIds(doc, child, depth - 1)) : [];
  return [top, ...below];
}

function sizeAfterTitle(doc: Doc, id: ItemId, sizes: Sizes): string {
  const size = sizeOf(doc, id, sizes);
  return size === undefined ? "" : `  ${sizeText(size)}`;
}

function columnsOf(doc: Doc, top: ItemId): { keys: string[]; cells: Map<ItemId, Map<string, Cell>> } {
  const columns = declaredColumns(doc, top) ?? inferredColumns(doc, top);
  return { keys: columns.map((column) => column.key), cells: columnCells(doc, top, columns) };
}

/** The outline as a table: one row per item, indented, with a right-aligned column per property and rollups on parents. */
function showTable(doc: Doc, top: ItemId, sizes: Sizes, options: Options): string {
  const { keys, cells } = columnsOf(doc, top);
  const rows: { label: string; values: string[] }[] = [];
  const visit = (id: ItemId, depth: number) => {
    const item = doc.items[id];
    const label = `${"  ".repeat(depth)}${item.completed ? `~~${titleWithTags(item)}~~` : titleWithTags(item)}${sizeAfterTitle(doc, id, sizes)}${options.ids ? `  [${id}]` : ""}`;
    rows.push({ label, values: keys.map((key) => cells.get(id)?.get(key)?.text ?? "") });
    if (options.depth !== undefined && depth >= options.depth) return;
    for (const child of childrenInOrder(doc, id)) visit(child, depth + 1);
  };
  if (top === ROOT) childrenInOrder(doc, ROOT).forEach((child) => visit(child, 0));
  else visit(top, 0);
  const labelWidth = Math.max(0, ...rows.map((row) => displayWidth(row.label)));
  const widths = keys.map((key, i) => Math.max(displayWidth(key), ...rows.map((row) => displayWidth(row.values[i]))));
  const format = (label: string, values: string[]) =>
    [padEnd(label, labelWidth), ...values.map((value, i) => padStart(value, widths[i]))].join("   ").trimEnd();
  return [format("", keys), ...rows.map((row) => format(row.label, row.values))].join("\n");
}

const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦\u{1f300}-\u{1faff}]/u;
const ZERO_WIDTH = /[\p{M}​-‏︀-️]/u;

/** Columns a terminal gives the text: wide East Asian characters and emoji take two, combining marks none. */
function displayWidth(text: string): number {
  return [...text].reduce((width, char) => width + (ZERO_WIDTH.test(char) ? 0 : WIDE.test(char) ? 2 : 1), 0);
}

function padEnd(text: string, width: number): string {
  return text + " ".repeat(Math.max(0, width - displayWidth(text)));
}

function padStart(text: string, width: number): string {
  return " ".repeat(Math.max(0, width - displayWidth(text))) + text;
}

function showText(doc: Doc, top: ItemId, sizes: Sizes, options: Options): string {
  const lines: string[] = [];
  if (top !== ROOT) lines.push(line(doc, top, 0, sizes, options));
  const walk = (id: ItemId, depth: number) => {
    if (options.depth !== undefined && depth >= options.depth) return;
    for (const child of childrenInOrder(doc, id)) {
      lines.push(line(doc, child, depth + (top === ROOT ? 0 : 1), sizes, options));
      walk(child, depth + 1);
    }
  };
  walk(top, 0);
  return lines.join("\n");
}

function line(doc: Doc, id: ItemId, depth: number, sizes: Sizes, options: Options): string {
  const item = doc.items[id];
  const pad = "  ".repeat(depth);
  const title = typedTitle(titleWithTags(item), item);
  const text = item.completed ? `~~${title}~~` : title;
  const written = fencedForm(item);
  const shownNote = isSealed(item.note) ? `🔒 private, sealed with the key ${sealedKeyOf(item.note)}` : [...propertyLines(propertiesNotInLineForm({ ...item, properties: written.properties })), written.note].filter(Boolean).join("\n");
  const note = shownNote ? `\n${shownNote.split("\n").map((noteLine) => `${pad}  ${noteLine}`).join("\n")}` : "";
  return `${pad}- ${text}${sizeAfterTitle(doc, id, sizes)}${options.ids ? `  [${id}]` : ""}${note}`;
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function fail(message: string): Outcome {
  return { output: `outline: ${message}`, code: 1 };
}

// ---- arguments ---------------------------------------------------------------------------

function parseArguments(argv: string[]): { words: string[]; options: Options } {
  const options: Options = { json: false, logbook: false, columns: false, ids: false, first: false, query: false, limit: 20, every: 5, format: "md", set: [] };
  const words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next === undefined) throw new Error(`${arg} needs a value`);
      return next;
    };
    if (arg === "--json") options.json = true;
    else if (arg === "--logbook") options.logbook = true;
    else if (arg === "--ids") options.ids = true;
    else if (arg === "--columns") options.columns = true;
    else if (arg === "--first") options.first = true;
    else if (arg === "--query") options.query = true;
    else if (arg === "--md" || arg === "--opml") options.format = arg.slice(2) as Options["format"];
    else if (arg === "--depth") options.depth = Number(value());
    else if (arg === "--under") options.under = value();
    else if (arg === "--before") options.before = value();
    else if (arg === "--after") options.after = value();
    else if (arg === "--note") options.note = value();
    else if (arg === "--limit") options.limit = Number(value());
    else if (arg === "--every") options.every = positive(arg, value());
    else if (arg === "--template") options.template = value();
    else if (arg === "--set") options.set.push(value());
    else if (arg === "--server") options.server = value();
    else if (arg === "--token") options.token = value();
    else if (arg === "--help") continue;
    else words.push(arg);
  }
  if (argv.includes("--json") && words[0] === "export") options.format = "json";
  return { words, options };
}


function positive(option: string, value: string): number {
  const number = Number(value);
  if (!(number > 0)) throw new Error(`${option} needs a number of seconds above 0`);
  return number;
}

function queryResults(doc: Doc, query: string, limit: number): Candidate[] {
  return queryMatches(doc, ROOT, parseQuery(query), { showCompleted: true })
    .slice(0, limit)
    .map((id) => ({ id, text: doc.items[id].text, path: pathOf(doc, id) }));
}
