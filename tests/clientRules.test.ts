import { describe, expect, it } from "vitest";
import { LAST_CLIENT_STAYS, LEFT_OUT_ITEM_GONE, LIMITED_MANAGER, NOT_PRIVATE, NO_RULE, READ_ONLY_CLIENTS, RULE_BY_TITLE, RULE_ITEM_GONE, RULE_ITEM_PRIVATE, RULE_OF_MANY, KnownClients, ago, deviceName, limitsOf, noticeOfRefusal, onlyNewClients, pairingLink, problemInClientRow, readPairingLink, refusalOfStep, refusalToWrite, rightsInWords, withClients, withSettingsItemsFor } from "../src/clientRules";
import { CLIENTS, Doc, Item, ItemId, ROOT, SETTINGS_ITEM, emptyDoc, insertChild, moveTo, newItem, remove, setCollapsed, setItemProperty, setNote, setText, withItemsAdded, withSettingsItems, withoutKeptAbouts } from "../src/model";
import { ListedClient, ThisClient } from "../src/sync/protocol";
import { History } from "../src/store";

const start = () => {
  const phone = newItem(CLIENTS, "Phone", { manages: "yes" });
  const agents = newItem(CLIENTS, "Agents", {});
  const doc = withClients(insertChild(emptyDoc(), ROOT, 0, "Garden").doc, [phone, agents]);
  return { doc, phone: phone.id, agents: agents.id, garden: doc.items[ROOT].children.find((id) => doc.items[id].text === "Garden")! };
};

const listed = (id: ItemId, paired: boolean): ListedClient => ({ id, paired, lastUsed: null, fromShared: false, codeExpires: null });
const managing = (sharedWorks: boolean, ...clients: ListedClient[]): KnownClients => ({
  own: { id: "shared", name: "", manages: true },
  list: { shared: { works: sharedWorks, lastUsed: null }, clients },
});
const notManaging: KnownClients = { own: { id: "agents", name: "", manages: false }, list: null };

describe("a step on a device that does not manage clients", () => {
  const { doc, phone, garden } = start();
  const refused = (after: Doc) => refusalOfStep(doc, after, notManaging);

  it("is refused when it renames, adds, removes or moves a row, or changes what is under one", () => {
    const within = insertChild(doc, phone, 0, "Only");
    expect(refused(setText(doc, phone, "Mine"))).toBe(READ_ONLY_CLIENTS);
    expect(refused(insertChild(doc, CLIENTS, 1, "New").doc)).toBe(READ_ONLY_CLIENTS);
    expect(refused(remove(doc, phone))).toBe(READ_ONLY_CLIENTS);
    expect(refused(moveTo(doc, phone, CLIENTS, 9))).toBe(READ_ONLY_CLIENTS);
    expect(refused(moveTo(doc, garden, CLIENTS, 1))).toBe(READ_ONLY_CLIENTS);
    expect(refused(within.doc)).toBe(READ_ONLY_CLIENTS);
    expect(refusalOfStep(within.doc, setText(within.doc, within.id, "Except"), notManaging)).toBe(READ_ONLY_CLIENTS);
  });

  it("passes when it folds a row, folds Clients or edits elsewhere", () => {
    expect(refused(setCollapsed(doc, phone, true))).toBeNull();
    expect(refused(setCollapsed(doc, CLIENTS, true))).toBeNull();
    expect(refused(setText(doc, garden, "Yard"))).toBeNull();
  });

  it("passes when it makes the Settings items", () => {
    expect(refusalOfStep(emptyDoc(), withSettingsItems(emptyDoc()), notManaging)).toBeNull();
  });

  it("passes on a device the server has said nothing about", () => {
    expect(refusalOfStep(doc, setText(doc, phone, "Mine"), { list: null })).toBeNull();
  });
});

