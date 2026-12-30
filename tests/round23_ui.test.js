const fs = require("fs");
const vm = require("vm");
const assert = require("assert");

const sandbox = {
  console, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, JSON, Object, Array, String, Number,
  Boolean, RegExp, Error, Promise, parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent,
  URLSearchParams, Map, Set, WeakMap, Intl,
  document: {
    readyState: "loading", visibilityState: "visible",
    addEventListener() {}, removeEventListener() {},
    getElementById() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; },
    activeElement: null
  },
  localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  location: { origin: "http://localhost", pathname: "/", hash: "" },
  history: { replaceState() {} },
  navigator: { language: "en-CA", clipboard: { writeText() { return Promise.resolve(); } } },
  fetch: async () => { throw new Error("unexpected fetch"); },
  addEventListener() {}, removeEventListener() {}
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const source = fs.readFileSync("app/static/js/build-order.js", "utf8") + "\n" + fs.readFileSync("app/static/js/wourkout.js", "utf8") + `
globalThis.__lib = {
  state, item, ensureDay, workoutToDayItems, selectChain, selectExercise, multiPickChain, multiPick, dayCol, openCopy, applyCopyNow, copySelection, pasteOn, breakChain, duplicateChain, duplicateItem, joinSuperset, clearSuperset, supersetPop, supersetLabel, letterCode, resetOrder, setSelectedLetter, askDelete, confirmDelete, setChainLetter, quickPhases, chainBlockHtml, addChainToDay, modalHtml, undo, addDays, openQuickAdd, setQuickScope, readQuickAdd, addQuickItems, typeQuickText,
  exerciseRecord, saveLibraryEdit, entryDayState, entryMonthCard, entryWeekStrip, wantEntryProgress, noteEntryProgress, shiftEntryMonth
};
globalThis.__today = APP_TODAY;
globalThis.__setApi = (fn) => { api = fn; };
`;
vm.runInContext(source, sandbox, { filename: "wourkout.js" });
const lib = sandbox.__lib;
const state = lib.state;
const plain = (value) => JSON.parse(JSON.stringify(value));
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

