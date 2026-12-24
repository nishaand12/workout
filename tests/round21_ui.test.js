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
  state, item, ensureDay, modalHtml, undo, addDays, openQuickAdd, setQuickScope, readQuickAdd, addQuickItems, typeQuickText,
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
// 2 May 2027 is a Sunday.
const MON = "2027-05-03", TUE = "2027-05-04", WED = "2027-05-05";
const lift = (name, letter, more) => lib.item(Object.assign({ name, letter, sets: 3, reps: ["5", "5", "5"] }, more || {}));
const list = (date) => lib.ensureDay(date).items.map((it) => it.letter + " " + it.name);
function setUp() {
  state.calendars = { "cal:11": {} };
  state.undo = []; state.redo = [];
  logged = {};
  const mon = lib.ensureDay(MON);
  mon.title = "Lower";
  mon.items = [lift("Box Jump", "A"), lift("Back Squat", "B", { note: "Ask about her knee", weId: 71 }), lift("Row", "B"), lift("Curl", "C")];
  const tue = lib.ensureDay(TUE);
  tue.title = "Upper";
  tue.items = [lift("Row", "A", { weId: 81 }), lift("Curl", "B", { weId: 82 })];
  state.phases = { "cal:11": [{ id: 1, name: "Hypertrophy", start_date: "2027-04-25", end_date: "2027-05-29" }] };
}
async function ask(date, text, answer) {
  calls = [];
  reply = answer;
  lib.openQuickAdd(date);
  state.modal.text = text;
  await lib.readQuickAdd();
  return lib.modalHtml();
}
const sentAsk = () => calls.find((c) => c.url === "/api/build/quick-add").body;
const refOf = (body, date, name) => body.days.find((d) => d.date === date).items.find((it) => it.name === name).ref;

// ---- 1. What is sent: the weeks around the day, with refs, and never a note ----
{
  setUp();
  await ask(MON, "x", {});
  const body = sentAsk();
  assert.equal(body.date, MON);
  assert.deepEqual(plain(body.days.map((d) => [d.date, d.title, d.items.map((it) => it.letter + " " + it.name)])),
    [[MON, "Lower", ["A Box Jump", "B Back Squat", "B Row", "C Curl"]], [TUE, "Upper", ["A Row", "B Curl"]]]);
  assert.deepEqual(plain(body.phases), [{ name: "Hypertrophy", start: "2027-04-25", end: "2027-05-29" }]);
  assert.ok(!JSON.stringify(body).includes("knee"), "notes stay on the page");
}

// ---- 1b. The coach chooses the dates, and only those are sent ----
{
  setUp();
  const later = lib.addDays(MON, 14);
  lib.ensureDay(later).items = [lift("Lunge", "A")];
  state.phases["cal:11"].push({ id: 2, name: "Peak", start_date: "2027-06-01", end_date: "2027-06-30" }, { id: 3, name: "Year", start_date: "2027-01-01", end_date: "2027-12-31" });
  const send = async (...picks) => {
    calls = []; reply = {};
    lib.openQuickAdd(MON);
    state.modal.text = "x";
    picks.forEach(([key, value]) => lib.setQuickScope(key, value));
    await lib.readQuickAdd();
    const call = calls.find((c) => c.url === "/api/build/quick-add");
    return call && plain([call.body.start, call.body.end, call.body.days.map((d) => d.date), call.body.phases.map((p) => p.name)]);
  };
  assert.deepEqual(await send(), ["2027-05-02", "2027-05-08", [MON, TUE], ["Hypertrophy", "Year"]], "the week, until more is chosen");
  assert.deepEqual((await send(["scope", "two"])).slice(0, 2), ["2027-05-02", "2027-05-15"]);
  assert.deepEqual((await send(["scope", "phase:1"])).slice(0, 3), ["2027-04-25", "2027-05-29", [MON, TUE, later]]);
  assert.deepEqual((await send(["scope", "custom"], ["from", TUE], ["to", later])).slice(0, 3), [TUE, later, [TUE, later]]);
  assert.equal(await send(["scope", "custom"], ["to", "2027-04-01"]), undefined, "backwards dates are not sent");
  assert.ok(lib.modalHtml().includes("The first date is after the last one"));
  assert.equal(await send(["scope", "phase:3"]), undefined);
  assert.ok(lib.modalHtml().includes("more than 26 weeks"));
  await ask(MON, "x", { changes: [{ op: "move_day", date: TUE, to: WED }] });
  lib.setQuickScope("scope", "two");
  assert.deepEqual([state.modal.changes, state.modal.text], [null, "x"], "a plan read from other dates is dropped, the words stay");
}

