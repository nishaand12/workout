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
  state, item, ensureDay, findItem, exRow, selectExercise, openEditor, ctrlPick, toggleItem, propMenu,
  chainEntryHtml, completeChain, completeAllSets, entryItemStatus, render, renderQuiet, toast, composing,
  editUser, saveUserEdit, reminderBadge, usersView, modalHtml,
  nav, loadBrand, wordmarkHtml, gymLogoCard, saveGymLogo, removeGymLogo
};
globalThis.__setApi = (fn) => { api = fn; };
`;
vm.runInContext(source, sandbox, { filename: "wourkout.js" });
const lib = sandbox.__lib;
const state = lib.state;

(async () => {

const calls = [];
let reply = async () => ({});
sandbox.__setApi(async (method, url, body) => {
  calls.push({ method, url, body });
  if (method === "GET") return [];
  return reply(method, url, body);
});

state.auth = { isAuthenticated: true, token: "t", user: { id: 1, role: "coach", name: "Coach" } };
state.role = "coach";
state.view = "build";
state.gymContext = { athletes: [], calendars: [{ id: 11, name: "Fall block", athlete_ids: [], athlete_names: [] }] };
state.athleteId = "cal:11";
state.calendars = { "cal:11": {} };
state.calendarLoaded = { "cal:11": true };
state.calendarRanges = { "cal:11": [{ start: "2000-01-01", end: "2099-12-31" }] };

// ---- Ctrl+click (Cmd+click on a Mac) picks several exercises without opening them ----
{
  const D = "2027-04-05";
  const day = lib.ensureDay(D);
  day.items = [lib.item({ name: "Squat" }), lib.item({ name: "Bench" }), lib.item({ name: "Row" })];
  const [a, b, c] = day.items;
  const click = (extra) => Object.assign({ stopPropagation() {}, preventDefault() { this.prevented = true; } }, extra);
  const picked = () => day.items.filter((it) => it.selected).map((it) => it.name);

  lib.selectExercise(D, a.id, click({}));
  assert.deepEqual(picked(), ["Squat"]);
  lib.selectExercise(D, b.id, click({ ctrlKey: true }));
  assert.deepEqual(picked(), ["Squat", "Bench"], "Ctrl+click adds to the selection");
  // The exercise's name is the button that opens it: with Ctrl or Cmd held it only selects.
  lib.openEditor(D, c.id, click({ metaKey: true }));
  assert.deepEqual(picked(), ["Squat", "Bench", "Row"]);
  assert.ok(!state.editor, "nothing was opened");
  lib.openEditor(D, b.id, click({ ctrlKey: true }));
  assert.deepEqual(picked(), ["Squat", "Row"], "Ctrl+click on a picked exercise takes it out");

  // On a Mac, Ctrl+click arrives as a context menu event with no click after it.
  const menu = click({ ctrlKey: true });
  lib.ctrlPick(menu, D, b.id);
  assert.ok(menu.prevented, "the browser's menu is held back");
  assert.deepEqual(picked(), ["Squat", "Bench", "Row"]);
  const rightClick = click({});
  lib.ctrlPick(rightClick, D, a.id);
  assert.ok(!rightClick.prevented, "a real right click keeps the browser's menu");
  assert.deepEqual(picked(), ["Squat", "Bench", "Row"]);
  assert.ok(lib.exRow(D, day, a).includes("oncontextmenu=\"ctrlPick(event,"));

  // A plain click still picks just the one and opens it.
  lib.openEditor(D, a.id, click({}));
  assert.deepEqual(picked(), ["Squat"]);
  assert.equal(state.editor.id, a.id);
  // Ctrl+click on another row closes the open editor and keeps both picked.
  lib.openEditor(D, c.id, click({ ctrlKey: true }));
  assert.ok(!state.editor);
  assert.deepEqual(picked(), ["Squat", "Row"]);
  day.items.forEach((it) => { it.selected = false; });
}

// ---- Intensity is in the property list under the names coaches use ----
{
  const D = "2027-04-06";
  const day = lib.ensureDay(D);
  day.items = [lib.item({ name: "Deadlift" })];
  assert.ok(lib.propMenu(D, day.items[0].id).includes("Intensity (RPE, %1RM, RIR)"));
}

// ---- An athlete completes a whole chain with one button ----
{
  const D = "2027-04-07";
  const aid = "cal:11";
  const day = lib.ensureDay(D);
  const chain = { chainInstance: "c1", chainName: "Warm Up - Torch", chainKind: "warm-up", chainAthleteOpen: true, chainCoachOpen: true };
  day.items = [
    lib.item(Object.assign({ name: "Leg Swing", sets: 2, reps: ["10", "10"] }, chain)),
    lib.item(Object.assign({ name: "Rest Time", type: "rest", reps: ["30"] }, chain)),
    lib.item(Object.assign({ name: "Breathing", completionOnly: true, textOnly: true, note: "Two minutes" }, chain)),
    lib.item(Object.assign({ name: "Pogo", sets: 3, reps: ["8", "8", "8"] }, chain)),
    lib.item({ name: "Back Squat", sets: 3, reps: ["5", "5", "5"] })
  ];
  const group = day.items.slice(0, 4);
  const done = (it) => { const s = lib.entryItemStatus(aid, D, it); return s.done + "/" + s.total; };

  let html = lib.chainEntryHtml(aid, D, group, "athlete");
  assert.ok(html.includes("Complete all sets in this chain"));
  assert.ok(html.indexOf("Complete all sets in this chain") > html.lastIndexOf("Pogo"), "the button sits at the bottom of the chain");
  group[0].chainAthleteOpen = false;
  assert.ok(!lib.chainEntryHtml(aid, D, group, "athlete").includes("Complete all sets in this chain"), "a folded chain shows no button");
  group[0].chainAthleteOpen = true;

  // One set already logged by hand keeps what was typed.
  state.logs[aid + ":" + D + ":" + group[0].id] = { hydrated: true, cells: { 0: { entered: { r: "12" }, r: "12", done: true } } };
  lib.completeChain(aid, D, "c1");
  assert.equal(done(group[0]), "2/2");
  assert.equal(done(group[2]), "1/1");
  assert.equal(done(group[3]), "3/3");
  assert.equal(state.logs[aid + ":" + D + ":" + group[0].id].cells[0].entered.r, "12");
  assert.equal(state.logs[aid + ":" + D + ":" + group[0].id].cells[1].entered.r, "10", "the rest take the coach's numbers");
  assert.equal(done(day.items[4]), "0/3", "an exercise outside the chain is left alone");
  assert.equal(state.toast, "Logged Warm Up - Torch");
  html = lib.chainEntryHtml(aid, D, group, "athlete");
  assert.ok(html.includes("✓ Chain completed"));

  // Pressing it again takes the ticks back off; a set with a number typed in stays done.
  lib.completeChain(aid, D, "c1");
  assert.equal(done(group[2]), "0/1");
  assert.equal(done(group[3]), "0/3");
  assert.equal(done(group[0]), "1/2");

  // A chain of only rests and questionnaires has nothing one press can complete.
  const only = [lib.item(Object.assign({ name: "Rest Time", type: "rest", reps: ["30"] }, chain, { chainInstance: "c2" }))];
  assert.ok(!lib.chainEntryHtml(aid, D, only, "athlete").includes("chain-complete"));
  state.toast = "";
}

// ---- A redraw nobody asked for waits while someone is typing or dictating ----
{
  const root = { innerHTML: "", className: "", contains: (el) => !!el && el.inApp === true };
  const realGet = sandbox.document.getElementById;
  sandbox.document.getElementById = (id) => (id === "app" ? root : null);
  state.view = "build";
  lib.render();
  assert.ok(root.innerHTML.length > 0);

  const box = { tagName: "TEXTAREA", inApp: true, dataset: {}, value: "Jump as high as possible", focus() {} };
  sandbox.document.activeElement = box;
  root.innerHTML = "BEFORE";
  assert.equal(lib.renderQuiet(), false, "the autosave's redraw is held");
  assert.equal(root.innerHTML, "BEFORE", "the box being dictated into is not swapped out");
  // Leaving the box lets it through.
  sandbox.document.activeElement = null;
  docListeners.focusout.forEach((fn) => fn({}));
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.notEqual(root.innerHTML, "BEFORE");

  // A button or nothing focused: the redraw happens at once.
  root.innerHTML = "BEFORE";
  sandbox.document.activeElement = { tagName: "BUTTON", inApp: true, dataset: {} };
  assert.equal(lib.renderQuiet(), true);
  assert.notEqual(root.innerHTML, "BEFORE");

  // Text still being composed holds every redraw, not only the quiet ones.
  sandbox.document.activeElement = box;
  docListeners.compositionstart.forEach((fn) => fn({ target: box }));
  root.innerHTML = "BEFORE";
  lib.render();
  assert.equal(root.innerHTML, "BEFORE");
  docListeners.compositionend.forEach((fn) => fn({ target: box }));
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.notEqual(root.innerHTML, "BEFORE", "it is redrawn once the text is in");
  // A composition whose box has gone never blocks the page.
  docListeners.compositionstart.forEach((fn) => fn({ target: box }));
  sandbox.document.activeElement = null;
  root.innerHTML = "BEFORE";
  lib.render();
  assert.notEqual(root.innerHTML, "BEFORE");

  sandbox.document.activeElement = null;
  sandbox.document.getElementById = realGet;
}

// ---- Manage Users: each athlete's reminder time ----
{
  state.athletes = [
    { id: "u7", serverId: 7, first: "Ada", last: "Lee", email: "ada@example.com", role: "athlete", reminderTime: "", load_unit: "kg", distance_unit: "m" },
    { id: "u8", serverId: 8, first: "Ben", last: "Roy", email: "ben@example.com", role: "athlete", reminderTime: "06:30", load_unit: "kg", distance_unit: "m" },
    { id: "u9", serverId: 9, first: "Cal", last: "Poe", email: "cal@example.com", role: "athlete", reminderTime: "off", load_unit: "kg", distance_unit: "m" }
  ];
  state.coaches = [{ id: "c1", serverId: 1, first: "Coach", last: "", email: "coach@example.com", role: "coach" }];
  assert.equal(lib.reminderBadge(state.athletes[0]), "");
  assert.ok(lib.reminderBadge(state.athletes[1]).includes("Reminder 6:30 am"));
  assert.ok(lib.reminderBadge(state.athletes[2]).includes("No reminders"));

  const field = (key) => state.modal.fields.find((f) => f.key === key);
  lib.editUser("u8");
  assert.equal(field("reminder").value, "At their own time");
  assert.equal(field("reminder_time").value, "06:30");
  assert.equal(field("reminder_time").type, "time");
  lib.editUser("c1");
  assert.ok(!field("reminder"), "a coach has no reminder time");

  lib.editUser("u7");
  assert.equal(field("reminder").value, "At my usual time");
  const values = () => { const out = {}; state.modal.fields.forEach((f) => { out[f.key] = f.value; }); return out; };

  // Their own time needs a time.
  calls.length = 0;
  await lib.saveUserEdit(state.athletes[0], Object.assign(values(), { reminder: "At their own time", reminder_time: "" }));
  assert.equal(calls.filter((c) => c.method !== "GET").length, 0, JSON.stringify(calls));
  assert.equal(state.toast, "Pick the time for their reminder");
  assert.ok(state.modal, "the form stays open");

  reply = async (method, url, body) => (url.endsWith("/reminder") ? { reminder_time: body.time, tz: "America/Toronto" } : {});
  await lib.saveUserEdit(state.athletes[0], Object.assign(values(), { reminder: "At their own time", reminder_time: "17:15" }));
  const sent = calls.find((c) => c.url === "/api/gym/athletes/7/reminder");
  assert.ok(sent, "the reminder time is saved");
  assert.equal(sent.method, "PUT");
  assert.equal(sent.body.time, "17:15");
  assert.ok(sent.body.tz, "with the coach's time zone");
  assert.equal(state.athletes[0].reminderTime, "17:15");
  assert.ok(lib.reminderBadge(state.athletes[0]).includes("Reminder 5:15 pm"));

  // No reminders, and back to the coach's usual time.
  lib.editUser("u7");
  calls.length = 0;
  await lib.saveUserEdit(state.athletes[0], Object.assign(values(), { reminder: "No reminders" }));
  assert.equal(calls.find((c) => c.url.endsWith("/reminder")).body.time, "off");
  lib.editUser("u7");
  calls.length = 0;
  await lib.saveUserEdit(state.athletes[0], Object.assign(values(), { reminder: "At my usual time" }));
  assert.equal(calls.find((c) => c.url.endsWith("/reminder")).body.time, "");
  assert.equal(state.athletes[0].reminderTime, "");

  // Saving with the reminder untouched sends nothing about it.
  lib.editUser("u8");
  calls.length = 0;
  await lib.saveUserEdit(state.athletes[1], values());
  assert.ok(!calls.some((c) => c.url.endsWith("/reminder")));
}

// ---- A gym's logo takes the place of the wourkout name ----
{
  const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const kept = {};
  sandbox.localStorage.getItem = (key) => (key in kept ? kept[key] : null);
  sandbox.localStorage.setItem = (key, value) => { kept[key] = String(value); };
  state.modal = null;
  state.auth.user = { id: 1, role: "coach", roles: ["admin", "coach"], name: "Coach", gym_id: 5, gym_name: "Torch Performance" };
  assert.ok(lib.nav().includes("w<span>ourkout</span>"), "no logo: the wourkout name");

  let served = PIXEL;
  sandbox.__setApi(async (method, url, body) => {
    calls.push({ method, url, body });
    if (url === "/api/gym/brand") return method === "PUT" ? { gym_name: "Torch Performance", logo: body.logo } : { gym_name: "Torch Performance", logo: served };
    return method === "GET" ? [] : {};
  });
  calls.length = 0;
  await lib.loadBrand(state.auth.user);
  assert.equal(calls.filter((c) => c.url === "/api/gym/brand").length, 1);
  const bar = lib.nav();
  assert.ok(bar.includes('<img class="brand-logo" src="' + PIXEL + '" alt="Torch Performance">'));
  assert.ok(!bar.includes("w<span>ourkout</span>"), "the logo replaces the name, in the bar and the menu");
  assert.ok(JSON.parse(kept.wourkout_brand).logo === PIXEL, "kept on the device for next time");
  // Switching view does not ask again.
  await lib.loadBrand(state.auth.user);
  assert.equal(calls.filter((c) => c.url === "/api/gym/brand").length, 1);

  // Someone in another gym never sees this gym's logo from the device's copy.
  served = "";
  await lib.loadBrand({ id: 2, gym_id: 6, gym_name: "Other" });
  assert.ok(lib.nav().includes("w<span>ourkout</span>"));
  served = PIXEL;
  await lib.loadBrand(state.auth.user);
  assert.ok(lib.nav().includes("brand-logo"));

  // Only a plain image is ever put on the page.
  state.brand.logo = 'data:image/png;base64,AAAA" onerror="alert(1)';
  assert.ok(lib.wordmarkHtml().includes("ourkout"));
  state.brand.logo = "javascript:alert(1)";
  assert.ok(lib.wordmarkHtml().includes("ourkout"));
  state.brand.logo = PIXEL;

  // The admin's card: replace or remove, with a confirmation before removing.
  let card = lib.gymLogoCard();
  assert.ok(card.includes("Replace logo") && card.includes("Remove"));
  lib.removeGymLogo();
  assert.equal(state.modal.type, "confirm");
  assert.equal(state.brand.logo, PIXEL, "nothing is removed until confirmed");
  calls.length = 0;
  state.modal.onConfirm();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(calls.find((c) => c.method === "PUT").body.logo, "");
  assert.equal(state.brand.logo, "");
  card = lib.gymLogoCard();
  assert.ok(card.includes("Upload logo") && !card.includes("Remove"));
  await lib.saveGymLogo(PIXEL);
  assert.equal(state.brand.logo, PIXEL);
  assert.equal(state.toast, "Logo saved");
}

console.log("round 16 ui tests passed");
})().catch((err) => { console.error(err); process.exit(1); });
