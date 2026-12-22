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
  state, item, ensureDay, dayCol, modalHtml, undo, openGymFeatures, setGymFeature,
  pictureSrc, descriptionPictures, keepDescription, openDescriptionRow, saveDescriptionRow, descriptionsHtml,
  handoutContent, handoutHowHtml,
  quickAddOn, openQuickAdd, readQuickAdd, addQuickItems, quickItem, quickDoseText, toggleQuickListening, closeQuickAdd, pickQuickMatch
};
globalThis.__setApi = (fn) => { api = fn; };
`;
vm.runInContext(source, sandbox, { filename: "wourkout.js" });
const lib = sandbox.__lib;
const state = lib.state;
const plain = (value) => JSON.parse(JSON.stringify(value));

(async () => {
const calls = [];
let answer = () => ({});
sandbox.__setApi(async (method, url, body) => {
  calls.push({ method, url, body });
  // Only the two features under test are answered; a day saving itself in the background gets nothing.
  if (!/^\/api\/(build\/quick-add|handouts)/.test(url)) return method === "GET" ? [] : {};
  return answer(method, url, body);
});

state.role = "coach";
state.gymContext = { handouts_enabled: true, ai_drafts_ready: true, quick_add_enabled: true, athletes: [], calendars: [{ id: 11, name: "Fall block", athlete_ids: [], athlete_names: [] }] };
state.athleteId = "cal:11";
state.calendars = { "cal:11": {} };
state.calendarLoaded = { "cal:11": true };
state.calendarRanges = { "cal:11": [{ start: "2000-01-01", end: "2099-12-31" }] };
state.serverExercises = [
  { id: 1, name: "Back Squat", category: "Strength", default_sets: 3, default_reps: "8", video_url: "https://youtu.be/dQw4w9WgXcQ" },
  { id: 2, name: "Push Up", category: "Strength", default_sets: 2, default_reps: "12", default_notes: "Chest to floor" },
  { id: 3, name: "Bridge", category: "Strength", video_url: "" }
];
const D = "2027-05-03";

// ---- 1. Picture links: three per exercise, and share links become picture addresses ----
{
  assert.equal(lib.pictureSrc("https://example.com/a.jpg"), "https://example.com/a.jpg");
  assert.equal(lib.pictureSrc("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing"), "https://drive.google.com/thumbnail?id=1AbCdEfGhIjKlMnOp&sz=w1000");
  assert.equal(lib.pictureSrc("https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp"), "https://drive.google.com/thumbnail?id=1AbCdEfGhIjKlMnOp&sz=w1000");
  assert.equal(lib.pictureSrc("https://drive.google.com/uc?export=view&id=1AbCdEfGhIjKlMnOp"), "https://drive.google.com/thumbnail?id=1AbCdEfGhIjKlMnOp&sz=w1000");
  assert.equal(lib.pictureSrc("https://www.dropbox.com/s/abc/squat.jpg?dl=0"), "https://www.dropbox.com/s/abc/squat.jpg?raw=1");
  assert.equal(lib.pictureSrc("javascript:alert(1)"), "", "only https links load");
  assert.equal(lib.pictureSrc("http://example.com/a.jpg"), "");

  state.descriptions = { rows: {}, aiReady: true, used: 0, cap: 100 };
  lib.keepDescription({ exercise_id: 1, text: "Sit back.", image_url: "https://example.com/start.jpg", image_mid_url: "", image_end_url: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view" });
  lib.keepDescription({ exercise_id: 2, text: "", image_url: "", image_mid_url: "https://example.com/mid.jpg", image_end_url: "" });
  assert.deepEqual(plain(lib.descriptionPictures(state.descriptions.rows[1])), [
    { src: "https://example.com/start.jpg", label: "Start" },
    { src: "https://drive.google.com/thumbnail?id=1AbCdEfGhIjKlMnOp&sz=w1000", label: "End" }
  ]);

  // The editor shows three boxes and saves all three.
  state.modal = { type: "descriptions", loading: false, q: "", show: "all", open: null, text: "", busy: "", bulk: null };
  lib.openDescriptionRow(1);
  let html = lib.descriptionsHtml(state.modal);
  ["Start picture link", "Middle picture link", "End picture link"].forEach((label) => assert.ok(html.includes(label), label));
  assert.ok(html.includes('value="https://example.com/start.jpg"'));
  state.modal.imageMid = " https://example.com/middle.jpg ";
  answer = (method, url, body) => Object.assign({ exercise_id: 1, draft: "" }, body);
  await lib.saveDescriptionRow();
  const sent = calls[calls.length - 1];
  assert.equal(sent.url, "/api/handouts/descriptions/1");
  assert.deepEqual(plain(sent.body), { text: "Sit back.", image_url: "https://example.com/start.jpg", image_mid_url: "https://example.com/middle.jpg", image_end_url: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view" });
  assert.equal(state.descriptions.rows[1].image_mid_url, "https://example.com/middle.jpg");
  state.modal = null;

  // The handout prints every picture a description has, each with its label.
  const day = lib.ensureDay(D);
  day.items = [lib.item({ name: "Back Squat" }), lib.item({ name: "Push Up" }), lib.item({ name: "Bridge" })];
  const content = lib.handoutContent("cal:11", D, D);
  assert.deepEqual(content.exercises[0].images.map((pic) => pic.label), ["Start", "Middle", "End"]);
  assert.equal(content.exercises[0].image, "https://example.com/start.jpg");
  assert.deepEqual(plain(content.exercises[1].images), [{ src: "https://example.com/mid.jpg", label: "Middle" }]);
  assert.deepEqual(plain(content.exercises[2].images), [], "no links and no video: no picture");
  html = lib.handoutHowHtml(content.exercises[0]);
  assert.ok(html.includes('class="how wide"') && html.includes('class="pic n3"'));
  ["Start", "Middle", "End"].forEach((label) => assert.ok(html.includes(`<figcaption>${label}</figcaption>`), label));
  html = lib.handoutHowHtml(content.exercises[1]);
  assert.ok(html.includes('class="how"') && !html.includes("figcaption"), "one picture keeps the side layout, with no label");
  assert.ok(!lib.handoutHowHtml(content.exercises[2]).includes("<img"));

  // With no links of its own, the video's preview picture still prints.
  state.descriptions.rows[1] = { exercise_id: 1, text: "Sit back.", image_url: "", image_mid_url: "", image_end_url: "" };
  const fallback = lib.handoutContent("cal:11", D, D).exercises[0];
  assert.deepEqual(plain(fallback.images), [{ src: "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg", label: "" }]);
  // An older caller that passes only `image` still gets its picture.
  assert.ok(lib.handoutHowHtml({ name: "X", text: "", cues: "", video: "", image: "https://example.com/x.jpg" }).includes("https://example.com/x.jpg"));
  day.items = [];
}

// ---- 2. Quick add: shown only in a gym that has it turned on ----
{
  lib.ensureDay(D);
  assert.ok(lib.dayCol(D).includes("openQuickAdd('" + D + "'"));
  state.gymContext.quick_add_enabled = false;
  assert.ok(!lib.dayCol(D).includes("openQuickAdd("));
  lib.openQuickAdd(D);
  assert.ok(!state.modal, "it does not open in a gym without it");
  state.gymContext.quick_add_enabled = true;
}

// ---- 3. Quick add: what was understood is shown first, and only known exercises are added ----
{
  const day = lib.ensureDay(D);
  day.items = [lib.item({ name: "Bridge", letter: "A" })];
  lib.openQuickAdd(D);
  assert.equal(state.modal.type, "quick");
  let html = lib.modalHtml();
  assert.ok(html.includes("Read it") && !html.includes("addQuickItems()"), "nothing to add before it is read");
  assert.ok(!html.includes("toggleQuickListening"), "no microphone button where the browser cannot listen");

  await lib.readQuickAdd();
  assert.equal(calls.filter((c) => c.url === "/api/build/quick-add").length, 0, "an empty box asks nothing");

  state.modal.text = "back squat 5 sets of 5 at 100 rest 90, push ups 8 6 4 slow, and a zercher carry";
  answer = () => ({ used: 3, cap: 200, items: [
    { name: "Back Squat", known: true, said: "back squat", sets: "5", reps: "5", load: "100", rest: "90s", time: "", distance: "", intensity: "8", intensity_kind: "rpe", tempo: "", note: "" },
    { name: "Push Up", known: true, said: "push ups", sets: "", reps: "8, 6, 4", load: "", rest: "", time: "", distance: "", intensity: "", intensity_kind: "", tempo: "", note: "Slow on the way down" },
    { name: "Zercher carry", known: false, said: "zercher carry", sets: "3", reps: "", load: "", rest: "", time: "", distance: "20 m", intensity: "", intensity_kind: "", tempo: "", note: "" }
  ] });
  await lib.readQuickAdd();
  assert.deepEqual(plain(calls[calls.length - 1].body), { text: state.modal.text });
  assert.deepEqual(day.items.map((it) => it.name), ["Bridge"], "reading adds nothing");
  html = lib.modalHtml();
  assert.ok(html.includes("5 x 5 · load 100 · RPE 8 · rest 90s"), html);
  assert.ok(html.includes("Not in your library"));
  assert.ok(html.includes("Apply this plan"));
  assert.ok(html.includes("197 of today's 200 quick adds left"));
  assert.deepEqual(state.modal.items.map((row) => row.on), [true, true, false]);

  const undoBefore = state.undo.length;
  lib.addQuickItems();
  assert.equal(state.modal, null);
  assert.deepEqual(day.items.map((it) => it.name), ["Bridge", "Back Squat", "Push Up"]);
  const squat = day.items[1];
  assert.equal(squat.sets, 5);
  assert.deepEqual(plain(squat.reps), ["5", "5", "5", "5", "5"]);
  assert.deepEqual(plain(squat.loads), ["100", "100", "100", "100", "100"]);
  assert.deepEqual(plain(squat.rests), ["90", "90", "90", "90", "90"]);
  assert.equal(squat.intensityKind, "rpe");
  assert.deepEqual(plain(squat.intensities), ["8", "8", "8", "8", "8"]);
  assert.ok(["load", "rest", "intensity"].every((key) => squat.props.includes(key)));
  assert.equal(squat.videoUrl, "https://youtu.be/dQw4w9WgXcQ", "the library's own values come along");
  const push = day.items[2];
  assert.equal(push.sets, 3, "three rep counts make three sets");
  assert.deepEqual(plain(push.reps), ["8", "6", "4"]);
  assert.equal(push.note, "Slow on the way down", "the approved plan's note is what lands on the day");
  assert.notEqual(squat.letter, "A", "new exercises take the next letters");
  assert.notEqual(push.letter, squat.letter);
  assert.equal(state.undo.length, undoBefore + 1, "one step to undo");
  assert.ok(state.history[0].text.includes("Quick add: added 2 items"));
  lib.undo();
  assert.deepEqual(lib.ensureDay(D).items.map((it) => it.name), ["Bridge"]);
}

// ---- 4. Quick add: a row can be left out, and with nothing said the library's defaults stand ----
{
  const day = lib.ensureDay(D);
  day.items = [];
  lib.openQuickAdd(D);
  state.modal.text = "squat and push up";
  const blank = { said: "", sets: "", reps: "", load: "", rest: "", time: "", distance: "", intensity: "", intensity_kind: "", tempo: "", note: "" };
  answer = () => ({ used: 4, cap: 200, items: [Object.assign({ name: "Back Squat", known: true }, blank), Object.assign({ name: "Push Up", known: true }, blank)] });
  await lib.readQuickAdd();
  state.modal.items[1].on = false;
  assert.ok(lib.modalHtml().includes("Apply this plan"));
  lib.addQuickItems();
  assert.deepEqual(day.items.map((it) => [it.name, it.sets, it.reps.join()]), [["Back Squat", 3, "8,8,8"]]);

  // A failed read says so and leaves the box as it was.
  lib.openQuickAdd(D);
  state.modal.text = "squat";
  answer = (method, url) => { if (url === "/api/build/quick-add") throw new Error("This gym has used today's 200 quick adds. More are available tomorrow."); return {}; };
  await lib.readQuickAdd();
  assert.equal(state.modal.busy, false);
  assert.equal(state.modal.items, null);
  assert.ok(state.toast.includes("used today's 200 quick adds"));
  lib.closeQuickAdd();
}

// ---- 4b. Quick add: the change plan can name the workout, set letters, add a chain, and wait for a pick ----
{
  const day = lib.ensureDay(D);
  day.items = [lib.item({ name: "Bridge", letter: "A" })];
  day.title = "";
  state.chains = [{ id: 9, name: "Lower Warm Up", kind: "Warm up", hidden: false, members: [
    { exercise_id: 3, sets: "2", reps: "8", notes: "" }
  ] }];
  lib.openQuickAdd(D);
  state.modal.text = "call it Lower body, A lower warm up, B back squat last two at 7-8, and squat";
  answer = () => ({ title: "Lower body", used: 5, cap: 200, items: [
    { name: "Lower Warm Up", known: true, kind: "chain", id: 9, said: "lower warm up", letter: "A", matched_by: "name", candidates: [], sets: "", reps: "", load: "", rest: "", time: "", distance: "", intensity: "", intensity_kind: "", tempo: "", note: "" },
    { name: "Back Squat", known: true, kind: "exercise", id: 1, said: "back squat", letter: "B", matched_by: "name", candidates: [], sets: "5", reps: "5", load: "100", rest: "", time: "", distance: "", intensity: ", , , 7-8, 7-8", intensity_kind: "rpe", tempo: "", note: "" },
    { name: "squat", known: false, kind: "exercise", id: 0, said: "squat", letter: "", matched_by: "", candidates: [{ kind: "exercise", id: 1, name: "Back Squat" }, { kind: "exercise", id: 2, name: "Push Up" }], sets: "3", reps: "8", load: "", rest: "", time: "", distance: "", intensity: "", intensity_kind: "", tempo: "", note: "" }
  ] });
  await lib.readQuickAdd();
  let html = lib.modalHtml();
  assert.ok(html.includes("Workout name") && html.includes("Lower body"));
  assert.ok(html.includes("Chain") && html.includes("Lower Warm Up"));
  assert.ok(html.includes("Several library items match"));
  assert.ok(html.includes("Apply this plan"));
  assert.deepEqual(state.modal.items.map((row) => row.on), [true, true, false]);
  lib.pickQuickMatch(2, "exercise:1");
  assert.equal(state.modal.items[2].known, true);
  assert.equal(state.modal.items[2].name, "Back Squat");
  lib.addQuickItems();
  assert.equal(day.title, "Lower body");
  assert.deepEqual(day.items.map((it) => it.name), ["Bridge", "Bridge", "Back Squat", "Back Squat"]);
  const chainRows = day.items.filter((it) => it.chainName === "Lower Warm Up");
  assert.equal(chainRows.length, 1);
  assert.equal(chainRows[0].letter, "A");
  const dosed = day.items.filter((it) => it.name === "Back Squat" && it.letter === "B")[0];
  assert.deepEqual(plain(dosed.intensities), ["", "", "", "7-8", "7-8"]);
  assert.equal(dosed.intensityKind, "rpe");
  const picked = day.items.filter((it) => it.name === "Back Squat" && it.letter !== "B")[0];
  assert.equal(picked.letter, "C", "an exercise with no letter said takes the next free letter after the named ones");
}

// ---- 5. Listening: speech lands in the box after what was typed ----
{
  let ear = null;
  sandbox.webkitSpeechRecognition = function Ear() { ear = this; this.start = () => { this.started = true; }; this.stop = () => { this.stopped = true; if (this.onend) this.onend(); }; };
  lib.openQuickAdd(D);
  state.modal.text = "bridge 2 sets of 10";
  assert.ok(lib.modalHtml().includes("toggleQuickListening()"));
  lib.toggleQuickListening();
  assert.ok(ear.started && state.modal.listening);
  assert.equal(ear.lang, "en-CA");
  assert.ok(lib.modalHtml().includes("Stop listening"));
  const said = (final, text) => ({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: final })] });
  ear.onresult(said(false, "then back"));
  assert.equal(state.modal.text, "bridge 2 sets of 10 then back");
  ear.onresult(said(true, "then back squat"));
  assert.equal(state.modal.text, "bridge 2 sets of 10 then back squat");
  lib.toggleQuickListening();
  assert.ok(ear.stopped && !state.modal.listening);
  assert.equal(state.modal.text, "bridge 2 sets of 10 then back squat");
  // Closing the dialog stops the microphone.
  lib.toggleQuickListening();
  const second = ear;
  lib.closeQuickAdd();
  assert.ok(second.stopped && state.modal === null);
  delete sandbox.webkitSpeechRecognition;
}

// ---- 6. The app owner turns quick add on per gym ----
{
  state.gymContext.gym_id = 4;
  state.gymContext.quick_add_enabled = false;
  let gyms = [{ id: 4, name: "Verify Physio", handouts_enabled: true, quick_add_enabled: false, drafts_used: 0, quick_adds_used: 3 }];
  sandbox.__setApi(async (method, url, body) => {
    calls.push({ method, url, body });
    if (method === "PUT") gyms = [Object.assign({}, gyms[0], body)];
    return method === "PUT" ? gyms[0] : gyms;
  });
  await lib.openGymFeatures();
  const html = lib.modalHtml();
  assert.ok(html.includes("setGymFeature(4, 'quick_add_enabled'") && html.includes("setGymFeature(4, 'handouts_enabled'"));
  assert.ok(html.includes("3 quick adds today"));
  await lib.setGymFeature(4, "quick_add_enabled", true);
  assert.deepEqual(plain(calls[calls.length - 1].body), { quick_add_enabled: true }, "only the switch that was flipped is sent");
  assert.equal(state.gymContext.quick_add_enabled, true, "their own gym changes at once");
  assert.equal(state.gymContext.handouts_enabled, true);
  assert.ok(state.toast.includes("Quick add on for Verify Physio"));
  state.gymContext.ai_drafts_ready = false;
  await lib.setGymFeature(4, "quick_add_enabled", true);
  assert.equal(state.gymContext.quick_add_enabled, false, "on for the gym, but no AI service: still not shown");
  state.modal = null;
}

console.log("round 19 ui tests passed");
})().catch((err) => { console.error(err); process.exit(1); });
