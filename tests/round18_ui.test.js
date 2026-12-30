const fs = require("fs");
const vm = require("vm");
const assert = require("assert");

const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  Date,
  Math,
  JSON,
  Object,
  Array,
  String,
  Number,
  Boolean,
  RegExp,
  Error,
  Promise,
  parseInt,
  parseFloat,
  isNaN,
  isFinite,
  encodeURIComponent,
  decodeURIComponent,
  URLSearchParams,
  Map,
  Set,
  WeakMap,
  Intl,
  document: {
    readyState: "loading",
    visibilityState: "visible",
    addEventListener() {},
    removeEventListener() {},
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    activeElement: null
  },
  localStorage: {
    getItem() { return null; },
    setItem() {},
    removeItem() {}
  },
  location: { origin: "http://localhost", pathname: "/", hash: "" },
  history: { replaceState() {} },
  navigator: { clipboard: { writeText() { return Promise.resolve(); } } },
  fetch: async () => { throw new Error("unexpected fetch"); },
  addEventListener() {},
  removeEventListener() {}
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
const docListeners = {};
sandbox.document.addEventListener = (type, fn) => { (docListeners[type] = docListeners[type] || []).push(fn); };
vm.createContext(sandbox);


const source = fs.readFileSync("app/static/js/build-order.js", "utf8") + "\n" + fs.readFileSync("app/static/js/wourkout.js", "utf8") + `
globalThis.__lib = {
  state, item, ensureDay, findItem, dayCol, chainBlockHtml, selectChain, ctrlPickChain, selectExercise,
  openBulkEdit, applyBulkEdit, bulkEditHtml, modalHtml, readSets, setsText, setsFloor, setSetsCount, changeSets,
  scriptLine, itemNotes, workoutToDayItems, entryItem, entryItemStatus, completeAllSets, logCell,
  snapshot, undo, redo, historyPanelHtml, openDatePop, pickDate, shutDatePop, setHandoutDates,
  notifFlagControl, setNotifFlag, saveQuestionFlags, flagFitsAnswer
};
globalThis.__setApi = (fn) => { api = fn; };
`;
vm.runInContext(source, sandbox, { filename: "wourkout.js" });
const lib = sandbox.__lib;
const state = lib.state;
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

