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
  state, item, ensureDay, findItem, setRow, setSetsCount, changeSets, weekNoteHtml, setWeekNote, weekNote, weekNoteOpen,
  phaseFormHtml, leftRail, buildPanelHtml, BUILD_PANELS, entryItem, entryExtrasHtml, historySetText, exerciseHistoryHtml,
  setPhaseBox, bulletEdit, videoMark, openExerciseJournal, saveExerciseJournal, openExerciseFeedback, sendExerciseFeedback,
  openQuestionnaireEditor, openQuestionEditor, saveQuestion, saveQuestionnaire, setIsComplete, requiredEntryFields, logCell, item2: item,
  noteCardHtml, threadHtml, noteForm, feedCard, feedTabs, journalPanelHtml, bellHtml, bellPopHtml, notificationSettingsHtml,
  notifFlagControl, setNotifFlag, setNotifPref, toggleNotifScope, modalHtml, saveExerciseNote, sendThreadReply, athleteJournalView,
  saveJournalEntry, placeEditorPop, syncFromGymContext, render, openEditor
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

// A phase has goals, schedule, and notes, in three columns above the week's own notes, which
// are one box the full width. The phase's boxes are typed in right there.
{
  state.weekNotes = { "cal:11": {} };
  state.weekNotesFolded = {};
  state.phases = { "cal:11": [{ id: 5, name: "Strength", color: "#2f6fed", start_date: WEEK, end_date: "2026-11-28", goals: "Add 10 kg", schedule: "", notes: "Watch <knees>" }] };
  lib.setWeekNote(WEEK, "Deload");
  assert.equal(lib.weekNote(WEEK), "Deload");
  const html = lib.weekNoteHtml(WEEK);
  assert.ok(!html.includes('class="week-boxes"'), "the week no longer has three boxes of its own");
  const cols = html.slice(html.indexOf('class="phase-cols"'), html.indexOf('class="week-own"'));
  const order = ["Goals", "Schedule", "Notes"].map((label) => cols.indexOf('<span class="week-box-h">' + label + "</span>"));
  assert.ok(order[0] >= 0 && order[0] < order[1] && order[1] < order[2], "the phase's three columns, in order");
  assert.equal(cols.split("<textarea").length - 1, 3, "every column is a box, empty or not, so the three line up");
  assert.ok(cols.includes("data-fit-group") || html.includes('class="phase-cols" data-fit-group'), "the three are kept the same height");
  assert.ok(cols.includes("Add 10 kg") && cols.includes("Watch &lt;knees&gt;"), "the phase's text, escaped");
  assert.ok(cols.includes("setPhaseBox(5, 'goals', this.value)") && cols.includes('onkeydown="noteKey(event)"'));
  const own = html.slice(html.indexOf('class="week-own"'));
  assert.equal(own.split("<textarea").length - 1, 1, "one box for the week");
  assert.ok(own.includes('data-focus="week-note-' + WEEK + '"') && own.includes("Deload") && own.includes("data-fit"));
  assert.ok(html.indexOf('class="phase-cols"') < html.indexOf('class="week-own"'), "the week's notes start below the phase's");
  await new Promise((resolve) => setTimeout(resolve, 700));
  const saved = calls.filter((c) => c.method === "PUT" && c.url === "/api/calendar/week-notes").pop();
  assert.deepEqual(JSON.parse(JSON.stringify(saved.body)), { week_start: WEEK, body: "Deload", calendar_id: 11 });

  // Typing in a phase's box saves the phase.
  calls = [];
  lib.setPhaseBox(5, "schedule", "Mon / Wed / Fri");
  assert.equal(state.phases["cal:11"][0].schedule, "Mon / Wed / Fri");
  await new Promise((resolve) => setTimeout(resolve, 700));
  const phaseSave = calls.filter((c) => c.method === "PUT" && c.url === "/api/calendar/phases/5").pop();
  assert.deepEqual([phaseSave.body.name, phaseSave.body.goals, phaseSave.body.schedule, phaseSave.body.notes, phaseSave.body.start_date, phaseSave.body.calendar_id],
    ["Strength", "Add 10 kg", "Mon / Wed / Fri", "Watch <knees>", WEEK, 11]);

  // The phase form has the same three boxes.
  state.phaseDraft = { id: null, name: "", goals: "", schedule: "", notes: "", color: "#2f6fed", start: WEEK, end: "2026-11-07" };
  const form = lib.phaseFormHtml();
  ["phase-goals", "phase-schedule", "phase-notes"].forEach((key) => assert.ok(form.includes('data-focus="' + key + '"'), key));
  assert.ok(form.includes("data-fit-group") && form.includes('onkeydown="noteKey(event)"'));
  state.phaseDraft = null;
}

