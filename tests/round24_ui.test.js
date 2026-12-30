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
globalThis.__lib = { state, freshHealth, loadHealth, healthInNav, healthView, connectHealth, toggleHealthShare, disconnectHealth, coachHealthHtml, sharesHealth, handleLogout, deleteAccount, openDeleteAccount, renderLoginGate, profileHtml, healthSleep, APP_TODAY, addDays };
globalThis.__setApi = (fn) => { api = fn; };
globalThis.__quiet = () => { render = () => {}; toast = () => {}; };
`;
vm.runInContext(source, sandbox, { filename: "wourkout.js" });
const lib = sandbox.__lib;
const { state } = lib;
sandbox.__quiet();
sandbox.confirm = () => true;

(async () => {
let calls = [];
let server = { connected: false, shared: [], last_upload_at: null, days: [], workouts: [] };
sandbox.__setApi(async (method, url, body) => {
  calls.push(method + " " + url);
  if (url === "/api/health-data/connect") { server = Object.assign({}, server, { connected: true, shared: body.shared }); return { token: "KEY" }; }
  if (url === "/api/health-data/sharing") server = Object.assign({}, server, { shared: body.shared });
  if (method === "DELETE") server = { connected: false, shared: [], last_upload_at: null, days: [], workouts: [] };
  return server;
});
const phoneCalls = [];
let phoneUser = 0;
const plugin = {
  async status() { return { available: true, userId: phoneUser }; },
  async authorize() { phoneCalls.push("authorize"); },
  async start(o) { phoneCalls.push("start " + o.token + " " + o.userId); phoneUser = o.userId; },
  async sync() { phoneCalls.push("sync"); },
  async stop() { phoneCalls.push("stop"); phoneUser = 0; }
};
const signIn = (id) => { state.role = "athlete"; state.auth.user = { id, name: "Ava", roles: ["athlete"] }; state.auth.token = "t"; state.health = lib.freshHealth(); };

// ---- In a browser, with nothing connected, there is no Health page to find ----
signIn(7);
await lib.loadHealth();
assert.strictEqual(lib.healthInNav(), false);
assert.ok(lib.renderLoginGate().includes("Continue with Google"));

// ---- In the app: nothing is ticked, and Apple is asked before the server is told ----
sandbox.Capacitor = { isNativePlatform: () => true, Plugins: { WourkoutHealth: plugin } };
assert.ok(!lib.renderLoginGate().includes("Continue with Google"));
await lib.loadHealth();
assert.ok(lib.healthInNav());
let html = lib.healthView();
assert.ok(html.includes("Connect Apple Health"));
assert.ok(!/type="checkbox" checked/.test(html));
lib.toggleHealthShare("sleep", true);
assert.ok(!calls.some((c) => c.startsWith("PUT")));
await lib.connectHealth();
assert.deepStrictEqual(phoneCalls, ["authorize", "start KEY 7", "sync"]);
assert.deepStrictEqual(Array.from(server.shared), ["sleep"]);

// ---- Refusing on Apple's screen connects nothing ----
{
  const keep = plugin.authorize;
  signIn(7); phoneUser = 0; server.connected = false; calls = [];
  await lib.loadHealth();
  plugin.authorize = async () => { throw new Error("no"); };
  await lib.connectHealth();
  assert.ok(!calls.includes("POST /api/health-data/connect"));
  assert.strictEqual(state.health.busy, "");
  plugin.authorize = keep;
  await lib.connectHealth();
}

// ---- Figures ----
const yesterday = lib.addDays(lib.APP_TODAY, -1);
server.days = [{ date: lib.APP_TODAY, steps: 100, sleep_minutes: 425, resting_hr: null, hrv_ms: null }, { date: yesterday, steps: 8000, sleep_minutes: 465, resting_hr: 52, hrv_ms: null }];
server.workouts = [{ date: yesterday, started: "07:30", name: "<b>Run</b>", minutes: 42 }];
await lib.loadHealth();
html = lib.healthView();
assert.ok(html.includes("7h 05m") && html.includes("52 bpm"));
assert.ok(html.includes("7-day average 8,000"), "today's unfinished steps are not in the average");
assert.ok(html.includes("&lt;b&gt;Run") && !html.includes("<b>Run"));

// ---- A coach sees the ticked kinds only ----
html = lib.coachHealthHtml({ name: "Ava", data: { connected: true, shared: ["sleep"], days: [{ date: yesterday, sleep_minutes: 465 }], workouts: [] } });
assert.ok(html.includes("7h 45m") && !html.includes("Steps") && !html.includes("Recorded workouts"));
assert.ok(lib.sharesHealth({ athletes: [{ id: 7, shares_health: true }] }, 7));
assert.ok(!lib.sharesHealth({ athletes: [{ id: 7 }] }, 7));

// ---- A session that runs out keeps sending; signing out, or someone else signing in, stops it ----
phoneCalls.length = 0;
lib.handleLogout("Your session has expired.");
assert.strictEqual(phoneUser, 7);
signIn(8);
await lib.loadHealth();
assert.strictEqual(phoneUser, 0);
signIn(7); phoneUser = 7; server.connected = true;
lib.handleLogout();
assert.strictEqual(phoneUser, 0);

// ---- Disconnecting deletes on the server and stops the phone ----
signIn(7); phoneUser = 7;
await lib.loadHealth();
await lib.disconnectHealth();
assert.ok(calls.includes("DELETE /api/health-data/me"));
assert.strictEqual(phoneUser, 0);

// ---- Deleting an account takes the typed word ----
signIn(7); calls = [];
lib.openDeleteAccount();
await lib.deleteAccount();
assert.ok(!calls.length && state.modal.error);
state.modal.confirm = "delete";
await lib.deleteAccount();
assert.ok(calls.includes("POST /api/auth/delete-account"));
assert.strictEqual(state.auth.user, null);

console.log("round 24 ui tests passed");
})().catch((err) => { console.error(err); process.exit(1); });
