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
globalThis.__lib = { state, addUserRecord, sendAthleteInvite, handleForgotPassword, renderAuth: typeof renderAuthGate === "function" ? renderAuthGate : null, calendarsView, newCalendarCode, createJoinCode, modalHtml, initAuth };
globalThis.__setApi = (fn) => { api = fn; };
`;
vm.runInContext(source, sandbox, { filename: "wourkout.js" });
const lib = sandbox.__lib;
const state = lib.state;
const plain = (value) => JSON.parse(JSON.stringify(value));

(async () => {
let calls = [];
let handler = () => undefined;
sandbox.__setApi(async (method, url, body) => {
  calls.push({ method, url, body });
  const out = await handler(method, url, body);
  return out === undefined ? (method === "GET" ? [] : {}) : out;
});
const posts = (url) => calls.filter((c) => c.method === "POST" && c.url === url);

state.role = "coach";
state.auth = { user: { id: 1, gym_id: 3, roles: ["coach"] }, token: "t", isAuthenticated: true };
const team = (id, name, coach) => ({ id, name, coach_id: coach || 1 });
const context = () => ({
  gym_id: 3, teams: [team(5, "Team")], athletes: [], coaches: [], items: [], workouts: [],
  calendars: [{ id: 7, name: "Fall", athlete_ids: [], athlete_names: [] }, { id: 8, name: "Spring", athlete_ids: [], athlete_names: [] }],
  codes: [{ id: 70, kind: "calendar", code: "FALL22", calendar_id: 7, team_id: 5, team_name: "Team" }, { id: 71, kind: "team", code: "TEAM22", team_id: 5 }]
});
state.gymContext = context();

// ---- Two quick clicks on Add add one athlete ----
{
  handler = (method, url) => {
    if (url === "/api/gym/context") return context();
    if (url === "/api/gym/athletes") return new Promise((done) => setTimeout(() => done({ user: { id: 9, name: "Ava Lee", email: "ava@example.com" }, temporary_password: "ABCDE23456", invite_message: "Sent." }), 5));
  };
  state.userTab = "athletes";
  state.toolForm = { first: "Ava", last: "Lee", email: "ava@example.com" };
  await Promise.all([lib.addUserRecord(), lib.addUserRecord()]);
  assert.equal(posts("/api/gym/athletes").length, 1);
  assert.equal(state.toolForm.addingUser, false);
  assert.ok(lib.modalHtml().includes("ABCDE23456"));

  // Someone who already had an account: say why there is no password.
  handler = (method, url) => url === "/api/gym/context" ? context() : url === "/api/gym/athletes" ? { user: { id: 9, name: "Ava Lee" }, temporary_password: null, invite_message: null } : undefined;
  state.toolForm = { first: "Ava", email: "ava@example.com" };
  await lib.addUserRecord();
  assert.ok(lib.modalHtml().includes("already had an account"));
  state.modal = null;
}

// ---- The server turned away a repeat, and Send invite sends once per click ----
{
  handler = (method, url) => url === "/api/gym/context" ? context() : url === "/api/gym/athletes" ? { user: { id: 9, name: "Ava Lee" }, temporary_password: null, invite_status: "just_added", invite_message: "Added a moment ago." } : undefined;
  state.toolForm = { first: "Ava", email: "ava@example.com" };
  await lib.addUserRecord();
  assert.ok(lib.modalHtml().includes("Already added") && lib.modalHtml().includes("Added a moment ago."));
  state.modal = null;
  handler = () => ({ status: "waiting", message: "Sent a moment ago." });
  await Promise.all([lib.sendAthleteInvite(9), lib.sendAthleteInvite(9)]);
  assert.equal(posts("/api/gym/athletes/9/invite").length, 1);
  assert.ok(lib.modalHtml().includes("Sent a moment ago."));
  state.modal = null;
}

// ---- A join code for each calendar ----
{
  const html = lib.calendarsView();
  const [fall, spring] = [html.indexOf("Fall"), html.indexOf("Spring")];
  assert.ok(html.indexOf("FALL22") > fall && html.indexOf("FALL22") < spring, "the code is on its own calendar's row");
  assert.ok(!html.includes("TEAM22"));
  calls = [];
  await lib.newCalendarCode(8);
  assert.deepEqual(plain(posts("/api/join-codes")[0].body), { kind: "calendar", calendar_id: 8, team_id: 5 });

  // With several groups, ask which.
  state.gymContext = Object.assign(context(), { teams: [team(5, "Team"), team(6, "Team"), team(9, "Other coach's", 2)] });
  calls = [];
  lib.newCalendarCode(8);
  assert.equal(posts("/api/join-codes").length, 0);
  assert.deepEqual(plain(state.modal.fields[0].options), ["Team (1)", "Team (2)"]);
  await state.modal.onSave({ team: "Team (2)" });
  assert.equal(posts("/api/join-codes")[0].body.team_id, 6);
}

// ---- Forgot password goes to wourkout, whether or not Supabase is loaded ----
{
  calls = [];
  sandbox.window.supabaseClient = { auth: { resetPasswordForEmail: () => { throw new Error("not this way"); } } };
  const real = sandbox.document.getElementById;
  sandbox.document.getElementById = (id) => id === "forgot-email" ? { value: " jo@example.com " } : real(id);
  handler = () => ({ message: "On its way." });
  state.auth.mode = "forgot";
  await lib.handleForgotPassword();
  assert.deepEqual(plain(posts("/api/auth/reset-password-request")[0].body), { email: "jo@example.com" });
  assert.deepEqual([state.auth.mode, state.auth.success, state.auth.identityDraft], ["login", "On its way.", "jo@example.com"]);
  handler = () => { throw new Error("The email could not be sent."); };
  state.auth.mode = "forgot";
  await lib.handleForgotPassword();
  assert.deepEqual([state.auth.mode, state.auth.error, state.auth.success], ["forgot", "The email could not be sent.", ""]);
  sandbox.document.getElementById = real;
}

console.log("round 22 ui tests passed");
process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