// ---- 2. "Add an exercise to the B block and move everything in B and C down to C and D" ----
{
  setUp();
  const html = await ask(MON, "add lunges to B, move B and C down", {
    changes: [{ op: "shift_blocks", date: MON, letter: "B", by: 1 }],
    items: [Object.assign({}, blank, { name: "Lunge", id: 2, known: true, letter: "B" })]
  });
  assert.ok(html.includes("Move blocks: B → C, C → D"), html);
  assert.deepEqual(list(MON), ["A Box Jump", "B Back Squat", "B Row", "C Curl"], "reading changes nothing");
  lib.addQuickItems();
  assert.deepEqual(list(MON), ["A Box Jump", "B Lunge", "C Back Squat", "C Row", "D Curl"], "the new B sits between A and C");
  assert.equal(state.undo.length, 1);
  lib.undo();
  assert.deepEqual(list(MON), ["A Box Jump", "B Back Squat", "B Row", "C Curl"], "one undo takes it all back");
  // There are only ten blocks.
  lib.ensureDay(MON).items.push(lift("Lunge", "J"));
  assert.ok((await ask(MON, "move B down", { changes: [{ op: "shift_blocks", date: MON, letter: "B", by: 1 }] })).includes("Blocks only run from A to J"));
}

// ---- 3. "Move the workout from Tuesday this week to Wednesday" ----
{
  setUp();
  let html = await ask(MON, "move tuesday to wednesday", { changes: [{ op: "move_day", date: TUE, to: WED }] });
  assert.ok(html.includes("Move “Upper” from Tue, May 4 to Wed, May 5"), html);
  lib.addQuickItems();
  assert.deepEqual([list(TUE), list(WED)], [[], ["A Row", "B Curl"]]);
  assert.deepEqual([lib.ensureDay(TUE).title, lib.ensureDay(WED).title], ["Rest", "Upper"]);
  assert.ok(lib.ensureDay(WED).items.every((it) => !it.weId), "they are new rows on the new day");

  // A day that is taken keeps what it has, and the coach is told.
  setUp();
  html = await ask(TUE, "move monday to tuesday", { changes: [{ op: "move_day", date: MON, to: TUE }] });
  assert.ok(html.includes("Tue, May 4 already has a workout"));
  lib.addQuickItems();
  assert.equal(lib.ensureDay(TUE).items.length, 6);
  assert.equal(lib.ensureDay(TUE).title, "Upper");

  // Sets an athlete logged would be lost, so that change waits to be ticked.
  setUp();
  logged = { 81: 3 };
  html = await ask(MON, "move tuesday to wednesday", { changes: [{ op: "move_day", date: TUE, to: WED }] });
  assert.ok(html.includes("3 sets already logged there will be erased"));
  assert.equal(state.modal.changes[0].on, false);
  assert.ok(html.includes("Nothing to apply"));

  // Moving a repeating day moves that day only.
  setUp();
  await ask(TUE, "repeat", { changes: [{ op: "repeat_day", date: TUE, weeks: 2 }] });
  await lib.addQuickItems();
  await ask(TUE, "move this one", { changes: [{ op: "move_day", date: TUE, to: WED }] });
  await lib.addQuickItems();
  assert.deepEqual([list(TUE), list(WED), list(lib.addDays(TUE, 7)), list(lib.addDays(TUE, 14))], [[], ["A Row", "B Curl"], ["A Row", "B Curl"], ["A Row", "B Curl"]]);
}

