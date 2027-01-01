/*
 * What every key the app gives a meaning to does, and where it is written
 * (doc/adr/0111). The set of settings, the built-in checks, the property
 * picker, note completion, `outline settings` and the Help page all read it.
 */

export type Place = "page" | "state" | "template" | "bookmark" | "client" | "plugin" | "keyRow" | "insertList" | "queryNode" | "navigation" | "item";

export const PLACE_NAMES: Record<Place, string> = {
  page: "On a page",
  state: "On one of its children",
  template: "On a template, under Settings / Capture templates",
  bookmark: "On a bookmark, under Settings / Bookmarks",
  client: "On a client, under Settings / Clients",
  plugin: "On a plugin, under Settings / Plugins",
  keyRow: "On a key row, under Settings / Shortcuts",
  insertList: "On a list, under _settings / Insert",
  queryNode: "On a query node",
  navigation: "On Navigation, under Settings",
  item: "On any item",
};

export interface SettingValue {
  value: string;
  meaning: string;
  /** The Help section the value belongs to, when it is not its row's. */
  section?: string;
}

export interface SettingRow {
  key: string;
  place: Place;
  meaning: string;
  section: string;
  values: SettingValue[];
  /** The values are the only ones it takes; any other is refused. */
  fixed: boolean;
  /** A property the app reads but the user writes as any other, as `due`: shown as one, and offered as a column. */
  plain?: true;
}

export interface Line {
  text: string;
  children?: Line[];
}

export interface HelpSection {
  slug: string;
  title: string;
  does: string;
  written?: { place: string; lines: string[] }[];
  writes?: Line[];
  example?: Line[];
}