describe("a step any device is refused", () => {
  const { doc, phone, agents, garden } = start();

  it("makes Settings, Clients, a row or what is under a row private, by property or by note", () => {
    const known = managing(true);
    for (const id of [SETTINGS_ITEM, CLIENTS, phone]) expect(refusalOfStep(doc, setItemProperty(doc, id, "private", "home"), known)).toBe(NOT_PRIVATE);
    expect(refusalOfStep(doc, setNote(doc, phone, ":private: home"), known)).toBe(NOT_PRIVATE);
    expect(refusalOfStep(doc, setItemProperty(doc, garden, "private", "home"), known)).toBeNull();
    expect(refusalOfStep(doc, setItemProperty(doc, SETTINGS_ITEM, "private", "home"), { list: null })).toBe(NOT_PRIVATE);
  });

  it("brings a private item in under Clients", () => {
    const sealed = setItemProperty(doc, garden, "private", "home");
    expect(refusalOfStep(sealed, moveTo(sealed, garden, CLIENTS, 1), managing(true))).toBe(NOT_PRIVATE);
  });

  it("moves a paired row, and passes for one that is not paired", () => {
    const known = managing(true, listed(phone, true), listed(agents, false));
    expect(refusalOfStep(doc, moveTo(doc, phone, agents, 0), known)).toBe("Phone is paired; delete it to revoke it");
    expect(refusalOfStep(doc, moveTo(doc, agents, ROOT, 0), known)).toBeNull();
  });

  it("removes the last paired client that manages, or its right, once the shared token is retired", () => {
    const retired = managing(false, listed(phone, true), listed(agents, true));
    expect(refusalOfStep(doc, remove(doc, phone), retired)).toBe(LAST_CLIENT_STAYS);
    expect(refusalOfStep(doc, setItemProperty(doc, phone, "manages", ""), retired)).toBe(LAST_CLIENT_STAYS);
    expect(refusalOfStep(doc, remove(doc, agents), retired)).toBeNull();
    expect(refusalOfStep(doc, remove(doc, phone), managing(true, listed(phone, true)))).toBeNull();
  });

  it("limits the last paired client that manages", () => {
    const retired = managing(false, listed(phone, true));
    expect(refusalOfStep(doc, setItemProperty(doc, phone, "access", "read"), retired)).toBe(LAST_CLIENT_STAYS);
    expect(refusalOfStep(doc, insertChild(doc, phone, 0, `Except: [[id:${garden}][Garden]]`).doc, retired)).toBe(LAST_CLIENT_STAYS);
    expect(refusalOfStep(doc, insertChild(doc, phone, 0, "a remark").doc, retired)).toBeNull();
  });
});

