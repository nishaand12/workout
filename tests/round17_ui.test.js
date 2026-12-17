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
  state, item, ensureDay, dayExerciseHtml, itemNotes, workoutToDayItems, fromCatalog, lockedItems, entryListHtml,
  questionnaireEntryHtml, answerQuestion, questionnaireDone, scaleAnswer, answerLabel, questionObjects,
  openPreview, previewHtml, previewPickItem, pickPreviewAthlete,
  openQuestionnaireEditor, editQuestionnaireQuestion, openQuestionEditor, closeQuestionEditor, questionEditorHtml,
  patchChildren, nextSetBox, takeRecurringRows, openRecurring, recurringHtml, saveRecurring, editRecurring, repeatLine,
  questionnaireEditorHtml, saveQuestion, setQuestionScale, setNotifFlag, notifFlagControl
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

const D = "2027-04-05";
const QUESTIONS = [
  { id: 1, text: "Sleep?", answer_type: "scale", note: "Count naps", scale_min: 0, scale_max: 5, scale_low: "Awful", scale_high: "Great" },
  { id: 2, text: "Anything else?", answer_type: "text", required: false }
];
state.auth = { isAuthenticated: true, token: "t", user: { id: 1, role: "coach", name: "Coach" } };
state.role = "coach";
state.view = "build";
state.gymContext = {
  athletes: [{ id: 5, name: "Ava", load_unit: "lbs" }, { id: 6, name: "Ben", load_unit: "kg" }],
  calendars: [{ id: 11, name: "Shared", athlete_ids: [5, 6], athlete_names: ["Ava", "Ben"] }]
};
state.athleteId = "cal:11";
state.calendars = { "cal:11": {} };
state.calendarLoaded = { "cal:11": true };
state.calendarRanges = { "cal:11": [{ start: "2000-01-01", end: "2099-12-31" }] };
state.serverExercises = [{ id: 9, name: "Check-in", category: "Questionnaire", questions: QUESTIONS, gym_id: 3 }];
state.questionBank = QUESTIONS.map((q) => Object.assign({}, q));

const saved = (id, name, category, notes, questions) => ({
  id, exercise_id: id, prescribed_sets: 2, target_reps: "5,5", target_weight: "100,105", notes, superset_group: "A", order_index: id,
  exercise: { id, name, category, questions: questions || [] }
});

// ---- Require response is kept with the day, and the coach always sees the whole day ----
{
  const form = lib.fromCatalog({ name: "Check-in", type: "questionnaire" });
  assert.equal(form.requireResponse, true);
  assert.ok(lib.itemNotes(form).includes("requireResponse"));
  form.requireResponse = false;
  assert.ok(!lib.itemNotes(form).includes("requireResponse"));
  form.requireResponse = true;
  const [back] = lib.workoutToDayItems({ exercises: [saved(1, "Check-in", "Questionnaire", lib.itemNotes(form), QUESTIONS)] });
  assert.equal(back.requireResponse, true, "it comes back from the server");
  const [older] = lib.workoutToDayItems({ exercises: [saved(1, "Check-in", "Questionnaire", "", QUESTIONS)] });
  assert.equal(older.requireResponse, false, "a day saved before this does not start locking athletes out");

  const day = lib.ensureDay(D);
  day.items = [form, lib.item({ name: "Squat" }), lib.item({ name: "Bench" })];
  const html = lib.dayExerciseHtml(D, day);
  assert.ok(html.includes("Squat") && html.includes("Bench"));
}