export const SETTING_ROWS: readonly SettingRow[] = [
  {
    key: "type",
    place: "item",
    meaning: "The item's type; a type this build does not know leaves a plain item",
    section: "query-views",
    values: [
      { value: "query", meaning: "makes the item a query node, a view of what its search finds" },
      { value: "quote", meaning: "shows the title as a quote and its source after it", section: "properties" },
      { value: "file", meaning: "shows the title as the name of a file, a picture or a video kept with the item", section: "attachments" },
    ],
    fixed: false,
    plain: true,
  },
  {
    key: "columns",
    place: "page",
    meaning: "Shows these keys as columns here and below; a parent adds up its children",
    section: "columns",
    values: [{ value: "kcal effort{max}", meaning: "kcal summed, effort the largest of the children" }],
    fixed: false,
  },
  {
    key: "view",
    place: "page",
    meaning: "How the page shows; without it and without columns, in Read when the nearest page above with either is in Read, else as an outline",
    section: "boards",
    values: [
      { value: "board", meaning: "shows the page as a board: its children are columns, theirs cards" },
      { value: "tree", meaning: "draws the page sideways as a tree", section: "tree-and-map" },
      { value: "map", meaning: "draws the page around its title as a map", section: "tree-and-map" },
      { value: "read", meaning: "shows the page, and the pages under it, as headings and whole notes", section: "read" },
      { value: "outline", meaning: "keeps the page an outline under a page shown in Read", section: "read" },
    ],
    fixed: true,
  },
  {
    key: "logging",
    place: "page",
    meaning: "Logs moves into the page's children, as org mode logs TODO states",
    section: "logbook",
    values: [{ value: "moves", meaning: "log every move into one of its children" }],
    fixed: true,
  },
  {
    key: "logging",
    place: "state",
    meaning: "Leaves this child out of its page's log",
    section: "logbook",
    values: [{ value: "nil", meaning: "skip moves into this one" }],
    fixed: true,
  },
  {
    key: "query",
    place: "queryNode",
    meaning: "The search whose matches the node lists, from all over the outline",
    section: "query-views",
    values: [{ value: "#feature is:open", meaning: "lists the open items tagged feature" }],
    fixed: false,
    plain: true,
  },
  {
    key: "group",
    place: "queryNode",
    meaning: "How the node groups what it finds; without it, by where each item lives",
    section: "query-views",
    values: [{ value: "date", meaning: "lists the matches by date: overdue, each coming day, undated, done" }],
    fixed: true,
    plain: true,
  },
  {
    key: "due",
    place: "item",
    meaning: "When the item is due; red once past, found by due:today",
    section: "dates",
    values: [{ value: "2026-12-24", meaning: "due on that day; a time after it, as 9:00, is allowed" }],
    fixed: false,
    plain: true,
  },
  {
    key: "scheduled",
    place: "item",
    meaning: "When you plan to work on the item, found by scheduled:this-week",
    section: "dates",
    values: [{ value: "2026-12-20 9:00", meaning: "planned for that day and time" }],
    fixed: false,
    plain: true,
  },
  {
    key: "completed",
    place: "page",
    meaning: "Where completed items show, on this page and every page below it",
    section: "order",
    values: [
      { value: "last", meaning: "after the open ones" },
      { value: "in place", meaning: "where they are, turning last off further down" },
    ],
    fixed: true,
  },
  {
    key: "new",
    place: "page",
    meaning: "Where new children go; without it, last",
    section: "order",
    values: [{ value: "top", meaning: "file new children first" }],
    fixed: true,
  },
  {
    key: "capture",
    place: "template",
    meaning: "Where captured items go: a path or an item id; missing pages are made",
    section: "capture",
    values: [{ value: "Food/Journal/{date}", meaning: "a page per day; {tomorrow}, {current-week} and {current-weekday} work too" }],
    fixed: false,
  },
  {
    key: "key",
    place: "template",
    meaning: "The letter that picks this template after Ctrl-J N",
    section: "capture",
    values: [{ value: "m", meaning: "Ctrl-J N M captures with it" }],
    fixed: false,
  },
  {
    key: "ask",
    place: "template",
    meaning: "The properties the Capture dialog asks for, separated by spaces",
    section: "capture",
    values: [{ value: "grams=100 kcal", meaning: "asks for grams, opening with 100, and for kcal" }],
    fixed: false,
  },
  {
    key: "at",
    place: "template",
    meaning: "Where captured items go in the target",
    section: "capture",
    values: [
      { value: "top", meaning: "first" },
      { value: "bottom", meaning: "last, as without it" },
    ],
    fixed: true,
  },
  {
    key: "private",
    place: "item",
    meaning: "Seals the note, properties and children with a key before they sync; Ctrl-J X writes it",
    section: "private",
    values: [{ value: "home", meaning: "only devices holding the key home read what is inside" }],
    fixed: false,
  },
  {
    key: "mirror",
    place: "item",
    meaning: "Shows another item here, live and read-only; Ctrl-J R writes it",
    section: "mirrors",
    values: [{ value: "<item id>", meaning: "mirrors the item with that id" }],
    fixed: false,
  },
  {
    key: "query",
    place: "insertList",
    meaning: "Which items the list offers, in the language of query views",
    section: "insert",
    values: [{ value: 'under:"Food/Database" has:grams', meaning: "offers the items with grams under Food / Database" }],
    fixed: false,
    plain: true,
  },
  {
    key: "insert",
    place: "insertList",
    meaning: "What a pick from the list adds; , last first lists the last match first",
    section: "insert",
    values: [
      { value: "link into food with grams", meaning: "a line titled as the pick, food linking it, grams starting at its value" },
      { value: "copy", meaning: "a copy of the pick with everything in it" },
      { value: "copy contents", meaning: "copies of the pick's children" },
    ],
    fixed: false,
  },
  {
    key: "link-base",
    place: "item",
    meaning: "Where addresses of items start, the first one in the outline; without it, where the app was opened",
    section: "links",
    values: [{ value: "https://outline.example.test/", meaning: "Copy link writes addresses that start here" }],
    fixed: false,
  },
  {
    key: "key",
    place: "bookmark",
    meaning: "The digit that opens this bookmark from the keyboard",
    section: "bookmarks",
    values: [{ value: "1", meaning: "a digit from 1 to 9" }],
    fixed: false,
  },
  {
    key: "manages",
    place: "client",
    meaning: "Lets the client change what is under Settings / Clients",
    section: "clients",
    values: [{ value: "yes", meaning: "the client may add, change and revoke clients" }],
    fixed: true,
  },
  {
    key: "access",
    place: "client",
    meaning: "What the client may do with what it reaches; without it, read and write",
    section: "clients",
    values: [{ value: "read", meaning: "the client reads and never writes" }],
    fixed: true,
  },
  {
    key: "plugin",
    place: "plugin",
    meaning: "Makes the item a plugin with this name; its code is a js code block in its note or a code child",
    section: "plugins",
    values: [{ value: "Word count", meaning: "the plugin's name in ⋯ → Plugins" }],
    fixed: false,
  },
  {
    key: "approved",
    place: "plugin",
    meaning: "Written when a trusted device approves the code; changed code stops until approved again",
    section: "plugins",
    values: [],
    fixed: false,
  },
  {
    key: "command",
    place: "keyRow",
    meaning: "The command the key runs, as the palette names it",
    section: "shortcuts",
    values: [
      { value: "Zoom in", meaning: "the key zooms into the item" },
      { value: "none", meaning: "takes the key away" },
    ],
    fixed: false,
  },
  {
    key: "siblings",
    place: "navigation",
    meaning: "How a page shows the items before and after it",
    section: "navigation",
    values: [
      { value: "names", meaning: "their names above the title and under the last item" },
      { value: "counter", meaning: "a counter beside the title, as 2 / 4 between two arrows" },
    ],
    fixed: true,
  },
];

