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
  state, item, ensureDay, findItem, textMatches, searchPop, libraryPanelHtml, editorHead, focusInfo, setField,
  openRecur, recurMenu, changeRecurWeeks, setRecurWeeks, setRecurRange, applyRecur, openCopy, applyCopy, modalHtml,
  openDatePop, pickDate, datePopMove, shutDatePop, showCredentials, openProfile, saveProfile, addDays
};
globalThis.__setApi = (fn) => { api = fn; };
globalThis.__setCatalog = (rows) => { CATALOG.length = 0; rows.forEach((row) => CATALOG.push(row)); };
`;
vm.runInContext(source, sandbox, { filename: "wourkout.js" });
const lib = sandbox.__lib;
const state = lib.state;

(async () => {

const calls = [];
let reply = async () => ({});
sandbox.__setApi(async (method, url, body) => {
  calls.push({ method, url, body });
  if (method === "GET") return [];
  return reply(method, url, body);
});

state.auth = { isAuthenticated: true, token: "t", user: { id: 1, role: "coach", name: "Coach", password_is_temporary: true } };
state.role = "coach";
state.view = "build";
state.gymContext = { athletes: [], calendars: [{ id: 11, name: "Fall block", athlete_ids: [], athlete_names: [] }] };
state.athleteId = "cal:11";
state.calendars = { "cal:11": {} };
state.calendarLoaded = { "cal:11": true };
state.calendarRanges = { "cal:11": [{ start: "2000-01-01", end: "2099-12-31" }] };
state.serverExercises = [
  { id: 1, name: "DB-Bench (Incline)", category: "Strength" },
  { id: 2, name: "Pull Up", category: "Strength" },
  { id: 3, name: "Élan Jump", category: "Strength" }
];
sandbox.__setCatalog(state.serverExercises.map((row) => ({ name: row.name, type: "lift" })));

// ---- Search reads only the letters and numbers ----
{
  assert.ok(lib.textMatches("DB-Bench (Incline)", "db bench"));
  assert.ok(lib.textMatches("DB-Bench (Incline)", "DBBENCH"));
  assert.ok(lib.textMatches("DB-Bench (Incline)", "bench (incline"));
  assert.ok(lib.textMatches("DB-Bench (Incline)", "incline db"), "words in any order");
  assert.ok(lib.textMatches("Pull Up", "pull-up"));
  assert.ok(lib.textMatches("Pull Up", "PULLUP"));
  assert.ok(lib.textMatches("Élan Jump", "elan"));
  assert.ok(lib.textMatches("Pull Up", "  "), "nothing typed matches everything");
  assert.ok(!lib.textMatches("Pull Up", "push"));
  assert.ok(!lib.textMatches("DB-Bench (Incline)", "bench press"));

  const D = "2027-03-01";
  state.searchDay = D;
  state.searchQ = "db bench";
  assert.ok(lib.searchPop(D).includes("DB-Bench (Incline)"));
  assert.ok(!lib.searchPop(D).includes("Pull Up"));
  state.searchQ = "PULL-UP";
  assert.ok(lib.searchPop(D).includes("Pull Up"));
  state.panelQ = "(incline) DB";
  assert.ok(lib.libraryPanelHtml().includes("DB-Bench (Incline)"));
  state.searchDay = null;
  state.searchQ = "";
}

// ---- Additional info is typed straight into the editor ----
{
  const D = "2027-03-01";
  const day = lib.ensureDay(D);
  day.items = [lib.item({ name: "Pull Up", note: "Slow on the way down" }), lib.item({ name: "Read this", type: "note", note: "Hello" })];
  const head = lib.editorHead(D, day.items[0], day);
  assert.ok(head.includes('class="info-box"'));
  assert.ok(head.includes("Slow on the way down"));
  assert.ok(!head.includes("Add Additional Info"));
  assert.ok(!lib.editorHead(D, day.items[1], day).includes("info-box"), "a note is already its text");
  lib.setField(D, day.items[0].id, "note", "Pause at the top");
  assert.equal(day.items[0].note, "Pause at the top");

  state.editor = { day: D, id: day.items[0].id };
  state.pendingFocus = "";
  const ev = { key: "i", ctrlKey: true, target: { tagName: "BODY" }, preventDefault() { ev.prevented = true; } };
  docListeners.keydown.forEach((fn) => fn(ev));
  assert.ok(ev.prevented);
  assert.equal(state.modal, null, "no dialog opens");
  assert.equal(state.pendingFocus, "info-" + day.items[0].id, "Ctrl+I puts the cursor in the box");
  state.pendingFocus = "";
  state.editor = null;
}

// ---- Recurring: "Repeat for [−] n [+] weeks", for one day or a run of days ----
{
  const mon = "2027-03-01";
  const names = (d) => lib.ensureDay(d).items.map((it) => it.name);
  lib.ensureDay(mon).items = [lib.item({ name: "Squat" })];
  lib.ensureDay("2027-03-02").items = [];
  lib.ensureDay("2027-03-03").items = [lib.item({ name: "Row" })];
  lib.ensureDay("2027-03-05").items = [lib.item({ name: "Lunge" })];
  lib.openRecur(mon, { stopPropagation() {} });
  let html = lib.recurMenu(mon);
  assert.ok(/Repeat for<\/span>[\s\S]*class="stepper"[\s\S]*data-focus="recur-weeks"[\s\S]*<span>weeks<\/span>/.test(html));
  assert.ok(html.includes('value="4"'));
  lib.changeRecurWeeks(1);
  assert.equal(state.recurPick, 5);
  lib.setRecurWeeks("99");
  assert.equal(state.recurPick, 8, "no more than 8 weeks");
  lib.setRecurWeeks("0");
  assert.equal(state.recurPick, 1);
  lib.setRecurWeeks("abc");
  assert.equal(state.recurPick, 1, "anything that is not a number changes nothing");
  lib.setRecurWeeks("1");
  assert.ok(lib.recurMenu(mon).includes("<span>week</span>"));
  lib.setRecurWeeks("2");

  // One day.
  await lib.applyRecur(mon);
  assert.equal(lib.ensureDay(mon).recurWeeks, 2);
  assert.deepEqual(names("2027-03-08"), ["Squat"]);
  assert.deepEqual(names("2027-03-15"), ["Squat"]);
  assert.deepEqual(names("2027-03-22"), []);
  assert.equal(state.recurMenu, null);

  // A run of days: Monday to Friday, each day with a workout repeats on its own weekday.
  lib.openRecur(mon, { stopPropagation() {} });
  lib.setRecurRange(true);
  assert.equal(state.recurEnd, "2027-03-07", "a run starts as the week from that day");
  lib.openDatePop("recur-end", state.recurEnd);
  html = lib.recurMenu(mon);
  assert.ok(html.includes("mini-cal"));
  assert.ok(html.includes("March 2027"));
  assert.ok(/disabled[^>]*aria-label="Mon, Mar 8, 2027/.test(html), "a run is at most a week");
  lib.pickDate("2027-03-05");
  assert.equal(state.recurEnd, "2027-03-05");
  assert.equal(state.datePop, null);
  assert.ok(lib.recurMenu(mon).includes("3 days with workouts"));
  lib.setRecurWeeks("3");
  await lib.applyRecur(mon);
  assert.deepEqual(["2027-03-01", "2027-03-03", "2027-03-05"].map((d) => lib.ensureDay(d).recurWeeks), [3, 3, 3]);
  assert.ok(!lib.ensureDay("2027-03-02").recurWeeks, "a day with nothing on it is left alone");
  assert.deepEqual(names("2027-03-22"), ["Squat"]);
  assert.deepEqual(names("2027-03-24"), ["Row"]);
  assert.deepEqual(names("2027-03-26"), ["Lunge"]);
  assert.deepEqual(names("2027-03-23"), []);
  assert.deepEqual(names("2027-03-29"), [], "three weeks, not four");

  // Stop the whole run.
  lib.openRecur(mon, { stopPropagation() {} });
  lib.setRecurRange(true);
  assert.ok(lib.recurMenu(mon).includes("Stop future copies"));
  await lib.applyRecur(mon, true);
  assert.deepEqual(names("2027-03-08"), []);
  assert.deepEqual(names("2027-03-24"), []);
  assert.ok(!lib.ensureDay("2027-03-03").recurWeeks);
  assert.deepEqual(names(mon), ["Squat"], "the days themselves stay");
}

// ---- Copy workouts: a mini calendar, clicked first day, last day, then the paste day ----
{
  const names = (d) => lib.ensureDay(d).items.map((it) => it.name);
  lib.ensureDay("2027-05-03").items = [lib.item({ name: "Squat" })];
  lib.ensureDay("2027-05-04").items = [lib.item({ name: "Row" })];
  lib.ensureDay("2027-05-05").items = [lib.item({ name: "Lunge" })];
  lib.openCopy("2027-05-03", "workout");
  let html = lib.modalHtml();
  assert.ok(html.includes("Copy workouts"));
  assert.ok(!html.includes('type="date"'), "no typed dates");
  assert.ok(html.includes("Mon, May 3, 2027"));
  assert.ok(!html.includes("mini-cal"));

  state.modal.sourceRange = true;
  lib.openDatePop("copy-from", state.modal.date);
  html = lib.modalHtml();
  assert.ok(html.includes("mini-cal"));
  assert.ok(html.includes("May 2027"));
  assert.ok(/class="mini-cal-day[^"]*has[^"]*"[^>]*aria-label="Tue, May 4, 2027, has a workout"/.test(html), "days with workouts are dotted");
  lib.datePopMove(1);
  assert.ok(lib.modalHtml().includes("June 2027"));
  lib.datePopMove(-1);

  lib.pickDate("2027-05-04");
  assert.equal(state.modal.date, "2027-05-04");
  assert.equal(state.datePop.key, "copy-from-end", "the next click is the last day");
  lib.pickDate("2027-05-03");
  assert.equal(state.modal.date, "2027-05-03", "an earlier day starts the run again");
  assert.equal(state.datePop.key, "copy-from-end");
  lib.pickDate("2027-05-05");
  assert.equal(state.modal.sourceEnd, "2027-05-05");
  assert.equal(state.datePop.key, "copy-to", "then the day to paste on");
  assert.ok(lib.modalHtml().includes("3 days"));
  lib.datePopMove(1);
  lib.pickDate("2027-06-07");
  assert.equal(state.modal.target, "2027-06-07");
  assert.equal(state.datePop, null);
  assert.ok(lib.modalHtml().includes("Through Wed, Jun 9, 2027"));
  lib.applyCopy();
  assert.deepEqual([names("2027-06-07"), names("2027-06-08"), names("2027-06-09")], [["Squat"], ["Row"], ["Lunge"]]);

  // One day, chosen in the dialog, pasted over a range of days.
  lib.openCopy("2027-05-03", "workout");
  lib.openDatePop("copy-from", state.modal.date);
  lib.pickDate("2027-05-05");
  assert.equal(state.modal.date, "2027-05-05");
  assert.equal(state.datePop, null);
  assert.ok(lib.modalHtml().includes("1 workout item on this day"));
  state.modal.range = true;
  lib.openDatePop("copy-to", state.modal.target);
  lib.pickDate("2027-07-05");
  assert.equal(state.datePop.key, "copy-to-end");
  lib.pickDate("2027-07-06");
  assert.equal(state.modal.rangeEnd, "2027-07-06");
  assert.equal(state.datePop, null);
  lib.applyCopy();
  assert.deepEqual([names("2027-07-05"), names("2027-07-06"), names("2027-07-07")], [["Lunge"], ["Lunge"], []]);

  // A click elsewhere in the dialog closes the calendar.
  lib.openCopy("2027-05-03", "workout");
  lib.openDatePop("copy-to", state.modal.target);
  assert.equal(lib.shutDatePop(), true);
  assert.equal(state.datePop, null);
  assert.equal(lib.shutDatePop(), false);
  state.modal = null;
}

// ---- A new account's sign-in details, and changing a password ----
{
  lib.showCredentials("Athlete added", "Invite emailed to ava@example.com.", "ava@example.com", "Join-ABCD2345");
  const html = lib.modalHtml();
  assert.ok(html.includes("Athlete added"));
  assert.ok(html.includes("ava@example.com"));
  assert.ok(html.includes("Join-ABCD2345"));
  assert.ok(html.includes("Copy sign-in details"));
  state.modal = null;

  // Profile: name, units and password in one dialog.
  Object.assign(state.auth.user, { email: "coach@example.com", load_unit: "kg", distance_unit: "m" });
  lib.openProfile();
  assert.equal(state.modal.type, "profile");
  let page = lib.modalHtml();
  assert.ok(page.includes('value="Coach"'));
  assert.ok(/value="coach@example.com" disabled/.test(page), "the email is shown, not edited");
  assert.ok(page.includes("Pounds (lbs)") && page.includes("Yards"));
  assert.ok(page.includes('type="password"'));
  assert.ok(page.includes("temporary password"));
  assert.ok(page.includes("Notification settings"));

  // Name and units alone: the password is left as it is.
  calls.length = 0;
  reply = async (method, url, body) => (url === "/api/auth/me" ? Object.assign({ id: 1 }, body) : {});
  Object.assign(state.modal, { name: "  Coach Kay ", loadUnit: "lbs", distanceUnit: "yd" });
  await lib.saveProfile();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [{ method: "PUT", url: "/api/auth/me", body: { name: "Coach Kay", load_unit: "lbs", distance_unit: "yd" } }]);
  assert.equal(state.modal, null);
  assert.deepEqual([state.auth.user.name, state.auth.user.load_unit, state.auth.user.distance_unit], ["Coach Kay", "lbs", "yd"]);
  assert.equal(state.auth.user.password_is_temporary, true);

  lib.openProfile();
  calls.length = 0;
  state.modal.name = " ";
  await lib.saveProfile();
  assert.equal(calls.length, 0, "a name is required");
  Object.assign(state.modal, { name: "Coach Kay", current: "Join-ABCD2345", next: "new-pass-1", again: "different" });
  await lib.saveProfile();
  assert.equal(calls.length, 0, "the two new passwords must match");
  state.modal.again = "new-pass-1";
  await lib.saveProfile();
  assert.deepEqual(JSON.parse(JSON.stringify(calls[1])), { method: "POST", url: "/api/auth/change-password", body: { current_password: "Join-ABCD2345", new_password: "new-pass-1" } });
  assert.equal(state.modal, null);
  assert.equal(state.auth.user.password_is_temporary, false);

  // A wrong current password keeps the dialog open with what was typed.
  lib.openProfile();
  reply = async (method, url, body) => { if (url === "/api/auth/change-password") throw new Error("The current password is not right."); return Object.assign({ id: 1 }, body); };
  Object.assign(state.modal, { current: "nope", next: "new-pass-2", again: "new-pass-2" });
  await lib.saveProfile();
  assert.equal(state.modal.type, "profile");
  assert.equal(state.modal.saving, false);
  assert.equal(state.toast, "The current password is not right.");
  state.modal = null;
}

console.log("round 12 (smaller things) UI checks passed");
})().catch((err) => { console.error(err); process.exit(1); });