// ---- The athlete sees what is below it faded, until it is answered ----
const items = lib.workoutToDayItems({ exercises: [
  saved(1, "Warm up", "Strength", "Flags:dose2"),
  saved(2, "Check-in", "Questionnaire", "Flags:requireResponse", QUESTIONS),
  saved(3, "Squat", "Strength", "Flags:dose2"),
  Object.assign(saved(4, "Row", "Strength", "Flags:dose2"), { chain_instance: "c1", chain_name: "Finisher", chain_athlete_open: true }),
  saved(5, "Cooldown", "Notes", "Walk home")
] });
{
  state.calendars["u5"] = { [D]: { date: D, items } };
  state.entryAthlete = "u5";
  state.entryItem = items[2].id;
  let html = lib.entryListHtml("u5", D, items, "athlete");
  assert.ok(!html.includes("is-locked"), "a coach logging for an athlete is not locked out");
  state.role = "athlete";
  html = lib.entryListHtml("u5", D, items, "athlete");
  assert.equal((html.match(/entry-ex is-locked/g) || []).length, 2, "the lift and the chain's lift");
  assert.ok(html.includes("Finish Check-in to unlock") && html.includes("Squat"));
  assert.ok(!html.includes("<input"), "nothing below it can be typed in");
  assert.ok(!html.includes("Complete all sets in this chain"));
  assert.ok(html.includes("Walk home"), "a note stays readable");
  assert.ok(html.indexOf("Warm up") < html.indexOf("Finish Check-in"), "what comes first stays open");
  // Only the required question has to be answered.
  lib.answerQuestion("u5:" + D + ":" + items[1].id, "q1", "0", D, items[1].id, 0);
  html = lib.entryListHtml("u5", D, items, "athlete");
  assert.ok(!html.includes("is-locked") && !html.includes("unlock the rest"));
  assert.ok(html.includes("<input") && html.includes("Complete all sets in this chain"));
  state.role = "coach";
  state.logs = {};
}

// ---- How a question is asked: its note, its own scale, and an optional answer ----
{
  const form = items[1];
  const key = "u5:" + D + ":" + form.id;
  const html = lib.questionnaireEntryHtml("u5", D, form);
  assert.ok(html.includes("Count naps") && html.includes("0 = Awful") && html.includes("5 = Great"));
  assert.equal((html.match(/aria-pressed="false"/g) || []).length, 6, "0 to 5");
  assert.equal((html.match(/>Optional</g) || []).length, 1);
  assert.equal(lib.answerLabel(QUESTIONS[0]), "0-5 scale");
  assert.equal(lib.answerLabel({ answer_type: "scale" }), "1-10 scale");
  assert.equal(lib.answerLabel(QUESTIONS[1]), "Free text, optional");

  // A long scale is typed. Only a whole number on it counts.
  const wide = Object.assign({}, form, { questions: [{ id: 3, text: "Effort?", answer_type: "scale", scale_min: 0, scale_max: 100 }] });
  assert.ok(lib.questionnaireEntryHtml("u5", D, wide).includes('type="number" step="1" min="0" max="100"'));
  assert.equal(lib.scaleAnswer(" 70 ", 0, 100), "70");
  assert.equal(lib.scaleAnswer("101", 0, 100), null);
  assert.equal(lib.scaleAnswer("7.5", 0, 100), null);
  assert.equal(lib.scaleAnswer("", 0, 100), "");

  // With nothing required there is a button, so it can be finished without writing anything.
  const loose = Object.assign({}, form, { questions: [QUESTIONS[1]] });
  assert.ok(lib.questionnaireEntryHtml("u5", D, loose).includes("toggleExerciseComplete("));
  assert.equal(lib.questionnaireDone(loose, {}), false);
  assert.equal(lib.questionnaireDone(loose, { q2: "Sore" }), true);
  assert.ok(!state.logs[key]);
}

// ---- The preview shows what the athlete entered, and cannot change it ----
{
  state.calendars["cal:11"][D] = Object.assign(lib.ensureDay(D), { items, savedWorkoutId: 77, savedFor: "cal:11" });
  const sets = (weId, number, athlete, completed) => ({ workout_exercise_id: weId, set_number: number, weight: 0, reps: 0, completed, details: JSON.stringify({ athlete }) });
  answers["GET /api/sessions/active/77"] = (body, url) => url.includes("user_id=5") ? { id: 1, set_logs: [
    sets(2, 1, { q1: "4" }, true), sets(3, 1, { w: "222", r: "5" }, true), sets(3, 2, {}, false)
  ] } : null;
  lib.openPreview(D);
  assert.ok(lib.previewHtml().includes("Loading what they logged"));
  await settle();
  let html = lib.previewHtml();
  assert.ok(html.includes("1 of 4 done"), html);
  assert.ok(html.includes("Ava") && html.includes("Ben"), "a shared calendar asks whose to show");
  const asked = calls.filter((c) => c.url.startsWith("/api/sessions/"));
  assert.equal(asked.length, 1, "drawing the preview again does not ask again");
  assert.ok(asked[0].url.includes("peek=true"));

  lib.previewPickItem(2);
  html = lib.previewHtml();
  assert.ok(html.includes('preview-box typed">222<') && html.includes('preview-box">105<'));
  assert.ok(html.includes("1 of 2 sets done") && html.includes("LBS"), html);
  assert.ok(!html.includes("<input") && !/>\s*(✓ )?Complete/.test(html));
  lib.previewPickItem(1);
  html = lib.previewHtml();
  assert.ok(html.includes('preview-answer">4<') && html.includes("No answer") && html.includes("✓ Done"));

  lib.pickPreviewAthlete("6");
  lib.previewHtml();
  await settle();
  state.preview.mode = "list";
  assert.ok(lib.previewHtml().includes("Not started"));
  assert.deepEqual(Object.keys(state.logs), [], "looking leaves Workout Entry alone");
  assert.ok(!calls.some((c) => c.url.startsWith("/api/sessions/") && c.method !== "GET"));
  state.preview = null;
}

