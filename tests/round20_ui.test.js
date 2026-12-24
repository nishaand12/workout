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
  navigator: { language: "en-CA" },
  fetch: async () => { throw new Error("unexpected fetch"); },
  addEventListener() {}, removeEventListener() {}
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const source = fs.readFileSync("app/static/js/build-order.js", "utf8") + "\n" + fs.readFileSync("app/static/js/wourkout.js", "utf8") + `
globalThis.__lib = { state, noteHist, historyPanelHtml, askHistoryRestore, restoreHistory, renderContactGate, questionEditorHtml };
`;
vm.runInContext(source, sandbox, { filename: "wourkout.js" });
const lib = sandbox.__lib;
const state = lib.state;

state.calendars = { a: { "2026-12-01": { title: "One", items: [] } } };
lib.noteHist("Added squat");
state.calendars = { a: { "2026-12-01": { title: "Two", items: [] } } };
lib.noteHist("Renamed workout");
const panel = lib.historyPanelHtml();
assert.ok(panel.includes("askHistoryRestore(0)") && panel.includes("Renamed workout"));
lib.askHistoryRestore(1);
assert.equal(state.modal.type, "confirm");
assert.ok(state.modal.body.includes("Renamed workout") || state.modal.title.includes("Discard"));
lib.restoreHistory(1);
assert.equal(state.calendars.a["2026-12-01"].title, "One");
assert.ok(!lib.historyPanelHtml().includes("Renamed workout"));
assert.ok(lib.historyPanelHtml().includes("Added squat"));

const gate = lib.renderContactGate();
assert.ok(gate.includes("Can we contact you?") && gate.includes("stay off"));

lib.state.modal = { type: "question", text: "", note: "", answer_type: "text", required: true, scale_min: 1, scale_max: 10, scale_low: "", scale_high: "" };
const editor = lib.questionEditorHtml(lib.state.modal);
assert.ok(editor.includes("Optional detail for the athlete"));
assert.ok(!editor.includes("Count naps too"));

console.log("round 20 ui tests passed");