// Bullets in the notes boxes: "- " starts one, Enter carries on, Tab indents, Shift+Tab comes back.
{
  const type = (value, key, shift) => lib.bulletEdit(value, value.length, value.length, key, !!shift);
  assert.deepEqual(JSON.parse(JSON.stringify(type("-", " "))), { value: "• ", start: 2, end: 2 });
  assert.equal(type("Squat -", " "), null, "a dash in the middle of a line is just a dash");
  assert.equal(type("• Depth", "Enter").value, "• Depth\n• ");
  assert.equal(type("• Depth\n• ", "Enter").value, "• Depth\n", "Enter on an empty bullet leaves the list");
  assert.equal(type("• Depth", "Tab").value, "    ◦ Depth");
  assert.equal(type("    ◦ Depth", "Tab").value, "        ▪ Depth");
  assert.equal(type("        ▪ Depth", "Tab").value, "        ▪ Depth", "three levels at most");
  assert.equal(type("    ◦ Depth", "Tab", true).value, "• Depth");
  assert.equal(type("• Depth", "Tab", true), null, "Shift+Tab at the edge leaves the box");
  assert.equal(type("Plain text", "Tab"), null, "Tab on a plain line moves on as usual");
  assert.equal(type("Plain text", "Enter"), null);
  assert.equal(type("    ◦ ", "Enter").value, "• ", "Enter on an empty indented bullet steps back a level");
  // Tab over a selection indents each bullet in it.
  const both = lib.bulletEdit("• One\n• Two", 0, 11, "Tab", false);
  assert.equal(both.value, "    ◦ One\n    ◦ Two");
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
  assert.ok(panel.includes("Grip &lt;slipped&gt;") && panel.includes("Exercise journal"));
  assert.ok(panel.includes("sendThreadReply(event, 4, 0)"), "the coach can reply from the panel");
  state.buildPanel = null;
}