// ---- Editing a question without leaving the questionnaire ----
{
  answers["GET /api/notifications/settings"] = () => ({ prefs: { flags: { 1: { op: "gte", value: "5" } }, questionnaire: { modes: {} } } });
  answers["PUT /api/notifications/questions/1/flag"] = (body) => ({ prefs: { flags: { 1: body }, questionnaire: { modes: {} } } });
  answers["PUT /api/questions/1"] = (body) => Object.assign({ id: 1 }, body);
  state.view = "exercises";
  lib.openQuestionnaireEditor(9);
  await settle();
  assert.ok(lib.questionnaireEditorHtml(state.modal).includes('aria-label="Edit question 1"'));
  lib.editQuestionnaireQuestion(0);
  await settle();
  const m = state.modal;
  assert.equal(m.type, "question");
  const html = lib.questionEditorHtml(m);
  assert.ok(html.includes("Count naps") && html.includes("Awful") && html.includes("Highest number"));
  m.text = "How was your sleep?";
  lib.setQuestionScale("scale_max", "3");
  assert.equal(m.flags[1].value, "3", "the red flag stays on the scale");
  lib.setQuestionScale("scale_max", "0");
  const before = calls.length;
  await lib.saveQuestion();
  assert.equal(calls.length, before, "a scale that goes nowhere is not sent");
  lib.setQuestionScale("scale_max", "3");
  await lib.saveQuestion();
  const sent = calls.find((c) => c.method === "PUT" && c.url === "/api/questions/1");
  assert.deepEqual([sent.body.scale_min, sent.body.scale_max, sent.body.note], [0, 3, "Count naps"]);
  assert.equal(state.modal.type, "questionnaire", "back to the questionnaire");
  assert.equal(state.modal.questions[0].text, "How was your sleep?");
  assert.equal(state.modal.questions[0].scale_max, 3);
  assert.equal(state.modal.questions.length, 2);
  state.modal = null;

  const control = (rule, range) => lib.notifFlagControl(Object.assign({ id: 1, text: "S", answer_type: "scale" }, range), rule);
  assert.ok(control(null, { scale_min: 1, scale_max: 10 }).includes("==='gte'?'8':'3'"));
  assert.ok(control({ op: "lte", value: "2" }, { scale_min: 0, scale_max: 5 }).includes("<option selected>2</option>"));
  assert.ok(control({ op: "lte", value: "20" }, { scale_min: 0, scale_max: 100 }).includes('type="number"'));
}