(async () => {
let calls = [];
let reply = {};
let logged = {};
let handler = null;
sandbox.__setApi(async (method, url, body) => {
  calls.push({ method, url, body });
  if (handler) { const out = handler(method, url, body); if (out !== undefined) return out; }
  if (url === "/api/build/quick-add") return Object.assign({ title: "", items: [], changes: [], question: "", used: 1, cap: 200 }, reply);
  const sets = url.match(/workout-exercises\/(\d+)\/logged-sets/);
  if (sets) return { logged_sets: logged[sets[1]] || 0 };
  return method === "GET" ? [] : {};
});

const blank = { said: "", kind: "exercise", id: 0, letter: "", matched_by: "name", candidates: [], date: "", sets: "", reps: "", load: "", rest: "", time: "", distance: "", intensity: "", intensity_kind: "", tempo: "", note: "" };
state.role = "coach";
state.auth = { user: { id: 1 }, token: "" };
state.gymContext = { quick_add_enabled: true, athletes: [], calendars: [{ id: 11, name: "Fall block", athlete_ids: [], athlete_names: [] }] };
state.athleteId = "cal:11";
state.calendarLoaded = { "cal:11": true };
state.calendarRanges = { "cal:11": [{ start: "2000-01-01", end: "2099-12-31" }] };
state.serverExercises = [
  { id: 1, name: "Back Squat", category: "Strength", default_sets: 3, default_reps: "8" },
  { id: 2, name: "Lunge", category: "Strength", default_sets: 3, default_reps: "10" },
  { id: 3, name: "Row", category: "Strength" }, { id: 4, name: "Curl", category: "Strength" }, { id: 5, name: "Box Jump", category: "Strength" }
];
state.chains = [{ id: 9, name: "Hip Prep", kind: "Warm up", members: [
  { exercise_id: 5, exercise: { name: "Box Jump", category: "Strength" }, sets: 3, reps: "6" },
  { exercise_id: 2, exercise: { name: "Lunge", category: "Strength" }, sets: 3, reps: "10" }
] }];
// 2 May 2027 is a Sunday.
const MON = "2027-05-03", TUE = "2027-05-04", WED = "2027-05-05", THU = "2027-05-06";
const lift = (name, letter, more) => lib.item(Object.assign({ name, letter, sets: 3, reps: ["5", "5", "5"] }, more || {}));
const inChain = { chainId: 9, chainInstance: "c9xa", chainName: "Hip Prep", chainKind: "Warm up" };
const list = (date) => lib.ensureDay(date).items.map((it) => it.letter + " " + it.name + (it.chainInstance ? "*" : ""));
const chainsOn = (date) => new Set(lib.ensureDay(date).items.map((it) => it.chainInstance).filter(Boolean)).size;
const click = (more) => Object.assign({ stopPropagation() {}, preventDefault() {} }, more || {});
function setUp() {
  state.calendars = { "cal:11": {} };
  state.undo = []; state.redo = []; state.clipboard = null; state.chainBox = null; state.modal = null; state.phases = {};
  logged = {};
  lib.ensureDay(MON).title = "Lower";
  lib.ensureDay(MON).items = [
    lift("Box Jump", "A", Object.assign({ chainOrder: 0, weId: 61 }, inChain)), lift("Lunge", "A", Object.assign({ chainOrder: 1, weId: 62 }, inChain)),
    lift("Back Squat", "B", { weId: 63 }), lift("Row", "C")
  ];
}
const at = (i) => lib.ensureDay(MON).items[i];
async function ask(answer, date) {
  calls = [];
  reply = answer;
  lib.openQuickAdd(date || MON);
  state.modal.text = "x";
  await lib.readQuickAdd();
  return lib.modalHtml();
}
const change = (op, ref, more) => ({ changes: [Object.assign({}, blank, { op, ref, date: MON }, more || {})] });

// ---- Dictation ----
{
  setUp();
  await ask({});
  const day = calls.find((c) => c.url === "/api/build/quick-add").body.days[0];
  assert.deepEqual(plain(day.chains), [{ ref: "c1", letter: "A", name: "Hip Prep", kind: "Warm up" }]);
  assert.deepEqual(plain(day.items.map((it) => it.chain)), ["c1", "c1", "", ""]);

  let html = await ask(change("move_item", "c1", { to: THU }));
  assert.ok(html.includes("Move the chain “Hip Prep” to Thu, May 6"), html);
  lib.addQuickItems();
  assert.deepEqual([list(MON), list(THU)], [["B Back Squat", "C Row"], ["A Box Jump*", "A Lunge*"]]);
  assert.equal(chainsOn(THU), 1);

  // Moved, then changed again in the same plan.
  setUp();
  await ask({ changes: [change("move_item", "c1", { to: THU }).changes[0], change("edit_item", "c1", { sets: "2" }).changes[0]] });
  lib.addQuickItems();
  assert.deepEqual(lib.ensureDay(THU).items.map((it) => it.sets), [2, 2]);

  setUp();
  await ask(change("move_item", "c1", { letter: "C" }));
  lib.addQuickItems();
  assert.deepEqual(list(MON), ["B Back Squat", "C Row", "C Box Jump*", "C Lunge*"]);

  // Removing the chain takes all of it, and says what was logged on any of it.
  setUp();
  logged = { 62: 2 };
  html = await ask(change("remove_item", "c1"));
  assert.ok(html.includes("Remove the chain “Hip Prep”") && html.includes("2 sets already logged"), html);
  assert.equal(state.modal.changes[0].on, false);
  logged = {};
  await ask(change("remove_item", "c1"));
  lib.addQuickItems();
  assert.deepEqual(list(MON), ["B Back Squat", "C Row"]);
  // One exercise named inside it is still just that exercise.
  setUp();
  await ask(change("remove_item", "i2"));
  lib.addQuickItems();
  assert.deepEqual(list(MON), ["A Box Jump*", "B Back Squat", "C Row"]);

  setUp();
  html = await ask(change("edit_item", "c1", { sets: "4", note: "Slow" }));
  assert.ok(html.includes("Change every exercise in the chain “Hip Prep”: 4 sets") && html.includes("Only the sets change"), html);
  lib.addQuickItems();
  assert.deepEqual(lib.ensureDay(MON).items.map((it) => [it.sets, it.note || ""]), [[4, ""], [4, ""], [3, ""], [3, ""]]);
  html = await ask(change("edit_item", "c1", { note: "Slow" }));
  assert.ok(html.includes("A note goes on one exercise"));

  // Re-lettering takes a chain along.
  setUp();
  await ask({ changes: [{ op: "shift_blocks", date: MON, letter: "A", by: 1 }] });
  lib.addQuickItems();
  assert.deepEqual(list(MON), ["B Box Jump*", "B Lunge*", "C Back Squat", "D Row"]);

  // Adding one: the next free letter, and the sets that were said.
  setUp();
  await ask({ items: [Object.assign({}, blank, { kind: "chain", id: 9, name: "Hip Prep", known: true, sets: "2" })] }, TUE);
  lib.addQuickItems();
  assert.deepEqual([list(TUE), lib.ensureDay(TUE).items.map((it) => it.sets)], [["A Box Jump*", "A Lunge*"], [2, 2]]);
  await ask({ items: [Object.assign({}, blank, { kind: "chain", id: 9, name: "Hip Prep", known: true }), Object.assign({}, blank, { name: "Row", id: 3, known: true })] }, TUE);
  lib.addQuickItems();
  assert.deepEqual(list(TUE).slice(2), ["B Box Jump*", "B Lunge*", "C Row"]);
}

// ---- The dates menu: the current phase, then what is ahead, then what is past ----
{
  setUp();
  const phase = (id, from, to) => ({ id, name: "P" + id, start_date: lib.addDays(sandbox.__today, from), end_date: lib.addDays(sandbox.__today, to) });
  state.phases = { "cal:11": [phase(1, -90, -61), phase(2, -60, -31), phase(3, -30, 0), phase(4, 1, 30), phase(5, 31, 60)] };
  assert.deepEqual(plain(lib.quickPhases().map((p) => p.id)), [3, 4, 5, 2, 1]);
  lib.openQuickAdd(MON);
  const html = lib.modalHtml();
  assert.ok(html.indexOf("Phase: P3") < html.indexOf("Phase: P4") && html.indexOf("Phase: P5") < html.indexOf("Phase: P2"));
  state.modal = null;
}

// ---- On the calendar a clicked chain is selected, so it can be moved like an exercise ----
{
  setUp();
  lib.selectChain(MON, "c9xa", click());
  const html = lib.dayCol(MON);
  assert.ok(html.includes("Selected (2)") && html.includes("Letter ▾") && html.includes('title="Move"') && html.includes("Edit all"));
  lib.openCopy(MON, "move");
  Object.assign(state.modal, { target: THU });
  lib.applyCopyNow(state.modal);
  assert.deepEqual([list(MON), list(THU), chainsOn(THU)], [["B Back Squat", "C Row"], ["A Box Jump*", "A Lunge*"], 1]);

  // The tick box picks and drops the whole chain.
  setUp();
  assert.ok(lib.dayCol(MON).includes('aria-label="Select Hip Prep"'));
  lib.multiPickChain(MON, "c9xa");
  assert.deepEqual(lib.ensureDay(MON).items.map((it) => !!it.selected), [true, true, false, false]);
  lib.setSelectedLetter(MON, "C");
  assert.deepEqual(list(MON), ["B Back Squat", "C Row", "C Box Jump*", "C Lunge*"]);
  lib.askDelete(MON);
  lib.confirmDelete();
  assert.deepEqual(list(MON), ["B Back Squat", "C Row"]);

  // Cut and paste.
  setUp();
  lib.selectChain(MON, "c9xa", click());
  lib.copySelection("cut");
  lib.pasteOn(WED);
  assert.deepEqual([list(MON).length, list(WED), chainsOn(WED)], [2, ["A Box Jump*", "A Lunge*"], 1]);
}

// ---- One exercise picked out of a chain leaves as an exercise, not as a broken chain ----
{
  setUp();
  lib.multiPick(MON, at(1).id);
  lib.openCopy(MON, "move");
  Object.assign(state.modal, { target: THU });
  lib.applyCopyNow(state.modal);
  assert.deepEqual([list(MON), list(THU)], [["A Box Jump*", "B Back Squat", "C Row"], ["A Lunge"]]);
}

// ---- Supersets, letters, duplicate and break apart treat a chain as one thing ----
{
  setUp();
  const day = lib.ensureDay(MON);
  const menu = lib.supersetPop(MON, at(2));
  assert.ok(menu.includes("A1 Hip Prep") && !menu.includes("Lunge") && !menu.includes("Box Jump"), menu);
  assert.equal(lib.supersetLabel(MON, at(0)), "None", "a chain is not in a superset with itself");
  lib.joinSuperset(MON, at(0).id, at(2).id);
  assert.deepEqual(list(MON).slice(0, 3), ["B Box Jump*", "B Lunge*", "B Back Squat"], "the whole chain joins");
  assert.equal(lib.letterCode(day, at(2)), "B2");
  assert.equal(lib.supersetLabel(MON, at(2)), "Hip Prep");
  lib.clearSuperset(MON, at(1).id);
  assert.deepEqual(list(MON).slice(0, 3), ["A Box Jump*", "A Lunge*", "B Back Squat"], "and leaves whole");

  lib.duplicateChain(MON, "c9xa");
  assert.deepEqual([list(MON).slice(0, 4), chainsOn(MON)], [["A Box Jump*", "A Lunge*", "A Box Jump*", "A Lunge*"], 2]);
  assert.deepEqual(day.items.slice(2, 4).map((it) => it.weId), [null, null]);

  setUp();
  lib.setChainLetter(MON, "c9xa", "");
  lib.breakChain(MON, "c9xa");
  assert.deepEqual(list(MON).slice(0, 2), ["A Box Jump", "A Lunge"], "broken apart, it stays a block with a free letter");

  // Reset order: a chain with a note in it stays in one piece.
  setUp();
  lib.ensureDay(MON).items.splice(1, 0, lib.item(Object.assign({ name: "Cue", type: "note", letter: "", note: "Easy" }, inChain)));
  lib.setChainLetter(MON, "c9xa", "B");
  at(1);
  lib.ensureDay(MON).items.find((it) => it.type === "note").letter = "";
  lib.resetOrder(MON);
  assert.deepEqual(list(MON).filter((row) => row.endsWith("*")).length, 3);
  const rows = lib.ensureDay(MON).items.map((it) => !!it.chainInstance);
  assert.equal(rows.lastIndexOf(true) - rows.indexOf(true), 2, "still side by side");
  // Saved and read back, a note keeps its chain's letter; a loose note has none.
  const note = (id, chain) => ({ id, exercise_id: 8, order_index: id, superset_group: chain ? "B" : "", chain_instance: chain, exercise: { name: "Cue", category: "Notes" } });
  assert.deepEqual(lib.workoutToDayItems({ exercises: [note(1, "c9xa"), note(2, "")] }).map((it) => it.letter), ["B", ""]);
}

console.log("round 23 ui tests passed");
process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