// Logging an exercise: three buttons under the sets, and no text box. Journal is the athlete's
// own notes; Feedback is a thread with the coach.
{
  state.role = "athlete";
  state.serverUserId = 1;
  state.openSession = { id: 77, set_logs: [], exercise_notes: [{ workout_exercise_id: 3, body: "Try 60 <next>" }], exercise_threads: [{ workout_exercise_id: 3, count: 2 }] };
  const lift = { id: "wx3", weId: 3, exerciseId: 2, name: "Squat", type: "lift", sets: 1, reps: ["5"], loads: [""], props: [] };
  const extras = lib.entryExtrasHtml(lift);
  assert.ok(extras.includes("openExerciseHistory(2)") && extras.includes("History"));
  assert.ok(!extras.includes("<textarea"), "buttons, not a text box");
  assert.ok(extras.includes("openExerciseJournal(3, this.dataset.name)") && extras.includes("ex-dot"), "the journal button shows there is a note");
  assert.ok(extras.includes("openExerciseFeedback(3, this.dataset.name)") && extras.includes('class="ex-count"') && extras.includes(">2</i>"));
  assert.equal(lib.entryExtrasHtml({ id: "q", weId: 4, exerciseId: 9, name: "Readiness", type: "questionnaire" }), "");
  const bare = lib.entryExtrasHtml(Object.assign({}, lift, { weId: 0 }));
  assert.ok(bare.includes("History") && !bare.includes("Journal") && !bare.includes("Feedback"), "no session row: history only");

  // The journal pop-up holds the note, and saving it writes the exercise note.
  lib.openExerciseJournal(3, "Squat");
  assert.equal(state.modal.type, "ex-journal");
  let pop = lib.modalHtml();
  assert.ok(pop.includes("Journal · Squat") && pop.includes("Try 60 &lt;next&gt;") && pop.includes("Your coach can read them, but is not notified."));
  answers["PUT /api/sessions/77/exercise-notes"] = (body) => ({ workout_exercise_id: body.workout_exercise_id, body: body.body });
  state.modal.text = "Chalk next time";
  calls = [];
  await lib.saveExerciseJournal();
  assert.deepEqual(calls[0].body, { workout_exercise_id: 3, body: "Chalk next time" });
  assert.equal(state.modal, null);

  // The feedback pop-up loads the exercise's thread and sends into it.
  answers["GET /api/sessions/77/messages"] = () => ({ session_id: 77, workout_exercise_id: 3, messages: [{ id: 1, author_name: "Ava Solo", from_athlete: true, mine: true, body: "Wider <stance>?", at: "2026-11-03T15:00:00Z" }] });
  calls = [];
  await lib.openExerciseFeedback(3, "Squat");
  assert.equal(calls[0].url, "/api/sessions/77/messages?workout_exercise_id=3");
  pop = lib.modalHtml();
  assert.ok(pop.includes("Feedback · Squat") && pop.includes("Wider &lt;stance&gt;?") && pop.includes("They are notified and can reply here."));
  answers["POST /api/sessions/77/messages"] = (body) => ({ session_id: 77, workout_exercise_id: 3, messages: [{ id: 1, from_athlete: true, mine: true, body: "Wider <stance>?", at: "" }, { id: 2, from_athlete: true, mine: true, body: body.body, at: "" }, { id: 3, from_athlete: true, mine: true, body: "x", at: "" }] });
  state.modal.draft = "  Or narrower?  ";
  calls = [];
  await lib.sendExerciseFeedback(null);
  assert.deepEqual(calls[0].body, { body: "Or narrower?", workout_exercise_id: 3 });
  assert.equal(state.modal.draft, "");
  assert.deepEqual(JSON.parse(JSON.stringify(state.openSession.exercise_threads)), [{ workout_exercise_id: 3, count: 3 }]);
  state.modal = null;
  delete answers["POST /api/sessions/77/messages"];
  delete answers["GET /api/sessions/77/messages"];
  state.openSession.exercise_notes = [{ workout_exercise_id: 3, body: "Try 60 <next>" }];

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
  assert.ok(page.includes("sendThreadReply(event, 77, 0)"));
  const old = lib.noteCardHtml({ id: "j1", kind: "journal", title: "Old", body: "x", shared: false, date: "2026-10-01", messages: [] }, true);
  assert.ok(old.includes("Private"), "an entry the coach cannot read is marked private");

  // A reply lands in the thread on screen.
  state.replyDrafts = { "77": " On it " };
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
  assert.ok(card.includes("Sore knee") && card.includes("sendThreadReply(event, 90, 0)") && card.includes("Wider stance"));
  // Feedback on one exercise is its own thread on the card, with its own reply box.
  state.coachNotes.items.push({ id: "f90-12", kind: "feedback", session_id: 90, workout_exercise_id: 12, user_name: "Ava Solo", exercise_name: "Bench", messages: [{ id: 2, author_name: "Ava Solo", from_athlete: true, mine: false, body: "Elbow twinge", at: "2026-11-03T15:00:00Z" }] });
  const withFeedback = lib.feedCard(["Ava Solo", "Legs", "2026-11-03", "Sore knee", { id: 90, athlete_note: "Sore knee" }], 0);
  assert.ok(withFeedback.includes("Bench · Feedback") && withFeedback.includes("Elbow twinge") && withFeedback.includes("sendThreadReply(event, 90, 12)"));
  state.replyDrafts = { "90:12": "Ice it" };
  answers["POST /api/sessions/90/messages"] = (body) => ({ session_id: 90, workout_exercise_id: 12, messages: [{ id: 2, from_athlete: true, mine: false, body: "Elbow twinge", at: "" }, { id: 3, from_athlete: false, mine: true, body: body.body, at: "" }] });
  calls = [];
  await lib.sendThreadReply(null, 90, 12);
  assert.deepEqual(calls[0].body, { body: "Ice it", workout_exercise_id: 12 });
  assert.equal(state.coachNotes.items.find((i) => i.id === "f90-12").messages.length, 2);
  assert.equal(state.coachNotes.items.find((i) => i.id === "s90").messages.length, 1, "the workout's own thread is untouched");
  const noteCard = lib.noteCardHtml(state.coachNotes.items.find((i) => i.id === "f90-12"), false);
  assert.ok(noteCard.includes("Feedback") && noteCard.includes("Bench") && noteCard.includes("Ice it"));
  assert.ok(!card.includes("Add a comment"));
  // Before the notes have loaded the note still shows, with a reply box.
  state.coachNotes.items = [];
  const bare = lib.feedCard(["Ava Solo", "Legs", "2026-11-03", "Sore knee", { id: 91, athlete_note: "Sore knee" }], 0);
  assert.ok(bare.includes("Sore knee") && bare.includes("sendThreadReply(event, 91, 0)"));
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
  assert.ok(lib.bellHtml().includes("openNotificationSettings()"), "and so does an athlete");
  state.role = "coach";
  state.notif = { unread: 0, open: false, loaded: true, items: [] };
  assert.ok(lib.bellHtml().includes("hidden"));

  lib.syncFromGymContext();
  state.questionBank = [{ id: 21, text: "Sleep?", answer_type: "scale" }, { id: 22, text: "Pain?", answer_type: "yes_no" }, { id: 23, text: "Anything else?", answer_type: "text" }];
  const scope = { scope: "all", athlete_ids: [], group_ids: [] };
  const prefs = () => ({
    note: Object.assign({ on: true, email: true }, scope),
    questionnaire: Object.assign({ on: true, email: true, which: "all", questionnaire_ids: [], modes: {} }, scope),
    pr: Object.assign({ on: true, email: true, reps: false }, scope),
    flags: { 21: { op: "lte", value: "3" } },
    reply: { email: true }
  });
  state.modal = { type: "notif-settings", loading: false, emailReady: false, email: "", prefs: prefs() };
  let html = lib.modalHtml();
  assert.ok(html.includes("Email is not set up on the server yet"));
  assert.ok(html.includes("Feedback and messages") && html.includes("Questionnaires") && html.includes("PRs"));
  assert.ok(html.includes("Only red-flagged answers") && html.includes("are set where you edit them"));
  assert.ok(!html.includes("Flag a Yes"), "red flags moved to the question and questionnaire editors");
  assert.ok(html.includes("Heaviest weight only") && html.includes("Heaviest weight, and rep maxes"));
  lib.setNotifPref("pr", "reps", true);
  assert.equal(state.modal.prefs.pr.reps, true);
  lib.setNotifPref("note", "scope", "some");
  assert.ok(lib.modalHtml().includes("you will not be told about anyone"));
  lib.toggleNotifScope("note", "group_ids", 3, true);
  lib.toggleNotifScope("note", "athlete_ids", 7, true);
  assert.deepEqual(JSON.parse(JSON.stringify(state.modal.prefs.note)), { on: true, email: true, scope: "some", athlete_ids: [7], group_ids: [3] });
  html = lib.modalHtml();
  assert.ok(html.includes("Varsity") && html.includes("Ava Solo") && !html.includes("you will not be told about anyone"));
  // As an athlete the one choice is whether a coach's reply is emailed too.
  state.role = "athlete";
  html = lib.modalHtml();
  assert.ok(html.includes("Replies from your coach") && html.includes("Also email me") && !html.includes("Questionnaires"));
  state.role = "coach";
  state.modal = null;

  // Red flags and a questionnaire's own choice are set where the questions are edited.
  state.notifPrefs = prefs();
  state.notifPrefs.questionnaire.modes = { 9: "flagged" };
  state.serverExercises = [{ id: 2, name: "Squat", category: "Strength" }, { id: 9, name: "Readiness", category: "Questionnaire", questions: [{ id: 21, text: "Sleep?", answer_type: "scale" }, { id: 22, text: "Pain?", answer_type: "yes_no" }] }];
  lib.openQuestionnaireEditor(9);
  await settle();
  html = lib.modalHtml();
  assert.ok(html.includes("Notify me") && html.includes('<option value="flagged" selected>Only red-flagged answers</option>'));
  assert.ok(html.includes("My general setting (every response)") && html.includes(">Never</option>"));
  assert.ok(html.includes('<option value="lte" selected>Flag at or below</option>'), "the sleep question shows its red flag");
  assert.ok(html.includes("Flag a Yes"), "and the pain question can be given one");
  lib.setNotifFlag(22, "eq", "Yes");
  state.modal.notify = "all";
  state.modal.notifyTouched = true;
  answers["PUT /api/questionnaires/9"] = (body) => ({ id: 9, name: body.name, category: "Questionnaire", questions: state.serverExercises[1].questions });
  answers["PUT /api/notifications/questionnaires/9"] = (body) => { const p = prefs(); p.questionnaire.modes = { 9: body.mode }; return { prefs: p }; };
  answers["PUT /api/notifications/questions/22/flag"] = (body) => { const p = prefs(); p.questionnaire.modes = { 9: "all" }; p.flags[22] = body; return { prefs: p }; };
  calls = [];
  await lib.saveQuestionnaire();
  const wrote = calls.filter((c) => c.method === "PUT").map((c) => [c.url, JSON.parse(JSON.stringify(c.body))]);
  assert.deepEqual(wrote.slice(1), [
    ["/api/notifications/questionnaires/9", { mode: "all" }],
    ["/api/notifications/questions/22/flag", { op: "eq", value: "Yes" }]
  ], "only what changed is saved: the unchanged sleep flag is not sent again");
  assert.deepEqual(JSON.parse(JSON.stringify(state.notifPrefs.flags[22])), { op: "eq", value: "Yes" });

  // The question editor has the question's red flag too.
  lib.openQuestionEditor(21);
  await settle();
  html = lib.modalHtml();
  assert.ok(html.includes("Red flag") && html.includes('<option value="lte" selected>Flag at or below</option>'));
  lib.setNotifFlag(21, "gte", "8");
  answers["PUT /api/questions/21"] = (body) => ({ id: 21, text: body.text, answer_type: body.answer_type });
  answers["PUT /api/notifications/questions/21/flag"] = (body) => { const p = prefs(); p.flags[21] = body; return { prefs: p }; };
  calls = [];
  await lib.saveQuestion();
  assert.deepEqual(calls.filter((c) => c.url.includes("/flag")).map((c) => JSON.parse(JSON.stringify(c.body))), [{ op: "gte", value: "8" }]);
  state.modal = null;
}