describe("the rules under a client row", () => {
  const { doc, phone, agents, garden } = start();
  const withRules = (row: ItemId, ...texts: string[]) => texts.reduce((step, text, i) => insertChild(step, row, i, text).doc, doc);
  const reasons = (step: Doc, row: ItemId) => step.items[row].children.map((id) => problemInClientRow(step, id));
  const link = (id: ItemId) => `[[id:${id}][it]]`;

  it("say what is wrong with one that limits nothing", () => {
    const ruled = withRules(agents, `Only: ${link(garden)}`, `only: ${link("gone")}`, "Only: [[Garden]]", "Except:", "a remark", "");
    expect(reasons(ruled, agents)).toEqual(["", RULE_ITEM_GONE, RULE_BY_TITLE, NO_RULE, NO_RULE, ""]);
    expect([RULE_ITEM_GONE, RULE_BY_TITLE, NO_RULE]).toEqual([
      "The linked item is gone, so this rule reaches nothing",
      "A rule needs a link from the link picker; a link by title is not one",
      "Not a rule: start it with Only: or Except: and link an item",
    ]);
    expect(problemInClientRow(ruled, garden)).toBe("");
  });

  it("say so when they leave out less than they seem to", () => {
    const beds = insertChild(doc, garden, 0, "Beds");
    const sealed = setItemProperty(beds.doc, garden, "private", "home");
    const reasonFor = (step: Doc, text: string) => reasons(insertChild(step, agents, 0, text).doc, agents);
    expect(reasonFor(doc, `Except: ${link("gone")}`)).toEqual([LEFT_OUT_ITEM_GONE]);
    expect(reasonFor(beds.doc, `Except: ${link(garden)} ${link(beds.id)}`)).toEqual([RULE_OF_MANY]);
    expect(reasonFor(beds.doc, `Except: ${link(garden)} ${link(garden)}`)).toEqual([""]);
    expect(reasonFor(sealed, `Only: ${link(garden)}`)).toEqual([""]);
    expect(reasonFor(sealed, `Only: ${link(beds.id)}`)).toEqual([RULE_ITEM_PRIVATE]);
    expect(limitsOf(insertChild(sealed, agents, 0, `Only: ${link(beds.id)}`).doc, agents)).toEqual(["reaches nothing"]);
  });

  it("are refused on the row of the device in use while it manages", () => {
    const onPhone: KnownClients = { own: { id: phone, name: "Phone", manages: true }, list: null };
    for (const limited of [setItemProperty(doc, phone, "access", "Read"), withRules(phone, "Only:")]) {
      expect(refusalOfStep(doc, limited, onPhone)).toBe(LIMITED_MANAGER);
      expect(refusalOfStep(doc, limited, { ...onPhone, own: { id: agents, name: "Agents", manages: true } })).toBeNull();
    }
    expect(refusalOfStep(doc, withRules(phone, "a remark"), onPhone)).toBeNull();
  });

  it("clash with manages on the row itself", () => {
    expect(LIMITED_MANAGER).toBe("A client that manages clients reaches everything; take manages or the limit away");
    expect(problemInClientRow(withRules(phone, `Only: ${link(garden)}`), phone)).toBe(LIMITED_MANAGER);
    expect(problemInClientRow(setItemProperty(doc, phone, "access", "read"), phone)).toBe(LIMITED_MANAGER);
    expect(problemInClientRow(doc, phone)).toBe("");
    expect(problemInClientRow(withRules(agents, `Only: ${link(garden)}`), agents)).toBe("");
  });

  it("are counted on the row", () => {
    const beds = insertChild(doc, garden, 0, "Beds");
    const limits = (...texts: string[]) => limitsOf(texts.reduce((step, text, i) => insertChild(step, agents, i, text).doc, beds.doc), agents);
    expect(limits()).toEqual([]);
    expect(limits(`Only: ${link(garden)}`)).toEqual(["reaches 1 subtree"]);
    expect(limits(`Only: ${link(garden)}`, `Except: ${link(beds.id)}`)).toEqual(["reaches 1 subtree, 1 left out"]);
    expect(limits(`Except: ${link(garden)}`)).toEqual(["reaches everything but 1 subtree"]);
    expect(limits(`Only: ${link("gone")}`)).toEqual(["reaches nothing"]);
    expect(limitsOf(setItemProperty(doc, agents, "access", "read"), agents)).toEqual(["reads only"]);
    const readingAllButOne = setItemProperty(insertChild(doc, agents, 0, `Except: ${link(garden)}`).doc, agents, "access", "read");
    expect(limitsOf(readingAllButOne, agents)).toEqual(["reaches everything but 1 subtree", "reads only"]);
  });

  it("have a notice for what the server refuses", () => {
    expect([noticeOfRefusal("outside reach"), noticeOfRefusal("read only")]).toEqual(["Outside what this device reaches", "This device only reads"]);
  });
});

