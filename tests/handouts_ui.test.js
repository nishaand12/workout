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
  state, item, ensureDay, addDays, today: APP_TODAY, handoutsOn, describable, openDescriptions, openDescriptionRow,
  saveDescriptionRow, draftDescriptionRow, askDraftAllDescriptions, descriptionsHtml, descriptionStatus, descriptionsMissing,
  autoDraftDescription, openGymFeatures, setGymHandouts, gymFeaturesHtml, handoutContent, handoutDocument, handoutHtml,
  setHandoutDates, liftsView, modalHtml, searchPop, libraryPanelHtml, exerciseRows, filterExercisesByQuery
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
  if (out instanceof Error) throw out;
  if (out !== undefined) return out;
  return method === "GET" ? [] : {};
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

state.auth = { isAuthenticated: true, token: "t", user: { id: 1, role: "coach", name: "Erin Coach" } };
state.role = "coach";
state.view = "exercises";
state.gymContext = { gym_id: 4, gym_name: "Verify Physio", athletes: [], teams: [], calendars: [{ id: 12, name: "Pat Reyes", athlete_ids: [], athlete_names: [] }] };
state.athleteId = "cal:12";
state.calendars = { "cal:12": {} };
state.calendarLoaded = { "cal:12": true };
state.calendarRanges = { "cal:12": [{ start: "2000-01-01", end: "2099-12-31" }] };
state.serverExercises = [
  { id: 1, name: "Goblet Squat", category: "Strength", default_notes: "Chest up", video_url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
  { id: 2, name: "Calf Raise", category: "Strength", video_url: "" },
  { id: 3, name: "Check-in", category: "Questionnaire" },
  { id: 4, name: "Old Lift", category: "Strength", hidden: true },
  { id: 5, name: "Side Plank", category: "Strength", video_url: "" }
];
sandbox.__setCatalog([{ name: "Goblet Squat", type: "lift" }, { name: "Calf Raise", type: "lift" }, { name: "Side Plank", type: "lift" }]);
const STEPS = "1. Hold the weight at your chest.\n2. Sit back and down.\nKeep in mind: heels stay down.";
const usage = { ai_ready: true, drafts_used: 0, drafts_cap: 3 };
let rows = [];
const serve = (extra) => async (method, url, body) => {
  if (method === "GET" && url === "/api/handouts/descriptions") return Object.assign({}, usage, { rows });
  return extra ? extra(method, url, body) : undefined;
};

// ---- Off for a gym until the app owner turns it on ----
{
  assert.equal(lib.handoutsOn(), false);
  let page = lib.liftsView();
  assert.ok(!page.includes("Handout descriptions") && !page.includes("Gym features"));
  await lib.openDescriptions();
  assert.equal(state.modal, null, "nothing opens for a gym without the feature");
  assert.equal(calls.length, 0);

  state.gymContext.can_manage_features = true;
  assert.ok(lib.liftsView().includes("Gym features"), "the app owner sees the switch");
  reply = async (method, url, body) => {
    if (url === "/api/admin/gym-features") return [{ id: 4, name: "Verify Physio", handouts_enabled: false, drafts_used: 0 }, { id: 9, name: "Other Gym", handouts_enabled: false, drafts_used: 2 }];
    if (method === "PUT" && url === "/api/admin/gym-features/4") return { id: 4, name: "Verify Physio", handouts_enabled: body.handouts_enabled, drafts_used: 0 };
    return undefined;
  };
  await lib.openGymFeatures();
  let html = lib.modalHtml();
  assert.ok(html.includes("Verify Physio") && html.includes("Other Gym") && html.includes("2 AI drafts today"));
  await lib.setGymHandouts(4, true);
  assert.equal(state.gymContext.handouts_enabled, true, "their own gym changes at once");
  state.modal = null;
  state.gymContext.can_manage_features = false;
  state.gymContext.ai_drafts_ready = true;
  page = lib.liftsView();
  assert.ok(page.includes("Handout descriptions") && !page.includes("Gym features"));
}

// ---- Descriptions: a draft waits, saving approves ----
{
  rows = [];
  reply = serve(async (method, url, body) => {
    if (method === "POST" && url === "/api/handouts/descriptions/1/draft") return Object.assign({ exercise_id: 1, text: "", draft: STEPS, image_url: "" }, usage, { drafts_used: 1 });
    if (method === "PUT" && url === "/api/handouts/descriptions/1") return { exercise_id: 1, text: body.text, draft: "", image_url: body.image_url || "" };
    return undefined;
  });
  await lib.openDescriptions();
  let html = lib.descriptionsHtml(state.modal);
  assert.ok(html.includes("Goblet Squat") && html.includes("Calf Raise") && html.includes("Side Plank"));
  assert.ok(!html.includes("Check-in") && !html.includes("Old Lift"), "questionnaires and hidden exercises have no description");
  assert.ok(html.includes("3 of today&#39;s 3 AI drafts left") || html.includes("3 of today's 3 AI drafts left"));
  assert.ok(html.includes("None yet 3") && html.includes("Approved 0"));

  lib.openDescriptionRow(1);
  html = lib.descriptionsHtml(state.modal);
  assert.ok(html.includes("Draft with AI") && html.includes(">Save<"));
  await lib.draftDescriptionRow();
  assert.equal(state.modal.text, STEPS);
  assert.equal(lib.descriptionStatus(1), "draft", "a draft is not an approved description");
  html = lib.descriptionsHtml(state.modal);
  assert.ok(html.includes("This is an AI draft") && html.includes("Approve and save") && html.includes("2 of today"));
  state.modal.text = STEPS + " Go slow.";
  await lib.saveDescriptionRow();
  const put = calls.filter((c) => c.method === "PUT").pop();
  assert.equal(put.body.text, STEPS + " Go slow.");
  assert.equal(lib.descriptionStatus(1), "done");
  assert.equal(state.modal.open, null);

  // A draft asked for again does not replace what the coach has in front of them.
  lib.openDescriptionRow(1);
  await lib.draftDescriptionRow();
  assert.equal(state.modal.text, STEPS + " Go slow.");
  state.modal = null;
}

// ---- Draft all missing: asks first, stops at the cap, skips what the AI cannot place ----
{
  rows = [{ exercise_id: 1, text: STEPS, draft: "", image_url: "" }];
  usage.drafts_used = 0;
  const asked = [];
  reply = serve(async (method, url) => {
    const hit = /^\/api\/handouts\/descriptions\/(\d+)\/draft$/.exec(url);
    if (method !== "POST" || !hit) return undefined;
    asked.push(+hit[1]);
    if (+hit[1] === 5) { const err = new Error("The AI could not tell what this is."); err.status = 422; return err; }
    return Object.assign({ exercise_id: +hit[1], text: "", draft: "1. Rise onto your toes.", image_url: "" }, usage, { drafts_used: asked.length });
  });
  await lib.openDescriptions();
  assert.deepEqual(lib.descriptionsMissing().map((e) => e.id), [2, 5]);
  lib.askDraftAllDescriptions();
  assert.equal(state.modal.type, "confirm");
  assert.ok(state.modal.title.includes("Draft 2 descriptions") && state.modal.body.includes("Nothing about your athletes"));
  assert.equal(asked.length, 0, "nothing is sent before the coach agrees");
  state.modal.onConfirm();
  for (let i = 0; i < 20 && (state.modal.bulk || asked.length < 2); i++) await settle();
  assert.deepEqual(asked, [2, 5]);
  assert.equal(lib.descriptionStatus(2), "draft");
  assert.equal(lib.descriptionStatus(5), "none", "the one the AI could not place is left for the coach");
  assert.equal(state.modal.show, "draft", "the coach lands on what there is to review");

  // With the day's drafts used up, there is nothing to offer.
  state.descriptions.used = state.descriptions.cap;
  const before = asked.length;
  lib.askDraftAllDescriptions();
  assert.equal(state.modal.type, "descriptions");
  assert.equal(asked.length, before);
  state.modal = null;
}

// ---- A new exercise is drafted quietly, and only when the feature and the key are there ----
{
  const posts = () => calls.filter((c) => c.method === "POST" && /\/draft$/.test(c.url)).length;
  reply = async () => ({ exercise_id: 7, text: "", draft: "x", image_url: "" });
  let n = posts();
  lib.autoDraftDescription({ id: 7, name: "New Lift", category: "Strength" });
  assert.equal(posts(), n + 1);
  lib.autoDraftDescription({ id: 8, name: "A note", category: "Notes" });
  state.gymContext.ai_drafts_ready = false;
  lib.autoDraftDescription({ id: 9, name: "Another", category: "Strength" });
  state.gymContext.ai_drafts_ready = true;
  state.gymContext.handouts_enabled = false;
  lib.autoDraftDescription({ id: 10, name: "Another", category: "Strength" });
  state.gymContext.handouts_enabled = true;
  assert.equal(posts(), n + 1);
  reply = async () => new Error("down");
  lib.autoDraftDescription({ id: 11, name: "Fails", category: "Strength" });
  await settle();
}

// ---- The handout: the days, then each exercise once, printing only approved text ----
{
  const D = "2026-12-08";
  state.descriptions = { rows: {
    1: { exercise_id: 1, text: STEPS, draft: "", image_url: "" },
    2: { exercise_id: 2, text: "", draft: "DRAFT ONLY", image_url: "https://example.com/calf.jpg" }
  }, aiReady: true, used: 0, cap: 3 };
  const one = lib.ensureDay(D);
  one.title = "Knee <strength>";
  one.items = [
    lib.item({ name: "Goblet Squat", sets: 3, reps: ["10", "10", "10"], note: "Slow down" }),
    lib.item({ name: "Calf Raise", sets: 2, reps: ["15", "15"], letter: "B" }),
    lib.item({ name: "Typed In Lift", letter: "C" })
  ];
  const two = lib.ensureDay(lib.addDays(D, 2));
  two.title = "Again";
  two.items = [lib.item({ name: "Goblet Squat", sets: 2, reps: ["8", "8"] })];
  lib.ensureDay(lib.addDays(D, 9)).items = [lib.item({ name: "Side Plank" })];

  const content = lib.handoutContent("cal:12", D, lib.addDays(D, 6));
  assert.deepEqual(content.days.map((d) => d.date), [D, lib.addDays(D, 2)], "rest days and days out of range are left out");
  assert.deepEqual(content.exercises.map((e) => e.name), ["Goblet Squat", "Calf Raise", "Typed In Lift"], "each exercise once");
  assert.equal(content.exercises[0].text, STEPS);
  assert.equal(content.exercises[0].image, "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg");
  assert.equal(content.exercises[1].text, "", "an unapproved draft does not print");
  assert.equal(content.exercises[1].image, "https://example.com/calf.jpg", "the gym's own picture");

  const m = { type: "handout", targetId: "cal:12", who: "Pat <Reyes>", start: D, end: lib.addDays(D, 6), how: true, checked: true };
  const doc = lib.handoutDocument(m, content);
  assert.ok(doc.startsWith("<!doctype html>"));
  assert.ok(doc.includes("Pat &lt;Reyes&gt;") && doc.includes("Knee &lt;strength&gt;") && !doc.includes("<strength>"), "names are escaped");
  assert.ok(doc.includes("Tuesday, December 8") && doc.includes("Verify Physio") && doc.includes("Erin Coach"));
  assert.ok(doc.includes("Hold the weight at your chest") && !doc.includes("DRAFT ONLY"));
  assert.ok(doc.includes("From your coach:</b> Chest up"));
  assert.ok(doc.includes("Ask your coach to show you this one."), "no description and no cues");
  assert.ok(doc.includes("Slow down") && doc.includes("3 x 10"));
  assert.ok(doc.includes("Print or save as PDF") && doc.includes("@media print"));
  assert.ok(!lib.handoutDocument(Object.assign({}, m, { how: false }), content).includes("How to do each exercise"));

  // The dialog says what will print and what is missing.
  state.modal = m;
  let html = lib.handoutHtml(m);
  assert.ok(html.includes("2 days with a workout, 3 different exercises."));
  assert.ok(html.includes("2 of 3 have no approved description") && html.includes("Calf Raise, Typed In Lift"));
  lib.setHandoutDates(lib.addDays(D, 3), null);
  assert.equal(state.modal.end, lib.addDays(D, 6));
  lib.setHandoutDates(lib.addDays(D, 20), null);
  assert.equal(state.modal.end, lib.addDays(D, 20), "the last day never comes before the first");
  html = lib.handoutHtml(state.modal);
  assert.ok(html.includes("No workouts in those dates.") && /disabled[^>]*onclick="makeHandout\(\)"/.test(html));
  state.modal = null;
}

// ---- Search looks at names first, then saved descriptions ----
{
  state.gymContext.handouts_enabled = true;
  state.descriptions = {
    rows: {
      1: { exercise_id: 1, text: STEPS, draft: "", image_url: "", image_mid_url: "", image_end_url: "" },
      2: { exercise_id: 2, text: "1. Stand tall and squat down a little.\nKeep in mind: knees stay over the toes.", draft: "", image_url: "", image_mid_url: "", image_end_url: "" },
      5: { exercise_id: 5, text: "", draft: "1. Lie on your side and lift your hips.", image_url: "", image_mid_url: "", image_end_url: "" }
    },
    aiReady: true, used: 0, cap: 3
  };
  const visible = state.serverExercises.filter((e) => !e.hidden);
  assert.deepEqual(lib.filterExercisesByQuery(visible, "squat").rows.map((e) => e.name), ["Goblet Squat"], "a name match keeps description hits out");
  assert.equal(lib.filterExercisesByQuery(visible, "squat").fromDescriptions, false);
  assert.deepEqual(lib.filterExercisesByQuery(visible, "heels stay down").rows.map((e) => e.name), ["Goblet Squat"]);
  assert.equal(lib.filterExercisesByQuery(visible, "heels stay down").fromDescriptions, true);
  assert.deepEqual(lib.filterExercisesByQuery(visible, "lift your hips").rows.map((e) => e.name), [], "a draft is not searched");

  const D = "2026-12-08";
  state.searchDay = D;
  state.searchQ = "squat";
  let pop = lib.searchPop(D);
  assert.ok(pop.includes("Goblet Squat") && !pop.includes("Calf Raise"));
  assert.ok(!pop.includes("No names match"));
  state.searchQ = "heels stay down";
  pop = lib.searchPop(D);
  assert.ok(pop.includes("Goblet Squat") && pop.includes("No names match. Showing exercises whose descriptions match."));
  assert.ok(!pop.includes("Calf Raise") && !pop.includes("Side Plank"));

  state.panelQ = "heels stay down";
  const panel = lib.libraryPanelHtml();
  assert.ok(panel.includes("Goblet Squat") && panel.includes("No names match. Showing exercises whose descriptions match."));
  state.panelQ = "squat";
  assert.ok(lib.libraryPanelHtml().includes("Goblet Squat") && !lib.libraryPanelHtml().includes("Calf Raise"));

  state.liftQ = "heels stay down";
  state.managing = "All";
  assert.deepEqual(lib.exerciseRows().map((e) => e.name), ["Goblet Squat"]);
  assert.ok(lib.liftsView().includes("No names match. Showing exercises whose descriptions match."));
  state.liftQ = "squat";
  assert.deepEqual(lib.exerciseRows().map((e) => e.name), ["Goblet Squat"]);

  state.gymContext.handouts_enabled = false;
  assert.deepEqual(lib.filterExercisesByQuery(visible, "heels stay down").rows.map((e) => e.name), [], "descriptions are searched only when handouts are on");
  state.gymContext.handouts_enabled = true;
  state.searchDay = null;
  state.searchQ = "";
  state.panelQ = "";
  state.liftQ = "";
}

console.log("handouts ui tests passed");
})().catch((err) => { console.error(err); process.exit(1); });
