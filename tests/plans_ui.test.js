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
  location: { origin: "http://localhost", pathname: "/", hash: "", search: "", assign(url) { sandbox.went = url; } },
  history: { replaceState() {} },
  navigator: { language: "en-CA", clipboard: { writeText() { return Promise.resolve(); } } },
  fetch: async () => { throw new Error("unexpected fetch"); },
  addEventListener() {}, removeEventListener() {}
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const source = fs.readFileSync("app/static/js/build-order.js", "utf8") + "\n" + fs.readFileSync("app/static/js/wourkout.js", "utf8") + `
globalThis.__lib = { state, planView, planBannerHtml, nav, choosePlan, manageBilling, pickPlanSize, loadPlanOptions, returnFromPaying, gymFeaturesHtml, coachToolList, quickAddHtml };
globalThis.__setApi = (fn) => { api = fn; };
`;
vm.runInContext(source, sandbox, { filename: "wourkout.js" });
const lib = sandbox.__lib;
const state = lib.state;

(async () => {
let calls = [];
let handler = () => undefined;
sandbox.__setApi(async (method, url, body) => {
  calls.push({ method, url, body });
  const out = await handler(method, url, body);
  return out === undefined ? (method === "GET" ? [] : {}) : out;
});
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString();
const plan = (extra) => ({ standing: "trial", plan: "", size: 0, active_athletes: 16, trial_ends_at: inDays(12), renews_at: null, cancels_at: null, locks_at: null, can_manage: true, subscribed: false, test_mode: false, ...extra });
const context = (p) => ({ gym_id: 3, gym_name: "G", teams: [], athletes: [], coaches: [], items: [], workouts: [], calendars: [], codes: [], plan: p });
const options = [];
for (const [name, prices] of [["basic", [1900, 4900, 8900]], ["plus", [2900, 6900, 11900]]]) {
  [15, 50, 150].forEach((size, i) => options.push({ plan: name, size, cents: prices[i], currency: "CAD", fits: size >= 16 }));
}
const offer = { active_athletes: 16, options, biggest: 150, contact: "", tax_added: false, charged_from: inDays(12) };
state.role = "admin";
state.view = "admin";
state.auth = { user: { id: 1, name: "Ana", gym_id: 3, roles: ["admin", "coach"] }, token: "t", isAuthenticated: true };

// Not switched on: no page, no banner, no menu entry.
state.gymContext = context(null);
assert.ok(!/PLAN</.test(lib.nav()));
assert.strictEqual(lib.planBannerHtml(), "");
assert.ok(!lib.coachToolList().some(([id]) => id === "plan"));

// A trial with time left says so on the page only, and near its end in a banner.
state.gymContext = context(plan());
assert.ok(/go\('plan'/.test(lib.nav()));
assert.ok(lib.coachToolList().some(([id]) => id === "plan"));
assert.strictEqual(lib.planBannerHtml(), "");
state.gymContext.plan.trial_ends_at = inDays(3);
assert.ok(/free trial ends on/.test(lib.planBannerHtml()) && /Choose a plan/.test(lib.planBannerHtml()));

// The offers: the smallest size that fits is picked, and a size too small cannot be.
state.view = "plan";
handler = (method, url) => (url === "/api/plan/options" ? offer : undefined);
await lib.loadPlanOptions();
let html = lib.planView();
assert.strictEqual(state.planPage.size, 50);
assert.ok(html.includes("$49 CAD") && html.includes("$69 CAD") && !html.includes("$19 CAD"));
assert.ok(/disabled title="You have 16"[^>]*>Up to 15</.test(html));
assert.ok(/will not be charged until/.test(html));
lib.pickPlanSize(150);
assert.ok(lib.planView().includes("$119 CAD"));
calls = [];
handler = (method, url) => (url === "/api/plan/checkout" ? { url: "https://checkout.stripe.test/a" } : undefined);
await Promise.all([lib.choosePlan("plus"), lib.choosePlan("plus")]);
assert.deepStrictEqual(JSON.parse(JSON.stringify(calls)), [{ method: "POST", url: "/api/plan/checkout", body: { plan: "plus", size: 150 } }]);
assert.strictEqual(sandbox.went, "https://checkout.stripe.test/a");
state.planPage.busy = false;

// Paying already: billing is managed, not bought again.
state.gymContext = context(plan({ standing: "paid", plan: "plus", size: 50, subscribed: true, trial_ends_at: null, renews_at: inDays(20) }));
html = lib.planView();
assert.ok(/Plus, up to 50 active athletes/.test(html) && /manageBilling/.test(html) && !/choosePlan/.test(html));
state.view = "squad";
assert.strictEqual(lib.planBannerHtml(), "");
state.gymContext.plan.active_athletes = 51;
assert.ok(/new athletes cannot be added/.test(lib.planBannerHtml()));

// A free gym is asked for nothing.
state.gymContext = context(plan({ standing: "free", trial_ends_at: null }));
assert.strictEqual(lib.planBannerHtml(), "");
assert.ok(/nothing to pay/.test(lib.planView()) && !/choosePlan|manageBilling/.test(lib.planView()));

// Ended: every coach is told, only an admin gets the button. An athlete is told nothing.
state.gymContext = context(plan({ standing: "ended", trial_ends_at: null }));
assert.ok(/Choose a plan/.test(lib.planBannerHtml()));
state.gymContext.plan.can_manage = false;
assert.ok(/gym admin can/.test(lib.planBannerHtml()) && !/<button/.test(lib.planBannerHtml()));
state.role = "athlete";
assert.strictEqual(lib.planBannerHtml(), "");
state.role = "admin";

// In the iPhone app: no price, no button to pay, whatever the standing.
sandbox.Capacitor = { isNativePlatform: () => true };
for (const standing of ["trial", "ended", "owing", "paid"]) {
  state.gymContext = context(plan({ standing, plan: "plus", size: 15, subscribed: standing === "paid", trial_ends_at: inDays(2), locks_at: inDays(5) }));
  const seen = lib.planView() + lib.planBannerHtml();
  assert.ok(!/\$\d|choosePlan|manageBilling|go\('plan'\)|stripe/i.test(seen), standing);
}
delete sandbox.Capacitor;

// Back from paying: the plan is read again and the page opens on it.
state.view = "admin";
state.gymContext = context(plan());
sandbox.location.search = "?plan=done&x=1";
let address = "";
sandbox.history.replaceState = (a, b, url) => { address = url; };
calls = [];
handler = (method, url) => (url === "/api/gym/context" ? context(plan({ standing: "paid", plan: "plus", size: 50, subscribed: true })) : undefined);
await lib.returnFromPaying();
assert.strictEqual(address, "/?x=1");
assert.strictEqual(state.view, "plan");
assert.ok(calls.some((c) => c.method === "POST" && c.url === "/api/plan/refresh"));
assert.strictEqual(state.gymContext.plan.standing, "paid");

// The app owner's list switches from features to who is free.
html = lib.gymFeaturesHtml({ gyms: [{ id: 1, name: "A", plans_on: true, free: true, standing: "free", active_athletes: 4 }] });
assert.ok(/Free, with everything/.test(html) && /4 active athletes/.test(html) && !/Printed handouts/.test(html));
html = lib.gymFeaturesHtml({ gyms: [{ id: 1, name: "A", plans_on: false, handouts_enabled: true }] });
assert.ok(/Printed handouts/.test(html) && !/Free, with everything/.test(html));

// Quick add says what may happen to what a coach sends, and whose responsibility it is.
html = lib.quickAddHtml({ type: "quick", date: "2026-12-30", scope: "week", text: "", items: null, changes: null, refs: {} });
assert.ok(/cannot guarantee that the AI provider will not train on it/.test(html) && /you are responsible for what you choose to send/.test(html));

console.log("plans ui tests passed");
})().catch((err) => { console.error(err); process.exit(1); });
