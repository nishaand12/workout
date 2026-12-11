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
  state, ATHLETES, render, modalHtml, saveEdit, paymentsView, loadBilling, billingMoney, billingHour, invoiceStatusBadge,
  newInvoicePlan, editInvoicePlan, toggleInvoicePlan, removeInvoicePlan, sendInvoiceNow, markInvoice, voidInvoice, resendInvoice,
  editBillingDetails, land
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
  return reply(method, url, body);
});
const last = () => calls[calls.length - 1];
const fill = (values) => { state.modal.fields.forEach((f) => { if (f.key in values) f.value = values[f.key]; }); };

state.auth = { isAuthenticated: true, token: "t", user: { id: 1, role: "coach", name: "Coach" } };
state.role = "coach";
state.view = "payments";
lib.ATHLETES.push({ id: "u7", name: "Ada Lovelace", email: "ada@example.com", serverId: 7 }, { id: "u8", name: "Ben", email: "ben@example.com", serverId: 8 });

const SETTINGS = { name: "Torch", address: "1 Main St\nToronto", phone: "", email: "billing@example.com", currency: "C$", tax_label: "", tax_rate: "0", prefix: "INV", due_days: 30, pay_url: "" };
const PLAN = { id: 3, user_id: 7, athlete_name: "Ada Lovelace", bill_name: "", bill_email: "", to_name: "Ada Lovelace", to_email: "ada@example.com",
  items: [{ description: "Monthly training", qty: 1, unit_cents: 12000 }], every: "month", every_label: "Every month", next_on: "2027-01-01", active: true,
  currency: "C$", subtotal_cents: 12000, tax_cents: 0, tax_label: "", total_cents: 12000 };
const INVOICE = { id: 5, plan_id: 3, user_id: 7, number: "INV-0001", issued_on: "2026-12-01", due_on: "2099-12-31", bill_name: "Ada Lovelace", bill_email: "ada@example.com",
  items: PLAN.items, seller: {}, currency: "C$", subtotal_cents: 12000, tax_label: "", tax_cents: 0, total_cents: 12000, status: "sent", sent: true, paid_on: "" };

// ---- helpers ----
assert.equal(lib.billingMoney(125000, "C$"), "C$1,250.00");
assert.equal(lib.billingMoney(5, "$"), "$0.05");
assert.equal(lib.billingHour(8), "8 am");
assert.ok(lib.invoiceStatusBadge(Object.assign({}, INVOICE, { due_on: "2020-01-01" })).includes("Overdue"));
assert.ok(lib.invoiceStatusBadge(Object.assign({}, INVOICE, { status: "unsent" })).includes("Not sent"));

// ---- the page loads the invoices the first time it is shown ----
reply = async () => ({ settings: SETTINGS, can_edit_settings: true, email_ready: true, send_hour: 8, plans: [JSON.parse(JSON.stringify(PLAN))], invoices: [JSON.parse(JSON.stringify(INVOICE))] });
let html = lib.paymentsView();
assert.ok(html.includes("Loading invoices"));
await new Promise((r) => setTimeout(r, 0));
assert.equal(calls.filter((c) => c.url === "/api/invoices" && c.method === "GET").length, 1);
html = lib.paymentsView();
assert.equal(calls.filter((c) => c.url === "/api/invoices" && c.method === "GET").length, 1, "it is not asked for again on every redraw");
for (const text of ["Your invoice details", "Torch", "Invoice schedules", "Ada Lovelace", "Monthly training", "C$120.00", "Every month", "Jan 1, 2027", "INV-0001", "Mark paid", "Send again", "Your own payment notes", "from 8 am"]) {
  assert.ok(html.includes(text), "the page shows " + text);
}
assert.ok(html.includes("editBillingDetails()"), "an admin can edit the details");
assert.ok(!html.includes("Email is not set up"));

// ---- a new schedule ----
lib.newInvoicePlan();
assert.equal(state.modal.type, "edit");
assert.ok(lib.modalHtml().includes("Start schedule"), "the button says what it does");
fill({ athlete: "Ben", description: "", price: "80" });
await lib.saveEdit();
assert.equal(last().method, "GET", "nothing is saved without a description");
fill({ athlete: "Ben", description: " Sessions ", price: "$80", qty: "4", every: "Every 2 weeks", next_on: "2027-02-03", bill_email: "mum@example.com" });
reply = async (method, url, body) => method === "POST" ? Object.assign({}, PLAN, { id: 4, user_id: 8, athlete_name: "Ben", next_on: body.next_on }) : { settings: SETTINGS, plans: [], invoices: [] };
await lib.saveEdit();
const made = calls.find((c) => c.method === "POST" && c.url === "/api/invoices/plans");
assert.deepEqual(JSON.parse(JSON.stringify(made.body.items)), [{ description: "Sessions", qty: 4, price: "$80" }]);
assert.equal(made.body.user_id, 8);
assert.equal(made.body.every, "2weeks");
assert.equal(made.body.next_on, "2027-02-03");
assert.equal(made.body.bill_email, "mum@example.com");
assert.ok(made.body.tz, "the device's time zone goes with it");
assert.equal(state.modal, null);
await new Promise((r) => setTimeout(r, 0));

