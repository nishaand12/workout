const fs = require("fs");
const vm = require("vm");
const assert = require("assert");

const store = {};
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
    getItem(key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
    setItem(key, value) { store[key] = String(value); },
    removeItem(key) { delete store[key]; }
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
  state, item, ensureDay, findItem, searchPop, setSearchView, youtubeId, videoThumb, editorActions, circuitActions,
  exerciseFields, fromCatalog, BUILD_PANELS, leftRail, toggleBuildPanel, buildPanelHtml, programsPanelHtml,
  programDaysFrom, startProgramDraft, saveProgramDraft, startProgramApply, applySavedProgram, savedPrograms,
  askDeleteSavedProgram, modalHtml, openProgramLink, sendProgramLink, renderLoginGate, handleLogout, showLinkGate,
  requestNewLink, notificationSettingsHtml, setReminderOn, addDays, pasteDays, linkLandingDate, today: APP_TODAY,
  libraryPanelHtml, setPanelView
};
globalThis.__setApi = (fn) => { api = fn; };
globalThis.__setCatalog = (rows) => { CATALOG.length = 0; rows.forEach((row) => CATALOG.push(row)); };
`;
vm.runInContext(source, sandbox, { filename: "wourkout.js" });
const lib = sandbox.__lib;
const state = lib.state;

(async () => {

const calls = [];
let reply = async () => undefined;
sandbox.__setApi(async (method, url, body) => {
  calls.push({ method, url, body });
  const out = await reply(method, url, body);
  if (out !== undefined) return out;
  return method === "GET" ? [] : {};
});

state.auth = { isAuthenticated: true, token: "t", user: { id: 1, role: "coach", name: "Coach" } };
state.role = "coach";
state.view = "build";
state.gymContext = { athletes: [], teams: [], calendars: [
  { id: 11, name: "Fall block", athlete_ids: [], athlete_names: [] },
  { id: 12, name: "Pat Reyes", athlete_ids: [], athlete_names: [] }
] };
state.athleteId = "cal:11";
state.calendars = { "cal:11": {}, "cal:12": {} };
state.calendarLoaded = { "cal:11": true, "cal:12": true };
const ALL = [{ start: "2000-01-01", end: "2099-12-31" }];
state.calendarRanges = { "cal:11": ALL, "cal:12": ALL };
state.serverExercises = [
  { id: 1, name: "Goblet Squat", category: "Strength", default_sets: 3, default_reps: "8", default_notes: "Chest up, knees out", video_url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
  { id: 2, name: "Pull Up", category: "Strength", video_url: "" },
  { id: 3, name: "Bike Circuit", category: "Circuit", default_notes: "Easy pace" }
];
sandbox.__setCatalog([
  { name: "Goblet Squat", type: "lift" }, { name: "Pull Up", type: "lift" }, { name: "Bike Circuit", type: "circuit" },
  { name: "Session Break", type: "break" }
]);

// ================= Round 13 =================

// ---- A YouTube link gives a picture ----
{
  const id = "dQw4w9WgXcQ";
  assert.equal(lib.youtubeId("https://www.youtube.com/watch?v=" + id), id);
  assert.equal(lib.youtubeId("https://youtu.be/" + id + "?t=4"), id);
  assert.equal(lib.youtubeId("https://www.youtube.com/shorts/" + id), id);
  assert.equal(lib.youtubeId("https://www.youtube.com/embed/" + id), id);
  assert.equal(lib.youtubeId("https://m.youtube.com/watch?feature=share&v=" + id), id);
  assert.equal(lib.youtubeId("https://vimeo.com/12345"), "");
  assert.equal(lib.youtubeId(""), "");
  assert.equal(lib.videoThumb("https://youtu.be/" + id), "https://i.ytimg.com/vi/" + id + "/mqdefault.jpg");
  assert.equal(lib.videoThumb("javascript:alert(1)"), "");
}

// ---- Search by text or by picture ----
{
  const D = "2027-03-01";
  state.searchDay = D;
  state.searchQ = "";
  const text = lib.searchPop(D);
  assert.ok(text.includes(">Text</button>") && text.includes(">Visual</button>"));
  assert.ok(!text.includes("search-tiles"));
  assert.ok(text.includes('class="opt-name">Goblet Squat'));

  lib.setSearchView("visual");
  assert.equal(store.wourkout_search_view, "visual", "the choice is remembered");
  const visual = lib.searchPop(D);
  assert.ok(visual.includes('class="pop search-pop visual"'));
  assert.ok(visual.includes("search-tiles"));
  assert.ok(visual.includes('src="https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg"'));
  assert.ok(visual.includes('<span class="tile-name">Goblet Squat</span>'));
  assert.ok(/class="tile-pic none">.*?>P<\/span>/s.test(visual), "no video: the first letter stands in");
  assert.ok(!visual.includes("Session Break"), "breaks and rests are not pictures");
  assert.ok(visual.includes("addFromCatalog('" + D + "', 0)"));
  state.searchQ = "pull";
  const narrowed = lib.searchPop(D);
  assert.ok(narrowed.includes("Pull Up") && !narrowed.includes("Goblet Squat"));
  state.searchQ = "zzz";
  assert.ok(lib.searchPop(D).includes("No exercises match."));
  lib.setSearchView("text");
  state.searchDay = null;
  state.searchQ = "";
}

// ---- Notes and cues follow an exercise onto the calendar; the edit box opens the library ----
{
  const fields = lib.exerciseFields(state.serverExercises[0]);
  const cues = fields.find((f) => f.key === "default_notes");
  assert.ok(cues && cues.label === "Notes and cues" && cues.multiline && cues.value === "Chest up, knees out");
  const placed = lib.fromCatalog({ name: "Goblet Squat", type: "lift" });
  assert.equal(placed.note, "Chest up, knees out");
  assert.equal(lib.fromCatalog({ name: "Pull Up", type: "lift" }).note, "");

  const D = "2027-03-02";
  const day = lib.ensureDay(D);
  day.items = [placed, lib.item({ name: "Something new" }), lib.item({ name: "Bike Circuit", type: "circuit" })];
  assert.ok(lib.editorActions(D, day.items[0]).includes('onclick="editExercise(1)">Edit in library</button>'));
  assert.ok(!lib.editorActions(D, day.items[1]).includes("Edit in library"), "not in the library yet");
  assert.ok(lib.circuitActions(D, day.items[2]).includes('onclick="editExercise(3)">Edit in library</button>'));
  day.items = [];
}

// ================= Round 14 =================

const START = "2027-04-04";
// ---- The rail has saved programs, and opening it reads them ----
{
  const keys = lib.BUILD_PANELS.map((p) => p[0]);
  assert.ok(keys.indexOf("programs") >= 0);
  assert.ok(lib.leftRail().includes('title="Saved programs"'));
  reply = async (method, url) => (method === "GET" && url === "/api/saved-programs" ? [] : undefined);
  lib.toggleBuildPanel("programs");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(calls.some((c) => c.method === "GET" && c.url === "/api/saved-programs"));
  assert.ok(lib.buildPanelHtml().includes("No saved programs yet."));
}

// ---- Saving a run of days ----
let saved = null;
{
  const cal = state.calendars["cal:11"];
  const a = lib.ensureDay(START);
  a.title = "Lower";
  a.items = [Object.assign(lib.item({ name: "Goblet Squat", sets: 3, reps: ["8", "8", "8"] }), { weId: 77, selected: true })];
  const b = lib.ensureDay(lib.addDays(START, 2));
  b.title = "Upper";
  b.items = [lib.item({ name: "Pull Up", sets: 2, reps: ["5", "5"] })];
  lib.ensureDay(lib.addDays(START, 1));

  const days = lib.programDaysFrom("cal:11", START, lib.addDays(START, 6));
  assert.deepEqual(days.map((d) => d.offset), [0, 2], "rest days are left out");
  assert.equal(days[0].title, "Lower");
  assert.ok(!("id" in days[0].items[0]) && !("weId" in days[0].items[0]) && !("selected" in days[0].items[0]), "nothing that belongs to the source calendar");
  assert.ok(cal[START].items[0].weId === 77, "the calendar itself is untouched");

  state.weekStart = START;
  lib.startProgramDraft();
  assert.equal(state.programDraft.start, START);
  assert.equal(state.programDraft.end, lib.addDays(START, 27));
  assert.ok(lib.programsPanelHtml().includes("4 weeks, 2 with a workout."));
  await lib.saveProgramDraft();
  assert.ok(!calls.some((c) => c.method === "POST"), "no title, nothing saved");

  state.programDraft.title = "ACL weeks 1–4";
  state.programDraft.notes = "Knee";
  state.programDraft.end = lib.addDays(START, 6);
  reply = async (method, url, body) => {
    if (method === "POST" && url === "/api/saved-programs") {
      saved = { id: 5, title: body.title, notes: body.notes, day_count: body.day_count, workout_count: body.days.length, days: body.days, created_at: "2027-04-01T10:00:00" };
      return Object.assign({}, saved, { days: null });
    }
    if (method === "GET" && url === "/api/saved-programs/5") return saved;
    return undefined;
  };
  await lib.saveProgramDraft();
  const post = calls.filter((c) => c.method === "POST" && c.url === "/api/saved-programs").pop();
  assert.equal(post.body.title, "ACL weeks 1–4");
  assert.equal(post.body.day_count, 7);
  assert.deepEqual(post.body.days.map((d) => d.offset), [0, 2]);
  assert.equal(state.programDraft, null);
  const panel = lib.programsPanelHtml();
  assert.ok(panel.includes("ACL weeks 1–4") && panel.includes("2 workouts over 1 week"));
  assert.ok(panel.includes("Add to a calendar") && panel.includes("Knee"));
}

// ---- Putting it on another calendar, from another date ----
{
  const TO = "2027-06-07";
  const target = state.calendars["cal:12"];
  const existing = lib.ensureDay(TO, "cal:12");
  existing.items = [lib.item({ name: "Bike Circuit", type: "circuit" })];
  existing.title = "Bike";

  lib.startProgramApply(5);
  assert.equal(state.programApply.target, "cal:11", "the open calendar is offered first");
  assert.ok(lib.programsPanelHtml().includes("Runs through"));
  state.programApply.target = "cal:12";
  state.programApply.start = TO;
  await lib.applySavedProgram();
  assert.equal(state.programApply, null);
  assert.deepEqual(target[TO].items.map((it) => it.name), ["Bike Circuit", "Goblet Squat"], "added below what was there");
  assert.equal(target[TO].title, "Lower");
  assert.deepEqual(target[lib.addDays(TO, 2)].items.map((it) => it.name), ["Pull Up"]);
  assert.ok(!target[lib.addDays(TO, 1)] || !target[lib.addDays(TO, 1)].items.length);
  assert.ok(target[TO].edited && target[lib.addDays(TO, 2)].edited, "each day is saved like any other edit");
  assert.ok(target[TO].items[1].id && !target[TO].items[1].weId);
  assert.equal(state.calendars["cal:11"][START].items.length, 1, "the source calendar is not touched");

  // Replacing days that hold workouts asks first.
  lib.startProgramApply(5);
  state.programApply.target = "cal:12";
  state.programApply.start = TO;
  state.programApply.placement = "clear";
  await lib.applySavedProgram();
  assert.equal(state.modal.type, "confirm");
  assert.ok(state.modal.title.includes("Replace 2 days on Pat Reyes"));
  assert.deepEqual(target[TO].items.map((it) => it.name), ["Bike Circuit", "Goblet Squat"], "nothing changes until confirmed");
  await state.modal.onConfirm();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(target[TO].items.map((it) => it.name), ["Goblet Squat"]);
  assert.equal(state.modal, null);

  lib.askDeleteSavedProgram(5);
  assert.ok(state.modal.title.includes("ACL weeks 1–4") && state.modal.body.includes("keep their workouts"));
  state.modal = null;
}

// ================= Round 15 =================

// ---- Sending a patient their link ----
{
  state.athletes = [{ id: "u9", serverId: 9, first: "Pat", last: "Reyes", email: "pat@example.com", role: "athlete", linkSignIn: false }];
  lib.openProgramLink(9);
  let html = lib.modalHtml();
  assert.ok(html.includes("Send Pat Reyes their program") && html.includes("72 hours") && html.includes("Send link"));
  assert.ok(!html.includes("Turn off links"));
  state.modal.note = "Ice after.";
  reply = async (method, url, body) => (url === "/api/gym/athletes/9/program-link"
    ? { status: "sent", message: "Program link sent to pat@example.com. It works for 3 days.", link: "https://w.example.com/?link=abc" } : undefined);
  await lib.sendProgramLink();
  const sent = calls.filter((c) => c.url === "/api/gym/athletes/9/program-link").pop();
  assert.equal(sent.body.note, "Ice after.");
  html = lib.modalHtml();
  assert.ok(html.includes("https://w.example.com/?link=abc") && html.includes("Copy link") && html.includes("Turn off links for Pat Reyes"));
  assert.equal(state.athletes[0].linkSignIn, true);
  state.modal = null;
}

// ---- A lapsed link offers a new one, not a password box ----
{
  store.wourkout_link = "tok123";
  lib.handleLogout("Your session has expired. Please log in again.");
  assert.equal(state.auth.mode, "link");
  let gate = lib.renderLoginGate();
  assert.ok(gate.includes("Email me a new link") && gate.includes("Sign in with a password instead"));
  assert.ok(!gate.includes("Continue with Google"));
  reply = async (method, url, body) => (url === "/api/auth/link/renew" ? { message: "If that link was yours, a new one is on its way to your email." } : undefined);
  await lib.requestNewLink();
  assert.equal(calls.filter((c) => c.url === "/api/auth/link/renew").pop().body.token, "tok123");
  gate = lib.renderLoginGate();
  assert.ok(gate.includes("on its way to your email") && !gate.includes("Email me a new link"));

  // Signing out on purpose forgets the link.
  lib.handleLogout();
  assert.equal(store.wourkout_link, undefined);
  assert.equal(state.auth.mode, "login");
}

// ---- The library panel on the build screen has the same Text / Visual switch ----
{
  const keep = { role: state.role, focus: state.focusDay, q: state.panelQ, cat: state.panelCat };
  state.role = "coach";
  state.focusDay = "2026-12-09";
  state.panelQ = "";
  state.panelCat = "All";
  let html = lib.libraryPanelHtml();
  assert.ok(html.includes(">Text</button>") && html.includes(">Visual</button>"));
  assert.ok(html.includes("bp-row") && !html.includes("bp-tiles"), "names until Visual is picked");
  lib.setPanelView("visual");
  assert.equal(store.wourkout_panel_view, "visual", "remembered on this device");
  html = lib.libraryPanelHtml();
  assert.ok(html.includes("bp-tiles") && html.includes("https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg"));
  assert.ok(html.includes('onclick="addLibraryExercise(1)"'), "a picture adds the exercise to the day in focus");
  assert.ok(/tile-pic none[^]*?Pull Up/.test(html), "no video: a letter tile");
  state.panelQ = "pull";
  html = lib.libraryPanelHtml();
  assert.ok(html.includes("Pull Up") && !html.includes("Goblet Squat"), "typing still filters");
  state.panelQ = "zzz";
  assert.ok(lib.libraryPanelHtml().includes("No matches."));
  lib.setPanelView("text");
  state.panelQ = "";
  assert.ok(!lib.libraryPanelHtml().includes("bp-tiles"));
  assert.notEqual(store.wourkout_search_view, "visual", "the search picker keeps its own choice");
  Object.assign(state, { role: keep.role, focusDay: keep.focus, panelQ: keep.q, panelCat: keep.cat });
}

// ---- A link opens on a workout: the day it names, else today's, else the next one ----
{
  const today = lib.today;
  const lift = { id: "x1", type: "lift", name: "Squat" };
  const days = (dates) => {
    state.calendars.me = {};
    dates.forEach((date) => { state.calendars.me[date] = { savedFor: "me", savedWorkoutId: 5, title: "Knee day", items: [lift] }; });
  };
  const before = { acting: state.actingAthlete, range: state.myRange, workouts: state.athleteWorkouts };
  state.actingAthlete = "me";
  state.athleteWorkouts = {};
  state.myRange = { start: lib.addDays(today, -35), end: lib.addDays(today, 55) };

  days([lib.addDays(today, -2), today, lib.addDays(today, 3)]);
  assert.equal(lib.linkLandingDate(""), today, "a program link opens today's workout");
  assert.equal(lib.linkLandingDate(lib.addDays(today, -2)), lib.addDays(today, -2), "a reminder opens the day it was sent for");
  assert.equal(lib.linkLandingDate(lib.addDays(today, -1)), today, "a named day with no workout falls back to today");
  assert.equal(lib.linkLandingDate("not-a-date"), today);

  days([lib.addDays(today, -2), lib.addDays(today, 3), lib.addDays(today, 9)]);
  assert.equal(lib.linkLandingDate(""), lib.addDays(today, 3), "no workout today: the next one, not a past one");

  days([lib.addDays(today, -2)]);
  assert.equal(lib.linkLandingDate(""), "", "nothing coming up leaves the schedule showing");

  delete state.calendars.me;
  state.actingAthlete = before.acting;
  state.myRange = before.range;
  state.athleteWorkouts = before.workouts;
}

// ---- Reminder choices ----
{
  state.role = "coach";
  const prefs = {
    note: { on: true, email: true, scope: "all", athlete_ids: [], group_ids: [] },
    questionnaire: { on: true, email: true, which: "all", questionnaire_ids: [], modes: {}, scope: "all", athlete_ids: [], group_ids: [] },
    pr: { on: true, email: true, reps: false, scope: "all", athlete_ids: [], group_ids: [] },
    flags: {}, reply: { email: true },
    reminder: { on: false, time: "09:00", tz: "America/Toronto", scope: "all", athlete_ids: [], group_ids: [] },
    reminders: { email: true }
  };
  state.modal = { type: "notif-settings", loading: false, prefs, emailReady: true, email: "c@example.com", remindersReady: true };
  let html = lib.notificationSettingsHtml(state.modal);
  assert.ok(html.includes("Workout reminders") && html.includes("Send reminders"));
  assert.ok(!html.includes('type="time"'), "the time shows once reminders are on");
  lib.setReminderOn(true);
  assert.equal(prefs.reminder.on, true);
  assert.ok(prefs.reminder.tz, "the clock is set to where the coach is");
  html = lib.notificationSettingsHtml(state.modal);
  assert.ok(html.includes('type="time"') && html.includes('value="09:00"') && html.includes("at most one a day"));
  assert.ok(!html.includes("not being sent yet"));
  state.modal.remindersReady = false;
  assert.ok(lib.notificationSettingsHtml(state.modal).includes("not being sent yet"));

  state.role = "athlete";
  html = lib.notificationSettingsHtml(state.modal);
  assert.ok(html.includes("Email me reminders") && !html.includes("Send reminders"));
  state.role = "coach";
  state.modal = null;
}

console.log("round 13-15 ui tests passed");
})().catch((err) => { console.error(err); process.exit(1); });