// A set counts as done with a zero in the weight box, and without the athlete touching RPE.
{
  const bodyweight = lib.item2({ name: "Pull Up", type: "lift", sets: 1, reps: ["8"], props: ["load", "intensity"], loads: [""], intensities: ["7"], intensityKind: "rpe" });
  assert.deepEqual(JSON.parse(JSON.stringify(lib.requiredEntryFields(bodyweight))), ["w"], "RPE is never one of the boxes a set waits for");
  assert.equal(lib.setIsComplete(bodyweight, { w: "0" }), true, "0 lb is an answer");
  assert.equal(lib.setIsComplete(bodyweight, { w: "" }), false);
  assert.equal(lib.setIsComplete(bodyweight, { w: "25" }), true);
  const DAY = "2026-11-05";
  state.entryAthlete = null;
  lib.ensureDay(DAY).items = [bodyweight];
  const key = "cal:11:" + DAY + ":" + bodyweight.id;
  delete state.logs[key];
  lib.logCell(key, 0, "w", "0", DAY, bodyweight.id, 0);
  assert.equal(state.logs[key].cells[0].done, true, "typing 0 in the weight box completes the set");
  // The RPE the coach wrote is kept with the set, without the athlete typing it.
  assert.equal(state.logs[key].cells[0].entered.intensity, "7");
  // Zero reps is still a set not done.
  const plain = lib.item2({ name: "Push Up", type: "lift", sets: 1, reps: [""], props: [] });
  lib.ensureDay(DAY).items.push(plain);
  const plainKey = "cal:11:" + DAY + ":" + plain.id;
  lib.logCell(plainKey, 0, "r", "0", DAY, plain.id, 0);
  assert.equal(state.logs[plainKey].cells[0].done, false);
}