// ---- pause, and remove only after a confirmation ----
state.billing.plans = [JSON.parse(JSON.stringify(PLAN))];
state.billing.invoices = [JSON.parse(JSON.stringify(INVOICE))];
reply = async (method, url, body) => Object.assign({}, PLAN, { active: body.active });
await lib.toggleInvoicePlan(3);
assert.deepEqual(JSON.parse(JSON.stringify(last().body)), { active: false });
assert.ok(lib.paymentsView().includes("Paused"));
assert.ok(lib.paymentsView().includes("Resume"));
const before = calls.length;
lib.removeInvoicePlan(3);
assert.equal(state.modal.type, "confirm");
assert.equal(calls.length, before, "nothing is removed until it is confirmed");
reply = async () => ({});
await state.modal.onConfirm();
assert.equal(last().method, "DELETE");
assert.equal(state.billing.plans.length, 0);

// ---- editing a schedule keeps its athlete ----
state.billing.plans = [JSON.parse(JSON.stringify(PLAN))];
lib.editInvoicePlan(3);
assert.ok(state.modal.fields.find((f) => f.key === "athlete").disabled);
assert.equal(state.modal.fields.find((f) => f.key === "price").value, "120.00");
fill({ price: "130" });
reply = async (method, url, body) => Object.assign({}, PLAN, { total_cents: 13000 });
await lib.saveEdit();
assert.equal(last().url, "/api/invoices/plans/3");
assert.ok(!("user_id" in last().body));
assert.equal(state.billing.plans[0].total_cents, 13000);

// ---- a one-off invoice: one press, one invoice ----
lib.sendInvoiceNow();
assert.ok(lib.modalHtml().includes("Send invoice"));
assert.ok(!state.modal.fields.some((f) => f.key === "every"), "no schedule fields");
fill({ athlete: "Ada Lovelace", description: "Initial deposit", price: "1,250.00" });
let release;
reply = () => new Promise((r) => { release = () => r({ invoice: Object.assign({}, INVOICE, { id: 6, number: "INV-0002" }), sent: true, message: "Invoice INV-0002 sent to ada@example.com." }); });
const first = lib.saveEdit();
const second = lib.saveEdit();
await new Promise((r) => setTimeout(r, 0));
release();
await Promise.all([first, second]);
assert.equal(calls.filter((c) => c.method === "POST" && c.url === "/api/invoices").length, 1, "a double press sends one invoice");
assert.equal(state.billing.invoices[0].number, "INV-0002");

// ---- paid, void and send again ----
reply = async (method, url, body) => Object.assign({}, INVOICE, { status: body.status === "paid" ? "paid" : body.status, paid_on: "2026-12-11" });
await lib.markInvoice(5, "paid");
assert.equal(last().body.status, "paid");
html = lib.paymentsView();
assert.ok(html.includes("Mark unpaid"));
const count = calls.length;
lib.voidInvoice(5);
assert.equal(state.modal.type, "confirm");
lib.resendInvoice(5);
assert.equal(state.modal.type, "confirm");
assert.ok(state.modal.body.includes("ada@example.com"));
assert.equal(calls.length, count, "voiding and sending again both ask first");
reply = async () => ({ invoice: INVOICE, sent: true, message: "Invoice INV-0001 sent to ada@example.com." });
await state.modal.onConfirm();
assert.equal(last().url, "/api/invoices/5/send");

// ---- a coach who is not an admin reads the details but cannot edit them; no email shows a warning ----
state.billing.canEdit = false;
state.billing.emailReady = false;
html = lib.paymentsView();
assert.ok(!html.includes("editBillingDetails()"));
assert.ok(html.includes("A gym admin sets these"));
assert.ok(html.includes("Email is not set up"));

// ---- signing in as someone else reads the invoices again ----
lib.land({ id: 2, role: "coach", roles: ["coach"], name: "Other" });
assert.equal(state.billing.loaded, false);
assert.equal(state.billing.invoices.length, 0);

console.log("invoices ui tests passed");
})().catch((err) => { console.error(err); process.exit(1); });
