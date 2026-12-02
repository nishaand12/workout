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
// Keep the page's document listeners so the keyboard shortcuts can be pressed.
const docListeners = {};
sandbox.document.addEventListener = (type, fn) => { (docListeners[type] = docListeners[type] || []).push(fn); };
vm.createContext(sandbox);

const source = fs.readFileSync("app/static/js/build-order.js", "utf8") + "\n" + fs.readFileSync("app/static/js/wourkout.js", "utf8") + `
globalThis.__lib = {
  state, item, ensureDay, findItem, setRow, setSetsCount, changeSets, weekNoteHtml, setWeekNote, weekBox, weekNoteOpen,
  phaseFormHtml, leftRail, buildPanelHtml, BUILD_PANELS, entryItem, entryExtrasHtml, historySetText, exerciseHistoryHtml,
  noteCardHtml, threadHtml, noteForm, feedCard, feedTabs, journalPanelHtml, bellHtml, bellPopHtml, notificationSettingsHtml,
  notifFlagControl, setNotifFlag, setNotifPref, toggleNotifScope, modalHtml, saveExerciseNote, sendThreadReply, athleteJournalView,
  saveJournalEntry, placeEditorPop, syncFromGymContext
};
globalThis.__setApi = (fn) => { api = fn; };
`;
vm.runInContext(source, sandbox, { filename: "wourkout.js" });
const lib = sandbox.__lib;
const state = lib.state;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