export const HELP_SECTIONS: readonly HelpSection[] = [
  {
    slug: "properties",
    title: "Properties and checks",
    does: "Key and value pairs on an item, shown as chips, and the rules that check them",
    written: [
      { place: "On any item", lines: ["`kcal: 350 kcal` a property: a key and its value, a number with a unit, a duration (1h30m), a time (9:00) or any text"] },
      {
        place: "In a Checks: child of a page",
        lines: [
          "`effort: one of` with a child per value: only those values",
          "`estimate: integer`, `deadline: date`, `start: time`, `note: text`, or `key: one of 1..9`",
          "`unique` in front: no two items under the page share a value",
          "`children: link`: the page takes only links, each one link to an item or one web address",
        ],
      },
    ],
    example: [{ text: "Tasks", children: [{ text: "`Checks:`", children: [{ text: "`effort: one of`", children: [{ text: "S" }, { text: "M" }, { text: "L" }] }] }] }],
  },
  {
    slug: "columns",
    title: "Columns",
    does: "Shows properties as columns, adding up children",
    writes: [{ text: "A parent's cell shows the sum, min, max or mean of its children: kcal{+}, effort{max}, start{min}, kcal{mean}" }],
    example: [{ text: "Monday  `columns: effort start{=previous.start + (previous.effort ?? 0m) ?? parent.start}`", children: [{ text: "Each item starts when the one above it ends" }] }],
  },
  {
    slug: "boards",
    title: "Boards",
    does: "Shows a page as a board: its children are columns, theirs cards",
    example: [{ text: "Tasks  `view: board`", children: [{ text: "Todo", children: [{ text: "Write the report" }] }, { text: "Doing" }, { text: "Done" }] }],
  },
  {
    slug: "logbook",
    title: "Logbook",
    does: "Records when an item moves from one child of a page to another, as cards move between columns, and the notes logged on it",
    writes: [
      {
        text: "A folded `Logbook:` child on the item, newest line first",
        children: [
          {
            text: "One line per move, titled with the child it entered",
            children: [{ text: "`entered: 2026-12-12 9:30Z` when, in UTC" }, { text: "`from: [[Todo]]` the child it left; a new item has none" }],
          },
          { text: "One line per note, from Log a note… or `outline log`, titled with the note", children: [{ text: "`noted: 2026-12-12 10:05Z` when, in UTC" }] },
        ],
      },
    ],
    example: [
      {
        text: "Tasks  `view: board`  `logging: moves`",
        children: [
          { text: "Todo" },
          { text: "Doing", children: [{ text: "Write the report", children: [{ text: "`Logbook:`", children: [{ text: "Waiting for the numbers  `noted: 2026-12-12 10:05Z`" }, { text: "Doing  `entered: 2026-12-12 9:30Z`  `from: [[Todo]]`" }] }] }] },
          { text: "Someday  `logging: nil`" },
        ],
      },
    ],
  },
  {
    slug: "tree-and-map",
    title: "Tree and map",
    does: "Draws a page sideways as a tree, or around its title as a map",
  },
  {
    slug: "read",
    title: "Read",
    does: "Shows a page as a document: items with children other than a Logbook are headings, notes are whole paragraphs",
    writes: [
      { text: "The pages under it are in Read too, except a page with another view or with columns, and the pages under that one" },
      { text: "Every key, tap and swipe of the outline works there; a finger finds no bullets, a mouse finds one beside the row it points at" },
    ],
    example: [{ text: "Report  `view: read`", children: [{ text: "Findings", children: [{ text: "Notes are cut at three lines" }] }, { text: "Numbers  `view: outline`" }] }],
  },
  {
    slug: "query-views",
    title: "Query views",
    does: "An item that lists what a search finds, from all over the outline",
    writes: [{ text: "Its search takes `#tag`, `is:open`, `is:done`, `is:overdue`, `is:query`, `is:setting`, `has:key`, `under:A/B`, the date words, `-` before any and `OR` between" }],
    example: [{ text: "Due soon  `type: query`  `query: #bug OR #todo due:<+7d`  `group: date`" }],
  },
  {
    slug: "dates",
    title: "Dates",
    does: "Due and scheduled dates, shown as chips and found by search",
    writes: [{ text: "A time with a trailing Z, as 9:00Z, is UTC and shows in the reader's time" }],
  },
  {
    slug: "order",
    title: "Order of items",
    does: "Where new and completed children go on a page",
  },
  {
    slug: "capture",
    title: "Capture templates",
    does: "Files a new item from anywhere, with Ctrl-J N and a letter, ⋯ → Capture… or outline capture",
    writes: [{ text: "Any other property on a template is set on the page its target creates" }],
    example: [{ text: "Meal  `capture: Food/Journal/{date}`  `key: m`  `ask: grams=100`" }],
  },
  {
    slug: "private",
    title: "Private items",
    does: "Encrypts an item's note, properties and children before they sync; the title stays readable",
  },
  {
    slug: "mirrors",
    title: "Mirrors",
    does: "Shows another item and its children in a second place, live and read-only",
  },
  {
    slug: "insert",
    title: "Insert from a list",
    does: "Picks items from a search to add as links or copies, with Ctrl-J I I",
    example: [
      {
        text: "Food",
        children: [{ text: "_settings", children: [{ text: "Insert", children: [{ text: 'Foods  `query: under:"Food/Database" has:grams`  `insert: link into food with grams`' }] }] }],
      },
    ],
  },
  {
    slug: "links",
    title: "Links",
    does: "Links between items, written `[[id:…][label]]`, and addresses that open an item from outside",
  },
  {
    slug: "bookmarks",
    title: "Bookmarks",
    does: "Pages and web addresses kept under Settings / Bookmarks, each opened by a digit",
  },
  {
    slug: "clients",
    title: "Clients",
    does: "The devices, scripts and assistants that sync, each an item under Settings / Clients with a token of its own",
    writes: [
      { text: "Pairing code under a new item connects a device; deleting the item revokes it" },
      { text: "A child of a client that starts with `Only:` or `Except:` and links an item says what the client reaches" },
    ],
  },
  {
    slug: "plugins",
    title: "Plugins",
    does: "JavaScript in an item that adds commands and answers changes, run only once approved",
  },
  {
    slug: "shortcuts",
    title: "Shortcuts",
    does: "The keys under Settings / Shortcuts, each running a command",
  },
  {
    slug: "navigation",
    title: "Siblings of a page",
    does: "Opens the page of the item before or after the one shown, by key, from the ⋯ menu, from the names or the counter on the page, or by a swipe along the bottom bar of a touch screen",
  },
];