(async () => {
const calls = [];
const answers = {};
sandbox.__setApi(async (method, url, body) => {
  calls.push({ method, url, body });
  const hit = Object.keys(answers).find((key) => (method + " " + url).startsWith(key));
  return hit ? answers[hit](body, url) : (method === "GET" ? [] : {});
});

state.gymContext = { athletes: [], calendars: [{ id: 11, name: "Fall block", athlete_ids: [], athlete_names: [] }] };
state.athleteId = "cal:11";
state.calendars = { "cal:11": {} };
state.calendarLoaded = { "cal:11": true };
state.calendarRanges = { "cal:11": [{ start: "2000-01-01", end: "2099-12-31" }] };
const click = (extra) => Object.assign({ stopPropagation() {}, preventDefault() { this.prevented = true; } }, extra);
const plain = (value) => JSON.parse(JSON.stringify(value));

// ---- 1. Ctrl+click picks a whole chain, along with single exercises ----
const D = "2027-04-05";
{
  const day = lib.ensureDay(D);
  const chain = { chainInstance: "c1", chainName: "Warm up" };
  day.items = [
    lib.item({ name: "Squat" }),
    lib.item(Object.assign({ name: "Skip" }, chain)), lib.item(Object.assign({ name: "Hop" }, chain)),
    lib.item({ name: "Row" })
  ];
  const picked = () => day.items.filter((it) => it.selected).map((it) => it.name);
  lib.selectExercise(D, day.items[0].id, click({}));
  lib.selectChain(D, "c1", click({ ctrlKey: true }));
  assert.deepEqual(picked(), ["Squat", "Skip", "Hop"], "the chain joins the selection");
  assert.ok(!state.chainBox, "the chain's box stays shut");
  assert.ok(lib.chainBlockHtml(D, day, day.items.slice(1, 3)).includes("chain-selected"));
  assert.ok(lib.dayCol(D).includes("Selected (3)"));
  lib.selectChain(D, "c1", click({ metaKey: true }));
  assert.deepEqual(picked(), ["Squat"], "Ctrl+click again takes the chain out");
  // On a Mac, Ctrl+click arrives as a context menu event.
  const menu = click({ ctrlKey: true });
  lib.ctrlPickChain(menu, D, "c1");
  assert.ok(menu.prevented);
  assert.deepEqual(picked(), ["Squat", "Skip", "Hop"]);
  const right = click({});
  lib.ctrlPickChain(right, D, "c1");
  assert.ok(!right.prevented, "a real right click keeps the browser's menu");
  assert.ok(lib.chainBlockHtml(D, day, day.items.slice(1, 3)).includes('oncontextmenu="ctrlPickChain(event,'));
  // One member picked by hand: Ctrl+click on the chain completes it rather than clearing it.
  day.items[2].selected = false;
  lib.selectChain(D, "c1", click({ ctrlKey: true }));
  assert.deepEqual(picked(), ["Squat", "Skip", "Hop"]);
  // A plain click still opens the chain's box, and selects only the chain.
  lib.selectChain(D, "c1", click({}));
  assert.deepEqual(picked(), ["Skip", "Hop"]);
  assert.equal(state.chainBox.instance, "c1");
  state.chainBox = null;
}

// ---- 2. Bulk edit: one form for every selected exercise ----
{
  const day = lib.ensureDay(D);
  const chain = { chainInstance: "c1", chainName: "Warm up" };
  day.items = [
    lib.item({ name: "Squat", sets: 3, reps: ["5", "5", "5"], loads: ["100", "100", "100"], props: ["load"] }),
    lib.item(Object.assign({ name: "Skip", sets: 2, reps: ["10", "10"] }, chain)),
    lib.item({ name: "Read this", type: "note", note: "Go easy" }),
    lib.item({ name: "Row", sets: 1, reps: ["12"] })
  ];
  const [squat, skip, note, row] = day.items;
  lib.selectExercise(D, squat.id, click({}));
  assert.ok(!lib.dayCol(D).includes("Edit all"), "one exercise is edited in its own box");
  lib.selectChain(D, "c1", click({ ctrlKey: true }));
  lib.selectExercise(D, note.id, click({ ctrlKey: true }));
  lib.selectExercise(D, row.id, click({ ctrlKey: true }));
  assert.ok(lib.dayCol(D).includes("Edit all"));
  lib.openBulkEdit(D, click({}));
  let html = lib.modalHtml();
  assert.ok(html.includes("Edit 3 exercises"), "the note is not counted");
  assert.ok(html.includes("1 selected item has no sets"));
  const undoBefore = state.undo.length;
  lib.applyBulkEdit();
  assert.equal(state.modal.type, "bulk", "nothing typed: the form stays open");
  assert.equal(state.undo.length, undoBefore);
  state.modal.values = { sets: "eleventy" };
  lib.applyBulkEdit();
  assert.equal(state.modal.type, "bulk", "a bad set count is refused");
  state.modal.values = { sets: "3-4", reps: "8, 6", rest: "90s", intensity: "7-8", intensityKind: "rir" };
  lib.applyBulkEdit();
  assert.equal(state.modal, null);
  assert.equal(state.undo.length, undoBefore + 1, "one undo step for the whole edit");
  [squat, skip, row].forEach((it) => {
    assert.equal(it.sets, 4, it.name);
    assert.equal(it.setsMin, 3, it.name);
    assert.deepEqual(plain(it.reps), ["8", "6", "6", "6"], it.name);
    assert.deepEqual(plain(it.rests), ["90", "90", "90", "90"], it.name);
    assert.deepEqual(plain(it.intensities), ["7-8", "7-8", "7-8", "7-8"], it.name);
    assert.equal(it.intensityKind, "rir");
    assert.ok(it.props.includes("rest") && it.props.includes("intensity"), it.name);
  });
  assert.deepEqual(plain(squat.loads), ["100", "100", "100", "100"], "what was left blank is kept");
  assert.equal(note.note, "Go easy");
  assert.equal(state.history[0].text, "Edited 3 exercises together");
  lib.undo();
  const back = lib.findItem(D, squat.id);
  assert.equal(back.sets, 3);
  assert.deepEqual(plain(back.reps), ["5", "5", "5"]);
}

// ---- 3. A range of sets ----
{
  assert.deepEqual(plain(lib.readSets("3-5")), { sets: 5, setsMin: 3 });
  assert.deepEqual(plain(lib.readSets("5 to 3")), { sets: 5, setsMin: 3 });
  assert.deepEqual(plain(lib.readSets("4")), { sets: 4, setsMin: 0 });
  assert.deepEqual(plain(lib.readSets("3-3")), { sets: 3, setsMin: 0 });
  assert.deepEqual(plain(lib.readSets("2-40")), { sets: 10, setsMin: 2 });
  assert.equal(lib.readSets("lots"), null);

  const day = lib.ensureDay(D);
  day.items = [lib.item({ name: "Squat", sets: 3, reps: ["8", "8", "8"] })];
  const it = day.items[0];
  lib.setSetsCount(D, it.id, "3-5");
  assert.equal(it.sets, 5);
  assert.equal(it.setsMin, 3);
  assert.equal(it.reps.length, 5, "a row for every set up to the most");
  assert.equal(lib.setsText(it), "3-5");
  assert.ok(lib.scriptLine(it).startsWith("3-5 x 8"), lib.scriptLine(it));
  assert.ok(lib.itemNotes(it).split("\n").includes("SetsMin:3"));
  // The + and − buttons move the most; the fewest stays until they meet.
  lib.changeSets(D, it.id, -1);
  assert.equal(lib.setsText(it), "3-4");
  lib.changeSets(D, it.id, -1);
  assert.equal(lib.setsText(it), "3");
  assert.equal(it.setsMin, 0);
  assert.ok(!lib.itemNotes(it).includes("SetsMin"));
  lib.setSetsCount(D, it.id, "3-5");
  lib.setSetsCount(D, it.id, "nonsense");
  assert.equal(lib.setsText(it), "3-5", "something that is not a count changes nothing");

  // Saved and read back.
  const read = lib.workoutToDayItems({ id: 1, title: "Day", exercises: [{
    id: 9, exercise_id: 4, exercise: { id: 4, name: "Squat", category: "Strength" },
    prescribed_sets: 5, target_reps: "8,8,8,8,8", target_weight: "", notes: lib.itemNotes(it), order_index: 0
  }] });
  assert.equal(read[0].sets, 5);
  assert.equal(read[0].setsMin, 3);
  assert.equal(read[0].note || "", "", "the tag is not shown as a note");

  // The athlete sees five rows; three finish the exercise.
  const aid = state.athleteId;
  const key = aid + ":" + D + ":" + it.id;
  const html = lib.entryItem(aid, D, it);
  state.entryItem = it.id;
  const open = lib.entryItem(aid, D, it);
  assert.equal((open.match(/<tr class="/g) || []).length, 5, open);
  assert.equal((open.match(/set-extra/g) || []).length, 2);
  assert.ok(open.includes("3 to 5 sets"));
  assert.ok(open.includes("Complete 3 sets"));
  const status = () => plain(lib.entryItemStatus(aid, D, it));
  lib.completeAllSets(key, D, it.id, 0, true);
  assert.deepEqual(status(), { done: 3, total: 3 }, "the button fills the fewest");
  assert.ok(lib.entryItem(aid, D, it).includes("✓ Completed"));
  lib.logCell(key, 4, "done", true, D, it.id, 0);
  assert.deepEqual(status(), { done: 4, total: 3 }, "an optional set still counts as done");
  lib.completeAllSets(key, D, it.id, 0, true);
  assert.deepEqual(status(), { done: 0, total: 3 }, "pressed again, every set is cleared");
  lib.logCell(key, 0, "done", true, D, it.id, 0);
  lib.logCell(key, 1, "done", true, D, it.id, 0);
  assert.deepEqual(status(), { done: 2, total: 3 });
  state.entryItem = null;
  void html;
}

// ---- 5. Undo is written into the action history, and can be redone ----
{
  const day = lib.ensureDay(D);
  day.items = [lib.item({ name: "Squat" })];
  state.undo = [];
  state.redo = [];
  state.history = [];
  lib.snapshot();
  day.items[0].name = "Front squat";
  assert.equal(lib.redo(), false, "nothing to redo yet");
  lib.undo();
  assert.equal(lib.ensureDay(D).items[0].name, "Squat");
  assert.ok(/^Undid a change on /.test(state.history[0].text), state.history[0].text);
  assert.equal(state.redo.length, 1);
  assert.ok(lib.historyPanelHtml().includes("Redo"));
  lib.redo();
  assert.equal(lib.ensureDay(D).items[0].name, "Front squat");
  assert.ok(/^Redid a change on /.test(state.history[0].text));
  assert.equal(state.undo.length, 1, "a redo can be undone again");
  assert.equal(state.redo.length, 0);
  lib.undo();
  assert.equal(state.redo.length, 1);
  // A fresh change ends the chance to redo.
  lib.snapshot();
  assert.equal(state.redo.length, 0);

  // Ctrl+Shift+Z and Ctrl+Y redo; plain Ctrl+Z still undoes; none of them fire while typing.
  const press = (partial) => {
    const ev = Object.assign({ target: { tagName: "DIV", closest() { return null; } }, preventDefault() { this.prevented = true; }, stopPropagation() {} }, partial);
    (docListeners.keydown || []).forEach((fn) => fn(ev));
    return ev;
  };
  state.view = "build";
  state.undo = []; state.redo = [];
  lib.snapshot();
  lib.ensureDay(D).items[0].name = "Box squat";
  assert.ok(press({ key: "z", ctrlKey: true }).prevented);
  assert.equal(lib.ensureDay(D).items[0].name, "Squat");
  assert.ok(press({ key: "Z", ctrlKey: true, shiftKey: true }).prevented);
  assert.equal(lib.ensureDay(D).items[0].name, "Box squat");
  press({ key: "z", metaKey: true });
  assert.ok(press({ key: "y", ctrlKey: true }).prevented);
  assert.equal(lib.ensureDay(D).items[0].name, "Box squat");
  press({ key: "z", ctrlKey: true });
  const typing = press({ key: "y", ctrlKey: true, target: { tagName: "INPUT", closest() { return null; } } });
  assert.ok(!typing.prevented);
  assert.equal(lib.ensureDay(D).items[0].name, "Squat", "typing in a box leaves redo alone");
}

// ---- 4. The handout's dates open the app's calendar ----
{
  state.modal = { type: "handout", targetId: "cal:11", who: "Ana", start: "2027-04-05", end: "2027-04-11", how: false, busy: false, checked: true };
  let html = lib.modalHtml();
  assert.ok(!html.includes('type="date"'), "no typed dates");
  assert.ok(html.includes("openDatePop('handout-start','2027-04-05'"));
  assert.ok(html.includes("openDatePop('handout-end','2027-04-11'"));
  lib.openDatePop("handout-start", state.modal.start);
  html = lib.modalHtml();
  assert.ok(html.includes("mini-cal"), "the calendar is drawn in the dialog");
  assert.ok(html.includes("Pick the first day on the handout"));
  lib.pickDate("2027-04-20");
  assert.equal(state.modal.start, "2027-04-20");
  assert.equal(state.modal.end, "2027-04-20", "the last day never falls before the first");
  assert.equal(state.datePop.key, "handout-end", "then the last day is asked for");
  html = lib.modalHtml();
  assert.ok(/class="mini-cal-day[^"]*"[^>]*disabled[^>]*onclick="pickDate\('2027-04-19'\)"|onclick="pickDate\('2027-04-19'\)"[^>]*disabled/.test(html), "days before the first cannot be picked");
  lib.pickDate("2027-05-02");
  assert.equal(state.modal.end, "2027-05-02");
  assert.equal(state.datePop, null);
  state.modal = null;
}

// ---- 6. A red flag on words in a typed answer ----
{
  const q = { id: 7, text: "Anything sore?", answer_type: "text" };
  let html = lib.notifFlagControl(q, null);
  assert.ok(html.includes("Flag these words"));
  assert.ok(!html.includes("q-flag-words"), "no box until it is chosen");
  html = lib.notifFlagControl(q, { op: "words", value: "pain, sharp" });
  assert.ok(html.includes('value="pain, sharp"'));
  assert.ok(html.includes("setNotifFlag(7, 'words', this.value)"));
  assert.ok(lib.flagFitsAnswer({ op: "words", value: "pain" }, "text"));
  assert.ok(!lib.flagFitsAnswer({ op: "words", value: "pain" }, "scale"));

  state.notifPrefs = { flags: {} };
  calls.length = 0;
  answers["PUT /api/notifications/questions/7/flag"] = (body) => ({ prefs: { flags: { 7: body } } });
  // Chosen with no words typed: nothing is sent.
  assert.equal(await lib.saveQuestionFlags({ 7: { op: "words", value: " , " } }, [7]), true);
  assert.equal(calls.length, 0);
  assert.equal(await lib.saveQuestionFlags({ 7: { op: "words", value: "pain, sharp" } }, [7]), true);
  assert.deepEqual(plain(calls[0].body), { op: "words", value: "pain, sharp" });
  // Emptied again: the flag is cleared.
  await lib.saveQuestionFlags({ 7: { op: "words", value: "" } }, [7]);
  assert.deepEqual(plain(calls[1].body), { op: "", value: "" });
}

console.log("round 18 ui tests passed");
process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