describe("client rows added elsewhere", () => {
  it("are found when nothing else differs", () => {
    const { doc, phone } = start();
    const row = newItem(CLIENTS, "Tablet", {});
    const after = withClients(doc, [row]);
    expect(onlyNewClients(doc, after)).toEqual([row]);
    expect(onlyNewClients(doc, withoutKeptAbouts(after))).toEqual([row]);
    expect(onlyNewClients(doc, setCollapsed(after, phone, true))).toBeNull();
    expect(onlyNewClients(doc, doc)).toBeNull();
    expect(onlyNewClients(doc, setText(after, phone, "Mine"))).toBeNull();
    expect(onlyNewClients(doc, remove(after, phone))).toBeNull();
    expect(onlyNewClients(doc, emptyDoc())).toBeNull();
    expect(onlyNewClients(emptyDoc(), doc)).toBeNull();
  });

  it("join a step where the outline they come from has them", () => {
    const { doc, phone, agents } = start();
    const [first, middle, last] = ["First", "Middle", "Last"].map((name) => newItem(CLIENTS, name, {}));
    const at = (step: Doc, id: ItemId) => step.items[CLIENTS].children.indexOf(id);
    const placedBefore = (step: Doc, row: Item, next: ItemId) => moveTo(withItemsAdded(step, [row]), row.id, CLIENTS, at(step, next));
    const placed = placedBefore(placedBefore(withItemsAdded(doc, [last]), middle, agents), first, phone);
    const added = onlyNewClients(doc, placed)!;
    const names = (step: Doc) => step.items[CLIENTS].children.map((id) => step.items[id].text);
    expect(names(withClients(doc, added, placed))).toEqual(names(placed));
    const withoutPhone = remove(doc, phone);
    expect(names(withClients(withoutPhone, added, placed)).slice(-4)).toEqual(["First", "Middle", doc.items[agents].text, "Last"]);
  });

  it("join every undo step, so no undo or redo takes them away", () => {
    const { doc, garden } = start();
    const history = new History(doc);
    history.commit(setText(doc, garden, "Yard"), null);
    const row = newItem(CLIENTS, "Tablet", {});
    history.amend((step) => withClients(step, [row]));
    expect([history.doc.items[garden].text, history.doc.items[row.id]?.text]).toEqual(["Yard", "Tablet"]);
    history.undo(null);
    expect([history.doc.items[garden].text, history.doc.items[row.id]?.text]).toEqual(["Garden", "Tablet"]);
    history.redo(null);
    expect([history.doc.items[garden].text, history.doc.items[row.id]?.text]).toEqual(["Yard", "Tablet"]);
  });
});

describe("a pairing link", () => {
  it("names the server only when the app is served by another", () => {
    expect(pairingLink("https://outline.example.net/", "https://outline.example.net", "K7QM2-9XWPD")).toBe("https://outline.example.net/?pair=K7QM2-9XWPD");
    expect(pairingLink("https://app.example.net/lab/", "https://sync.example.net", "K7QM2-9XWPD")).toBe("https://app.example.net/lab/?pair=K7QM2-9XWPD&server=https%3A%2F%2Fsync.example.net");
  });

  it("is read back, and one without a code or with an address that is no web address is not", () => {
    const app = "https://app.example.net/lab/";
    expect(readPairingLink("?pair=K7QM2-9XWPD", app)).toEqual({ server: "https://app.example.net/lab", code: "K7QM2-9XWPD" });
    expect(readPairingLink("?pair=K7QM2-9XWPD&server=https%3A%2F%2Fsync.example.net", app)).toEqual({ server: "https://sync.example.net", code: "K7QM2-9XWPD" });
    for (const search of ["", "?pair=", "?pair=nonsense", "?pair=K7QM2-9XWPD&server=javascript:alert(1)", "?pair=K7QM2-9XWPD&server=nowhere"]) expect(readPairingLink(search, app)).toBeNull();
  });
});

describe("words of the client line", () => {
  it("says how long ago", () => {
    const minute = 60_000;
    expect([0, 1, 2, 59, 60, 120, 24 * 60, 49 * 60].map((minutes) => ago(0, minutes * minute))).toEqual(["just now", "just now", "2 minutes ago", "59 minutes ago", "1 hour ago", "2 hours ago", "1 day ago", "2 days ago"]);
  });

  it("names a device after its browser and system", () => {
    expect(deviceName("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36")).toBe("Chrome on Linux");
    expect(deviceName("Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36")).toBe("Chrome on Android");
    expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1")).toBe("Safari on iPhone");
    expect(deviceName("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:143.0) Gecko/20100101 Firefox/143.0")).toBe("Firefox on Windows");
  });
});