/** Every key the app reserves: shown muted, never offered as a column. */
export const SETTING_KEYS: ReadonlySet<string> = new Set(SETTING_ROWS.filter((row) => !row.plain).map((row) => row.key));

export function rowsOf(key: string): SettingRow[] {
  return SETTING_ROWS.filter((row) => row.key === key.toLowerCase());
}

/** A setting line as the Help page and `outline settings` write it: the setting in code, then what it does. */
export function settingLine(key: string, { value, meaning }: SettingValue): string {
  return value ? `\`${key}: ${value}\` ${meaning}` : `\`${key}:\` ${meaning}`;
}

export function rowLines(row: SettingRow): { section: string; value: SettingValue | null; text: string }[] {
  if (row.values.length === 0) return [{ section: row.section, value: null, text: settingLine(row.key, { value: "", meaning: row.meaning }) }];
  return row.values.map((value) => ({ section: value.section ?? row.section, value, text: settingLine(row.key, value) }));
}

/** The table as plain text, for a shell; one key when `key` is given. */
export function settingsAsText(key?: string): string {
  const rows = key ? rowsOf(key) : SETTING_ROWS;
  if (rows.length === 0) return "";
  return rows
    .map((row) => {
      const values = row.values.map((value) => `    ${row.key}: ${value.value}  ${value.meaning}`);
      const kind = row.fixed ? "one of these" : row.values.length > 0 ? "for instance" : "written by the app";
      return [`${row.key}  ${PLACE_NAMES[row.place].toLowerCase()}`, `  ${row.meaning}`, ...(values.length ? [`  ${kind}:`, ...values] : [])].join("\n");
    })
    .join("\n\n");
}