// The video mark opens the exercise's video instead of picking the exercise.
{
  const mark = lib.videoMark("https://youtu.be/abc123");
  assert.ok(mark.includes('data-video="https://youtu.be/abc123"') && mark.includes("openVideoMark(this, event)") && mark.includes("Watch the video"));
  assert.equal(lib.videoMark(""), "");
  assert.ok(!lib.videoMark("javascript:alert(1)").includes("openVideoMark"), "only a web address opens");
}

// A redraw puts the calendar's scroll back before it places the edit box. Placed against a
// calendar still at the top, the box sits in the wrong spot until the next frame, and a press
// arriving in between (a redraw during a save) lands on the exercise underneath it.
{
  state.view = "build";
  state.modal = null;
  const day = lib.ensureDay(D);
  day.items = [lib.item({ name: "Squat", type: "lift", sets: 3, reps: ["5", "5", "5"] })];
  const it = day.items[0];
  state.editor = { day: D, id: it.id, baseline: JSON.parse(JSON.stringify(it)) };
  state.buildScrollTop = 900;
  const order = [];
  let scrollTop = 0;
  const cal = { get scrollTop() { return scrollTop; }, set scrollTop(v) { scrollTop = v; order.push("scroll " + v); }, querySelector() { return null; } };
  const rect = (top) => ({ top, bottom: top + 20, left: 300, right: 500, width: 200, height: 20 });
  // The row sits 900px lower while the calendar is still at the top.
  const row = { getBoundingClientRect: () => rect(1300 - scrollTop) };
  const dayEl = { getBoundingClientRect: () => rect(1000 - scrollTop), querySelector: () => row, querySelectorAll: () => [] };
  const pop = { style: {}, offsetWidth: 400, offsetHeight: 200, classList: { add() {}, toggle() {} } };
  const root = { className: "", set innerHTML(v) { scrollTop = 0; order.push("draw"); } };
  const doc = sandbox.document;
  const keep = { getElementById: doc.getElementById, querySelector: doc.querySelector, querySelectorAll: doc.querySelectorAll };
  doc.getElementById = (id) => (id === "app" ? root : null);
  doc.querySelectorAll = () => [];
  doc.querySelector = (sel) => {
    if (sel === ".build-cal") return cal;
    if (sel === ".editor.build-editor") { order.push("place box"); return pop; }
    if (sel.startsWith(".day[data-day=")) return dayEl;
    return null;
  };
  sandbox.innerWidth = 1400;
  sandbox.innerHeight = 900;
  try {
    // The first draw of the calendar jumps to its week; the ones after it restore the scroll.
    lib.render();
    state.buildScrollTop = 900;
    order.length = 0;
    lib.render();
    const draw = order.indexOf("draw");
    assert.ok(draw >= 0, "the page was drawn");
    const after = order.slice(draw + 1);
    assert.equal(after[0], "scroll 900", "the scroll comes back before anything is placed: " + after.join(", "));
    assert.ok(after.indexOf("place box") > 0);
    // Beside its row (400 on screen), not where the row was before the scroll came back (1300).
    assert.equal(pop.style.top, "392px");
    // A second redraw keeps it there.
    order.length = 0;
    lib.render();
    assert.equal(pop.style.top, "392px");
  } finally {
    Object.assign(doc, keep);
    state.editor = null;
    state.buildScrollTop = 0;
  }
}

console.log("round 11 ui tests passed");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