(async () => {

let calls = [];
let answers = {};
sandbox.__setApi(async (method, url, body) => {
  calls.push({ method, url, body });
  const key = method + " " + url.split("?")[0];
  if (key in answers) return typeof answers[key] === "function" ? answers[key](body, url) : answers[key];
  if (method === "GET") return [];
  return {};
});

state.auth = { isAuthenticated: true, token: "", user: { id: 1, role: "coach", name: "Coach" } };
state.role = "coach";
state.view = "build";
state.gymContext = {
  athletes: [{ id: 7, name: "Ava Solo", email: "ava@example.com", calendar_id: 11 }],
  calendars: [{ id: 11, name: "Fall block", athlete_ids: [7], athlete_names: ["Ava Solo"] }],
  teams: [{ id: 3, name: "Varsity" }]
};
state.athleteId = "cal:11";
state.calendars = { "cal:11": {} };
state.calendarLoaded = { "cal:11": true };
state.calendarRanges = { "cal:11": [{ start: "2000-01-01", end: "2099-12-31" }] };
state.serverExercises = [{ id: 2, name: "Squat", category: "Strength" }, { id: 9, name: "Readiness", category: "Questionnaire" }];
const D = "2026-11-04";
const WEEK = "2026-11-01";

// The set count is a box you can type in, as well as − and +. It stays between 1 and 10.
{
  const day = lib.ensureDay(D);
  day.items = [lib.item({ name: "Squat", type: "lift", sets: 3, reps: ["5", "5", "5"] })];
  const it = day.items[0];
  const row = lib.setRow(D, it, "Sets");
  assert.ok(row.includes('class="sets-num"') && row.includes('value="3"'), "the count is an input");
  assert.ok(row.includes("setSetsCount('" + D + "','" + it.id + "', this.value)"));
  assert.ok(!row.includes("<b>3</b>"));
  lib.setSetsCount(D, it.id, "6");
  assert.equal(it.sets, 6);
  assert.equal(it.reps.length, 6);
  lib.setSetsCount(D, it.id, "40");
  assert.equal(it.sets, 10, "no more than 10");
  lib.setSetsCount(D, it.id, "0");
  assert.equal(it.sets, 1, "no fewer than 1");
  lib.setSetsCount(D, it.id, "abc");
  assert.equal(it.sets, 1, "not a number: left as it was");
  lib.changeSets(D, it.id, 1);
  assert.equal(it.sets, 2, "the buttons still work");
}

// A press that began inside the edit box never closes it, wherever the click is reported.
{
  const day = lib.ensureDay(D);
  const it = day.items[0];
  state.editor = { day: D, id: it.id, baseline: JSON.parse(JSON.stringify(it)) };
  state.view = "build";
  const inside = { closest: (sel) => (sel.includes(".build-editor") ? {} : null) };
  const outside = { closest: () => null };
  docListeners.mousedown.forEach((fn) => fn({ target: inside }));
  docListeners.click.forEach((fn) => fn({ target: outside }));
  assert.ok(state.editor, "press in the box, click reported behind it: still open");
  docListeners.mousedown.forEach((fn) => fn({ target: outside }));
  docListeners.click.forEach((fn) => fn({ target: outside }));
  assert.equal(state.editor, null, "a press outside closes it");
}

// A week has goals, schedule, and notes, side by side, with the phase's text above each.
{
  state.weekNotes = { "cal:11": {} };
  state.weekExtra = { "cal:11": {} };
  state.weekNotesFolded = {};
  state.phases = { "cal:11": [{ id: 5, name: "Strength", color: "#2f6fed", start_date: WEEK, end_date: "2026-11-28", goals: "Add 10 kg", schedule: "", notes: "Watch <knees>" }] };
  lib.setWeekNote(WEEK, "Hit depth", "goals");
  lib.setWeekNote(WEEK, "Mon / Wed", "schedule");
  lib.setWeekNote(WEEK, "Deload");
  assert.equal(lib.weekBox(WEEK, "goals"), "Hit depth");
  assert.equal(lib.weekBox(WEEK, "notes"), "Deload");
  const html = lib.weekNoteHtml(WEEK);
  assert.ok(html.includes('class="week-boxes"'));
  const order = ["Goals", "Schedule", "Notes"].map((label) => html.indexOf('<div class="week-box-h">' + label + "</div>"));
  assert.ok(order[0] >= 0 && order[0] < order[1] && order[1] < order[2], "three columns in order");
  assert.ok(html.includes("Hit depth") && html.includes("Mon / Wed") && html.includes("Deload"));
  assert.ok(html.includes("Add 10 kg") && html.includes("Watch &lt;knees&gt;"), "the phase's boxes show, escaped");
  assert.equal(html.split('class="phase-note"').length - 1, 2, "an empty phase box shows nothing");
  await new Promise((resolve) => setTimeout(resolve, 700));
  const saved = calls.filter((c) => c.method === "PUT" && c.url === "/api/calendar/week-notes").pop();
  assert.deepEqual([saved.body.goals, saved.body.schedule, saved.body.body, saved.body.calendar_id], ["Hit depth", "Mon / Wed", "Deload", 11]);
  // The phase form has the same three boxes.
  state.phaseDraft = { id: null, name: "", goals: "", schedule: "", notes: "", color: "#2f6fed", start: WEEK, end: "2026-11-07" };
  const form = lib.phaseFormHtml();
  ["phase-goals", "phase-schedule", "phase-notes"].forEach((key) => assert.ok(form.includes('data-focus="' + key + '"'), key));
  state.phaseDraft = null;
}

// The rail: a trophy for maxes, and the journal under the programming builder.
{
  const keys = lib.BUILD_PANELS.map((p) => p[0]);
  assert.equal(keys[keys.length - 1], "journal");
  assert.equal(keys.indexOf("journal"), keys.indexOf("phases") + 1);
  const rail = lib.leftRail();
  assert.ok(rail.includes('title="Maxes / PRs"') && rail.includes('title="Journal"'));
  assert.ok(!rail.includes("★"));
  state.buildPanel = "journal";
  state.panelNotes = { key: "cal:11", loading: false, items: [
    { id: "e1", kind: "exercise", user_name: "Ava Solo", date: "2026-11-03", exercise_name: "Squat", workout_title: "Legs", body: "Grip <slipped>", messages: [] },
    { id: "s4", kind: "workout", session_id: 4, user_name: "Ava Solo", date: "2026-11-03", workout_title: "Legs", body: "Heavy", messages: [{ id: 1, author_name: "Ava Solo", from_athlete: true, mine: false, body: "Heavy", at: "2026-11-03T15:00:00Z" }] }
  ] };
  const panel = lib.journalPanelHtml();
  assert.ok(panel.includes("Grip &lt;slipped&gt;") && panel.includes("Exercise note"));
  assert.ok(panel.includes("sendThreadReply(event, 4)"), "the coach can reply from the panel");
  state.buildPanel = null;
}

// Logging an exercise: a note for next time and a History button under the sets.
{
  state.role = "athlete";
  state.serverUserId = 1;
  state.openSession = { id: 77, set_logs: [], exercise_notes: [{ workout_exercise_id: 3, body: "Try 60 <next>" }] };
  const lift = { id: "wx3", weId: 3, exerciseId: 2, name: "Squat", type: "lift", sets: 1, reps: ["5"], loads: [""], props: [] };
  const extras = lib.entryExtrasHtml(lift);
  assert.ok(extras.includes("openExerciseHistory(2)") && extras.includes("History"));
  assert.ok(extras.includes("saveExerciseNote(3, this.value)") && extras.includes("Try 60 &lt;next&gt;"));
  assert.ok(extras.includes("Your coach can read it."));
  assert.equal(lib.entryExtrasHtml({ id: "q", weId: 4, exerciseId: 9, name: "Readiness", type: "questionnaire" }), "");
  assert.ok(!lib.entryExtrasHtml(Object.assign({}, lift, { weId: 0 })).includes("textarea"), "no session row, no note box");

  answers["PUT /api/sessions/77/exercise-notes"] = (body) => ({ workout_exercise_id: body.workout_exercise_id, body: body.body });
  calls = [];
  await lib.saveExerciseNote(3, "  Felt strong  ");
  assert.deepEqual(calls[0].body, { workout_exercise_id: 3, body: "Felt strong" });
  assert.deepEqual(JSON.parse(JSON.stringify(state.openSession.exercise_notes)), [{ workout_exercise_id: 3, body: "Felt strong" }]);
  calls = [];
  await lib.saveExerciseNote(3, "Felt strong");
  assert.equal(calls.length, 0, "unchanged text is not sent again");

  assert.equal(lib.historySetText({ weight: 100, reps: 5, entered: {} }, "kg"), "100 kg × 5");
  assert.equal(lib.historySetText({ weight: 0, reps: 12, entered: {} }, "kg"), "12 reps");
  assert.equal(lib.historySetText({ weight: 0, reps: 0, entered: { time: "30" } }, "kg"), "30s");
  assert.equal(lib.historySetText({ weight: 0, reps: 0, entered: {}, completed: true }, "kg"), "Done");
  const modal = lib.exerciseHistoryHtml({ loading: false, error: "", data: { exercise_name: "Squat", load_unit: "lbs", user_name: "Ava", entries: [
    { date: "2026-11-02", workout_title: "Legs", sets: [{ set_number: 1, weight: 225, reps: 5, entered: {} }], note: "Knee <ok>" },
    { date: "2026-10-26", workout_title: "Legs", sets: [], note: "" }
  ] } });
  assert.ok(modal.includes("225 lbs × 5") && modal.includes("Knee &lt;ok&gt;") && modal.includes("No sets logged."));
  assert.ok(lib.exerciseHistoryHtml({ loading: false, data: { entries: [] } }).includes("Nothing logged for this exercise yet"));
}

// The note to the coach is a thread; the journal shows it, and says the coach reads it.
{
  const item = { id: "s77", kind: "workout", session_id: 77, workout_id: 500, user_name: "Ava Solo", date: "2026-11-03", workout_title: "Legs", body: "Heavy", messages: [
    { id: 1, author_name: "Ava Solo", from_athlete: true, mine: true, body: "Heavy", at: "2026-11-03T15:00:00Z" },
    { id: 2, author_name: "Coach Lee", from_athlete: false, mine: false, body: "Drop <5>", at: "2026-11-03T16:00:00Z" }
  ] };
  state.myNotes = { items: [item], at: Date.now(), loaded: true, loading: false };
  const form = lib.noteForm(500);
  assert.ok(form.includes("Messages with your coach") && form.includes("Drop &lt;5&gt;") && form.includes("Coach Lee"));
  assert.ok(lib.noteForm(999).includes("Note to your coach"));
  const page = lib.athleteJournalView();
  assert.ok(page.includes("Your coach can read everything here."));
  assert.ok(!page.includes("does not see"));
  assert.ok(page.includes("sendThreadReply(event, 77)"));
  const old = lib.noteCardHtml({ id: "j1", kind: "journal", title: "Old", body: "x", shared: false, date: "2026-10-01", messages: [] }, true);
  assert.ok(old.includes("Private"), "an entry the coach cannot read is marked private");

  // A reply lands in the thread on screen.
  state.replyDrafts = { 77: " On it " };
  answers["POST /api/sessions/77/messages"] = (body) => ({ session_id: 77, messages: item.messages.concat([{ id: 3, author_name: "Ava Solo", from_athlete: true, mine: true, body: body.body, at: "2026-11-03T17:00:00Z" }]) });
  calls = [];
  await lib.sendThreadReply(null, 77);
  assert.deepEqual(calls[0].body, { body: "On it" });
  assert.equal(state.myNotes.items[0].messages.length, 3);
  assert.equal(state.replyDrafts[77], undefined);

  // An athlete's new entry is shared with their coach; a coach's own journal is not.
  calls = [];
  answers["POST /api/gym/items"] = (body) => ({ id: 8, kind: "journal", body: body.body });
  state.modal = { type: "journal", title: "Sleep", body: "Five hours" };
  await lib.saveJournalEntry();
  assert.equal(calls[0].body.body.shared, true);
  state.role = "coach";
  calls = [];
  state.modal = { type: "journal", title: "Plan", body: "Private" };
  await lib.saveJournalEntry();
  assert.ok(!("shared" in calls[0].body.body));
  state.modal = null;
}

// The coach's activity: a session's note is a thread to reply in, with exercise notes beside it.
{
  state.role = "coach";
  assert.ok(lib.feedTabs().includes("Athlete notes"));
  state.coachNotes = { at: Date.now(), loaded: true, loading: false, items: [
    { id: "s90", kind: "workout", session_id: 90, user_name: "Ava Solo", messages: [{ id: 1, author_name: "Ava Solo", from_athlete: true, mine: false, body: "Sore knee", at: "2026-11-03T15:00:00Z" }] },
    { id: "e5", kind: "exercise", session_id: 90, exercise_name: "Squat", body: "Wider stance" }
  ] };
  const card = lib.feedCard(["Ava Solo", "Legs", "2026-11-03", "Sore knee", { id: 90, athlete_note: "Sore knee" }], 0);
  assert.ok(card.includes("Sore knee") && card.includes("sendThreadReply(event, 90)") && card.includes("Wider stance"));
  assert.ok(!card.includes("Add a comment"));
  // Before the notes have loaded the note still shows, with a reply box.
  state.coachNotes.items = [];
  const bare = lib.feedCard(["Ava Solo", "Legs", "2026-11-03", "Sore knee", { id: 91, athlete_note: "Sore knee" }], 0);
  assert.ok(bare.includes("Sore knee") && bare.includes("sendThreadReply(event, 91)"));
}

// The bell, and a coach's notification settings.
{
  state.notif = { unread: 3, open: true, loaded: true, items: [
    { id: 1, kind: "pr", title: "Ava hit a PR on Squat", body: "100 kg, up from 95 kg.", at: "2026-11-03T15:00:00Z", read: false, flagged: false },
    { id: 2, kind: "questionnaire", title: "Ava flagged an answer", body: "Sleep? 2", at: "2026-11-03T15:00:00Z", read: true, flagged: true }
  ] };
  const bell = lib.bellHtml();
  assert.ok(bell.includes('class="nav-bell has"') && bell.includes(">3</span>"));
  assert.ok(bell.includes("openNotification(1)") && bell.includes("bell-item unread") && bell.includes("flagged"));
  assert.ok(bell.includes("openNotificationSettings()"), "a coach has settings");
  state.role = "athlete";
  assert.ok(!lib.bellHtml().includes("openNotificationSettings()"), "an athlete does not");
  state.role = "coach";
  state.notif = { unread: 0, open: false, loaded: true, items: [] };
  assert.ok(lib.bellHtml().includes("hidden"));

  lib.syncFromGymContext();
  state.questionBank = [{ id: 21, text: "Sleep?", answer_type: "scale" }, { id: 22, text: "Pain?", answer_type: "yes_no" }, { id: 23, text: "Anything else?", answer_type: "text" }];
  const scope = { scope: "all", athlete_ids: [], group_ids: [] };
  state.modal = { type: "notif-settings", loading: false, emailReady: false, email: "", prefs: {
    note: Object.assign({ on: true, email: true }, scope),
    questionnaire: Object.assign({ on: true, email: false, which: "all", questionnaire_ids: [] }, scope),
    pr: Object.assign({ on: false, email: false }, scope),
    flags: {}
  } };
  let html = lib.modalHtml();
  assert.ok(html.includes("Email is not set up on the server yet"));
  assert.ok(html.includes("Notes and messages") && html.includes("Questionnaires") && html.includes("PRs"));
  assert.ok(html.includes("Only red-flagged answers") && html.includes("Sleep?") && html.includes("Flag a Yes") && html.includes("Flag any answer"));
  lib.setNotifPref("note", "scope", "some");
  assert.ok(lib.modalHtml().includes("you will not be told about anyone"));
  lib.toggleNotifScope("note", "group_ids", 3, true);
  lib.toggleNotifScope("note", "athlete_ids", 7, true);
  assert.deepEqual(JSON.parse(JSON.stringify(state.modal.prefs.note)), { on: true, email: true, scope: "some", athlete_ids: [7], group_ids: [3] });
  html = lib.modalHtml();
  assert.ok(html.includes("Varsity") && html.includes("Ava Solo") && !html.includes("you will not be told about anyone"));
  lib.setNotifFlag(21, "lte", "3");
  lib.setNotifFlag(22, "eq", "Yes");
  assert.deepEqual(JSON.parse(JSON.stringify(state.modal.prefs.flags)), { 21: { op: "lte", value: "3" }, 22: { op: "eq", value: "Yes" } });
  lib.setNotifFlag(22, "", "");
  assert.ok(!(22 in state.modal.prefs.flags));
  state.modal = null;
}

console.log("round 11 ui tests passed");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