// ---- 4. "Change the note in the back squat to last two sets at 9 to 10 RPE" ----
{
  setUp();
  await ask(MON, "x", {});
  const ref = refOf(sentAsk(), MON, "Back Squat");
  let html = await ask(MON, "change the note", { changes: [Object.assign({}, blank, { op: "edit_item", ref, date: MON, note: "Last two sets at 9-10 RPE" })] });
  assert.ok(html.includes("Change Back Squat: note “Last two sets at 9-10 RPE”, in place of “Ask about her knee”"), html);
  lib.addQuickItems();
  const squat = lib.ensureDay(MON).items[1];
  assert.equal(squat.note, "Last two sets at 9-10 RPE");
  assert.deepEqual([squat.sets, plain(squat.reps), squat.weId], [3, ["5", "5", "5"], 71], "nothing else changes");
  // Sets left unsaid keep what they had.
  squat.intensities = ["7", "7", "7"]; squat.intensityKind = "rpe"; squat.props = ["intensity"];
  await ask(MON, "last two at 9", { changes: [Object.assign({}, blank, { op: "edit_item", ref, date: MON, intensity: ", 9, 9", intensity_kind: "rpe" })] });
  lib.addQuickItems();
  assert.deepEqual(plain(lib.ensureDay(MON).items[1].intensities), ["7", "9", "9"]);
}

// ---- 5. "Make Monday's workout recurring for three weeks, or for the rest of the phase" ----
{
  setUp();
  let html = await ask(MON, "repeat three weeks", { changes: [{ op: "repeat_day", date: MON, weeks: 3 }] });
  assert.ok(html.includes("Repeat Mon, May 3 every Monday for 3 weeks, through Mon, May 24"), html);
  await lib.addQuickItems();
  [7, 14, 21].forEach((n) => assert.equal(lib.ensureDay(lib.addDays(MON, n)).items.length, 4));
  assert.equal(lib.ensureDay(lib.addDays(MON, 28)).items.length, 0);
  assert.equal(state.undo.length, 1);

  // The phase ends on Saturday 29 May: the last Monday in it is the 24th.
  setUp();
  lib.ensureDay(lib.addDays(MON, 14)).items = [lift("Curl", "A")];
  html = await ask(MON, "rest of the phase", { changes: [{ op: "repeat_day", date: MON, until: "2027-05-29" }] });
  assert.ok(html.includes("for 3 weeks, through Mon, May 24"));
  assert.ok(html.includes("This replaces the workout already on Mon, May 17"));
  html = await ask(MON, "long phase", { changes: [{ op: "repeat_day", date: MON, until: "2027-12-01" }] });
  assert.ok(html.includes("for 8 weeks") && html.includes("8 weeks at most"));
  html = await ask(MON, "phase is over", { changes: [{ op: "repeat_day", date: MON, until: "2027-05-08" }] });
  assert.ok(html.includes("There is no later Monday"));
  // Moved and repeated in one breath.
  setUp();
  await ask(TUE, "move to wednesday and repeat", { changes: [{ op: "move_day", date: TUE, to: WED }, { op: "repeat_day", date: WED, weeks: 1 }] });
  await lib.addQuickItems();
  assert.deepEqual(list(lib.addDays(WED, 7)), ["A Row", "B Curl"]);
}

// ---- 6. One exercise moved, then changed; one removed; a question; typing starts over ----
{
  setUp();
  await ask(MON, "x", {});
  const body = sentAsk();
  const curl = refOf(body, MON, "Curl"), jump = refOf(body, MON, "Box Jump");
  await ask(MON, "x", { changes: [
    { op: "move_item", ref: curl, date: MON, to: TUE, letter: "A" },
    Object.assign({}, blank, { op: "edit_item", ref: curl, date: MON, note: "Slow" }),
    { op: "remove_item", ref: jump, date: MON }
  ] });
  lib.addQuickItems();
  assert.deepEqual(list(MON), ["B Back Squat", "B Row"]);
  assert.deepEqual(list(TUE), ["A Row", "A Curl", "B Curl"]);
  assert.equal(lib.ensureDay(TUE).items[1].note, "Slow");
  let html = await ask(MON, "move the thing", { question: "Which exercise?" });
  assert.ok(html.includes("Which exercise?"));
  lib.typeQuickText("move the curl");
  assert.deepEqual([state.modal.text, state.modal.items, state.modal.question], ["move the curl", null, ""]);
  state.modal = null;
}

