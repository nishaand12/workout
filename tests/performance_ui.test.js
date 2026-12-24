// Load time on the page: schedules are read a span of dates at a time in one request, opening a
// workout is one request with the sets shown as loading until they arrive, a set save shows at
// once and goes back if the server refuses it, and a copy onto weeks not loaded yet waits for them.
const fs = require("fs");
const vm = require("vm");
const assert = require("assert");

const sandbox = {
  console, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, JSON, Object, Array, String,
  Number, Boolean, RegExp, Error, TypeError, Promise, parseInt, parseFloat, isNaN, isFinite,
  encodeURIComponent, decodeURIComponent, URLSearchParams, Map, Set, WeakMap, Intl,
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
  localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  location: { origin: "http://localhost", pathname: "/", hash: "" },
  history: { replaceState() {} },
  navigator: { clipboard: { writeText() { return Promise.resolve(); } } },
  fetch: async () => { throw new Error("unexpected fetch"); },
  addEventListener() {},
  removeEventListener() {}
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const source = fs.readFileSync("app/static/js/build-order.js", "utf8") + "\n" + fs.readFileSync("app/static/js/wourkout.js", "utf8") + `
globalThis.__lib = {
  state, item, ensureDay, loadMySchedule, ensureMyRange, myWindowAround, openAthleteWorkout, athleteEntryView,
  logAthleteSet, loadCalendarSchedule, ensureCalendarRange, calRangeHas, calendarNeedsLoad, openCopy, applyCopy,
  addDays
};
globalThis.__setApi = (fn) => { api = fn; };
`;
vm.runInContext(source, sandbox, { filename: "wourkout.js" });
const lib = sandbox.__lib;
const state = lib.state;
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const params = (url) => new URLSearchParams(url.split("?")[1] || "");

(async () => {

let calls = [];
let handler = null;
sandbox.__setApi(async (method, url, body) => {
  calls.push({ method, url, body });
  if (handler) {
    const answer = handler(method, url, body);
    if (answer !== undefined) return answer;
  }
  if (method === "GET") return [];
  return {};
});

// The athlete's own schedule: one request for the weeks around the one shown, workouts included.
{
  state.auth = { isAuthenticated: true, token: "", user: { id: 5, role: "athlete", roles: ["athlete"], name: "Ava", username: "ava" } };
  state.role = "athlete";
  state.serverUserId = 5;
  state.actingAthlete = "ava";
  state.view = "mine";
  state.weekStart = "2026-11-01";
  const workoutFor = (date) => ({ id: Number(date.replace(/-/g, "")), title: "Day " + date, exercises: [] });
  handler = (method, url) => {
    if (method !== "GET" || !url.startsWith("/api/my/schedule")) return undefined;
    const q = params(url);
    const rows = [];
    for (let d = q.get("start"); d <= q.get("end"); d = lib.addDays(d, 1)) {
      if (new Date(d + "T12:00:00").getDay() !== 2) continue; // a workout every Tuesday
      rows.push({ assignment_id: rows.length + 1, workout_id: workoutFor(d).id, scheduled_date: d, title: "Day " + d,
        athlete_note: "", items_total: 1, items_done: 0, started: false, workout: q.get("workouts") === "true" ? workoutFor(d) : null });
    }
    return rows;
  };
  await lib.loadMySchedule();
  assert.equal(calls.length, 1, "one request, not one per day");
  assert.ok(!calls.some((c) => c.url.startsWith("/api/workouts/")));
  const first = params(calls[0].url);
  const span = lib.myWindowAround("2026-11-01");
  assert.deepEqual([first.get("start"), first.get("end"), first.get("workouts")], [span.start, span.end, "true"]);
  assert.equal(state.athleteWorkouts["2026-11-03"].id, 20261103);
  assert.ok(state.mySchedule.every((row) => !("workout" in row)), "the schedule rows stay light");
  assert.deepEqual(JSON.parse(JSON.stringify(state.myRange)), span);

  // Inside what is loaded: nothing to read.
  calls = [];
  await lib.ensureMyRange("2026-11-08", "2026-11-14");
  assert.equal(calls.length, 0);

  // Paging past it reads only the weeks after it.
  await lib.ensureMyRange("2027-01-10", "2027-01-16");
  assert.equal(calls.length, 1);
  const more = params(calls[0].url);
  assert.equal(more.get("start"), lib.addDays(span.end, 1));
  assert.ok(more.get("end") >= "2027-01-16");
  assert.equal(state.myRange.start, span.start);
  assert.equal(state.myRange.end, more.get("end"));
  assert.equal(state.athleteWorkouts["2027-01-12"].id, 20270112);
  assert.equal(state.athleteWorkouts["2026-11-03"].id, 20261103, "earlier weeks are kept");
}

// Opening a workout: one request. Until it answers the sets say they are loading, not "not started".
{
  calls = [];
  let answer;
  const date = "2026-11-03";
  const workout = state.athleteWorkouts[date];
  handler = (method, url) => {
    if (url.startsWith("/api/sessions/active/")) return new Promise((resolve) => { answer = resolve; });
    return undefined;
  };
  state.entryDate = date;
  state.view = "entry";
  const opening = lib.openAthleteWorkout(workout.id, date);
  await settle();
  assert.equal(state.sessionLoading, workout.id);
  assert.equal(state.openSession, null);
  assert.ok(lib.athleteEntryView().includes("Loading sets"), "the list says it is loading");
  assert.ok(lib.athleteEntryView().includes("is-loading"));
  answer({ id: 77, workout_id: workout.id, set_logs: [], workout: Object.assign({}, workout, { title: "Edited by coach" }) });
  await opening;
  assert.equal(state.openSession.id, 77);
  assert.equal(state.sessionLoading, null);
  assert.equal(state.athleteWorkouts[date].title, "Edited by coach", "the session brings the workout as saved now");
  assert.ok(!lib.athleteEntryView().includes("Loading sets"));
  assert.deepEqual(calls.filter((c) => c.url.startsWith("/api/")).map((c) => c.url.split("?")[0]).filter((u) => u !== "/api/personal-bests" && u !== "/api/notes/feed" && !u.endsWith("/progress")),
    ["/api/sessions/active/" + workout.id], "the workout is not read a second time");
}

// A set save shows at once, and goes back to what was saved if the server refuses it.
{
  const saved = { id: 1, session_id: 77, workout_exercise_id: 3, set_number: 1, weight: 0, reps: 0, completed: false, details: "" };
  state.openSession = { id: 77, set_logs: [saved] };
  let answer;
  let refuse;
  handler = (method, url) => {
    if (method === "POST" && url.startsWith("/api/sessions/77/sets")) return new Promise((resolve, reject) => { answer = resolve; refuse = reject; });
    return undefined;
  };
  const save = lib.logAthleteSet(3, 1, "weight", 100);
  assert.equal(state.openSession.set_logs.find((l) => l.set_number === 1).weight, 100, "shown before the server answers");
  answer(Object.assign({}, saved, { weight: 100, logged_at: "now" }));
  await save;
  assert.equal(state.openSession.set_logs.length, 1);
  assert.equal(state.openSession.set_logs[0].logged_at, "now", "the server's row takes the stand-in's place");

  const failing = lib.logAthleteSet(3, 1, "weight", 140);
  assert.equal(state.openSession.set_logs[0].weight, 140);
  refuse(new Error("500"));
  await failing;
  assert.equal(state.openSession.set_logs[0].weight, 100, "back to what was saved");
  assert.ok(/not saved/i.test(state.toast), "and the athlete is told");
}

// The coach's calendar: read a span at a time; a copy onto weeks not loaded waits for them.
{
  calls = [];
  state.auth = { isAuthenticated: true, token: "", user: { id: 1, role: "coach", roles: ["coach"], name: "Coach" } };
  state.role = "coach";
  state.view = "build";
  state.weekStart = "2026-11-01";
  state.gymContext = { athletes: [], calendars: [{ id: 11, name: "Fall block", athlete_ids: [], athlete_names: [] }] };
  state.athleteId = "cal:11";
  state.calendars = { "cal:11": {} };
  state.calendarLoaded = {};
  state.calendarRanges = {};
  const savedFar = "2027-03-03";
  handler = (method, url) => {
    if (method !== "GET" || !url.startsWith("/api/calendar/schedule")) return undefined;
    const q = params(url);
    assert.equal(q.get("calendar_id"), "11");
    if (q.get("start") <= savedFar && savedFar <= q.get("end")) {
      return [{ assignment_id: 9, scheduled_date: savedFar, workout: { id: 50, title: "Heavy", description: "", exercises: [] } }];
    }
    return [];
  };
  await lib.loadCalendarSchedule("cal:11");
  const reads = calls.filter((c) => c.url.startsWith("/api/calendar/schedule"));
  assert.equal(reads.length, 1);
  const q = params(reads[0].url);
  assert.equal(q.get("start"), "2026-10-04");
  assert.equal(q.get("end"), "2027-01-30", "through the weeks any recurring copy can reach");
  assert.ok(lib.calRangeHas("cal:11", "2026-11-04"));
  assert.ok(!lib.calRangeHas("cal:11", savedFar));
  assert.ok(lib.calendarNeedsLoad("cal:11", savedFar));
  assert.ok(!lib.calendarNeedsLoad("nobody", savedFar), "a calendar not read from the server never waits");

  // Copy a day onto a far date that already holds a saved workout.
  lib.ensureDay("2026-11-04").items = [lib.item({ name: "Squat" })];
  lib.openCopy("2026-11-04", "workout");
  state.modal.target = savedFar;
  calls = [];
  await lib.applyCopy();
  const far = calls.filter((c) => c.url.startsWith("/api/calendar/schedule")).map((c) => params(c.url));
  assert.ok(far.some((p) => p.get("start") <= savedFar && savedFar <= p.get("end")), "the target's weeks were read first");
  const target = state.calendars["cal:11"][savedFar];
  assert.equal(target.hydrated, true);
  assert.equal(target.savedWorkoutId, 50, "the copy adds to the saved workout instead of making a second one");
  assert.deepEqual(target.items.map((it) => it.name), ["Squat"]);
  assert.ok(lib.calRangeHas("cal:11", savedFar));

  // A day asked for beyond what is loaded is read, and only then counts as known.
  calls = [];
  const later = "2027-09-15";
  const shell = lib.ensureDay(later);
  assert.ok(!shell.hydrated, "an unread day is not known");
  await settle();
  await settle();
  assert.ok(calls.some((c) => c.url.startsWith("/api/calendar/schedule") && params(c.url).get("start") <= later && later <= params(c.url).get("end")));
  assert.equal(state.calendars["cal:11"][later].hydrated, true);
}

console.log("performance_ui ok");
process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