// ---- A redraw while logging keeps the boxes that are already there ----
{
  // Just enough of a page: elements with attributes, children and a value.
  const el = (name, attrs, kids) => {
    const node = {
      nodeType: 1, nodeName: name, attrs: Object.assign({}, attrs), kids: [], parent: null, value: (attrs || {}).value || "", type: "text",
      get id() { return this.attrs.id || ""; },
      get dataset() { return { keep: this.attrs["data-keep"], draft: this.attrs["data-draft"] }; },
      get defaultValue() { return this.attrs.value || ""; },
      get attributes() { return Object.keys(this.attrs).map((n) => ({ name: n, value: this.attrs[n] })); },
      getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; },
      hasAttribute(n) { return n in this.attrs; },
      setAttribute(n, v) { this.attrs[n] = v; },
      removeAttribute(n) { delete this.attrs[n]; },
      get firstChild() { return this.kids[0] || null; },
      get nextSibling() { return this.parent ? this.parent.kids[this.parent.kids.indexOf(this) + 1] || null : null; },
      removeChild(k) { this.kids.splice(this.kids.indexOf(k), 1); k.parent = null; },
      insertBefore(k, ref) {
        if (k.parent) k.parent.removeChild(k);
        this.kids.splice(ref ? this.kids.indexOf(ref) : this.kids.length, 0, k);
        k.parent = this;
      }
    };
    (kids || []).forEach((k) => node.insertBefore(k, null));
    return node;
  };
  const box = (key, value) => el("INPUT", { "data-focus": key, "data-keep": "", value });
  const weight = box("w", "100");
  const reps = box("r", "5");
  const squat = el("DIV", { "data-key": "squat", class: "open" }, [weight, reps]);
  const page = el("DIV", {}, [el("DIV", { class: "banner" }), squat]);
  weight.value = "120";
  reps.value = "6";
  sandbox.document.activeElement = reps;
  // The saved weight comes back, the banner goes, and a note arrives above, all while reps is being typed.
  lib.patchChildren(page, el("DIV", {}, [
    el("P", { class: "note" }),
    el("DIV", { "data-key": "squat", class: "open done" }, [box("w", "121"), box("r", "5")])
  ]));
  assert.deepEqual(page.kids.map((k) => k.nodeName), ["P", "DIV"]);
  assert.equal(page.kids[1], squat, "the exercise is the same one, not a copy");
  assert.equal(squat.attrs.class, "open done");
  assert.ok(squat.kids[0] === weight && squat.kids[1] === reps);
  assert.equal(weight.value, "121");
  assert.equal(reps.value, "6", "what is being typed stays");
  sandbox.document.activeElement = null;

  const moves = [];
  const boxes = ["a", "b"].map((n) => ({ focus: () => moves.push("focus " + n), select: () => {}, blur: () => moves.push("blur " + n) }));
  boxes.forEach((b) => { b.closest = () => ({ querySelectorAll: () => boxes }); });
  boxes.forEach((b) => lib.nextSetBox(b));
  assert.deepEqual(moves, ["focus b", "blur b"], "Enter goes on to the next box, and the last one closes the keyboard");
}

// ---- Questionnaires that repeat on a calendar ----
{
  const rule = { id: 4, calendar_id: 11, exercise_id: 9, name: "Check-in", frequency: "weekly", weekday: 1, start_date: D, end_date: "2027-05-05", placement: "end", require_response: true };
  assert.ok(lib.repeatLine(rule).startsWith("Every Monday, at the end, "));
  answers["GET /api/calendars"] = () => [Object.assign({}, state.gymContext.calendars[0], { recurring: [rule] })];
  answers["POST /api/calendars/11/recurring"] = (body) => Object.assign({ id: 4, name: "Check-in", days: 30 }, body);
  lib.openRecurring("cal:11");
  let html = lib.recurringHtml(state.modal);
  assert.ok(html.includes("Last day") && html.includes("Every day, rest days included"));
  const before = calls.length;
  await lib.saveRecurring();
  assert.equal(calls.length, before, "it has to have an end");
  state.modal.form.end_date = "2099-01-01";
  await lib.saveRecurring();
  const sent = calls.find((c) => c.method === "POST" && c.url === "/api/calendars/11/recurring").body;
  assert.deepEqual([sent.exercise_id, sent.frequency, sent.weekday, sent.placement, sent.require_response], [9, "daily", null, "start", true]);
  html = lib.recurringHtml(state.modal);
  assert.ok(html.includes("Every Monday") && html.includes("askStopRecurring(4)"), "then the list shows");
  lib.editRecurring(4);
  assert.equal(state.modal.form.weekday, 1);
  state.modal = null;

  // The server added one to the day that was just saved. The day here gets it, and ids still line up.
  const day = { items: [lib.item({ name: "Squat" })] };
  const row = (id, exercise_id, order_index, name, category) => ({ id, exercise_id, order_index, prescribed_sets: 1, target_reps: "1", notes: "", exercise: { id: exercise_id, name, category, questions: QUESTIONS } });
  const workout = { exercises: [row(51, 2, 1, "Squat", "Strength"), row(52, 9, 0, "Check-in", "Questionnaire")] };
  const rows = lib.takeRecurringRows(day, [{ exercise_id: 2 }], workout);
  assert.deepEqual(Array.from(rows, (r) => r.id), [51]);
  assert.deepEqual(Array.from(day.items, (it) => it.name), ["Check-in", "Squat"]);
  assert.equal(day.items[0].weId, 52);
}

console.log("round 17 ui tests passed");
process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