// ---- 7. Workout entry dots ----
{
  const today = sandbox.__today;
  const ago = (n) => lib.addDays(today, -n);
  state.calendars = {};
  sandbox.__people = null;
  state.role = "athlete";
  state.serverUserId = 5;
  state.actingAthlete = "me";
  state.auth = { user: { id: 5, username: "me", roles: ["athlete"] } };
  state.entryDate = today;
  const row = (date, total, done, more) => Object.assign({ date, items_total: total, items_done: done, started: done > 0, questions_only: false }, more || {});
  handler = (method, url) => url.includes("/progress") ? [
    row(ago(1), 3, 3), row(ago(2), 3, 1), row(ago(3), 3, 0, { started: true }), row(ago(4), 3, 0), row(ago(5), 1, 0, { questions_only: true }), row(today, 3, 0)
  ] : undefined;
  calls = [];
  lib.wantEntryProgress("me", today.slice(0, 7));
  lib.wantEntryProgress("me", today.slice(0, 7));
  await settle();
  const asked = calls.filter((c) => c.url.includes("/progress"));
  assert.equal(asked.length, 1, "a redraw does not ask again");
  assert.ok(asked[0].url.startsWith("/api/athletes/5/progress?start="));
  assert.deepEqual([1, 2, 3, 4, 5, 0, 6].map((n) => lib.entryDayState("me", ago(n))),
    ["done", "partial", "partial", "missed", "todo", "todo", "none"]);
  // The open day follows the ticks on the page.
  state.openSession = { workout_id: 9 };
  lib.noteEntryProgress("me", today, [{ type: "lift" }, { type: "lift" }], [{ done: 3, total: 3 }, { done: 1, total: 3 }], 9);
  assert.equal(lib.entryDayState("me", today), "partial");
  lib.noteEntryProgress("me", today, [{ type: "lift" }], [{ done: 3, total: 3 }], 9);
  assert.equal(lib.entryDayState("me", today), "done");
  // Another day's session, still on the page while this one loads, says nothing about it.
  lib.noteEntryProgress("me", today, [{ type: "lift" }], [{ done: 0, total: 3 }], 10);
  assert.equal(lib.entryDayState("me", today), "done");
  const strip = lib.entryWeekStrip("me", "selectEntryDate('$D')");
  assert.ok(strip.includes('class="entry-dot done"') && strip.includes("workout completed"));
  const card = lib.entryMonthCard("me", "selectEntryDate('$D')");
  assert.ok(card.includes(`onclick="selectEntryDate('${today}')"`) && card.includes("Missed") && card.includes('aria-current="date"'));
  lib.shiftEntryMonth(-1);
  assert.ok(!lib.entryMonthCard("me", "$D").includes('aria-current="date"') || +today.slice(8) < 7);
  state.entryDate = ago(1);
  assert.ok(lib.entryMonthCard("me", "$D").includes('aria-current="date"'), "picking a day brings its month back");
  handler = null;
}

// ---- 8. A renamed preloaded exercise: the page follows it to its new id ----
{
  setUp();
  state.role = "coach";
  state.chains = [{ id: 9, name: "Warm", members: [{ exercise_id: 1 }] }];
  lib.ensureDay(MON).items[1].exerciseId = 1;
  handler = (method, url, body) => method === "PUT" && url === "/api/exercises/1" ? Object.assign({}, state.serverExercises[0], { id: 40, gym_id: 4, name: body.name, renamed_from: "Back Squat" }) : undefined;
  state.modal = { type: "edit", exerciseId: 1, scope: "coach", baseline: {}, resetKeys: [] };
  await lib.saveLibraryEdit(1, { name: "High-Bar Squat", category: "Strength", default_sets: "3", default_reps: "8" });
  const squat = lib.ensureDay(MON).items[1];
  assert.deepEqual([squat.name, squat.exerciseId, state.chains[0].members[0].exercise_id], ["High-Bar Squat", 40, 40]);
  assert.equal(lib.exerciseRecord("High-Bar Squat").id, 40);
  assert.equal(lib.exerciseRecord("back squat").id, 40, "a saved program that still says the old name finds it");
}

console.log("round 21 ui tests passed");
process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