describe("a step on a device whose client is limited", () => {
  const { doc: withoutItems, garden } = start();
  const work = insertChild(withoutItems, ROOT, 0, "Work");
  const todo = insertChild(work.doc, work.id, 0, "TODO:");
  const { doc, id: call } = insertChild(todo.doc, todo.id, 0, "call the vet");
  const own: ThisClient = { id: "tablet", name: "Tablet", manages: false, reach: { only: [todo.id], leftOut: 0 } };
  const refused = (after: Doc) => refusalOfStep(doc, after, { own, list: null });
  const outside = "Outside what this device reaches";

  it("passes inside the reach and is refused outside it", () => {
    expect(refused(setText(doc, call, "call them"))).toBeNull();
    expect(refused(setText(doc, todo.id, "To do:"))).toBeNull();
    expect(refused(insertChild(doc, todo.id, 0, "New").doc)).toBeNull();
    expect(refused(remove(doc, call))).toBeNull();
    expect(refused(setText(doc, work.id, "Mine"))).toBe(outside);
    expect(refused(insertChild(doc, work.id, 0, "New").doc)).toBe(outside);
    expect(refused(insertChild(doc, ROOT, 0, "New").doc)).toBe(outside);
  });

  it("is refused when either end of a move is outside", () => {
    expect(refused(moveTo(doc, call, garden, 0))).toBe(outside);
    expect(refused(moveTo(doc, garden, todo.id, 0))).toBe(outside);
  });

  it("is refused when it moves or deletes the item the limit links", () => {
    const nested = insertChild(doc, todo.id, 0, "Later");
    const both: ThisClient = { ...own, reach: { only: [todo.id, call], leftOut: 0 } };
    const refusedForBoth = (after: Doc) => refusalOfStep(nested.doc, after, { own: both, list: null });
    expect(refusedForBoth(moveTo(nested.doc, call, nested.id, 0))).toBe(outside);
    expect(refusedForBoth(remove(nested.doc, call))).toBe(outside);
    expect(refusedForBoth(setText(nested.doc, call, "call them"))).toBeNull();
  });

  it("passes when it folds an item outside", () => {
    expect(refused(setCollapsed(doc, work.id, true))).toBeNull();
  });

  it("is refused when it brings back an item the server holds as deleted", () => {
    const without = remove(doc, call);
    expect(refusalOfStep(without, doc, { own, list: null, isGone: (id) => id === call })).toBe(outside);
    expect(refusalOfStep(without, doc, { own, list: null, isGone: () => false })).toBeNull();
  });

  it("only folds when the client reads", () => {
    const reader: ThisClient = { id: "tablet", name: "Tablet", manages: false, access: "read" };
    expect(refusalOfStep(doc, setText(doc, call, "call them"), { own: reader, list: null })).toBe("This device only reads");
    expect(refusalOfStep(doc, setCollapsed(doc, call, true), { own: reader, list: null })).toBeNull();
    expect(refusalToWrite(doc, garden, reader)).toBe("This device only reads");
  });

  it("makes no kept heading", () => {
    expect(withSettingsItemsFor(own, emptyDoc()).items[SETTINGS_ITEM]).toBeUndefined();
    expect(withSettingsItemsFor({ id: "phone", name: "Phone", manages: false }, emptyDoc()).items[SETTINGS_ITEM]).toBeDefined();
  });
});

describe("what a device may do, in words", () => {
  const titles: Record<ItemId, string> = { todo: "TODO:", arguments: "Arguments", garden: "Garden" };
  const inWords = (rights: Partial<ThisClient>) => rightsInWords({ id: "tablet", name: "Tablet", manages: false, ...rights }, (id) => titles[id]);

  it("names what it reaches and whether it writes", () => {
    expect(inWords({ reach: { only: ["todo", "arguments"], leftOut: 0 } })).toBe("It reaches TODO: and Arguments, and reads and writes.");
    expect(inWords({ reach: { only: "everything", leftOut: 1 }, access: "read" })).toBe("It reaches everything but 1 subtree, and only reads.");
    expect(inWords({ reach: { only: ["todo", "arguments", "garden"], leftOut: 2 } })).toBe("It reaches TODO:, Arguments and Garden but 2 subtrees, and reads and writes.");
    expect(inWords({ reach: { only: [], leftOut: 0 } })).toBe("It reaches nothing, and reads and writes.");
    expect(inWords({})).toBe("It reaches everything, and reads and writes.");
  });
});
