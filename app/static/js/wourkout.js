/* wourkout prototype — calendar builder and coach tools from the screen recordings. */
const LETTERS = "ABCDEFGHIJ".split("");
const LETTER_COLOR = {
  A: "#2fd66f", B: "#4da3ff", C: "#ff9838", D: "#f472d0", E: "#ffe14d",
  F: "#ff5c5c", G: "#b58bff", H: "#2ad4d4", I: "#c8a27a", J: "#9aa5b1"
};
const PROP_LABEL = {
  load: "Load", rest: "Rest", restRep: "Rest/Rep", distance: "Distance",
  tempo: "Tempo", velocity: "Velocity",
  power: "Peak Power", pct: "%PR", intensity: "Intensity"
};
const PROP_FIELDS = [
  ["load", "loads"],
  ["rest", "rests"],
  ["restRep", "restReps"],
  ["distance", "distances"],
  ["tempo", "tempos"],
  ["velocity", "velocities"],
  ["power", "powers"],
  ["pct", "pcts"]
];
const EXERCISE_CATEGORIES = [
  "Strength",
  "Warm up",
  "Speed/agility/cardio",
  "Cooldown",
  "Circuit",
  "Questionnaire",
  "Notes"
];
const ATHLETES = [];
const COACHES = [];
const GROUPS = [];
const CATALOG = [
  { name: "Session Break", type: "break" },
  { name: "Rest Time", type: "rest" },
  { name: "Video", type: "video" },
  { name: "10 yard sprint", type: "lift" },
  { name: "3 Step Approach Jump", type: "lift" },
  { name: "1 Arm Farmers Carry", type: "lift" },
  { name: "Back Pain", type: "lift" },
  { name: "Back Squat", type: "lift" },
  { name: "Back Squat (Safety Bar)", type: "lift" },
  { name: "Backpedal to Sprint", type: "lift" },
  { name: "Backpedal, 180 to Sprint", type: "lift" },
  { name: "45 Degree Back Extension", type: "lift" },
  { name: "General Health and Wellness", type: "questionnaire" },
  { name: "General Dynamic Mobility", type: "circuit" },
  { name: "Sprint Development - Base", type: "circuit" },
  { name: "Rudiment Plyos - A (100)", type: "circuit" },
  { name: "Drop In Acceleration", type: "lift" },
  { name: "Hop (Medium Tier)", type: "lift" },
  { name: "Block Power Clean", type: "lift" },
  { name: "Front Squat", type: "lift" },
  { name: "Clean Pull", type: "lift" },
  { name: "Single Leg Calf Raise", type: "lift" },
  { name: "Band Overhead Tricep Extension", type: "lift" },
  { name: "Jump Circuit - Conditioning 1", type: "circuit" },
  { name: "Cable Wood Chop (high-low)", type: "lift" },
  { name: "Bench Press", type: "lift" },
  { name: "Side Plank w. Leg Raise", type: "lift" },
  { name: "DB Incline Bench Press", type: "lift" },
  { name: "Ring Row", type: "lift" },
  { name: "Tricep Roll Backs", type: "lift" },
  { name: "DB Bicep Curl", type: "lift" },
  { name: "Volleyball Games", type: "lift" },
  { name: "Power Clean", type: "lift" },
  { name: "Clean Grip High Pull", type: "lift" },
  { name: "RFE Split Squat", type: "lift" },
  { name: "Complex - Bartender (Oly 2)", type: "circuit" },
  { name: "Pull Up", type: "lift" },
  { name: "Knee Extension Isometric", type: "lift" }
];

let seq = 1;
const uid = () => "i" + (seq++);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function item(partial) {
  const sets = partial && partial.sets === 0 ? 0 : ((partial && partial.sets) || 1);
  const reps = (partial && partial.reps) || (sets ? Array(sets).fill((partial && partial.rep) || 1) : []);
  const base = {
    id: uid(), type: "lift", letter: "A", sets, reps,
    loads: Array(sets).fill(""), rests: Array(sets).fill(""),
    restReps: Array(sets).fill(""), distances: Array(sets).fill(""), times: Array(sets).fill(""),
    intensities: Array(sets).fill(""), intensityKind: "",
    tempos: Array(sets).fill(""), velocities: Array(sets).fill(""),
    powers: Array(sets).fill(""), pcts: Array(sets).fill(""),
    props: [], note: "", detail: "", questions: [], requireResponse: false,
    completionOnly: false, textOnly: false, trackReps: true, trackTime: false, trackDistance: false, trackVolume: false, videoUrl: "",
    perSide: false,
    setsMin: 0,
    dose: 2
  };
  return Object.assign(base, partial, { reps: reps.slice() });
}

function lift(name, letter, sets, rep, note, loads) {
  const it = item({ name, letter, sets, reps: Array(sets).fill(rep), note: note || "" });
  if (loads) it.loads = loads.slice();
  return it;
}

const QUESTIONS = [
  "How did you sleep last night?",
  "How is your body feeling today?",
  "How excited are you to train today?",
  "Anything specific we should know?"
];
const SPRINT_DETAIL = "Complete 1 round - Light Skip - 20 meters\nSide Shuffle - 20 meters\nLight Skip - 20 meters\nKaraokes - 20 meters\nBackwards Run - 20 meters\nAcceleration - 20-30 meters";
const MOBILITY_DETAIL = "5 reps - Inchworm\n10 reps - Alt. Calf raises\nKnee Extension Isometric - 4x35s Dynamic Mobility (lower)";

// A question is { id, text, type, note, min, max, low, high, required }. type is scale, yes_no, or
// text. min to max is a scale's range, low and high what its ends mean. Days saved before
// questions had answers hold plain strings: those read as prompts with nothing to answer.
const ANSWER_TYPES = [["scale", "Scale"], ["yes_no", "Yes / No"], ["text", "Free text"]];
// A scale up to this many numbers is a row of buttons. A longer one is a box to type in.
const SCALE_BUTTONS_MAX = 21;
const SCALE_LOWEST = -1000;
const SCALE_HIGHEST = 1000;
function scaleRange(q) {
  const low = parseInt(q && (q.min != null ? q.min : q.scale_min), 10);
  const high = parseInt(q && (q.max != null ? q.max : q.scale_max), 10);
  return !isNaN(low) && !isNaN(high) && high > low ? [low, high] : [1, 10];
}
function answerLabel(q) {
  const type = (q && (q.type || q.answer_type)) || "";
  if (type === "scale") {
    const [low, high] = scaleRange(q);
    return (low < 0 ? low + " to " + high : low + "-" + high) + " scale";
  }
  const row = ANSWER_TYPES.find((entry) => entry[0] === type);
  if (!row) return "";
  return type === "text" && q.required === false ? row[1] + ", optional" : row[1];
}
function questionLine(q, index) {
  return `<div class="q">${index + 1}. ${esc(q.text)}${q.type ? ` <span class="q-kind">${esc(answerLabel(q))}</span>` : ""}${q.note ? `<div class="q-note">${esc(q.note)}</div>` : ""}</div>`;
}
// A question as the server sends it, with every setting filled in: what the editors hold.
function questionRow(q) {
  const [low, high] = scaleRange(q);
  return {
    id: q.id, text: q.text, answer_type: q.answer_type, note: q.note || "", scale_min: low, scale_max: high,
    scale_low: q.scale_low || "", scale_high: q.scale_high || "", required: q.required !== false
  };
}
function questionObjects(list) {
  return (list || []).map((q) => {
    if (q && typeof q === "object") {
      const [min, max] = scaleRange(q);
      return {
        id: q.id || null, text: String(q.text || ""), type: q.answer_type || q.type || "", note: String(q.note || ""), min, max,
        low: String(q.low || q.scale_low || ""), high: String(q.high || q.scale_high || ""), required: q.required !== false
      };
    }
    return { id: null, text: String(q == null ? "" : q), type: "" };
  }).filter((q) => q.text);
}
function itemQuestions(it) {
  return questionObjects((it && it.questions) || []);
}
function exerciseRecord(name) {
  const key = String(name || "").toLowerCase();
  return state.serverExercises.find((e) => String(e.name || "").toLowerCase() === key)
    // A saved program or an open day may still say the name an exercise had before this gym changed it.
    || (key && state.serverExercises.find((e) => String(e.renamed_from || "").toLowerCase() === key)) || null;
}
function libraryDefaultsFrom(record) {
  if (!record) return null;
  const sets = parseInt(record.default_sets, 10);
  return {
    sets: sets > 0 ? sets : 1,
    reps: record.default_reps != null ? String(record.default_reps) : "1",
    time: record.default_time || "",
    load: record.default_load || "",
    rest: record.default_rest || "",
    tempo: record.default_tempo || "",
    velocity: record.default_velocity || "",
    power: record.default_power || "",
    pct: record.default_pct || "",
    restRep: record.default_rest_rep || "",
    distance: record.default_distance || "",
    intensityKind: record.intensity_kind || "",
    intensityValue: record.intensity_value || "",
    stations: record.default_stations || "",
    note: record.default_notes || "",
    videoUrl: record.video_url || "",
    completionOnly: !!record.completion_only
  };
}
function withPropertyDefaults(partial, defaults) {
  const sets = partial.sets || 1;
  const props = [];
  const extra = {};
  if (defaults) {
    // A lift tracks any mix of reps, time, and distance. Elsewhere distance stays a property.
    const dosed = (partial.type || "lift") === "lift";
    PROP_FIELDS.forEach(([key, arr]) => {
      if (dosed && key === "distance") return;
      const value = defaults[key];
      if (value != null && String(value) !== "") {
        props.push(key);
        extra[arr] = Array(sets).fill(String(value));
      }
    });
    if (defaults.intensityKind && String(defaults.intensityValue || "") !== "") {
      props.push("intensity");
      extra.intensityKind = defaults.intensityKind;
      extra.intensities = Array(sets).fill(String(defaults.intensityValue));
    }
    if (dosed && !partial.textOnly) {
      const time = String(defaults.time == null ? "" : defaults.time);
      const distance = String(defaults.distance == null ? "" : defaults.distance);
      if (time !== "") { partial.trackTime = true; extra.times = Array(sets).fill(time); }
      if (distance !== "") { partial.trackDistance = true; extra.distances = Array(sets).fill(distance); }
      if ((time !== "" || distance !== "") && String(defaults.reps == null ? "" : defaults.reps).trim() === "") partial.trackReps = false;
    }
    partial.libraryDefaults = {
      sets: defaults.sets, reps: defaults.reps, time: defaults.time || "", load: defaults.load, rest: defaults.rest,
      restRep: defaults.restRep, distance: defaults.distance,
      tempo: defaults.tempo, velocity: defaults.velocity, power: defaults.power, pct: defaults.pct,
      intensityKind: defaults.intensityKind || "", intensity: defaults.intensityValue || ""
    };
  }
  partial.props = props;
  return Object.assign(partial, extra);
}
function fromCatalog(entry) {
  const record = exerciseRecord(entry.name);
  const defaults = libraryDefaultsFrom(record);
  if (entry.type === "note") {
    return item({
      name: entry.name, type: "note", letter: "", sets: 0, reps: [],
      note: defaults ? (defaults.note || "") : "", trackReps: false, completionOnly: false,
      videoUrl: defaults && defaults.videoUrl ? defaults.videoUrl : ""
    });
  }
  if (entry.type === "questionnaire") {
    return item({
      name: entry.name, type: "questionnaire", letter: "A", sets: 1, reps: [1],
      questions: questionObjects(record ? (record.questions || []) : QUESTIONS), requireResponse: true, trackReps: false,
      videoUrl: defaults && defaults.videoUrl ? defaults.videoUrl : ""
    });
  }
  if (entry.type === "circuit") {
    const detail = defaults
      ? (defaults.stations || "")
      : (entry.name.includes("Sprint") ? SPRINT_DETAIL : entry.name.includes("Mobility") || entry.name.includes("Warm") ? MOBILITY_DETAIL : "Complete 1 round - 20 seconds on, 20 seconds off");
    const sets = defaults ? Math.max(1, Math.min(10, parseInt(defaults.sets, 10) || 1)) : 1;
    const rep = defaults ? (defaults.reps || "1") : "1";
    return item(withPropertyDefaults({
      name: entry.name, type: "circuit", letter: "A", sets, reps: Array(sets).fill(rep),
      detail, note: defaults ? (defaults.note || "") : "", completionOnly: true, trackReps: false,
      videoUrl: defaults && defaults.videoUrl ? defaults.videoUrl : ""
    }, defaults));
  }
  if (entry.type === "break") return item({ name: "Session Break", type: "break", letter: "", sets: 0, reps: [], trackReps: false });
  if (entry.type === "rest") return restItem(60);
  if (entry.type === "video") return item({ name: "Video", type: "video", letter: "", sets: 0, reps: [], trackReps: false });
  const sets = defaults ? Math.max(1, Math.min(10, parseInt(defaults.sets, 10) || 1)) : 1;
  const rep = defaults && defaults.reps != null && String(defaults.reps).trim() !== "" ? defaults.reps : "1";
  // Warm-ups and cooldowns are a block of text. Any other completion-only lift keeps its sets.
  const textOnly = !!(record && isTextOnlyCategory(record.category));
  const completionOnly = textOnly || !!(defaults && defaults.completionOnly);
  return item(withPropertyDefaults({
    name: entry.name, type: "lift", letter: "A", sets, reps: Array(sets).fill(rep),
    videoUrl: defaults && defaults.videoUrl ? defaults.videoUrl : "",
    // The library's notes and cues land in the item's additional info, where the athlete reads them.
    note: defaults ? (defaults.note || "") : "",
    completionOnly, textOnly
  }, defaults));
}

function blankDay(date, extra = {}) {
  return {
    date,
    title: extra.title || "",
    weekLabel: extra.weekLabel || weekName(date),
    recurring: extra.recurring || 0,
    color: extra.color || "#3b82f6",
    items: extra.items || [],
    savedFor: extra.savedFor || null,
    savedWorkoutId: extra.savedWorkoutId || null,
    assignmentId: extra.assignmentId || null
  };
}

// Today is the date where the person is, read from their device's time zone. A device that
// will not say which zone it is in is treated as being on Eastern time (Toronto).
const FALLBACK_TIME_ZONE = "America/Toronto";
function dateInZone(when, timeZone) {
  const parts = {};
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(when).forEach((part) => { parts[part.type] = part.value; });
  if (!/^\d{4}$/.test(parts.year || "") || !parts.month || !parts.day) throw new Error("no date");
  return parts.year + "-" + parts.month + "-" + parts.day;
}
function todayIso(when) {
  const now = when || new Date();
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone) return dateInZone(now, zone);
  } catch (e) { /* fall through to Eastern */ }
  try { return dateInZone(now, FALLBACK_TIME_ZONE); } catch (e) { /* no zone data at all */ }
  const pad = (n) => String(n).padStart(2, "0");
  return now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate());
}
const APP_TODAY = todayIso();

function weekName(date) {
  const start = sundayOf(date);
  const map = { "2026-09-27": "Week 3", "2026-10-04": "Week 4", "2026-10-11": "Week 5", "2026-10-18": "Week 6", "2026-10-25": "Week 7" };
  if (map[start]) return map[start];
  const anchor = new Date("2026-10-11T12:00:00");
  const diff = Math.round((new Date(start + "T12:00:00") - anchor) / (7 * 86400000));
  return "Week " + (5 + diff);
}

function sundayOf(date) {
  const d = new Date(date + "T12:00:00");
  d.setDate(d.getDate() - d.getDay());
  return iso(d);
}
function iso(d) {
  const z = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate());
}
function addDays(date, n) {
  const d = new Date(date + "T12:00:00");
  d.setDate(d.getDate() + n);
  return iso(d);
}
function fmtDay(date) {
  const d = new Date(date + "T12:00:00");
  const days = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
  const mon = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  return days[d.getDay()] + ", " + mon[d.getMonth()] + " " + d.getDate();
}
function fmtLong(date) {
  const d = new Date(date + "T12:00:00");
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}
function fmtShort(date) {
  const d = new Date(date + "T12:00:00");
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

// Searching for an exercise reads only letters and numbers: capitals, spaces, dashes, brackets and
// accents make no difference, so "db bench" finds "DB-Bench (Incline)". Several words may come in
// any order.
function searchKey(text) {
  return String(text == null ? "" : text).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}
function textMatches(text, query) {
  const q = searchKey(query);
  if (!q) return true;
  const hay = searchKey(text);
  if (hay.includes(q)) return true;
  const words = String(query).split(/[^\p{L}\p{N}]+/u).map(searchKey).filter(Boolean);
  return words.length > 1 && words.every((word) => hay.includes(word));
}
// Saved handout text for search. Drafts wait for a coach to approve them, so they stay out.
function descriptionSearchText(exerciseId) {
  if (!handoutsOn() || !state.descriptions) return "";
  return descriptionFor(exerciseId).text || "";
}
// Names first. Descriptions are searched only when no name in this list matches.
function filterExercisesByQuery(list, query) {
  const q = String(query == null ? "" : query).trim();
  if (!q) return { rows: list, fromDescriptions: false };
  const byName = list.filter((e) => textMatches(e.name, q));
  if (byName.length) return { rows: byName, fromDescriptions: false };
  const byDesc = list.filter((e) => {
    const text = descriptionSearchText(e.id);
    return text && textMatches(text, q);
  });
  return { rows: byDesc, fromDescriptions: byDesc.length > 0 };
}
function filterCatalogByQuery(list, query) {
  const q = String(query == null ? "" : query).trim();
  if (!q) return { rows: list, fromDescriptions: false };
  const byName = list.filter((c) => textMatches(c.name, q));
  if (byName.length) return { rows: byName, fromDescriptions: false };
  const byDesc = list.filter((c) => {
    const record = exerciseRecord(c.name);
    const text = record ? descriptionSearchText(record.id) : "";
    return text && textMatches(text, q);
  });
  return { rows: byDesc, fromDescriptions: byDesc.length > 0 };
}
const DESCRIPTION_SEARCH_HINT = "No names match. Showing exercises whose descriptions match.";
// Descriptions are read once the gym is known to have handouts, so a search can fall back to them.
function ensureSearchDescriptions() {
  if (!handoutsOn() || state.descriptions) return;
  loadDescriptions().then(() => render()).catch((err) => { console.error(err); });
}

const state = {
  view: "build",
  athleteId: "",
  weekStart: sundayOf(APP_TODAY),
  viewMode: "month",
  calendars: {},
  focusDay: APP_TODAY,
  hoverDay: APP_TODAY,
  searchDay: null,
  searchQ: "",
  pendingFocus: "",
  editor: null,
  propMenu: false,
  trackMenu: false,
  letterMenu: false,
  selLetterMenu: null,
  uploadPreview: null,
  libraryImport: null,
  optionsMenu: false,
  supersetMenu: false,
  dayMenu: null,
  recurMenu: null,
  colorMenu: null,
  sidebar: false,
  preview: null,
  previewTab: "exercise",
  modal: null,
  clipboard: null,
  clipHot: null,
  pick: null,
  buildOrigin: null,
  buildWeekCount: 0,
  buildScrollTop: 0,
  buildPrepend: null,
  buildJumpWeek: "",
  playingVideo: "",
  chainBox: null,
  titleEdit: null,
  weekNotes: {},
  questionBank: [],
  phases: {},
  // Notifications, and what athletes have written (their own view, the coach's, and Build's rail).
  notif: { unread: 0, items: [], loaded: false, open: false },
  // The gym's logo, shown in place of the wourkout name once signed in.
  brand: { gymId: null, logo: "" },
  myNotes: { items: [], at: 0, loaded: false, loading: false },
  coachNotes: { items: [], at: 0, loaded: false, loading: false },
  panelNotes: { key: "", loading: false, items: [] },
  replyDrafts: {},
  notifPrefs: null,
  phaseDraft: null,
  phaseMiniStart: null,
  weekNotesFolded: readFoldedWeeks(),
  undo: [],
  redo: [],
  history: [],
  toast: "",
  navMenu: null,
  navOpen: false,
  entryAthlete: null,
  entryDate: APP_TODAY,
  entryOpen: false,
  logs: {},
  feedMode: "athletes",
  feedTime: "all",
  feedWho: "all",
  feedQ: "",
  comments: {},
  posts: [],
  journal: [],
  userTab: "athletes",
  userQ: "",
  userSort: "last",
  coaches: [],
  athletes: [],
  groups: [],
  joinCodes: [],
  lifts: CATALOG.filter((c) => c.type !== "break").map((c, i) => ({ id: "l" + i, name: c.name, type: c.type === "lift" ? "Lifts" : c.type === "circuit" ? "Circuits" : c.type === "questionnaire" ? "Questionnaires" : "Lifts", tags: "N/A" })),
  liftQ: "",
  managing: "All",
  goals: [],
  docs: [],
  packets: [],
  attendance: {},
  invoices: [],
  billing: { loaded: false, loading: false, error: "", settings: null, canEdit: false, emailReady: true, sendHour: 8, plans: [], invoices: [] },
  reports: [],
  serverExercises: [],
  chains: [],
  serverRecords: [],
  personalBests: [],
  buildPanel: null,
  panelBests: {},
  toolForm: {},
  recurPick: 4,
  // Recurring a run of days at once: the day the menu is on through recurEnd.
  recurRange: false,
  recurEnd: null,
  // The open mini calendar: { key, month } (month is its first day).
  datePop: null,
  evals: [],
  prs: {},
  teamMode: "feed",
  teamGroup: "",
  teamFilter: false,
  boardAthlete: "",
  boardDate: "",
  compose: false,
  role: "coach",
  actingAthlete: null,
  serverUserId: null,
  selectedGoalAthlete: "all",
  serverUsers: {},
  athleteAssignments: [],
  athleteWorkouts: {},
  athleteOpenDate: null,
  openWorkout: null,
  openSession: null,
  auth: {
    isAuthenticated: false,
    user: null,
    token: localStorage.getItem("wourkout_token") || null,
    mode: "login",
    loading: false,
    error: "",
    success: "",
    resetToken: null,
    roleChoice: "athlete",
    regDraft: { name: "", username: "", email: "", password: "" },
    config: { supabase_url: "", supabase_anon_key: "", allow_google_oauth: false }
  },
  gymContext: null,
  gymActivity: null,
  calendarLoaded: {},
  calendarLoading: {},
  calendarRanges: {},
  myRange: null,
  sessionLoading: null,
  coachSessionLoading: null,
  hiddenExerciseIds: [],
  hiddenChainIds: [],
  showHiddenLibrary: false,
  swap: null,
  coachSessionFor: "",
  mySchedule: [],
  notesByWorkout: {},
  assignResult: "",
  roleError: ""
};

function cal() {
  if (!state.calendars[state.athleteId]) state.calendars[state.athleteId] = {};
  return state.calendars[state.athleteId];
}
function ensureDay(date, athleteId = state.athleteId) {
  const c = state.calendars[athleteId] || (state.calendars[athleteId] = {});
  if (!c[date]) {
    c[date] = blankDay(date);
    if (calRangeHas(athleteId, date)) c[date].hydrated = true;
  }
  if (!c[date].hydrated) wantCalendarDate(athleteId, date);
  return c[date];
}
function findItem(day, id) {
  return ensureDay(day).items.find((it) => it.id === id);
}
const UNDO_STEPS = 30;
const HISTORY_ROWS = 30;
// Taken before every change. A new change ends the chance to redo what was undone before it.
function snapshot() {
  state.undo.push(JSON.stringify(state.calendars));
  if (state.undo.length > UNDO_STEPS) state.undo.shift();
  state.redo = [];
}
function noteHist(text) {
  state.history.unshift({ t: new Date().toLocaleTimeString(), text, calendars: JSON.stringify(state.calendars) });
  state.history = state.history.slice(0, HISTORY_ROWS);
}
function askHistoryRestore(index) {
  const row = state.history[index];
  if (!row || !row.calendars) return;
  if (row.calendars === JSON.stringify(state.calendars)) {
    toast("The calendar is already at that action");
    return;
  }
  state.modal = {
    type: "confirm",
    title: "Discard later changes?",
    body: "Changes made after \"" + row.text + "\" will be discarded.",
    confirmLabel: "Discard and go back",
    onConfirm: () => restoreHistory(index)
  };
  render();
}
function restoreHistory(index) {
  const row = state.history[index];
  if (!row || !row.calendars) return;
  let restored;
  try { restored = JSON.parse(row.calendars); } catch (err) { return; }
  snapshot();
  const before = state.calendars;
  state.calendars = restored;
  state.editor = null;
  state.chainBox = null;
  state.modal = null;
  // Later rows are the changes being discarded, so they leave the list with the restore.
  state.history = state.history.slice(index);
  const days = Array.from(new Set(markCalendarDiff(before, restored)));
  const where = !days.length ? "" : days.length <= 3 ? " on " + days.map(fmtDayShort).join(", ") : " on " + days.length + " days";
  noteHist("Went back to an earlier change" + where);
  toast("Later changes discarded");
  render();
}
function toast(msg) {
  state.toast = msg;
  clearTimeout(toast._t);
  render();
  toast._t = setTimeout(() => {
    state.toast = "";
    // With someone typing, the message is taken off the page without redrawing it.
    if (!renderQuiet()) document.querySelectorAll(".toast").forEach((el) => el.remove());
  }, 2200);
}
function dismissToast() {
  state.toast = "";
  clearTimeout(toast._t);
}
function selectedItems(date) {
  return ensureDay(date).items.filter((it) => it.selected);
}

function normalizeUnit(value) {
  return String(value || "").toLowerCase() === "lbs" ? "lbs" : "kg";
}
function normalizeDistanceUnit(value) {
  const v = String(value || "").trim().toLowerCase();
  if (v === "km" || v === "kilometres" || v === "kilometers" || v === "kilometre" || v === "kilometer") return "km";
  if (v === "yd" || v === "yard" || v === "yards") return "yd";
  if (v === "mi" || v === "mile" || v === "miles") return "mi";
  return "m";
}
// Short form, for beside a number and in column headings.
function distanceAbbr(unit) {
  return normalizeDistanceUnit(unit);
}
// Full word, only for the unit picker.
function distanceChoice(unit) {
  return { m: "metres", km: "km", yd: "yards", mi: "miles" }[normalizeDistanceUnit(unit)] || "metres";
}
function unitWord(unit) {
  return unit === "lbs" ? "lbs" : "kg";
}
function unitTitle(unit) {
  return unit === "lbs" ? "Lbs" : "Kg";
}
function entryPerson() {
  if (state.role === "athlete") {
    const me = state.auth && state.auth.user;
    if (me) return { id: "u" + me.id, serverId: me.id, load_unit: me.load_unit, distance_unit: me.distance_unit, isGroup: false };
  }
  return ATHLETES.find((a) => a.id === state.entryAthlete)
    || buildAthletes().find((a) => a.id === state.entryAthlete && !a.isGroup)
    || null;
}
function entryUnit(who) {
  const person = who || entryPerson();
  return normalizeUnit(person && person.load_unit);
}
function displayUnit() {
  if (state.view === "entry" || state.view === "mine" || state.role === "athlete") return entryUnit();
  const person = athlete();
  if (!person || person.id === "none" || (person.isCalendar && !person.serverId)) return "";
  return normalizeUnit(person.load_unit);
}
function entryDistanceUnit(who) {
  const person = who || entryPerson();
  return normalizeDistanceUnit(person && person.distance_unit);
}
function displayDistanceUnit() {
  if (state.view === "entry" || state.view === "mine" || state.role === "athlete") return entryDistanceUnit();
  const person = athlete();
  if (!person || person.id === "none" || (person.isCalendar && !person.serverId)) return "m";
  return normalizeDistanceUnit(person.distance_unit);
}
function doseKeys(it) {
  if (!it) return [];
  if ((it.type || "lift") !== "lift") return ["reps"];
  const keys = [];
  if (it.trackReps !== false) keys.push("reps");
  if (it.trackTime) keys.push("time");
  if (it.trackDistance) keys.push("distance");
  return keys;
}
function doseArray(it, key) {
  const name = key === "time" ? "times" : key === "distance" ? "distances" : "reps";
  const sets = it.sets || 1;
  const arr = (it[name] || []).slice(0, sets);
  while (arr.length < sets) arr.push(arr.length ? arr[arr.length - 1] : "");
  return arr;
}
// A lone "A" typed into reps, time, or distance becomes as many, as long, or as far as possible.
const EFFORT_FILL = { reps: "AMAP", time: "ALAP", distance: "AFAP" };
function isEffortWord(value) {
  return /^A[MLF]AP\b/i.test(String(value == null ? "" : value).trim());
}
function effortFill(ev, el, key) {
  if (!el) return "";
  const word = EFFORT_FILL[key];
  const deleting = ev && /^(delete|history)/.test(ev.inputType || "");
  if (word && !deleting && /^a$/i.test(el.value.trim())) el.value = word;
  const wrap = el.closest ? el.closest(".set-val") : null;
  if (wrap) wrap.classList.toggle("is-effort", isEffortWord(el.value));
  return el.value;
}
function doseMark(key, value) {
  const raw = String(value == null || value === "" ? (key === "reps" ? "1" : "0") : value);
  if (isEffortWord(raw)) return raw;
  if (key === "time") return raw.replace(/s$/i, "") + "s";
  if (key === "distance") return raw + " " + distanceAbbr(displayDistanceUnit());
  return raw;
}
// A range of sets, "3-5": the athlete is shown five and has done the exercise after three.
// it.sets is the most, it.setsMin the fewest; 0 means there is no range.
function setsFloor(it) {
  const most = (it && it.sets) || 1;
  const least = parseInt(it && it.setsMin, 10) || 0;
  return least > 0 && least < most ? least : most;
}
function setsText(it) {
  const most = (it && it.sets) || 1;
  const least = setsFloor(it);
  return least < most ? least + "-" + most : String(most);
}
// What a coach typed for sets: "4", or "3-5" / "3 to 5". Null when it is neither.
function readSets(value) {
  const text = String(value == null ? "" : value).trim();
  const range = text.match(/^(\d+)\s*(?:-|–|—|to)\s*(\d+)$/i);
  const clamp = (n) => Math.max(1, Math.min(10, n));
  if (range) {
    const a = clamp(parseInt(range[1], 10));
    const b = clamp(parseInt(range[2], 10));
    const most = Math.max(a, b);
    const least = Math.min(a, b);
    return { sets: most, setsMin: least < most ? least : 0 };
  }
  if (!/^\d+$/.test(text)) return null;
  return { sets: clamp(parseInt(text, 10)), setsMin: 0 };
}
// "3 x 2 · 10 m": the first measure carries the set count, the rest follow it.
// Reps counted on each side read "3 x 8/side".
function doseText(it) {
  let keys = doseKeys(it);
  if (!keys.length) keys = ["reps"];
  const count = setsText(it);
  const ranged = setsFloor(it) < (it.sets || 1) ? " (" + count + " sets)" : "";
  const side = (key) => (key === "reps" && it.perSide ? "/side" : "");
  return keys.map((key, index) => {
    const values = doseArray(it, key);
    const same = values.every((v) => String(v) === String(values[0]));
    if (index === 0) return same ? count + " x " + doseMark(key, values[0]) + side(key) : values.map((v) => doseMark(key, v)).join(", ") + side(key) + ranged;
    return same ? doseMark(key, values[0]) + side(key) : values.map((v) => doseMark(key, v)).join("/") + side(key);
  }).join(" · ");
}
// Reps a coach marks per side: each number is done on the left and again on the right.
function repsWord(it) {
  return it && it.perSide ? "Reps/side" : "Reps";
}
function loadPhrase(loads, unit) {
  if (!(loads || []).some((x) => x !== "" && x != null)) return "";
  const suffix = unit ? " " + unitWord(unit) : "";
  return " · " + loads.map((x) => (x === "" || x == null ? "—" : String(x) + suffix)).join("/");
}
// The workout name is typed where it sits. A day with nothing on it reads Rest until it is named.
function dayTitleInput(date, day) {
  const empty = !(day.items || []).length;
  const shown = day.title === "Rest" && empty ? "" : (day.title || "");
  const hint = empty && (day.savedWorkoutId || day.title === "Rest") ? "Rest" : "Add Workout Name";
  return `<input class="day-title" type="text" aria-label="Workout name" data-focus="title-${date}" autocomplete="off" maxlength="120" placeholder="${hint}" value="${esc(shown)}" onfocus="beginDayTitle('${date}')" oninput="typeDayTitle('${date}', this.value)" onkeydown="dayTitleKey(event, '${date}')" onblur="endDayTitle('${date}')">`;
}
function scriptLine(it, opts) {
  if (it.type === "note") {
    const line = String(it.note || "").split("\n").filter(Boolean)[0] || "";
    return line || "Note";
  }
  if (it.type === "questionnaire") return (it.questions || []).length + " items";
  if (it.type === "break") return "Divider";
  if (it.type === "video") return it.videoUrl || "Video";
  if (it.type === "rest") return (it.reps[0] || 60) + "s";
  if (isTextOnlyItem(it)) {
    const line = String(it.note || "").split("\n").filter(Boolean)[0] || "";
    return line || "Tick off when done";
  }
  const loads = (it.loads || []).slice(0, it.sets || 1);
  const rests = (it.rests || []).slice(0, it.sets || 1);
  const plain = opts && opts.plain;
  const unit = plain ? "" : (opts && Object.prototype.hasOwnProperty.call(opts, "unit") ? (opts.unit || "") : displayUnit());
  const vol = doseText(it);
  const loadTxt = loadPhrase(loads, unit);
  const restTxt = rests.some((x) => x !== "" && x != null) ? " · rest " + rests.map((x) => x || "—").join("/") + "s" : "";
  const restReps = (it.restReps || []).slice(0, it.sets || 1);
  const restRepTxt = restReps.some((x) => x !== "" && x != null) ? " · rest/rep " + restReps.map((x) => x || "—").join("/") + "s" : "";
  if (it.type === "circuit") {
    return (it.detail || "Complete 1 round").split("\n")[0];
  }
  return vol + loadTxt + restTxt + restRepTxt + (it.note ? " · " + it.note : "");
}
function stats(day) {
  let s = 0, r = 0, v = 0;
  day.items.forEach((it) => {
    if (it.type === "break" || it.type === "video" || it.type === "questionnaire" || it.type === "note") return;
    s += it.sets || 0;
    if ((it.type || "lift") === "lift" && it.trackReps === false) return;
    (it.reps || []).forEach((rep, i) => {
      r += +rep || 0;
      v += (+rep || 0) * (+(it.loads[i]) || 0);
    });
  });
  return { s, r, v };
}
function letterCode(day, it) {
  // A chain is one place in its block, however many exercises it holds.
  const mine = (x) => x.id === it.id || (!!it.chainInstance && x.chainInstance === it.chainInstance);
  const same = day.items.filter((x, i) => x.letter === it.letter
    && (!x.chainInstance || day.items.findIndex((y) => y.chainInstance === x.chainInstance) === i));
  const n = same.findIndex(mine) + 1;
  return (it.letter || "•") + (same.length > 1 ? n : "1");
}
function reletter(day) {
  const letters = day.items.map((it) => it.letter).filter(Boolean);
  const unique = new Set(letters);
  if (unique.size !== letters.length) return;
  day.items.forEach((it, i) => { if (it.type !== "break" && it.type !== "rest" && it.type !== "video" && it.type !== "note") it.letter = LETTERS[Math.min(i, 9)]; });
}
function resizeSets(it, n) {
  n = Math.max(1, Math.min(10, n));
  const grow = (arr, fill) => {
    const next = arr.slice(0, n);
    while (next.length < n) next.push(arr[0] != null && arr[0] !== "" ? arr[arr.length - 1] : fill);
    return next;
  };
  it.sets = n;
  if ((it.setsMin || 0) >= n) it.setsMin = 0;
  it.reps = grow(it.reps, it.reps[0] || 1);
  ["loads", "rests", "restReps", "distances", "times", "intensities", "tempos", "velocities", "powers", "pcts"].forEach((k) => { it[k] = grow(it[k] || [], ""); });
}

function closeFloats() {
  state.chainBox = null;
  state.searchDay = null;
  state.swap = null;
  state.editor = null;
  state.propMenu = false;
  state.trackMenu = false;
  state.letterMenu = false;
  state.optionsMenu = false;
  state.supersetMenu = false;
  state.dayMenu = null;
  state.recurMenu = null;
  state.colorMenu = null;
  state.navMenu = null;
  state.teamFilter = false;
  state.athleteMenu = false;
}
function renderSoon() {
  clearTimeout(renderSoon._t);
  renderSoon._t = setTimeout(render, 0);
}
// A redraw swaps every box on the page for a new one. Voice dictation (and any keyboard that
// composes text before committing it) is still attached to the old box when that happens, and
// then writes what was said a second time into the new one. So a redraw nobody asked for, such
// as the one after an autosave, waits until the box being typed in is left.
function isTextBox(el) {
  if (!el || !el.tagName) return false;
  const tag = String(el.tagName).toLowerCase();
  if (tag === "textarea") return true;
  if (tag !== "input") return false;
  const type = String(el.type || "text").toLowerCase();
  return ["text", "search", "email", "url", "tel", "number", "password"].indexOf(type) >= 0;
}
function typingBox() {
  const el = document.activeElement;
  if (!isTextBox(el)) return null;
  const root = document.getElementById("app");
  return root && root.contains && root.contains(el) ? el : null;
}
// For redraws that follow something in the background. True when the page was redrawn now.
function renderQuiet() {
  if (typingBox()) {
    render.waiting = true;
    return false;
  }
  render();
  return true;
}
function renderWaiting() {
  if (!render.waiting || render.busy) return;
  renderSoon();
}
// Redrawing a page someone is logging on.
//
// Swapping the whole page out destroys the box being typed in. On an iPhone that happens just as
// the keyboard closes: the page is briefly empty, Safari loses its place in it, and the arrows
// above the keyboard have no next box to go to. So a redraw of the same page changes only what is
// different and leaves every box, and the scroll, where it was.
function nodeKey(node) {
  if (node.nodeType !== 1) return "";
  return node.id || node.getAttribute("data-key") || node.getAttribute("data-focus") || "";
}
function sameNode(a, b) {
  return a.nodeType === b.nodeType && a.nodeName === b.nodeName && nodeKey(a) === nodeKey(b);
}
function patchChildren(from, to) {
  let a = from.firstChild;
  let b = to.firstChild;
  while (b) {
    const nextB = b.nextSibling;
    if (a && sameNode(a, b)) {
      const nextA = a.nextSibling;
      patchNode(a, b);
      a = nextA;
    } else {
      const key = nodeKey(b);
      let moved = null;
      for (let n = a; key && n && !moved; n = n.nextSibling) if (sameNode(n, b)) moved = n;
      if (moved) {
        from.insertBefore(moved, a);
        patchNode(moved, b);
      } else {
        from.insertBefore(b, a);
      }
    }
    b = nextB;
  }
  while (a) {
    const nextA = a.nextSibling;
    from.removeChild(a);
    a = nextA;
  }
}
function patchNode(a, b) {
  if (a.nodeType !== 1) {
    if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue;
    return;
  }
  const tag = a.nodeName;
  const wasDefault = a.defaultValue;
  Array.from(a.attributes).forEach((at) => { if (!b.hasAttribute(at.name)) a.removeAttribute(at.name); });
  Array.from(b.attributes).forEach((at) => { if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value); });
  if (tag === "TEXTAREA") {
    if (wasDefault !== b.defaultValue) a.defaultValue = b.defaultValue;
  } else {
    patchChildren(a, b);
  }
  if (tag === "INPUT" && (a.type === "checkbox" || a.type === "radio")) {
    a.checked = b.checked;
  } else if (tag === "SELECT" || tag === "TEXTAREA" || (tag === "INPUT" && a.type !== "file")) {
    if (a.value === b.value) return;
    // What is being typed stays. So does a message not sent yet, which only its own box holds.
    if (a === document.activeElement && a.dataset.keep != null) return;
    if (a.dataset.draft != null && wasDefault === b.defaultValue) return;
    const start = a === document.activeElement ? a.selectionStart : null;
    a.value = b.value;
    if (start != null) { try { a.setSelectionRange(start, start); } catch (e) { /* not a text box */ } }
  }
}
function drawPage(root, markup) {
  const page = [state.role, state.view, state.entryAthlete || ""].join("|");
  const logging = state.view === "entry" || state.role === "athlete";
  if (logging && drawPage.page === page && root.firstChild) {
    const next = document.createElement("div");
    next.innerHTML = markup;
    patchChildren(root, next);
  } else {
    root.innerHTML = markup;
  }
  drawPage.page = page;
}
const composing = { el: null };
function render() {
  const root = document.getElementById("app");
  if (!root) return;
  const active = document.activeElement;
  // Text still being composed in the focused box is not in it for good yet: redraw once it is.
  if (composing.el) {
    if (composing.el === active && isTextBox(active)) {
      render.waiting = true;
      return;
    }
    composing.el = null;
  }
  render.waiting = false;
  const focusId = active && active.dataset ? active.dataset.focus : null;
  const selStart = active && active.selectionStart;
  const selEnd = active && active.selectionEnd;
  // A set box the athlete is typing in keeps what they typed when a save elsewhere redraws the page.
  const keptValue = active && active.dataset && active.dataset.keep != null ? active.value : null;
  const phaseScroll = document.querySelector('.build-panel[data-panel="phases"] .bp-scroll');
  const phaseScrollTop = phaseScroll ? phaseScroll.scrollTop : 0;
  const chainScroll = document.querySelector(".editor.chain-box");
  const chainScrollKey = chainScroll ? chainScroll.dataset.chainBox : "";
  const chainScrollTop = chainScroll ? chainScroll.scrollTop : 0;
  document.querySelectorAll("body > .search-pop").forEach((el) => el.remove());
  if (!state.auth || !state.auth.isAuthenticated) {
    root.className = "light";
    drawPage.page = "";
    root.innerHTML = renderLoginGate() + (state.toast ? `<div class="toast">${esc(state.toast)}</div>` : "") + modalHtml();
    return;
  }
  if (state.auth.returnToApp && state.auth.user && !state.auth.user.needs_onboarding) {
    root.className = "light";
    drawPage.page = "";
    root.innerHTML = appSignInDoneHtml();
    return;
  }
  if (state.auth.user && state.auth.user.needs_onboarding) {
    root.className = "light";
    drawPage.page = "";
    root.innerHTML = renderCodeGate() + (state.toast ? `<div class="toast">${esc(state.toast)}</div>` : "") + modalHtml();
    return;
  }
  if (state.auth.user && state.auth.user.needs_contact_consent) {
    root.className = "light";
    drawPage.page = "";
    root.innerHTML = renderContactGate() + (state.toast ? `<div class="toast">${esc(state.toast)}</div>` : "") + modalHtml();
    return;
  }
  const light = state.view !== "build" && state.view !== "mine";
  root.className = (light ? "light" : state.view === "build" ? "fit" : "") + (state.role === "athlete" ? " is-athlete" : "");
  const toastHtml = state.toast ? `<div class="toast">${esc(state.toast)}</div>` : "";
  const pending = state.pendingFocus;
  if (pending) state.pendingFocus = "";
  // Swapping the page out blurs the focused box; handlers check this so they do not read it as leaving.
  render.busy = true;
  const calTop = () => { const cal = document.querySelector(".build-cal"); return cal ? cal.scrollTop : 0; };
  let placedAt = 0;
  try {
    drawPage(root, nav() + '<div class="shell">' + body() + "</div>" + toastHtml + modalHtml());
    // The notes boxes take their heights before anything is measured against the calendar.
    if (state.view === "build") fitNoteBoxes();
    // The calendar's scroll comes back first. The new page starts at the top, and a box placed
    // against that would sit in the wrong spot until the next frame: a press arriving in between
    // (a redraw during a save is when it does) lands on the calendar underneath the box.
    restoreBuildScroll();
    placedAt = calTop();
    // The editor before the search: the swap search hangs off the exercise name inside it.
    placeEditorPop(true);
    placeSearchPop();
    if (chainScrollTop) {
      const chainBox = document.querySelector(".editor.chain-box");
      if (chainBox && chainBox.dataset.chainBox === chainScrollKey) chainBox.scrollTop = chainScrollTop;
    }
    if (phaseScrollTop) {
      const panel = document.querySelector('.build-panel[data-panel="phases"] .bp-scroll');
      if (panel) panel.scrollTop = phaseScrollTop;
    }
    const focusKey = pending || focusId;
    if (focusKey) {
      const el = document.querySelector(`[data-focus="${focusKey}"]`);
      if (el) {
        if (!pending && keptValue != null && el.dataset && el.dataset.keep != null && el.value !== keptValue) el.value = keptValue;
        // A box that only has its focus handed back is already where the person left it.
        if (pending) el.focus();
        else if (el !== document.activeElement) el.focus({ preventScroll: true });
        if (!pending && selStart != null && el.setSelectionRange) {
          try { el.setSelectionRange(selStart, selEnd == null ? selStart : selEnd); } catch (e) { /* ignore */ }
        }
      }
    }
  } finally {
    render.busy = false;
  }
  // Giving a field the focus can scroll the calendar, so put it back and the boxes with it.
  restoreBuildScroll();
  if (calTop() !== placedAt) {
    placeEditorPop(true);
    placeSearchPop();
  }
}

function placeSearchPop() {
  const pop = document.querySelector(".search-pop");
  if (!pop || !state.searchDay) return;
  const day = document.querySelector('.day[data-day="' + state.searchDay + '"]');
  const swapAnchor = state.swap ? document.querySelector(".editor.build-editor .name-swap") : null;
  const anchor = swapAnchor || (day && day.querySelector("button.add-ex"));
  if (!anchor) return;
  // Moving the popup again would take focus out of its search box, so attach it once.
  if (pop.parentNode !== document.body) document.body.appendChild(pop);
  pop.classList.add("is-fixed");
  pop.classList.toggle("is-swap", !!swapAnchor);
  const margin = 8;
  const gap = 6;
  const header = document.querySelector(".topnav");
  const minTop = (header ? header.getBoundingClientRect().bottom : 0) + margin;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const maxW = Math.max(160, vw - margin * 2);
  const maxH = Math.max(160, vh - minTop - margin);
  pop.style.position = "fixed";
  pop.style.right = "auto";
  pop.style.bottom = "auto";
  // Pictures need room: three or four across, and a list that scrolls inside the popup.
  const visual = searchIsVisual();
  pop.style.width = Math.min(visual ? 460 : 280, maxW) + "px";
  pop.style.maxHeight = (visual ? Math.min(maxH, 480) : maxH) + "px";
  pop.style.left = "0px";
  pop.style.top = minTop + "px";
  const pw = pop.offsetWidth;
  const ph = Math.min(pop.scrollHeight, visual ? Math.min(maxH, 480) : maxH);
  const rect = anchor.getBoundingClientRect();
  let top = rect.top - ph - gap;
  const below = rect.bottom + gap;
  if (swapAnchor && below + ph <= vh - margin) top = below;
  if (top < minTop && below + ph <= vh - margin) top = below;
  if (top < minTop) top = minTop;
  if (top + ph > vh - margin) top = Math.max(minTop, vh - margin - ph);
  let left = rect.left;
  if (left + pw > vw - margin) left = vw - margin - pw;
  if (left < margin) left = margin;
  pop.style.top = Math.round(top) + "px";
  pop.style.left = Math.round(left) + "px";
  pop.classList.add("is-placed");
}

// Which side of its day the open edit box was put on. A redraw of the same box keeps that, so a
// change inside it (one more set makes it wider) never moves the buttons sideways out from under
// the pointer. Its height is always worked out afresh from its exercise's row, so it stays beside
// the row however the calendar is scrolled.
let editorPin = null;
function placeEditorPop(keep) {
  const pop = document.querySelector(".editor.build-editor");
  const box = state.editor ? null : state.chainBox;
  if (!pop || !(state.editor || box)) { editorPin = null; return; }
  const pinKey = box ? "chain|" + box.date + "|" + box.instance : state.editor.day + "|" + state.editor.id;
  const day = document.querySelector('.day[data-day="' + (box ? box.date : state.editor.day) + '"]');
  const row = !day ? null : box
    ? Array.from(day.querySelectorAll("[data-chain-instance]")).find((el) => el.dataset.chainInstance === box.instance)
    : day.querySelector('.ex:not(.chain-head)[data-id="' + state.editor.id + '"]');
  const anchor = row || day;
  if (!anchor) return;
  const margin = 8;
  const gap = 6;
  const header = document.querySelector(".topnav");
  const minTop = (header ? header.getBoundingClientRect().bottom : 0) + margin;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  // A long chain scrolls inside its box, which never grows past the window.
  if (box) pop.style.maxHeight = Math.max(160, vh - minTop - margin) + "px";
  const pw = pop.offsetWidth;
  const ph = pop.offsetHeight;
  const column = (day || anchor).getBoundingClientRect();
  const rect = anchor.getBoundingClientRect();
  let left = column.right + gap;
  if (left + pw > vw - margin) left = column.left - gap - pw;
  if (left < margin) left = Math.max(margin, Math.min(vw - margin - pw, rect.left));
  if (keep && editorPin && editorPin.key === pinKey) {
    // Same box, redrawn or scrolled: hold its edge against the day, and only pull it back if it
    // would leave the window.
    left = editorPin.left + (column.left - editorPin.columnLeft);
    left = Math.max(margin, Math.min(left, vw - margin - pw));
  } else {
    editorPin = { key: pinKey, left, columnLeft: column.left };
  }
  let top = rect.top - 8;
  if (top + ph > vh - margin) top = vh - margin - ph;
  if (top < minTop) top = minTop;
  pop.style.left = Math.round(left) + "px";
  pop.style.top = Math.round(top) + "px";
  pop.classList.add("is-placed");
}

// A gym's logo takes the place of the wourkout name in the top bar and the menu, for everyone
// signed in to that gym. The last one seen is kept on the device so it is there at once next time.
const BRAND_KEY = "wourkout_brand";
function readBrandCache(gymId) {
  try {
    const saved = JSON.parse(localStorage.getItem(BRAND_KEY) || "null");
    return saved && saved.gymId === gymId && typeof saved.logo === "string" ? saved.logo : "";
  } catch (err) {
    return "";
  }
}
function keepBrand(gymId, logo) {
  state.brand = { gymId, logo: logo || "" };
  try { localStorage.setItem(BRAND_KEY, JSON.stringify(state.brand)); } catch (err) { /* shown this visit only */ }
}
function loadBrand(user) {
  const gymId = (user && user.gym_id) || null;
  if (!gymId) { state.brand = { gymId: null, logo: "" }; return Promise.resolve(); }
  if (state.brand.gymId === gymId && loadBrand.asked === gymId) return Promise.resolve();
  if (state.brand.gymId !== gymId) state.brand = { gymId, logo: readBrandCache(gymId) };
  loadBrand.asked = gymId;
  return api("GET", "/api/gym/brand").then((res) => {
    if (state.brand.gymId !== gymId) return;
    const logo = (res && res.logo) || "";
    const changed = logo !== state.brand.logo;
    keepBrand(gymId, logo);
    if (changed) renderQuiet();
  }).catch(() => { loadBrand.asked = null; });
}
function safeLogo(logo) {
  return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo || "") ? logo : "";
}
function wordmarkHtml() {
  const logo = safeLogo(state.brand && state.brand.logo);
  if (!logo) return "w<span>ourkout</span>";
  const user = state.auth && state.auth.user;
  return `<img class="brand-logo" src="${logo}" alt="${esc((user && user.gym_name) || "Home")}">`;
}
// The image is drawn down to a size that suits the bar before it is sent, so a photo straight
// off a phone works and nothing large is stored.
const LOGO_BOX = { width: 480, height: 144 };
const LOGO_LIMIT = 280000;
function shrinkLogo(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type || "")) { reject(new Error("Choose a PNG, JPEG or WebP image.")); return; }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("That image could not be read."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("That image could not be read."));
      img.onload = () => {
        const scale = Math.min(1, LOGO_BOX.width / img.width, LOGO_BOX.height / img.height);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        // PNG keeps a see-through background. WebP is the fallback for a busy image.
        let out = canvas.toDataURL("image/png");
        if (out.length > LOGO_LIMIT) out = canvas.toDataURL("image/webp", 0.85);
        if (out.length > LOGO_LIMIT || !safeLogo(out)) { reject(new Error("That image is too detailed for a logo. Try a simpler one.")); return; }
        resolve(out);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
async function saveGymLogo(logo) {
  const user = state.auth && state.auth.user;
  try {
    const res = await api("PUT", "/api/gym/brand", { logo });
    keepBrand((user && user.gym_id) || state.brand.gymId, (res && res.logo) || "");
    toast(logo ? "Logo saved" : "Logo removed");
  } catch (err) {
    toast(err.message || "Could not save the logo");
  }
}
async function pickGymLogo(input) {
  const file = input && input.files && input.files[0];
  if (!file) return;
  try {
    await saveGymLogo(await shrinkLogo(file));
  } catch (err) {
    toast(err.message || "Could not use that image");
  }
  if (input) input.value = "";
}
function removeGymLogo() {
  state.modal = {
    type: "confirm", title: "Remove the logo?", body: "The top bar goes back to the wourkout name for everyone in this gym.",
    confirmLabel: "Remove logo", onConfirm: () => { state.modal = null; saveGymLogo(""); }
  };
  render();
}
function gymLogoCard() {
  const logo = safeLogo(state.brand && state.brand.logo);
  return `<section class="ui-card">${uiCardHead("Gym logo", null, "Shown in place of the wourkout name at the top, to your coaches and athletes once they are signed in.")}
    <div class="ui-card-body ui-stack" style="gap:12px">
      ${logo ? `<div class="brand-preview"><img src="${logo}" alt="Current logo"></div>` : `<p class="ui-hint">No logo yet.</p>`}
      <p class="ui-hint">PNG, JPEG or WebP. The bar is dark, so a light or white logo on a see-through background reads best.</p>
      <div class="ui-inline">
        <label class="btn btn-secondary brand-pick">${logo ? "Replace logo" : "Upload logo"}<input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Choose a logo image" onchange="pickGymLogo(this)"></label>
        ${logo ? `<button class="btn btn-ghost btn-danger" type="button" onclick="removeGymLogo()">Remove</button>` : ""}
      </div>
    </div>
  </section>`;
}
function heldRoles(user) {
  if (user && Array.isArray(user.roles) && user.roles.length) return user.roles;
  const role = !user || !user.role ? "athlete" : (user.role === "student" ? "athlete" : user.role);
  return [role];
}
function land(user) {
  state.auth.user = user;
  // Invoices are read again for whoever is signed in now, in the view they are in now.
  Object.assign(state.billing, { loaded: false, error: "", plans: [], invoices: [] });
  state.serverUserId = user.id;
  const roles = heldRoles(user);
  const requested = user.role === "student" ? "athlete" : (user.role || roles[0]);
  state.role = roles.includes(requested) ? requested : roles[0];
  state.roleError = "";
  if (user.needs_onboarding) {
    state.view = "join";
    return;
  }
  // Every way in passes through here: signing in, coming back with a saved sign-in, switching view.
  startNotifications();
  loadBrand(user);
  loadHealth();
  if (state.role === "admin") state.view = "admin";
  else if (state.role === "coach") state.view = "squad";
  else {
    state.view = "mine";
    state.actingAthlete = user.username || "me";
    state.athleteId = user.username || "me";
    state.openWorkout = null;
    state.athleteOpenDate = null;
  }
}
async function enterApp(data) {
  if (data.access_token) {
    localStorage.setItem("wourkout_token", data.access_token);
    localStorage.setItem("wourkout_token_at", String(Date.now()));
    state.auth.token = data.access_token;
  }
  state.auth.isAuthenticated = true;
  land(data.user || data);
  if (state.auth.user.needs_onboarding) return;
  if (state.role === "athlete") {
    await loadMySchedule();
    await loadOwnJournal();
  } else await loadGymContext();
  if (state.role !== "athlete") loadExercises();
}
const NOTE_SKIP = {
  Rests: 1, RestReps: 1, Distances: 1, Times: 1, Intensities: 1, IntensityKind: 1,
  Tempos: 1, Velocities: 1, Powers: 1, Pcts: 1, Props: 1, Flags: 1, Additional: 1, Seeded: 1, SetsMin: 1
};
function taggedValue(lines, label) {
  const line = lines.find((row) => row.indexOf(label + ":") === 0) || "";
  return line ? line.slice(label.length + 1) : "";
}
function splitTag(lines, label) {
  const value = taggedValue(lines, label);
  return value ? value.split(",") : [];
}
function parseNotes(notes, restSeconds) {
  const lines = String(notes || "").split("\n");
  const plainLines = lines.filter((line) => !NOTE_SKIP[line.split(":")[0]] && line.trim() !== "");
  let rests = splitTag(lines, "Rests");
  if (!rests.length && restSeconds) rests = [String(restSeconds)];
  const additional = lines.filter((line) => line.indexOf("Additional:") === 0).map((line) => line.slice("Additional:".length)).join("\n");
  return {
    plainLines,
    rests,
    tempos: splitTag(lines, "Tempos"),
    velocities: splitTag(lines, "Velocities"),
    powers: splitTag(lines, "Powers"),
    pcts: splitTag(lines, "Pcts"),
    restReps: splitTag(lines, "RestReps"),
    distances: splitTag(lines, "Distances"),
    times: splitTag(lines, "Times"),
    intensities: splitTag(lines, "Intensities"),
    intensityKind: taggedValue(lines, "IntensityKind"),
    setsMin: parseInt(taggedValue(lines, "SetsMin"), 10) || 0,
    props: splitTag(lines, "Props").filter(Boolean),
    flags: splitTag(lines, "Flags"),
    additional
  };
}
function inferProps(parsed, loads) {
  const props = parsed.props.slice();
  const add = (key, arr) => {
    if (!props.includes(key) && (arr || []).some((x) => x !== "" && x != null)) props.push(key);
  };
  add("load", loads);
  add("rest", parsed.rests);
  add("restRep", parsed.restReps);
  add("distance", parsed.distances);
  add("tempo", parsed.tempos);
  add("velocity", parsed.velocities);
  add("power", parsed.powers);
  add("pct", parsed.pcts);
  if (parsed.intensityKind && props.indexOf("intensity") < 0) props.push("intensity");
  return props;
}
function itemNotes(it) {
  const sets = it.sets || 1;
  const lines = [];
  if (it.type === "circuit") {
    if (it.detail) lines.push(it.detail);
    String(it.note || "").split("\n").forEach((line) => { if (line) lines.push("Additional:" + line); });
  } else if (it.note) {
    lines.push(it.note);
  }
  if ((it.props || []).length) lines.push("Props:" + it.props.join(","));
  const flags = [];
  const dosed = (it.type || "lift") === "lift";
  if (dosed) {
    // dose2: reps, time, and distance each have their own row. Time and distance sit in Times and Distances.
    flags.push("dose2");
    if (it.trackTime) flags.push("trackTime");
    if (it.trackDistance) flags.push("trackDistance");
    if (it.trackReps === false) flags.push("noTrackReps");
  } else {
    if (it.trackTime) flags.push("trackTime");
    else if (it.trackDistance) flags.push("trackDistance");
    if (it.type === "circuit" || it.type === "questionnaire") {
      if (it.trackReps) flags.push("trackReps");
    } else if (it.trackReps === false && !it.trackTime && !it.trackDistance) flags.push("noTrackReps");
  }
  if (it.trackVolume) flags.push("trackVolume");
  if (it.type === "questionnaire" && it.requireResponse) flags.push("requireResponse");
  if (dosed && it.perSide) flags.push("perSide");
  if (it.type === "rest") flags.push("rest");
  if (it.type === "circuit" && it.completionOnly === false) flags.push("noCompletionOnly");
  else if (it.completionOnly) flags.push("completionOnly");
  if (dosed && it.completionOnly && it.textOnly) flags.push("textOnly");
  if (flags.length) lines.push("Flags:" + flags.join(","));
  if (it.intensityKind) lines.push("IntensityKind:" + it.intensityKind);
  if ((it.type || "lift") === "lift" && setsFloor(it) < sets) lines.push("SetsMin:" + setsFloor(it));
  const keys = {
    Rests: "rests", RestReps: "restReps", Distances: "distances", Intensities: "intensities",
    Tempos: "tempos", Velocities: "velocities", Powers: "powers", Pcts: "pcts"
  };
  if (dosed) {
    if (it.trackTime) keys.Times = "times";
    if (!it.trackDistance) delete keys.Distances;
  }
  Object.keys(keys).forEach((label) => {
    const tagged = taggedList(label, (it[keys[label]] || []).slice(0, sets));
    if (tagged) lines.push(tagged);
  });
  return lines.filter(Boolean).join("\n");
}
// A rest is saved as the library exercise "Rest Time" with a rest flag. Days saved before the
// flag still name it, so the name alone also marks a rest.
const REST_NAME = "Rest Time";
function isRestName(name) {
  return String(name || "").trim().toLowerCase() === REST_NAME.toLowerCase();
}
function restItem(seconds, extra) {
  const secs = String(seconds == null || seconds === "" ? 60 : seconds).replace(/s$/i, "").trim() || "60";
  return Object.assign(item({ name: REST_NAME, type: "rest", letter: "", sets: 1, reps: [secs], note: secs + "s", trackReps: false }), extra || {});
}
function workoutToDayItems(workout) {
  if (!workout || !Array.isArray(workout.exercises)) return [];
  return workout.exercises.slice().sort((a, b) => (a.order_index || 0) - (b.order_index || 0)).map((we) => {
    const parsed = parseNotes(we.notes, we.rest_seconds);
    const flags = parsed.flags;
    const loads = String(we.target_weight || "").split(",");
    const cat = String((we.exercise && we.exercise.category) || "");
    if (flags.indexOf("rest") >= 0 || isRestName(we.exercise && we.exercise.name)) {
      const firstRep = String(we.target_reps || "").split(",")[0].trim();
      const seconds = (parsed.times[0] && String(parsed.times[0]).trim()) || (firstRep && firstRep !== "1" ? firstRep : "") || "60";
      return restItem(seconds, {
        id: "wx" + we.id,
        weId: we.id,
        exerciseId: we.exercise_id,
        letter: we.chain_instance ? (we.superset_group || "") : "",
        chainId: we.chain_id || null,
        chainInstance: we.chain_instance || "",
        chainName: we.chain_name || "",
        chainKind: we.chain_kind || "",
        chainOrder: we.chain_order || 0,
        chainCoachOpen: !!we.chain_coach_open,
        chainAthleteOpen: !!we.chain_athlete_open
      });
    }
    const type = dayItemType(cat, parsed);
    const sets = type === "note" ? 0 : (we.prescribed_sets || 1);
    // Days saved before dose2 kept seconds or distance in the reps row. upgradeDose moves them out.
    const dose2 = type === "lift" && flags.indexOf("dose2") >= 0;
    const trackTime = flags.indexOf("trackTime") >= 0;
    const trackDistance = (dose2 || !trackTime) && flags.indexOf("trackDistance") >= 0;
    const reps = String(we.target_reps || "1").split(",").map((part) => {
      const value = part.trim();
      return trackTime && !dose2 ? value.replace(/s$/i, "") : value;
    });
    const completionOnly = type === "circuit" ? flags.indexOf("noCompletionOnly") < 0 : flags.indexOf("completionOnly") >= 0;
    return upgradeDose(item({
      dose: dose2 ? 2 : 1,
      times: parsed.times.length ? parsed.times.map((value) => String(value).replace(/s$/i, "")) : Array(sets).fill(""),
      id: "wx" + we.id,
      weId: we.id,
      name: (we.exercise && we.exercise.name) || "Exercise",
      // A note is not an exercise, so it never carries a letter.
      letter: type === "note" && !we.chain_instance ? "" : (we.chain_instance ? (we.superset_group || "") : (we.superset_group || "A")),
      type,
      sets,
      reps: type === "note" ? [] : reps,
      loads,
      rests: parsed.rests.length ? parsed.rests : Array(sets).fill(""),
      restReps: parsed.restReps.length ? parsed.restReps : Array(sets).fill(""),
      distances: parsed.distances.length ? parsed.distances : Array(sets).fill(""),
      intensities: parsed.intensities.length ? parsed.intensities : Array(sets).fill(""),
      intensityKind: parsed.intensityKind || "",
      tempos: parsed.tempos,
      velocities: parsed.velocities,
      powers: parsed.powers,
      pcts: parsed.pcts,
      props: type === "lift" ? inferProps(parsed, loads).filter((key) => key !== "distance") : inferProps(parsed, loads),
      detail: type === "circuit" ? parsed.plainLines.join("\n") : "",
      note: type === "circuit"
        ? parsed.additional
        : (parsed.plainLines.join("\n") || (type === "note" ? ((we.exercise && we.exercise.default_notes) || "") : "")),
      questions: type === "questionnaire"
        ? questionObjects(we.exercise && (we.exercise.questions || []).length ? we.exercise.questions : (parsed.plainLines.length ? parsed.plainLines : QUESTIONS))
        : [],
      trackTime,
      trackDistance,
      trackReps: dose2
        ? flags.indexOf("noTrackReps") < 0
        : ((trackTime || trackDistance)
          ? false
          : ((type === "circuit" || type === "questionnaire") ? flags.indexOf("trackReps") >= 0 : flags.indexOf("noTrackReps") < 0)),
      trackVolume: flags.indexOf("trackVolume") >= 0,
      requireResponse: type === "questionnaire" && flags.indexOf("requireResponse") >= 0,
      perSide: type === "lift" && flags.indexOf("perSide") >= 0,
      setsMin: type === "lift" && parsed.setsMin > 0 && parsed.setsMin < sets ? parsed.setsMin : 0,
      completionOnly,
      textOnly: type === "lift" && completionOnly && (flags.indexOf("textOnly") >= 0 || isTextOnlyCategory(cat)),
      exerciseId: we.exercise_id,
      videoUrl: we.video_url || (we.exercise && we.exercise.video_url) || "",
      chainId: we.chain_id || null,
      chainInstance: we.chain_instance || "",
      chainName: we.chain_name || "",
      chainKind: we.chain_kind || "",
      chainOrder: we.chain_order || 0,
      chainCoachOpen: !!we.chain_coach_open,
      chainAthleteOpen: !!we.chain_athlete_open
    }));
  });
}
// Bring an item saved in the old shape up to dose2. Old lifts kept one measure in the reps
// row, named by trackTime or trackDistance, and held an extra distance as a property.
function upgradeDose(it) {
  if (!it || it.dose === 2) return it;
  const sets = it.sets || 1;
  const filled = (arr) => (arr || []).some((x) => x !== "" && x != null);
  if ((it.type || "lift") === "lift") {
    const main = (it.reps || []).slice();
    const extraDistance = (it.props || []).indexOf("distance") >= 0 || filled(it.distances);
    const moved = it.trackTime ? "time" : (it.trackDistance ? "distance" : "");
    if (it.trackTime) {
      it.times = main.map((value) => String(value == null ? "" : value).replace(/s$/i, ""));
      it.trackDistance = extraDistance;
    } else if (it.trackDistance) {
      it.distances = main;
    } else {
      it.trackDistance = extraDistance;
    }
    if (moved) {
      it.reps = Array(sets).fill("1");
      it.trackReps = false;
    }
    it.props = (it.props || []).filter((key) => key !== "distance");
    if (it.textOnly == null) {
      const record = exerciseRecord(it.name);
      it.textOnly = !!(it.completionOnly && record && isTextOnlyCategory(record.category));
    }
  }
  if (!Array.isArray(it.times)) it.times = Array(sets).fill("");
  it.textOnly = !!it.textOnly;
  it.dose = 2;
  return it;
}

const autosaveTimers = {};
const daySaveLock = {};
const daySaveWaiting = {};
const AUTOSAVE_MS = 500;

function daySaveKey(athleteId, date) {
  return athleteId + "\n" + date;
}
function draftStoreKey() {
  const id = state.auth && state.auth.user && state.auth.user.id;
  return "wourkout_day_drafts:" + (id || "local");
}
function readDrafts() {
  try {
    const raw = localStorage.getItem(draftStoreKey());
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (err) {
    return {};
  }
}
function writeDrafts(all) {
  try {
    if (!all || !Object.keys(all).length) localStorage.removeItem(draftStoreKey());
    else localStorage.setItem(draftStoreKey(), JSON.stringify(all));
  } catch (err) { /* the in-memory day still autosaves */ }
}
function draftPayload(day) {
  const items = JSON.parse(JSON.stringify(day.items || [])).map((it) => {
    delete it.selected;
    delete it._set1Session;
    return it;
  });
  return {
    editSeq: day.editSeq || 1,
    title: day.title || "",
    weekLabel: day.weekLabel || "",
    color: day.color || "",
    recurring: day.recurring || 0,
    recurWeeks: day.recurWeeks || 0,
    recurFrom: day.recurFrom || null,
    savedWorkoutId: day.savedWorkoutId || null,
    assignmentId: day.assignmentId || null,
    items
  };
}
function storeDraft(athleteId, date, day) {
  const all = readDrafts();
  if (!all[athleteId]) all[athleteId] = {};
  all[athleteId][date] = draftPayload(day);
  writeDrafts(all);
}
function clearDraft(athleteId, date) {
  const all = readDrafts();
  if (!all[athleteId] || !all[athleteId][date]) return;
  delete all[athleteId][date];
  if (!Object.keys(all[athleteId]).length) delete all[athleteId];
  writeDrafts(all);
}
function noteDayEdit(date, athleteId) {
  athleteId = athleteId || state.athleteId;
  if (!date || !athleteId || athleteId === "none") return;
  const day = ensureDay(date, athleteId);
  day.edited = true;
  day.editSeq = (day.editSeq || 0) + 1;
  if (!day.hydrated) return;
  storeDraft(athleteId, date, day);
  scheduleAutosave(athleteId, date);
}
function scheduleAutosave(athleteId, date) {
  const day = (state.calendars[athleteId] || {})[date];
  if (!day || !day.edited || !day.hydrated) return;
  const key = daySaveKey(athleteId, date);
  clearTimeout(autosaveTimers[key]);
  autosaveTimers[key] = setTimeout(() => {
    delete autosaveTimers[key];
    queueDaySave(athleteId, date, { explicit: false });
  }, AUTOSAVE_MS);
}
// One save per day runs at a time. A save still waiting its turn reads the day when it starts,
// so further edits ride along with it instead of lining up a save each.
function queueDaySave(athleteId, date, opts) {
  const key = daySaveKey(athleteId, date);
  const waiting = daySaveWaiting[key];
  if (waiting) {
    if (opts.explicit) waiting.opts.explicit = true;
    if (!opts.ifEdited) waiting.opts.ifEdited = false;
    return waiting.run;
  }
  const entry = { opts: { explicit: !!opts.explicit, ifEdited: !!opts.ifEdited } };
  const prev = daySaveLock[key] || Promise.resolve();
  entry.run = prev.then(() => {
    if (daySaveWaiting[key] === entry) delete daySaveWaiting[key];
    return saveDayNow(athleteId, date, entry.opts);
  }).catch((err) => { console.error(err); });
  daySaveWaiting[key] = entry;
  daySaveLock[key] = entry.run;
  return entry.run;
}
async function saveDayNow(athleteId, date, opts) {
  const day = (state.calendars[athleteId] || {})[date];
  if (!day) return;
  if (!day.hydrated) {
    if (opts.explicit) toast("That day is still loading");
    return;
  }
  if (!opts.explicit && !day.edited) return;
  // Closing the editor on a day autosave already wrote has nothing left to send.
  if (opts.ifEdited && !day.edited && day.savedWorkoutId) return;
  const seq = day.editSeq || 0;
  const ok = await publishDay(date, { quiet: !opts.explicit, athleteId });
  const after = (state.calendars[athleteId] || {})[date];
  if (!after) return;
  if (!ok) {
    after.saveFails = (after.saveFails || 0) + 1;
    if (!opts.explicit && after.edited && after.saveFails <= 3) {
      setTimeout(() => scheduleAutosave(athleteId, date), Math.min(8000, 1000 * after.saveFails));
    }
    return;
  }
  after.saveFails = 0;
  if ((after.editSeq || 0) === seq) {
    after.edited = false;
    clearDraft(athleteId, date);
  } else if (after.edited) scheduleAutosave(athleteId, date);
}
function flushAutosaves() {
  Object.keys(autosaveTimers).forEach((key) => {
    clearTimeout(autosaveTimers[key]);
    delete autosaveTimers[key];
  });
  Object.keys(state.calendars || {}).forEach((athleteId) => {
    Object.keys(state.calendars[athleteId] || {}).forEach((date) => {
      const day = state.calendars[athleteId][date];
      if (day && day.edited && day.hydrated) queueDaySave(athleteId, date, { explicit: false });
    });
  });
}
function dayFromDraft(athleteId, date, draft, local) {
  const day = blankDay(date, {
    title: draft.title || "",
    weekLabel: draft.weekLabel || weekName(date),
    recurring: draft.recurring || 0,
    color: draft.color || (local && local.color) || "#3b82f6",
    items: (draft.items || []).map(upgradeDose),
    savedFor: athleteId,
    savedWorkoutId: (local && local.savedWorkoutId) || draft.savedWorkoutId || null,
    assignmentId: (local && local.assignmentId) || draft.assignmentId || null
  });
  day.recurWeeks = draft.recurWeeks || 0;
  day.recurFrom = draft.recurFrom || null;
  day.hydrated = true;
  day.edited = true;
  day.editSeq = draft.editSeq || 1;
  if (local && local.savedAt) day.savedAt = local.savedAt;
  return day;
}
function applyDrafts(athleteId) {
  const bucket = readDrafts()[athleteId] || {};
  const calObj = state.calendars[athleteId] || (state.calendars[athleteId] = {});
  Object.keys(bucket).forEach((date) => {
    const local = calObj[date];
    if (local && local.hydrated && local.edited) return;
    calObj[date] = dayFromDraft(athleteId, date, bucket[date], local);
    scheduleAutosave(athleteId, date);
  });
}
// A day saved without a name is stored as "Workout WED, NOV 11". In the builder that is still
// an unnamed day, so the name box stays empty instead of filling with the stand-in.
function builderTitle(workout) {
  const title = String((workout && workout.title) || "").trim();
  return /^Workout [A-Z]{3}, [A-Z]{3} \d{1,2}$/i.test(title) ? "" : title;
}
function mergeShellEdit(athleteId, date, local, entry) {
  const w = entry.workout;
  const serverItems = workoutToDayItems(w);
  const localItems = local.items || [];
  const cleared = !localItems.length && local.title === "Rest" && serverItems.length > 0;
  const added = localItems.filter((it) => !serverItems.some((row) => row.id === it.id));
  const titleChanged = !!(local.title && local.title !== builderTitle(w));
  const day = blankDay(date, {
    title: cleared ? "Rest" : ((added.length || titleChanged) && local.title ? local.title : builderTitle(w)),
    weekLabel: w.description || local.weekLabel || weekName(date),
    items: cleared ? [] : serverItems.concat(added),
    savedFor: athleteId,
    savedWorkoutId: w.id,
    assignmentId: entry.assignment_id,
    color: local.color,
    recurring: local.recurring
  });
  day.recurWeeks = local.recurWeeks || 0;
  day.recurFrom = local.recurFrom || null;
  day.hydrated = true;
  day.edited = cleared || added.length > 0 || titleChanged;
  day.editSeq = local.editSeq || 1;
  if (day.edited) {
    storeDraft(athleteId, date, day);
    scheduleAutosave(athleteId, date);
  }
  return day;
}
function daySignature(day) {
  if (!day) return "";
  const items = (day.items || []).map((it) => ({
    name: it.name || "",
    type: it.type || "",
    letter: it.letter || "",
    sets: it.sets || 0,
    setsMin: setsFloor(it) < (it.sets || 1) ? setsFloor(it) : 0,
    reps: it.reps || [],
    loads: it.loads || [],
    rests: it.rests || [],
    restReps: it.restReps || [],
    distances: it.distances || [],
    times: it.times || [],
    intensities: it.intensities || [],
    intensityKind: it.intensityKind || "",
    tempos: it.tempos || [],
    velocities: it.velocities || [],
    powers: it.powers || [],
    pcts: it.pcts || [],
    props: it.props || [],
    detail: it.detail || "",
    note: it.note || "",
    questions: it.questions || [],
    trackTime: !!it.trackTime,
    trackDistance: !!it.trackDistance,
    trackReps: it.trackReps !== false,
    trackVolume: !!it.trackVolume,
    completionOnly: !!it.completionOnly,
    textOnly: !!it.textOnly,
    requireResponse: !!it.requireResponse,
    videoUrl: it.videoUrl || "",
    exerciseId: it.exerciseId || null,
    chainId: it.chainId || null,
    chainInstance: it.chainInstance || "",
    chainName: it.chainName || "",
    chainKind: it.chainKind || "",
    chainOrder: it.chainOrder || 0,
    chainCoachOpen: !!it.chainCoachOpen,
    chainAthleteOpen: !!it.chainAthleteOpen
  }));
  return JSON.stringify({
    title: day.title || "",
    color: day.color || "",
    recurWeeks: day.recurWeeks || 0,
    recurFrom: day.recurFrom || "",
    items
  });
}
// Marks every day that differs for saving, and returns their dates.
function markCalendarDiff(before, after) {
  const changed = [];
  const athleteIds = new Set(Object.keys(before || {}).concat(Object.keys(after || {})));
  athleteIds.forEach((athleteId) => {
    const dates = new Set(Object.keys((before && before[athleteId]) || {}).concat(Object.keys((after && after[athleteId]) || {})));
    dates.forEach((date) => {
      const prev = before && before[athleteId] && before[athleteId][date];
      const next = after && after[athleteId] && after[athleteId][date];
      if (!next || daySignature(prev) === daySignature(next)) return;
      noteDayEdit(date, athleteId);
      changed.push(date);
    });
  });
  return changed.sort();
}
function installBuildAutosave() {
  if (installBuildAutosave.done) return;
  installBuildAutosave.done = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushAutosaves();
  });
  window.addEventListener("pagehide", () => flushAutosaves());
}

// A calendar is read a span of dates at a time, not all at once, so the request stays the same
// size however long the programme runs. state.calendarRanges[targetId] lists the spans loaded,
// sorted and merged. A day counts as known (hydrated) only inside one, and nothing saves a day
// that is not known, so a day outside them is never written over blind. Asking for a day
// outside them (ensureDay) reads its weeks.
const CAL_BACK_DAYS = 28;
// Past the last day asked for, read beyond the furthest recurring copy (8 weeks), so a recurring
// day always sees what is already on the weeks it copies to.
const CAL_AHEAD_DAYS = 84;
const calendarQueue = {};
function calRanges(targetId) {
  return (state.calendarRanges && state.calendarRanges[targetId]) || [];
}
function calRangeHas(targetId, start, end) {
  const last = end || start;
  return calRanges(targetId).some((r) => r.start <= start && r.end >= last);
}
function addCalRange(targetId, start, end) {
  if (!state.calendarRanges) state.calendarRanges = {};
  const merged = [];
  calRanges(targetId).concat([{ start, end }]).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0)).forEach((r) => {
    const prev = merged[merged.length - 1];
    if (prev && r.start <= addDays(prev.end, 1)) {
      if (r.end > prev.end) prev.end = r.end;
    } else merged.push({ start: r.start, end: r.end });
  });
  state.calendarRanges[targetId] = merged;
}
// The parts of start..end not loaded yet.
function uncoveredSpans(targetId, start, end) {
  const spans = [];
  let cursor = start;
  calRanges(targetId).forEach((r) => {
    if (r.end < cursor || r.start > end) return;
    if (r.start > cursor) spans.push({ start: cursor, end: addDays(r.start, -1) });
    if (r.end >= cursor) cursor = addDays(r.end, 1);
  });
  if (cursor <= end) spans.push({ start: cursor, end });
  return spans;
}
function calendarQueryFor(targetId) {
  if (!targetId || targetId === "none") return "";
  const person = targetById(targetId);
  if (!person) return "";
  if (person.isCalendar && person.calendarId) return "calendar_id=" + encodeURIComponent(person.calendarId);
  if (person.serverId) return "user_id=" + encodeURIComponent(person.serverId);
  return "";
}
function calendarAnchor() {
  if (state.view === "entry" && state.entryDate) return state.entryDate;
  if (state.view === "whiteboard" && state.boardDate) return state.boardDate;
  return state.weekStart || APP_TODAY;
}
// Reads for one calendar run one after another, so each sees what the last one loaded.
function queueCalendarLoad(targetId, task) {
  const prev = calendarQueue[targetId] || Promise.resolve();
  const run = prev.then(task);
  calendarQueue[targetId] = run.catch(() => {});
  return run;
}
// Days read for start..end take the place of what is held for them, except a day being edited.
function applyCalendarEntries(targetId, entries, start, end, started) {
  if (!state.calendars[targetId]) state.calendars[targetId] = {};
  const calObj = state.calendars[targetId];
  const seen = {};
  (entries || []).forEach((entry) => {
    if (!entry.workout || !entry.scheduled_date) return;
    const date = entry.scheduled_date;
    seen[date] = true;
    const local = calObj[date];
    if (local && local.hydrated && local.edited) return;
    if (local && local.savedAt && local.savedAt > started) return;
    if (local && local.edited && !local.hydrated) {
      calObj[date] = mergeShellEdit(targetId, date, local, entry);
      return;
    }
    const w = entry.workout;
    calObj[date] = blankDay(date, {
      title: builderTitle(w),
      weekLabel: w.description || weekName(date),
      items: workoutToDayItems(w),
      savedFor: targetId,
      savedWorkoutId: w.id,
      assignmentId: entry.assignment_id
    });
    calObj[date].hydrated = true;
  });
  Object.keys(calObj).forEach((date) => {
    if (date < start || date > end || seen[date]) return;
    const local = calObj[date];
    if (!local || local.hydrated) return;
    local.hydrated = true;
    // Edited before its weeks arrived, on a day with nothing saved: keep the edit and save it.
    if (local.edited) {
      storeDraft(targetId, date, local);
      scheduleAutosave(targetId, date);
    }
  });
}
async function fetchCalendarSpan(targetId, start, end) {
  const query = calendarQueryFor(targetId);
  if (!query) return false;
  const started = Date.now();
  state.calendarLoading[targetId] = (state.calendarLoading[targetId] || 0) + 1;
  try {
    const entries = await api("GET", "/api/calendar/schedule?" + query + "&start=" + start + "&end=" + end);
    applyCalendarEntries(targetId, entries, start, end, started);
    addCalRange(targetId, start, end);
    state.calendarLoaded[targetId] = true;
    applyDrafts(targetId);
    render();
    return true;
  } catch (err) {
    console.error("Failed to load calendar schedule:", err);
    applyDrafts(targetId);
    return false;
  } finally {
    state.calendarLoading[targetId] = Math.max(0, (state.calendarLoading[targetId] || 1) - 1);
  }
}
// Read (or read again) a calendar: the weeks around the day being looked at, and every span
// already loaded, so what is on screen is fresh.
async function loadCalendarSchedule(targetId, anchor) {
  const query = calendarQueryFor(targetId);
  if (!query) return;
  const week = sundayOf(anchor || calendarAnchor());
  let start = addDays(week, -CAL_BACK_DAYS);
  let end = addDays(week, CAL_AHEAD_DAYS + 6);
  // Build shows a run of weeks around the one picked: read all of them in this same request.
  if (!anchor && state.view === "build" && state.buildOrigin && state.buildWeekCount) {
    if (state.buildOrigin < start) start = state.buildOrigin;
    const lastShown = addDays(state.buildOrigin, state.buildWeekCount * 7 - 1);
    if (addDays(lastShown, CAL_AHEAD_DAYS) > end) end = addDays(lastShown, CAL_AHEAD_DAYS);
  }
  calRanges(targetId).forEach((r) => {
    if (r.start < start) start = r.start;
    if (r.end > end) end = r.end;
  });
  // The same read already on its way (say, sign-in and then opening Build) is not sent twice.
  const key = start + ":" + end;
  const running = loadCalendarSchedule.running[targetId];
  if (running && running.key === key) return running.promise;
  loadWeekNotes(targetId, "?" + query);
  loadPhases(targetId, "?" + query);
  const promise = queueCalendarLoad(targetId, () => fetchCalendarSpan(targetId, start, end));
  loadCalendarSchedule.running[targetId] = { key, promise };
  promise.finally(() => {
    if (loadCalendarSchedule.running[targetId] && loadCalendarSchedule.running[targetId].promise === promise) delete loadCalendarSchedule.running[targetId];
  });
  return promise;
}
loadCalendarSchedule.running = {};
// Whether start..end still has to be read before it may be written: the calendar is one this
// page reads from the server, and those days are not loaded yet.
function calendarNeedsLoad(targetId, start, end) {
  if (!calendarQueryFor(targetId)) return false;
  if (!state.calendarLoaded[targetId] && !state.calendarLoading[targetId]) return false;
  return !calRangeHas(targetId, start, end || start);
}
// Make sure start..end of a calendar is loaded, with weeks either side. Resolves to whether it is.
function ensureCalendarRange(targetId, start, end) {
  const last = end || start;
  if (!calendarQueryFor(targetId)) return Promise.resolve(false);
  if (calRangeHas(targetId, start, last)) return Promise.resolve(true);
  return queueCalendarLoad(targetId, async () => {
    if (calRangeHas(targetId, start, last)) return true;
    const spans = uncoveredSpans(targetId, addDays(start, -CAL_BACK_DAYS), addDays(last, CAL_AHEAD_DAYS));
    for (const span of spans) await fetchCalendarSpan(targetId, span.start, span.end);
    return calRangeHas(targetId, start, last);
  });
}
// A screen asked for a day that is not loaded. Days asked for in the same moment share a read.
function wantCalendarDate(targetId, date) {
  if (!targetId || !date) return;
  if (!state.calendarLoaded[targetId] && !state.calendarLoading[targetId]) return;
  if (calRangeHas(targetId, date)) return;
  const want = wantCalendarDate.dates[targetId] || (wantCalendarDate.dates[targetId] = { start: date, end: date });
  if (date < want.start) want.start = date;
  if (date > want.end) want.end = date;
  if (wantCalendarDate.timer) return;
  wantCalendarDate.timer = setTimeout(() => {
    const all = wantCalendarDate.dates;
    wantCalendarDate.dates = {};
    wantCalendarDate.timer = null;
    Object.keys(all).forEach((id) => ensureCalendarRange(id, all[id].start, all[id].end));
  }, 0);
}
wantCalendarDate.dates = {};

const WEEK_NOTE_SAVE_MS = 600;
const weekNoteTimers = {};
function weekNoteTarget(targetId) {
  const person = targetById(targetId);
  if (!person) return null;
  if (person.isCalendar && person.calendarId) return { calendar_id: person.calendarId };
  if (person.serverId) return { user_id: person.serverId };
  return null;
}
async function loadWeekNotes(targetId, query) {
  try {
    const rows = await api("GET", "/api/calendar/week-notes" + query);
    const notes = state.weekNotes[targetId] || (state.weekNotes[targetId] = {});
    (rows || []).forEach((row) => {
      if (weekNoteTimers[targetId + "|" + row.week_start]) return;
      notes[row.week_start] = row.body || "";
    });
    if (state.view === "build" && state.athleteId === targetId) render();
  } catch (err) {
    console.error("Failed to load week notes:", err);
  }
}
function weekNote(week, targetId = state.athleteId) {
  return ((state.weekNotes[targetId] || {})[week]) || "";
}
// A phase has three boxes: goals, schedule, and notes. A week has one, its notes.
const PHASE_BOXES = [["goals", "Goals"], ["schedule", "Schedule"], ["notes", "Notes"]];
function weekHasText(week, targetId = state.athleteId) {
  return !!weekNote(week, targetId).trim();
}

// ---------------------------------------------------------------------------
// Bullets in the notes boxes. The text stays plain: a bullet is a "•" at the start of a line.
//   "- " or "* " at the start of a line becomes a bullet;
//   Enter on a bullet starts the next one, and on an empty bullet steps back out;
//   Tab on a bullet indents it a level, Shift+Tab brings it back.
// ---------------------------------------------------------------------------
const BULLETS = ["•", "◦", "▪"];
const BULLET_INDENT = "    ";
const BULLET_LINE = /^( *)([•◦▪]) ?(.*)$/;
function bulletLevel(indent) {
  return Math.min(BULLETS.length - 1, Math.floor(String(indent || "").length / BULLET_INDENT.length));
}
function bulletStart(level) {
  return BULLET_INDENT.repeat(level) + BULLETS[level] + " ";
}
// What a key does to the text, or null when the key should do what it always does.
function bulletEdit(value, start, end, key, shift) {
  const text = String(value || "");
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  let lineEnd = text.indexOf("\n", end);
  if (lineEnd < 0) lineEnd = text.length;
  if (key === " ") {
    if (start !== end) return null;
    const typed = text.slice(lineStart, start).match(/^( *)[-*]$/);
    if (!typed) return null;
    const made = bulletStart(bulletLevel(typed[1]));
    return { value: text.slice(0, lineStart) + made + text.slice(start), start: lineStart + made.length, end: lineStart + made.length };
  }
  if (key === "Enter") {
    if (start !== end || shift) return null;
    const line = text.slice(lineStart, lineEnd).match(BULLET_LINE);
    if (!line) return null;
    const level = bulletLevel(line[1]);
    if (!line[3].trim()) {
      const made = level > 0 ? bulletStart(level - 1) : "";
      return { value: text.slice(0, lineStart) + made + text.slice(lineEnd), start: lineStart + made.length, end: lineStart + made.length };
    }
    const made = "\n" + bulletStart(level);
    return { value: text.slice(0, start) + made + text.slice(start), start: start + made.length, end: start + made.length };
  }
  if (key === "Tab") {
    const lines = text.slice(lineStart, lineEnd).split("\n");
    if (!BULLET_LINE.test(lines[0])) return null;
    let firstDelta = 0;
    let total = 0;
    let changed = false;
    const next = lines.map((line, index) => {
      const m = line.match(BULLET_LINE);
      if (!m) return line;
      const level = bulletLevel(m[1]);
      const to = Math.max(0, Math.min(BULLETS.length - 1, level + (shift ? -1 : 1)));
      if (to === level) return line;
      changed = true;
      const made = bulletStart(to) + m[3];
      if (index === 0) firstDelta = made.length - line.length;
      total += made.length - line.length;
      return made;
    });
    // Shift+Tab on a bullet already at the edge leaves the box, as Shift+Tab does anywhere else.
    if (!changed) return shift ? null : { value: text, start, end };
    const newStart = Math.max(lineStart, start + firstDelta);
    return { value: text.slice(0, lineStart) + next.join("\n") + text.slice(lineEnd), start: newStart, end: start === end ? newStart : end + total };
  }
  return null;
}
function noteKey(ev) {
  if (!ev || ev.isComposing || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const key = ev.key === "Spacebar" ? " " : ev.key;
  if (key !== "Tab" && key !== "Enter" && key !== " ") return;
  const el = ev.target;
  if (!el || el.selectionStart == null) return;
  const edit = bulletEdit(el.value, el.selectionStart, el.selectionEnd, key, ev.shiftKey);
  if (!edit) return;
  ev.preventDefault();
  if (edit.value !== el.value) {
    el.value = edit.value;
    el.setSelectionRange(edit.start, edit.end);
    if (typeof el.oninput === "function") el.oninput({ target: el });
  }
}
// Boxes that sit side by side are all as tall as the fullest one, and never shorter than a few
// lines, so the three line up whatever is in them and grow together as one fills.
function fitNoteBoxes(scope) {
  const root = scope && scope.querySelectorAll ? scope : document;
  const sets = Array.from(root.querySelectorAll("[data-fit-group]")).map((group) => Array.from(group.querySelectorAll("textarea")))
    .concat(Array.from(root.querySelectorAll("textarea[data-fit]")).map((box) => [box]))
    .filter((boxes) => boxes.length);
  if (!sets.length) return;
  // All the writes, then all the reads, then all the writes: the page is laid out once, not
  // once per box.
  sets.forEach((boxes) => boxes.forEach((box) => { box.style.height = "auto"; }));
  const heights = sets.map((boxes) => Math.max.apply(null, boxes.map((box) => box.scrollHeight || 0)));
  sets.forEach((boxes, index) => {
    if (heights[index]) boxes.forEach((box) => { box.style.height = (heights[index] + 2) + "px"; });
  });
}
function readFoldedWeeks() {
  try {
    return JSON.parse(localStorage.getItem("wourkout_week_notes_folded") || "{}") || {};
  } catch (err) {
    return {};
  }
}
function weekNoteOpen(week, targetId = state.athleteId) {
  const key = targetId + "|" + week;
  if (key in state.weekNotesFolded) return !state.weekNotesFolded[key];
  return weekHasText(week, targetId) || weekPhaseNotes(week, targetId).length > 0;
}
function toggleWeekNote(week, ev) {
  if (ev) ev.stopPropagation();
  const key = state.athleteId + "|" + week;
  const open = weekNoteOpen(week);
  state.weekNotesFolded[key] = open;
  try { localStorage.setItem("wourkout_week_notes_folded", JSON.stringify(state.weekNotesFolded)); } catch (err) { /* per-viewer only */ }
  if (!open) state.pendingFocus = "week-note-" + week;
  render();
}
function setWeekNote(week, value) {
  const targetId = state.athleteId;
  const notes = state.weekNotes[targetId] || (state.weekNotes[targetId] = {});
  notes[week] = value;
  const key = targetId + "|" + week;
  clearTimeout(weekNoteTimers[key]);
  weekNoteTimers[key] = setTimeout(() => saveWeekNote(targetId, week), WEEK_NOTE_SAVE_MS);
}
function flushWeekNote(week) {
  const key = state.athleteId + "|" + week;
  if (!weekNoteTimers[key]) return;
  clearTimeout(weekNoteTimers[key]);
  saveWeekNote(state.athleteId, week);
}
// Clicking out of a week note folds it. A render hands focus straight back to the
// same textarea, so the fold waits a tick and only lands on a real click-away.
function blurWeekNote(week) {
  flushWeekNote(week);
  flushPhaseBoxes();
  const targetId = state.athleteId;
  setTimeout(() => {
    // Moving between the week's boxes (its own notes and its phase's three) is not a click-away.
    const active = document.activeElement;
    const home = active && active.closest ? active.closest("[data-week-notes]") : null;
    if (home && home.dataset && home.dataset.weekNotes === week) return;
    if (state.athleteId !== targetId || !weekNoteOpen(week, targetId)) return;
    // A week showing its phase's notes stays open; only the coach folds it.
    if (weekPhaseNotes(week, targetId).length) return;
    state.weekNotesFolded[targetId + "|" + week] = true;
    try { localStorage.setItem("wourkout_week_notes_folded", JSON.stringify(state.weekNotesFolded)); } catch (err) { /* per-viewer only */ }
    render();
  }, 0);
}
async function saveWeekNote(targetId, week) {
  const key = targetId + "|" + week;
  delete weekNoteTimers[key];
  const target = weekNoteTarget(targetId);
  if (!target) return;
  try {
    await api("PUT", "/api/calendar/week-notes", Object.assign({ week_start: week, body: weekNote(week, targetId) }, target));
  } catch (err) {
    console.error("Failed to save week note:", err);
    toast("Week note did not save");
  }
}
// A phase's goals, schedule, and notes are typed right where they show: above the weeks of the
// phase. Typing in one saves the phase a moment later, the way a week's own notes save.
const phaseBoxTimers = {};
function setPhaseBox(phaseId, box, value) {
  const targetId = state.athleteId;
  const p = phasesFor(targetId).find((row) => row.id === phaseId);
  if (!p || !PHASE_BOXES.some(([key]) => key === box)) return;
  p[box] = value;
  if (state.phaseDraft && state.phaseDraft.id === phaseId) state.phaseDraft[box] = value;
  const key = targetId + "|" + phaseId;
  if (phaseBoxTimers[key]) clearTimeout(phaseBoxTimers[key].timer);
  phaseBoxTimers[key] = { targetId, phaseId, timer: setTimeout(() => savePhaseBoxes(targetId, phaseId), WEEK_NOTE_SAVE_MS) };
}
function flushPhaseBoxes() {
  Object.keys(phaseBoxTimers).forEach((key) => {
    const waiting = phaseBoxTimers[key];
    clearTimeout(waiting.timer);
    savePhaseBoxes(waiting.targetId, waiting.phaseId);
  });
}
async function savePhaseBoxes(targetId, phaseId) {
  delete phaseBoxTimers[targetId + "|" + phaseId];
  const target = weekNoteTarget(targetId);
  const p = phasesFor(targetId).find((row) => row.id === phaseId);
  if (!target || !p) return;
  try {
    await api("PUT", "/api/calendar/phases/" + phaseId, Object.assign({
      name: p.name, goals: p.goals || "", schedule: p.schedule || "", notes: p.notes || "",
      color: p.color || "", start_date: p.start_date, end_date: p.end_date
    }, target));
  } catch (err) {
    console.error("Failed to save phase notes:", err);
    toast("Phase notes did not save");
  }
}
const BULLET_HINT = "Type - and a space for a bullet. Tab indents it.";
function weekNoteHtml(week) {
  const open = weekNoteOpen(week);
  const phases = weekPhases(week);
  const phaseNotes = weekPhaseNotes(week);
  const hasText = weekHasText(week);
  const own = weekNote(week);
  const firstPhase = phaseNotes[0] ? phaseNotes[0].name + ": " + (PHASE_BOXES.map(([box]) => String(phaseNotes[0][box] || "").trim()).find(Boolean) || "") : "";
  const preview = (own.trim() || firstPhase).split("\n")[0];
  const toggle = `<button type="button" class="week-note-toggle" aria-expanded="${open ? "true" : "false"}" onclick="toggleWeekNote('${week}', event)">${open ? "▾ Notes" : (hasText || phaseNotes.length) ? "▸ Notes" : "+ Notes"}</button>`;
  if (!open) return `${toggle}${preview ? `<span class="week-note-preview">${esc(preview)}</span>` : ""}`;
  // The phase's goals, schedule, and notes: three columns the same height. Below them, the
  // week's own notes, the full width.
  const placeholders = { goals: "What this phase is for.", schedule: "Training days, testing, time off.", notes: "Loading, what to watch." };
  const phaseBlocks = phases.map((p) => {
    const columns = PHASE_BOXES.map(([box, label]) => `<label class="phase-col"><span class="week-box-h">${label}</span>
        <textarea class="week-note phase-box" rows="3" data-focus="phase-${p.id}-${week}-${box}" aria-label="${label} for ${esc(p.name)}" placeholder="${placeholders[box]}" oninput="setPhaseBox(${p.id}, '${box}', this.value); fitNoteBoxes(this.closest('[data-fit-group]').parentNode)" onkeydown="noteKey(event)" onblur="blurWeekNote('${week}')">${esc(p[box] || "")}</textarea></label>`).join("");
    return `<div class="phase-note" style="border-left-color:${esc(p.color)}">
        <div class="phase-note-h"><b>${esc(p.name)}</b><span>Phase</span><button type="button" class="week-note-toggle" title="Change this phase's name, colour, or dates" onclick="openPhase(${p.id}, event)">Edit phase</button></div>
        <div class="phase-cols" data-fit-group>${columns}</div>
      </div>`;
  }).join("");
  const weekBox = `<label class="week-own"><span class="week-box-h">This week</span>
      <textarea class="week-note" rows="2" data-fit data-focus="week-note-${week}" aria-label="Notes for this week" placeholder="Programming notes for this week. Athletes never see these." oninput="setWeekNote('${week}', this.value); fitNoteBoxes(this.parentNode)" onkeydown="noteKey(event)" onblur="blurWeekNote('${week}')">${esc(own)}</textarea></label>`;
  return `${toggle}<span class="week-note-private">Coaches only · ${BULLET_HINT}</span><div class="week-open" data-week-notes="${week}" onclick="event.stopPropagation()">${phaseBlocks}${weekBox}</div>`;
}

function syncFromGymContext() {
  const ctx = state.gymContext;
  if (!ctx) return;
  ATHLETES.length = 0;
  state.athletes = [];
  state.coaches = [];
  state.groups = (ctx.teams || []).map((t) => t.name);
  (ctx.athletes || []).forEach((u) => {
    const id = "u" + u.id;
    const parts = String(u.name || u.email || "Athlete").trim().split(/\s+/);
    const first = parts[0] || u.name || "Athlete";
    const last = parts.slice(1).join(" ");
    ATHLETES.push({
      id,
      name: u.name || u.email,
      email: u.email || "",
      serverId: u.id,
      team_id: u.team_id,
      team_name: u.team_name || "",
      load_unit: normalizeUnit(u.load_unit),
      distance_unit: normalizeDistanceUnit(u.distance_unit)
    });
    state.athletes.push({
      id,
      serverId: u.id,
      first,
      last,
      email: u.email || "",
      activity: u.latest_note ? "Logged note" : "Enrolled",
      groups: u.team_name || "—",
      team_id: u.team_id,
      load_unit: normalizeUnit(u.load_unit),
      distance_unit: normalizeDistanceUnit(u.distance_unit),
      cals: u.calendar_name || "—",
      calendar_id: u.calendar_id || null,
      linkSignIn: !!u.link_sign_in,
      reminderTime: u.reminder_time || "",
      hiddenFromCoaches: !!u.hidden_from_coaches,
      role: "athlete"
    });
    if (!state.calendars[id]) state.calendars[id] = {};
  });
  (ctx.coaches || []).forEach((c) => {
    const id = "c" + c.id;
    const parts = String(c.name || c.email || "Coach").trim().split(/\s+/);
    state.coaches.push({
      id,
      serverId: c.id,
      first: parts[0] || c.name || "Coach",
      last: parts.slice(1).join(" "),
      email: c.email || "",
      activity: "Active",
      groups: (c.led_teams || []).join(", ") || "—",
      cals: "All",
      role: "coach"
    });
  });
  (ctx.calendars || []).forEach((c) => {
    const cid = "cal:" + c.id;
    if (!state.calendars[cid]) state.calendars[cid] = {};
  });
  const targets = buildAthletes();
  if (!state.athleteId || !targets.some((t) => t.id === state.athleteId)) {
    const firstReal = targets.find((t) => t.id !== "none");
    state.athleteId = firstReal ? firstReal.id : "";
  }
  if (!state.entryAthlete && ATHLETES.length) {
    state.entryAthlete = ATHLETES[0].id;
  }
  applyGymSaved(ctx);
}

function itemBody(item) {
  if (item && item.body && typeof item.body === "object") return item.body;
  if (item && typeof item.body === "string") return { name: item.body, text: item.body };
  return {};
}
function markHiddenExercises() {
  const hidden = state.hiddenExerciseIds || [];
  (state.serverExercises || []).forEach((row) => { row.hidden = hidden.indexOf(row.id) >= 0; });
  const hiddenChains = state.hiddenChainIds || [];
  (state.chains || []).forEach((row) => { row.hidden = hiddenChains.indexOf(row.id) >= 0; });
}
function visibleChains() {
  return (state.chains || []).filter((chain) => !chain.hidden);
}
const VIDEO_ICON = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><rect x="1" y="3.5" width="9.5" height="9" rx="1.8" fill="currentColor"/><path d="M11.5 7 15 4.6v6.8L11.5 9z" fill="currentColor"/></svg>';
// Marks an exercise that has a video attached. Clicking the mark opens the video in a new tab,
// without picking or opening the exercise it sits on.
function safeVideoUrl(url) {
  const text = String(url || "").trim();
  return /^https?:\/\//i.test(text) ? text : "";
}
function videoMark(url) {
  const link = safeVideoUrl(url);
  if (!link) return url ? `<span class="vid-mark" title="Has a video" aria-label="Has a video">${VIDEO_ICON}</span>` : "";
  return `<span class="vid-mark vid-open" title="Watch the video" aria-label="Watch the video" data-video="${esc(link)}" onclick="openVideoMark(this, event)">${VIDEO_ICON}</span>`;
}
function openVideoMark(el, ev) {
  if (ev) { ev.preventDefault(); ev.stopPropagation(); }
  const link = safeVideoUrl(el && el.dataset ? el.dataset.video : "");
  if (link) window.open(link, "_blank", "noopener");
}
function applyGymSaved(ctx) {
  const items = (ctx && ctx.items) || [];
  state.docs = items.filter((item) => item.kind === "document").map((item) => {
    const body = itemBody(item);
    return { id: item.id, name: body.name || "", url: body.url || "" };
  });
  state.packets = items.filter((item) => item.kind === "packet").map((item) => ({ id: item.id, name: itemBody(item).name || "" }));
  state.invoices = items.filter((item) => item.kind === "invoice").map((item) => {
    const body = itemBody(item);
    return { id: item.id, who: body.who || "", amount: body.amount || "", note: body.note || "" };
  });
  state.reports = items.filter((item) => item.kind === "report").map((item) => ({ id: item.id, text: itemBody(item).text || "" }));
  state.evals = items.filter((item) => item.kind === "evaluation").map((item) => ({ id: item.id, text: itemBody(item).text || itemBody(item).name || "" }));
  state.journal = items.filter((item) => item.kind === "journal").map((item) => {
    const body = itemBody(item);
    return { id: item.id, title: body.title || "Note", body: body.body || "", date: body.date || "" };
  });
  state.hiddenExerciseIds = (ctx && ctx.hidden_exercise_ids) || [];
  state.hiddenChainIds = (ctx && ctx.hidden_chain_ids) || [];
  markHiddenExercises();
}
async function loadOwnJournal() {
  try {
    const items = await api("GET", "/api/gym/items?kind=journal");
    state.journal = (items || []).map((item) => {
      const body = itemBody(item);
      return { id: item.id, title: body.title || "Note", body: body.body || "", date: body.date || "" };
    });
    render();
  } catch (err) {
    console.error(err);
  }
}
async function createSaved(kind, body) {
  return await api("POST", "/api/gym/items", { kind, body });
}
async function updateSaved(id, body) {
  return await api("PUT", "/api/gym/items/" + id, { body });
}
async function removeSaved(listName, index) {
  const list = state[listName];
  const row = list && list[index];
  if (!row) return;
  const removed = list.splice(index, 1)[0];
  render();
  if (!removed.id) return;
  try {
    await api("DELETE", "/api/gym/items/" + removed.id);
  } catch (err) {
    list.splice(index, 0, removed);
    toast(err.message || "Could not remove that");
    render();
  }
}

async function loadGymContext() {
  // The library does not depend on the gym context, so both are read at once.
  if (!state.serverExercises.length) loadExercises();
  state.gymContext = await api("GET", "/api/gym/context");
  syncFromGymContext();
  ensureSearchDescriptions();
  if (state.athleteId && state.athleteId !== "none") {
    loadCalendarSchedule(state.athleteId);
  }
}

async function loadGymActivity() {
  try {
    state.gymActivity = await api("GET", "/api/gym/activity");
    render();
  } catch (err) {
    console.error("Failed to load gym activity:", err);
  }
}

// An athlete's schedule is read a window of weeks at a time, workouts included, in one request.
// Moving to a week or month outside it reads the missing weeks first. Only loaded dates count:
// state.myRange is { start, end } of what is loaded, both included.
const MY_WINDOW_BACK_DAYS = 35;
const MY_WINDOW_AHEAD_DAYS = 55;
function myWindowAround(date) {
  const week = sundayOf(date || state.weekStart || APP_TODAY);
  return { start: addDays(week, -MY_WINDOW_BACK_DAYS), end: addDays(week, MY_WINDOW_AHEAD_DAYS) };
}
function myRangeHas(start, end) {
  const r = state.myRange;
  return !!r && r.start <= start && r.end >= end;
}
function sortScheduleRows(rows) {
  return rows.sort((a, b) => (a.scheduled_date < b.scheduled_date ? -1 : a.scheduled_date > b.scheduled_date ? 1 : (a.assignment_id || 0) - (b.assignment_id || 0)));
}
// Read one span of the viewed athlete's days. Their own login asks for their schedule; a coach
// previewing an athlete reads that athlete's calendar.
async function fetchAthleteDays(start, end, withWorkouts) {
  if (ownAthleteSession()) {
    const query = new URLSearchParams({ start, end });
    if (withWorkouts) query.set("workouts", "true");
    return { own: true, rows: await api("GET", "/api/my/schedule?" + query.toString()) };
  }
  const query = new URLSearchParams({ user_id: String(state.serverUserId), start, end });
  const entries = await api("GET", "/api/calendar/schedule?" + query.toString());
  return {
    own: false,
    rows: (entries || []).map((e) => ({
      assignment_id: e.assignment_id,
      id: e.assignment_id,
      workout_id: e.workout ? e.workout.id : null,
      scheduled_date: e.scheduled_date,
      workout: e.workout
    }))
  };
}
// Replace what is held for start..end with rows just read for it.
function mergeAthleteDays(result, start, end, withWorkouts) {
  const inSpan = (d) => d >= start && d <= end;
  const light = result.rows.map((row) => {
    const copy = Object.assign({}, row);
    delete copy.workout;
    return copy;
  });
  if (result.own) {
    state.mySchedule = sortScheduleRows((state.mySchedule || []).filter((row) => !inSpan(row.scheduled_date)).concat(light));
    state.athleteAssignments = state.mySchedule;
  } else {
    state.athleteAssignments = sortScheduleRows((state.athleteAssignments || []).filter((row) => !inSpan(row.scheduled_date)).concat(light));
  }
  if (!withWorkouts) return;
  state.notesByWorkout = state.notesByWorkout || {};
  Object.keys(state.athleteWorkouts || {}).forEach((date) => { if (inSpan(date)) delete state.athleteWorkouts[date]; });
  result.rows.forEach((row) => {
    if (result.own) state.notesByWorkout[row.workout_id] = row.athlete_note || "";
    if (row.workout && row.scheduled_date && !state.athleteWorkouts[row.scheduled_date]) {
      state.athleteWorkouts[row.scheduled_date] = row.workout;
    }
  });
}
// Start over: the window around the week being looked at (or around date).
async function loadMySchedule(date) {
  const gen = (loadMySchedule.gen = (loadMySchedule.gen || 0) + 1);
  ensureMyRange.pending = null;
  const span = myWindowAround(date);
  const result = await fetchAthleteDays(span.start, span.end, true);
  if (loadMySchedule.gen !== gen) return;
  state.mySchedule = [];
  state.athleteAssignments = [];
  state.athleteWorkouts = {};
  state.notesByWorkout = {};
  mergeAthleteDays(result, span.start, span.end, true);
  state.myRange = span;
}
// Make sure start..end is loaded, reading only the weeks that are not. Resolves once they are.
function ensureMyRange(start, end) {
  if (!state.myRange || myRangeHas(start, end)) return Promise.resolve();
  if (ensureMyRange.pending) return ensureMyRange.pending.then(() => ensureMyRange(start, end));
  const gen = loadMySchedule.gen;
  const have = state.myRange;
  // Read in whole windows, so paging week by week asks the server now and then, not every time.
  const from = start < have.start ? myWindowAround(start).start : null;
  const to = end > have.end ? myWindowAround(end).end : null;
  const spans = [];
  if (from) spans.push({ start: from, end: addDays(have.start, -1) });
  if (to) spans.push({ start: addDays(have.end, 1), end: to });
  const run = Promise.all(spans.map((span) => fetchAthleteDays(span.start, span.end, true).then((result) => ({ span, result }))))
    .then((done) => {
      if (loadMySchedule.gen !== gen) return;
      done.forEach(({ span, result }) => mergeAthleteDays(result, span.start, span.end, true));
      state.myRange = { start: from || have.start, end: to || have.end };
    })
    .catch((err) => { console.error("Could not load those weeks:", err); })
    .finally(() => { if (ensureMyRange.pending === run) ensureMyRange.pending = null; });
  ensureMyRange.pending = run;
  return run;
}
// The athlete schedule page asks for the days it shows; a load ends in a render.
function wantMyRange(start, end) {
  if (!state.myRange || myRangeHas(start, end)) return;
  ensureMyRange(start, end).then(() => renderSoon());
}
function ownAthleteSession() {
  const user = state.auth && state.auth.user;
  return !!(user && state.role === "athlete" && state.serverUserId === user.id && heldRoles(user).includes("athlete"));
}

function athletePages(view) {
  return view === "mine" || view === "entry" || view === "whiteboard" || view === "maxes" || view === "journal" || view === "health";
}
function signedInName() {
  const user = state.auth && state.auth.user;
  return (user && (user.name || user.username)) || "Athlete";
}
function ownAthleteId() {
  return state.actingAthlete || (state.auth && state.auth.user && state.auth.user.username) || "me";
}
function viewedAthleteName() {
  const fromList = buildAthletes().find((a) => a.id === state.actingAthlete);
  return (fromList && fromList.name) || signedInName();
}
function workoutToolList() {
  return [["weightroom", "WEIGHTROOM VIEW"], ["whiteboard", "WHITEBOARD"], ["entry", "WORKOUT ENTRY"], ["maxes", "MAXES / PRS"], ["journal", "JOURNAL"], ["leaderboard", "LEADERBOARD"], ["evaluations", "EVALUATIONS"]];
}
function coachToolList() {
  return [
    ["users", "MANAGE USERS"], ["calendars", "MANAGE CALENDARS"], ["build", "THE PLANNER"],
    ["exercises", "EXERCISES"], ["goals", "GOALS"], ["documents", "DOCUMENTS & LINKS"],
    ["packets", "PACKETS & SHEETS"], ["attendance", "ATTENDANCE"], ["reporting", "REPORTING"], ["payments", "PAYMENTS"]
  ];
}
function navItem(id, label, caret) {
  const on = state.view === id;
  return `<div class="nav-anchor"><button class="navbtn ${on ? "active" : ""}" onclick="go('${id}', event)">${label}${caret ? ' <span class="caret">▼</span>' : ""}</button>${menuFor(id)}</div>`;
}
function drawerHtml(displayName, initial, roleClass, avatarBg, user) {
  const link = (id, label) => `<button type="button" class="navbtn ${state.view === id ? "active" : ""}" onclick="go('${id}')">${label}</button>`;
  const tool = (id, label) => `<button type="button" class="navbtn ${state.view === id || (id === "journal" && state.view === "feed") ? "active" : ""}" onclick="goTool('${id}')">${label}</button>`;
  let links = "";
  if (state.role === "athlete") {
    links = [["mine", "MY SCHEDULE"], ["entry", "WORKOUT ENTRY"], ["whiteboard", "WHITEBOARD"], ["maxes", "MAXES / PRS"], ["journal", "JOURNAL"]].concat(healthInNav() ? [["health", "HEALTH"]] : [])
      .map(([id, label]) => link(id, label)).join("");
  } else if (state.role === "admin") {
    links = link("admin", "COACHES");
  } else {
    links = link("squad", "ATHLETES") + link("build", "BUILD")
      + `<div class="drawer-label">Workout tools</div>`
      + workoutToolList().map(([id, label]) => tool(id, label)).join("")
      + `<div class="drawer-label">Coach tools</div>`
      + coachToolList().map(([id, label]) => tool(id, label)).join("");
  }
  const roles = heldRoles(user);
  const switcher = roles.length > 1
    ? `<div class="drawer-label">View</div><div class="role-switch">${roles.map((r) => `<button type="button" class="${state.role === r ? "on" : ""}" onclick="switchRole('${r}')">${esc(r)}</button>`).join("")}</div>`
    : "";
  return `<div class="nav-backdrop ${state.navOpen ? "open" : ""}" onclick="closeNav()"></div>
    <aside class="nav-drawer ${state.navOpen ? "open" : ""}" onclick="event.stopPropagation()">
      <div class="drawer-head">
        <div class="wordmark">${wordmarkHtml()}</div>
        <button type="button" class="iconbtn" aria-label="Close menu" onclick="closeNav()">✕</button>
      </div>
      ${links}
      ${switcher}
      ${state.role === "athlete" && !inPhoneApp() ? `<div class="drawer-label">App</div><button type="button" class="navbtn" onclick="openInstallHelp()">ADD TO HOME SCREEN</button>` : ""}
      <div class="drawer-foot">
        <div class="nav-profile">
          <div class="nav-avatar" style="background:${avatarBg}">${initial}</div>
          <div class="nav-user-info">
            <span class="nav-user-name">${esc(displayName)}</span>
            <span class="role-badge ${roleClass}">${esc(roleClass.toUpperCase())}</span>
          </div>
        </div>
        <button class="nav-logout-btn nav-profile-btn" type="button" onclick="openProfile()">Profile</button>
        <button class="nav-logout-btn" type="button" onclick="handleLogout()">Log out</button>
      </div>
    </aside>`;
}
function nav() {
  const isAthlete = state.role === "athlete";
  const user = state.auth && state.auth.user;
  const displayName = user ? (user.name || user.username) : (isAthlete ? "Athlete" : "Coach");
  const initial = (displayName[0] || "U").toUpperCase();
  const roleClass = state.role || "athlete";
  const avatarBg = roleClass === "athlete" ? "#22c55e" : roleClass === "admin" ? "#ef4444" : "#3b82f6";
  const athleteNav = `${navItem("mine", "MY SCHEDULE")}${navItem("entry", "WORKOUT ENTRY")}${navItem("whiteboard", "WHITEBOARD")}${navItem("maxes", "MAXES / PRS")}${navItem("journal", "JOURNAL")}${healthInNav() ? navItem("health", "HEALTH") : ""}`;
  const coachNav = `${navItem("squad", "ATHLETES")}${navItem("build", "BUILD")}${navItem("workout", "WORKOUT TOOLS", true)}${navItem("coach", "COACH TOOLS", true)}`;
  const links = isAthlete ? athleteNav : (state.role === "admin" ? navItem("admin", "COACHES") : coachNav);
  const home = isAthlete ? "mine" : (state.role === "admin" ? "admin" : "squad");
  return `<header class="topnav">
    <button type="button" class="nav-toggle" aria-label="Open menu" onclick="toggleNav(event)">☰</button>
    <div class="wordmark" onclick="go('${home}')">${wordmarkHtml()}</div>
    <span class="view-pill ${esc(state.role || "athlete")}">${esc((state.role || "athlete").toUpperCase())} VIEW</span>
    <nav class="nav-links">${links}</nav>
    <div class="spacer"></div>
    ${heldRoles(user).length > 1 ? `<div class="role-switch">${heldRoles(user).map((r) => `<button type="button" class="${state.role === r ? "on" : ""}" onclick="switchRole('${r}')">${esc(r)}</button>`).join("")}</div>` : ""}
    ${bellHtml()}
    <div class="nav-profile">
      <div class="nav-avatar" style="background:${avatarBg}">${initial}</div>
      <div class="nav-user-info">
        <span class="nav-user-name">${esc(displayName)}</span>
        <span class="role-badge ${roleClass}">${esc(roleClass.toUpperCase())}</span>
      </div>
      <button class="nav-logout-btn nav-profile-btn" type="button" title="Your name, units and password" onclick="openProfile()">Profile</button>
      <button class="nav-logout-btn" onclick="handleLogout()">Log out</button>
    </div>
  </header>${drawerHtml(displayName, initial, roleClass, avatarBg, user)}${isAthlete ? athleteTabsHtml() : ""}`;
}
// On a phone an athlete moves between pages with a tab bar under the thumb.
const ATHLETE_TABS = [
  ["mine", "Schedule", '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'],
  ["entry", "Workout", '<path d="M3 12h2.5M18.5 12H21M5.5 8v8M8.5 6v12M15.5 6v12M18.5 8v8M8.5 12h7"/>'],
  ["whiteboard", "Board", '<rect x="3.5" y="4.5" width="17" height="12" rx="2"/><path d="M8 20h8M12 16.5V20M7.5 9h6M7.5 12h9"/>'],
  ["maxes", "PRs", '<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5a3.5 3.5 0 0 1-3.5 3.5M12 14v3.5M8.5 20h7M10 17.5h4"/>'],
  ["journal", "Journal", '<path d="M6.5 3.5h11a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5zM9 8h6M9 12h6M9 16h3.5"/>']
];
const HEALTH_TAB = ["health", "Health", '<path d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.4 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>'];
function athleteTabsHtml() {
  return `<nav class="athlete-tabs" aria-label="Athlete pages">${ATHLETE_TABS.concat(healthInNav() ? [HEALTH_TAB] : []).map(([id, label, icon]) => {
    const on = state.view === id;
    return `<button type="button" class="athlete-tab${on ? " on" : ""}"${on ? ' aria-current="page"' : ""} onclick="go('${id}')"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg><span>${label}</span></button>`;
  }).join("")}</nav>`;
}
// Home screen install. A phone browser cannot be told to install the site, so the athlete is
// shown the two or three taps it takes.
let installPromptEvent = null;
function devicePlatform() {
  const nav = typeof navigator !== "undefined" ? navigator : {};
  const ua = String(nav.userAgent || "");
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && (nav.maxTouchPoints || 0) > 1)) return "ios";
  if (/android/i.test(ua)) return "android";
  return "";
}
// The iPhone app is this site inside a native shell, which adds window.Capacitor.
function inPhoneApp() {
  const cap = typeof window !== "undefined" && window.Capacitor;
  return !!(cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform());
}
function isInstalledApp() {
  try {
    if (inPhoneApp()) return true;
    if (typeof navigator !== "undefined" && navigator.standalone) return true;
    return typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches;
  } catch (e) { return false; }
}
function installBannerHtml() {
  if (state.role !== "athlete" || !devicePlatform() || isInstalledApp()) return "";
  try { if (localStorage.getItem("wourkout_install_hint") === "off") return ""; } catch (e) { return ""; }
  return `<div class="install-banner"><button type="button" class="install-banner-main" onclick="openInstallHelp()"><b>Add wourkout to your home screen</b><span>It opens like an app, already signed in. Show me how</span></button><button type="button" class="install-banner-x" aria-label="Dismiss" onclick="dismissInstallBanner()">✕</button></div>`;
}
function dismissInstallBanner() {
  try { localStorage.setItem("wourkout_install_hint", "off"); } catch (e) { /* ignore */ }
  render();
}
function openInstallHelp(platform) {
  state.navOpen = false;
  state.modal = { type: "install", platform: platform || devicePlatform() || "ios" };
  render();
}
async function runInstallPrompt() {
  if (!installPromptEvent) return;
  const ev = installPromptEvent;
  installPromptEvent = null;
  try {
    ev.prompt();
    const choice = await ev.userChoice;
    if (choice && choice.outcome === "accepted") { state.modal = null; dismissInstallBanner(); return; }
  } catch (e) { /* the browser declined to show it */ }
  render();
}
function installHelpHtml(m) {
  const ios = m.platform !== "android";
  const share = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3.5M8 7l4-4 4 4M6 11H5a1 1 0 0 0-1 1v7.5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V12a1 1 0 0 0-1-1h-1"/></svg>';
  const steps = ios
    ? [
      "Open this site in <b>Safari</b>. Other browsers on iPhone may not offer the option.",
      `Tap the <b>Share</b> button <span class="install-key">${share}</span> at the bottom of the screen.`,
      "Scroll down the list and tap <b>Add to Home Screen</b>.",
      "Tap <b>Add</b> in the top corner.",
      "Open <b>wourkout</b> from your home screen and sign in once. After that it stays signed in."
    ]
    : [
      "Open this site in <b>Chrome</b>.",
      'Tap the <b>menu</b> <span class="install-key">⋮</span> at the top right.',
      "Tap <b>Add to Home screen</b>. On some phones it says <b>Install app</b>.",
      "Tap <b>Install</b> or <b>Add</b> to confirm.",
      "Open <b>wourkout</b> from your home screen. It stays signed in."
    ];
  const direct = !ios && installPromptEvent
    ? `<button type="button" class="install-now" onclick="runInstallPrompt()">Install now</button><div class="install-or">or do it by hand:</div>`
    : "";
  const done = isInstalledApp() ? `<div class="install-done">You are using the installed app right now.</div>` : "";
  return `<div class="modal-back install-back" onclick="if(event.target===this){state.modal=null;render()}"><div class="modal install-sheet" role="dialog" aria-label="Add wourkout to your home screen" onclick="event.stopPropagation()">
    <div class="install-head"><h3>Add to your home screen</h3><button type="button" class="iconbtn" aria-label="Close" onclick="state.modal=null;render()">✕</button></div>
    <p class="install-lead">wourkout then opens full screen from its own icon, like any other app.</p>
    ${done}
    <div class="install-tabs" role="tablist"><button type="button" role="tab" aria-selected="${ios ? "true" : "false"}" class="${ios ? "on" : ""}" onclick="openInstallHelp('ios')">iPhone</button><button type="button" role="tab" aria-selected="${ios ? "false" : "true"}" class="${ios ? "" : "on"}" onclick="openInstallHelp('android')">Android</button></div>
    ${direct}
    <ol class="install-steps">${steps.map((step) => `<li>${step}</li>`).join("")}</ol>
    <button type="button" class="full" onclick="state.modal=null;render()">Done</button>
  </div></div>`;
}
// A sign-in is renewed as the app is used, so it runs out only after a long time away.
const SESSION_RENEW_MS = 12 * 60 * 60 * 1000;
async function renewSession() {
  if (!state.auth || !state.auth.isAuthenticated || !state.auth.token || renewSession.busy) return;
  let last = 0;
  try { last = +localStorage.getItem("wourkout_token_at") || 0; } catch (e) { return; }
  if (Date.now() - last < SESSION_RENEW_MS) return;
  renewSession.busy = true;
  try {
    const data = await api("POST", "/api/auth/refresh");
    if (data && data.access_token && state.auth.isAuthenticated) {
      localStorage.setItem("wourkout_token", data.access_token);
      localStorage.setItem("wourkout_token_at", String(Date.now()));
      state.auth.token = data.access_token;
    }
  } catch (err) {
    console.warn("Could not renew the session:", err);
  } finally {
    renewSession.busy = false;
  }
}
// A home screen app can sit open for days. Coming back to it picks up the new day and any
// change the coach made.
let appHiddenAt = 0;
function appResumed() {
  if (!state.auth || !state.auth.isAuthenticated) return;
  if (todayIso() !== APP_TODAY) { window.location.reload(); return; }
  renewSession();
  const away = appHiddenAt ? Date.now() - appHiddenAt : 0;
  if (away > 60 * 1000 && healthInNav()) loadHealth();
  if (state.role === "athlete" && state.view === "mine" && away > 5 * 60 * 1000) {
    loadMySchedule().then(render).catch((err) => console.error(err));
  }
}
function menuFor(id) {
  if (state.navMenu !== id || state.role === "athlete") return "";
  if (id === "workout") {
    return `<div class="menu" style="top:40px">${workoutToolList().map(([v, l]) => `<button onclick="goTool('${v}')">${l}</button>`).join("")}</div>`;
  }
  if (id === "coach") {
    return `<div class="menu" style="top:40px">${coachToolList().map(([v, l]) => `<button onclick="goTool('${v}')">${l}</button>`).join("")}</div>`;
  }
  return "";
}
function toggleNav(ev) {
  if (ev) ev.stopPropagation();
  state.navOpen = !state.navOpen;
  render();
}
function closeNav() {
  if (!state.navOpen) return;
  state.navOpen = false;
  render();
}
function go(view, ev) {
  if (ev) ev.stopPropagation();
  if (state.editor && state.view === "build" && view !== state.view && !closeEditor()) return;
  state.navOpen = false;
  if (view === "workout" || view === "coach") {
    if (state.role === "athlete") {
      state.view = "mine";
      state.navMenu = null;
      closeFloats();
      render();
      return;
    }
    state.navMenu = state.navMenu === view ? null : view;
    render();
    return;
  }
  state.navMenu = null;
  if (state.role === "athlete" && !athletePages(view)) view = "mine";
  if (state.role === "athlete" && view === "entry") {
    state.view = "entry";
    closeFloats();
    selectEntryDate(state.entryDate);
    return;
  }
  state.view = view === "feed" ? "feed" : view;
  if (view === "feed" && state.role !== "athlete") state.feedMode = "athletes";
  if (view === "feed" && state.role === "athlete") state.view = "journal";
  closeFloats();
  render();
  if (view === "build" && state.athleteId && state.athleteId !== "none") loadCalendarSchedule(state.athleteId);
  if (view === "build" && !state.serverExercises.length) loadExercises();
  if (view === "maxes") loadGoals();
  if (view === "mine" && state.role === "athlete") refreshMyProgress();
}
function goTool(view) {
  if (state.editor && state.view === "build" && view !== "build" && !closeEditor()) return;
  state.navMenu = null;
  state.navOpen = false;
  if (state.role === "athlete") {
    const next = view === "journal" ? "journal" : view;
    if (!athletePages(next)) {
      state.view = "mine";
      closeFloats();
      render();
      return;
    }
    if (next === "entry") {
      state.view = "entry";
      closeFloats();
      selectEntryDate(state.entryDate);
      return;
    }
    state.view = next;
    closeFloats();
    render();
    if (next === "maxes") loadGoals();
    return;
  }
  if (view === "journal") { state.view = "feed"; state.feedMode = "journal"; }
  else if (view === "build") { state.view = "build"; }
  else state.view = view;
  closeFloats();
  render();
  if (view === "build" && state.athleteId && state.athleteId !== "none") loadCalendarSchedule(state.athleteId);
  if (view === "build" && !state.serverExercises.length) loadExercises();
  if (view === "users" || view === "calendars") loadRoster();
  if (view === "exercises") { loadExercises(); ensureSearchDescriptions(); }
  if (view === "goals" || view === "maxes") loadGoals();
  if (view === "reporting" || view === "attendance") { loadCompliance(); loadGymActivity(); }
  if (view === "feed" || view === "journal" || view === "leaderboard" || view === "weightroom") loadGymActivity();
  if (view === "entry" && state.entryAthlete) loadCalendarSchedule(state.entryAthlete);
  if (view === "whiteboard" && state.boardAthlete) loadCalendarSchedule(state.boardAthlete);
}

const RAIL_SVG = (paths) => `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const BUILD_PANELS = [
  ["library", "▤", "Exercise library"],
  // A trophy: the best set each athlete on this calendar has logged, and their goals.
  ["prs", RAIL_SVG('<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5a3.5 3.5 0 0 1-3.5 3.5M12 14v3.5M8.5 20h7M10 17.5h4"/>'), "Maxes / PRs"],
  ["history", "↺", "Action history"],
  // A bookmark: runs of days saved to put on a calendar again.
  ["programs", RAIL_SVG('<path d="M7 3.5h10a1 1 0 0 1 1 1v16l-6-4-6 4v-16a1 1 0 0 1 1-1z"/>'), "Saved programs"],
  ["phases", "▦", "Programming builder"],
  ["journal", RAIL_SVG('<path d="M6.5 3.5h11a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5zM9 8h6M9 12h6M9 16h3.5"/>'), "Journal"]
];
function leftRail() {
  return `<aside class="rail">
    ${BUILD_PANELS.map(([key, icon, title]) => `<button type="button" title="${title}" aria-label="${title}" aria-pressed="${state.buildPanel === key ? "true" : "false"}" class="${state.buildPanel === key ? "on" : ""}" onclick="toggleBuildPanel('${key}')">${icon}</button>`).join("")}
  </aside>`;
}
function toggleBuildPanel(key) {
  state.buildPanel = state.buildPanel === key ? null : key;
  state.panelQ = "";
  if (state.buildPanel) state.preview = null;
  if (state.buildPanel === "library" && !state.serverExercises.length) loadExercises();
  if (state.buildPanel === "library") ensureSearchDescriptions();
  if (state.buildPanel !== "phases") state.phaseDraft = null;
  else state.phaseMiniStart = null;
  // Opening the journal reads it again: an athlete may have written since.
  if (state.buildPanel === "journal") state.panelNotes = { key: "", loading: false, items: [] };
  if (state.buildPanel === "programs") loadSavedPrograms();
  else { state.programDraft = null; state.programApply = null; }
  render();
}
function buildPanelHtml() {
  const panel = BUILD_PANELS.find((row) => row[0] === state.buildPanel);
  if (!panel) return "";
  let inner = "";
  if (panel[0] === "library") inner = libraryPanelHtml();
  else if (panel[0] === "prs") inner = prsPanelHtml();
  else if (panel[0] === "phases") inner = phasesPanelHtml();
  else if (panel[0] === "journal") inner = journalPanelHtml();
  else if (panel[0] === "programs") inner = programsPanelHtml();
  else inner = historyPanelHtml();
  return `<aside class="build-panel" data-panel="${panel[0]}" aria-label="${panel[2]}">
    <div class="bp-head"><strong>${panel[2]}</strong><button type="button" class="iconbtn" aria-label="Close panel" onclick="toggleBuildPanel('${panel[0]}')">✕</button></div>
    ${inner}
  </aside>`;
}
// The library panel has the same two views as the exercise search, remembered on its own: a
// narrow panel and a wide picker are not always wanted the same way.
const PANEL_VIEW_KEY = "wourkout_panel_view";
const PANEL_VISUAL_TILES = 60;
function panelIsVisual() {
  if (state.panelView == null) {
    let saved = "";
    try { saved = localStorage.getItem(PANEL_VIEW_KEY) || ""; } catch (err) { saved = ""; }
    state.panelView = saved === "visual" ? "visual" : "text";
  }
  return state.panelView === "visual";
}
function setPanelView(view) {
  state.panelView = view === "visual" ? "visual" : "text";
  try { localStorage.setItem(PANEL_VIEW_KEY, state.panelView); } catch (err) { /* private mode */ }
  render();
}
function libraryPanelTile(e, date) {
  const thumb = videoThumb(e.video_url);
  const picture = thumb
    ? `<img src="${esc(thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.classList.add('none');this.remove()">`
    : "";
  const label = `Add ${e.name} to ${fmtDay(date)}`;
  return `<button type="button" class="tile" title="${esc(label)}" aria-label="${esc(label)}" onclick="addLibraryExercise(${e.id})">
      <span class="tile-pic${thumb ? "" : " none"}">${picture}<span class="tile-blank" aria-hidden="true">${esc(String(e.name || "?").trim().charAt(0).toUpperCase())}</span></span>
      <span class="tile-name">${esc(e.name)}</span>
    </button>`;
}
function libraryPanelHtml() {
  const q = (state.panelQ || "").trim();
  const cat = state.panelCat || "All";
  const date = state.focusDay || APP_TODAY;
  const visible = (state.serverExercises || []).filter((e) => !e.hidden
    && (cat === "All" || canonicalCategory(e.category || "Strength") === cat));
  const found = filterExercisesByQuery(visible, q);
  const rows = found.rows;
  const chains = cat === "All" ? visibleChains().filter((c) => textMatches(c.name, q)) : [];
  const exRows = rows.slice(0, 120).map((e) => {
    const open = state.panelOpen === e.id;
    const defaults = exerciseDefaultsText(e);
    const facts = [
      ["Defaults", defaults],
      ["Load", e.default_load], ["Rest", e.default_rest], ["Tempo", e.default_tempo]
    ].filter((f) => f[1]).map((f) => `<div><span>${f[0]}</span>${esc(f[1])}</div>`).join("");
    return `<div class="bp-row${open ? " open" : ""}">
      <button type="button" class="bp-main" onclick="state.panelOpen=state.panelOpen===${e.id}?null:${e.id};render()">
        <b>${esc(e.name)}${videoMark(e.video_url)}</b><small>${esc(categoryLabel(e.category))}${defaults ? " · " + esc(defaults) : ""}${e.completion_only ? " · Completion only" : ""}</small>
      </button>
      <button type="button" class="bp-add" title="Add to ${esc(fmtDay(date))}" aria-label="Add ${esc(e.name)} to ${esc(fmtDay(date))}" onclick="addLibraryExercise(${e.id})">＋</button>
      ${open ? `<div class="bp-detail">${facts}${e.default_notes ? `<p>${esc(e.default_notes)}</p>` : ""}${e.video_url ? `<a href="${esc(e.video_url)}" target="_blank" rel="noopener">▶ Watch video</a>` : ""}<button type="button" class="ghost" onclick="editExercise(${e.id})">Edit in library</button></div>` : ""}
    </div>`;
  }).join("");
  const chainRows = chains.map((c) => `<div class="bp-row">
      <div class="bp-main"><b><span class="chain-mark">Chain</span> ${esc(c.name)}</b><small>${esc(c.kind || "")} · ${(c.members || []).length} exercises</small></div>
      <button type="button" class="bp-add" title="Add to ${esc(fmtDay(date))}" aria-label="Add ${esc(c.name)} to ${esc(fmtDay(date))}" onclick="addChainToDay('${date}', ${c.id})">＋</button>
    </div>`).join("");
  const visual = panelIsVisual();
  const viewPill = (view, label) => `<button type="button" class="pill ${visual === (view === "visual") ? "on" : ""}" aria-pressed="${visual === (view === "visual")}" onclick="setPanelView('${view}')">${label}</button>`;
  const empty = `<div class="bp-empty">${state.serverExercises.length ? "No matches." : "Loading library…"}</div>`;
  const tiles = rows.length
    ? `<div class="search-tiles bp-tiles">${rows.slice(0, PANEL_VISUAL_TILES).map((e) => libraryPanelTile(e, date)).join("")}</div>${rows.length > PANEL_VISUAL_TILES ? `<div class="bp-note bp-more">Showing ${PANEL_VISUAL_TILES} of ${rows.length}. Search to narrow it down.</div>` : ""}`
    : "";
  return `<div class="bp-tools">
      <div class="search-top">
        <input type="search" placeholder="Search exercises" aria-label="Search exercise library" data-focus="panel-q" value="${esc(state.panelQ || "")}" oninput="state.panelQ=this.value;render()">
        <span class="search-view" role="group" aria-label="How the library is shown">${viewPill("text", "Text")}${viewPill("visual", "Visual")}</span>
      </div>
      <select aria-label="Library category" onchange="state.panelCat=this.value;render()">${["All"].concat(EXERCISE_CATEGORIES).map((c) => `<option ${c === cat ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
      <div class="bp-note">${visual ? "A picture" : "＋"} adds to <b>${esc(fmtDay(date))}</b>. Click a day to change it.</div>
      ${found.fromDescriptions ? `<div class="bp-note">${DESCRIPTION_SEARCH_HINT}</div>` : ""}
    </div>
    <div class="bp-scroll">${visual ? chainRows + (tiles || (chainRows ? "" : empty)) : chainRows + (exRows || empty)}</div>`;
}
function addLibraryExercise(id) {
  const rec = (state.serverExercises || []).find((e) => e.id === id);
  if (!rec) return;
  const date = state.focusDay || APP_TODAY;
  const index = CATALOG.findIndex((c) => c.name === rec.name);
  if (index >= 0) addFromCatalog(date, index);
  else addItem(date, fromCatalog({ name: rec.name, type: catalogType({ name: rec.name }) }));
  toast("Added " + rec.name + " to " + fmtDay(date));
}
// Athletes the PR panel covers: the athlete, or everyone in the group.
function panelPeople() {
  const target = athlete();
  if (!target || target.id === "none") return [];
  if (target.isCalendar) return target.athleteIds.slice();
  return target.serverId ? [target.serverId] : [];
}
function queuePanelBests() {
  const target = athlete();
  const key = target ? target.id : "";
  if (!key || state.panelBests.key === key) return;
  state.panelBests = { key, loading: true, bests: [], goals: [] };
  const single = !target.isCalendar || target.athleteIds.length === 1 ? target.serverId : null;
  const query = single ? "?user_id=" + target.serverId : "";
  Promise.all([api("GET", "/api/personal-bests" + query), api("GET", "/api/records" + query)])
    .then(([bests, goals]) => {
      if (state.panelBests.key !== key) return;
      state.panelBests = { key, loading: false, bests: bests || [], goals: goals || [] };
      renderSoon();
    })
    .catch((err) => {
      console.error(err);
      if (state.panelBests.key === key) state.panelBests = { key, loading: false, bests: [], goals: [], error: true };
      renderSoon();
    });
}
function prsPanelHtml() {
  queuePanelBests();
  const target = athlete();
  const pb = state.panelBests;
  if (!target || target.id === "none") return `<div class="bp-empty">Pick an athlete or group to see PRs.</div>`;
  if (pb.loading) return `<div class="bp-empty">Loading…</div>`;
  if (pb.error) return `<div class="bp-empty">Could not load PRs.</div>`;
  const people = new Set(panelPeople());
  const saved = { bests: state.personalBests, goals: state.serverRecords };
  state.personalBests = pb.bests.filter((r) => people.has(r.user_id));
  state.serverRecords = pb.goals.filter((r) => people.has(r.user_id));
  const rows = prGoalRows();
  state.personalBests = saved.bests;
  state.serverRecords = saved.goals;
  const q = (state.panelQ || "").trim().toLowerCase();
  const shown = rows.filter((r) => !q || r.lift.toLowerCase().includes(q) || String(r.userName || "").toLowerCase().includes(q));
  const many = people.size > 1;
  let lastUser = null;
  const body = shown.map((r) => {
    const header = many && r.userId !== lastUser ? `<div class="bp-group">${esc(r.userName || "")}</div>` : "";
    lastUser = r.userId;
    const best = r.best ? `${fmtLoad(r.best.weight)} ${esc(r.unit)}${r.best.reps ? " × " + fmtLoad(r.best.reps) : ""}` : "—";
    let goal = "";
    if (r.goal && r.goal.weight > 0) {
      const pct = r.best ? Math.min(100, Math.round(r.best.weight / r.goal.weight * 100)) : 0;
      goal = `<div class="bp-goal"><span>Goal ${fmtLoad(r.goal.weight)} ${esc(r.unit)}</span><span class="bp-bar${pct >= 100 ? " hit" : ""}"><i style="width:${pct}%"></i></span><span>${pct}%</span></div>`;
    }
    return `${header}<div class="bp-row"><div class="bp-main"><b>${esc(r.lift)}</b><small>${r.best && r.best.date ? esc(fmtShortDate(r.best.date)) : "Not logged yet"}</small>${goal}</div><div class="bp-best">${best}</div></div>`;
  }).join("");
  return `<div class="bp-tools">
      <input type="search" placeholder="Search lifts" aria-label="Search PRs" data-focus="panel-q" value="${esc(state.panelQ || "")}" oninput="state.panelQ=this.value;render()">
      <div class="bp-note">${many ? "Everyone in " + esc(target.name) : esc(target.name)}. Best logged set per lift.</div>
    </div>
    <div class="bp-scroll">${body || `<div class="bp-empty">${rows.length ? "No matches." : "No PRs or goals yet."}</div>`}</div>
    <div class="bp-foot"><button type="button" class="ghost" onclick="goTool('goals')">Open Goals &amp; PRs →</button></div>`;
}
function historyPanelHtml() {
  const rows = state.history.map((h, i) => `<button type="button" class="bp-hist" onclick="askHistoryRestore(${i})"><span>${esc(h.t)}</span>${esc(h.text)}</button>`).join("");
  const redos = (state.redo || []).length;
  return `<div class="bp-tools"><button type="button" class="ghost" ${state.undo.length ? "" : "disabled"} onclick="undo()">↺ Undo last change</button>
      <button type="button" class="ghost" ${redos ? "" : "disabled"} onclick="redo()">↻ Redo</button>
      <div class="bp-note">${state.undo.length} change${state.undo.length === 1 ? "" : "s"} can be undone${redos ? ", " + redos + " redone" : ""}.</div></div>
    <div class="bp-scroll">${rows || `<div class="bp-empty">No actions yet.</div>`}</div>`;
}

// ---------------------------------------------------------------------------
// Programming builder: phases. A phase is a named run of days on one calendar,
// such as a four-week strength phase. It colours the week banners it covers and
// its notes show above each of those weeks' own notes. Coaches only.
// ---------------------------------------------------------------------------
const PHASE_COLORS = ["#2f6fed", "#c2410c", "#15803d", "#7c3aed", "#b45309", "#0e7490", "#be185d", "#4d7c0f"];
const PHASE_MINI_WEEKS = 16;
function phasesFor(targetId = state.athleteId) {
  return state.phases[targetId] || [];
}
async function loadPhases(targetId, query) {
  try {
    const rows = await api("GET", "/api/calendar/phases" + query);
    state.phases[targetId] = rows || [];
    if (state.view === "build" && state.athleteId === targetId) render();
  } catch (err) {
    console.error("Failed to load phases:", err);
  }
}
function phaseOn(date, targetId = state.athleteId) {
  return phasesFor(targetId).find((p) => p.start_date <= date && date <= p.end_date) || null;
}
// The phases a week touches, in date order.
function weekPhases(week, targetId = state.athleteId) {
  const end = addDays(week, 6);
  return phasesFor(targetId).filter((p) => p.start_date <= end && p.end_date >= week);
}
function weekPhaseNotes(week, targetId = state.athleteId) {
  return weekPhases(week, targetId).filter((p) => PHASE_BOXES.some(([box]) => String(p[box] || "").trim()));
}
function phaseDate(date) {
  const d = new Date(date + "T12:00:00");
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const year = String(d.getFullYear()) === APP_TODAY.slice(0, 4) ? "" : ", " + d.getFullYear();
  return mon[d.getMonth()] + " " + d.getDate() + year;
}
function daysBetween(a, b) {
  return Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 86400000);
}
function phaseWeekCount(p) {
  return daysBetween(sundayOf(p.start_date), sundayOf(p.end_date)) / 7 + 1;
}
function phaseLength(start, end) {
  const days = daysBetween(start, end) + 1;
  if (days % 7 === 0) return (days / 7) + " week" + (days === 7 ? "" : "s");
  if (days < 7) return days + " day" + (days === 1 ? "" : "s");
  const weeks = Math.floor(days / 7);
  return weeks + " week" + (weeks === 1 ? "" : "s") + ", " + (days % 7) + " day" + (days % 7 === 1 ? "" : "s");
}
function phaseTint(color, alpha) {
  const hex = /^#[0-9a-f]{6}$/i.test(color || "") ? color : PHASE_COLORS[0];
  const n = parseInt(hex.slice(1), 16);
  return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + alpha + ")";
}
function phaseEdge(color) {
  return /^#[0-9a-f]{6}$/i.test(color || "") ? color : PHASE_COLORS[0];
}
// The week banner takes its phase's colour. A week split between phases is split the same way.
function phaseBannerStyle(week) {
  if (!weekPhases(week).length) return "";
  const stops = [];
  for (let i = 0; i < 7; i++) {
    const p = phaseOn(addDays(week, i));
    const color = p ? phaseTint(p.color, 0.38) : "transparent";
    stops.push(color + " " + (i / 7 * 100).toFixed(2) + "% " + ((i + 1) / 7 * 100).toFixed(2) + "%");
  }
  return "background:linear-gradient(90deg," + stops.join(",") + ")";
}
function phaseTagsHtml(week) {
  return weekPhases(week).map((p) => {
    const total = phaseWeekCount(p);
    const nth = daysBetween(sundayOf(p.start_date), week) / 7 + 1;
    const where = total > 1 ? " · wk " + nth + "/" + total : "";
    return `<button type="button" class="phase-tag" style="background:${esc(p.color)}" title="${esc(p.name + ": " + phaseDate(p.start_date) + " to " + phaseDate(p.end_date))}" onclick="openPhase(${p.id}, event)">${esc(p.name + where)}</button>`;
  }).join("");
}
function phaseMiniStart() {
  return state.phaseMiniStart || sundayOf(state.weekStart || APP_TODAY);
}
function shiftPhaseMini(weeks) {
  state.phaseMiniStart = addDays(phaseMiniStart(), weeks * 7);
  render();
}
function nextPhaseColor() {
  const used = phasesFor().map((p) => p.color);
  return PHASE_COLORS.find((c) => used.indexOf(c) < 0) || PHASE_COLORS[phasesFor().length % PHASE_COLORS.length];
}
function openPhase(id, ev) {
  if (ev) ev.stopPropagation();
  const p = phasesFor().find((row) => row.id === id);
  if (!p) return;
  state.buildPanel = "phases";
  state.preview = null;
  state.phaseDraft = { id: p.id, name: p.name, goals: p.goals || "", schedule: p.schedule || "", notes: p.notes || "", color: p.color, start: p.start_date, end: p.end_date };
  const first = phaseMiniStart();
  if (p.start_date < first || p.start_date > addDays(first, PHASE_MINI_WEEKS * 7 - 1)) state.phaseMiniStart = sundayOf(p.start_date);
  state.pendingFocus = "phase-name";
  render();
}
function cancelPhaseDraft() {
  state.phaseDraft = null;
  render();
}
function setPhaseColor(color) {
  if (!state.phaseDraft) return;
  state.phaseDraft.color = color;
  render();
}
// Dragging across the little calendar picks the days. Nothing re-renders mid-drag:
// the boxes are painted in place, and the range lands in the draft on release.
let phaseDrag = null;
function phaseCellAt(ev) {
  const el = document.elementFromPoint(ev.clientX, ev.clientY);
  const cell = el && el.closest ? el.closest(".ph-cell") : null;
  return cell ? cell.dataset.date : "";
}
function paintPhaseDrag() {
  if (!phaseDrag) return;
  const from = phaseDrag.anchor < phaseDrag.head ? phaseDrag.anchor : phaseDrag.head;
  const to = phaseDrag.anchor < phaseDrag.head ? phaseDrag.head : phaseDrag.anchor;
  document.querySelectorAll(".ph-cell").forEach((cell) => {
    cell.classList.toggle("sel", cell.dataset.date >= from && cell.dataset.date <= to);
  });
}
function phaseDragStart(ev) {
  if (ev.button != null && ev.button !== 0) return;
  const date = phaseCellAt(ev);
  if (!date) return;
  ev.preventDefault();
  phaseDrag = { anchor: date, head: date, moved: false };
  paintPhaseDrag();
  document.addEventListener("pointermove", phaseDragMove);
  document.addEventListener("pointerup", phaseDragEnd);
  document.addEventListener("pointercancel", phaseDragEnd);
}
function phaseDragMove(ev) {
  if (!phaseDrag) return;
  const date = phaseCellAt(ev);
  if (!date || date === phaseDrag.head) return;
  phaseDrag.head = date;
  phaseDrag.moved = true;
  paintPhaseDrag();
}
function phaseDragEnd() {
  document.removeEventListener("pointermove", phaseDragMove);
  document.removeEventListener("pointerup", phaseDragEnd);
  document.removeEventListener("pointercancel", phaseDragEnd);
  const drag = phaseDrag;
  phaseDrag = null;
  if (!drag) return;
  pickPhaseRange(drag.anchor, drag.head, drag.moved);
}
function pickPhaseRange(a, b, dragged) {
  const start = a < b ? a : b;
  const end = a < b ? b : a;
  const draft = state.phaseDraft;
  // A plain click on a day that already has a phase opens that phase.
  const under = !dragged ? phaseOn(start) : null;
  if (under && (!draft || draft.id !== under.id)) { openPhase(under.id); return; }
  if (draft) {
    draft.start = start;
    draft.end = end;
  } else {
    state.phaseDraft = { id: null, name: "", goals: "", schedule: "", notes: "", color: nextPhaseColor(), start, end };
  }
  state.pendingFocus = "phase-name";
  render();
}
function phaseClash(draft) {
  return phasesFor().find((p) => p.id !== draft.id && p.start_date <= draft.end && p.end_date >= draft.start) || null;
}
async function savePhaseDraft() {
  const draft = state.phaseDraft;
  if (!draft) return;
  const name = String(draft.name || "").trim();
  if (!name) { toast("Name the phase"); state.pendingFocus = "phase-name"; render(); return; }
  const clash = phaseClash(draft);
  if (clash) { toast("Those days overlap " + clash.name); return; }
  const target = weekNoteTarget(state.athleteId);
  if (!target) { toast("Pick a calendar first"); return; }
  const targetId = state.athleteId;
  const body = Object.assign({ name, goals: draft.goals || "", schedule: draft.schedule || "", notes: draft.notes || "", color: draft.color || "", start_date: draft.start, end_date: draft.end }, target);
  try {
    const saved = draft.id
      ? await api("PUT", "/api/calendar/phases/" + draft.id, body)
      : await api("POST", "/api/calendar/phases", body);
    const rows = phasesFor(targetId).filter((p) => p.id !== saved.id).concat([saved]);
    rows.sort((x, y) => (x.start_date < y.start_date ? -1 : x.start_date > y.start_date ? 1 : x.id - y.id));
    state.phases[targetId] = rows;
    if (state.phaseDraft === draft) state.phaseDraft = null;
    toast(draft.id ? "Phase updated" : "Phase added");
  } catch (err) {
    toast(err.message || "Could not save that phase");
  }
  render();
}
function askDeletePhase(id) {
  const p = phasesFor().find((row) => row.id === id);
  if (!p) return;
  state.modal = {
    type: "confirm",
    title: `Delete ${p.name}?`,
    body: "The phase, its colour, and its notes go. Workouts and each week's own notes stay as they are.",
    confirmLabel: "Delete phase",
    onConfirm: () => deletePhase(id)
  };
  render();
}
async function deletePhase(id) {
  const targetId = state.athleteId;
  state.modal = null;
  try {
    await api("DELETE", "/api/calendar/phases/" + id);
    state.phases[targetId] = phasesFor(targetId).filter((p) => p.id !== id);
    if (state.phaseDraft && state.phaseDraft.id === id) state.phaseDraft = null;
    toast("Phase deleted");
  } catch (err) {
    toast(err.message || "Could not delete that phase");
  }
  render();
}
function phaseMiniHtml() {
  const first = phaseMiniStart();
  const draft = state.phaseDraft;
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  let rows = "";
  for (let w = 0; w < PHASE_MINI_WEEKS; w++) {
    const week = addDays(first, w * 7);
    const d = new Date(week + "T12:00:00");
    let cells = "";
    for (let i = 0; i < 7; i++) {
      const date = addDays(week, i);
      const p = phaseOn(date);
      const mine = p && draft && draft.id === p.id;
      const picked = draft && date >= draft.start && date <= draft.end;
      const classes = "ph-cell" + (picked ? " sel" : "") + (date === APP_TODAY ? " today" : "") + (p && !mine ? " taken" : "");
      const fill = p && !mine ? ` style="background:${phaseTint(p.color, 0.7)}"` : "";
      const label = fmtDay(date) + (p ? ", " + p.name : "");
      cells += `<button type="button" class="${classes}" data-date="${date}"${fill} title="${esc(label)}" aria-label="${esc(label)}" aria-pressed="${picked ? "true" : "false"}"></button>`;
    }
    rows += `<div class="ph-week"><span class="ph-week-l">${MON[d.getMonth()]} ${d.getDate()}</span>${cells}</div>`;
  }
  const head = ["S", "M", "T", "W", "T", "F", "S"].map((c) => `<span>${c}</span>`).join("");
  return `<div class="ph-grid" style="${draft ? "--ph-pick:" + esc(draft.color) : ""}" onpointerdown="phaseDragStart(event)">
    <div class="ph-week ph-head"><span class="ph-week-l"></span>${head}</div>${rows}</div>`;
}
function phaseFormHtml() {
  const draft = state.phaseDraft;
  if (!draft) return `<div class="bp-note ph-hint">Drag across the boxes to pick the days or weeks a phase covers. Each row is a week.</div>`;
  const clash = phaseClash(draft);
  const swatches = PHASE_COLORS.map((c) => `<button type="button" class="ph-swatch${draft.color === c ? " on" : ""}" style="background:${c}" aria-label="Colour ${c}" aria-pressed="${draft.color === c ? "true" : "false"}" onclick="setPhaseColor('${c}')"></button>`).join("");
  return `<form class="ph-form" onsubmit="savePhaseDraft(); return false;">
    <div class="ph-range"><b>${esc(phaseDate(draft.start))} – ${esc(phaseDate(draft.end))}</b><span>${esc(phaseLength(draft.start, draft.end))}</span></div>
    ${clash ? `<div class="ph-warn">These days overlap ${esc(clash.name)}. Drag a range that is free.</div>` : ""}
    <label>Phase name<input type="text" data-focus="phase-name" maxlength="120" autocomplete="off" placeholder="4 week strength phase" value="${esc(draft.name)}" oninput="state.phaseDraft.name=this.value"></label>
    <div class="ph-swatches" role="group" aria-label="Phase colour">${swatches}</div>
    <div class="ph-boxes" data-fit-group>
      <label>Goals<textarea data-focus="phase-goals" rows="3" placeholder="What this phase is for." oninput="state.phaseDraft.goals=this.value; fitNoteBoxes(this.closest('form'))" onkeydown="noteKey(event)">${esc(draft.goals || "")}</textarea></label>
      <label>Schedule<textarea data-focus="phase-schedule" rows="3" placeholder="Training days, testing, time off." oninput="state.phaseDraft.schedule=this.value; fitNoteBoxes(this.closest('form'))" onkeydown="noteKey(event)">${esc(draft.schedule || "")}</textarea></label>
      <label>Notes<textarea data-focus="phase-notes" rows="3" placeholder="Loading, what to watch." oninput="state.phaseDraft.notes=this.value; fitNoteBoxes(this.closest('form'))" onkeydown="noteKey(event)">${esc(draft.notes || "")}</textarea></label>
    </div>
    <div class="bp-note">Each box shows in its own column above every week in the phase, and can be typed in there too. ${BULLET_HINT}</div>
    <div class="ph-actions">
      <button type="submit" class="ph-save">${draft.id ? "Save phase" : "Add phase"}</button>
      <button type="button" class="ghost" onclick="cancelPhaseDraft()">Cancel</button>
      ${draft.id ? `<button type="button" class="ghost ph-del" onclick="askDeletePhase(${draft.id})">Delete</button>` : ""}
    </div>
  </form>`;
}
// ---------------------------------------------------------------------------
// Saved programs. A run of days from a calendar, kept under a title with notes on what is in
// it, to put on any calendar again from any start date. The server keeps the days as the
// builder holds them; putting one on a calendar pastes those days the way Copy days does, so
// each lands as an ordinary edit: saved by autosave, and undone with Undo.
// ---------------------------------------------------------------------------
const PROGRAM_MAX_DAYS = 366;
function savedPrograms() {
  if (!state.savedPrograms) state.savedPrograms = { loaded: false, loading: false, items: [], open: null };
  return state.savedPrograms;
}
async function loadSavedPrograms() {
  const box = savedPrograms();
  if (box.loading) return;
  box.loading = true;
  try {
    box.items = (await api("GET", "/api/saved-programs")) || [];
    box.loaded = true;
  } catch (err) {
    console.error(err);
    toast(err.message || "Could not load your saved programs");
  }
  box.loading = false;
  render();
}
// The server stamps in UTC with no zone on it. The day it was, where the coach is.
function localDateOf(stamp) {
  const text = String(stamp || "");
  const when = new Date(/(Z|[+-]\d\d:?\d\d)$/.test(text) ? text : text + "Z");
  if (Number.isNaN(when.getTime())) return text.slice(0, 10);
  try { return todayIso(when); } catch (err) { return text.slice(0, 10); }
}
function programLength(days) {
  const n = Math.max(1, days || 1);
  if (n % 7 === 0) return (n / 7) + " week" + (n === 7 ? "" : "s");
  return n + " day" + (n === 1 ? "" : "s");
}
function programSummary(p) {
  const n = p.workout_count || 0;
  return n + " workout" + (n === 1 ? "" : "s") + " over " + programLength(p.day_count);
}
function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value || "");
}
// The days start..end of a calendar as a program holds them. Ids that belong to the calendar
// they came from (the row saved for each exercise) are left behind.
function programDaysFrom(targetId, start, end) {
  const calObj = state.calendars[targetId] || {};
  const days = [];
  const span = daysBetween(start, end);
  for (let k = 0; k <= span; k++) {
    const day = calObj[addDays(start, k)];
    if (!day || !(day.items || []).length) continue;
    days.push({
      offset: k,
      title: day.title || "",
      color: day.color || "",
      items: day.items.map((it) => {
        const copy = JSON.parse(JSON.stringify(it));
        delete copy.id;
        delete copy.weId;
        delete copy.selected;
        return copy;
      })
    });
  }
  return days;
}
function startProgramDraft() {
  const start = state.weekStart || sundayOf(APP_TODAY);
  state.programApply = null;
  state.programDraft = { id: null, title: "", notes: "", start, end: addDays(start, 27), saving: false };
  state.pendingFocus = "program-title";
  render();
}
function editSavedProgram(id) {
  const p = savedPrograms().items.find((row) => row.id === id);
  if (!p) return;
  state.programApply = null;
  state.programDraft = { id, title: p.title, notes: p.notes || "", saving: false };
  state.pendingFocus = "program-title";
  render();
}
function programDraftInfo(d) {
  if (!validDate(d.start) || !validDate(d.end)) return { error: "Choose the first and last day." };
  const span = daysBetween(d.start, d.end);
  if (!(span >= 0)) return { error: "The last day must be on or after the first." };
  if (span >= PROGRAM_MAX_DAYS) return { error: "A program can run up to " + PROGRAM_MAX_DAYS + " days." };
  const target = state.athleteId;
  if (calendarNeedsLoad(target, d.start, d.end)) return { span, text: programLength(span + 1) + ". Workouts are counted when you save." };
  const count = programDaysFrom(target, d.start, d.end).length;
  return { span, count, text: programLength(span + 1) + ", " + count + " with a workout." };
}
async function saveProgramDraft() {
  const d = state.programDraft;
  if (!d || d.saving) return;
  const title = (d.title || "").trim();
  if (!title) { toast("Give the program a title"); return; }
  const box = savedPrograms();
  if (d.id) {
    d.saving = true;
    render();
    try {
      const saved = await api("PUT", "/api/saved-programs/" + d.id, { title, notes: d.notes || "" });
      box.items = box.items.map((row) => (row.id === saved.id ? saved : row));
      state.programDraft = null;
      toast("Program saved");
    } catch (err) {
      d.saving = false;
      toast(err.message || "Could not save that program");
    }
    render();
    return;
  }
  const target = state.athleteId;
  if (!target || target === "none") { toast("Open the calendar to save days from"); return; }
  const info = programDraftInfo(d);
  if (info.error) { toast(info.error); return; }
  d.saving = true;
  render();
  try {
    if (calendarNeedsLoad(target, d.start, d.end) && !(await ensureCalendarRange(target, d.start, d.end))) {
      throw new Error("Could not load those days. Try again.");
    }
    const days = programDaysFrom(target, d.start, d.end);
    if (!days.length) throw new Error("There are no workouts in those days to save.");
    const made = await api("POST", "/api/saved-programs", { title, notes: d.notes || "", day_count: info.span + 1, days });
    box.items = box.items.concat([made]).sort((a, b) => String(a.title).localeCompare(String(b.title)));
    box.open = made.id;
    if (state.programDraft === d) state.programDraft = null;
    noteHist("Saved program " + made.title);
    toast("Saved " + made.title + ": " + programSummary(made));
  } catch (err) {
    d.saving = false;
    toast(err.message || "Could not save that program");
  }
  render();
}
function askDeleteSavedProgram(id) {
  const p = savedPrograms().items.find((row) => row.id === id);
  if (!p) return;
  state.modal = {
    type: "confirm",
    title: `Delete the saved program "${p.title}"?`,
    body: "Calendars it was put on keep their workouts. Only the saved copy is removed, and this cannot be undone.",
    confirmLabel: "Delete program",
    onConfirm: () => deleteSavedProgram(id)
  };
  render();
}
async function deleteSavedProgram(id) {
  const box = savedPrograms();
  state.modal = null;
  try {
    await api("DELETE", "/api/saved-programs/" + id);
    box.items = box.items.filter((row) => row.id !== id);
    if (state.programApply && state.programApply.id === id) state.programApply = null;
    if (state.programDraft && state.programDraft.id === id) state.programDraft = null;
    toast("Program deleted");
  } catch (err) {
    toast(err.message || "Could not delete that program");
  }
  render();
}
function startProgramApply(id) {
  state.programDraft = null;
  const open = state.athleteId && state.athleteId !== "none" ? state.athleteId : "";
  state.programApply = { id, target: open, start: state.weekStart || sundayOf(APP_TODAY), placement: "bottom", busy: false };
  render();
}
// Put a saved program on a calendar. The days it lands on are read first, so it adds to (or
// replaces) what is really saved there.
async function applySavedProgram(confirmed) {
  const a = state.programApply;
  if (!a || a.busy) return;
  const p = savedPrograms().items.find((row) => row.id === a.id);
  if (!p) return;
  const target = a.target || state.athleteId;
  const person = targetById(target);
  if (!target || target === "none" || !person) { toast("Choose a calendar"); return; }
  if (!validDate(a.start)) { toast("Choose the day the program starts on"); return; }
  const end = addDays(a.start, Math.max(1, p.day_count || 1) - 1);
  a.busy = true;
  render();
  try {
    if (calendarNeedsLoad(target, a.start, end) && !(await ensureCalendarRange(target, a.start, end))) {
      throw new Error("Could not load the days this program lands on. Try again.");
    }
    if (state.programApply !== a) return;
    if (a.placement === "clear" && !confirmed) {
      const calObj = state.calendars[target] || {};
      let taken = 0;
      for (let d = a.start; d <= end; d = addDays(d, 1)) if (calObj[d] && (calObj[d].items || []).length) taken += 1;
      if (taken) {
        a.busy = false;
        state.modal = {
          type: "confirm",
          title: `Replace ${taken} day${taken === 1 ? "" : "s"} on ${person.name}?`,
          body: `${fmtShort(a.start)} – ${fmtShort(end)} already has ${taken} day${taken === 1 ? "" : "s"} with a workout. Replacing clears them, along with anything athletes logged on them. Undo brings the workouts back, but not what was logged.`,
          confirmLabel: "Replace those days",
          onConfirm: () => { state.modal = null; applySavedProgram(true); }
        };
        render();
        return;
      }
    }
    const full = await api("GET", "/api/saved-programs/" + a.id);
    if (state.programApply !== a) return;
    const byOffset = {};
    (full.days || []).forEach((day) => { byOffset[day.offset] = day; });
    const sources = [];
    for (let k = 0; k < Math.max(1, full.day_count || 1); k++) {
      const day = byOffset[k];
      sources.push({ offset: k, title: day ? day.title : "", color: day ? day.color : "", items: day ? (day.items || []).map(upgradeDose) : [] });
    }
    snapshot();
    const { count } = pasteDays(sources, { start: a.start, athleteId: target, placement: a.placement, includeLoads: true, includeTitles: true });
    flushAutosaves();
    const workouts = (full.days || []).length;
    state.programApply = null;
    if (target === state.athleteId) {
      state.weekStart = sundayOf(a.start);
      state.buildOrigin = null;
      state.buildWeekCount = 0;
      state.buildJumpWeek = sundayOf(a.start);
    }
    noteHist("Added program " + full.title + " to " + person.name + " (" + count + " items)");
    toast(`${full.title}: ${workouts} workout${workouts === 1 ? "" : "s"} on ${person.name} from ${fmtShort(a.start)}. Saving…`);
  } catch (err) {
    a.busy = false;
    toast(err.message || "Could not add that program");
  }
  render();
}
function programFormHtml() {
  const d = state.programDraft;
  if (!d) return "";
  const info = d.id ? null : programDraftInfo(d);
  const person = targetById(state.athleteId);
  return `<form class="ph-form sp-form" onsubmit="saveProgramDraft(); return false;">
    ${d.id ? "" : `<div class="ph-range"><b>From ${esc((person && person.name) || "this calendar")}</b></div>`}
    <label>Title<input type="text" data-focus="program-title" maxlength="255" autocomplete="off" placeholder="ACL return to run, weeks 1–4" value="${esc(d.title)}" oninput="state.programDraft.title=this.value"></label>
    ${d.id ? "" : `<div class="sp-dates">
      <label>First day<input type="date" value="${esc(d.start)}" onchange="state.programDraft.start=this.value;render()"></label>
      <label>Last day<input type="date" value="${esc(d.end)}" onchange="state.programDraft.end=this.value;render()"></label>
    </div>
    <div class="${info.error ? "ph-warn" : "bp-note"}">${esc(info.error || info.text)}</div>`}
    <label>Notes<textarea data-focus="program-notes" rows="3" maxlength="4000" placeholder="What is in it, who it is for." oninput="state.programDraft.notes=this.value">${esc(d.notes || "")}</textarea></label>
    <div class="ph-actions">
      <button type="submit" class="ph-save" ${d.saving ? "disabled" : ""}>${d.saving ? "Saving…" : (d.id ? "Save" : "Save program")}</button>
      <button type="button" class="ghost" onclick="state.programDraft=null;render()">Cancel</button>
    </div>
  </form>`;
}
function programApplyHtml(p) {
  const a = state.programApply;
  const targets = buildAthletes().filter((t) => t.id !== "none");
  const end = validDate(a.start) ? addDays(a.start, Math.max(1, p.day_count || 1) - 1) : "";
  return `<form class="ph-form sp-form" onsubmit="applySavedProgram(); return false;">
    <label>Calendar<select aria-label="Calendar to put the program on" onchange="state.programApply.target=this.value">
      ${targets.map((t) => `<option value="${esc(t.id)}" ${t.id === a.target ? "selected" : ""}>${esc(t.name)}</option>`).join("")}
    </select></label>
    <label>Starts on<input type="date" aria-label="Day the program starts on" value="${esc(a.start)}" onchange="state.programApply.start=this.value;render()"></label>
    ${end ? `<div class="bp-note">Runs through ${esc(fmtShort(end))}.</div>` : ""}
    <div class="sp-place" role="group" aria-label="Days that already have a workout">
      <label class="chk"><input type="radio" name="sp-place" ${a.placement !== "clear" ? "checked" : ""} onchange="state.programApply.placement='bottom'"> Add to what is already there</label>
      <label class="chk"><input type="radio" name="sp-place" ${a.placement === "clear" ? "checked" : ""} onchange="state.programApply.placement='clear'"> Replace what is already there</label>
    </div>
    <div class="ph-actions">
      <button type="submit" class="ph-save" ${a.busy ? "disabled" : ""}>${a.busy ? "Adding…" : "Add to calendar"}</button>
      <button type="button" class="ghost" onclick="state.programApply=null;render()">Cancel</button>
    </div>
  </form>`;
}
function programsPanelHtml() {
  const box = savedPrograms();
  const draft = state.programDraft;
  const apply = state.programApply;
  const rows = box.items.map((p) => {
    const open = box.open === p.id;
    const editing = draft && draft.id === p.id;
    const applying = apply && apply.id === p.id;
    return `<div class="bp-row sp-row${open || applying || editing ? " open" : ""}">
      <button type="button" class="bp-main" aria-expanded="${open ? "true" : "false"}" onclick="savedPrograms().open=savedPrograms().open===${p.id}?null:${p.id};render()">
        <b>${esc(p.title)}</b><small>${esc(programSummary(p))}${p.created_at ? " · saved " + esc(fmtShortDate(localDateOf(p.created_at))) : ""}</small>
      </button>
      ${open || applying || editing ? `<div class="bp-detail">
        ${p.notes && !editing ? `<p>${esc(p.notes)}</p>` : ""}
        ${editing ? programFormHtml() : applying ? programApplyHtml(p) : `<div class="sp-acts">
          <button type="button" class="ph-save" onclick="startProgramApply(${p.id})">Add to a calendar</button>
          <button type="button" class="ghost" onclick="editSavedProgram(${p.id})">Edit title and notes</button>
          <button type="button" class="ghost sp-del" onclick="askDeleteSavedProgram(${p.id})">Delete</button>
        </div>`}
      </div>` : ""}
    </div>`;
  }).join("");
  return `<div class="bp-tools">
      <div class="bp-note">Save a run of days from this calendar, then put it on any calendar from any start date. A saved program is a copy: changing a calendar later does not change it. Only you see yours.</div>
      <button type="button" class="ghost" ${draft && !draft.id ? "disabled" : ""} onclick="startProgramDraft()">＋ Save days as a program</button>
    </div>
    <div class="bp-scroll">
      ${draft && !draft.id ? programFormHtml() : ""}
      <div class="bp-group">Saved programs</div>
      ${rows || `<div class="bp-empty">${box.loaded ? "No saved programs yet." : "Loading…"}</div>`}
    </div>`;
}

function phasesPanelHtml() {
  const target = weekNoteTarget(state.athleteId);
  if (!target) return `<div class="bp-scroll"><div class="bp-empty">Pick a calendar to plan its phases.</div></div>`;
  const first = phaseMiniStart();
  const last = addDays(first, PHASE_MINI_WEEKS * 7 - 1);
  const draft = state.phaseDraft;
  const list = phasesFor().map((p) => `<div class="bp-row ph-row${draft && draft.id === p.id ? " open" : ""}">
      <button type="button" class="bp-main" onclick="openPhase(${p.id}, event)">
        <b><i class="ph-dot" style="background:${esc(p.color)}"></i>${esc(p.name)}</b>
        <small>${esc(phaseDate(p.start_date))} – ${esc(phaseDate(p.end_date))} · ${esc(phaseLength(p.start_date, p.end_date))}</small>
      </button>
    </div>`).join("");
  return `<div class="bp-tools">
      <div class="bp-note">Group weeks into phases. A phase colours its week banners in the calendar, and its goals, schedule, and notes show in three columns above each week's own notes. Athletes never see phases.</div>
      <div class="ph-nav">
        <button type="button" class="ghost" aria-label="Earlier weeks" onclick="shiftPhaseMini(-4)">‹</button>
        <span>${esc(phaseDate(first))} – ${esc(phaseDate(last))}</span>
        <button type="button" class="ghost" aria-label="Later weeks" onclick="shiftPhaseMini(4)">›</button>
      </div>
    </div>
    <div class="bp-scroll">
      ${phaseMiniHtml()}
      ${phaseFormHtml()}
      <div class="bp-group">Phases</div>
      ${list || `<div class="bp-empty">No phases on this calendar yet.</div>`}
    </div>`;
}

function body() {
  if (state.role === "athlete" && !athletePages(state.view)) state.view = "mine";
  switch (state.view) {
    case "build": return state.role === "athlete" ? mineView() : buildView();
    case "mine": return mineView();
    case "admin": return adminView();
    case "squad": return squadView();
    case "entry": return entryView();
    case "journal": return journalView();
    case "health": return healthView();
    case "feed": return state.role === "athlete" ? journalView() : feedView();
    case "users": return usersView();
    case "exercises": return liftsView();
    case "daily": return dailyView();
    case "weightroom": return weightroomView();
    case "whiteboard": return boardView();
    case "maxes": return goalsView();
    case "leaderboard": return boardLeader();
    case "evaluations": return evalView();
    case "calendars": return calendarsView();
    case "goals": return goalsView();
    case "documents": return docsView();
    case "packets": return packetsView();
    case "attendance": return attendanceView();
    case "reporting": return reportingView();
    case "payments": return paymentsView();
    default: return state.role === "athlete" ? mineView() : buildView();
  }
}

const BUILD_LEAD_WEEKS = 4;
const BUILD_MAX_WEEKS = 160;
function ensureBuildWindow() {
  const todayWeek = sundayOf(APP_TODAY);
  const first = !state.buildOrigin;
  if (first) {
    const anchor = state.weekStart < todayWeek ? state.weekStart : todayWeek;
    state.buildOrigin = addDays(anchor, -BUILD_LEAD_WEEKS * 7);
    state.buildWeekCount = BUILD_LEAD_WEEKS + 8;
    state.buildJumpWeek = state.weekStart;
  }
  const fitted = extendBuildWindow(state.buildOrigin, state.buildWeekCount, state.weekStart);
  state.buildOrigin = fitted.origin;
  state.buildWeekCount = fitted.count;
}
function extendBuildWindow(origin, count, weekStart) {
  let start = origin;
  let total = count || 1;
  if (weekStart < start) {
    const back = Math.round((new Date(start + "T12:00:00") - new Date(weekStart + "T12:00:00")) / (7 * 86400000));
    start = addDays(start, -back * 7);
    total += back;
  }
  const end = addDays(start, (total - 1) * 7);
  if (weekStart > end) {
    const extra = Math.max(1, Math.round((new Date(weekStart + "T12:00:00") - new Date(end + "T12:00:00")) / (7 * 86400000)));
    total += extra;
  }
  return { origin: start, count: total };
}
function loadEarlierWeeks() {
  ensureBuildWindow();
  if (state.buildWeekCount > BUILD_MAX_WEEKS) return;
  const el = document.querySelector(".build-cal");
  if (el) state.buildPrepend = { prevHeight: el.scrollHeight, prevTop: el.scrollTop };
  state.buildOrigin = addDays(state.buildOrigin, -28);
  state.buildWeekCount += 4;
  render();
}
function buildWeekStarts(origin, count) {
  const out = [];
  for (let i = 0; i < count; i++) out.push(addDays(origin, i * 7));
  return out;
}
function visibleBuildWeek(el) {
  if (!el) return "";
  const edge = el.getBoundingClientRect().top + 24;
  let best = "";
  el.querySelectorAll(".week[data-week]").forEach((node) => {
    const rect = node.getBoundingClientRect();
    if (rect.bottom > edge && !best) best = node.dataset.week;
  });
  return best;
}
function onBuildScroll(el) {
  if (!el || onBuildScroll.locking) return;
  state.buildScrollTop = el.scrollTop;
  const week = visibleBuildWeek(el);
  if (week && week !== state.weekStart) {
    state.weekStart = week;
    writeBuildQuery();
  }
  if (state.buildWeekCount > BUILD_MAX_WEEKS) return;
  const nearTop = el.scrollTop < 280;
  const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 280;
  if (!nearTop && !nearBottom) return;
  onBuildScroll.locking = true;
  if (nearTop) loadEarlierWeeks();
  else {
    state.buildWeekCount += 4;
    render();
  }
  setTimeout(() => { onBuildScroll.locking = false; }, 80);
}
function restoreBuildScroll() {
  const el = document.querySelector(".build-cal");
  if (!el) return;
  if (state.buildJumpWeek) {
    const node = el.querySelector('.week[data-week="' + state.buildJumpWeek + '"]');
    state.buildJumpWeek = "";
    if (node) {
      const elRect = el.getBoundingClientRect();
      const nodeRect = node.getBoundingClientRect();
      el.scrollTop += nodeRect.top - elRect.top;
    }
    state.buildScrollTop = el.scrollTop;
    return;
  }
  if (state.buildPrepend) {
    const grew = el.scrollHeight - state.buildPrepend.prevHeight;
    el.scrollTop = state.buildPrepend.prevTop + Math.max(0, grew);
    state.buildScrollTop = el.scrollTop;
    state.buildPrepend = null;
    return;
  }
  if (state.buildScrollTop) el.scrollTop = state.buildScrollTop;
}
function readBuildParams(search) {
  const params = new URLSearchParams(search || "");
  return {
    week: params.get("week") || "",
    athlete: params.get("athlete") || "",
    cal: params.get("cal") || ""
  };
}
function applyBuildParams(search, role) {
  if (role === "athlete") return { applied: false };
  const query = readBuildParams(search);
  const next = {};
  if (/^\d{4}-\d{2}-\d{2}$/.test(query.week)) {
    next.weekStart = sundayOf(query.week);
  }
  if (query.cal === "week" || query.cal === "month") next.viewMode = query.cal;
  if (query.athlete && buildAthletes().some((a) => a.id === query.athlete)) next.athleteId = query.athlete;
  return { applied: !!(next.weekStart || next.viewMode || next.athleteId), next };
}
function applyBuildQuery() {
  if (typeof location === "undefined") return false;
  const result = applyBuildParams(location.search, state.role);
  if (!result.applied) return false;
  if (result.next.weekStart) {
    state.weekStart = result.next.weekStart;
    state.buildOrigin = null;
    state.buildWeekCount = 0;
  }
  if (result.next.viewMode) state.viewMode = result.next.viewMode;
  if (result.next.athleteId) state.athleteId = result.next.athleteId;
  return true;
}
function writeBuildQuery() {
  if (state.role === "athlete" || state.view !== "build") return;
  if (typeof history === "undefined" || !history.replaceState || typeof location === "undefined") return;
  const params = new URLSearchParams(location.search || "");
  params.set("week", state.weekStart);
  params.set("athlete", state.athleteId || "");
  params.set("cal", state.viewMode === "week" ? "week" : "month");
  const search = "?" + params.toString();
  const next = location.pathname + search + (location.hash || "");
  const current = location.pathname + (location.search || "") + (location.hash || "");
  if (next !== current) history.replaceState(null, "", next);
}
function setBuildViewMode(value) {
  state.viewMode = value === "week" ? "week" : "month";
  writeBuildQuery();
  render();
}
function buildView() {
  ensureBuildWindow();
  const todayWeek = sundayOf(APP_TODAY);
  let weeksHtml = "";
  for (let w = 0; w < state.buildWeekCount; w++) {
    const start = addDays(state.buildOrigin, w * 7);
    const current = start === todayWeek ? " week-current" : "";
    let cols = "";
    for (let i = 0; i < 7; i++) cols += dayCol(addDays(start, i));
    const banner = start === todayWeek ? "This week" : weekName(start);
    const tint = phaseBannerStyle(start);
    weeksHtml += `<div class="week${current}" data-week="${start}"><div class="week-banner${tint ? " in-phase" : ""}"${tint ? ` style="${tint}"` : ""}><span class="week-name">${esc(banner)}</span>${phaseTagsHtml(start)}${weekNoteHtml(start)}</div>${cols}</div>`;
  }
  writeBuildQuery();
  const currentTarget = athlete();
  const saveLabel = currentTarget.isCalendar && currentTarget.athleteIds.length !== 1 ? "Save calendar" : "Save for athlete";
  const floatingEditor = state.editor ? editorPop(state.editor.day) : chainBoxPop();
  return leftRail() + buildPanelHtml() + (state.preview ? previewHtml() : "") +
    `<section class="stage">
      <div class="subhead">
        <div>
          <div class="crumbs">Calendars / ${esc(currentTarget.name)}</div>
          <div class="athlete-pick">
            <button type="button" class="athlete-name" id="build-athlete" onclick="toggleAthleteMenu(event)">${esc(currentTarget.name)} ▾</button>
            ${state.athleteMenu ? `<div class="menu athlete-menu" id="build-athlete-menu">${buildAthletes().map((a) => `<button type="button" class="${a.id === state.athleteId ? "on" : ""}" onclick="switchAthlete('${esc(a.id)}')">${a.id === state.athleteId ? "✓ " : ""}${esc(a.name)}${noCalendarAthlete(a) ? ` <span class="muted">· no calendar</span>` : ""}</button>`).join("")}${state.role === "coach" ? `<button type="button" class="athlete-menu-new" onclick="openNewCalendar(event)">+ Create new calendar</button>` : ""}${state.role === "coach" && currentTarget.isCalendar ? `<button type="button" class="athlete-menu-new" onclick="openTeamBuildrImport(event)">⇪ Import TeamBuildr PDF into ${esc(currentTarget.name)}</button><button type="button" class="athlete-menu-new" onclick="openRecurring('${esc(currentTarget.id)}', event)">↻ Recurring questionnaires</button>` : ""}</div>` : ""}
          </div>
        </div>
        <div class="sub-actions">
          ${unitSelect(currentTarget.id)}
          <button class="ghost" onclick="saveFocused()">${saveLabel}</button>
          <button class="ghost" onclick="openAsAthlete(state.athleteId)">Open as athlete</button>
          ${handoutsOn() ? `<button class="ghost" title="A page to print or save as a PDF" onclick="openHandout()">Handout</button>` : ""}
          <button class="ghost" title="Undo (Ctrl+Z)" onclick="undo()">↺ UNDO</button>
          <button class="ghost" title="Redo (Ctrl+Shift+Z or Ctrl+Y)" ${(state.redo || []).length ? "" : "disabled"} onclick="redo()">↻ REDO</button>
          <div class="seg">
            <button onclick="shiftWeek(-1)">‹</button>
            <button class="today-pill" onclick="jumpToday()">Today</button>
            <button onclick="shiftWeek(1)">›</button>
          </div>
          <select class="ghost" aria-label="Month or week" onchange="setBuildViewMode(this.value)">
            <option value="month" ${state.viewMode === "month" ? "selected" : ""}>Month</option>
            <option value="week" ${state.viewMode === "week" ? "selected" : ""}>Week</option>
          </select>
        </div>
      </div>
      ${noCalendarAthlete(currentTarget) ? noCalendarHtml(currentTarget) : `<div class="cal-scroll build-cal ${state.viewMode === "week" ? "mode-week" : "mode-month"}" onscroll="onBuildScroll(this)">${weeksHtml}</div>`}
      ${floatingEditor}
    </section>`;
}
// An athlete in the picker who follows no calendar. Programming lives on calendars, so Build
// asks the coach to put them on one instead of showing an empty grid.
function noCalendarAthlete(target) {
  if (!target || target.isCalendar || !target.serverId || state.role === "athlete") return false;
  const ctx = state.gymContext;
  const row = ctx && (ctx.athletes || []).find((u) => u.id === target.serverId);
  return !!row && !row.calendar_id;
}
function noCalendarHtml(target) {
  const calendars = ((state.gymContext && state.gymContext.calendars) || []).slice().sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  const pick = calendars.length
    ? `<div class="no-cal-row"><select class="ghost" id="no-cal-pick" aria-label="Calendar for ${esc(target.name)}">${calendars.map((c) => `<option value="${c.id}">${esc(c.name)}${c.athlete_count ? " (" + c.athlete_count + ")" : ""}</option>`).join("")}</select>
        <button type="button" class="pill on" onclick="placeOnCalendar(${target.serverId})">Put on this calendar</button></div>`
    : "";
  return `<div class="no-cal" role="status">
    <h3>${esc(target.name)} isn't on a calendar</h3>
    <p>Workouts live on calendars. Put ${esc(target.name)} on one to program for them.</p>
    ${pick}
    <button type="button" class="pill" onclick="newCalendarFor(${target.serverId})">+ New calendar: ${esc(target.name)}</button>
  </div>`;
}
async function placeOnCalendar(userId, calendarId) {
  const el = document.getElementById("no-cal-pick");
  const id = calendarId || parseInt((el && el.value) || "", 10);
  if (!id) { toast("Choose a calendar"); return; }
  try {
    await api("PUT", "/api/users/" + userId, { calendar_id: id });
    await loadGymContext();
    toast("Calendar assigned");
    if (buildAthletes().some((a) => a.id === "cal:" + id)) switchAthlete("cal:" + id);
    else render();
  } catch (err) {
    toast(err.message || "Could not assign that calendar");
  }
}
async function newCalendarFor(userId) {
  const row = ((state.gymContext && state.gymContext.athletes) || []).find((u) => u.id === userId);
  const name = ((row && (row.name || row.email)) || "Athlete").trim();
  try {
    const made = await api("POST", "/api/calendars", { name });
    await placeOnCalendar(userId, made.id);
  } catch (err) {
    toast(err.message || "Could not create that calendar");
  }
}
// The Build picker lists calendars. A calendar followed by exactly one athlete carries
// that athlete's units and identity, so athlete-only controls keep working for it.
function buildAthletes() {
  const list = [];
  const ctx = state.gymContext;
  const ctxAthletes = (ctx && ctx.athletes) || [];
  const me = state.auth && state.auth.user;
  if (ctx && Array.isArray(ctx.calendars)) {
    ctx.calendars.forEach((c) => {
      const id = "cal:" + c.id;
      const ids = (c.athlete_ids || []).slice();
      const followers = ctxAthletes.filter((u) => ids.indexOf(u.id) >= 0);
      const only = followers.length === 1 ? followers[0] : null;
      list.push({
        id,
        name: c.name,
        email: only ? (only.email || "") : "",
        calendarId: c.id,
        hiddenFromCoaches: !!c.hidden_from_coaches,
        coachId: c.coach_id,
        isCalendar: true,
        athleteIds: ids,
        athleteNames: (c.athlete_names || []).slice(),
        programmedDays: c.programmed_days || 0,
        serverId: only ? only.id : null,
        team_id: only ? only.team_id : null,
        team_name: only ? (only.team_name || "") : "",
        load_unit: normalizeUnit(only && only.load_unit),
        distance_unit: normalizeDistanceUnit(only && only.distance_unit),
        self: !!(only && me && only.id === me.id)
      });
      if (!state.calendars[id]) state.calendars[id] = {};
    });
  }
  ctxAthletes.forEach((u) => {
    if (list.some((a) => a.isCalendar && a.athleteIds.indexOf(u.id) >= 0)) return;
    const id = "u" + u.id;
    if (!list.some((a) => a.serverId === u.id)) {
      list.push({
        id,
        name: u.name || u.email,
        email: u.email || "",
        serverId: u.id,
        team_id: u.team_id,
        team_name: u.team_name || "",
        load_unit: normalizeUnit(u.load_unit),
        distance_unit: normalizeDistanceUnit(u.distance_unit)
      });
      if (!state.calendars[id]) state.calendars[id] = {};
    }
  });
  ATHLETES.forEach((a) => {
    if (a.serverId && list.some((x) => x.isCalendar && x.athleteIds.indexOf(a.serverId) >= 0)) return;
    if (!list.some((x) => x.id === a.id || (a.serverId && x.serverId === a.serverId))) {
      list.push(Object.assign({}, a));
    }
  });
  const user = state.auth && state.auth.user;
  if (user && heldRoles(user).indexOf("athlete") >= 0) {
    const email = (user.email || "").toLowerCase();
    if (!list.some((a) => a.serverId === user.id || (email && (a.email || "").toLowerCase() === email))) {
      list.push({
        id: "u" + user.id,
        name: user.name || user.username || "You",
        email: user.email || "",
        serverId: user.id,
        load_unit: normalizeUnit(user.load_unit),
        distance_unit: normalizeDistanceUnit(user.distance_unit),
        self: true
      });
    }
  }
  if (!list.length) {
    return [{ id: "none", name: "No calendars yet", email: "" }];
  }
  return list;
}
// A programming target by id: a calendar from the picker, or an athlete entry from the roster.
function targetById(id) {
  return buildAthletes().find((a) => a.id === id) || ATHLETES.find((a) => a.id === id) || null;
}
function calendarForAthlete(serverId) {
  return buildAthletes().find((a) => a.isCalendar && a.athleteIds.indexOf(serverId) >= 0) || null;
}
function unitSelect(personId) {
  const person = buildAthletes().find((a) => a.id === personId);
  if (!person || person.isGroup || !person.serverId) return "";
  const unit = normalizeUnit(person.load_unit);
  const distance = normalizeDistanceUnit(person.distance_unit);
  return `<label class="unit-set">Load <select aria-label="Athlete load unit" onchange="setAthleteUnit('${esc(person.id)}', this.value)">
    <option value="kg" ${unit === "kg" ? "selected" : ""}>kg</option>
    <option value="lbs" ${unit === "lbs" ? "selected" : ""}>lbs</option>
  </select></label>
  <label class="unit-set">Distance <select aria-label="Athlete distance unit" onchange="setAthleteDistanceUnit('${esc(person.id)}', this.value)">
    <option value="m" ${distance === "m" ? "selected" : ""}>metres</option>
    <option value="km" ${distance === "km" ? "selected" : ""}>km</option>
    <option value="yd" ${distance === "yd" ? "selected" : ""}>yards</option>
    <option value="mi" ${distance === "mi" ? "selected" : ""}>miles</option>
  </select></label>`;
}
function applyAthleteUnit(serverId, unit) {
  const next = normalizeUnit(unit);
  ((state.gymContext && state.gymContext.athletes) || []).forEach((u) => { if (u.id === serverId) u.load_unit = next; });
  ATHLETES.forEach((a) => { if (a.serverId === serverId) a.load_unit = next; });
  state.athletes.forEach((a) => { if (a.serverId === serverId) a.load_unit = next; });
  if (state.auth && state.auth.user && state.auth.user.id === serverId) state.auth.user.load_unit = next;
}
function applyAthleteDistance(serverId, unit) {
  const next = normalizeDistanceUnit(unit);
  ((state.gymContext && state.gymContext.athletes) || []).forEach((u) => { if (u.id === serverId) u.distance_unit = next; });
  ATHLETES.forEach((a) => { if (a.serverId === serverId) a.distance_unit = next; });
  state.athletes.forEach((a) => { if (a.serverId === serverId) a.distance_unit = next; });
  if (state.auth && state.auth.user && state.auth.user.id === serverId) state.auth.user.distance_unit = next;
}
async function setAthleteUnit(personId, unit) {
  const person = buildAthletes().find((a) => a.id === personId);
  if (!person || person.isGroup || !person.serverId) return;
  applyAthleteUnit(person.serverId, unit);
  render();
  try {
    await api("PUT", "/api/users/" + person.serverId, { load_unit: normalizeUnit(unit) });
  } catch (err) {
    toast("Could not save load unit");
    console.error(err);
  }
}
async function setAthleteDistanceUnit(personId, unit) {
  const person = buildAthletes().find((a) => a.id === personId);
  if (!person || person.isGroup || !person.serverId) return;
  applyAthleteDistance(person.serverId, unit);
  render();
  try {
    await api("PUT", "/api/users/" + person.serverId, { distance_unit: normalizeDistanceUnit(unit) });
  } catch (err) {
    toast("Could not save distance unit");
    console.error(err);
  }
}
function athlete() {
  const list = buildAthletes();
  return list.find((a) => a.id === state.athleteId) || list[0];
}
function toggleAthleteMenu(ev) {
  if (ev) ev.stopPropagation();
  state.athleteMenu = !state.athleteMenu;
  render();
}
function switchAthlete(id) {
  state.athleteId = id;
  state.athleteMenu = false;
  state.editor = null;
  state.phaseDraft = null;
  writeBuildQuery();
  render();
  loadCalendarSchedule(id);
}
function shiftWeek(n) {
  const next = addDays(state.weekStart, n * 7);
  const build = state.view === "build" && state.role !== "athlete";
  state.weekStart = next;
  if (build) {
    ensureBuildWindow();
    state.buildJumpWeek = state.weekStart;
    writeBuildQuery();
  }
  render();
}
function jumpToday() {
  state.weekStart = sundayOf(APP_TODAY);
  state.focusDay = APP_TODAY;
  if (state.view === "build" && state.role !== "athlete") {
    ensureBuildWindow();
    state.buildJumpWeek = state.weekStart;
    writeBuildQuery();
  }
  render();
}

function dayCol(date) {
  const day = ensureDay(date);
  const st = stats(day);
  const sel = day.items.filter((it) => it.selected);
  const focused = state.focusDay === date ? "focus" : "";
  const items = dayExerciseHtml(date, day);
  const search = state.searchDay === date ? searchPop(date) : "";
  const menu = state.dayMenu === date ? dayMenu(date) : "";
  const recur = state.recurMenu === date ? recurMenu(date) : "";
  const color = state.colorMenu === date ? colorMenu(date) : "";
  const recurLabel = day.recurWeeks ? `Recurring · ${day.recurWeeks}w ▾` : (day.recurring ? `Recurring (${day.recurring}) ▾` : "Not recurring ▾");
  const header = sel.length
    ? `<button class="recur" style="background:#2457c5">Selected (${sel.length})</button>
       ${sel.some((it) => it.type !== "note") ? `<span class="sel-letter-anchor"><button type="button" class="pill sel-letter-btn" title="Set the letter for every selected exercise" aria-expanded="${state.selLetterMenu === date ? "true" : "false"}" onclick="toggleSelectedLetterMenu('${date}', event)">Letter ▾</button>${state.selLetterMenu === date ? selectedLetterPop(date) : ""}</span>` : ""}
       ${bulkEditable(sel).length > 1 ? `<button type="button" class="pill bulk-edit-btn" title="Change sets, reps, load and more on every selected exercise" onclick="openBulkEdit('${date}', event)">Edit all</button>` : ""}
       <button class="iconbtn" title="Copy" onclick="openCopy('${date}','copy')">⧉</button>
       <button class="iconbtn" title="Move" onclick="openCopy('${date}','move')">→</button>
       <button class="iconbtn" title="Delete" onclick="askDelete('${date}')">🗑</button>`
    : `<button class="recur" onclick="openRecur('${date}', event)">${recurLabel}</button>`;
  const daySelected = state.pick && state.pick.level === "day" && state.pick.date === date;
  const dayHot = clipHotMatches(date, { level: "day" });
  // A day inside a phase wears the phase's colour on its edge and its outline.
  const phase = phaseOn(date);
  const edge = phase ? phaseEdge(phase.color) : "";
  return `<div class="day ${focused}${daySelected ? " day-selected" : ""}${dayHot ? " clip-hot" : ""}${edge ? " in-phase" : ""}" data-day="${date}" style="border-left:3px solid ${edge || day.color || "#3b82f6"}${edge ? ";--day-accent:" + edge : ""}" onmouseenter="state.hoverDay='${date}'" onclick="state.focusDay='${date}';render()" ondragover="dragOver(event)" ondrop="dropOn(event,'${date}',null)">
    <div class="day-top"><button type="button" class="day-date" onclick="selectDay('${date}', event)">${fmtDay(date)}</button>
      <span class="tools">
        ${quickAddOn() ? `<button class="iconbtn" title="Quick add or change: say or type it" aria-label="Quick add or change: say or type it" onclick="openQuickAdd('${date}', event)">🎤</button>` : ""}
        <button class="iconbtn" title="Copy Workout" onclick="openCopy('${date}','workout')">⧉</button>
        <button class="iconbtn" title="Workout menu" onclick="openDayMenu('${date}', event)">⋯</button>
      </span>
    </div>
    ${dayTitleInput(date, day)}
    <div class="row" style="margin-top:0">
      <input type="checkbox" title="Select all" ${sel.length && sel.length === day.items.length ? "checked" : ""} onclick="toggleAll('${date}', this.checked);event.stopPropagation()">
      ${header}
    </div>
    ${recur}${color}${menu}
    <div class="day-items">${items}</div>
    <button class="add-ex" onclick="openSearch('${date}', event)">+ Add Exercise</button>
    ${state.clipboard && (state.clipboard.items || []).length ? `<button class="add-ex" onclick="pasteOn('${date}')">Paste ${state.clipboard.items.length} item(s)</button>` : ""}
    ${search}
    <div class="stats"><span>S <b>${st.s}</b></span><span>R <b>${st.r}</b></span><span>V <b>${st.v}</b></span></div>
  </div>`;
}
function dayExerciseHtml(date, day) {
  const visible = day.items || [];
  let html = "";
  let index = 0;
  while (index < visible.length) {
    const it = visible[index];
    if (it.chainInstance) {
      const instance = it.chainInstance;
      const group = [];
      while (index < visible.length && visible[index].chainInstance === instance) {
        group.push(visible[index]);
        index += 1;
      }
      html += chainBlockHtml(date, day, group);
    } else {
      html += exRow(date, day, it);
      index += 1;
    }
  }
  return html;
}
function chainIsOpen(head, audience) {
  if (!head) return false;
  return audience === "athlete" ? !!head.chainAthleteOpen : !!head.chainCoachOpen;
}
function chainSubline(group) {
  const head = group[0];
  const lifts = group.filter((it) => it.type !== "rest").length;
  const rests = group.length - lifts;
  let count = lifts + (lifts === 1 ? " exercise" : " exercises");
  if (rests) count += " · " + rests + (rests === 1 ? " rest" : " rests");
  return head.chainKind ? head.chainKind + " · " + count : count;
}
function letterBadge(letter) {
  return letter
    ? `<span class="letter" style="background:${LETTER_COLOR[letter] || "#888"}">${esc(letter)}</span>`
    : `<span class="letter" style="background:#444;color:#fff">–</span>`;
}
// A chain reads as one exercise row. The arrow lists its exercises; a click opens its box.
function chainBlockHtml(date, day, group) {
  const head = group[0];
  const instance = esc(head.chainInstance);
  const open = chainIsOpen(head, "coach");
  const selected = (state.pick && state.pick.level === "chain" && state.pick.date === date && state.pick.instance === head.chainInstance)
    || group.every((it) => it.selected);
  const boxed = state.chainBox && state.chainBox.date === date && state.chainBox.instance === head.chainInstance;
  const hot = clipHotMatches(date, { level: "chain", instance: head.chainInstance });
  const name = head.chainName || "Chain";
  const sub = chainSubline(group);
  return `<div class="chain-block${selected ? " chain-selected" : ""}${hot ? " clip-hot" : ""}${open ? "" : " is-collapsed"}" draggable="true" data-chain-instance="${instance}" ondragstart="dragStart(event,'${date}','${head.id}')">
    <div class="ex chain-head${boxed ? " editing" : ""}" data-id="${esc(head.id)}" onclick="selectChain('${date}','${instance}', event)" oncontextmenu="ctrlPickChain(event,'${date}','${instance}')">
      ${letterBadge(head.letter)}
      <button type="button" class="ex-main" draggable="false" title="${esc(name + "\n" + sub)}" aria-expanded="${boxed ? "true" : "false"}" onclick="selectChain('${date}','${instance}', event)">
        <div class="ex-name">${esc(name)}</div>
        <div class="ex-sub">${esc(sub)}</div>
      </button>
      <button type="button" class="chain-fold" draggable="false" title="${open ? "Hide exercises" : "Show exercises"}" aria-label="${open ? "Collapse chain" : "Expand chain"}" onclick="toggleChainOpen('${date}','${instance}','coach', event)">${open ? "▾" : "▸"}</button>
      <span class="ex-tools">
        <input class="check" type="checkbox" title="Select" aria-label="Select ${esc(name)}" ${group.every((it) => it.selected) ? "checked" : ""} onclick="multiPickChain('${date}','${instance}');event.stopPropagation()">
        <button type="button" class="handle" title="Drag">⋮⋮</button>
        <button type="button" class="trash" draggable="false" title="Delete chain" aria-label="Delete chain" onclick="askDeleteChain('${date}','${instance}');event.stopPropagation()">🗑</button>
      </span>
    </div>
    ${open ? `<div class="chain-members">${group.map((it) => exRow(date, day, it, { inChain: true })).join("")}</div>` : ""}
  </div>`;
}
// The chain's edit box floats beside the day, the same way an exercise's editor does.
// Each exercise in the chain has its sets and its reps, time, and distance right here.
// Edits change this day only; "Edit chain" is still how the saved chain changes.
function chainMemberEditHtml(date, it, index) {
  const name = `<div class="chain-edit-h">
      <span class="chain-edit-n">${index + 1}</span>
      <button type="button" class="chain-edit-name" title="Open the full editor for ${esc(it.name)}" onclick="openEditor('${date}','${it.id}', event)">${esc(it.name)}</button>
    </div>`;
  if (it.type === "note" || isTextOnlyItem(it)) {
    return `<section class="chain-edit" data-chain-member="${esc(it.id)}">${name}
      <textarea aria-label="Text for ${esc(it.name)}" data-focus="note-${it.id}" rows="2" oninput="setField('${date}','${it.id}','note', this.value)" onchange="renderSoon()">${esc(it.note || "")}</textarea>
    </section>`;
  }
  if (it.type === "rest") {
    return `<section class="chain-edit chain-edit-rest" data-chain-member="${esc(it.id)}">
      <div class="chain-edit-h"><span class="chain-edit-n">${index + 1}</span><span class="chain-edit-name">Rest</span>
        <button type="button" class="iconbtn" title="Remove this rest" aria-label="Remove this rest" onclick="removeChainRest('${date}','${it.id}')">🗑</button></div>
      <div class="row">Seconds <input class="rest-secs" aria-label="Rest seconds" data-focus="rest-${it.id}" inputmode="numeric" value="${esc(it.reps[0] || 60)}" oninput="setRestSeconds('${date}','${it.id}', this.value)" onchange="renderSoon()"></div>
    </section>`;
  }
  if (it.type !== "lift" && it.type !== "circuit") {
    return `<section class="chain-edit" data-chain-member="${esc(it.id)}">${name}<div class="hint">${esc(scriptLine(it))}</div></section>`;
  }
  const label = it.type === "circuit" ? "Rounds" : "Sets";
  const stepper = `<span class="sets-label">${label}</span><div class="stepper">
      <button type="button" aria-label="Fewer ${label.toLowerCase()} for ${esc(it.name)}" onclick="changeSets('${date}','${it.id}',-1)">−</button>${setsBox(date, it, label)}
      <button type="button" aria-label="More ${label.toLowerCase()} for ${esc(it.name)}" onclick="changeSets('${date}','${it.id}',1)">+</button>
    </div>`;
  if (it.type === "circuit") {
    return `<section class="chain-edit" data-chain-member="${esc(it.id)}">${name}
      <div class="row chain-edit-sets">${stepper}</div>
      <div class="hint">${esc(scriptLine(it))}</div>
    </section>`;
  }
  return `<section class="chain-edit" data-chain-member="${esc(it.id)}">${name}
    <div class="row chain-edit-sets">${stepper}${trackControl(date, it)}</div>
    <div class="prop-scroll">${workTable(date, it)}</div>
  </section>`;
}
function chainBoxPop() {
  const box = state.chainBox;
  if (!box) return "";
  const group = ensureDay(box.date).items.filter((it) => it.chainInstance === box.instance);
  if (!group.length) return "";
  const head = group[0];
  const date = box.date;
  const instance = esc(box.instance);
  const letters = LETTERS.concat([""]).map((L) => `<button type="button" class="pill${(head.letter || "") === L ? " on" : ""}" aria-pressed="${(head.letter || "") === L ? "true" : "false"}" aria-label="${L ? "Letter " + L : "No letter"}" onclick="setChainLetter('${date}','${instance}','${L}')">${L || "–"}</button>`).join("");
  const width = group.reduce((most, it) => Math.max(most, (it.type || "lift") === "lift" && !isTextOnlyItem(it) ? editorFrameWidth(it) : 400), 400);
  return `<div class="editor build-editor chain-box" data-chain-box="${esc(date)}|${instance}" style="width:min(${width}px, calc(100vw - 32px))" onclick="editorClick(event)">
    <div class="editor-h">
      ${letterBadge(head.letter)}
      <span class="name">${esc(head.chainName || "Chain")}</span>
      <button type="button" class="iconbtn" title="Delete chain" aria-label="Delete chain" onclick="askDeleteChain('${date}','${instance}')">🗑</button>
      <button type="button" class="iconbtn" title="Close" onclick="closeChainBox()">✕</button>
    </div>
    <div class="hint">${esc(chainSubline(group))} · changes here apply to this day only</div>
    <div class="row chain-box-letters">${letters}</div>
    <div class="chain-edit-list">${group.map((it, index) => chainMemberEditHtml(date, it, index) + (it.type === "rest" ? "" : `<button type="button" class="linkish chain-add-rest" onclick="addChainRest('${date}','${instance}','${esc(it.id)}')">+ Rest after ${esc(it.name)}</button>`)).join("")}</div>
    <div class="row editor-actions">
      ${head.chainId ? `<button type="button" class="pill" onclick="openChainFromDay('${date}','${instance}')">Edit chain</button>` : ""}
      <button type="button" class="pill" onclick="duplicateChain('${date}','${instance}')">Duplicate</button>
      <button type="button" class="pill" onclick="breakChain('${date}','${instance}')">Break apart</button>
    </div>
  </div>`;
}
// A rest inside a chain on one day. It joins the chain block, so it moves and folds with it.
function addChainRest(date, instance, afterId) {
  const day = ensureDay(date);
  const at = day.items.findIndex((it) => it.id === afterId);
  const anchor = day.items[at];
  if (!anchor || anchor.chainInstance !== instance) return;
  snapshot();
  const rest = restItem(60, {
    letter: anchor.letter || "",
    chainId: anchor.chainId || null,
    chainInstance: instance,
    chainName: anchor.chainName || "",
    chainKind: anchor.chainKind || "",
    chainOrder: (anchor.chainOrder || 0) + 0.5
  });
  day.items.splice(at + 1, 0, rest);
  day.items.filter((it) => it.chainInstance === instance).forEach((it, i) => { it.chainOrder = i; });
  state.pendingFocus = "rest-" + rest.id;
  refreshFutureCopies(date);
  noteDayEdit(date);
  render();
}
function removeChainRest(date, id) {
  const day = ensureDay(date);
  const at = day.items.findIndex((it) => it.id === id && it.type === "rest");
  if (at < 0) return;
  snapshot();
  const instance = day.items[at].chainInstance;
  day.items.splice(at, 1);
  if (instance) day.items.filter((it) => it.chainInstance === instance).forEach((it, i) => { it.chainOrder = i; });
  refreshFutureCopies(date);
  noteDayEdit(date);
  render();
}
function closeChainBox() {
  if (!state.chainBox) return;
  const date = state.chainBox.date;
  state.chainBox = null;
  queueDaySave(state.athleteId, date, { explicit: true, ifEdited: true });
  render();
}
// A note reads as a note in the day: its text, no letter, no sets.
function noteRow(date, it) {
  const dragAttr = ` draggable="true" ondragstart="dragStart(event,'${date}','${it.id}')"`;
  const hot = clipHotMatches(date, { level: "exercise", id: it.id }) ? " clip-hot" : "";
  const editing = state.editor && state.editor.day === date && state.editor.id === it.id ? " editing" : "";
  const text = String(it.note || "").trim();
  return `<div class="ex ex-note ${it.selected ? "selected" : ""}${hot}${editing}" data-id="${esc(it.id)}"${dragAttr} onclick="selectExercise('${date}','${it.id}', event)" oncontextmenu="ctrlPick(event,'${date}','${it.id}')">
    <button class="ex-main" title="${esc(text || it.name)}" onclick="openEditor('${date}','${it.id}', event)">
      <div class="ex-note-text">${text ? esc(text) : `<span class="ex-note-empty">${esc(it.name || "Note")}</span>`}</div>
    </button>
    <span class="ex-tools">
      <input class="check" type="checkbox" title="Select" ${it.selected ? "checked" : ""} onclick="toggleItem('${date}','${it.id}', this.checked);event.stopPropagation()">
      <button class="handle" title="Drag">⋮⋮</button>
      <button class="trash" title="Delete" onclick="askDelete('${date}','${it.id}')">🗑</button>
    </span>
  </div>`;
}
function exRow(date, day, it, opts) {
  const inChain = opts && opts.inChain;
  if (it.type === "note" && !inChain) return noteRow(date, it);
  const letter = inChain ? "" : letterBadge(it.letter);
  const dragAttr = inChain ? "" : ` draggable="true" ondragstart="dragStart(event,'${date}','${it.id}')"`;
  const hot = clipHotMatches(date, { level: "exercise", id: it.id }) ? " clip-hot" : "";
  const editing = state.editor && state.editor.day === date && state.editor.id === it.id ? " editing" : "";
  const sub = scriptLine(it);
  return `<div class="ex ${it.selected ? "selected" : ""}${hot}${editing}" data-id="${esc(it.id)}"${dragAttr} onclick="selectExercise('${date}','${it.id}', event)" oncontextmenu="ctrlPick(event,'${date}','${it.id}')">
    ${letter}
    <button class="ex-main" title="${esc(it.name + (sub ? "\n" + sub : ""))}" onclick="openEditor('${date}','${it.id}', event)">
      <div class="ex-name">${esc(it.name)}</div>
      <div class="ex-sub">${esc(sub)}</div>
    </button>
    <span class="ex-tools">
      <input class="check" type="checkbox" title="Select" ${it.selected ? "checked" : ""} onclick="toggleItem('${date}','${it.id}', this.checked);event.stopPropagation()">
      <button class="handle" title="Drag">⋮⋮</button>
      <button class="trash" title="Delete" onclick="askDelete('${date}','${it.id}')">🗑</button>
    </span>
  </div>`;
}

function openSearch(date, ev) {
  if (ev) ev.stopPropagation();
  state.chainBox = null;
  state.searchDay = date;
  state.searchQ = "";
  state.swap = null;
  state.focusDay = date;
  state.editor = null;
  state.pendingFocus = "ex-search";
  ensureSearchDescriptions();
  render();
}
// Clicking an exercise's name in the editor opens the same search, to put a different exercise in its place.
function openSwap(date, id, ev) {
  if (ev) ev.stopPropagation();
  if (state.swap && state.swap.id === id) { endSwap(); render(); return; }
  state.swap = { date, id };
  state.searchDay = date;
  state.searchQ = "";
  state.propMenu = state.letterMenu = state.optionsMenu = state.supersetMenu = state.trackMenu = false;
  state.pendingFocus = "ex-search";
  ensureSearchDescriptions();
  render();
}
function endSwap() {
  if (!state.swap) return false;
  state.swap = null;
  state.searchDay = null;
  return true;
}
function videoThumb(url) {
  const id = youtubeId(url);
  return id ? "https://i.ytimg.com/vi/" + id + "/mqdefault.jpg" : "";
}
const SEARCH_VIEW_KEY = "wourkout_search_view";
function searchIsVisual() {
  if (state.searchView == null) {
    let saved = "";
    try { saved = localStorage.getItem(SEARCH_VIEW_KEY) || ""; } catch (err) { saved = ""; }
    state.searchView = saved === "visual" ? "visual" : "text";
  }
  return state.searchView === "visual";
}
function setSearchView(view) {
  state.searchView = view === "visual" ? "visual" : "text";
  try { localStorage.setItem(SEARCH_VIEW_KEY, state.searchView); } catch (err) { /* private mode */ }
  state.pendingFocus = "ex-search";
  render();
}
const SEARCH_TEXT_ROWS = 8;
const SEARCH_VISUAL_TILES = 60;
function searchTile(c, pick, date) {
  const record = exerciseRecord(c.name);
  const thumb = videoThumb(record && record.video_url);
  const picture = thumb
    ? `<img src="${esc(thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.classList.add('none');this.remove()">`
    : "";
  return `<button type="button" class="tile" title="${esc(c.name)}" onclick="${pick}('${date}', ${CATALOG.indexOf(c)})">
      <span class="tile-pic${thumb ? "" : " none"}">${picture}<span class="tile-blank" aria-hidden="true">${esc(String(c.name || "?").trim().charAt(0).toUpperCase())}</span></span>
      <span class="tile-name">${esc(c.name)}</span>
    </button>`;
}
function searchPop(date) {
  const q = state.searchQ;
  const swap = state.swap && state.swap.date === date ? state.swap : null;
  const visual = searchIsVisual();
  const structural = (c) => c.type === "break" || c.type === "rest" || c.type === "video";
  const visible = CATALOG.filter((c) => {
    if (swap && structural(c)) return false;
    if (visual && structural(c)) return false;
    const record = exerciseRecord(c.name);
    if (record && record.hidden) return false;
    return true;
  });
  const found = filterCatalogByQuery(visible, q);
  const list = found.rows.slice(0, visual ? SEARCH_VISUAL_TILES : SEARCH_TEXT_ROWS);
  const chains = swap ? [] : visibleChains().filter((chain) => {
    return textMatches(chain.name, q) || textMatches(chain.kind || "", q);
  }).slice(0, 8);
  const chainRows = chains.map((chain) => `<button class="opt chain-opt" onclick="addChainToDay('${date}', ${chain.id})"><span class="chain-mark">Chain</span><span>${esc(chain.name)}</span><span class="tag">${esc(chain.kind || "")}</span></button>`).join("");
  const pick = swap ? "swapFromCatalog" : "addFromCatalog";
  const rows = list.map((c) => {
    const record = exerciseRecord(c.name);
    return `<button class="opt" onclick="${pick}('${date}', ${CATALOG.indexOf(c)})"><span class="opt-name">${esc(c.name)}</span>${videoMark(record && record.video_url)}</button>`;
  }).join("");
  const viewPill = (view, label) => `<button type="button" class="pill ${visual === (view === "visual") ? "on" : ""}" aria-pressed="${visual === (view === "visual")}" onclick="setSearchView('${view}')">${label}</button>`;
  const tiles = visual
    ? (list.length ? `<div class="search-tiles">${list.map((c) => searchTile(c, pick, date)).join("")}</div>` : `<div class="hint search-none">No exercises match.</div>`)
    : "";
  return `<div class="pop search-pop${visual ? " visual" : ""}" onclick="event.stopPropagation()">
    <div class="search-top">
      <input data-focus="ex-search" type="text" autocomplete="off" placeholder="${swap ? "Swap for another exercise" : "Search Exercises"}" aria-label="${swap ? "Search for a different exercise" : "Search exercises"}" value="${esc(state.searchQ)}" oninput="state.searchQ=this.value;render()">
      <div class="search-view" role="group" aria-label="Show exercises as">${viewPill("text", "Text")}${viewPill("visual", "Visual")}</div>
    </div>
    <div class="search-results">
      ${found.fromDescriptions ? `<div class="hint search-none">${DESCRIPTION_SEARCH_HINT}</div>` : ""}
      ${chainRows}
      ${visual ? tiles : rows}
      <button class="opt create-row" onclick="createExercise('${date}')">+ Create New Exercise <span class="tag">Ctrl+Enter</span></button>
      ${swap ? "" : `<button class="opt create-row" onclick="createChainFromDay('${date}')">+ Create New Chain</button>`}
    </div>
  </div>`;
}
function catalogType(entry) {
  if (!entry) return "lift";
  if (entry.type === "break" || entry.type === "rest" || entry.type === "video") return entry.type;
  const record = exerciseRecord(entry.name);
  if (!record) return entry.type || "lift";
  return dayTypeForCategory(record.category);
}
function addFromCatalog(date, index) {
  const entry = Object.assign({}, CATALOG[index] || { name: "Exercise", type: "lift" });
  entry.type = catalogType(entry);
  addItem(date, fromCatalog(entry));
}
// Put a different exercise in this slot. Sets, reps, and load reset to the new exercise's defaults.
function swapItemFor(date, id, entry) {
  const it = findItem(date, id);
  if (!it) return;
  snapshot();
  const was = it.name;
  const fresh = fromCatalog(Object.assign({}, entry, { type: catalogType(entry) }));
  const keep = {
    id: it.id, letter: it.letter, selected: !!it.selected,
    chainId: it.chainId || null, chainInstance: it.chainInstance || "", chainName: it.chainName || "",
    chainKind: it.chainKind || "", chainOrder: it.chainOrder || 0,
    chainCoachOpen: !!it.chainCoachOpen, chainAthleteOpen: !!it.chainAthleteOpen
  };
  // No weId: the saved row for the old exercise goes, and the sets logged on it go with it.
  Object.keys(it).forEach((key) => { delete it[key]; });
  Object.assign(it, fresh, keep);
  const record = exerciseRecord(it.name);
  it.exerciseId = record ? record.id : null;
  endSwap();
  state.modal = null;
  refreshFutureCopies(date);
  noteDayEdit(date);
  noteHist("Swapped " + was + " for " + it.name);
  render();
}
async function swapWithWarning(date, id, entry) {
  const it = findItem(date, id);
  if (!it) return;
  if (String(it.name || "").toLowerCase() === String(entry.name || "").toLowerCase()) { endSwap(); render(); return; }
  if (!it.weId) { swapItemFor(date, id, entry); return; }
  let body = "";
  try {
    const use = await api("GET", "/api/workout-exercises/" + it.weId + "/logged-sets");
    if (!use || !use.logged_sets) { swapItemFor(date, id, entry); return; }
    body = `${use.logged_sets} set${use.logged_sets === 1 ? "" : "s"} logged on ${it.name} this day will be erased. This cannot be undone.`;
  } catch (err) {
    body = `Could not check for logged sets. Any sets logged on ${it.name} this day will be erased.`;
  }
  endSwap();
  state.modal = {
    type: "confirm",
    title: `Swap ${it.name} for ${entry.name}?`,
    body,
    confirmLabel: "Swap",
    onConfirm: () => swapItemFor(date, id, entry)
  };
  render();
}
function swapFromCatalog(date, index) {
  const entry = CATALOG[index];
  if (!entry || !state.swap) return;
  swapWithWarning(date, state.swap.id, Object.assign({}, entry));
}
function nextDayLetter(day) {
  const used = day.items.map((row) => row.letter).filter(Boolean);
  return LETTERS.find((letter) => used.indexOf(letter) < 0) || "A";
}
function chainText(value) {
  if (value == null) return "";
  return String(value).trim();
}
// A member that names any of reps, time, or distance tracks exactly the ones it names.
function applyChainDose(it, member) {
  if (!it || !member || (it.type || "lift") !== "lift" || isTextOnlyItem(it)) return;
  const reps = chainText(member.reps);
  const time = chainText(member.time).replace(/s$/i, "");
  const distance = chainText(member.distance);
  if (reps === "" && time === "" && distance === "") return;
  const n = it.sets || 1;
  it.dose = 2;
  it.trackReps = reps !== "";
  it.trackTime = time !== "";
  it.trackDistance = distance !== "";
  if (reps !== "") it.reps = Array(n).fill(reps);
  it.times = Array(n).fill(time);
  it.distances = Array(n).fill(distance);
  it.props = (it.props || []).filter((key) => key !== "distance");
}
function applyChainMemberFields(it, member, letter) {
  const setsText = chainText(member && member.sets);
  const repsText = chainText(member && member.reps);
  const notesGiven = !!(member && member.notes != null && String(member.notes).trim() !== "");
  it.letter = letter || "";
  it.chainCoachOpen = false;
  it.chainAthleteOpen = false;
  if (it.type === "note") {
    if (notesGiven) it.note = String(member.notes);
    return it;
  }
  if (it.type === "break" || it.type === "rest" || it.type === "video") return it;
  if (setsText !== "") {
    const parsed = parseInt(setsText, 10);
    if (!isNaN(parsed)) resizeSets(it, Math.max(1, Math.min(10, parsed)));
  }
  if (repsText !== "") it.reps = Array(it.sets || 1).fill(repsText);
  applyChainDose(it, member);
  if ((it.type || "lift") === "lift") it.perSide = !!member.per_side;
  if (notesGiven) it.note = String(member.notes);
  else if (it.type !== "circuit") {
    const defaults = libraryDefaultsFrom(exerciseRecord(it.name));
    if (defaults) it.note = defaults.note || "";
  }
  return it;
}
function applyExplicitChainFields(it, member) {
  if (!it || !member) return it;
  if (it.type === "rest") {
    const secs = chainText(member.time).replace(/s$/i, "");
    if (secs !== "") { it.reps = [secs]; it.note = secs + "s"; }
    return it;
  }
  const setsText = chainText(member.sets);
  const repsText = chainText(member.reps);
  const notesGiven = member.notes != null && String(member.notes).trim() !== "";
  if (setsText !== "" && it.type !== "note") {
    const parsed = parseInt(setsText, 10);
    if (!isNaN(parsed)) resizeSets(it, Math.max(1, Math.min(10, parsed)));
  }
  if (repsText !== "" && it.type !== "note") it.reps = Array(it.sets || 1).fill(repsText);
  applyChainDose(it, member);
  if ((it.type || "lift") === "lift") it.perSide = !!member.per_side;
  if (notesGiven) it.note = String(member.notes);
  return it;
}
function chainMemberItem(chain, member, index, instance, day, letter) {
  const record = (state.serverExercises || []).find((row) => row.id === member.exercise_id) || null;
  const name = (record && record.name) || (member.exercise && member.exercise.name) || member.name || "Exercise";
  const category = (record && record.category) || (member.exercise && member.exercise.category) || "";
  const rest = isRestName(name);
  const type = rest ? "rest" : (category ? dayTypeForCategory(category) : "lift");
  const it = rest ? restItem(chainText(member.time) || chainText(member.reps) || 60) : fromCatalog({ name, type });
  applyChainMemberFields(it, member, letter || "");
  it.chainId = chain.id;
  it.chainInstance = instance;
  it.chainName = chain.name;
  it.chainKind = chain.kind;
  it.chainOrder = index;
  it.exerciseId = member.exercise_id;
  it.videoUrl = (record && record.video_url) || (member.exercise && member.exercise.video_url) || "";
  it.chainCoachOpen = false;
  it.chainAthleteOpen = false;
  return it;
}
function chainBlockLetter(day, instance) {
  const rows = (day.items || []).filter((it) => it.chainInstance === instance && it.letter);
  return rows.length ? rows[0].letter : "";
}
function addChainToDay(date, chainId) {
  const chain = (state.chains || []).find((row) => row.id === chainId);
  if (!chain || !(chain.members || []).length) {
    toast("That chain has no exercises");
    return;
  }
  snapshot();
  const day = ensureDay(date);
  const instance = "c" + chain.id + "x" + uid();
  // The next free letter, as an exercise gets.
  const letter = nextDayLetter(day);
  chain.members.forEach((member, index) => {
    day.items.push(chainMemberItem(chain, member, index, instance, day, letter));
  });
  state.searchDay = null;
  state.editor = null;
  state.focusDay = date;
  refreshFutureCopies(date);
  noteDayEdit(date);
  noteHist("Added " + chain.name);
  toast("Added " + chain.name);
  render();
}
function breakChain(date, instance) {
  const day = ensureDay(date);
  const members = day.items.filter((it) => it.chainInstance === instance);
  if (!members.length) return;
  snapshot();
  state.chainBox = null;
  // They stay together as one block. An exercise with no letter would be saved as part of A.
  const letter = chainBlockLetter(day, instance) || nextDayLetter(day);
  members.forEach((it) => {
    leaveChain(it);
    it.letter = it.type === "note" || it.type === "rest" ? "" : letter;
  });
  refreshFutureCopies(date);
  noteDayEdit(date);
  noteHist("Broke chain apart");
  toast("Chain broken into exercises");
  render();
}
function leaveChain(it) {
  it.chainId = null;
  it.chainInstance = "";
  it.chainName = "";
  it.chainKind = "";
  it.chainOrder = 0;
  it.chainCoachOpen = false;
  it.chainAthleteOpen = false;
}
// Copies of what was picked on a day. A whole chain stays a chain; an exercise picked out of one
// becomes an exercise of its own, not a chain with pieces missing.
function pickedCopies(day, picked) {
  const count = (list, instance) => list.filter((it) => it.chainInstance === instance).length;
  return picked.map((it) => {
    const copy = JSON.parse(JSON.stringify(it));
    if (it.chainInstance && count(picked, it.chainInstance) < count(day.items, it.chainInstance)) {
      leaveChain(copy);
      copy.letter = it.type === "note" || it.type === "rest" ? "" : (it.letter || nextDayLetter(day));
    }
    return copy;
  });
}
function duplicateChain(date, instance) {
  const day = ensureDay(date);
  const members = day.items.filter((it) => it.chainInstance === instance);
  if (!members.length) return;
  snapshot();
  const clones = freshenChainInstances(members.map((it) => Object.assign(JSON.parse(JSON.stringify(it)), { id: uid(), weId: null, selected: false })));
  day.items.splice(day.items.indexOf(members[members.length - 1]) + 1, 0, ...clones);
  state.chainBox = null;
  refreshFutureCopies(date);
  noteDayEdit(date);
  noteHist("Duplicated " + (members[0].chainName || "a chain"));
  toast("Chain duplicated");
  render();
}
function freshenChainInstances(items) {
  const map = {};
  items.forEach((it) => {
    if (!it.chainInstance) return;
    if (!map[it.chainInstance]) map[it.chainInstance] = "c" + (it.chainId || 0) + "x" + uid();
    it.chainInstance = map[it.chainInstance];
  });
  return items;
}
function createExercise(date) {
  openNewLibraryExercise(date, (state.searchQ || "").trim());
}
// A chain started from a day lands on that day as soon as it is saved.
function createChainFromDay(date) {
  const name = (state.searchQ || "").trim();
  state.searchDay = null;
  state.focusDay = date;
  openChainEditor();
  state.modal.source = "build";
  state.modal.date = date;
  state.modal.name = name;
  state.pendingFocus = "chain-name";
  render();
}
function blankLibraryRow(name) {
  return {
    name: name || "",
    category: "Strength",
    video_url: "",
    default_sets: 1,
    default_reps: "1",
    default_load: "",
    default_rest: "",
    default_rest_rep: "",
    default_distance: "",
    default_time: "",
    default_tempo: "",
    default_velocity: "",
    default_power: "",
    default_pct: "",
    intensity_kind: "",
    intensity_value: "",
    default_stations: "",
    default_notes: "",
    completion_only: false
  };
}
function openNewLibraryExercise(date, name, opts) {
  const swapId = state.swap && state.swap.date === date ? state.swap.id : null;
  state.swap = null;
  state.searchDay = null;
  const libraryOnly = !!(opts && opts.libraryOnly);
  const row = blankLibraryRow(name);
  openEdit({
    title: libraryOnly ? "Add exercise" : "Create exercise",
    hint: "Saved to the exercise library when you save. Cancel writes nothing.",
    date,
    liveCategory: true,
    fields: exerciseFields(row),
    onSave: (values) => libraryOnly ? saveLibraryExercise(values) : saveNewLibraryExercise(date, values, swapId)
  });
}
async function postLibraryExercise(values) {
  const payload = libraryExercisePayload(values);
  if (payload.error) { toast(payload.error); return null; }
  if (!payload.name) { toast("Name the exercise"); return null; }
  try {
    const made = await api("POST", "/api/exercises", payload);
    autoDraftDescription(made);
    return made;
  } catch (err) {
    const message = err.message || "";
    if (message.toLowerCase().indexOf("already exists") >= 0) {
      const hidden = exerciseRecord(payload.name);
      if (hidden && hidden.hidden) {
        await unhideExercise(hidden.id, { quiet: true });
        state.modal = null;
        toast(hidden.name + " was hidden. It is back in your library.");
        render();
        return null;
      }
      toast("That exercise is already in the library");
    } else toast(message || "Could not save that exercise");
    return null;
  }
}
function rememberCreatedExercise(created) {
  const index = state.serverExercises.findIndex((row) => row.id === created.id);
  if (index >= 0) state.serverExercises[index] = created;
  else state.serverExercises.push(created);
  syncCatalogExercise(created);
  if (!state.lifts.some((row) => String(row.name || "").toLowerCase() === created.name.toLowerCase())) {
    state.lifts.push({ id: "srv" + created.id, name: created.name, type: dayTypeForCategory(created.category), tags: "N/A" });
  }
}
async function saveNewLibraryExercise(date, values, swapId) {
  const created = await postLibraryExercise(values);
  if (!created) return;
  rememberCreatedExercise(created);
  const entry = { name: created.name, type: dayTypeForCategory(created.category) };
  if (swapId && findItem(date, swapId)) {
    state.modal = null;
    await swapWithWarning(date, swapId, entry);
  } else {
    addItem(date, fromCatalog(entry));
  }
  toast("Saved to the exercise library");
}
async function saveLibraryExercise(values) {
  const created = await postLibraryExercise(values);
  if (!created) return;
  rememberCreatedExercise(created);
  state.toolForm.exName = "";
  state.modal = null;
  if (!categoryVisible(created.category)) state.managing = canonicalCategory(created.category);
  toast("Exercise added");
  render();
}
function addItem(date, it) {
  state.modal = null;
  snapshot();
  const day = ensureDay(date);
  if (it.letter) it.letter = letterForNewItem(day.items, it, LETTERS);
  day.items.push(it);
  state.searchDay = null;
  state.editor = null;
  state.focusDay = date;
  refreshFutureCopies(date);
  noteDayEdit(date);
  noteHist("Added " + it.name);
  openEditor(date, it.id);
}

function openEditor(date, id, ev) {
  if (ev) ev.stopPropagation();
  if (isMultiPick(ev)) { multiPick(date, id); return; }
  const it = findItem(date, id);
  if (!it) return;
  const switching = state.editor && (state.editor.day !== date || state.editor.id !== id);
  if (switching && !closeEditor()) return;
  state.focusDay = date;
  state.searchDay = null;
  state.swap = null;
  state.modal = null;
  state.propMenu = false;
  state.letterMenu = false;
  state.optionsMenu = false;
  state.supersetMenu = false;
  state.trackMenu = false;
  const same = state.editor && state.editor.day === date && state.editor.id === id && state.editor.baseline;
  if (!same) state.editor = { day: date, id, baseline: JSON.parse(JSON.stringify(it)) };
  selectExercise(date, id, null, { silent: true });
  render();
}
function closeEditor() {
  if (!state.editor) return true;
  if (state.modal && state.modal.type === "editor-name") return false;
  saveEditor();
  return !state.editor;
}
function saveEditor() {
  const ed = state.editor;
  if (!ed) { state.modal = null; render(); return; }
  const it = findItem(ed.day, ed.id);
  if (it && !String(it.name || "").trim()) {
    state.modal = { type: "editor-name", name: "" };
    render();
    return;
  }
  const date = ed.day;
  state.editor = null;
  state.modal = null;
  endSwap();
  queueDaySave(state.athleteId, date, { explicit: true, ifEdited: true });
  render();
}
function discardEditor() {
  const ed = state.editor;
  if (!ed) { state.modal = null; render(); return; }
  const it = findItem(ed.day, ed.id);
  if (it && ed.baseline) {
    const keepId = it.id;
    const restored = JSON.parse(JSON.stringify(ed.baseline));
    Object.keys(it).forEach((key) => { delete it[key]; });
    Object.assign(it, restored);
    it.id = keepId;
  }
  const date = ed.day;
  state.editor = null;
  state.modal = null;
  endSwap();
  noteDayEdit(date);
  render();
}
function acceptEditorName() {
  const ed = state.editor;
  const name = String((state.modal && state.modal.name) || "").trim();
  if (!ed || !name) return;
  const it = findItem(ed.day, ed.id);
  if (it) it.name = name;
  saveEditor();
}
function dismissEditorName() {
  state.modal = null;
  render();
}
// Clicks inside the editor never reach the document handler, so any open menu
// has to be closed here when the click lands outside the menu itself.
function editorClick(ev) {
  if (ev) ev.stopPropagation();
  if (ev && ev.target && ev.target.closest && ev.target.closest(".pop, .menu, .name-swap")) return;
  if (!(state.propMenu || state.letterMenu || state.optionsMenu || state.supersetMenu || state.trackMenu || state.swap)) return;
  state.propMenu = state.letterMenu = state.optionsMenu = state.supersetMenu = state.trackMenu = false;
  endSwap();
  render();
}
function toggleEditorMenu(which, ev) {
  if (ev) ev.stopPropagation();
  const next = !state[which];
  endSwap();
  state.propMenu = false;
  state.letterMenu = false;
  state.optionsMenu = false;
  state.supersetMenu = false;
  state.trackMenu = false;
  state[which] = next;
  render();
}
// A warm-up or cooldown is a block of text with a Done tick. Other completion-only lifts keep
// their sets and reps: the athlete just has no weight to enter.
function isTextOnlyItem(it) {
  return !!it && !!it.completionOnly && !!it.textOnly && (it.type || "lift") === "lift";
}
// A note and a text-only exercise already are their text, and a rest's text is its seconds.
function hasInfoBox(it) {
  return !!it && !isTextOnlyItem(it) && it.type !== "note" && it.type !== "rest";
}
function editorHead(date, it, day) {
  const letterBtn = it.chainInstance || it.type === "note"
    ? ""
    : `<button type="button" class="pill" onclick="toggleEditorMenu('letterMenu', event)">${esc(letterCode(day, it))} ▾</button>`;
  const letterPop = !it.chainInstance && it.type !== "note" && state.letterMenu
    ? `<div class="pop letter-pop" onclick="event.stopPropagation()">${LETTERS.map((L) => `<button type="button" class="opt" onclick="setLetter('${date}','${it.id}','${L}')">${L}</button>`).join("")}<button type="button" class="opt" onclick="setLetter('${date}','${it.id}','')">–</button></div>`
    : "";
  return `<div class="editor-h">
      ${it.type === "note" ? `<span class="note-badge" aria-hidden="true">✎</span>` : `<span class="letter" style="background:${LETTER_COLOR[it.letter] || "#666"}">${esc(it.letter || "•")}</span>`}
      ${it.type === "break" || it.type === "rest" || it.type === "video"
        ? `<input class="name-input" aria-label="Exercise name" data-focus="exname-${it.id}" value="${esc(it.name)}" oninput="setField('${date}','${it.id}','name', this.value)" onchange="renderSoon()">`
        : `<button type="button" class="name-input name-swap" aria-label="${esc(it.name)}. Choose a different exercise" aria-expanded="${state.swap && state.swap.id === it.id ? "true" : "false"}" title="Choose a different exercise" onclick="openSwap('${date}','${it.id}', event)"><span class="name-swap-text">${esc(it.name)}</span><span class="name-swap-caret" aria-hidden="true">▾</span></button>`}
      ${letterBtn}
      <button type="button" class="iconbtn" title="Delete" onclick="askDelete('${date}','${it.id}')">🗑</button>
      <button type="button" class="iconbtn" title="Close" onclick="closeEditor();event.stopPropagation()">✕</button>
    </div>
    ${letterPop}
    ${!hasInfoBox(it) ? "" : `<textarea class="info-box" rows="1" maxlength="255" data-focus="info-${it.id}" aria-label="Additional info for ${esc(it.name)}" placeholder="Additional info (Ctrl + I)" oninput="setField('${date}','${it.id}','note', this.value)" onchange="renderSoon()">${esc(it.note || "")}</textarea>`}`;
}
// Rows of the set table: the tracked measures first, then the added properties.
function setFieldKeys(it) {
  const keys = doseKeys(it);
  (it.props || []).forEach((key) => { if (PROP_LABEL[key] && keys.indexOf(key) < 0) keys.push(key); });
  return keys;
}
function workTable(date, it) {
  const keys = setFieldKeys(it);
  const propRows = keys.map((p) => propRow(date, it, p)).join("");
  return `<table class="prop-table"><tr><th></th>${Array.from({ length: it.sets || 1 }, (_, i) => `<th>Set ${i + 1}</th>`).join("")}</tr>${propRows}</table>`;
}
function addPropButton(date, it) {
  return `<div class="prop-anchor">
    <button type="button" class="pill" onclick="toggleEditorMenu('propMenu', event)">+ Add Property <span class="kbd">Ctrl+P</span></button>
    ${state.propMenu ? propMenu(date, it.id) : ""}
  </div>`;
}
// Opens the library's editor for the exercise in this box, where its video, defaults and cues live.
function editInLibraryButton(it) {
  const record = it && exerciseRecord(it.name);
  if (!record) return "";
  return `<button type="button" class="pill edit-library" title="Open this exercise in the library" onclick="editExercise(${record.id})">Edit in library</button>`;
}
function circuitActions(date, it) {
  return `<div class="row editor-actions">
      <div class="superset-anchor">
        <span>Superset</span>
        <button type="button" class="pill" onclick="toggleEditorMenu('supersetMenu', event)">${esc(supersetLabel(date, it))} ▾</button>
        ${state.supersetMenu ? supersetPop(date, it) : ""}
      </div>
      <div class="menu-anchor">
        <button type="button" class="pill" onclick="toggleEditorMenu('optionsMenu', event)">Options ▾</button>
        ${optionsPop(date, it)}
      </div>
      <button type="button" class="pill ${it.completionOnly ? "on" : ""}" onclick="toggleFlag('${date}','${it.id}','completionOnly')">${it.completionOnly ? "✓ " : ""}Completion Only</button>
      ${editInLibraryButton(it)}
    </div>`;
}
function editorActions(date, it) {
  const volume = it.trackVolume ? `<div class="hint">Volume ${setVolume(it)}</div>` : "";
  return `<div class="row editor-actions">
      <div class="superset-anchor">
        <span>Superset</span>
        <button type="button" class="pill" onclick="toggleEditorMenu('supersetMenu', event)">${esc(supersetLabel(date, it))} ▾</button>
        ${state.supersetMenu ? supersetPop(date, it) : ""}
      </div>
      <div class="menu-anchor">
        <button type="button" class="pill" onclick="toggleEditorMenu('optionsMenu', event)">Options ▾</button>
        ${optionsPop(date, it)}
      </div>
      ${trackControl(date, it)}
      <button type="button" class="pill ${it.trackVolume ? "on" : ""}" onclick="toggleFlag('${date}','${it.id}','trackVolume')">${it.trackVolume ? "✓ " : ""}Track Volume ▾</button>
      ${editInLibraryButton(it)}
    </div>${volume}`;
}
function setVolume(it) {
  let total = 0;
  (it.reps || []).forEach((rep, i) => { total += (+rep || 0) * (+((it.loads || [])[i]) || 0); });
  return total;
}
function editorFrameWidth(it) {
  if (!it || it.type === "questionnaire" || it.type === "note" || it.type === "break" || it.type === "video" || it.type === "rest") return 400;
  const sets = Math.max(1, it.sets || 1);
  return Math.min(560, Math.max(400, 120 + sets * 72));
}
function editorPop(date) {
  const it = findItem(date, state.editor.id);
  if (!it) return "";
  const day = ensureDay(date);
  const head = editorHead(date, it, day);
  const frame = `style="width:min(${editorFrameWidth(it)}px, calc(100vw - 32px))"`;
  if (it.type === "note") {
    return `<div class="editor build-editor" ${frame} onclick="editorClick(event)">${head}
      <div class="hint">The athlete reads this. It has no sets.</div>
      <textarea data-focus="note-${it.id}" oninput="setField('${date}','${it.id}','note', this.value)" onchange="renderSoon()">${esc(it.note || "")}</textarea>
    </div>`;
  }
  if (it.type === "questionnaire") {
    return `<div class="editor build-editor" ${frame} onclick="editorClick(event)">${head}
      ${itemQuestions(it).map(questionLine).join("") || `<div class="hint">No questions in this questionnaire yet.</div>`}
      ${exerciseRecord(it.name) ? `<div class="row editor-actions"><button type="button" class="pill" onclick="openQuestionnaireEditor(${exerciseRecord(it.name).id})">Edit questionnaire</button></div>` : ""}
      <label class="chk" style="color:#ddd"><input type="checkbox" ${it.requireResponse ? "checked" : ""} onchange="itRequire('${date}','${it.id}', this.checked)"> Require Response</label>
      <div class="hint">The athlete sees everything below this questionnaire faded, and cannot log it until this is complete.</div>
    </div>`;
  }
  if (it.type === "circuit") {
    return `<div class="editor build-editor" ${frame} onclick="editorClick(event)">${head}
      <div class="hint">Stations, one per line</div>
      <textarea data-focus="detail-${it.id}" oninput="setField('${date}','${it.id}','detail', this.value)" onchange="renderSoon()">${esc(it.detail || "")}</textarea>
      <div class="sets-line">${setRow(date, it, "Rounds")}</div>
      ${circuitActions(date, it)}
    </div>`;
  }
  if (isTextOnlyItem(it)) {
    return `<div class="editor build-editor" ${frame} onclick="editorClick(event)">${head}
      <div class="hint">The athlete reads this and ticks it off. No sets, reps, or load.</div>
      <textarea data-focus="note-${it.id}" oninput="setField('${date}','${it.id}','note', this.value)" onchange="renderSoon()">${esc(it.note || "")}</textarea>
      ${circuitActions(date, it)}
    </div>`;
  }
  if (it.type === "break" || it.type === "video" || it.type === "rest") {
    return `<div class="editor build-editor" ${frame} onclick="editorClick(event)">${head}
      ${it.type === "video" ? `<input data-focus="vid-${it.id}" placeholder="Video URL" value="${esc(it.videoUrl)}" oninput="setField('${date}','${it.id}','videoUrl', this.value)" onchange="renderSoon()">` : ""}
      ${it.type === "rest" ? `<div class="row">Seconds <input style="width:80px" data-focus="rest-${it.id}" value="${esc(it.reps[0] || 60)}" oninput="setRestSeconds('${date}','${it.id}', this.value)" onchange="renderSoon()"></div>` : ""}
    </div>`;
  }
  return `<div class="editor build-editor" ${frame} onclick="editorClick(event)">${head}
    <div class="sets-line">${setRow(date, it, "Sets")}${addPropButton(date, it)}</div>
    <div class="prop-scroll">${workTable(date, it)}</div>
    ${editorActions(date, it)}
  </div>`;
}
// Reps, time, and distance are separate switches. Any mix can be on, and each gets its own row.
function trackControl(date, it) {
  const on = { reps: it.trackReps !== false, time: !!it.trackTime, distance: !!it.trackDistance };
  const pill = (value, label) => `<button type="button" class="pill ${on[value] ? "on" : ""}" aria-pressed="${on[value] ? "true" : "false"}" onclick="toggleTrack('${date}','${it.id}','${value}')">${on[value] ? "✓ " : ""}${label}</button>`;
  const side = on.reps
    ? `<button type="button" class="pill side-pill ${it.perSide ? "on" : ""}" aria-pressed="${it.perSide ? "true" : "false"}" title="Reps are done on each side" onclick="togglePerSide('${date}','${it.id}')">${it.perSide ? "✓ " : ""}/side</button>`
    : "";
  return `<div class="dose-switch" role="group" aria-label="Track reps, time, and distance">
    ${pill("reps", "Reps")}${side}${pill("time", "Time (s)")}${pill("distance", "Distance (" + distanceAbbr(displayDistanceUnit()) + ")")}
  </div>`;
}
function togglePerSide(date, id) {
  const it = findItem(date, id);
  if (!it) return;
  snapshot();
  it.perSide = !it.perSide;
  refreshFutureCopies(date);
  noteDayEdit(date);
  render();
}
function setRow(date, it, label) {
  const fill = label === "Sets"
    ? `<button type="button" class="pill" aria-label="Copy set 1 onto every set" onclick="fillSetsFromFirst('${date}','${it.id}')">Fill sets</button>`
    : "";
  return `<div class="row sets-row"><span class="sets-label">${label}</span><div class="stepper">
    <button type="button" aria-label="Fewer ${label}" onclick="changeSets('${date}','${it.id}',-1)">−</button>${setsBox(date, it, label)}
    <button type="button" aria-label="More ${label}" onclick="changeSets('${date}','${it.id}',1)">+</button>
  </div><span class="hint"># of ${label}: 1–10${label === "Sets" ? ", or a range like 3-5" : ""}</span>
  ${fill}
  <button type="button" class="iconbtn" title="Delete" onclick="askDelete('${date}','${it.id}')">🗑</button></div>`;
}
function propMenu(date, id) {
  const it = findItem(date, id);
  const loadLabel = displayUnit() ? "Load (" + unitWord(displayUnit()) + ")" : "Load";
  const opts = [
    ["load", loadLabel], ["rest", "Rest"], ["restRep", "Rest/Rep"],
    ["tempo", "Tempo"], ["velocity", "Velocity"], ["power", "Peak Power"], ["pct", "%PR"],
    ["intensity", "Intensity (RPE, %1RM, RIR)"]
  ];
  return `<div class="pop prop-menu" onclick="event.stopPropagation()">
    <div class="prop-menu-h"><b>Add Property</b><span>Ctrl+P</span></div>
    ${opts.map(([k, l]) => `<button type="button" class="opt ${(it.props || []).includes(k) ? "active" : ""}" onclick="addProp('${date}','${id}','${k}')">${(it.props || []).includes(k) ? "✓ " : ""}${l}</button>`).join("")}
    <button type="button" class="opt about-prop" onclick="aboutProperties(event)">ⓘ About Properties</button>
  </div>`;
}
function aboutProperties(ev) {
  if (ev) ev.stopPropagation();
  state.propMenu = false;
  toast("Load, Rest, Rest/Rep, Tempo, Velocity, Peak Power, %PR, and Intensity are entered on each set. Reps, Time (s), and Distance are switches beside Options: turn on any mix, and each gets its own row. Intensity is one of RPE, percent of a 1-rep max, or RIR, as one number or a range like 5-7.");
  render();
}
function propArray(it, key) {
  const map = { reps: "reps", time: "times", load: "loads", rest: "rests", restRep: "restReps", distance: "distances", intensity: "intensities", tempo: "tempos", velocity: "velocities", power: "powers", pct: "pcts" };
  const sets = it.sets || 1;
  const arr = (it[map[key]] || []).slice(0, sets);
  while (arr.length < sets) arr.push("");
  return arr;
}
function fieldLabel(it, key) {
  if (key === "reps") return repsWord(it);
  if (key === "time") return "Time (s)";
  if (key === "load") return displayUnit() ? "Load (" + unitWord(displayUnit()) + ")" : "Load";
  if (key === "restRep") return "Rest/Rep (s)";
  if (key === "distance") return "Distance (" + distanceAbbr(displayDistanceUnit()) + ")";
  if (key === "intensity") return intensityLabel(it && it.intensityKind);
  return PROP_LABEL[key];
}
function propRow(date, it, key) {
  const label = fieldLabel(it, key);
  const time = key === "time";
  const dist = key === "distance";
  const info = key === "reps" ? `<button type="button" class="iconbtn reps-info" title="Reps for each set. Time (s) and Distance are beside Options." onclick="event.stopPropagation();toast('Each set has its own reps. Time (s) and Distance, beside Options, add their own rows.')">ⓘ</button>` : "";
  const cells = propArray(it, key).map((v, i) => {
    const raw = v == null ? "" : String(v);
    const shown = time ? raw.replace(/s$/i, "") : raw;
    const suffix = time ? `<span class="sec-suffix">s</span>` : dist ? `<span class="sec-suffix">${esc(distanceAbbr(displayDistanceUnit()))}</span>` : "";
    const hint = key === "intensity" ? ' placeholder="7 or 5-7"' : "";
    return `<td><span class="set-val${time || dist ? " is-time" : ""}${(time || dist) && isEffortWord(shown) ? " is-effort" : ""}"><input aria-label="${label} set ${i + 1}" data-focus="${key}-${it.id}-${i}" data-set-field="${key}" autocomplete="off"${hint} value="${esc(shown)}" oninput="setCell('${date}','${it.id}','${key}',${i}, effortFill(event, this, '${key}'))" onchange="commitSetCell('${date}','${it.id}','${key}',${i});renderSoon()" onblur="commitSetCell('${date}','${it.id}','${key}',${i})" onkeydown="tabSetField(event,'${date}','${it.id}','${key}',${i})" onfocus="this.select()">${suffix}</span></td>`;
  }).join("");
  const kindPick = key === "intensity"
    ? `<select aria-label="Intensity kind" onchange="setIntensityKind('${date}','${it.id}', this.value)">${["RPE", "% of 1-rep max", "RIR"].map((opt) => `<option ${intensityChoice(it.intensityKind) === opt ? "selected" : ""}>${esc(opt)}</option>`).join("")}</select>`
    : "";
  return `<tr><th>${kindPick || label}${info}</th>${cells}</tr>`;
}
function setIntensityKind(date, id, kind) {
  const it = findItem(date, id);
  if (!it) return;
  snapshot();
  it.intensityKind = intensityKindCode(kind) || "rpe";
  if (!it.props) it.props = [];
  if (it.props.indexOf("intensity") < 0) it.props.push("intensity");
  refreshFutureCopies(date);
  noteDayEdit(date);
  render();
}
function optionsPop(date, it) {
  if (!state.optionsMenu) return "";
  return `<div class="pop options-pop" onclick="event.stopPropagation()">
    <button type="button" class="opt" onclick="toggleFlag('${date}','${it.id}','completionOnly')">${it.completionOnly ? "✓ " : ""}Completion only</button>
    <button type="button" class="opt" onclick="duplicateItem('${date}','${it.id}')">Duplicate</button>
    <button type="button" class="opt danger" onclick="askDelete('${date}','${it.id}')">Remove</button>
  </div>`;
}
// What an exercise can be put in a superset with: the day's other exercises, and each chain as one
// thing. Everything in a chain shares its letter, so a chain joins or leaves a superset whole.
function supersetChoices(day, it) {
  const seen = {};
  return day.items.filter((x) => {
    if (x.id === it.id || (it.chainInstance && x.chainInstance === it.chainInstance)) return false;
    if (x.type === "break" || x.type === "rest" || x.type === "video" || x.type === "note") return false;
    if (!x.chainInstance) return true;
    if (seen[x.chainInstance]) return false;
    seen[x.chainInstance] = true;
    return true;
  });
}
function supersetName(it) {
  return it.chainInstance ? (it.chainName || "Chain") : (it.name || "Exercise");
}
function setBlockLetter(day, it, letter) {
  if (!it.chainInstance) { it.letter = letter; return; }
  day.items.forEach((row) => { if (row.chainInstance === it.chainInstance) row.letter = letter; });
}
function supersetLabel(date, it) {
  const day = ensureDay(date);
  const partners = supersetChoices(day, it).filter((x) => x.letter && x.letter === it.letter);
  if (!partners.length) return "None";
  const name = supersetName(partners[0]);
  return name.length > 16 ? name.slice(0, 16) + "…" : name;
}
function supersetPop(date, it) {
  const day = ensureDay(date);
  const others = supersetChoices(day, it);
  const none = supersetLabel(date, it) === "None";
  const rows = others.map((x) => `<button type="button" class="opt ${x.letter && x.letter === it.letter && !none ? "active" : ""}" onclick="joinSuperset('${date}','${it.id}','${x.id}')">${esc(letterCode(day, x))} ${esc(supersetName(x))}</button>`).join("");
  return `<div class="pop superset-pop" onclick="event.stopPropagation()">
    <button type="button" class="opt ${none ? "active" : ""}" onclick="clearSuperset('${date}','${it.id}')">None</button>
    ${rows || `<div class="hint">Add another exercise to superset</div>`}
  </div>`;
}
function setLetter(date, id, letter) {
  snapshot();
  reorderForLetter(ensureDay(date).items, id, letter);
  state.letterMenu = false;
  refreshFutureCopies(date);
  noteDayEdit(date);
  render();
}
function changeSets(date, id, d) {
  const it = findItem(date, id);
  if (!it) return;
  // The buttons move the most sets; the fewest stays while it is still below it.
  const most = Math.max(1, Math.min(10, (it.sets || 1) + d));
  const least = setsFloor(it) < (it.sets || 1) ? setsFloor(it) : 0;
  setSetsCount(date, id, least && least < most ? least + "-" + most : most);
}
// The number between − and + is a box: type the count, or press the buttons.
function setsBox(date, it, label) {
  return `<input class="sets-num" type="text" maxlength="7" autocomplete="off" aria-label="Number of ${esc(String(label).toLowerCase())} for ${esc(it.name)}" data-focus="sets-${it.id}" value="${setsText(it)}" onfocus="this.select()" onchange="setSetsCount('${date}','${it.id}', this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur();}">`;
}
function setSetsCount(date, id, value) {
  const it = findItem(date, id);
  if (!it) return;
  // Anything that is not a count from 1 to 10, or a range of them, goes back to what it was.
  const typed = readSets(value) || { sets: it.sets || 1, setsMin: setsFloor(it) < (it.sets || 1) ? setsFloor(it) : 0 };
  const ranged = (it.type || "lift") === "lift" ? typed.setsMin : 0;
  const n = typed.sets;
  if (n === (it.sets || 1) && ranged === (setsFloor(it) < (it.sets || 1) ? setsFloor(it) : 0)) { render(); return; }
  snapshot();
  it._set1Session = null;
  resizeSets(it, n);
  it.setsMin = ranged;
  refreshFutureCopies(date);
  noteDayEdit(date);
  render();
}
function fillSetsFromFirst(date, id) {
  const it = findItem(date, id);
  if (!it) return;
  snapshot();
  const n = it.sets || 1;
  const fill = (arr) => {
    const first = arr && arr.length ? arr[0] : "";
    return Array.from({ length: n }, () => (first == null ? "" : first));
  };
  it.reps = fill(it.reps || []);
  ["loads", "rests", "restReps", "distances", "times", "intensities", "tempos", "velocities", "powers", "pcts"].forEach((key) => {
    it[key] = fill(it[key] || []);
  });
  it._set1Session = null;
  refreshFutureCopies(date);
  noteDayEdit(date);
  render();
}
const SET_ARRAY = {
  reps: "reps", time: "times", load: "loads", rest: "rests", restRep: "restReps", distance: "distances",
  intensity: "intensities", tempo: "tempos", velocity: "velocities", power: "powers", pct: "pcts"
};
function setArray(it, key) {
  const name = SET_ARRAY[key];
  if (!name) return [];
  if (!it[name]) it[name] = [];
  return it[name];
}
function setFieldOrder(it) {
  const keys = setFieldKeys(it);
  const order = [];
  const n = it.sets || 1;
  keys.forEach((key) => {
    for (let i = 0; i < n; i++) order.push({ key, i, focus: key + "-" + it.id + "-" + i });
  });
  return order;
}
// Set 1 leads. The sets that matched it when the coach started typing follow every keystroke;
// a set that was given its own value keeps it. So 8/8/8 becomes 10/10/10, and 8/6/4 keeps its 6 and 4.
function beginSet1Session(it, key) {
  const arr = setArray(it, key);
  const baseline = String(arr[0] ?? "");
  const n = it.sets || 1;
  const follow = [];
  for (let j = 1; j < n; j++) {
    if (String(arr[j] ?? "") === baseline) follow.push(j);
  }
  it._set1Session = { key, follow };
}
function propagateSet1(it, key, value) {
  const session = it._set1Session;
  if (!session || session.key !== key) return;
  const arr = setArray(it, key);
  const n = it.sets || 1;
  session.follow.forEach((j) => {
    if (j >= n) return;
    while (arr.length <= j) arr.push("");
    arr[j] = value;
  });
}
function paintSetFields(it, key) {
  const arr = setArray(it, key);
  const n = it.sets || 1;
  for (let j = 0; j < n; j++) {
    const el = document.querySelector('[data-focus="' + key + "-" + it.id + "-" + j + '"]');
    if (!el || document.activeElement === el) continue;
    el.value = arr[j] == null ? "" : String(arr[j]);
    const wrap = el.closest ? el.closest(".set-val") : null;
    if (wrap) wrap.classList.toggle("is-effort", isEffortWord(el.value));
  }
}
// Leaving set 1 ends the run, so the next visit works out afresh which sets still match it.
function commitSetCell(date, id, key, i) {
  const it = findItem(date, id);
  if (!it || i !== 0) return;
  if (it._set1Session && it._set1Session.key === key) it._set1Session = null;
}
function tabSetField(ev, date, id, key, i) {
  if (!ev || ev.key !== "Tab" || ev.altKey || ev.metaKey || ev.ctrlKey) return;
  const it = findItem(date, id);
  if (!it) return;
  const order = setFieldOrder(it);
  const idx = order.findIndex((row) => row.key === key && row.i === i);
  if (idx < 0) return;
  const dest = order[ev.shiftKey ? idx - 1 : idx + 1];
  if (!dest) return;
  ev.preventDefault();
  if (i === 0) commitSetCell(date, id, key, 0);
  state.pendingFocus = dest.focus;
  render();
}
function toggleTrack(date, id, key) {
  const it = findItem(date, id);
  const flag = { reps: "trackReps", time: "trackTime", distance: "trackDistance" }[key];
  if (!it || !flag) return;
  const on = key === "reps" ? it.trackReps !== false : !!it[flag];
  if (on && doseKeys(it).length <= 1) {
    toast("Keep at least one of reps, time, or distance");
    return;
  }
  snapshot();
  it[flag] = !on;
  if (!on) {
    const name = SET_ARRAY[key];
    const sets = it.sets || 1;
    let arr = (it[name] || []).slice(0, sets);
    while (arr.length < sets) arr.push("");
    const fill = key === "reps" ? "1" : ((it.libraryDefaults && it.libraryDefaults[key]) || "");
    if (fill && arr.every((x) => x === "" || x == null)) arr = Array(sets).fill(String(fill));
    it[name] = arr;
    state.pendingFocus = key + "-" + it.id + "-0";
  }
  state.trackMenu = false;
  state.propMenu = false;
  state.optionsMenu = false;
  refreshFutureCopies(date);
  noteDayEdit(date);
  render();
}
function addProp(date, id, key) {
  const it = findItem(date, id);
  if (!it) return;
  if (!it.props) it.props = [];
  const map = { load: "loads", rest: "rests", restRep: "restReps", distance: "distances", intensity: "intensities", tempo: "tempos", velocity: "velocities", power: "powers", pct: "pcts" };
  if (it.props.includes(key)) {
    it.props = it.props.filter((k) => k !== key);
    if (key === "intensity") it.intensityKind = "";
  } else {
    it.props.push(key);
    if (key === "intensity" && !it.intensityKind) it.intensityKind = "rpe";
    const arrKey = map[key];
    const sets = it.sets || 1;
    const fill = (it.libraryDefaults && it.libraryDefaults[key]) || "";
    if (!it[arrKey]) it[arrKey] = [];
    while (it[arrKey].length < sets) it[arrKey].push("");
    it[arrKey] = it[arrKey].slice(0, sets);
    if (fill && it[arrKey].every((x) => x === "" || x == null)) it[arrKey] = Array(sets).fill(String(fill));
  }
  state.propMenu = false;
  refreshFutureCopies(date);
  noteDayEdit(date);
  render();
}
function setCell(date, id, key, i, value) {
  const it = findItem(date, id);
  if (!it || !SET_ARRAY[key]) return;
  if (key === "time") value = String(value == null ? "" : value).replace(/s$/i, "");
  const arr = setArray(it, key);
  while (arr.length <= i) arr.push("");
  if (i === 0) {
    if (!it._set1Session || it._set1Session.key !== key) beginSet1Session(it, key);
    arr[0] = value;
    propagateSet1(it, key, value);
    paintSetFields(it, key);
  } else {
    if (it._set1Session && it._set1Session.key === key) it._set1Session = null;
    arr[i] = value;
  }
  refreshFutureCopies(date);
  noteDayEdit(date);
}
function setField(date, id, key, value) {
  const it = findItem(date, id);
  if (!it) return;
  it[key] = value;
  refreshFutureCopies(date);
  noteDayEdit(date);
}
function setRestSeconds(date, id, value) {
  const it = findItem(date, id);
  it.reps[0] = value;
  it.note = value + "s";
  refreshFutureCopies(date);
  noteDayEdit(date);
}
function moveItem(date, id, dir) {
  snapshot();
  const day = ensureDay(date);
  const i = day.items.findIndex((it) => it.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= day.items.length) return;
  const [it] = day.items.splice(i, 1);
  day.items.splice(j, 0, it);
  refreshFutureCopies(date);
  noteDayEdit(date);
  noteHist("Reordered " + it.name);
  render();
}
function toggleFlag(date, id, key) {
  const it = findItem(date, id);
  it[key] = !it[key];
  if (key === "completionOnly" && (it.type || "lift") === "lift") {
    const record = exerciseRecord(it.name);
    it.textOnly = !!(it.completionOnly && record && isTextOnlyCategory(record.category));
  }
  state.optionsMenu = false;
  noteDayEdit(date);
  render();
}
function itRequire(date, id, on) {
  const it = findItem(date, id);
  if (it) it.requireResponse = !!on;
  noteDayEdit(date);
  render();
}
function clearSuperset(date, id) {
  const day = ensureDay(date);
  const it = findItem(date, id);
  if (!it) return;
  snapshot();
  const used = day.items.filter((x) => x.id !== id && !(it.chainInstance && x.chainInstance === it.chainInstance)).map((x) => x.letter);
  if (used.includes(it.letter)) setBlockLetter(day, it, LETTERS.find((L) => !used.includes(L)) || it.letter);
  it.supersetWith = "";
  state.supersetMenu = false;
  refreshFutureCopies(date);
  noteDayEdit(date);
  render();
}
function joinSuperset(date, id, otherId) {
  const it = findItem(date, id);
  const other = findItem(date, otherId);
  if (!it || !other) { toast("Add another exercise to superset"); return; }
  snapshot();
  const day = ensureDay(date);
  const letter = other.letter || it.letter || "A";
  setBlockLetter(day, it, letter);
  setBlockLetter(day, other, letter);
  it.supersetWith = other.id;
  state.supersetMenu = false;
  refreshFutureCopies(date);
  noteDayEdit(date);
  toast("Added to superset " + it.letter);
  render();
}
function cycleSuperset(date, id) {
  const day = ensureDay(date);
  const it = findItem(date, id);
  const others = supersetChoices(day, it).filter((x) => x.letter);
  if (!others.length) { toast("Add another exercise to superset"); return; }
  const next = others.find((x) => x.letter !== it.letter) || others[0];
  joinSuperset(date, id, next.id);
}
function duplicateItem(date, id) {
  snapshot();
  const day = ensureDay(date);
  const it = findItem(date, id);
  const copy = JSON.parse(JSON.stringify(it));
  copy.id = uid();
  copy.selected = false;
  day.items.splice(day.items.indexOf(it) + 1, 0, copy);
  renumberChainOrder(day.items);
  state.optionsMenu = false;
  noteDayEdit(date);
  render();
}
function editDetail(date, id) {
  const it = findItem(date, id);
  if (!it) return;
  openEdit({
    title: "Edit description",
    date,
    id,
    fields: [{ key: "text", label: "Description", value: it.detail || "", multiline: true }],
    onSave: (values) => {
      it.detail = values.text || "";
      refreshFutureCopies(date);
      noteDayEdit(date);
      state.modal = null;
      render();
    }
  });
}
// Additional info is a box in the editor. Ctrl+I puts the cursor in it.
function focusInfo(date, id) {
  const it = findItem(date, id);
  if (!hasInfoBox(it)) return;
  state.pendingFocus = "info-" + id;
  render();
}
function openInfo(date, id) {
  const it = findItem(date, id);
  if (!it) return;
  openEdit({
    title: "Edit additional info",
    hint: "This will appear for only this assignment (Limit 255 Characters).",
    date,
    id,
    fields: [{ key: "text", label: "Additional info", value: it.note || "", multiline: true, maxlength: 255 }],
    focus: "text",
    onSave: () => saveInfo()
  });
}
function renameDay(date, value) {
  snapshot();
  ensureDay(date).title = value;
  refreshFutureCopies(date);
  noteDayEdit(date);
  noteHist("Renamed workout");
}
// Typing in the title: one undo step per visit to the box, saved as it is typed.
function beginDayTitle(date) {
  state.focusDay = date;
  if (state.titleEdit && state.titleEdit.date === date) return;
  state.titleEdit = { date, before: ensureDay(date).title || "", snapped: false };
}
function typeDayTitle(date, value) {
  const edit = state.titleEdit && state.titleEdit.date === date ? state.titleEdit : (state.titleEdit = { date, before: ensureDay(date).title || "", snapped: false });
  if (!edit.snapped) { snapshot(); edit.snapped = true; }
  ensureDay(date).title = String(value == null ? "" : value).slice(0, 120);
  refreshFutureCopies(date);
  noteDayEdit(date);
}
function dayTitleKey(ev, date) {
  if (!ev) return;
  if (ev.key === "Enter") { ev.preventDefault(); if (ev.target && ev.target.blur) ev.target.blur(); return; }
  if (ev.key === "Escape") {
    ev.preventDefault();
    ev.stopPropagation();
    const edit = state.titleEdit;
    if (edit && edit.date === date && edit.snapped) {
      ensureDay(date).title = edit.before;
      state.undo.pop();
      edit.snapped = false;
      refreshFutureCopies(date);
      noteDayEdit(date);
      if (ev.target) ev.target.value = edit.before === "Rest" && !(ensureDay(date).items || []).length ? "" : edit.before;
    }
    if (ev.target && ev.target.blur) ev.target.blur();
  }
}
function endDayTitle(date) {
  const edit = state.titleEdit;
  if (render.busy || !edit || edit.date !== date) return;
  state.titleEdit = null;
  const day = ensureDay(date);
  const trimmed = String(day.title || "").trim();
  if (trimmed !== (day.title || "")) { day.title = trimmed; refreshFutureCopies(date); noteDayEdit(date); }
  if (edit.snapped && trimmed !== edit.before) noteHist("Renamed workout");
}

function openDayMenu(date, ev) {
  ev.stopPropagation();
  state.dayMenu = state.dayMenu === date ? null : date;
  state.focusDay = date;
  render();
}
function dayMenu(date) {
  const acts = [
    ["Preview Athlete Workout", `openPreview('${date}')`],
    ["Copy", `openCopy('${date}','workout')`],
    ["Save", `saveDay('${date}')`],
    ["Share Workout", `shareDay('${date}')`],
    ["Change Workout Color", `state.colorMenu='${date}';state.dayMenu=null;render()`],
    ["Clear Workout Title", `clearTitle('${date}')`],
    ["Reset Order", `resetOrder('${date}')`],
    ["Clear Workout Items", `clearItems('${date}')`]
  ];
  return `<div class="pop" style="right:8px;top:28px;width:210px">${acts.map(([l, fn]) => `<button class="opt ${l.includes("Clear Workout Items") ? "danger" : ""}" onclick="${fn}">${l}</button>`).join("")}</div>`;
}
function openRecur(date, ev) {
  ev.stopPropagation();
  state.datePop = null;
  if (state.recurMenu === date) state.recurMenu = null;
  else {
    state.recurMenu = date;
    state.recurPick = ensureDay(date).recurWeeks || 4;
    state.recurRange = false;
    state.recurEnd = addDays(date, RECUR_RANGE_MAX_DAYS - 1);
  }
  render();
}
const RECUR_MAX_WEEKS = 8;
// A run of days repeats week by week, so it is at most one week long.
const RECUR_RANGE_MAX_DAYS = 7;
function clampRecurWeeks(value, fallback) {
  const typed = parseInt(value, 10);
  return Math.max(1, Math.min(RECUR_MAX_WEEKS, isNaN(typed) ? (fallback || 4) : typed));
}
function setRecurWeeks(value) {
  state.recurPick = clampRecurWeeks(value, state.recurPick);
  render();
}
function changeRecurWeeks(d) {
  setRecurWeeks((state.recurPick || 4) + d);
}
function setRecurRange(on) {
  state.recurRange = !!on;
  state.datePop = null;
  render();
}
// The days the menu's choice covers: the one day, or each day of the run.
function recurDates(date) {
  if (!state.recurRange) return [date];
  const last = state.recurEnd && state.recurEnd >= date ? state.recurEnd : date;
  const n = Math.min(RECUR_RANGE_MAX_DAYS - 1, Math.max(0, daysBetween(date, last) || 0));
  return Array.from({ length: n + 1 }, (_, i) => addDays(date, i));
}
function recurMenu(date) {
  const day = ensureDay(date);
  const weeks = clampRecurWeeks(state.recurPick, day.recurWeeks || 4);
  const source = day.recurFrom || date;
  const dates = recurDates(date);
  const ranged = state.recurRange;
  const withWork = dates.filter((d) => (ensureDay(d).items || []).length);
  const anyRecurring = dates.some((d) => ensureDay(d).recurWeeks);
  const status = day.recurWeeks
    ? `Repeats this weekday for ${day.recurWeeks} weeks, through ${fmtShort(addDays(source, day.recurWeeks * 7))}. Past days stay.`
    : "This workout does not copy forward yet.";
  const through = ranged
    ? (withWork.length
      ? `${withWork.length} day${withWork.length === 1 ? "" : "s"} with workouts, each repeating on its weekday through the week of ${fmtShort(addDays(dates[dates.length - 1], weeks * 7))}.`
      : "No workouts on those days yet.")
    : `Through ${fmtShort(addDays(source, weeks * 7))}`;
  return `<div class="pop recur-pop" style="left:28px;top:78px" onclick="event.stopPropagation();shutDatePop()">
    <div class="hint">${status}</div>
    <div class="row"><button type="button" class="pill ${!ranged ? "on" : ""}" aria-pressed="${!ranged}" onclick="setRecurRange(false)">This day</button><button type="button" class="pill ${ranged ? "on" : ""}" aria-pressed="${ranged}" onclick="setRecurRange(true)">Range of days</button></div>
    ${ranged ? `<div class="copy-range"><span>${esc(fmtDayShort(date))} to</span>${dateField("recur-end", dates[dates.length - 1], "Last day to repeat")}</div>` : ""}
    <div class="row recur-weeks">
      <span>Repeat for</span>
      <div class="stepper">
        <button type="button" aria-label="Fewer weeks" onclick="changeRecurWeeks(-1)">−</button>
        <input class="sets-num" data-focus="recur-weeks" type="text" inputmode="numeric" maxlength="1" autocomplete="off" aria-label="Number of weeks to repeat" value="${weeks}" onfocus="this.select()" onchange="setRecurWeeks(this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur();}">
        <button type="button" aria-label="More weeks" onclick="changeRecurWeeks(1)">+</button>
      </div>
      <span>week${weeks === 1 ? "" : "s"}</span>
    </div>
    <div class="hint">${through}</div>
    <button type="button" class="opt recur-save" onclick="applyRecur('${date}')">Save</button>
    ${anyRecurring ? `<button type="button" class="opt" onclick="applyRecur('${date}', true)">Stop future copies</button>` : ""}
  </div>`;
}
// Save the menu's choice: one day, or every day of the run that has a workout on it.
async function applyRecur(date, stop) {
  const weeks = stop ? 0 : clampRecurWeeks(state.recurPick, 4);
  state.datePop = null;
  if (!state.recurRange) return setRecur(date, weeks);
  const all = recurDates(date);
  const dates = all.filter((d) => stop ? ensureDay(d).recurWeeks : (ensureDay(d).items || []).length);
  if (!dates.length) { toast(stop ? "None of those days repeat" : "No workouts on those days yet"); return; }
  const last = all[all.length - 1];
  if (calendarNeedsLoad(state.athleteId, date, addDays(last, 7 * RECUR_MAX_WEEKS)) && !(await ensureCalendarRange(state.athleteId, date, addDays(last, 7 * RECUR_MAX_WEEKS)))) {
    toast("Could not load the weeks ahead. Try again.");
    return;
  }
  snapshot();
  state.recurMenu = null;
  for (const d of dates) await setRecur(d, weeks, { quiet: true, noSnapshot: true });
  const n = dates.length + " day" + (dates.length === 1 ? "" : "s");
  toast(stop ? "Future copies removed for " + n : n + " repeat for " + weeks + " week" + (weeks === 1 ? "" : "s"));
  render();
}

// ---- A small month calendar to pick a day from, in place of typing a date ----
const MINI_CAL_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function fmtDayShort(date) {
  const d = new Date(date + "T12:00:00");
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}
function copyModal() {
  return state.modal && state.modal.type === "copy" ? state.modal : null;
}
function copyIsRanged(m) {
  return m.mode === "workout" && !!m.sourceRange;
}
// What a calendar shows for its field: the chosen day or run of days, the days that may be
// picked, and whether the days with workouts are dotted.
function datePopInfo(key) {
  const m = copyModal();
  if (m && (key === "copy-from" || key === "copy-from-end")) {
    return { start: m.date, end: copyIsRanged(m) ? (m.sourceEnd >= m.date ? m.sourceEnd : m.date) : m.date, marks: state.athleteId, hint: key === "copy-from-end" ? "Pick the last day to copy" : (copyIsRanged(m) ? "Pick the first day to copy" : "Pick the day to copy") };
  }
  if (m && (key === "copy-to" || key === "copy-to-end")) {
    const span = copyIsRanged(m) ? Math.max(0, daysBetween(m.date, m.sourceEnd) || 0) : 0;
    const end = copyIsRanged(m) ? addDays(m.target, span) : (m.range && m.rangeEnd > m.target ? m.rangeEnd : m.target);
    return { start: m.target, end, marks: m.athleteId || state.athleteId, hint: key === "copy-to-end" ? "Pick the last day to paste on" : (copyIsRanged(m) ? "Pick the day the copy starts on" : (m.range ? "Pick the first day to paste on" : "Pick the day to paste on")) };
  }
  if (key === "recur-end" && state.recurMenu) {
    const first = state.recurMenu;
    return { start: first, end: recurDates(first).slice(-1)[0], min: first, max: addDays(first, RECUR_RANGE_MAX_DAYS - 1), marks: state.athleteId, hint: "Pick the last day (up to a week)" };
  }
  const h = state.modal && state.modal.type === "handout" ? state.modal : null;
  if (h && key === "handout-start") return { start: h.start, end: h.end, marks: h.targetId, hint: "Pick the first day on the handout" };
  if (h && key === "handout-end") return { start: h.start, end: h.end, min: h.start, max: addDays(h.start, HANDOUT_MAX_DAYS), marks: h.targetId, hint: "Pick the last day on the handout" };
  return null;
}
function monthStart(date) {
  return String(date).slice(0, 8) + "01";
}
function openDatePop(key, date, ev) {
  if (ev) ev.stopPropagation();
  if (state.datePop && state.datePop.key === key) state.datePop = null;
  else {
    state.datePop = { key, month: monthStart(date || APP_TODAY) };
    loadDatePopMonth();
  }
  render();
}
// For a click anywhere else in the dialog or menu. Says whether a calendar was open.
function shutDatePop() {
  if (!state.datePop) return false;
  state.datePop = null;
  render();
  return true;
}
function datePopMove(n) {
  const pop = state.datePop;
  if (!pop) return;
  const d = new Date(pop.month + "T12:00:00");
  d.setMonth(d.getMonth() + n);
  pop.month = iso(d);
  loadDatePopMonth();
  render();
}
// The dots for days with workouts need that month of the calendar loaded.
function loadDatePopMonth() {
  const pop = state.datePop;
  const info = pop && datePopInfo(pop.key);
  if (!info || !info.marks) return;
  const first = addDays(pop.month, -7);
  const last = addDays(pop.month, 44);
  if (!calendarNeedsLoad(info.marks, first, last)) return;
  ensureCalendarRange(info.marks, first, last).then((ok) => { if (ok && state.datePop === pop) render(); }).catch(() => {});
}
function dateField(key, value, label) {
  const open = state.datePop && state.datePop.key === key;
  return `<div class="date-field" onclick="event.stopPropagation()">
    <button type="button" class="field date-btn ${open ? "on" : ""}" data-focus="date-${key}" aria-haspopup="dialog" aria-expanded="${open ? "true" : "false"}" aria-label="${esc(label)}: ${esc(fmtShort(value))}" onclick="openDatePop('${key}','${value}', event)"><span>${esc(fmtShort(value))}</span><span class="date-ico" aria-hidden="true">▦</span></button>
    ${open ? miniCalendar(key) : ""}
  </div>`;
}
function miniCalendar(key) {
  const pop = state.datePop;
  const info = datePopInfo(key);
  if (!pop || !info) return "";
  const first = new Date(pop.month + "T12:00:00");
  const month = first.getMonth();
  const gridStart = addDays(pop.month, -first.getDay());
  const marks = info.marks ? (state.calendars[info.marks] || {}) : {};
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = addDays(gridStart, i);
    const inMonth = new Date(d + "T12:00:00").getMonth() === month;
    // A sixth row that belongs wholly to next month is left off.
    if (i === 35 && !inMonth) break;
    const edge = d === info.start || d === info.end;
    const between = d > info.start && d < info.end;
    const off = (info.min && d < info.min) || (info.max && d > info.max);
    const has = marks[d] && (marks[d].items || []).length;
    const cls = ["mini-cal-day", inMonth ? "" : "out", d === APP_TODAY ? "today" : "", edge ? "edge" : "", between ? "in" : "", has ? "has" : ""].filter(Boolean).join(" ");
    cells.push(`<button type="button" class="${cls}" ${off ? "disabled" : ""} aria-label="${esc(fmtShort(d))}${has ? ", has a workout" : ""}" aria-pressed="${edge || between ? "true" : "false"}" onclick="pickDate('${d}')">${parseInt(d.slice(8), 10)}</button>`);
  }
  return `<div class="mini-cal" role="dialog" aria-label="${esc(info.hint)}">
    <div class="mini-cal-h">
      <button type="button" class="mini-cal-nav" aria-label="Previous month" onclick="datePopMove(-1)">‹</button>
      <b>${MINI_CAL_MONTHS[month]} ${first.getFullYear()}</b>
      <button type="button" class="mini-cal-nav" aria-label="Next month" onclick="datePopMove(1)">›</button>
    </div>
    <div class="mini-cal-grid">${["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => `<span class="dow">${d}</span>`).join("")}${cells.join("")}</div>
    <div class="hint mini-cal-hint">${esc(info.hint)}</div>
  </div>`;
}
// A click on a day. In the copy dialog the clicks run on: first day, last day, then the paste day.
function pickDate(date) {
  const pop = state.datePop;
  if (!pop) return;
  const m = copyModal();
  const show = (key, at) => { state.datePop = { key, month: monthStart(at) }; loadDatePopMonth(); };
  if (pop.key === "recur-end") {
    state.recurEnd = date;
    state.datePop = null;
  } else if (pop.key === "handout-start" || pop.key === "handout-end") {
    // The first day leads on to the last; setHandoutDates keeps the pair in order and redraws.
    const first = pop.key === "handout-start";
    setHandoutDates(first ? date : null, first ? null : date);
    if (first && state.modal && state.modal.type === "handout") show("handout-end", state.modal.end);
    else state.datePop = null;
  } else if (!m) {
    state.datePop = null;
  } else if (pop.key === "copy-from") {
    m.date = date;
    if (copyIsRanged(m)) { m.sourceEnd = date; show("copy-from-end", date); }
    else state.datePop = null;
  } else if (pop.key === "copy-from-end") {
    if (date < m.date) { m.date = date; m.sourceEnd = date; }
    else { m.sourceEnd = date; show("copy-to", m.target); }
  } else if (pop.key === "copy-to") {
    m.target = date;
    if (m.range && !copyIsRanged(m)) { m.rangeEnd = date; show("copy-to-end", date); }
    else state.datePop = null;
  } else if (pop.key === "copy-to-end") {
    if (date < m.target) { m.target = date; m.rangeEnd = date; }
    else { m.rangeEnd = date; state.datePop = null; }
  }
  render();
}
function seriesSource(date) {
  const day = ensureDay(date);
  return day.recurFrom || date;
}
function clearFutureCopies(sourceDate) {
  const calendar = cal();
  const removed = [];
  Object.keys(calendar).forEach((d) => {
    const other = calendar[d];
    if (other && other.recurFrom === sourceDate && d !== sourceDate && d > APP_TODAY) {
      removed.push({ date: d, assignmentId: other.assignmentId, savedFor: other.savedFor });
      delete calendar[d];
    }
  });
  return removed;
}
function refreshFutureCopies(date, athleteId = state.athleteId) {
  const calendar = state.calendars[athleteId] || (state.calendars[athleteId] = {});
  const day = calendar[date] || (calendar[date] = blankDay(date));
  if (day.recurFrom && day.recurFrom !== date) return [];
  const sourceDate = date;
  const source = day;
  const weeks = source.recurWeeks || 0;
  if (!weeks) return [];
  const written = [];
  for (let i = 1; i <= weeks; i++) {
    const next = addDays(sourceDate, i * 7);
    if (next <= APP_TODAY) continue;
    const prev = calendar[next];
    const copy = JSON.parse(JSON.stringify(source));
    copy.date = next;
    copy.weekLabel = weekName(next);
    copy.items = source.items.map((it) => Object.assign(JSON.parse(JSON.stringify(it)), { id: uid(), selected: false }));
    copy.recurFrom = sourceDate;
    copy.recurWeeks = weeks;
    copy.recurring = weeks;
    copy.savedFor = source.savedFor || null;
    copy.savedWorkoutId = prev ? prev.savedWorkoutId : null;
    copy.assignmentId = prev ? prev.assignmentId : null;
    copy.edited = false;
    copy.editSeq = 0;
    copy.savedAt = null;
    copy.hydrated = true;
    copy.saveFails = 0;
    calendar[next] = copy;
    written.push(next);
  }
  Object.keys(calendar).forEach((d) => {
    const other = calendar[d];
    if (other && other.recurFrom === sourceDate && d !== sourceDate && d > APP_TODAY && written.indexOf(d) < 0) delete calendar[d];
  });
  return written;
}
async function unpublishDate(row) {
  if (!row) return;
  if (row.assignmentId) {
    await api("DELETE", "/api/assignments/" + row.assignmentId);
    return;
  }
  if (!row.savedFor) return;
  const person = targetById(row.savedFor);
  if (!person || person.id === "none") return;
  if (person.isCalendar && person.calendarId) {
    const existing = await api("GET", "/api/assignments?calendar_id=" + person.calendarId + "&date=" + row.date);
    for (const item of existing) await api("DELETE", "/api/assignments/" + item.id);
    return;
  }
  const user = person.self && state.auth && state.auth.user ? state.auth.user : await ensureUser(person, "student");
  const existing = await api("GET", "/api/assignments?user_id=" + user.id + "&date=" + row.date);
  for (const item of existing) await api("DELETE", "/api/assignments/" + item.id);
}
async function setRecur(date, weeks, opts = {}) {
  // The weeks the copies land on must be loaded, to reuse what is saved there.
  const firstSource = seriesSource(date);
  if (calendarNeedsLoad(state.athleteId, firstSource, addDays(firstSource, 7 * 8)) && !(await ensureCalendarRange(state.athleteId, firstSource, addDays(firstSource, 7 * 8)))) {
    toast("Could not load the weeks ahead. Try again.");
    return;
  }
  if (!opts.noSnapshot) snapshot();
  const sourceDate = seriesSource(date);
  const source = ensureDay(sourceDate);
  const removed = clearFutureCopies(sourceDate);
  weeks = Math.max(0, Math.min(8, parseInt(weeks, 10) || 0));
  state.recurMenu = null;
  if (!weeks) {
    source.recurring = 0;
    source.recurWeeks = 0;
    source.recurFrom = null;
    noteDayEdit(sourceDate);
    noteHist("Stopped recurring");
    if (!opts.quiet) toast("Future copies removed");
    render();
    for (const row of removed) {
      try { await unpublishDate(row); } catch (err) { console.error(err); }
    }
    return;
  }
  source.recurring = weeks;
  source.recurWeeks = weeks;
  source.recurFrom = sourceDate;
  const created = refreshFutureCopies(sourceDate);
  noteDayEdit(sourceDate);
  noteHist("Recurring for " + weeks + " weeks");
  if (!opts.quiet) toast(created.length ? "Repeats through " + fmtShort(created[created.length - 1]) : "No future weeks in that range");
  render();
  if (source.savedFor) {
    for (const d of created) {
      try { await publishDay(d, { quiet: true }); } catch (err) { console.error(err); }
    }
  }
  for (const row of removed) {
    if (created.indexOf(row.date) < 0) {
      try { await unpublishDate(row); } catch (err) { console.error(err); }
    }
  }
}
function colorMenu(date) {
  const colors = ["#3b82f6", "#22c55e", "#eab308", "#ef4444", "#a855f7", "#f97316", "#14b8a6", "#e5e5e5"];
  return `<div class="pop" style="right:8px;top:28px;width:160px"><div class="row">${colors.map((c) => `<button onclick="setColor('${date}','${c}')" style="width:22px;height:22px;border-radius:50%;border:0;background:${c}"></button>`).join("")}</div></div>`;
}
function setColor(date, c) { snapshot(); ensureDay(date).color = c; noteDayEdit(date); state.colorMenu = null; render(); }
function saveFocused() { saveDay(state.focusDay || APP_TODAY); }
function saveDay(date) {
  state.dayMenu = null;
  const athleteId = state.athleteId;
  const key = daySaveKey(athleteId, date);
  clearTimeout(autosaveTimers[key]);
  delete autosaveTimers[key];
  return queueDaySave(athleteId, date, { explicit: true });
}

function errorText(payload, raw) {
  const errJson = payload && typeof payload === "object" ? payload : null;
  if (!errJson) return raw || "";
  if (typeof errJson.detail === "string") return errJson.detail;
  if (Array.isArray(errJson.detail)) {
    return errJson.detail.map((d) => (d && d.msg) ? d.msg : (typeof d === "object" ? JSON.stringify(d) : String(d))).join(", ");
  }
  if (errJson.detail && typeof errJson.detail === "object") return JSON.stringify(errJson.detail);
  if (errJson.message) return errJson.message;
  return JSON.stringify(errJson);
}

async function api(method, url, body) {
  const headers = {};
  if (body) headers["Content-Type"] = "application/json";
  if (state.auth && state.auth.token) {
    headers["Authorization"] = "Bearer " + state.auth.token;
  }
  const res = await fetch(url, {
    method,
    headers: Object.keys(headers).length ? headers : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  // Read the body once. A failed res.json() already consumes the stream, and a
  // second res.text() throws "Body is disturbed or locked".
  const raw = await res.text();
  let payload = null;
  if (raw) {
    try { payload = JSON.parse(raw); } catch (_) { payload = null; }
  }
  if (res.status === 401 && !url.includes("/api/auth/login") && !url.includes("/api/auth/register")) {
    handleLogout("Your session has expired. Please log in again.");
    throw new Error("Unauthorized");
  }
  if (!res.ok) {
    const failure = new Error(errorText(payload, raw) || String(res.status));
    failure.status = res.status;
    throw failure;
  }
  return payload;
}
async function ensureUser(person, role) {
  if (person && person.serverId) return { id: person.serverId, name: person.name, email: person.email };
  if (state.serverUsers[person.id]) return state.serverUsers[person.id];
  const users = await api("GET", "/api/users");
  const email = (person.email || (person.id + "@wourkout.app")).toLowerCase();
  let found = users.find((u) => (u.email || "").toLowerCase() === email) || users.find((u) => u.name === person.name && u.role === role);
  if (!found) {
    found = await api("POST", "/api/users", {
      name: person.name,
      email,
      role,
      title: role === "coach" ? "Coach" : "Athlete"
    });
  }
  state.serverUsers[person.id] = found;
  return found;
}
async function ensureExercise(name, category) {
  // The library is already loaded; only a name it does not hold needs the server.
  const known = exerciseRecord(name);
  if (known && known.id) return known;
  const list = await api("GET", "/api/exercises?search=" + encodeURIComponent(name));
  const exact = list.find((e) => e.name.toLowerCase() === name.toLowerCase());
  if (exact) return exact;
  try {
    return await api("POST", "/api/exercises", { name, category: category || "Strength" });
  } catch (err) {
    const again = await api("GET", "/api/exercises?search=" + encodeURIComponent(name));
    const hit = again.find((e) => e.name.toLowerCase() === name.toLowerCase());
    if (hit) return hit;
    throw err;
  }
}
function taggedList(label, arr) {
  const values = arr || [];
  if (!values.some((x) => x !== "" && x != null)) return "";
  return label + ":" + values.join(",");
}
// The server adds a calendar's recurring questionnaires to a day when it becomes a workout.
// Put those on the day here too, and return the rows that answer the items that were sent.
function takeRecurringRows(day, sent, workout) {
  const saved = (workout.exercises || []).slice().sort((a, b) => (a.order_index || 0) - (b.order_index || 0));
  let extra = saved.length - sent.length;
  if (extra <= 0) return saved;
  const matched = [];
  saved.forEach((row, index) => {
    const asked = sent[matched.length];
    if (extra <= 0 || (asked && asked.exercise_id === row.exercise_id)) { matched.push(row); return; }
    extra -= 1;
    const [item] = workoutToDayItems({ exercises: [row] });
    if (!item || (day.items || []).some((it) => it.weId === row.id)) return;
    if (index === 0 || !matched.length) day.items.splice(index, 0, item);
    else day.items.push(item);
  });
  return matched;
}
function stampWorkoutExerciseIds(day, sentItems, workout, rows) {
  const saved = rows || (workout.exercises || []).slice().sort((a, b) => (a.order_index || 0) - (b.order_index || 0));
  const published = (sentItems || []).filter((it) => it.name && it.type !== "break");
  published.forEach((sent, index) => {
    const we = saved[index];
    if (!we) return;
    const live = (day.items || []).find((it) => it.id === sent.id);
    if (!live) return;
    live.weId = we.id;
    live.exerciseId = we.exercise_id;
    const video = we.video_url || (we.exercise && we.exercise.video_url);
    if (video) live.videoUrl = video;
  });
}
async function publishDay(date, opts = {}) {
  const athleteId = opts.athleteId || state.athleteId;
  const day = (state.calendars[athleteId] || {})[date];
  const person = targetById(athleteId);
  if (!person || person.id === "none") { if (!opts.quiet) toast("Create a calendar or athlete first"); return false; }
  if (!day) { if (!opts.quiet) toast("Pick a day before saving"); return false; }
  if (!(day.items || []).length && !String(day.title || "").trim()) day.title = "Rest";
  // A day that was only there for a questionnaire has its name. Once it is a workout, that is not its title.
  const asks = (day.items || []).filter((it) => it.type === "questionnaire");
  if (asks.some((it) => it.name === day.title) && (day.items || []).some((it) => ["questionnaire", "note", "break"].indexOf(it.type) < 0)) day.title = "";
  const snapItems = JSON.parse(JSON.stringify(day.items || []));
  const snapTitle = day.title || ("Workout " + fmtDay(date));
  const snapWeek = day.weekLabel || "";
  try {
    if (!opts.quiet) toast("Saving for " + person.name + "…");
    let coachId = state.auth && state.auth.user && state.auth.user.id;
    if (!coachId) {
      const coach = await ensureUser({ id: "coach", name: "wourkout Coach", email: "coach@wourkout.app" }, "coach");
      coachId = coach.id;
    }
    let targetUserId = null;
    let targetCalendarId = null;
    if (person.isCalendar && person.calendarId) {
      targetCalendarId = person.calendarId;
    } else {
      const user = person.self && state.auth && state.auth.user
        ? state.auth.user
        : await ensureUser(person, "student");
      targetUserId = user.id;
    }
    const exercises = [];
    for (const it of snapItems) {
      if (!it.name || it.type === "break") continue;
      const category = it.type === "circuit" ? "Circuit" : it.type === "questionnaire" ? "Questionnaire" : it.type === "note" ? "Notes" : "Strength";
      const ex = await ensureExercise(it.name, category);
      const sets = it.type === "note" ? 0 : (it.sets || 1);
      const reps = (it.reps || []).slice(0, sets);
      const loads = (it.loads || []).slice(0, sets);
      const rests = (it.rests || []).slice(0, sets);
      exercises.push({
        id: it.weId || null,
        exercise_id: ex.id,
        superset_group: it.type === "note" && !it.chainInstance ? "" : (it.chainInstance ? (it.letter || "") : (it.letter || "A")),
        order_index: exercises.length,
        prescription_text: scriptLine(it, { plain: true }).slice(0, 100),
        prescribed_sets: sets,
        target_reps: reps.join(",").slice(0, 50) || "1",
        target_weight: loads.join(",").slice(0, 50),
        rest_seconds: parseInt(rests.find((r) => r !== "" && r != null) || "0", 10) || 0,
        notes: itemNotes(it),
        chain_id: it.chainId || null,
        chain_instance: it.chainInstance || "",
        chain_name: it.chainName || "",
        chain_kind: it.chainKind || "",
        chain_order: it.chainOrder || 0,
        chain_coach_open: !!it.chainCoachOpen,
        chain_athlete_open: !!it.chainAthleteOpen
      });
    }
    const payload = {
      title: snapTitle,
      program_name: "wourkout " + person.name,
      calendar_date: date,
      scheduled_date: date,
      day_of_week: new Date(date + "T12:00:00").toLocaleDateString("en-US", { weekday: "long" }),
      week_number: 5,
      description: snapWeek,
      exercises
    };
    const assignQuery = targetCalendarId
      ? ("/api/assignments?calendar_id=" + targetCalendarId + "&date=" + date)
      : ("/api/assignments?user_id=" + targetUserId + "&date=" + date);
    const existing = await api("GET", assignQuery);
    let workout;
    // The calendar shows the newest row for a date, so that is the one a save has to write to.
    const current = existing.find((row) => row.id === day.assignmentId) || existing[existing.length - 1];
    if (current) {
      workout = await api("PUT", "/api/workouts/" + current.workout_id, payload);
      day.assignmentId = current.id;
    } else {
      workout = await api("POST", "/api/workouts", payload);
      const assignPayload = {
        workout_id: workout.id,
        assigned_by_coach_id: coachId,
        scheduled_date: date,
        notes: "Saved from Build"
      };
      if (targetCalendarId) assignPayload.calendar_id = targetCalendarId;
      else assignPayload.user_id = targetUserId;
      const assignment = await api("POST", "/api/assignments", assignPayload);
      day.assignmentId = assignment.id;
      if (calendarRepeats(targetCalendarId).length) workout = await api("GET", "/api/workouts/" + workout.id);
    }
    day.savedWorkoutId = workout.id;
    day.savedFor = person.id;
    day.savedAt = Date.now();
    stampWorkoutExerciseIds(day, snapItems, workout, takeRecurringRows(day, exercises, workout));
    state.athleteWorkouts[date] = workout;
    const copyWeeksReady = day.recurWeeks && !opts.skipCopies
      && (!calendarNeedsLoad(athleteId, date, addDays(date, 7 * 8)) || await ensureCalendarRange(athleteId, date, addDays(date, 7 * 8)));
    if (copyWeeksReady) {
      const copies = refreshFutureCopies(date, athleteId);
      for (const copyDate of copies) {
        try { await publishDay(copyDate, { quiet: true, athleteId, skipCopies: true }); } catch (err) { console.error(err); }
      }
    }
    if (!opts.quiet && state.auth && state.auth.token) {
      loadGymContext();
    }
    if (!opts.quiet) noteHist("Saved " + fmtDay(date) + " for " + person.name);
    if (!opts.quiet) toast("Saved for " + person.name);
    // An autosave lands while the coach may still be typing or dictating in the day.
    renderQuiet();
    return true;
  } catch (err) {
    if (!opts.quiet) toast("Save failed: " + (err.message || "error"));
    console.error(err);
    return false;
  }
}
function backToCoach() {
  state.role = (state.auth && state.auth.user && state.auth.user.role) || "coach";
  state.actingAthlete = null;
  state.view = "build";
  state.openWorkout = null;
  state.openSession = null;
  state.navMenu = null;
  if (state.auth && state.auth.user) {
    state.serverUserId = state.auth.user.id;
  }
  render();
}
async function openAsAthlete(localId) {
  let person = buildAthletes().find((a) => a.id === localId) || athlete();
  if (person && person.isCalendar && person.serverId) {
    person = ATHLETES.find((a) => a.serverId === person.serverId) || person;
  } else if (person && person.isCalendar) {
    const member = ATHLETES.find((a) => person.athleteIds.indexOf(a.serverId) >= 0) || ATHLETES[0];
    if (member) {
      person = member;
    } else if (state.auth && state.auth.user) {
      person = {
        id: "u" + state.auth.user.id,
        name: state.auth.user.name || state.auth.user.username || "Athlete",
        email: state.auth.user.email || "",
        serverId: state.auth.user.id,
        self: true
      };
    }
  }
  if (!person || person.id === "none") {
    toast("Add an athlete to preview their schedule");
    return;
  }
  dismissToast();
  state.navMenu = null;
  state.actingAthlete = person.id;
  state.athleteId = person.id;
  state.role = "athlete";
  state.view = "mine";
  state.openWorkout = null;
  state.openSession = null;
  state.athleteOpenDate = null;
  state.athleteAssignments = [];
  state.myRange = null;
  render();
  try {
    if (person.self && state.auth && state.auth.user) {
      state.serverUserId = state.auth.user.id;
    } else {
      const user = await ensureUser(person, "student");
      state.serverUserId = user.id;
    }
    await loadMySchedule();
    render();
  } catch (err) {
    toast("Could not load this athlete");
    console.error(err);
  }
}
async function openAthleteWorkout(workoutId, date) {
  if (!state.serverUserId) {
    const person = ATHLETES.find((a) => a.id === state.actingAthlete) || athlete();
    const user = await ensureUser(person, "student");
    state.serverUserId = user.id;
  }
  const cached = date && state.athleteWorkouts && state.athleteWorkouts[date];
  state.openWorkout = cached && cached.id === workoutId ? cached : null;
  state.openSession = null;
  state.sessionLoading = workoutId;
  render();
  try {
    // The session holds the whole workout as the coach last saved it, so one request does.
    const session = await api("GET", "/api/sessions/active/" + workoutId + "?user_id=" + state.serverUserId);
    if (state.sessionLoading !== workoutId) return;
    state.openWorkout = session.workout;
    state.openSession = session;
    if (date && session.workout && state.athleteWorkouts && state.athleteWorkouts[date] && state.athleteWorkouts[date].id === workoutId) {
      state.athleteWorkouts[date] = session.workout;
    }
  } finally {
    if (state.sessionLoading === workoutId) state.sessionLoading = null;
  }
  render();
}
function intensityKindFor(weId) {
  const we = ((state.openWorkout && state.openWorkout.exercises) || []).find((row) => row.id === weId);
  if (we) {
    const kind = noteValues(we, "IntensityKind")[0];
    if (kind) return kind;
  }
  let found = "";
  Object.values(state.calendars || {}).forEach((days) => {
    Object.values(days || {}).forEach((day) => {
      (day.items || []).forEach((it) => {
        if (it.weId === weId && it.intensityKind) found = it.intensityKind;
      });
    });
  });
  return found;
}
async function logAthleteSet(weId, setNumber, field, value, extra) {
  if (!state.openSession) return;
  const logs = state.openSession.set_logs || [];
  const found = logs.find((l) => l.workout_exercise_id === weId && l.set_number === setNumber) || {};
  const current = {
    weight: found.weight || 0,
    reps: found.reps || 0,
    completed: !!found.completed,
    rest_seconds: found.rest_seconds || 0,
    details: found.details || ""
  };
  let details = {};
  try { details = current.details ? JSON.parse(current.details) : {}; } catch (e) { details = {}; }
  let detailsChanged = false;
  if (field === "weight") current.weight = value;
  else if (field === "reps") current.reps = value;
  else if (field === "rest") current.rest_seconds = value;
  else if (field === "completed") current.completed = !!value;
  else if (field) {
    details[field] = value;
    detailsChanged = true;
    if (field === "intensity") {
      const kind = intensityKindFor(weId);
      if (kind) details.intensityKind = kind;
    }
  }
  if (extra && extra.fill) {
    Object.keys(extra.fill).forEach((key) => {
      const v = extra.fill[key];
      if (key === "weight") current.weight = v;
      else if (key === "reps") current.reps = v;
      else if (key === "rest") current.rest_seconds = v;
      else { details[key] = v; detailsChanged = true; }
    });
  }
  if (extra && extra.athlete) {
    details.athlete = extra.athlete;
    detailsChanged = true;
  }
  if (extra && extra.completed != null) current.completed = !!extra.completed;
  if (detailsChanged) current.details = JSON.stringify(details);
  const params = new URLSearchParams();
  params.set("workout_exercise_id", String(weId));
  params.set("set_number", String(setNumber));
  params.set("weight", String(parseFloat(current.weight) || 0));
  params.set("reps", String(parseFloat(current.reps) || 0));
  params.set("completed", current.completed ? "true" : "false");
  params.set("rest_seconds", String(parseInt(current.rest_seconds, 10) || 0));
  params.set("details", current.details || JSON.stringify(details));
  // Show the change now. This row stands in for the saved one until the server answers, and a
  // further change to the same set builds on it instead of on what was saved before.
  const session = state.openSession;
  const isThisSet = (l) => l.workout_exercise_id === weId && l.set_number === setNumber;
  const pending = Object.assign({}, found, {
    workout_exercise_id: weId,
    set_number: setNumber,
    weight: parseFloat(current.weight) || 0,
    reps: parseFloat(current.reps) || 0,
    completed: current.completed,
    rest_seconds: parseInt(current.rest_seconds, 10) || 0,
    details: params.get("details")
  });
  session.set_logs = logs.filter((l) => !isThisSet(l)).concat([pending]);
  render();
  let saved;
  try {
    saved = await api("POST", "/api/sessions/" + session.id + "/sets?" + params.toString());
  } catch (err) {
    console.error(err);
    // Go back to what the server holds, unless a later change to this set has taken our place.
    const now = session.set_logs || [];
    if (now.indexOf(pending) >= 0) {
      session.set_logs = now.filter((l) => l !== pending).concat(found.id != null ? [found] : []);
    }
    if (state.openSession === session) revertEntrySets(weId);
    toast(isOffline(err) ? "Not saved: " + OFFLINE_MESSAGE : "That set was not saved. It shows what was saved before.");
    render();
    return;
  }
  const now = session.set_logs || [];
  if (now.indexOf(pending) >= 0) session.set_logs = now.filter((l) => l !== pending).concat([saved]);
  if (field === "weight" || field === "reps" || (extra && extra.fill && Object.keys(extra.fill).length)) state.entryBestsFor = null;
  render();
}
// After a failed save: show this exercise's sets as the session holds them again.
function revertEntrySets(weId) {
  const date = state.entryDate;
  const athleteSide = state.role === "athlete";
  const who = athleteSide ? ownAthleteId() : state.entryAthlete;
  const day = athleteSide ? savedDay(date) : (state.calendars[who] || {})[date];
  if (!day) return;
  (day.items || []).forEach((it) => {
    if (it.weId === weId) delete state.logs[who + ":" + date + ":" + (it.id || ("wx" + it.weId))];
  });
  if (athleteSide) hydrateEntryLogs(date);
  else hydrateEntryLogs(date, who, day);
}
function savedDay(date) {
  const day = (state.calendars[state.actingAthlete] || {})[date];
  const fromCalendar = (row) => {
    const items = row.items || [];
    return {
      title: items.length ? (row.title || "Workout") : "Rest",
      weekLabel: row.weekLabel,
      items,
      workoutId: row.savedWorkoutId
    };
  };
  if (day && day.savedFor === state.actingAthlete && (day.savedWorkoutId || (day.items || []).length)) {
    return fromCalendar(day);
  }
  const workout = (state.athleteWorkouts || {})[date];
  if (!workout) {
    if (day && ((day.items || []).length || day.savedWorkoutId)) return fromCalendar(day);
    return null;
  }
  const items = workoutToDayItems(workout);
  return {
    title: items.length ? (workout.title || "Workout") : "Rest",
    weekLabel: weekName(date),
    workoutId: workout.id,
    items
  };
}
function athleteDayCol(date) {
  const day = savedDay(date);
  const open = state.athleteOpenDate === date ? "focus" : "";
  const items = day ? athleteScheduleHtml(date, day.items) : "";
  const isRest = !day || !(day.items || []).length;
  const openAttr = day ? ` onclick="openAthleteDay('${date}')"` : "";
  const when = date === APP_TODAY ? " is-today" : date < APP_TODAY ? " is-past" : "";
  return `<div class="day ${isRest ? "rest-day" : "read"} ${open}${when}" data-day="${date}"${openAttr}>
    <div class="day-top"><span>${fmtDay(date)}</span>${date === APP_TODAY ? `<span class="today-chip">Today</span>` : ""}</div>
    <div class="day-title ${isRest ? "placeholder" : ""}">${esc(isRest ? "Rest" : (day.title || "Workout"))}</div>
    <div>${items}</div>
  </div>`;
}
function weekRangeLabel(start) {
  const a = new Date(start + "T12:00:00");
  const b = new Date(addDays(start, 6) + "T12:00:00");
  const month = (d) => d.toLocaleDateString("en-US", { month: "short" });
  return month(a) + " " + a.getDate() + " – " + (a.getMonth() === b.getMonth() ? "" : month(b) + " ") + b.getDate();
}
// The athlete's schedule has two views. Week shows each day's exercises and moves a week at a
// time. Month shows the whole month at a glance, which days have a workout and how far along
// each one is, and moves a month at a time.
function mineMode() {
  if (state.mineMode !== "week" && state.mineMode !== "month") {
    let saved = "";
    try { saved = localStorage.getItem("wourkout_mine_mode") || ""; } catch (e) { saved = ""; }
    state.mineMode = saved === "month" ? "month" : "week";
  }
  return state.mineMode;
}
function mineMonth() {
  if (!/^\d{4}-\d{2}$/.test(state.mineMonth || "")) state.mineMonth = APP_TODAY.slice(0, 7);
  return state.mineMonth;
}
function shiftMonth(month, n) {
  const year = +month.slice(0, 4);
  const index = +month.slice(5, 7) - 1 + n;
  const y = year + Math.floor(index / 12);
  const m = ((index % 12) + 12) % 12;
  return y + "-" + String(m + 1).padStart(2, "0");
}
function setMineMode(mode) {
  const next = mode === "month" ? "month" : "week";
  if (next === "month") {
    // The month that holds most of the week being looked at.
    state.mineMonth = addDays(state.weekStart || sundayOf(APP_TODAY), 3).slice(0, 7);
  } else {
    const month = mineMonth();
    state.weekStart = APP_TODAY.slice(0, 7) === month ? sundayOf(APP_TODAY) : sundayOf(month + "-01");
  }
  state.mineMode = next;
  try { localStorage.setItem("wourkout_mine_mode", next); } catch (e) { /* ignore */ }
  render();
}
function shiftMine(n) {
  if (mineMode() === "month") {
    state.mineMonth = shiftMonth(mineMonth(), n);
    render();
    return;
  }
  shiftWeek(n);
}
function mineToday() {
  state.mineMonth = APP_TODAY.slice(0, 7);
  jumpToday();
}
// none: nothing scheduled. todo: scheduled, nothing logged. partial: some of it logged. done: all of it.
function mineDayStatus(date) {
  const rows = (state.mySchedule || []).filter((row) => row.scheduled_date === date);
  let total = 0, done = 0, started = false, exercises = 0;
  rows.forEach((row) => {
    total += row.items_total || 0;
    done += row.items_done || 0;
    exercises += row.exercise_count || 0;
    if (row.started) started = true;
  });
  const day = savedDay(date);
  const scheduled = !!(day && (day.items || []).length) || exercises > 0;
  if (!scheduled) return { state: "none", done: 0, total: 0, title: "" };
  const title = (day && day.title) || (rows[0] && rows[0].title) || "Workout";
  if (total > 0 && done >= total) return { state: "done", done, total, title };
  if (started || done > 0) return { state: "partial", done, total, title };
  return { state: "todo", done, total, title };
}
const MINE_STATUS_WORD = { done: "complete", partial: "started", todo: "not started" };
function mineMonthCell(date, month) {
  const st = mineDayStatus(date);
  const dayNum = +date.slice(8, 10);
  const cls = ["month-cell", "st-" + st.state];
  if (date.slice(0, 7) !== month) cls.push("other-month");
  if (date === APP_TODAY) cls.push("is-today");
  else if (date < APP_TODAY) cls.push("is-past");
  const mark = st.state === "done" ? "✓" : "";
  const inner = `<span class="month-num">${dayNum}</span>${st.state === "none" ? "" : `<span class="month-mark" aria-hidden="true">${mark}</span><span class="month-title">${esc(st.title)}</span>`}`;
  if (st.state === "none") return `<div class="${cls.join(" ")}" aria-label="${esc(fmtLong(date))}: rest">${inner}</div>`;
  return `<button type="button" class="${cls.join(" ")}" aria-label="${esc(fmtLong(date) + ": " + st.title + ", " + MINE_STATUS_WORD[st.state])}" onclick="openAthleteDay('${date}')">${inner}</button>`;
}
function mineMonthHtml() {
  const month = mineMonth();
  const first = month + "-01";
  const last = addDays(shiftMonth(month, 1) + "-01", -1);
  let cells = "";
  let scheduled = 0, complete = 0;
  for (let week = sundayOf(first); week <= last; week = addDays(week, 7)) {
    for (let i = 0; i < 7; i++) {
      const date = addDays(week, i);
      cells += mineMonthCell(date, month);
      if (date.slice(0, 7) !== month) continue;
      const st = mineDayStatus(date).state;
      if (st !== "none") scheduled += 1;
      if (st === "done") complete += 1;
    }
  }
  const heads = ["S", "M", "T", "W", "T", "F", "S"].map((d) => `<div class="month-dow" aria-hidden="true">${d}</div>`).join("");
  const tally = scheduled
    ? `${complete} of ${scheduled} workout${scheduled === 1 ? "" : "s"} complete`
    : "No workouts scheduled this month";
  return `<div class="month-view">
    <div class="month-tally">${tally}</div>
    <div class="month-grid">${heads}${cells}</div>
    <div class="month-legend"><span><i class="st-todo"></i>Scheduled</span><span><i class="st-partial"></i>Started</span><span><i class="st-done">✓</i>Complete</span></div>
    <p class="month-hint">Tap a day to open its workout.</p>
  </div>`;
}
function monthTitle(month) {
  return new Date(month + "-15T12:00:00").toLocaleDateString("en-US", { month: "long", year: "numeric" });
}
// Fresh progress for the loaded weeks, without refetching their workouts.
async function refreshMyProgress() {
  if (state.role !== "athlete" || refreshMyProgress.busy || !ownAthleteSession() || !state.myRange) return;
  refreshMyProgress.busy = true;
  try {
    const span = state.myRange;
    const gen = loadMySchedule.gen;
    const result = await fetchAthleteDays(span.start, span.end, false);
    if (loadMySchedule.gen !== gen) return;
    mergeAthleteDays(result, span.start, span.end, false);
    if (state.view === "mine") render();
  } catch (err) {
    console.error(err);
  } finally {
    refreshMyProgress.busy = false;
  }
}
function mineView() {
  if (mineMode() === "month") {
    const month = mineMonth();
    wantMyRange(sundayOf(month + "-01"), addDays(sundayOf(addDays(shiftMonth(month, 1) + "-01", -1)), 6));
  } else {
    wantMyRange(state.weekStart, addDays(state.weekStart, 6));
  }
  const fromList = buildAthletes().find((a) => a.id === state.actingAthlete);
  const person = fromList || { name: (state.auth.user && state.auth.user.name) || "Athlete" };
  const month = mineMode() === "month";
  let bodyHtml = "";
  let heading = "";
  if (month) {
    heading = monthTitle(mineMonth());
    bodyHtml = mineMonthHtml();
  } else {
    const start = state.weekStart;
    let cols = "";
    for (let i = 0; i < 7; i++) cols += athleteDayCol(addDays(start, i));
    heading = start === sundayOf(APP_TODAY) ? "This week" : weekRangeLabel(start);
    bodyHtml = `<div class="week">${cols}</div>`;
  }
  const unit = month ? "month" : "week";
  return `<section class="stage mine-page ${month ? "mode-month" : "mode-week"}">
    ${installBannerHtml()}
    <div class="subhead">
      <div>
        <div class="crumbs">${esc(person.name)} · your schedule</div>
        <div class="athlete-name">${esc(heading)}</div>
      </div>
      <div class="sub-actions">
        <div class="seg">
          <button aria-label="Previous ${unit}" onclick="shiftMine(-1)">‹</button>
          <button class="today-pill" onclick="mineToday()">Today</button>
          <button aria-label="Next ${unit}" onclick="shiftMine(1)">›</button>
        </div>
        <div class="seg mine-mode" role="group" aria-label="Schedule view">
          <button type="button" class="${month ? "" : "on"}" aria-pressed="${month ? "false" : "true"}" onclick="setMineMode('week')">Week</button>
          <button type="button" class="${month ? "on" : ""}" aria-pressed="${month ? "true" : "false"}" onclick="setMineMode('month')">Month</button>
        </div>
      </div>
    </div>
    <div class="cal-scroll">${bodyHtml}</div>
  </section>`;
}
async function openAthleteDay(date) {
  const day = savedDay(date);
  if (!day) return;
  dismissToast();
  state.athleteOpenDate = null;
  state.navOpen = false;
  state.entryDate = date;
  state.entryAthlete = ownAthleteId();
  state.view = "entry";
  const first = (day.items || [])[0];
  state.entryItem = first ? (first.id || ("wx" + first.weId)) : null;
  render();
  if (day.workoutId) {
    try { await openAthleteWorkout(day.workoutId, date); }
    catch (err) { console.error(err); toast(isOffline(err) ? OFFLINE_MESSAGE : "Could not load your sets. Go back and open the day again."); }
  }
  hydrateEntryLogs(date);
  render();
}
async function selectEntryDate(date) {
  state.entryDate = date;
  state.view = "entry";
  state.navOpen = false;
  state.entryAthlete = state.role === "athlete" ? ownAthleteId() : state.entryAthlete;
  if (state.role === "athlete" && !myRangeHas(date, date)) {
    state.sessionLoading = "day:" + date;
    render();
    await ensureMyRange(date, date);
    if (state.sessionLoading === "day:" + date) state.sessionLoading = null;
    if (state.entryDate !== date) return;
  }
  const day = state.role === "athlete" ? savedDay(date) : null;
  const first = day && day.items && day.items[0];
  state.entryItem = first ? (first.id || ("wx" + first.weId)) : null;
  render();
  if (state.role !== "athlete") return;
  if (day && day.workoutId) {
    try { await openAthleteWorkout(day.workoutId, date); }
    catch (err) { console.error(err); toast(isOffline(err) ? OFFLINE_MESSAGE : "Could not load your sets. Pick the day again."); }
  } else {
    state.openWorkout = null;
    state.openSession = null;
  }
  hydrateEntryLogs(date);
  render();
}
function setLogTouched(log) {
  if (!log || log.id == null) return false;
  if (log.completed) return true;
  return (parseFloat(log.weight) || 0) !== 0 || (parseFloat(log.reps) || 0) !== 0;
}
// What a session says about one item on a day: each set's values and whether it is done.
function sessionItemLog(it, session) {
  if (it.type === "note") return { cells: {}, hydrated: true };
  const logs = (session && session.set_logs) || [];
  const cells = {};
  const sets = it.sets || 1;
  for (let i = 0; i < sets; i++) {
    const log = logs.find((row) => row.workout_exercise_id === it.weId && row.set_number === i + 1) || {};
    const details = logDetails(log);
    const athleteValues = details.athlete || {};
    const primary = primaryEntryField(it);
    if (primary !== "r" && athleteValues[primary] == null && athleteValues.r != null) athleteValues[primary] = athleteValues.r;
    cells[i] = {
      entered: athleteValues,
      done: cellDone(it, athleteValues, log.completed)
    };
  }
  const circuitLog = logs.find((row) => row.workout_exercise_id === it.weId && row.set_number === 1) || {};
  const circuitEntered = (logDetails(circuitLog).athlete) || {};
  return {
    cells,
    hydrated: true,
    entered: it.type === "circuit" || it.type === "questionnaire" ? circuitEntered : {},
    done: it.type === "circuit"
      ? setIsComplete(it, circuitEntered)
      : (isTextOnlyItem(it) || it.type === "questionnaire" ? !!circuitLog.completed : false)
  };
}
function hydrateEntryLogs(date, aid, day) {
  if (!state.openSession) return;
  const useDay = day || (state.role === "athlete" ? savedDay(date) : null);
  if (!useDay) return;
  const who = aid || ownAthleteId();
  (useDay.items || []).forEach((it) => {
    const id = it.id || ("wx" + it.weId);
    const key = who + ":" + date + ":" + id;
    if (state.logs[key] && state.logs[key].hydrated) return;
    state.logs[key] = sessionItemLog(it, state.openSession);
  });
}
function athleteOpenPanel() {
  if (!state.athleteOpenDate) return "";
  const day = savedDay(state.athleteOpenDate);
  if (!day) return "";
  const loggedItems = (day.items || []).map((it, i) => Object.assign({}, it, { id: it.id || ("wx" + (it.weId || i)) }));
  const body = loggedItems.length
    ? entryListHtml(ownAthleteId(), state.athleteOpenDate, loggedItems, "athlete")
    : "";
  return `<div class="editor log-editor" onclick="event.stopPropagation()">
    <div class="editor-h">
      <span class="name">${esc(day.title || "Workout")}</span>
      <span class="grow"></span>
      <button class="iconbtn" onclick="state.athleteOpenDate=null;state.openWorkout=null;render()">✕</button>
    </div>
    <div class="hint" style="margin:4px 0 8px">${fmtLong(state.athleteOpenDate)}</div>
    ${body || "<p>No exercises on this day.</p>"}
    ${ownAthleteSession() && day.workoutId ? noteForm(day.workoutId) : ""}
  </div>`;
}
// The note to the coach is a thread: what the athlete sent, the coach's replies, and a box to write more.
function noteForm(workoutId) {
  wantMyNotes();
  const item = myThreadForWorkout(workoutId);
  const sent = (state.notesByWorkout && state.notesByWorkout[workoutId]) || "";
  let thread = "";
  if (item) thread = `<div class="nt-thread">${messagesHtml(item.messages)}</div>`;
  else if (sent) thread = `<div class="nt-thread"><div class="nt-msg mine"><div class="nt-msg-h"><b>You</b></div><div class="nt-msg-b">${esc(sent)}</div></div></div>`;
  return `<form class="note-box ui-form" onsubmit="sendAthleteNote(event, ${workoutId}); return false;">
    ${thread ? `<div class="ui-label">Messages with your coach</div>${thread}` : ""}
    <label class="ui-field"><span class="ui-label">${thread ? "Write back" : "Note to your coach"}</span>
    <textarea class="textarea" id="athlete-note" data-focus="athlete-note" data-keep data-draft placeholder="${thread ? "Write a message" : "How did this workout feel?"}"></textarea></label>
    <div class="ui-inline" style="justify-content:space-between"><p class="ui-hint">Your coach is told when you send this, and can reply here.</p><button class="btn btn-primary" type="submit">Send</button></div>
  </form>`;
}
function weTracksTime(we) {
  return noteValues(we, "Flags").indexOf("trackTime") >= 0;
}
function weTracksDistance(we) {
  return !weTracksTime(we) && noteValues(we, "Flags").indexOf("trackDistance") >= 0;
}
function weDoseLabel(we) {
  if (weTracksTime(we)) return "Time (s)";
  if (weTracksDistance(we)) return "Distance (" + distanceAbbr(entryDistanceUnit()) + ")";
  return "Reps";
}
function noteValues(we, label) {
  const line = String(we.notes || "").split("\n").find((row) => row.indexOf(label + ":") === 0) || "";
  return line ? line.slice(label.length + 1).split(",") : [];
}
function logDetails(log) {
  if (!log || !log.details) return {};
  try { return JSON.parse(log.details) || {}; } catch (e) { return {}; }
}
function athleteExercise(we) {
  const parsed = parseNotes(we.notes, we.rest_seconds);
  const cat = String((we.exercise && we.exercise.category) || "");
  if (dayItemType(cat, parsed) === "note") {
    const text = parsed.plainLines.join("\n") || ((we.exercise && we.exercise.default_notes) || "");
    return `<div style="margin:12px 0"><strong>${esc((we.exercise && we.exercise.name) || "Note")}</strong><div class="preview-copy">${esc(text)}</div></div>`;
  }
  const sets = we.prescribed_sets || 1;
  const reps = String(we.target_reps || "").split(",");
  const loads = String(we.target_weight || "").split(",");
  const rests = noteValues(we, "Rests");
  const kind = noteValues(we, "IntensityKind")[0] || "";
  const extras = [
    ["restRep", "Rest/Rep (s)", "RestReps"],
    ["distance", "Distance (" + distanceAbbr(entryDistanceUnit()) + ")", "Distances"],
    ["intensity", intensityLabel(kind), "Intensities"],
    ["tempo", "Tempo", "Tempos"],
    ["velocity", "Velocity", "Velocities"],
    ["power", "Power", "Powers"],
    ["pct", "%1RM", "Pcts"]
  ].map(([key, label, noteKey]) => {
    const values = noteValues(we, noteKey);
    return values.some((v) => String(v || "").trim() !== "") ? { key, label, values } : null;
  }).filter(Boolean);
  const rows = Array.from({ length: sets }, (_, i) => {
    const n = i + 1;
    const log = ((state.openSession && state.openSession.set_logs) || []).find((l) => l.workout_exercise_id === we.id && l.set_number === n) || {};
    const details = logDetails(log);
    const touched = setLogTouched(log);
    const shownWeight = touched ? (log.weight ?? "") : (loads[i] || loads[0] || "");
    const shownReps = touched ? (log.reps ?? "") : (reps[i] || reps[0] || "");
    const rest = log.rest_seconds != null && log.rest_seconds !== "" ? log.rest_seconds : (rests[i] || rests[0] || (we.rest_seconds ? String(we.rest_seconds) : ""));
    const extraCells = extras.map((field) => {
      const prescribed = field.values[i] || field.values[0] || "";
      const value = details[field.key] != null && details[field.key] !== "" ? details[field.key] : prescribed;
      return `<td><input aria-label="${esc(field.label)} set ${n}" value="${esc(value)}" onchange="logAthleteSet(${we.id}, ${n}, '${field.key}', this.value)"></td>`;
    }).join("");
    return `<tr><td>${n}</td>
      <td><input aria-label="Weight set ${n}" value="${esc(shownWeight)}" onchange="logAthleteSet(${we.id}, ${n}, 'weight', this.value)"></td>
      <td><input aria-label="${esc(weDoseLabel(we))} set ${n}" value="${esc(shownReps)}" onchange="logAthleteSet(${we.id}, ${n}, 'reps', this.value)"></td>
      <td><input aria-label="Rest set ${n}" value="${esc(rest)}" onchange="logAthleteSet(${we.id}, ${n}, 'rest', this.value)"></td>
      ${extraCells}
      <td><input aria-label="Done set ${n}" type="checkbox" ${log.completed ? "checked" : ""} onchange="logAthleteSet(${we.id}, ${n}, 'completed', this.checked)"></td></tr>`;
  }).join("");
  const skip = {
    Rests: 1, RestReps: 1, Distances: 1, Intensities: 1, IntensityKind: 1,
    Tempos: 1, Velocities: 1, Powers: 1, Pcts: 1, Props: 1, Flags: 1, Seeded: 1, Additional: 1, SetsMin: 1
  };
  const note = String(we.notes || "").split("\n").filter((line) => !skip[line.split(":")[0]]).join(" · ");
  const heads = extras.map((field) => `<th>${esc(field.label)}</th>`).join("");
  return `<div style="margin:12px 0">
    <strong>${esc(we.superset_group || "")} ${esc((we.exercise && we.exercise.name) || "Exercise")}</strong>
    <div class="hint">${esc(we.prescription_text || "")}${note ? " · " + esc(note) : ""}</div>
    <table class="sets"><tr><th>Set</th><th>${esc(unitTitle(entryUnit()))}</th><th>${esc(weDoseLabel(we))}</th><th>Rest (s)</th>${heads}<th>Done</th></tr>${rows}</table>
  </div>`;
}
function shareDay(date) { state.dayMenu = null; state.modal = { type: "share", date }; render(); }
function clearTitle(date) { snapshot(); ensureDay(date).title = ""; noteDayEdit(date); state.dayMenu = null; render(); }
function resetOrder(date) {
  snapshot();
  const day = ensureDay(date);
  sortByResetOrder(day.items);
  state.dayMenu = null;
  refreshFutureCopies(date);
  noteDayEdit(date);
  toast("Order grouped by letter");
  render();
}
function clearItems(date) {
  state.dayMenu = null;
  state.modal = { type: "clear", date };
  render();
}
function clearRowSelection(date) {
  const days = date ? [date] : Object.keys(state.calendars[state.athleteId] || {});
  days.forEach((day) => {
    (ensureDay(day).items || []).forEach((it) => { it.selected = false; });
  });
}
function clearOtherDaySelections(date) {
  Object.keys(state.calendars[state.athleteId] || {}).forEach((day) => {
    if (day === date) return;
    (state.calendars[state.athleteId][day].items || []).forEach((it) => { it.selected = false; });
  });
}
// Ctrl+click (Cmd+click on a Mac) adds an exercise to the day's selection, or takes it out,
// without opening it. The tick box on the row does the same.
function isMultiPick(ev) {
  return !!ev && (ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey;
}
function multiPick(date, id) {
  const it = findItem(date, id);
  if (!it) return;
  // An exercise open in the editor is saved and closed first; it stays part of the selection.
  if (state.editor && !closeEditor()) return;
  state.chainBox = null;
  state.searchDay = state.swap = null;
  state.focusDay = date;
  toggleItem(date, id, !it.selected);
}
// On a Mac, Ctrl+click is the secondary click: the browser sends a context menu event and no
// click. A real right click (no Ctrl held) keeps the browser's menu.
function ctrlPick(ev, date, id) {
  if (!ev || !ev.ctrlKey) return;
  ev.preventDefault();
  ev.stopPropagation();
  multiPick(date, id);
}
function selectExercise(date, id, ev, opts) {
  if (ev) ev.stopPropagation();
  if (isMultiPick(ev)) { multiPick(date, id); return; }
  clearOtherDaySelections(date);
  state.chainBox = null;
  state.pick = { level: "exercise", date };
  state.focusDay = date;
  ensureDay(date).items.forEach((it) => { if (it.id !== id) it.selected = false; });
  const it = findItem(date, id);
  if (it) it.selected = true;
  if (!opts || !opts.silent) render();
}
// Ctrl+click on a chain adds every exercise in it to the day's selection, or takes them all out
// when they are all in already. The chain's own box stays shut.
function multiPickChain(date, instance) {
  const members = ensureDay(date).items.filter((it) => it.chainInstance === instance);
  if (!members.length) return;
  if (state.editor && !closeEditor()) return;
  const on = !members.every((it) => it.selected);
  state.chainBox = null;
  state.searchDay = state.swap = null;
  state.focusDay = date;
  clearOtherDaySelections(date);
  state.pick = { level: "exercise", date };
  members.forEach((it) => { it.selected = on; });
  render();
}
function ctrlPickChain(ev, date, instance) {
  if (!ev || !ev.ctrlKey) return;
  ev.preventDefault();
  ev.stopPropagation();
  multiPickChain(date, instance);
}
function selectChain(date, instance, ev) {
  if (ev) ev.stopPropagation();
  if (isMultiPick(ev)) { multiPickChain(date, instance); return; }
  if (state.editor && !closeEditor()) return;
  const same = state.chainBox && state.chainBox.date === date && state.chainBox.instance === instance;
  clearRowSelection();
  state.pick = { level: "chain", date, instance };
  // Selected like a clicked exercise, so the day offers its letter, copy, move and delete.
  ensureDay(date).items.forEach((it) => { if (it.chainInstance === instance) it.selected = true; });
  state.focusDay = date;
  state.searchDay = state.swap = state.dayMenu = state.recurMenu = state.colorMenu = null;
  state.chainBox = same ? null : { date, instance };
  render();
}
function selectDay(date, ev) {
  if (ev) ev.stopPropagation();
  clearRowSelection();
  state.chainBox = null;
  state.pick = { level: "day", date };
  state.focusDay = date;
  render();
}
// Bulk edit: one form whose filled boxes are written onto every selected exercise at once.
// Notes, rests, questionnaires, circuits and text-only blocks have no sets to fill and are left alone.
const BULK_FIELDS = [
  ["reps", "Reps"], ["time", "Time (s)"], ["distance", "Distance"], ["load", "Load"], ["rest", "Rest (s)"],
  ["restRep", "Rest/rep (s)"], ["intensity", "Intensity"], ["tempo", "Tempo"], ["velocity", "Velocity"],
  ["power", "Peak power"], ["pct", "%PR"]
];
function bulkEditable(items) {
  return (items || []).filter((it) => (it.type || "lift") === "lift" && !isTextOnlyItem(it));
}
function openBulkEdit(date, ev) {
  if (ev) ev.stopPropagation();
  if (state.editor && !closeEditor()) return;
  const picked = bulkEditable(selectedItems(date));
  if (picked.length < 2) { toast("Select two or more exercises first"); return; }
  state.chainBox = null;
  state.selLetterMenu = null;
  state.modal = { type: "bulk", date, values: {} };
  render();
}
function bulkEditHtml(m) {
  const all = selectedItems(m.date);
  const picked = bulkEditable(all);
  const skipped = all.length - picked.length;
  const v = m.values || {};
  const box = (key, label, extra) => `<label class="edit-field"><span>${esc(label)}</span><input class="field" id="bulk-${key}" autocomplete="off" value="${esc(v[key] || "")}" placeholder="No change" oninput="state.modal.values['${key}']=this.value" ${extra || ""}></label>`;
  const kinds = [["", "No change"], ["rpe", "RPE"], ["rir", "RIR"], ["pct1rm", "% of 1-rep max"]]
    .map(([code, label]) => `<option value="${code}" ${(v.intensityKind || "") === code ? "selected" : ""}>${label}</option>`).join("");
  return `<div class="modal-back"><div class="modal ns-modal bulk-modal" role="dialog" aria-label="Edit selected exercises" onclick="event.stopPropagation()">
    <h3>Edit ${picked.length} exercises</h3>
    <div class="modal-body">
      <p class="ns-hint">Fill in only what should change. One value goes on every set; commas give each set its own, like 8, 6, 4.${skipped ? ` ${skipped} selected item${skipped === 1 ? " has" : "s have"} no sets and will be left as ${skipped === 1 ? "it is" : "they are"}.` : ""}</p>
      <div class="edit-fields grid">
        ${box("sets", "Sets (1–10, or a range like 3-5)", 'maxlength="7"')}
        ${BULK_FIELDS.slice(0, 7).map(([key, label]) => box(key, label)).join("")}
        <label class="edit-field"><span>Intensity is</span><select class="field" id="bulk-intensityKind" onchange="state.modal.values.intensityKind=this.value">${kinds}</select></label>
        ${BULK_FIELDS.slice(7).map(([key, label]) => box(key, label)).join("")}
      </div>
    </div>
    <button class="full primary" type="button" onclick="applyBulkEdit()">Apply to ${picked.length} exercises</button>
    <button class="full" type="button" onclick="state.modal=null;render()">Cancel</button>
  </div></div>`;
}
// "8" fills every set; "8, 6, 4" gives each set its own and repeats the last one after that.
function bulkSetValues(key, text, sets) {
  const parts = String(text).split(",").map((part) => {
    const value = part.trim();
    return key === "time" || key === "rest" || key === "restRep" ? value.replace(/s$/i, "") : value;
  });
  return Array.from({ length: sets }, (_, i) => parts[Math.min(i, parts.length - 1)]);
}
// Write a set count and per-set values onto one exercise. `sets` is what readSets gave, or null to
// keep the count; `values` is [key, text] pairs, each text read the way bulkSetValues reads it.
function writeDose(it, sets, values, kind) {
  it._set1Session = null;
  if (sets) { resizeSets(it, sets.sets); it.setsMin = sets.setsMin; }
  const count = it.sets || 1;
  if (!it.props) it.props = [];
  values.forEach(([key, text]) => {
    it[SET_ARRAY[key]] = bulkSetValues(key, text, count);
    if (key === "reps") it.trackReps = true;
    else if (key === "time") it.trackTime = true;
    else if (key === "distance") it.trackDistance = true;
    else if (it.props.indexOf(key) < 0) it.props.push(key);
  });
  if (kind) {
    it.intensityKind = kind;
    if (it.props.indexOf("intensity") < 0) it.props.push("intensity");
  } else if (it.props.indexOf("intensity") >= 0 && !it.intensityKind) it.intensityKind = "rpe";
}
function applyBulkEdit() {
  const m = state.modal;
  if (!m || m.type !== "bulk") return;
  const date = m.date;
  const values = m.values || {};
  const typed = (key) => String(values[key] == null ? "" : values[key]).trim();
  const picked = bulkEditable(selectedItems(date));
  const sets = typed("sets") ? readSets(typed("sets")) : null;
  if (typed("sets") && !sets) { toast("Sets is a number from 1 to 10, or a range like 3-5"); return; }
  const kind = intensityKindCode(values.intensityKind);
  const changes = BULK_FIELDS.filter(([key]) => typed(key));
  if (!picked.length || (!sets && !kind && !changes.length)) { toast("Nothing to change"); return; }
  snapshot();
  picked.forEach((it) => writeDose(it, sets, changes.map(([key]) => [key, typed(key)]), kind));
  refreshFutureCopies(date);
  noteDayEdit(date);
  noteHist("Edited " + picked.length + " exercises together");
  state.modal = null;
  toast("Changed " + picked.length + " exercises");
  render();
}
// ---- Quick add ---------------------------------------------------------------------------
// A coach says or types what goes on a day ("back squat, 5 sets of 5 at 100"). The server asks
// the AI to read it against the gym's library, the coach sees what was understood, and only
// then is anything put on the day. The browser's own speech recognition does the listening.
const QUICK_FIELDS = ["reps", "load", "rest", "time", "distance", "intensity", "tempo"];
function quickAddOn() {
  return !!(state.gymContext && state.gymContext.quick_add_enabled) && state.role !== "athlete";
}
function speechMaker() {
  return (typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition)) || null;
}
let quickEar = null;
function openQuickAdd(date, ev) {
  if (ev) ev.stopPropagation();
  if (!quickAddOn()) return;
  if (state.editor && !closeEditor()) return;
  state.searchDay = state.dayMenu = null;
  state.focusDay = date;
  state.modal = { type: "quick", date, scope: "week", from: "", to: "", text: "", title: "", applyTitle: false, items: null, changes: null, refs: {}, question: "", busy: false, listening: false, used: null, cap: null };
  if (!state.chains) loadChains();
  state.pendingFocus = "quick-text";
  render();
}
// What was understood goes with the words it came from.
function forgetQuickPlan(m) {
  m.items = null;
  m.changes = null;
  m.title = "";
  m.question = "";
}
function typeQuickText(text) {
  const m = state.modal;
  if (!m || m.type !== "quick") return;
  m.text = text;
  if (m.items) { forgetQuickPlan(m); render(); }
}
function stopQuickListening() {
  const ear = quickEar;
  quickEar = null;
  if (ear) { try { ear.stop(); } catch (err) { /* already stopped */ } }
  if (state.modal && state.modal.type === "quick") state.modal.listening = false;
}
function closeQuickAdd() {
  stopQuickListening();
  state.modal = null;
  render();
}
// What has been heard goes after what is already in the box, so speech and typing mix.
function toggleQuickListening() {
  const m = state.modal;
  if (!m || m.type !== "quick" || m.busy) return;
  if (m.listening) { stopQuickListening(); render(); return; }
  const Maker = speechMaker();
  if (!Maker) { toast("This browser cannot listen. Type it, or use your keyboard's microphone."); return; }
  const ear = new Maker();
  const before = (m.text || "").trim();
  let heard = "";
  ear.lang = (typeof navigator !== "undefined" && navigator.language) || "en-US";
  ear.continuous = true;
  ear.interimResults = true;
  const show = (text) => {
    m.text = [before, text.trim()].filter(Boolean).join(" ");
    forgetQuickPlan(m);
    const box = document.getElementById("quick-text");
    if (box) box.value = m.text;
  };
  ear.onresult = (event) => {
    if (quickEar !== ear || state.modal !== m) { try { ear.stop(); } catch (err) { /* gone */ } return; }
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const piece = event.results[i][0].transcript;
      if (event.results[i].isFinal) heard += piece + " ";
      else interim += piece;
    }
    show(heard + interim);
  };
  ear.onerror = (event) => {
    const why = event && event.error;
    if (why === "not-allowed" || why === "service-not-allowed") toast("Allow the microphone for this site, then try again.");
    else if (why === "audio-capture") toast("No microphone was found.");
    else if (why && why !== "no-speech" && why !== "aborted") toast("Could not listen. Type it instead.");
  };
  ear.onend = () => {
    if (quickEar === ear) quickEar = null;
    if (state.modal === m) { m.listening = false; show(heard); render(); }
  };
  try {
    ear.start();
  } catch (err) {
    toast("Could not start listening. Type it instead.");
    return;
  }
  quickEar = ear;
  m.listening = true;
  render();
}
// ---- Quick add: changing what is already on the calendar ----
// The dates the coach chose (the open day's week, unless they pick more) go with what was said, each exercise with a short ref. The server
// answers with changes that point back at those refs and dates; they are listed in plain words,
// and applied together as one step to undo.
const QUICK_MAX_DAYS = 182;
// The dates a plan may change, and what is wrong with them if they cannot be used.
function quickSpan(m) {
  const week = sundayOf(m.date);
  let span = { start: week, end: addDays(week, m.scope === "two" ? 13 : 6) };
  if (m.scope === "custom") span = { start: m.from, end: m.to };
  else if (String(m.scope).indexOf("phase:") === 0) {
    const phase = phasesFor().find((p) => "phase:" + p.id === m.scope);
    if (phase) span = { start: phase.start_date, end: phase.end_date };
    else span.problem = "That phase is no longer on this calendar.";
  }
  if (!span.start || !span.end) span.problem = "Choose both dates.";
  else if (span.start > span.end) span.problem = "The first date is after the last one.";
  else if (daysBetween(span.start, span.end) >= QUICK_MAX_DAYS) span.problem = "That is more than 26 weeks. Choose custom dates for part of it.";
  return span;
}
function setQuickScope(key, value) {
  const m = state.modal;
  if (!m || m.type !== "quick" || m.busy) return;
  // Custom dates start from what was selected.
  if (key === "scope" && value === "custom") {
    const span = quickSpan(m);
    m.from = span.start;
    m.to = span.end;
  }
  m[key] = value;
  // What was understood came from the other dates.
  forgetQuickPlan(m);
  render();
}
// The phase the coach is in comes first, then the ones ahead, soonest first, then past ones, latest first.
function quickPhases() {
  const when = (p) => (p.end_date < APP_TODAY ? 2 : p.start_date > APP_TODAY ? 1 : 0);
  return phasesFor().slice().sort((a, b) => when(a) - when(b)
    || (when(a) === 1 ? 1 : -1) * (a.start_date < b.start_date ? -1 : a.start_date > b.start_date ? 1 : 0));
}
function quickScopeHtml(m) {
  const span = quickSpan(m);
  const off = m.busy ? "disabled" : "";
  const option = (value, label) => `<option value="${esc(value)}" ${m.scope === value ? "selected" : ""}>${esc(label)}</option>`;
  const phases = quickPhases();
  return `<div class="quick-scope">
    <label>Dates to work in
      <select class="field" ${off} onchange="setQuickScope('scope', this.value)">
        ${option("week", "This day's week")}${option("two", "This day's week and the next")}
        ${phases.map((p) => option("phase:" + p.id, "Phase: " + (p.name || "Unnamed"))).join("")}
        ${option("custom", "Custom dates")}
      </select></label>
    ${m.scope === "custom" ? `<label>From <input class="field" type="date" ${off} value="${esc(m.from || "")}" onchange="setQuickScope('from', this.value)"></label>
    <label>To <input class="field" type="date" ${off} value="${esc(m.to || "")}" onchange="setQuickScope('to', this.value)"></label>` : ""}
    <small${span.problem ? ` class="quick-miss" role="alert"` : ""}>${span.problem ? esc(span.problem) : esc(fmtDayShort(span.start) + " to " + fmtDayShort(span.end)) + ". Only workouts on these dates are sent and can be changed."}</small>
  </div>`;
}
// Sets, reps and load as the day shows them. The exercise's note stays out: it can be personal.
function quickItemDose(it) {
  if ((it.type || "lift") !== "lift" || isTextOnlyItem(it)) return "";
  const kind = (it.props || []).indexOf("intensity") >= 0 && (it.intensities || []).some((v) => v !== "" && v != null)
    ? " · " + ({ rpe: "RPE", rir: "RIR", pct1rm: "% of max" }[it.intensityKind] || "intensity") + " " + it.intensities.slice(0, it.sets || 1).map((v) => v || "-").join("/")
    : "";
  return (scriptLine(Object.assign({}, it, { note: "" }), { plain: true }) + kind).slice(0, 200);
}
function quickCalendar(m) {
  const date = m.date;
  const span = quickSpan(m);
  const refs = {};
  const days = [];
  let n = 0;
  let c = 0;
  for (let d = span.start; d <= span.end; d = addDays(d, 1)) {
    const day = cal()[d];
    const items = ((day && day.items) || []).filter((it) => it.name && it.type !== "break").slice(0, 60);
    if (!items.length) continue;
    // A chain has a ref of its own, so it can be named, moved, changed or removed as one thing.
    const chainRefs = {};
    const chains = [];
    items.forEach((it) => {
      if (!it.chainInstance || chainRefs[it.chainInstance]) return;
      c += 1;
      chainRefs[it.chainInstance] = "c" + c;
      refs["c" + c] = { date: d, chain: it.chainInstance };
      chains.push({ ref: "c" + c, letter: chainBlockLetter(day, it.chainInstance), name: String(it.chainName || "Chain").slice(0, 255), kind: String(it.chainKind || "").slice(0, 40) });
    });
    days.push({
      date: d, title: String(day.title || "").slice(0, 255), chains,
      items: items.map((it) => {
        n += 1;
        refs["i" + n] = { date: d, id: it.id };
        return { chain: chainRefs[it.chainInstance] || "", ref: "i" + n, letter: it.letter || "", name: String(it.name).slice(0, 255), kind: it.type || "lift", dose: quickItemDose(it) };
      })
    });
  }
  const phases = phasesFor().filter((p) => p.start_date <= span.end && p.end_date >= span.start).slice(0, 60).map((p) => ({ name: String(p.name || "").slice(0, 255), start: p.start_date, end: p.end_date }));
  return { refs, body: { date, today: APP_TODAY, start: span.start, end: span.end, days, phases } };
}
function quickRefItem(m, change) {
  const at = (m.refs || {})[change.ref];
  const day = at && cal()[at.date];
  return (day && (day.items || []).find((it) => (at.chain ? it.chainInstance === at.chain : it.id === at.id))) || null;
}
// Whether a change is about a chain as a whole, not one exercise in it.
function quickWholeChain(m, change) {
  return !!((m.refs || {})[change.ref] || {}).chain;
}
// The rows a change touches: every one in the chain when it names the chain, or when it moves one of its exercises.
function quickRows(m, change, date, it) {
  return quickWholeChain(m, change) || change.op === "move_item" ? quickBlock(date, it) : (it ? [it] : []);
}
// What moves with an exercise: a chain moves as one block.
function quickBlock(date, it) {
  if (!it || !it.chainInstance) return it ? [it] : [];
  return ((cal()[date] || {}).items || []).filter((row) => row.chainInstance === it.chainInstance);
}
function quickRepeatWeeks(change) {
  if (!change.until) return change.weeks || 0;
  return Math.max(0, Math.floor(daysBetween(seriesSource(change.date), change.until) / 7));
}
function quickLetterShift(items, change) {
  const from = LETTERS.indexOf(change.letter);
  const used = LETTERS.filter((L, i) => i >= from && (items || []).some((it) => it.letter === L));
  return used.map((L) => [L, LETTERS[LETTERS.indexOf(L) + change.by] || ""]);
}
// One change in words: what it does, anything to know first, and why it cannot be done if it cannot.
function quickChangeInfo(m, change, index) {
  const day = cal()[change.date] || { items: [] };
  const items = day.items || [];
  const on = (date) => (date === m.date ? "" : " on " + fmtDayShort(date));
  // An earlier change may put a workout on this day, so an empty one now is not a dead end.
  const coming = (m.changes || []).some((row, i) => i < index && row.on && row.to === change.date);
  const held = (date) => ((cal()[date] || {}).items || []).length;
  const it = change.ref ? quickRefItem(m, change) : null;
  const whole = quickWholeChain(m, change);
  const block = quickRows(m, change, change.date, it);
  const what = it ? (it.chainInstance && (whole || change.op === "move_item") ? "the chain “" + (it.chainName || "Chain") + "”" : it.name) : "";
  const out = { text: "", warn: [], problem: "" };
  if (change.ref && !it) { out.text = "An exercise"; out.problem = "It is no longer on that day."; return out; }
  if (change.op === "shift_blocks") {
    const moves = quickLetterShift(items, change);
    out.text = moves.length ? "Move blocks" + on(change.date) + ": " + moves.map(([a, b]) => a + " → " + (b || "?")).join(", ") : "Move blocks from " + change.letter + on(change.date);
    if (!moves.length && !coming) out.problem = "There is no block " + change.letter + " or later on that day.";
    else if (moves.some(([, b]) => !b)) out.problem = "Blocks only run from A to J.";
    else if (moves.some(([, b]) => LETTERS.indexOf(b) < LETTERS.indexOf(change.letter) && items.some((row) => row.letter === b))) out.warn.push("They join the block already there.");
  } else if (change.op === "move_day" || change.op === "copy_day") {
    const name = day.title && day.title !== "Rest" ? "“" + day.title + "”" : "the workout";
    out.text = (change.op === "move_day" ? "Move " : "Copy ") + name + " from " + fmtDayShort(change.date) + " to " + fmtDayShort(change.to);
    if (!items.length && !coming) out.problem = "That day has no workout.";
    if (held(change.to)) out.warn.push(fmtDayShort(change.to) + " already has a workout. This goes below it.");
    if (change.op === "move_day" && day.recurWeeks) out.warn.push("Only this day moves. Its weekly copies stay where they are.");
  } else if (change.op === "repeat_day") {
    const asked = quickRepeatWeeks(change);
    const weeks = Math.min(RECUR_MAX_WEEKS, asked);
    const source = seriesSource(change.date);
    const weekday = new Date(change.date + "T12:00:00").toLocaleDateString("en-US", { weekday: "long" });
    out.text = "Repeat " + fmtDayShort(change.date) + " every " + weekday + " for " + weeks + " week" + (weeks === 1 ? "" : "s") + (weeks ? ", through " + fmtDayShort(addDays(source, weeks * 7)) : "");
    if (!items.length && !coming) out.problem = "That day has no workout.";
    else if (!weeks) out.problem = "There is no later " + weekday + " before " + fmtDayShort(change.until) + ".";
    if (asked > weeks) out.warn.push("A workout repeats for " + RECUR_MAX_WEEKS + " weeks at most, so this stops before the end you asked for.");
    const lost = [];
    for (let i = 1; i <= weeks; i++) {
      const d = addDays(source, i * 7);
      if (d > APP_TODAY && held(d) && cal()[d].recurFrom !== source) lost.push(fmtDayShort(d));
    }
    if (lost.length) out.warn.push("This replaces the workout" + (lost.length === 1 ? "" : "s") + " already on " + lost.join(", ") + ".");
  } else if (change.op === "rename_day") {
    out.text = "Name the workout" + (on(change.date) || " on " + fmtDayShort(change.date)) + " “" + change.title + "”";
  } else if (change.op === "edit_item" && whole) {
    const dose = quickDoseText(change);
    const lifts = bulkEditable(block);
    out.text = "Change every exercise in " + what + on(change.date) + (dose ? ": " + dose : "");
    if (!dose) out.problem = "A note goes on one exercise. Say which exercise in the chain it is for.";
    else if (!lifts.length) out.problem = "Nothing in it has sets to change.";
    else {
      if (lifts.length < block.length) out.warn.push((block.length - lifts.length) + " of its " + block.length + " items have no sets and stay as they are.");
      if (change.note || change.clear_note) out.warn.push("Only the sets change. For a note, say which exercise in the chain it is for.");
    }
  } else if (change.op === "edit_item") {
    const lift = (it.type || "lift") === "lift" && !isTextOnlyItem(it);
    const dose = quickDoseText(change);
    const bits = [];
    if (dose && lift) bits.push(dose);
    if (change.note) bits.push("note “" + change.note + "”" + (String(it.note || "").trim() ? ", in place of “" + String(it.note).trim().slice(0, 120) + "”" : ""));
    if (change.clear_note) bits.push("remove its note");
    out.text = "Change " + what + on(change.date) + (bits.length ? ": " + bits.join("; ") : "");
    if (!bits.length) out.problem = "It has no sets to change.";
    else if (dose && !lift) out.warn.push("It has no sets, so only the note changes.");
  } else if (change.op === "move_item") {
    out.text = "Move " + what + on(change.date) + (change.to ? " to " + fmtDayShort(change.to) : "") + (change.letter ? " to block " + change.letter : "");
    if (!whole && block.length > 1) out.warn.push("The whole chain moves together.");
  } else if (change.op === "remove_item") {
    out.text = "Remove " + what + on(change.date);
  } else out.problem = "This cannot be done here.";
  if (change.logged) out.warn.push(change.logged);
  return out;
}
// Moving or removing an exercise erases the sets already logged on it, so say so before.
async function checkQuickLogged(m) {
  await Promise.all((m.changes || []).map(async (change) => {
    const it = change.ref ? quickRefItem(m, change) : null;
    const rows = change.op === "move_day" ? ((cal()[change.date] || {}).items || [])
      : change.op === "remove_item" ? quickRows(m, change, change.date, it)
        : change.op === "move_item" && change.to ? quickRows(m, change, change.date, it) : [];
    const ids = rows.filter((row) => row && row.weId).map((row) => row.weId);
    if (!ids.length) return;
    try {
      const uses = await Promise.all(ids.map((id) => api("GET", "/api/workout-exercises/" + id + "/logged-sets")));
      const sets = uses.reduce((sum, use) => sum + ((use && use.logged_sets) || 0), 0);
      if (sets) change.logged = sets + " set" + (sets === 1 ? "" : "s") + " already logged there will be erased.";
    } catch (err) {
      change.logged = "Could not check for logged sets. Any logged there will be erased.";
    }
    // Losing what an athlete logged is never ticked for the coach.
    if (change.logged) change.on = false;
  }));
}
// Put an exercise or a chain (already on the day) in a block: at the end of that block, or, when
// it is the block's first, ahead of the blocks that come after it.
function placeInBlock(items, ids, letter) {
  const moving = items.filter((it) => ids.indexOf(it.id) >= 0);
  const rest = items.filter((it) => ids.indexOf(it.id) < 0);
  moving.forEach((it) => { it.letter = letter; });
  let at = -1;
  rest.forEach((it, i) => { if (it.letter === letter) at = i + 1; });
  if (at < 0) at = rest.findIndex((it) => it.letter && LETTERS.indexOf(it.letter) > LETTERS.indexOf(letter));
  if (at < 0) at = rest.length;
  rest.splice(at, 0, ...moving);
  items.splice(0, items.length, ...rest);
}
function quickClones(items) {
  return freshenChainInstances(items.map((it) => Object.assign(JSON.parse(JSON.stringify(it)), { id: uid(), weId: null, selected: false })));
}
function quickPasteDay(source, date) {
  const day = ensureDay(date);
  const fresh = !(day.items || []).length;
  const asked = (day.items || []).filter((it) => it.type === "questionnaire").map((it) => it.name);
  day.items = (day.items || []).concat(quickClones(source.items.filter((it) => it.type !== "questionnaire" || asked.indexOf(it.name) < 0)));
  if (fresh) { day.title = source.title; day.color = source.color; }
}
// "Only the last two at 9-10" leaves the other sets as they are.
function quickEditItem(it, change) {
  if (change.clear_note) it.note = "";
  if (change.note) it.note = change.note;
  if ((it.type || "lift") !== "lift" || isTextOnlyItem(it)) return;
  const sets = change.sets ? readSets(change.sets) : null;
  const count = sets ? sets.sets : (it.sets || 1);
  const values = QUICK_FIELDS.map((key) => {
    const text = String(change[key] || "").trim();
    if (text.indexOf(",") < 0) return [key, text];
    const now = it[SET_ARRAY[key]] || [];
    const parts = text.split(",").map((part) => part.trim());
    return [key, Array.from({ length: count }, (_, i) => (i < parts.length ? parts[i] : parts[parts.length - 1]) || (now[i] == null ? "" : now[i])).join(",")];
  }).filter(([, text]) => text);
  if (sets || values.length) writeDose(it, sets, values, values.some(([key]) => key === "intensity") ? intensityKindCode(change.intensity_kind) : "");
}
// "Two sets of everything in the warm-up": each exercise in the chain that has sets. Notes are left alone.
function quickDoseChain(rows, said) {
  const dose = Object.assign({}, said, { note: "", clear_note: false });
  bulkEditable(rows).forEach((it) => quickEditItem(it, dose));
}
// Do one change to the page's calendar. Returns the days it touched. Repeats are done last, by setRecur.
function applyQuickChange(m, planned) {
  // An exercise an earlier change moved is on its new day by now.
  const at = planned.ref && (m.refs || {})[planned.ref];
  const change = at ? Object.assign({}, planned, { date: at.date }) : planned;
  const day = ensureDay(change.date);
  if (change.op === "shift_blocks") {
    const moves = quickLetterShift(day.items, change).reduce((map, [a, b]) => Object.assign(map, { [a]: b }), {});
    day.items.forEach((it) => { if (moves[it.letter]) it.letter = moves[it.letter]; });
    return [change.date];
  }
  if (change.op === "copy_day" || change.op === "move_day") {
    if (!(day.items || []).length) return [];
    quickPasteDay(day, change.to);
    if (change.op === "copy_day") return [change.to];
    day.items = [];
    day.title = "Rest";
    // It was only this day that moved: its copies stay, and an empty day must not be copied onto them.
    if (day.recurWeeks && (!day.recurFrom || day.recurFrom === change.date)) { day.recurring = 0; day.recurWeeks = 0; day.recurFrom = null; }
    return [change.date, change.to];
  }
  if (change.op === "rename_day") { day.title = change.title; return [change.date]; }
  const it = quickRefItem(m, change);
  if (!it) return [];
  const block = quickRows(m, change, change.date, it);
  if (change.op === "edit_item") {
    if (quickWholeChain(m, change)) quickDoseChain(block, change);
    else quickEditItem(it, change);
    return [change.date];
  }
  if (change.op === "remove_item") {
    day.items = day.items.filter((row) => block.indexOf(row) < 0);
    renumberChainOrder(day.items);
    return [change.date];
  }
  if (change.op !== "move_item") return [];
  const ids = block.map((row) => row.id);
  const letter = change.letter || it.letter || "";
  if (!change.to) { placeInBlock(day.items, ids, letter); return [change.date]; }
  const clones = quickClones(block);
  day.items = day.items.filter((row) => ids.indexOf(row.id) < 0);
  const dest = ensureDay(change.to);
  dest.items = (dest.items || []).concat(clones);
  if (letter) placeInBlock(dest.items, clones.map((row) => row.id), letter);
  // A later change in the same plan still finds it.
  Object.keys(m.refs).forEach((ref) => {
    if (m.refs[ref].chain) {
      if (m.refs[ref].chain === it.chainInstance) m.refs[ref] = { date: change.to, chain: clones[0].chainInstance };
      return;
    }
    const n = ids.indexOf(m.refs[ref].id);
    if (n >= 0) m.refs[ref] = { date: change.to, id: clones[n].id };
  });
  return [change.date, change.to];
}
function quickChangeReady(m, change, index) {
  return !!change.on && !quickChangeInfo(m, change, index).problem;
}
// The days a plan reads or writes, first to last, so they are loaded before anything changes.
function quickReach(m) {
  const dates = [m.date];
  (m.items || []).forEach((row) => { if (row.date) dates.push(row.date); });
  (m.changes || []).forEach((change) => {
    dates.push(change.date);
    if (change.to) dates.push(change.to);
    if (change.op === "repeat_day") dates.push(addDays(seriesSource(change.date), 7 * RECUR_MAX_WEEKS));
  });
  dates.sort();
  return { start: dates[0], end: dates[dates.length - 1] };
}
async function loadQuickReach(m) {
  const span = quickReach(m);
  return !calendarNeedsLoad(state.athleteId, span.start, span.end) || ensureCalendarRange(state.athleteId, span.start, span.end);
}
async function readQuickAdd() {
  const m = state.modal;
  if (!m || m.type !== "quick" || m.busy) return;
  stopQuickListening();
  const text = (m.text || "").trim();
  if (!text) { toast("Say or type what to add first"); render(); return; }
  const span = quickSpan(m);
  if (span.problem) { toast(span.problem); render(); return; }
  m.busy = true;
  render();
  try {
    // The calendar as it stands on this page goes along, so what is there can be changed.
    // Dates that did not load would look empty to it, so stop there.
    if (calendarNeedsLoad(state.athleteId, span.start, span.end) && !(await ensureCalendarRange(state.athleteId, span.start, span.end))) {
      throw new Error("Could not load those dates. Try again.");
    }
    if (state.modal !== m) return;
    const around = quickCalendar(m);
    const got = await api("POST", "/api/build/quick-add", Object.assign({ text }, around.body));
    if (state.modal !== m) return;
    const changes = (got.changes || []).map((row) => Object.assign({}, row, { on: true, logged: "" }));
    m.refs = around.refs;
    const needsChains = (got.items || []).some((row) => row.kind === "chain" || (row.candidates || []).some((cand) => cand.kind === "chain"));
    if (needsChains) {
      const missing = (got.items || []).some((row) => {
        if (row.kind === "chain" && row.known && !quickChain(row)) return true;
        return (row.candidates || []).some((cand) => cand.kind === "chain" && !(state.chains || []).some((chain) => chain.id === cand.id));
      });
      if (!state.chains || missing) await loadChains();
    }
    if (state.modal !== m) return;
    // Seconds are kept as the bare number, the way the build page holds them.
    const seconds = (value) => String(value || "").replace(/\s*s(ec(ond)?s?)?\.?$/i, "");
    m.title = String(got.title || "").trim();
    m.applyTitle = !!m.title;
    m.items = (got.items || []).map((row) => Object.assign({}, row, {
      rest: seconds(row.rest), time: seconds(row.time),
      on: quickRowReady(row)
    }));
    m.changes = changes;
    m.question = String(got.question || "").trim();
    // Warnings about what a change lands on need those days, and the sets logged on them.
    if (changes.length) {
      const ready = await loadQuickReach(m);
      if (state.modal !== m) return;
      if (!ready) { forgetQuickPlan(m); throw new Error("Could not load those days. Try again."); }
      await checkQuickLogged(m);
      if (state.modal !== m) return;
    }
    m.used = got.used;
    m.cap = got.cap;
    if (!m.items.length && !m.title && !changes.length && !m.question) toast("Nothing to add or change was found in that. Try saying it another way.");
  } catch (err) {
    toast(err.message || "Could not read that");
  }
  if (state.modal !== m) return;
  m.busy = false;
  render();
}
// "5 x 5 · 100 · rest 90s": what was understood for one exercise, in a line.
function quickDoseText(row) {
  const parts = [];
  if (row.sets && row.reps) parts.push(row.sets + " x " + row.reps);
  else if (row.sets) parts.push(row.sets + " set" + (row.sets === "1" ? "" : "s"));
  else if (row.reps) parts.push(row.reps + " reps");
  if (row.time) parts.push(row.time + "s each");
  if (row.distance) parts.push(row.distance);
  if (row.load) parts.push("load " + row.load);
  if (row.intensity) parts.push((({ rpe: "RPE ", rir: "RIR ", pct1rm: "% of max " })[row.intensity_kind] || "intensity ") + row.intensity);
  if (row.tempo) parts.push("tempo " + row.tempo);
  if (row.rest) parts.push("rest " + row.rest + "s");
  return parts.join(" · ");
}
function quickChain(row) {
  if (!row || row.kind !== "chain") return null;
  return (state.chains || []).find((chain) => !chain.hidden && (row.id ? chain.id === row.id : chain.name === row.name)) || null;
}
function quickExercise(row) {
  if (!row) return null;
  if (row.id) {
    const byId = (state.serverExercises || []).find((exercise) => exercise.id === row.id);
    if (byId) return byId;
  }
  return exerciseRecord(row.name);
}
function quickRowReady(row) {
  if (!row) return false;
  if (row.kind === "chain") return !!row.known && !!quickChain(row);
  return !!row.known && !!quickExercise(row);
}
function pickQuickMatch(index, value) {
  const m = state.modal;
  if (!m || !m.items || !m.items[index]) return;
  const row = m.items[index];
  const [kind, id] = String(value || "").split(":");
  const hit = (row.candidates || []).find((cand) => cand.kind === kind && String(cand.id) === String(id));
  if (!hit) {
    row.known = false;
    row.on = false;
    render();
    return;
  }
  row.kind = hit.kind;
  row.id = hit.id;
  row.name = hit.name;
  row.known = true;
  row.matched_by = row.matched_by || "name";
  row.on = quickRowReady(row);
  render();
}
// One understood row as a day item: the library's own defaults, with what was said written over them.
function quickItem(row) {
  const record = quickExercise(row);
  const name = (record && record.name) || row.name;
  const it = fromCatalog({ name, type: catalogType({ name, type: "lift" }) });
  const note = String(row.note || "").trim();
  // The plan shows the note that was said. Applying it should not bring back a library note the coach did not approve.
  if (note) it.note = note;
  if ((it.type || "lift") !== "lift" || isTextOnlyItem(it)) return it;
  const values = QUICK_FIELDS.map((key) => [key, String(row[key] || "").trim()]).filter(([, text]) => text);
  let sets = row.sets ? readSets(row.sets) : null;
  // "8, 6, 4" with no set count said is three sets.
  const reps = String(row.reps || "");
  if (!sets && reps.indexOf(",") >= 0) sets = readSets(String(reps.split(",").length));
  const intensity = String(row.intensity || "");
  if (!sets && intensity.indexOf(",") >= 0) sets = readSets(String(intensity.split(",").length));
  writeDose(it, sets, values, intensityKindCode(row.intensity_kind));
  return it;
}
function addQuickChain(day, row) {
  const chain = quickChain(row);
  if (!chain || !(chain.members || []).length) return [];
  const instance = "c" + chain.id + "x" + uid();
  chain.members.forEach((member, index) => {
    day.items.push(chainMemberItem(chain, member, index, instance, day));
  });
  const made = day.items.filter((it) => it.chainInstance === instance);
  quickDoseChain(made, row);
  if (row.letter) placeInBlock(day.items, made.map((it) => it.id), row.letter);
  return made;
}
async function addQuickItems() {
  const m = state.modal;
  if (!m || m.type !== "quick" || m.busy) return;
  const rows = (m.items || []).filter((row) => row.on && quickRowReady(row));
  const changes = (m.changes || []).filter((change, i) => quickChangeReady(m, change, i));
  const title = m.applyTitle ? String(m.title || "").trim() : "";
  if (!rows.length && !title && !changes.length) { toast("Nothing to add"); return; }
  const span = quickReach(m);
  if (calendarNeedsLoad(state.athleteId, span.start, span.end)) {
    m.busy = true;
    render();
    const ready = await loadQuickReach(m);
    m.busy = false;
    if (state.modal !== m) return;
    if (!ready) { toast("Could not load those days. Try again."); render(); return; }
  }
  const date = m.date;
  stopQuickListening();
  snapshot();
  const touched = {};
  const repeats = changes.filter((change) => change.op === "repeat_day");
  // How long "to the end of the phase" is, worked out before anything moves.
  const repeatWeeks = repeats.map((change) => Math.min(RECUR_MAX_WEEKS, quickRepeatWeeks(change)));
  changes.forEach((change) => {
    if (change.op !== "repeat_day") applyQuickChange(m, change).forEach((d) => { touched[d] = true; });
  });
  if (title) { ensureDay(date).title = title; touched[date] = true; }
  const unnamed = [];
  rows.forEach((row) => {
    const on = row.date || date;
    const day = ensureDay(on);
    touched[on] = true;
    if (row.kind === "chain") {
      const made = addQuickChain(day, row);
      if (!row.letter && made.length) unnamed.push([day, made[0]]);
      return;
    }
    const it = quickItem(row);
    day.items.push(it);
    if (row.letter) placeInBlock(day.items, [it.id], row.letter);
    else unnamed.push([day, it]);
  });
  // Named letters go on first, so an exercise with no letter said takes the next free one.
  unnamed.forEach(([day, it]) => {
    if (it.chainInstance) setBlockLetter(day, it, nextDayLetter(day));
    else if (it.letter) it.letter = letterForNewItem(day.items.filter((other) => other.id !== it.id), it, LETTERS);
  });
  state.modal = null;
  state.focusDay = date;
  Object.keys(touched).sort().forEach((d) => {
    refreshFutureCopies(d);
    noteDayEdit(d);
  });
  const bits = [];
  if (title) bits.push("named the workout");
  if (rows.length) bits.push(rows.length === 1 ? "added " + rows[0].name : "added " + rows.length + " items");
  if (changes.length) bits.push("made " + changes.length + " change" + (changes.length === 1 ? "" : "s"));
  noteHist("Quick add: " + bits.join(", "));
  const said = changes.length ? (rows.length || title ? "Plan applied" : changes.length + " change" + (changes.length === 1 ? "" : "s") + " made")
    : (title && !rows.length ? "Workout name saved" : (rows.length === 1 ? rows[0].name + " added" : rows.length + " items added"));
  toast(said);
  render();
  // Last, so the copies hold everything else in the plan. The one snapshot above undoes it all.
  for (let i = 0; i < repeats.length; i++) await setRecur(repeats[i].date, repeatWeeks[i], { quiet: true, noSnapshot: true });
}
function quickAddHtml(m) {
  const canListen = !!speechMaker();
  const rows = (m.items || []).map((row, i) => {
    const known = quickRowReady(row);
    const dose = quickDoseText(row);
    const choices = (row.candidates || []).map((cand) => `<option value="${esc(cand.kind)}:${cand.id}" ${known && row.kind === cand.kind && row.id === cand.id ? "selected" : ""}>${esc(cand.name)}${cand.kind === "chain" ? " (chain)" : ""}</option>`).join("");
    const pick = !known && choices
      ? `<select class="field" aria-label="Which library item ${esc(row.said || row.name)} meant" onchange="pickQuickMatch(${i}, this.value)"><option value="">Pick the library item</option>${choices}</select>`
      : "";
    const miss = known ? "" : (choices
      ? `<small class="quick-miss">Several library items match “${esc(row.said || row.name)}”. Pick one to add it.</small>`
      : `<small class="quick-miss">Not in your library, so it will not be added. Add it with “+ Add Exercise”, or say it the way the library names it.</small>`);
    return `<div class="ns-check quick-row${known ? "" : " unknown"}">
      <input type="checkbox" ${row.on && known ? "checked" : ""} ${known ? "" : "disabled"} aria-label="Add ${esc(row.name)}" onchange="state.modal.items[${i}].on=this.checked;render()">
      <span>${row.date && row.date !== m.date ? `<b>${esc(fmtDayShort(row.date))}</b> · ` : ""}${row.letter ? `<b>${esc(row.letter)}</b> · ` : ""}${row.kind === "chain" ? `<span class="chain-mark">Chain</span> ` : ""}<b>${esc(row.name)}</b>${dose ? ` <span class="quick-dose">${esc(dose)}</span>` : ""}
        ${row.matched_by === "description" ? `<small>Matched from the handout description.</small>` : ""}
        ${row.note ? `<small${row.kind === "chain" ? ` class="quick-warn">A note goes on one exercise, so this one is left out: ` : ">"}${esc(row.note)}</small>` : ""}
        ${pick}
        ${known ? (dose || row.kind === "chain" ? "" : `<small>Nothing else was said, so it gets the library's usual sets and reps.</small>`) : miss}
      </span></div>`;
  }).join("");
  const changeRows = (m.changes || []).map((change, i) => {
    const info = quickChangeInfo(m, change, i);
    return `<label class="ns-check quick-row${info.problem ? " unknown" : ""}">
      <input type="checkbox" ${change.on && !info.problem ? "checked" : ""} ${info.problem ? "disabled" : ""} onchange="state.modal.changes[${i}].on=this.checked;render()">
      <span>${esc(info.text)}${info.warn.map((line) => `<small class="quick-warn">${esc(line)}</small>`).join("")}${info.problem ? `<small class="quick-miss">${esc(info.problem)}</small>` : ""}</span></label>`;
  }).join("");
  const count = (m.items || []).filter((row) => row.on && quickRowReady(row)).length + (m.changes || []).filter((change, i) => quickChangeReady(m, change, i)).length;
  const titleRow = m.title ? `<label class="ns-check quick-row"><input type="checkbox" ${m.applyTitle ? "checked" : ""} onchange="state.modal.applyTitle=this.checked;render()"><span><b>Workout name</b> ${esc(m.title)}</span></label>` : "";
  const plan = (m.items && m.items.length) || m.title || (m.changes && m.changes.length);
  const applyLabel = count || (m.applyTitle && m.title) ? "Apply this plan" : "Nothing to apply";
  return `<div class="modal-back"><div class="modal ns-modal quick-modal" role="dialog" aria-label="Quick add or change" onclick="event.stopPropagation()">
    <h3>Quick add or change · ${esc(fmtDay(m.date))}</h3>
    <div class="modal-body">
      <p class="ns-hint">Say or type the plan for this day, like “call it Lower body, then B: back squats, 5 sets of 5 at 100, last two sets at 7-8 RPE”. Or change what is on the calendar: “move Tuesday’s workout to Wednesday”, “move the warm-up chain to Thursday”, “add lunges to the B block and move B and C down”, “repeat Monday for three weeks”. You see the change plan before anything changes.</p>
      ${quickScopeHtml(m)}
      <textarea class="field" id="quick-text" data-focus="quick-text" rows="3" maxlength="600" placeholder="${canListen ? "Press the microphone and speak, or type here" : "Type here, or use your keyboard's microphone"}" oninput="typeQuickText(this.value)">${esc(m.text || "")}</textarea>
      <div class="ns-row">
        ${canListen ? `<button type="button" class="btn btn-secondary btn-sm${m.listening ? " quick-live" : ""}" aria-pressed="${!!m.listening}" ${m.busy ? "disabled" : ""} onclick="toggleQuickListening()">${m.listening ? "■ Stop listening" : "🎤 Speak"}</button>` : ""}
        <button type="button" class="btn btn-primary btn-sm" ${m.busy ? "disabled" : ""} onclick="readQuickAdd()">${m.busy ? "Reading…" : (m.items ? "Read it again" : "Read it")}</button>
      </div>
      ${m.question ? `<p class="quick-ask" role="status">${esc(m.question)}</p>` : ""}
      ${plan ? `<div class="quick-list">${titleRow}${changeRows}${rows}</div>` : ""}
      <p class="ns-hint">What you say or type here, your library's exercise and chain names, and the dates chosen above (workout, chain and phase names, exercises, sets and reps, not notes) are sent to the AI service, so leave out athletes' names. Matching to the library happens here, after that.${canListen ? " Your browser may use its maker's speech service to hear you." : ""}${m.cap != null ? ` ${Math.max(0, m.cap - m.used)} of today's ${m.cap} quick adds left for this gym.` : ""}</p>
    </div>
    ${plan ? `<button class="full primary" type="button" ${count || (m.applyTitle && m.title) ? "" : "disabled"} onclick="addQuickItems()">${applyLabel}</button>` : ""}
    <button class="full" type="button" onclick="closeQuickAdd()">Cancel</button>
  </div></div>`;
}
// Several selected exercises take one letter together, in the order they sit in the day,
// so picking B for three of them makes B1, B2, B3. A chain moves as one block; notes keep no letter.
function selectedLetterPop(date) {
  const buttons = LETTERS.map((L) => `<button type="button" class="opt" onclick="setSelectedLetter('${date}','${L}')">${L}</button>`).join("");
  return `<div class="pop letter-pop sel-letter-pop" onclick="event.stopPropagation()">${buttons}<button type="button" class="opt" title="No letter" onclick="setSelectedLetter('${date}','')">–</button></div>`;
}
function toggleSelectedLetterMenu(date, ev) {
  if (ev) ev.stopPropagation();
  state.selLetterMenu = state.selLetterMenu === date ? null : date;
  render();
}
function setSelectedLetter(date, letter) {
  const day = ensureDay(date);
  const picked = day.items.filter((it) => it.selected && it.type !== "note");
  state.selLetterMenu = null;
  if (!picked.length) { render(); return; }
  snapshot();
  const doneChains = new Set();
  // Clearing a letter moves each row to the top, so go last-first to keep their order.
  (letter ? picked : picked.slice().reverse()).forEach((it) => {
    if (it.chainInstance) {
      if (doneChains.has(it.chainInstance)) return;
      doneChains.add(it.chainInstance);
      reorderChainForLetter(day.items, it.chainInstance, letter);
    } else {
      reorderForLetter(day.items, it.id, letter);
    }
  });
  refreshFutureCopies(date);
  noteDayEdit(date);
  toast(picked.length + " exercise" + (picked.length === 1 ? "" : "s") + (letter ? " set to " + letter : " cleared"));
  render();
}
function setChainLetter(date, instance, letter) {
  snapshot();
  reorderChainForLetter(ensureDay(date).items, instance, letter);
  refreshFutureCopies(date);
  noteDayEdit(date);
  render();
}
function toggleChainOpen(date, instance, audience, ev) {
  if (ev) ev.stopPropagation();
  if (audience === "athlete") {
    toggleAthleteChain(date, instance);
    return;
  }
  const day = ensureDay(date);
  const members = day.items.filter((it) => it.chainInstance === instance);
  if (!members.length) return;
  const next = !members[0].chainCoachOpen;
  members.forEach((it) => { it.chainCoachOpen = next; });
  noteDayEdit(date);
  render();
}
// Athlete screens rebuild items from the saved workout and from whichever calendar is shown,
// so the fold has to land on every copy, not just the coach's Build calendar.
function athleteChainCopies(date) {
  const lists = [];
  const shown = savedDay(date);
  if (shown) lists.push(shown.items || []);
  [state.actingAthlete, state.entryAthlete, state.athleteId].forEach((who) => {
    const day = who && state.calendars[who] && state.calendars[who][date];
    if (day && lists.indexOf(day.items) < 0) lists.push(day.items || []);
  });
  return lists;
}
function toggleAthleteChain(date, instance) {
  const lists = athleteChainCopies(date);
  const head = lists.map((list) => list.find((it) => it.chainInstance === instance)).find(Boolean);
  if (!head) return;
  const next = !head.chainAthleteOpen;
  lists.forEach((list) => list.forEach((it) => { if (it.chainInstance === instance) it.chainAthleteOpen = next; }));
  const workout = (state.athleteWorkouts || {})[date];
  if (workout) (workout.exercises || []).forEach((we) => { if (we.chain_instance === instance) we.chain_athlete_open = next; });
  render();
  const shown = savedDay(date);
  const workoutId = (shown && shown.workoutId) || ensureDay(date).savedWorkoutId;
  if (!workoutId) return;
  api("POST", "/api/workouts/" + workoutId + "/chain-fold", {
    chain_instance: instance,
    audience: "athlete",
    expanded: next
  }).then((saved) => {
    if (state.athleteWorkouts[date]) state.athleteWorkouts[date] = saved;
    render();
  }).catch((err) => { console.error(err); });
}
function pickedItems(date) {
  const day = ensureDay(date);
  const pick = state.pick && state.pick.date === date ? state.pick : null;
  if (pick && pick.level === "day") return { level: "day", items: day.items.slice(), instance: "" };
  if (pick && pick.level === "chain") {
    return {
      level: "chain",
      instance: pick.instance,
      items: day.items.filter((it) => it.chainInstance === pick.instance)
    };
  }
  return { level: "exercise", instance: "", items: day.items.filter((it) => it.selected) };
}
function clipHotMatches(date, spec) {
  const hot = state.clipHot;
  if (!hot || hot.date !== date || !hot.until || Date.now() > hot.until) return false;
  if (spec.level === "day") return hot.level === "day";
  if (spec.level === "chain") return hot.level === "chain" && hot.instance === spec.instance;
  if (hot.level !== "exercise") return false;
  return (hot.ids || []).indexOf(spec.id) >= 0;
}
function clearClipHot() {
  clearTimeout(state.clipTimer);
  state.clipTimer = null;
  state.clipHot = null;
}
function markClipboard(date, picked) {
  clearTimeout(state.clipTimer);
  state.clipHot = {
    date,
    level: picked.level,
    instance: picked.instance || "",
    ids: picked.items.map((it) => it.id),
    until: Date.now() + 10000
  };
  state.clipTimer = setTimeout(() => {
    state.clipHot = null;
    state.clipTimer = null;
    render();
  }, 10000);
}
function copySelection(mode) {
  const date = state.focusDay;
  const picked = pickedItems(date);
  if (!picked.items.length) return;
  state.clipboard = {
    from: date,
    items: pickedCopies(ensureDay(date), picked.items),
    mode: mode === "cut" ? "cut" : "copy",
    level: picked.level
  };
  markClipboard(date, picked);
  const label = picked.level === "day" ? "Day" : picked.level === "chain" ? "Chain" : (picked.items.length + " item(s)");
  toast(label + (mode === "cut" ? " cut" : " copied"));
  render();
}
function toggleAll(date, on) {
  clearOtherDaySelections(date);
  state.pick = { level: "exercise", date };
  ensureDay(date).items.forEach((it) => { it.selected = on; });
  render();
}
function toggleItem(date, id, on) {
  clearOtherDaySelections(date);
  state.pick = { level: "exercise", date };
  const it = findItem(date, id);
  if (it) it.selected = on;
  render();
}
function askDelete(date, id) {
  const ids = id ? [id] : ensureDay(date).items.filter((it) => it.selected).map((it) => it.id);
  if (!ids.length) return;
  state.modal = { type: "delete", date, ids };
  render();
}
function askDeleteChain(date, instance) {
  const members = ensureDay(date).items.filter((it) => it.chainInstance === instance);
  if (!members.length) return;
  state.chainBox = null;
  state.modal = { type: "delete", date, ids: members.map((it) => it.id), chainName: members[0].chainName || "Chain" };
  render();
}
function confirmDelete() {
  const m = state.modal;
  if (!m || m.type !== "delete") return;
  doDelete(m.date, m.ids);
}
function doDelete(date, ids) {
  snapshot();
  const day = ensureDay(date);
  day.items = day.items.filter((it) => !ids.includes(it.id));
  renumberChainOrder(day.items);
  if (state.editor && ids.includes(state.editor.id)) state.editor = null;
  state.modal = null;
  refreshFutureCopies(date);
  noteDayEdit(date);
  noteHist("Deleted " + ids.length + " item(s)");
  render();
}
function confirmClear(date) {
  snapshot();
  const day = ensureDay(date);
  day.items = [];
  day.title = "Rest";
  if (state.editor && state.editor.day === date) state.editor = null;
  state.modal = null;
  noteDayEdit(date);
  noteHist("Cleared " + fmtDay(date));
  render();
}

function openCopy(date, mode) {
  const day = ensureDay(date);
  let ids = day.items.filter((it) => it.selected).map((it) => it.id);
  if (!ids.length || mode === "workout") ids = day.items.map((it) => it.id);
  state.clipboard = { from: date, items: pickedCopies(day, day.items.filter((it) => ids.includes(it.id))), mode };
  state.modal = {
    type: "copy", mode, date, ids,
    target: date, rangeEnd: addDays(date, 2),
    sourceRange: false, sourceEnd: addDays(date, 6),
    includeLoads: true, includeTitles: true, placement: "bottom"
  };
  state.datePop = null;
  state.dayMenu = null;
  render();
}
// Copy a run of days: each day from the first to the last lands the same number of days after
// the paste date, so a copied week keeps its shape. With "Clear existing workouts", a day with
// nothing on it clears its target too; otherwise an empty day adds nothing.
const COPY_RANGE_MAX_DAYS = 62;
// Put a run of days on a calendar, day for day from opts.start. Each source is one day:
// { offset, title, color, items }. "clear" replaces what each day holds, and empties a day whose
// source is a rest day; anything else adds to the bottom and leaves rest days alone.
function pasteDays(sources, opts) {
  let days = 0;
  let count = 0;
  sources.forEach((src) => {
    const items = src.items || [];
    if (!items.length && opts.placement !== "clear") return;
    const d = addDays(opts.start, src.offset);
    const day = ensureDay(d, opts.athleteId);
    const clones = freshenChainInstances(items.map((it) => Object.assign(JSON.parse(JSON.stringify(it)), { id: uid(), selected: false })));
    if (!opts.includeLoads) clones.forEach((it) => { it.loads = (it.loads || []).map(() => ""); it.props = (it.props || []).filter((p) => p !== "load"); });
    if (opts.placement === "clear") day.items = clones;
    else day.items = day.items.concat(clones);
    if (opts.includeTitles && (items.length || opts.placement === "clear")) {
      day.title = items.length ? src.title : "Rest";
      if (src.color) day.color = src.color;
    }
    days += 1;
    count += clones.length;
    noteDayEdit(d, opts.athleteId);
  });
  return { days, count };
}
function applyCopyRange(m) {
  const span = daysBetween(m.date, m.sourceEnd);
  if (!(span >= 0)) { toast("The last day must be on or after the first"); return; }
  if (span >= COPY_RANGE_MAX_DAYS) { toast("Copy up to " + COPY_RANGE_MAX_DAYS + " days at a time"); return; }
  if (!m.target) { toast("Choose the day to paste on"); return; }
  snapshot();
  const athleteId = m.athleteId || state.athleteId;
  const sources = [];
  for (let k = 0; k <= span; k++) {
    const src = ensureDay(addDays(m.date, k));
    sources.push({
      offset: k,
      title: src.title,
      color: src.color,
      items: (src.items || []).map((it) => JSON.parse(JSON.stringify(it)))
    });
  }
  const { days, count } = pasteDays(sources, {
    start: m.target, athleteId, placement: m.placement, includeLoads: m.includeLoads, includeTitles: m.includeTitles
  });
  toast(days ? `${span + 1} day${span ? "s" : ""} copied to ${fmtShort(m.target)} – ${fmtShort(addDays(m.target, span))}` : "Nothing to copy in those days");
  noteHist("Copied " + (span + 1) + " days (" + count + " items)");
  state.modal = null;
  render();
}
// A copy lands only on days whose saved state is loaded, so it adds to (or clears) what is really
// there, however far away the paste date is.
async function applyCopy() {
  const m = state.modal;
  if (!m || m.busy) return;
  const athleteId = m.athleteId || state.athleteId;
  const ranged = m.mode === "workout" && m.sourceRange;
  const span = ranged ? Math.max(0, daysBetween(m.date, m.sourceEnd) || 0) : 0;
  const srcEnd = ranged ? addDays(m.date, span) : m.date;
  const tgtEnd = m.target ? (ranged ? addDays(m.target, span) : (m.range && m.rangeEnd > m.target ? m.rangeEnd : m.target)) : null;
  if (calendarNeedsLoad(state.athleteId, m.date, srcEnd) || (m.target && calendarNeedsLoad(athleteId, m.target, tgtEnd))) {
    m.busy = true;
    const ready = await Promise.all([
      ensureCalendarRange(state.athleteId, m.date, srcEnd),
      m.target ? ensureCalendarRange(athleteId, m.target, tgtEnd) : Promise.resolve(true)
    ]);
    m.busy = false;
    if (state.modal !== m) return;
    if (!ready.every(Boolean)) { toast("Could not load those days. Try again."); return; }
  }
  applyCopyNow(m);
}
function applyCopyNow(m) {
  if (m.mode === "workout" && m.sourceRange) { applyCopyRange(m); return; }
  snapshot();
  const source = ensureDay(m.date);
  // A whole workout is the day as it is now: the day to copy may have been picked in the dialog.
  if (m.mode === "workout") m.ids = source.items.map((it) => it.id);
  const items = pickedCopies(source, source.items.filter((it) => m.ids.includes(it.id)));
  const dates = [m.target];
  if (m.range) {
    let d = m.target;
    let guard = 0;
    while (d <= m.rangeEnd && guard < 21) { if (!dates.includes(d)) dates.push(d); d = addDays(d, 1); guard++; }
  }
  const athleteId = m.athleteId || state.athleteId;
  dates.forEach((d) => {
    const day = ensureDay(d, athleteId);
    items.forEach((it) => { it.selected = false; });
    const clones = freshenChainInstances(items.map((it) => Object.assign(JSON.parse(JSON.stringify(it)), { id: uid(), selected: false })));
    if (m.placement === "clear") day.items = clones;
    else day.items = day.items.concat(clones);
    if (m.includeTitles && m.mode === "workout") {
      day.title = source.title;
      day.color = source.color;
    }
    if (!m.includeLoads) clones.forEach((it) => { it.loads = it.loads.map(() => ""); it.props = it.props.filter((p) => p !== "load"); });
    noteDayEdit(d, athleteId);
  });
  if (m.mode === "move") {
    source.items = source.items.filter((it) => !m.ids.includes(it.id));
    renumberChainOrder(source.items);
    noteDayEdit(m.date);
  }
  state.clipboard = { from: m.date, items: items.map((it) => JSON.parse(JSON.stringify(it))), mode: "copy" };
  toast(items.length + " item(s) copied");
  noteHist("Copied " + items.length + " item(s)");
  state.modal = null;
  render();
}
function pasteOn(date) {
  if (!state.clipboard || !(state.clipboard.items || []).length) return;
  snapshot();
  const clip = state.clipboard;
  const day = ensureDay(date);
  const clones = freshenChainInstances(clip.items.map((it) => Object.assign(JSON.parse(JSON.stringify(it)), { id: uid(), selected: false })));
  if (clip.level === "day") day.items = clones;
  else day.items = day.items.concat(clones);
  if (clip.mode === "cut" || clip.mode === "move") {
    const sameDayCut = clip.level === "day" && clip.from === date;
    if (!sameDayCut) {
      const src = ensureDay(clip.from);
      const names = new Set(clip.items.map((it) => it.id));
      src.items = src.items.filter((it) => !names.has(it.id));
      renumberChainOrder(src.items);
      noteDayEdit(clip.from);
    }
    state.clipboard = null;
  }
  clearClipHot();
  noteDayEdit(date);
  toast(clip.level === "day" ? "Day pasted" : (clones.length + " item(s) pasted"));
  render();
}

let drag = null;
function dragIdsForChain(items, ids) {
  const wanted = {};
  (ids || []).forEach((id) => { wanted[id] = true; });
  const instances = {};
  (items || []).forEach((it) => {
    if (wanted[it.id] && it.chainInstance) instances[it.chainInstance] = true;
  });
  return (items || []).filter((it) => wanted[it.id] || instances[it.chainInstance]).map((it) => it.id);
}
function renumberChainOrder(items) {
  const seen = {};
  (items || []).forEach((it) => {
    if (!it.chainInstance) return;
    const next = seen[it.chainInstance] || 0;
    it.chainOrder = next;
    seen[it.chainInstance] = next + 1;
  });
}
function dragStart(ev, date, id) {
  const day = ensureDay(date);
  const it = findItem(date, id);
  if (!it) return;
  const selected = it.selected ? day.items.filter((x) => x.selected).map((x) => x.id) : [id];
  const ids = dragIdsForChain(day.items, selected);
  drag = { date, ids, landing: null, marked: false, gapHeight: 32 };
  ev.dataTransfer.effectAllowed = "move";
  ev.dataTransfer.setData("text/plain", ids.join(","));
  ev.stopPropagation();
}
function placeDragGap(list, beforeId, height) {
  let gap = list.querySelector(".drag-gap");
  if (!gap) {
    gap = document.createElement("div");
    gap.className = "drag-gap";
    gap.setAttribute("aria-hidden", "true");
  }
  gap.style.height = Math.max(28, height || 32) + "px";
  gap.dataset.dropBefore = beforeId || "";
  let beforeEl = null;
  if (beforeId != null && beforeId !== "") {
    list.querySelectorAll(".ex").forEach((el) => {
      if (!beforeEl && el.dataset.id === beforeId) beforeEl = el;
    });
  }
  if (beforeEl) {
    const block = beforeEl.closest(".chain-block");
    if (block && block.parentElement === list) beforeEl = block;
    list.insertBefore(gap, beforeEl);
  } else list.appendChild(gap);
  document.querySelectorAll(".drag-gap").forEach((el) => { if (el !== gap) el.remove(); });
  return gap;
}
function dragLandingRects(list, skipIds) {
  const rects = [];
  const seen = {};
  list.querySelectorAll(".ex").forEach((el) => {
    if (skipIds.indexOf(el.dataset.id) >= 0) return;
    const block = el.closest(".chain-block");
    if (block && block.parentElement === list) {
      const instance = block.dataset.chainInstance || "";
      if (seen[instance]) return;
      seen[instance] = true;
      const rect = block.getBoundingClientRect();
      if (rect.height <= 0) return;
      rects.push({ id: el.dataset.id, top: rect.top, height: rect.height });
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) return;
    rects.push({ id: el.dataset.id, top: rect.top, height: rect.height });
  });
  return rects;
}
function dragOver(ev) {
  ev.preventDefault();
  if (ev.dataTransfer) ev.dataTransfer.dropEffect = "move";
  if (!drag) return;
  const dayEl = ev.currentTarget;
  if (!dayEl || !dayEl.dataset || !dayEl.dataset.day) return;
  const list = dayEl.querySelector(".day-items");
  if (!list) return;
  const date = dayEl.dataset.day;
  dayEl.classList.add("drop");
  document.querySelectorAll(".day.drop").forEach((el) => { if (el !== dayEl) el.classList.remove("drop"); });
  const existing = list.querySelector(".drag-gap");
  if (drag.marked && existing && drag.landing && drag.landing.date === date) {
    const box = existing.getBoundingClientRect();
    if (ev.clientY >= box.top && ev.clientY <= box.bottom) return;
  }
  const rects = dragLandingRects(list, drag.ids);
  if (!drag.marked) {
    let gapHeight = 0;
    const counted = {};
    document.querySelectorAll(".ex").forEach((el) => {
      if (drag.ids.indexOf(el.dataset.id) < 0) return;
      const block = el.closest(".chain-block");
      if (block) {
        const instance = block.dataset.chainInstance || "";
        if (counted[instance]) return;
        counted[instance] = true;
        gapHeight += block.getBoundingClientRect().height;
        return;
      }
      gapHeight += el.getBoundingClientRect().height;
    });
    drag.gapHeight = gapHeight || 32;
    document.querySelectorAll(".ex").forEach((el) => {
      if (drag.ids.indexOf(el.dataset.id) >= 0) el.classList.add("is-dragging");
    });
    document.querySelectorAll(".chain-block").forEach((block) => {
      const members = block.querySelectorAll(".ex");
      if (!members.length) return;
      let all = true;
      members.forEach((el) => { if (drag.ids.indexOf(el.dataset.id) < 0) all = false; });
      if (all) block.classList.add("is-dragging");
    });
    drag.marked = true;
  }
  const landing = dragLandingIndex(rects, ev.clientY);
  drag.landing = { date, beforeId: landing.beforeId };
  placeDragGap(list, landing.beforeId, drag.gapHeight);
}
function clearDragChrome() {
  document.querySelectorAll(".drag-gap").forEach((el) => el.remove());
  document.querySelectorAll(".ex.is-dragging, .chain-block.is-dragging").forEach((el) => el.classList.remove("is-dragging"));
  document.querySelectorAll(".day.drop").forEach((el) => el.classList.remove("drop"));
}
function dropOn(ev, date, beforeId) {
  ev.preventDefault();
  ev.stopPropagation();
  const active = drag;
  if (!active) return;
  drag = null;
  const landingBefore = active.landing && active.landing.date === date ? active.landing.beforeId : beforeId;
  snapshot();
  const src = ensureDay(active.date);
  if (active.date === date) {
    src.items = placeDroppedItems(src.items, active.ids, landingBefore);
    renumberChainOrder(src.items);
  } else {
    const moving = src.items.filter((it) => active.ids.indexOf(it.id) >= 0);
    src.items = src.items.filter((it) => active.ids.indexOf(it.id) < 0);
    renumberChainOrder(src.items);
    const dest = ensureDay(date);
    const clones = freshenChainInstances(moving.map((it) => Object.assign(JSON.parse(JSON.stringify(it)), { id: uid(), selected: false })));
    dest.items = insertAtLanding(dest.items, clones, landingBefore);
    renumberChainOrder(dest.items);
    noteDayEdit(active.date);
  }
  refreshFutureCopies(date);
  noteDayEdit(date);
  noteHist("Moved " + active.ids.length + " item(s)");
  clearDragChrome();
  render();
}
document.addEventListener("dragover", (ev) => {
  const day = ev.target.closest && ev.target.closest(".day");
  if (day) ev.preventDefault();
});
document.addEventListener("drop", (ev) => {
  const day = ev.target.closest && ev.target.closest(".day");
  if (!day || !drag) return;
  ev.preventDefault();
  dropOn(ev, day.dataset.day, null);
});
document.addEventListener("dragend", () => {
  clearDragChrome();
  drag = null;
});

// What an athlete cannot log yet: everything after the first questionnaire that has to be
// answered and is not. It stays on the page, faded. Coaches are never locked out.
function lockedItems(aid, date, items) {
  const locked = new Set();
  let waiting = null;
  (items || []).forEach((it) => {
    if (waiting) { locked.add(it.id); return; }
    if (it.type !== "questionnaire" || !it.requireResponse) return;
    const log = state.logs[aid + ":" + date + ":" + it.id];
    if (!(log && log.done)) waiting = it;
  });
  return { ids: locked, waiting };
}
function previewItems(day) {
  return ((day && day.items) || []).filter((it) => it.type !== "break");
}
// Who the preview shows: the athlete picked in Build or, on a shared calendar, one of the
// athletes who follow it.
function previewAthletes() {
  const target = targetById(state.athleteId);
  if (!target) return [];
  if (!target.isCalendar) return target.serverId && !target.isGroup ? [target] : [];
  const people = (state.gymContext && state.gymContext.athletes) || [];
  return people.filter((u) => (target.athleteIds || []).indexOf(u.id) >= 0)
    .map((u) => ({ serverId: u.id, name: u.name || u.email, load_unit: u.load_unit, distance_unit: u.distance_unit }));
}
function previewAthlete() {
  const people = previewAthletes();
  return people.find((a) => a.serverId === (state.preview && state.preview.who)) || people[0] || null;
}
function pickPreviewAthlete(serverId) {
  if (!state.preview) return;
  state.preview.who = Number(serverId);
  render();
}
// Reads what the athlete has logged on the day shown. It only looks: opening a preview never
// starts a workout, and nothing here can change one.
function loadPreviewSession(day) {
  const p = state.preview;
  const person = previewAthlete();
  const workoutId = day && day.savedWorkoutId;
  const key = person && workoutId ? person.serverId + ":" + workoutId : "";
  if (p.sessionKey === key) return;
  p.sessionKey = key;
  p.session = null;
  p.failed = false;
  p.loading = !!key;
  if (!key) return;
  api("GET", "/api/sessions/active/" + workoutId + "?peek=true&user_id=" + person.serverId).then((session) => {
    if (state.preview !== p || p.sessionKey !== key) return;
    p.session = session || null;
  }, (err) => {
    console.error(err);
    if (state.preview === p && p.sessionKey === key) p.failed = true;
  }).then(() => {
    if (state.preview !== p || p.sessionKey !== key) return;
    p.loading = false;
    renderQuiet();
  });
}
function refreshPreview() {
  if (!state.preview) return;
  state.preview.sessionKey = null;
  render();
}
function previewLog(it) {
  const session = state.preview && state.preview.session;
  return it && session && it.weId ? sessionItemLog(it, session) : {};
}
function previewStatus(items) {
  const p = state.preview;
  if (!previewAthlete()) return "No athlete follows this calendar yet.";
  if (p.loading) return "Loading what they logged…";
  if (p.failed) return "Could not load what they logged.";
  const counted = items.map((it) => itemStatus(it, previewLog(it))).filter(Boolean);
  if (!counted.length) return "";
  const done = counted.filter((st) => st.done >= st.total).length;
  const started = counted.some((st) => st.done > 0) || items.some((it) => previewEntered(it, previewLog(it)));
  if (!started) return "Not started";
  return done === counted.length ? "Completed" : `${done} of ${counted.length} done`;
}
function previewEntered(it, log) {
  const any = (values) => Object.keys(values || {}).some((key) => String(values[key] == null ? "" : values[key]).trim() !== "");
  return any(log.entered) || Object.keys(log.cells || {}).some((i) => any(log.cells[i].entered));
}
function previewTick(it) {
  const status = itemStatus(it, previewLog(it));
  if (!status) return `<span class="preview-tick none" aria-hidden="true"></span>`;
  const done = status.done >= status.total;
  return `<span class="preview-tick${done ? "" : " todo"}" role="img" aria-label="${done ? "Done" : "Not done"}">${done ? "✓" : ""}</span>`;
}
function youtubeId(url) {
  // Any of the links YouTube hands out: watch (with v anywhere in the query), short, embed, shorts, live.
  const m = String(url || "").match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/|v\/))([\w-]{6,})/);
  return m ? m[1] : "";
}
function previewMax(name) {
  const want = String(name || "").toLowerCase();
  const hit = (state.serverRecords || []).find((r) => String((r.exercise && r.exercise.name) || "").toLowerCase() === want);
  return hit && hit.weight != null && hit.weight !== "" ? hit.weight : "";
}
function openPreview(date, index) {
  const startAt = Number.isInteger(index) ? index : null;
  state.preview = {
    date,
    index: startAt == null ? 0 : startAt,
    mode: startAt == null ? "list" : "exercise",
    playing: false
  };
  state.dayMenu = null;
  state.buildPanel = null;
  state.focusDay = date;
  render();
}
function togglePreview() {
  if (state.preview) { state.preview = null; render(); return; }
  openPreview(state.focusDay || APP_TODAY);
}
function shiftPreviewDay(n) {
  if (!state.preview) return;
  const date = addDays(state.preview.date, n);
  state.preview.date = date;
  state.preview.mode = "list";
  state.preview.index = 0;
  state.preview.playing = false;
  state.focusDay = date;
  const weeks = state.viewMode === "week" ? 1 : 4;
  const end = addDays(state.weekStart, weeks * 7 - 1);
  if (date < state.weekStart || date > end) state.weekStart = sundayOf(date);
  render();
}
function previewPickItem(index) {
  if (!state.preview) return;
  state.preview.index = index;
  state.preview.mode = "exercise";
  state.preview.playing = false;
  render();
}
function closePreviewCard() {
  if (!state.preview) return;
  state.preview.mode = "list";
  state.preview.playing = false;
  render();
}
function previewOpenEntry() {
  if (!state.preview) return;
  state.entryAthlete = state.athleteId;
  state.entryDate = state.preview.date;
  state.preview = null;
  goTool("entry");
}
function previewJournal() {
  state.preview = null;
  state.view = "feed";
  state.feedMode = "journal";
  render();
}
function previewMedia() {
  const it = previewCurrent();
  if (!it || !it.videoUrl) { toast("No media on this exercise"); return; }
  state.preview.playing = !state.preview.playing;
  render();
}
function previewCurrent() {
  if (!state.preview) return null;
  const items = previewItems(ensureDay(state.preview.date));
  return items[state.preview.index] || null;
}
function previewHtml() {
  const day = ensureDay(state.preview.date);
  loadPreviewSession(day);
  if (state.preview.mode !== "exercise") return previewListHtml(day);
  return previewExerciseHtml(day);
}
function previewListHtml(day) {
  const items = previewItems(day);
  const questionnaire = items.find((it) => it.type === "questionnaire");
  const head = day.title || (questionnaire ? questionnaire.name : "");
  const count = head && questionnaire && !day.title ? (questionnaire.questions || []).length : items.length;
  const people = buildAthletes().filter((a) => a.id !== "none");
  const followers = previewAthletes();
  const shown = previewAthlete();
  const status = previewStatus(items);
  return `<aside class="preview">
    <div class="preview-scroll">
      <div class="preview-date">
        <button type="button" onclick="shiftPreviewDay(-1)" aria-label="Previous day">‹</button>
        <span>${fmtLong(state.preview.date)}</span>
        <button type="button" onclick="shiftPreviewDay(1)" aria-label="Next day">›</button>
      </div>
      <select class="preview-athlete" aria-label="Athlete" onchange="switchAthlete(this.value)">${people.map((a) => `<option value="${esc(a.id)}" ${a.id === state.athleteId ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>
      ${followers.length > 1 ? `<select class="preview-athlete" aria-label="Whose entries to show" onchange="pickPreviewAthlete(this.value)">${followers.map((a) => `<option value="${a.serverId}" ${shown && a.serverId === shown.serverId ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>` : ""}
      ${items.length && status ? `<div class="preview-status"><span>${followers.length === 1 && targetById(state.athleteId).isCalendar ? esc(shown.name) + ": " : ""}${esc(status)}</span><button type="button" onclick="refreshPreview()" aria-label="Check again for what they logged" title="Check again">↻</button></div>` : ""}
      ${head ? `<div class="preview-sec"><div><strong>${esc(head)}</strong><small>${count} ITEMS</small></div></div>` : ""}
      ${items.map((it, i) => `<button type="button" class="preview-row" onclick="previewPickItem(${i})">
        ${previewTick(it)}
        <span><b>${esc(it.name)}</b><small>${esc(it.type === "questionnaire" ? ((it.questions || []).length + " ITEMS") : scriptLine(it))}</small></span>
      </button>`).join("") || '<div class="hint">No exercises this day</div>'}
    </div>
    <button type="button" class="preview-entry" onclick="previewOpenEntry()">View in Workout Entry →</button>
  </aside>`;
}
function previewExerciseHtml(day) {
  const items = previewItems(day);
  const it = items[state.preview.index];
  if (!it) return previewListHtml(day);
  const log = previewLog(it);
  const max = previewMax(it.name);
  const atStart = state.preview.index <= 0;
  return `<aside class="preview">
    <div class="preview-scroll">
      ${previewMediaBlock(it)}
      ${max !== "" ? `<div class="preview-max">Max: ${esc(max)}</div>` : ""}
      <div class="preview-actions">
        <button type="button" class="act journal" onclick="previewJournal()">JOURNAL</button>
        <button type="button" class="act media" onclick="previewMedia()">MEDIA</button>
      </div>
      <div class="preview-sheet">
        ${previewSheet(it, log)}
      </div>
    </div>
    <div class="preview-nav">
      <button type="button" class="iconbtn" onclick="stepPreview(-1)" ${atStart ? "disabled" : ""} aria-label="Previous exercise">‹</button>
      <button type="button" class="iconbtn" onclick="closePreviewCard()" aria-label="Close preview">✕</button>
      <button type="button" class="iconbtn" onclick="stepPreview(1)" aria-label="Next exercise">›</button>
    </div>
  </aside>`;
}
function previewMediaBlock(it) {
  const yid = youtubeId(it.videoUrl);
  if (it.videoUrl && state.preview.playing) {
    const src = yid
      ? `https://www.youtube-nocookie.com/embed/${yid}?autoplay=1`
      : it.videoUrl;
    const frame = yid
      ? `<iframe src="${esc(src)}" title="${esc(it.name)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`
      : `<video src="${esc(it.videoUrl)}" controls autoplay></video>`;
    return `<div class="preview-vid playing">${frame}</div>`;
  }
  if (it.videoUrl) {
    const thumb = yid ? ` style="background-image:url('https://i.ytimg.com/vi/${esc(yid)}/hqdefault.jpg')"` : "";
    return `<button type="button" class="preview-vid" onclick="previewMedia()"${thumb}>
      <span class="play">▶</span>
      <span class="preview-vid-title">${esc(it.name)}</span>
    </button>`;
  }
  return `<div class="preview-title">${esc(it.name)}</div>`;
}
// One exercise as the athlete has it: their numbers where they entered some, the coach's
// (dimmer) where they have not. There is nothing to press.
function previewSheet(it, log) {
  const who = previewAthlete();
  const status = itemStatus(it, log);
  const done = !!status && status.done >= status.total;
  const badge = !status ? "" : `<div class="preview-state${done ? " done" : ""}">${done ? "✓ Done" : (status.done ? `${status.done} of ${status.total} sets done` : "Not done yet")}</div>`;
  if (it.type === "note") {
    return `<div class="preview-copy">${esc(it.note || "")}</div>`;
  }
  if (it.type === "questionnaire") {
    const qs = itemQuestions(it).map((q, i) => {
      const answer = (log.entered || {})[questionKey(q, i)];
      const has = questionAnswered(q, i, log.entered);
      return questionLine(q, i) + (q.type ? `<div class="preview-answer${has ? "" : " none"}">${has ? esc(answer) : "No answer"}</div>` : "");
    }).join("") || '<div class="hint">No questions</div>';
    return qs + badge;
  }
  if (it.type === "circuit" || isTextOnlyItem(it) || it.type === "video" || it.type === "rest") {
    const text = it.detail || it.note || (it.type === "rest" ? ((it.reps && it.reps[0]) || 60) + "s" : "Complete 1 round");
    const entered = it.type === "circuit" ? (it.props || []).map((prop) => {
      const value = (log.entered || {})[PROP_FIELD[prop]];
      if (!PROP_FIELD[prop] || value == null || String(value).trim() === "") return "";
      return `<div class="preview-answer">${esc(prop === "load" ? unitTitle(entryUnit(who)) : (PROP_LABEL[prop] || prop))}: ${esc(value)}</div>`;
    }).join("") : "";
    return `<div class="preview-copy">${esc(text)}</div>${entered}${badge}`;
  }
  const note = it.note ? `<div class="preview-copy">${esc(it.note)}</div>` : "";
  const detail = it.detail ? `<div class="preview-copy">${esc(it.detail)}</div>` : "";
  const cols = entryColumns(it, who);
  const rows = Array.from({ length: Math.max(1, it.sets || 1) }, (_, i) => {
    const cell = (log.cells && log.cells[i]) || {};
    const entered = cell.entered || {};
    const values = cols.map(([field]) => {
      const typed = entered[field] != null && String(entered[field]).trim() !== "";
      const value = typed ? entered[field] : prescribedEntry(it, field, i);
      return `<td><span class="preview-box${typed ? " typed" : ""}">${esc(value)}</span></td>`;
    }).join("");
    return `<tr><td>${cell.done ? `<span class="set-check" aria-label="Set ${i + 1} done">✓</span>` : i + 1}</td>${values}</tr>`;
  }).join("");
  const head = `<tr><th>SET</th>${cols.map(([, label]) => `<th>${esc(String(label).replace(/^[^(]*/, (word) => word.toUpperCase()))}</th>`).join("")}</tr>`;
  const hint = previewEntered(it, log) ? "" : `<div class="preview-hint">Showing what is prescribed. Nothing entered yet.</div>`;
  return `${note}${detail}<div class="preview-scroll-x"><table class="preview-sets">${head}${rows}</table></div>${hint}${badge}`;
}
function stepPreview(d) {
  if (!state.preview) return;
  const items = previewItems(ensureDay(state.preview.date));
  if (!items.length) return;
  const next = state.preview.index + d;
  if (next < 0) return;
  if (next >= items.length) {
    state.preview.mode = "list";
    state.preview.playing = false;
    render();
    return;
  }
  state.preview.index = next;
  state.preview.mode = "exercise";
  state.preview.playing = false;
  render();
}
function completeItem(date, id) {
  const it = findItem(date, id);
  const key = state.athleteId + ":" + date + ":" + id;
  state.logs[key] = { done: true, sets: it.sets, reps: it.reps.slice(), loads: it.loads.slice() };
  toast("Completed " + it.name);
  render();
}

// Undo and redo trade the whole calendar for the copy on the other stack. Each one is written
// into the action history with the days it changed, and those days save like any other edit.
function stepHistory(from, to, verb, done) {
  if (!from.length) return false;
  const prev = from.pop();
  if (!prev) return false;
  let restored;
  try { restored = JSON.parse(prev); } catch (err) { return false; }
  const before = state.calendars;
  to.push(JSON.stringify(before));
  if (to.length > UNDO_STEPS) to.shift();
  state.calendars = restored;
  state.editor = null;
  state.chainBox = null;
  const days = Array.from(new Set(markCalendarDiff(before, restored)));
  const where = !days.length ? "" : days.length <= 3 ? " on " + days.map(fmtDayShort).join(", ") : " on " + days.length + " days";
  noteHist(verb + " a change" + where);
  toast(done);
  render();
  return true;
}
function undo() {
  return stepHistory(state.undo, state.redo, "Undid", "Undone");
}
function redo() {
  return stepHistory(state.redo, state.undo, "Redid", "Redone");
}

function importedDataPanel(day) {
  const items = (day && day.items) || [];
  const logs = ((state.openSession && state.openSession.set_logs) || []).filter((log) => setLogTouched(log));
  const rows = logs.map((log) => {
    const item = items.find((it) => it.weId === log.workout_exercise_id);
    return `<tr><td>${esc((item && item.name) || "Exercise")}</td><td class="num">${esc(log.set_number)}</td><td class="num">${esc(log.weight)}</td><td class="num">${esc(log.reps)}</td></tr>`;
  }).join("");
  if (!rows) return "";
  return `<section class="ui-card"><div class="ui-card-head plain"><h2 class="ui-card-title">Logged sets</h2></div>
    <div class="ui-table-wrap"><table class="ui-table"><thead><tr><th>Exercise</th><th class="num">Set</th><th class="num">${esc(unitTitle(entryUnit()))}</th><th class="num">Reps</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}
function queueCoachEntrySession() {
  if (state.role === "athlete") return;
  const who = state.entryAthlete;
  const date = state.entryDate;
  const key = (who || "") + ":" + date;
  if (state.coachSessionFor === key) return;
  state.coachSessionFor = key;
  state.openSession = null;
  const ready = state.calendarLoaded[who] ? ensureCalendarRange(who, date) : loadCalendarSchedule(who, date);
  Promise.resolve(ready).then(() => {
    if (state.coachSessionFor === key) loadCoachEntrySession();
  });
}
async function loadCoachEntrySession() {
  if (state.role === "athlete") return;
  const who = state.entryAthlete;
  const date = state.entryDate;
  const key = (who || "") + ":" + date;
  const person = ATHLETES.find((a) => a.id === who) || buildAthletes().find((a) => a.id === who && !a.isGroup);
  const day = who ? (state.calendars[who] || {})[date] : null;
  if (!person || !person.serverId || !day || !day.savedWorkoutId) return;
  state.coachSessionLoading = key;
  renderSoon();
  try {
    const session = await api("GET", "/api/sessions/active/" + day.savedWorkoutId + "?user_id=" + person.serverId);
    if (state.coachSessionFor !== key) return;
    state.openSession = session;
    hydrateEntryLogs(date, who, day);
  } catch (err) {
    console.error(err);
    if (state.coachSessionFor === key) toast(isOffline(err) ? OFFLINE_MESSAGE : "Could not load this athlete's sets");
  } finally {
    if (state.coachSessionLoading === key) state.coachSessionLoading = null;
  }
  render();
}
function entryHasWorkout(aid, date) {
  if (state.role === "athlete") {
    const saved = savedDay(date);
    return !!(saved && saved.items && saved.items.length);
  }
  const day = (state.calendars[aid] || {})[date];
  return !!(day && day.items && day.items.length);
}
// ---- How far along each day is: the dots on the week strip and the month beside it ----
// done: all of it is ticked off. partial: some of it. missed: a past workout with nothing ticked.
// todo: nothing ticked, and nothing missed (today, a day to come, or only a questionnaire).
const ENTRY_DOT_WORD = { done: "completed", partial: "started", missed: "missed", todo: "scheduled" };
const ENTRY_PROGRESS_MS = 60000;
function entryPersonId(aid) {
  const me = state.auth && state.auth.user;
  if (state.role === "athlete") return state.serverUserId || (me && me.id) || null;
  const person = buildAthletes().find((a) => a.id === aid && !a.isGroup) || ATHLETES.find((a) => a.id === aid);
  return (person && person.serverId) || null;
}
// The month grid runs in whole weeks, so it holds the week strip of any day in the month.
function entryMonthSpan(month) {
  const start = sundayOf(month + "-01");
  return { start, end: addDays(sundayOf(addDays(shiftMonth(month, 1) + "-01", -1)), 6) };
}
function entryMonthShown() {
  const own = state.entryDate.slice(0, 7);
  return state.entryMonth && state.entryMonth.at === state.entryDate ? state.entryMonth.month : own;
}
function shiftEntryMonth(n) {
  // Picking a day brings the calendar back to that day's month.
  state.entryMonth = { at: state.entryDate, month: shiftMonth(entryMonthShown(), n) };
  render();
}
function wantEntryProgress(aid, month) {
  const userId = entryPersonId(aid);
  if (!userId) return;
  if (!state.entryProgress || state.entryProgress.userId !== userId) state.entryProgress = { userId, asked: {}, read: {}, days: {}, live: {} };
  const book = state.entryProgress;
  // Read again after a minute, so a coach watching a session sees it move.
  if (book.asked[month] && Date.now() - book.asked[month] < ENTRY_PROGRESS_MS) return;
  book.asked[month] = Date.now();
  const span = entryMonthSpan(month);
  api("GET", "/api/athletes/" + userId + "/progress?start=" + span.start + "&end=" + span.end).then((rows) => {
    if (state.entryProgress !== book) return;
    Object.keys(book.days).forEach((date) => { if (date >= span.start && date <= span.end) delete book.days[date]; });
    (rows || []).forEach((row) => { book.days[row.date] = row; });
    // What was just read is newer than what this page last saw of a day it has since left.
    Object.keys(book.live).forEach((date) => { if (date !== state.entryDate && date >= span.start && date <= span.end) delete book.live[date]; });
    book.read[month] = true;
    renderQuiet();
  }).catch((err) => console.error(err));
}
// The open day is counted from what is on the page, so its dot moves with each tick.
function noteEntryProgress(aid, date, items, statuses, workoutId) {
  const book = state.entryProgress;
  const session = state.openSession;
  if (!book || !session || !workoutId || session.workout_id !== workoutId || !items.length) return;
  book.live[date] = {
    items_total: statuses.length,
    items_done: statuses.filter((st) => st.done >= st.total).length,
    started: statuses.some((st) => st.done > 0),
    questions_only: items.some((it) => it.type === "questionnaire") && items.every((it) => ["questionnaire", "note", "break"].indexOf(it.type) >= 0)
  };
}
function entryDayState(aid, date) {
  const book = state.entryProgress;
  const row = book && book.userId === entryPersonId(aid) ? (book.live[date] || book.days[date]) : null;
  if (!row) return entryHasWorkout(aid, date) ? "todo" : "none";
  if (row.items_total > 0 && row.items_done >= row.items_total) return "done";
  if (row.started || row.items_done > 0) return "partial";
  return date < APP_TODAY && row.items_total > 0 && !row.questions_only ? "missed" : "todo";
}
function entryDot(st) {
  return st === "none" ? "" : `<i class="entry-dot ${st}" aria-hidden="true"></i>`;
}
function entryMonthCard(aid, pick) {
  const month = entryMonthShown();
  const span = entryMonthSpan(month);
  const cells = [];
  for (let d = span.start; d <= span.end; d = addDays(d, 1)) {
    const st = entryDayState(aid, d);
    const cls = ["entry-cal-day", d.slice(0, 7) === month ? "" : "out", d === APP_TODAY ? "today" : "", d === state.entryDate ? "on" : ""].filter(Boolean).join(" ");
    cells.push(`<button type="button" class="${cls}" aria-label="${esc(fmtShort(d) + (st === "none" ? "" : ", workout " + ENTRY_DOT_WORD[st]))}"${d === state.entryDate ? ' aria-current="date"' : ""} onclick="${pick.replace("$D", d)}">${+d.slice(8)}${entryDot(st)}</button>`);
  }
  return `<section class="ui-card entry-cal"><div class="ui-card-head plain">
      <h2 class="ui-card-title">${MINI_CAL_MONTHS[+month.slice(5) - 1]} ${month.slice(0, 4)}</h2>
      <div class="ui-inline"><button class="btn btn-ghost btn-icon" type="button" aria-label="Previous month" onclick="shiftEntryMonth(-1)">‹</button><button class="btn btn-ghost btn-icon" type="button" aria-label="Next month" onclick="shiftEntryMonth(1)">›</button></div>
    </div><div class="ui-card-body">
      <div class="entry-cal-grid">${["S", "M", "T", "W", "T", "F", "S"].map((d) => `<span class="dow" aria-hidden="true">${d}</span>`).join("")}${cells.join("")}</div>
      <div class="entry-legend">${[["done", "Completed"], ["partial", "Started"], ["missed", "Missed"], ["todo", "Scheduled"]].map(([st, word]) => `<span>${entryDot(st)}${word}</span>`).join("")}</div>
    </div></section>`;
}
function entryWeekStrip(aid, pick) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(sundayOf(state.entryDate), i));
  const go = (d) => pick.replace("$D", d);
  return `<div class="entry-week">
    <button class="btn btn-ghost btn-icon" type="button" aria-label="Previous week" onclick="${go(addDays(state.entryDate, -7))}">‹</button>
    <div class="entry-days">${days.map((d) => {
      const dt = new Date(d + "T12:00:00");
      const st = entryDayState(aid, d);
      const cls = ["entry-day", d === state.entryDate ? "on" : "", d === APP_TODAY ? "today" : ""].filter(Boolean).join(" ");
      return `<button class="${cls}" type="button" aria-label="${esc(fmtShort(d) + (st === "none" ? "" : ", workout " + ENTRY_DOT_WORD[st]))}" onclick="${go(d)}"><span>${dt.toLocaleDateString("en-US", { weekday: "short" })}</span><b>${dt.getDate()}</b>${entryDot(st)}</button>`;
    }).join("")}</div>
    <button class="btn btn-ghost btn-icon" type="button" aria-label="Next week" onclick="${go(addDays(state.entryDate, 7))}">›</button>
  </div>`;
}
function entryPageHtml(o) {
  const items = o.items || [];
  const statuses = items.map((it) => entryItemStatus(o.aid, state.entryDate, it)).filter(Boolean);
  const finished = statuses.filter((st) => st.done >= st.total).length;
  wantEntryProgress(o.aid, state.entryDate.slice(0, 7));
  wantEntryProgress(o.aid, entryMonthShown());
  if (!o.loading) noteEntryProgress(o.aid, state.entryDate, items, statuses, o.workoutId);
  const summary = o.summary;
  const unit = o.unit || "kg";
  // Until the saved sets arrive, the list would read as not started, so it says it is loading
  // and takes no input: a set typed now would have no session to save to.
  const progress = o.loading
    ? `<span class="ui-badge entry-loading">Loading sets…</span>`
    : statuses.length
      ? `<span class="ui-badge${finished === statuses.length ? " green" : ""}">${finished} of ${statuses.length} done</span>`
      : "";
  return `<section class="stage ui-page light-page entry-page" id="${o.id || "workout-entry"}"><div class="ui-wrap">
    <header class="ui-head">
      <div class="ui-person">${uiAvatar(o.name, "lg")}<div class="who">
        <div class="ui-kicker">Workout entry</div>
        <h1 class="ui-title">${esc(o.name)}</h1>
      </div></div>
      <div class="ui-actions">${o.actions || ""}</div>
    </header>
    ${o.picker || ""}
    <section class="ui-card">${entryWeekStrip(o.aid, o.pick)}</section>
    <div class="ui-grid side">
      <section class="ui-card">
        <div class="ui-card-head">
          <div><h2 class="ui-card-title">${esc(o.title)}</h2><p class="ui-card-sub">${esc(fmtLong(state.entryDate))}</p></div>
          ${progress}
        </div>
        <div class="entry-list${o.loading ? " is-loading" : ""}"${o.loading ? ' aria-busy="true"' : ""}>${o.listHtml || (o.loading ? "" : `<div class="ui-empty"><b>Rest day</b>Nothing is scheduled for this day.</div>`)}</div>
        ${o.noteHtml ? `<div class="ui-card-foot">${o.noteHtml}</div>` : ""}
      </section>
      <div class="ui-stack">
        <section class="ui-card">
          <div class="ui-card-head plain"><h2 class="ui-card-title">Session summary</h2></div>
          <div class="ui-card-body"><div class="ui-stats compact">
            <div class="ui-stat"><div class="label">Sets done</div><div class="value">${summary.sets}</div></div>
            <div class="ui-stat"><div class="label">Total reps</div><div class="value">${summary.reps}</div></div>
            <div class="ui-stat"><div class="label">Tonnage (${esc(unit)})</div><div class="value">${Math.round(summary.tonnage)}</div></div>
            <div class="ui-stat"><label class="label" for="session-minutes">Duration</label>${durationField(items)}</div>
          </div></div>
        </section>
        ${entryMonthCard(o.aid, o.pick)}
        ${entryPrPanel(o.aid, items)}
        ${o.extra || ""}
      </div>
    </div>
  </div></section>`;
}
// Optional minutes the athlete says the workout took. Saved on the session; blank clears it.
function durationField(items) {
  const session = state.openSession;
  if (!session || !(items || []).length) return `<div class="value">—</div>`;
  const value = session.duration_minutes == null ? "" : session.duration_minutes;
  return `<div class="duration-field"><input id="session-minutes" type="number" min="1" max="600" step="1" inputmode="numeric" placeholder="—" aria-label="Workout duration in minutes" data-focus="session-minutes" value="${esc(value)}" onchange="saveSessionDuration(this.value)"><span>min</span></div>`;
}
async function saveSessionDuration(raw) {
  const session = state.openSession;
  if (!session) return;
  const text = String(raw || "").trim();
  const minutes = text === "" ? null : Math.round(Number(text));
  if (minutes != null && !(minutes >= 1 && minutes <= 600)) {
    toast("Enter minutes between 1 and 600, or leave it blank");
    render();
    return;
  }
  if (minutes === (session.duration_minutes == null ? null : session.duration_minutes)) return;
  try {
    const saved = await api("PUT", "/api/sessions/" + session.id + "/duration", { minutes });
    session.duration_minutes = saved.duration_minutes;
  } catch (err) {
    toast(err.message || "Could not save the duration");
  }
  render();
}
function queueEntryBests(userId) {
  if (!userId || state.entryBestsFor === userId) return;
  state.entryBestsFor = userId;
  api("GET", "/api/personal-bests?user_id=" + userId)
    .then((rows) => { state.personalBests = rows || []; renderSoon(); })
    .catch((err) => console.error(err));
}
// Lifts on this day whose best-ever set was logged on this day.
function entryPrPanel(aid, items) {
  const person = buildAthletes().find((a) => a.id === aid) || ATHLETES.find((a) => a.id === aid);
  const me = state.auth && state.auth.user;
  const userId = (person && person.serverId) || (state.role === "athlete" && me ? me.id : null);
  queueEntryBests(userId);
  const names = new Set((items || []).map((it) => String(it.name || "").toLowerCase()));
  const prs = (state.personalBests || []).filter((pb) => pb.user_id === userId && pb.date === state.entryDate && names.has(String(pb.exercise_name).toLowerCase()));
  const body = prs.length
    ? prs.map((pb) => `<div class="ui-list-row"><span class="strong">${esc(pb.exercise_name)}</span><span class="ui-badge green">${fmtLoad(pb.weight)} ${esc(normalizeUnit(pb.load_unit))}${pb.reps ? " × " + fmtLoad(pb.reps) : ""}</span></div>`).join("")
    : `<p class="ui-hint">No new PRs in this session yet.</p>`;
  return `<section class="ui-card"><div class="ui-card-head plain"><h2 class="ui-card-title">New PRs</h2></div><div class="ui-card-body">${body}</div></section>`;
}
function entryView() {
  if (state.role === "athlete") return athleteEntryView();
  queueCoachEntrySession();
  const who = state.entryAthlete;
  const athleteObj = ATHLETES.find((a) => a.id === who) || buildAthletes().find((a) => a.id === who && !a.isGroup);
  if (!athleteObj) {
    return `<section class="stage ui-page light-page entry-page"><div class="ui-wrap narrow">
      ${uiHead("Workout entry", "Pick an athlete", "Log sets for an athlete, or check what they have logged.", "")}
      <section class="ui-card"><div class="ui-card-body">${athletePicker()}</div></section>
    </div></section>`;
  }
  const activeWho = athleteObj.id;
  const day = ensureDay(state.entryDate, activeWho);
  const actions = `${unitSelect(activeWho)}
    <span class="ui-pop-anchor"><button class="btn btn-secondary" type="button" onclick="state.entryOpen=!state.entryOpen;render()">Switch athlete</button>
      ${state.entryOpen ? `<div class="ui-pop" style="left:auto;right:0">${athletePicker()}</div>` : ""}</span>
    <button class="btn btn-secondary" type="button" onclick="window.print()">Print</button>
    <button class="btn btn-primary" type="button" onclick="state.view='build';state.athleteId='${esc(activeWho)}';state.weekStart=sundayOf('${state.entryDate}');render()">Open calendar</button>`;
  return entryPageHtml({
    aid: activeWho,
    name: athleteObj.name,
    title: day.title || (day.items.length ? "Workout" : "Rest"),
    items: day.items,
    workoutId: day.savedWorkoutId,
    listHtml: entryListHtml(activeWho, state.entryDate, day.items),
    pick: "state.entryDate='$D';render()",
    actions,
    unit: normalizeUnit(athleteObj.load_unit),
    loading: state.coachSessionLoading === (activeWho + ":" + state.entryDate) || (!day.hydrated && !!state.calendarLoading[activeWho]),
    summary: summarize(activeWho, state.entryDate, day.items),
    extra: importedDataPanel(day)
  });
}
function athleteEntryView() {
  wantMyRange(sundayOf(state.entryDate), addDays(sundayOf(state.entryDate), 6));
  const who = { id: ownAthleteId(), name: viewedAthleteName() };
  state.entryAthlete = who.id;
  const saved = savedDay(state.entryDate);
  const day = saved ? {
    title: saved.title || "Workout",
    workoutId: saved.workoutId,
    items: (saved.items || []).map((it, i) => Object.assign({}, it, { id: it.id || ("wx" + (it.weId || i)) }))
  } : { title: "Rest", items: [], workoutId: null };
  return entryPageHtml({
    id: "workout-entry",
    aid: who.id,
    name: who.name,
    title: day.items.length ? (day.title || "Workout") : "Rest",
    items: day.items,
    workoutId: day.workoutId,
    listHtml: entryListHtml(who.id, state.entryDate, day.items, "athlete"),
    pick: "selectEntryDate('$D')",
    actions: `${unitSelect(who.id)}
      <button class="btn btn-secondary hide-phone" type="button" onclick="window.print()">Print</button>
      <button class="btn btn-primary hide-phone" type="button" onclick="go('mine')">My schedule</button>`,
    unit: entryUnit(),
    loading: !!state.sessionLoading,
    summary: summarize(who.id, state.entryDate, day.items),
    noteHtml: ownAthleteSession() && day.workoutId ? noteForm(day.workoutId) : "",
    extra: importedDataPanel(day)
  });
}
function athletePicker() {
  const q = (state.athQ || "").toLowerCase();
  const list = ATHLETES.filter((a) => !q || a.name.toLowerCase().includes(q));
  return `<div class="ui-search" style="margin-bottom:6px"><input class="input" placeholder="Search athletes" aria-label="Search athletes" data-focus="ath-search" value="${esc(state.athQ || "")}" oninput="state.athQ=this.value;render()"></div>
    ${list.map((a) => `<button class="opt" type="button" onclick="pickAthlete('${a.id}')">${uiAvatar(a.name)} ${esc(a.name)}</button>`).join("") || `<p class="ui-hint" style="padding:8px">No athletes yet. Add athletes in Manage Users.</p>`}
    <label class="ui-check" style="padding:8px"><input type="checkbox" ${state.showHidden ? "checked" : ""} onchange="state.showHidden=this.checked"> Show workouts hidden from athletes</label>`;
}
function pickAthlete(id) {
  state.entryAthlete = id;
  state.entryOpen = false;
  const person = ATHLETES.find((a) => a.id === id);
  const calendar = person && person.serverId ? calendarForAthlete(person.serverId) : null;
  state.athleteId = calendar ? calendar.id : id;
  render();
  loadCalendarSchedule(id);
  if (calendar) loadCalendarSchedule(calendar.id);
}
const PROP_FIELD = {
  load: "w", rest: "rest", restRep: "restRep", distance: "distance",
  tempo: "tempo", velocity: "velocity", power: "power", pct: "pct", intensity: "intensity"
};
function asksForWeight(it) {
  return !!it && (it.type || "lift") === "lift" && !it.completionOnly;
}
// In the units of the person Workout Entry is open for, or of `who`.
function entryColumns(it, who) {
  if (!it || it.type === "circuit" || it.type === "note" || it.type === "questionnaire" || it.type === "break" || it.type === "rest" || it.type === "video") return [];
  const cols = [];
  // One column for each measure the coach tracks: reps, time, distance.
  doseKeys(it).forEach((key) => {
    if (key === "reps") cols.push(["r", repsWord(it)]);
    else if (key === "time") cols.push(["time", "Time (s)"]);
    else cols.push(["distance", "Distance (" + distanceAbbr(entryDistanceUnit(who)) + ")"]);
  });
  // Weight is offered on every lift. It only becomes required when the coach adds Load.
  // A completion-only lift never asks for a weight.
  if (asksForWeight(it)) cols.push(["w", unitTitle(entryUnit(who))]);
  (it.props || []).forEach((key) => {
    const field = PROP_FIELD[key];
    if (!field || cols.some((col) => col[0] === field)) return;
    if (key === "load" && !asksForWeight(it)) return;
    let label = PROP_LABEL[key] || key;
    if (key === "load") label = unitTitle(entryUnit(who));
    else if (key === "rest") label = "Rest (s)";
    else if (key === "restRep") label = "Rest/Rep (s)";
    else if (key === "distance") label = "Distance (" + distanceAbbr(entryDistanceUnit(who)) + ")";
    else if (key === "intensity") label = intensityLabel(it.intensityKind);
    cols.push([field, label]);
  });
  return cols;
}
// The measure a set is counted by. Its value is also saved as the set's reps, as it always was.
function primaryEntryField(it) {
  const keys = doseKeys(it);
  if (!keys.length || keys[0] === "reps") return "r";
  return keys[0];
}
// Whether a box holds an answer. A zero is an answer only for weight: a bodyweight set is
// logged at 0, while 0 reps or 0 seconds is a set not done yet.
function countsAsEntered(value, field) {
  if (value == null) return false;
  const text = String(value).trim();
  if (!text) return false;
  const num = Number(text);
  if (!Number.isNaN(num) && num === 0) return field === "w";
  return true;
}
// What the athlete has to fill in for a set to count as done. Intensity (RPE and the like) is
// never one of them: the coach's number stands unless the athlete changes it.
function requiredEntryFields(it) {
  const lift = !!it && (it.type || "lift") === "lift";
  return ((it && it.props) || []).filter((key) => {
    if (key === "intensity") return false;
    if (lift && key === "distance") return false;
    if (key === "load" && lift && it.completionOnly) return false;
    return true;
  }).map((key) => PROP_FIELD[key]).filter(Boolean);
}
function isIntensityRange(value) {
  return /^\s*\d+(\.\d+)?\s*%?\s*(-|\u2013|\u2014|to)\s*\d+(\.\d+)?\s*%?\s*$/i.test(String(value == null ? "" : value));
}
// What an entry box starts with. A prescribed range such as RPE 5-7 is a target, not an
// answer, so the box starts empty and the athlete types the number they hit.
function prefillEntry(it, field, index) {
  const prescribed = prescribedEntry(it, field, index);
  if (field === "intensity" && isIntensityRange(prescribed)) return "";
  return prescribed;
}
function setIsComplete(it, entered) {
  const fields = requiredEntryFields(it);
  if (!fields.length) return false;
  return fields.every((field) => countsAsEntered(entered && entered[field], field));
}
// With nothing required, a set is done once the athlete enters any value in it (or completes
// every set at once, which is the tick).
function cellDone(it, entered, ticked) {
  if (requiredEntryFields(it).length) return setIsComplete(it, entered);
  return !!ticked || entryColumns(it).some(([col]) => countsAsEntered(entered && entered[col], col));
}
function prescribedEntry(it, field, index) {
  const i = index || 0;
  if (field === "r") return (it.reps && (it.reps[i] != null ? it.reps[i] : it.reps[0])) || "";
  if (field === "w") return (it.loads && (it.loads[i] != null ? it.loads[i] : it.loads[0])) || "";
  const map = {
    rest: "rests", restRep: "restReps", distance: "distances", time: "times", tempo: "tempos",
    velocity: "velocities", power: "powers", pct: "pcts", intensity: "intensities"
  };
  const arr = it[map[field]] || [];
  return arr[i] != null && arr[i] !== "" ? arr[i] : (arr[0] || "");
}
function shownEntry(entered, field, prescribed) {
  if (entered && Object.prototype.hasOwnProperty.call(entered, field)) return entered[field];
  return prescribed == null ? "" : prescribed;
}
function vimeoId(url) {
  const m = String(url || "").match(/vimeo\.com\/(?:video\/)?(\d+)/);
  return m ? m[1] : "";
}
function mediaKind(url) {
  const youtube = youtubeId(url);
  if (youtube) return { kind: "youtube", id: youtube };
  const vimeo = vimeoId(url);
  if (vimeo) return { kind: "vimeo", id: vimeo };
  return null;
}
function playAthleteVideo(key) {
  state.playingVideo = key;
  render();
}
function athletePlayerHtml(it) {
  if (!it || it.type === "circuit" || !it.videoUrl) return "";
  const media = mediaKind(it.videoUrl);
  if (!media) return "";
  const key = "vid:" + (it.id || it.weId || media.id);
  if (state.playingVideo !== key) {
    return `<button type="button" class="athlete-player" onclick="playAthleteVideo('${esc(key)}');event.stopPropagation()">▶ Play</button>`;
  }
  const src = media.kind === "youtube"
    ? `https://www.youtube-nocookie.com/embed/${media.id}?autoplay=1`
    : `https://player.vimeo.com/video/${media.id}?autoplay=1`;
  return `<div class="athlete-player playing"><iframe src="${esc(src)}" title="${esc(it.name || "Exercise")}" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen></iframe></div>`;
}
function entryItemById(date, itemId) {
  const pools = [];
  if (state.role === "athlete") {
    const saved = savedDay(date);
    if (saved) pools.push(saved.items || []);
  }
  const who = state.entryAthlete || state.athleteId;
  if (who && state.calendars[who] && state.calendars[who][date]) pools.push(state.calendars[who][date].items || []);
  for (let p = 0; p < pools.length; p++) {
    const found = pools[p].find((it) => it.id === itemId || ("wx" + it.weId) === itemId);
    if (found) return found;
  }
  return null;
}
function entryListHtml(aid, date, items, audience) {
  const list = items || [];
  const lock = state.role === "athlete" ? lockedItems(aid, date, list) : { ids: new Set(), waiting: null };
  let told = false;
  let html = "";
  let index = 0;
  while (index < list.length) {
    const it = list[index];
    if (!told && lock.ids.has(it.id)) {
      told = true;
      html += `<div class="entry-lock" role="status">🔒 Finish ${esc(lock.waiting.name)} to unlock the rest of this workout.</div>`;
    }
    if (it.chainInstance) {
      const instance = it.chainInstance;
      const group = [];
      while (index < list.length && list[index].chainInstance === instance) {
        group.push(list[index]);
        index += 1;
      }
      html += chainEntryHtml(aid, date, group, audience || (state.role === "athlete" ? "athlete" : "coach"), lock.ids);
    } else {
      html += entryItem(aid, date, it, lock.ids.has(it.id));
      index += 1;
    }
  }
  return html;
}
function chainEntryHtml(aid, date, group, audience, lockedIds) {
  const head = group[0];
  const open = chainIsOpen(head, audience);
  const instance = esc(head.chainInstance);
  const letter = head.letter ? `<span class="letter" style="background:${LETTER_COLOR[head.letter] || "#999"}">${esc(head.letter)}</span>` : "";
  const shut = (it) => !!(lockedIds && lockedIds.has(it.id));
  const body = open ? group.map((it) => entryItem(aid, date, it, shut(it))).join("") + (group.some(shut) ? "" : chainCompleteButton(aid, date, group)) : "";
  return `<div class="chain-block${open ? "" : " is-collapsed"}${group.every(shut) ? " is-locked" : ""}">
    <div class="chain-head">
      <button type="button" class="chain-fold" aria-label="${open ? "Collapse chain" : "Expand chain"}" onclick="toggleChainOpen('${date}','${instance}','${audience}', event)">${open ? "▾" : "▸"}</button>
      ${letter}
      <button type="button" class="chain-title" onclick="toggleChainOpen('${date}','${instance}','${audience}', event)">${esc(head.chainName || "Chain")}</button>
    </div>
    ${body}
  </div>`;
}
function athleteScheduleHtml(date, items) {
  const list = items || [];
  let html = "";
  let index = 0;
  while (index < list.length) {
    const it = list[index];
    if (it.chainInstance) {
      const instance = it.chainInstance;
      const group = [];
      while (index < list.length && list[index].chainInstance === instance) {
        group.push(list[index]);
        index += 1;
      }
      const head = group[0];
      const open = chainIsOpen(head, "athlete");
      const members = open ? group.map((row) => `<div class="ex"><div class="ex-main"><div class="ex-name">${esc(row.name)}</div><div class="ex-sub">${esc(scriptLine(row))}</div></div></div>`).join("") : "";
      html += `<div class="chain-block${open ? "" : " is-collapsed"}" onclick="event.stopPropagation()">
        <div class="ex chain-head" onclick="toggleChainOpen('${date}','${esc(instance)}','athlete', event)">${letterBadge(head.letter)}<div class="ex-main"><div class="ex-name">${esc(head.chainName || "Chain")}</div><div class="ex-sub">${esc(chainSubline(group))}</div></div><button type="button" class="chain-fold" aria-label="${open ? "Collapse chain" : "Expand chain"}" onclick="toggleChainOpen('${date}','${esc(instance)}','athlete', event)">${open ? "▾" : "▸"}</button></div>
        ${open ? `<div class="chain-members">${members}</div>` : ""}
      </div>`;
    } else if (it.type === "note") {
      html += `<div class="ex ex-note"><div class="ex-main"><div class="ex-note-text">${esc(String(it.note || "").trim() || it.name || "Note")}</div></div></div>`;
      index += 1;
    } else {
      html += `<div class="ex">${letterBadge(it.letter)}<div class="ex-main"><div class="ex-name">${esc(it.name)}</div><div class="ex-sub">${esc(scriptLine(it))}</div></div></div>`;
      index += 1;
    }
  }
  return html;
}
// Each question takes its own kind of answer. The questionnaire is complete once every one has an answer.
function questionKey(q, index) {
  return q.id ? "q" + q.id : "p" + index;
}
function questionAnswered(q, index, entered) {
  const value = (entered || {})[questionKey(q, index)];
  return String(value == null ? "" : value).trim() !== "";
}
function requiredQuestions(it) {
  return itemQuestions(it).map((q, i) => ({ q, i })).filter((row) => row.q.type && row.q.required !== false);
}
function questionnaireDone(it, entered) {
  const qs = itemQuestions(it);
  if (!qs.some((q) => q.type)) return false;
  const required = requiredQuestions(it);
  // With every question optional, any answer finishes it. So does its Complete button.
  if (!required.length) return qs.some((q, i) => q.type && questionAnswered(q, i, entered));
  return required.every((row) => questionAnswered(row.q, row.i, entered));
}
function questionnaireEntryHtml(aid, date, it) {
  const key = aid + ":" + date + ":" + it.id;
  const log = state.logs[key] || {};
  const entered = log.entered || {};
  const qs = itemQuestions(it);
  const typed = qs.some((q) => q.type);
  const done = !!log.done;
  const call = (qk, value) => `answerQuestion('${key}','${qk}',${value},'${date}','${it.id}',${it.weId || 0})`;
  const rows = qs.map((q, i) => {
    const qk = questionKey(q, i);
    const value = entered[qk] == null ? "" : String(entered[qk]);
    const choice = (label) => `<button type="button" class="${value === String(label) ? "on" : ""}" aria-pressed="${value === String(label) ? "true" : "false"}" onclick="${call(qk, "'" + label + "'")}">${label}</button>`;
    let answer = "";
    if (q.type === "scale") {
      const [low, high] = scaleRange(q);
      const ends = q.low || q.high ? `<div class="q-ends"><span>${q.low ? esc(low + " = " + q.low) : ""}</span><span>${q.high ? esc(high + " = " + q.high) : ""}</span></div>` : "";
      answer = (high - low < SCALE_BUTTONS_MAX
        ? `<div class="q-choices q-scale" role="group" aria-label="${esc(q.text)}: ${low} to ${high}">${Array.from({ length: high - low + 1 }, (_, n) => choice(low + n)).join("")}</div>`
        : `<input class="q-number" type="number" step="1" min="${low}" max="${high}" ${low >= 0 ? 'inputmode="numeric"' : ""} aria-label="${esc(q.text)}: ${low} to ${high}" data-focus="ans-${it.id}-${qk}" placeholder="${low} to ${high}" value="${esc(value)}" onchange="${call(qk, "scaleAnswer(this.value," + low + "," + high + ")")}">`) + ends;
    }
    else if (q.type === "yes_no") answer = `<div class="q-choices" role="group" aria-label="${esc(q.text)}">${choice("Yes")}${choice("No")}</div>`;
    else if (q.type === "text") answer = `<textarea rows="2" aria-label="${esc(q.text)}" data-focus="ans-${it.id}-${qk}" placeholder="Type your answer" onchange="${call(qk, "this.value")}">${esc(value)}</textarea>`;
    const optional = q.type && q.required === false ? ` <span class="q-optional">Optional</span>` : "";
    return `<div class="q-item"><div class="q-text">${i + 1}. ${esc(q.text)}${optional}</div>${q.note ? `<div class="q-note">${esc(q.note)}</div>` : ""}${answer}</div>`;
  }).join("") || `<div class="hint">No questions.</div>`;
  const foot = typed && requiredQuestions(it).length
    ? (done ? `<div class="q-status done">✓ Complete</div>` : `<div class="hint">${qs.some((q) => q.type && q.required === false) ? "Answer every question not marked optional to complete this." : "Answer every question to complete this."}</div>`)
    : `<button type="button" class="complete${done ? " done" : ""}" aria-pressed="${done ? "true" : "false"}" onclick="toggleExerciseComplete('${key}','${date}','${it.id}',${it.weId || 0})">${done ? "✓ Completed" : "✓ Complete"}</button>`;
  return `<div class="circuit-entry q-entry">${athletePlayerHtml(it)}${rows}${foot}</div>`;
}
// A typed scale answer: a whole number in the range, or null for one that is not.
function scaleAnswer(value, low, high) {
  const text = String(value == null ? "" : value).trim();
  if (!text) return "";
  const number = Number(text);
  return Number.isInteger(number) && number >= low && number <= high ? String(number) : null;
}
function answerQuestion(key, qk, value, date, itemId, weId) {
  if (value === null) { toast("Enter a whole number in the range shown"); render(); return; }
  const log = state.logs[key] || (state.logs[key] = { cells: {}, hydrated: true, entered: {} });
  log.hydrated = true;
  log.entered = Object.assign({}, log.entered || {});
  log.entered[qk] = value;
  const it = entryItemById(date, itemId);
  // One with only optional questions stays complete when an answer is cleared again.
  log.done = !!(it && (questionnaireDone(it, log.entered) || (log.done && !requiredQuestions(it).length)));
  if (weId && state.openSession && (state.role === "athlete" || state.coachSessionFor)) {
    logAthleteSet(weId, 1, "", null, { athlete: log.entered, completed: log.done });
    return;
  }
  render();
}
function circuitEntryHtml(aid, date, it) {
  const key = aid + ":" + date + ":" + it.id;
  const log = state.logs[key] || {};
  const entered = log.entered || {};
  const done = setIsComplete(it, entered);
  const fields = (it.props || []).map((prop) => {
    const field = PROP_FIELD[prop];
    if (!field) return "";
    const label = prop === "load" ? unitTitle(entryUnit()) : (PROP_LABEL[prop] || prop);
    const value = shownEntry(entered, field, prefillEntry(it, field, 0));
    const target = field === "intensity" && isIntensityRange(prescribedEntry(it, field, 0)) ? ` placeholder="${esc(prescribedEntry(it, field, 0))}"` : "";
    return `<label class="circuit-field">${esc(label)} <input aria-label="${esc(label)}"${target} value="${esc(value)}" onchange="logCircuitField('${key}','${field}',this.value,'${date}','${it.id}',${it.weId || 0})"></label>`;
  }).join("");
  return `<div class="circuit-entry">
    <div class="preview-copy">${esc(it.detail || "")}</div>
    <div class="hint">${esc(scriptLine(it))}</div>
    ${fields}
    <button type="button" class="complete${done ? " done" : ""}" aria-pressed="${done ? "true" : "false"}">${done ? "✓ Complete" : "Complete"}</button>
  </div>`;
}
function entryItemStatus(aid, date, it) {
  if (!it) return null;
  return itemStatus(it, state.logs[aid + ":" + date + ":" + it.id]);
}
function itemStatus(it, saved) {
  if (!it || it.type === "note" || it.type === "break" || it.type === "rest" || it.type === "video") return null;
  const log = saved || {};
  if (it.type === "circuit") return { done: setIsComplete(it, log.entered || {}) ? 1 : 0, total: 1 };
  if (it.type === "questionnaire" || isTextOnlyItem(it)) return { done: log.done ? 1 : 0, total: 1 };
  // With a range of sets every row counts, and the fewest of them finish the exercise.
  const rows = it.sets || 1;
  const cells = log.cells || {};
  let done = 0;
  for (let i = 0; i < rows; i++) if (cells[i] && cells[i].done) done += 1;
  return { done, total: setsFloor(it) };
}
function entryHead(aid, date, it) {
  const status = entryItemStatus(aid, date, it);
  const open = state.entryItem === it.id;
  let badge = "";
  if (status && status.done >= status.total) badge = `<span class="ui-badge green">✓ Done</span>`;
  else if (status && status.total > 1 && status.done) badge = `<span class="ui-badge">${status.done}/${status.total} sets</span>`;
  const letter = it.type === "note" || it.type === "circuit" ? (it.letter || "•") : (it.chainInstance ? "" : (it.letter || "•"));
  return `<button class="entry-item" type="button" aria-expanded="${open ? "true" : "false"}" onclick="state.entryItem=state.entryItem==='${it.id}'?null:'${it.id}';render()">
      <span class="letter" style="background:${LETTER_COLOR[it.letter] || "#999"}">${esc(letter)}</span>
      <span class="entry-name"><strong>${esc(it.name)}</strong><div class="hint">${esc(scriptLine(it))}</div></span>
      ${badge}<span class="entry-chev" aria-hidden="true">${open ? "▾" : "▸"}</span>
    </button>`;
}
function entryShell(aid, date, it, body) {
  const status = entryItemStatus(aid, date, it);
  const open = state.entryItem === it.id;
  const done = status && status.done >= status.total;
  return `<div class="entry-ex${open ? " open" : ""}${done ? " done" : ""}" data-key="ex-${esc(it.id)}">${entryHead(aid, date, it)}${open && body ? `<div class="entry-body">${body}</div>` : ""}</div>`;
}
// A locked item still reads as it will look: its name and what is prescribed, with no way in.
function lockedEntryHtml(it) {
  return `<div class="entry-ex is-locked" aria-disabled="true" data-key="ex-${esc(it.id)}"><div class="entry-item">
      <span class="letter" style="background:${LETTER_COLOR[it.letter] || "#999"}">${esc(it.chainInstance ? "" : (it.letter || "•"))}</span>
      <span class="entry-name"><strong>${esc(it.name)}</strong><div class="hint">${esc(scriptLine(it))}</div></span>
      <span class="ui-badge">Locked</span>
    </div></div>`;
}
function entryItem(aid, date, it, locked) {
  const key = aid + ":" + date + ":" + it.id;
  if (locked && it.type !== "note" && it.type !== "rest") return lockedEntryHtml(it);
  if (it.type === "note") return `<div class="entry-note">${esc(String(it.note || "").trim() || it.name || "Note")}</div>`;
  if (it.type === "rest") return `<div class="entry-rest">Rest ${esc(String((it.reps && it.reps[0]) || 60).replace(/s$/i, ""))}s</div>`;
  if (it.type === "circuit") return entryShell(aid, date, it, circuitEntryHtml(aid, date, it) + entryExtrasHtml(it));
  if (it.type === "questionnaire") return entryShell(aid, date, it, questionnaireEntryHtml(aid, date, it));
  if (isTextOnlyItem(it)) {
    const done = !!(state.logs[key] && state.logs[key].done);
    return entryShell(aid, date, it, `<div class="circuit-entry">
        ${it.note ? `<div class="preview-copy">${esc(it.note)}</div>` : ""}
        ${athletePlayerHtml(it)}
        <button type="button" class="complete${done ? " done" : ""}" aria-pressed="${done ? "true" : "false"}" onclick="toggleExerciseComplete('${key}','${date}','${it.id}',${it.weId || 0})">${done ? "✓ Completed" : "✓ Complete"}</button>
      </div>${entryExtrasHtml(it)}`);
  }
  const fields = entryColumns(it);
  const setCount = it.sets || 1;
  const least = setsFloor(it);
  const rows = Array.from({ length: setCount }, (_, i) => {
    const cell = (state.logs[key] && state.logs[key].cells && state.logs[key].cells[i]) || {};
    const entered = cell.entered || {};
    const done = cellDone(it, entered, cell.done);
    const inputs = fields.map(([field, label], at) => {
      const last = i === setCount - 1 && at === fields.length - 1;
      const value = shownEntry(entered, field, prefillEntry(it, field, i));
      const mode = field === "tempo" ? "text" : "decimal";
      const target = field === "intensity" && isIntensityRange(prescribedEntry(it, field, i)) ? ` placeholder="${esc(prescribedEntry(it, field, i))}"` : "";
      return `<td><input aria-label="${esc(label)} set ${i + 1}" inputmode="${mode}"${target} value="${esc(value)}" data-focus="entry-${esc(key)}-${i}-${field}" data-keep enterkeyhint="${last ? "done" : "next"}" onchange="logCell('${key}',${i},'${field}',this.value,'${date}','${it.id}',${it.weId || 0})"></td>`;
    }).join("");
    // No Done box: a set is done once the athlete enters a value in it.
    return `<tr class="${done ? "set-done" : ""}${i >= least ? " set-extra" : ""}"><td class="set-n">${done ? `<span class="set-check" aria-label="Set ${i + 1} done">✓</span>` : i + 1}</td>${inputs}</tr>`;
  }).join("");
  const range = least < setCount
    ? `<div class="hint sets-range">${least} to ${setCount} sets: ${least} finish${least === 1 ? "es" : ""} this exercise, and ${setCount - least === 1 ? "set " + setCount + " is" : "sets " + (least + 1) + "–" + setCount + " are"} optional.</div>`
    : "";
  const table = `${range}<div class="sets-scroll"><table class="sets"><tr><th>Set</th>${fields.map((field) => `<th>${field[1]}</th>`).join("")}</tr>${rows}</table></div>`;
  const status = entryItemStatus(aid, date, it);
  const allDone = status && status.done >= status.total;
  return entryShell(aid, date, it, `${athletePlayerHtml(it)}${table}<button class="complete${allDone ? " done" : ""}" type="button" title="Marks every set done with the numbers shown" onclick="completeAllSets('${key}','${date}','${it.id}',${it.weId || 0})">${allDone ? "✓ Completed" : (least < setCount ? "Complete " + least + " set" + (least === 1 ? "" : "s") : "Complete all sets")}</button>${entryExtrasHtml(it)}`);
}
// Enter (Next on a phone keyboard that has one) goes to the next box of the exercise: across the
// set, then down to the next one. After the last box it closes the keyboard.
function nextSetBox(box) {
  const table = box.closest("table.sets");
  const boxes = table ? Array.from(table.querySelectorAll("input[data-keep]")) : [];
  const next = boxes[boxes.indexOf(box) + 1];
  if (!next) { box.blur(); return; }
  next.focus();
  if (next.select) next.select();
}
function logCell(key, i, field, value, date, itemId, weId) {
  const log = state.logs[key] || (state.logs[key] = { cells: {}, hydrated: true });
  log.hydrated = true;
  const it = entryItemById(date, itemId);
  log.cells[i] = log.cells[i] || { entered: {}, done: false };
  const cell = log.cells[i];
  if (!cell.entered) cell.entered = {};
  // Boxes the athlete left showing the coach's numbers, copied in when the set became done.
  cell.prefilled = cell.prefilled || {};
  if (field !== "done") {
    cell.entered[field] = value;
    cell[field] = value;
    delete cell.prefilled[field];
  } else {
    cell.ticked = !!value;
  }
  const map = {
    w: "weight", r: "reps", time: "time", rest: "rest", tempo: "tempo", velocity: "velocity",
    power: "power", pct: "pct", restRep: "restRep", distance: "distance", intensity: "intensity"
  };
  const copyShown = () => {
    if (!it) return;
    entryColumns(it).forEach(([col]) => {
      if (Object.prototype.hasOwnProperty.call(cell.entered, col)) return;
      const shown = prefillEntry(it, col, i);
      if (shown == null || String(shown).trim() === "") return;
      cell.entered[col] = shown;
      cell[col] = shown;
      cell.prefilled[col] = true;
    });
  };
  const dropShown = () => {
    Object.keys(cell.prefilled).forEach((col) => { delete cell.entered[col]; delete cell[col]; });
    cell.prefilled = {};
  };
  // Completing a set keeps what its boxes show, so prefilled reps and weight count too.
  if (field === "done" && value) copyShown();
  const typed = {};
  Object.keys(cell.entered).forEach((col) => { if (!cell.prefilled[col]) typed[col] = cell.entered[col]; });
  const required = !!it && requiredEntryFields(it).length > 0;
  cell.done = !!(it && cellDone(it, required ? cell.entered : typed, !!cell.ticked));
  if (cell.done) copyShown();
  else if (!required) dropShown();
  // A done set is saved with every value its boxes show.
  const fill = {};
  if (log.cells[i].done && it) {
    entryColumns(it).forEach(([col]) => {
      const shown = log.cells[i].entered[col];
      if (shown != null && String(shown).trim() !== "") fill[map[col]] = shown;
    });
  }
  // With no reps column, the first measure (seconds or distance) is what the set counts by.
  const primary = it ? primaryEntryField(it) : "r";
  if (primary !== "r") {
    if (field === primary) fill.reps = value;
    else if (fill[map[primary]] != null) fill.reps = fill[map[primary]];
  }
  if (weId && state.openSession && (state.role === "athlete" || state.coachSessionFor)) {
    const apiField = field === "done" ? "completed" : map[field];
    logAthleteSet(weId, i + 1, apiField || "", field === "done" ? log.cells[i].done : log.cells[i][field], {
      athlete: log.cells[i].entered,
      completed: log.cells[i].done,
      fill
    });
    return;
  }
  render();
}
function logCircuitField(key, field, value, date, itemId, weId) {
  const log = state.logs[key] || (state.logs[key] = { hydrated: true, entered: {} });
  log.hydrated = true;
  log.entered = log.entered || {};
  log.entered[field] = value;
  const it = entryItemById(date, itemId);
  log.done = !!(it && setIsComplete(it, log.entered));
  const map = {
    w: "weight", r: "reps", time: "time", rest: "rest", tempo: "tempo", velocity: "velocity",
    power: "power", pct: "pct", restRep: "restRep", distance: "distance", intensity: "intensity"
  };
  if (weId && state.openSession && (state.role === "athlete" || state.coachSessionFor)) {
    logAthleteSet(weId, 1, map[field] || field, value, { athlete: log.entered, completed: log.done });
    return;
  }
  render();
}
function toggleExerciseComplete(key, date, itemId, weId) {
  const log = state.logs[key] || (state.logs[key] = { cells: {}, hydrated: true });
  log.hydrated = true;
  log.done = !log.done;
  if (weId && state.openSession && (state.role === "athlete" || state.coachSessionFor)) {
    logAthleteSet(weId, 1, "completed", log.done);
    return;
  }
  render();
}
// The exercises in a chain that one press can complete: set tables and plain tick-off
// exercises. A questionnaire needs its answers and a circuit its numbers, so those are left.
function chainCompletable(group) {
  return (group || []).filter((it) => {
    if (!it || it.type === "note" || it.type === "break" || it.type === "rest" || it.type === "video") return false;
    return it.type !== "questionnaire" && it.type !== "circuit";
  });
}
function chainAllDone(aid, date, members) {
  return members.length > 0 && members.every((it) => {
    const status = entryItemStatus(aid, date, it);
    return status && status.done >= status.total;
  });
}
function chainCompleteButton(aid, date, group) {
  const members = chainCompletable(group);
  if (!members.length) return "";
  const done = chainAllDone(aid, date, members);
  return `<button type="button" class="complete chain-complete${done ? " done" : ""}" title="Marks every set of every exercise in this chain done with the numbers shown" onclick="completeChain('${aid}','${date}','${esc(group[0].chainInstance)}')">${done ? "✓ Chain completed" : "Complete all sets in this chain"}</button>`;
}
// The button under a chain: every set of every exercise in it done with the numbers shown or,
// when they all are already, back to not done. The same as pressing each exercise's own button.
function completeChain(aid, date, instance) {
  const pools = [];
  if (state.role === "athlete") {
    const saved = savedDay(date);
    if (saved) pools.push(saved.items || []);
  }
  if (state.calendars[aid] && state.calendars[aid][date]) pools.push(state.calendars[aid][date].items || []);
  const group = (pools.find((items) => items.some((it) => it.chainInstance === instance)) || []).filter((it) => it.chainInstance === instance);
  const members = chainCompletable(group);
  if (!members.length) return;
  const undo = chainAllDone(aid, date, members);
  members.forEach((it) => {
    const key = aid + ":" + date + ":" + it.id;
    const status = entryItemStatus(aid, date, it);
    const done = status && status.done >= status.total;
    if (done !== undo) return;
    if (isTextOnlyItem(it)) toggleExerciseComplete(key, date, it.id, it.weId || 0);
    else completeAllSets(key, date, it.id, it.weId || 0, true);
  });
  if (!undo) toast("Logged " + (group[0].chainName || "chain"));
}
function logCheck(key) { state.logs[key] = { done: true, hydrated: true }; }
// The button under a set table: every set done with the numbers its boxes show, or, when they
// are all done already, every set back to not done.
function completeAllSets(key, date, itemId, weId, quiet) {
  const it = entryItemById(date, itemId);
  if (!it) return;
  const log = state.logs[key] || (state.logs[key] = { cells: {}, hydrated: true });
  // With a range of sets the button fills the fewest that finish the exercise. Pressed again,
  // it clears every set that is done, the optional ones too.
  const rows = it.sets || 1;
  const isDone = (i) => !!(log.cells && log.cells[i] && log.cells[i].done);
  let count = 0;
  for (let i = 0; i < rows; i++) if (isDone(i)) count += 1;
  const allDone = count >= setsFloor(it);
  for (let i = 0; i < rows; i++) {
    if (allDone ? !isDone(i) : isDone(i)) continue;
    if (!allDone && count >= setsFloor(it)) break;
    logCell(key, i, "done", !allDone, date, itemId, weId);
    if (!allDone) count += 1;
  }
  if (!allDone && !quiet) toast("Logged " + (it.name || "exercise"));
}
async function markDone(key, name) {
  const log = state.logs[key] || (state.logs[key] = { cells: {}, hydrated: true });
  log.exerciseDone = true;
  log.hydrated = true;
  toast("Logged " + name);
  render();
}
// Pass the items the page shows; athletes' days come from savedDay, not the coach calendar.
function summarize(aid, date, items) {
  if (!aid) return { sets: 0, reps: 0, tonnage: 0, prs: "" };
  const list = items || ensureDay(date, aid).items;
  let sets = 0, reps = 0, tonnage = 0;
  list.forEach((it) => {
    const log = state.logs[aid + ":" + date + ":" + it.id];
    if (!log) return;
    if (log.done && !log.cells) { sets += it.sets || 1; reps += (it.reps || []).reduce((a, b) => a + (+b || 0), 0); }
    Object.keys(log.cells || {}).forEach((i) => {
      const c = log.cells[i];
      if (!c.done) return;
      const entered = c.entered || {};
      const r = (it.type || "lift") === "lift" && it.trackReps === false ? 0 : (+shownEntry(entered, "r", prescribedEntry(it, "r", +i)) || 0);
      const w = +shownEntry(entered, "w", prescribedEntry(it, "w", +i)) || 0;
      sets += 1; reps += r; tonnage += r * w;
    });
  });
  return { sets, reps, tonnage, prs: "" };
}
const FEED = [];
function feedTabs() {
  if (state.role === "athlete") return "";
  const mode = state.feedMode || "athletes";
  const tab = (id, label) => `<button type="button" class="${mode === id ? "on" : ""}" onclick="setFeedMode('${id}')">${label}</button>`;
  return `<div class="ui-seg" role="tablist">${tab("athletes", "Athlete activity")}${tab("notes", "Athlete notes")}${tab("team", "Team feed")}${tab("journal", "My journal")}</div>`;
}
function inFeedWindow(date) {
  if (!state.feedTime || state.feedTime === "all") return true;
  if (!/^\d{4}-\d{2}-\d{2}/.test(String(date || ""))) return true;
  const from = state.feedTime === "week" ? sundayOf(APP_TODAY) : APP_TODAY.slice(0, 8) + "01";
  return String(date).slice(0, 10) >= from;
}
function feedView() {
  if (state.feedMode === "journal") return journalView();
  if (state.feedMode === "team") return teamView();
  if (state.feedMode === "notes") return notesFeedView();
  wantCoachNotes();
  const sessions = (state.gymActivity && state.gymActivity.sessions) || [];
  const rawFeed = sessions.length
    ? sessions.map((s) => [
        s.user_name || s.athlete_name || "Athlete",
        s.workout_title || "Workout",
        s.date || "",
        s.athlete_note || s.coach_note || "",
        s
      ])
    : FEED;
  const q = (state.feedQ || "").toLowerCase();
  const cards = rawFeed.map((row, i) => ({ row, i })).filter(({ row }) => {
    if (state.feedWho !== "all" && row[0] !== state.feedWho) return false;
    if (q && row.slice(0, 4).join(" ").toLowerCase().indexOf(q) < 0) return false;
    return inFeedWindow(row[2]);
  });
  const time = state.feedTime || "all";
  return uiPage(`
    ${uiHead("Coach", "Activity", "Logged sessions and the notes athletes leave you.", feedTabs())}
    <section class="ui-card">
      <div class="ui-card-body ui-inline">
        ${uiSearch("Search activity", "feed-q", state.feedQ, "state.feedQ=this.value;render()")}
        <select class="select auto" aria-label="Athlete" onchange="state.feedWho=this.value;render()"><option value="all">All athletes</option>${ATHLETES.map((a) => `<option ${state.feedWho === a.name ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>
        <select class="select auto" aria-label="Time range" onchange="state.feedTime=this.value;render()">
          <option value="all" ${time === "all" ? "selected" : ""}>All time</option>
          <option value="week" ${time === "week" ? "selected" : ""}>This week</option>
          <option value="month" ${time === "month" ? "selected" : ""}>This month</option>
        </select>
      </div>
    </section>
    <section class="ui-card">
      ${uiCardHead("Sessions", cards.length)}
      <div class="ui-feed">${cards.map(({ row, i }) => feedCard(row, i)).join("") || uiEmpty("No activity yet", "Sessions show up here once athletes log a workout.")}</div>
    </section>`, "feed");
}

function setFeedMode(v) { state.feedMode = v; render(); }
function feedCard(c, i) {
  const s = c[4] || {};
  const badges = [
    s.completed ? `<span class="ui-badge green">Completed</span>` : (s.completed_sets ? `<span class="ui-badge blue">In progress</span>` : ""),
    s.completed_sets ? `<span class="ui-badge">${s.completed_sets} sets</span>` : "",
    s.tonnage ? `<span class="ui-badge">${fmtLoad(s.tonnage)} kg moved</span>` : "",
    s.duration_minutes ? `<span class="ui-badge">${s.duration_minutes} min</span>` : ""
  ].join(" ");
  // The athlete's note opens a thread; the coach replies right under it.
  const thread = s.id ? threadFor(s.id) : null;
  let talk = "";
  if (thread) talk = threadHtml(thread);
  else if (c[3]) talk = `<blockquote class="ui-quote">${esc(c[3])}</blockquote>${s.id && s.athlete_note ? replyBoxHtml(s.id, "Reply to " + c[0]) : ""}`;
  const exerciseNotes = s.id
    ? (state.coachNotes.items || []).filter((item) => item.session_id === s.id && (item.kind === "exercise" || item.kind === "feedback"))
        .map((item) => item.kind === "feedback"
          ? `<div class="nt-exnote nt-exfeed"><b>${esc(item.exercise_name)} · Feedback</b>${threadHtml(item)}</div>`
          : `<div class="nt-exnote"><b>${esc(item.exercise_name)}</b>${esc(item.body)}</div>`).join("")
    : "";
  return `<article class="ui-feed-row">
    ${uiAvatar(c[0])}
    <div class="ui-feed-main">
      <div class="ui-feed-top"><b>${esc(c[0])}</b><span class="muted">${esc(c[1])}</span><span class="ui-feed-date">${c[2] ? esc(fmtShortDate(c[2])) : ""}</span></div>
      ${badges.trim() ? `<div class="ui-inline" style="margin-top:6px">${badges}</div>` : ""}
      ${exerciseNotes}
      ${talk}
    </div>
  </article>`;
}
function journalView() {
  if (state.role === "athlete") return athleteJournalView();
  const sub = "Private notes. Athletes do not see these.";
  return uiPage(`
    ${uiHead(state.role === "athlete" ? "" : "Coach", "Journal", sub, `${feedTabs()}<button class="btn btn-primary" type="button" onclick="state.modal={type:'journal'};render()">New entry</button>`)}
    ${state.journal.length
      ? `<div class="ui-tiles">${state.journal.map((j) => `<article class="ui-card ui-card-body"><div class="ui-card-sub">${esc(j.date)}</div><h3 class="ui-card-title" style="margin-top:4px">${esc(j.title)}</h3><p class="ui-prose">${esc(j.body)}</p></article>`).join("")}</div>`
      : `<section class="ui-card">${uiEmpty("No entries yet", "Write down how training is going.", `<button class="btn btn-primary" type="button" onclick="state.modal={type:'journal'};render()">New entry</button>`)}</section>`}`, "journal", true);
}
async function saveJournalEntry() {
  const title = (state.modal && state.modal.title) || "Note";
  const body = (state.modal && state.modal.body) || "";
  const date = fmtLong(APP_TODAY);
  try {
    // An athlete's entry is shared with their coach. A coach's own journal stays private.
    const entry = state.role === "athlete" ? { title, body, date, shared: true } : { title, body, date };
    const row = await createSaved("journal", entry);
    state.journal.unshift({ id: row.id, title, body, date });
    state.myNotes.at = 0;
    state.feedMode = "journal";
    state.modal = null;
    render();
  } catch (err) {
    toast(err.message || "Could not save that entry");
  }
}
function teamView() {
  const posts = state.posts.filter((p) => !state.teamGroup || p.group === state.teamGroup);
  const groupOpts = state.groups.map((g) => `<option ${state.teamGroup === g ? "selected" : ""}>${esc(g)}</option>`).join("");
  const tv = state.teamMode === "tv";
  const compose = state.compose ? `<section class="ui-card">
      ${uiCardHead("New post", null, state.teamGroup ? "Posting to " + esc(state.teamGroup) : "Posting to all groups")}
      <div class="ui-card-body ui-form">
        ${uiField("Title", `<input class="input" placeholder="Title" data-focus="post-title" value="${esc(state.draftTitle || "")}" oninput="state.draftTitle=this.value">`)}
        ${uiField("Post", `<textarea class="textarea" placeholder="Write a post" data-focus="post-body" oninput="state.draftBody=this.value">${esc(state.draftBody || "")}</textarea>`)}
        <div class="ui-inline" style="justify-content:flex-end"><button class="btn btn-secondary" type="button" onclick="state.compose=false;render()">Cancel</button><button class="btn btn-primary" type="button" onclick="publishPost()">Post</button></div>
      </div>
    </section>` : "";
  return uiPage(`
    ${uiHead("Coach", "Team feed", "Posts for your groups. TV mode shows the latest post full screen in the weight room.",
      `${feedTabs()}<button class="btn btn-primary" type="button" onclick="state.compose=true;render()">New post</button>`)}
    <section class="ui-card"><div class="ui-card-body ui-inline">
      <select class="select auto" aria-label="Group" onchange="state.teamGroup=this.value;render()"><option value="">All groups</option>${groupOpts}</select>
      <div class="ui-seg"><button type="button" class="${tv ? "" : "on"}" onclick="state.teamMode='feed';render()">Feed</button><button type="button" class="${tv ? "on" : ""}" onclick="state.teamMode='tv';render()">TV mode</button></div>
    </div></section>
    ${compose}
    ${tv ? `<section class="ui-card ui-tv">${posts[0] ? `<div class="ui-card-sub">${esc(posts[0].title || "Post")}</div><div>${esc(posts[0].text)}</div>` : "Waiting for a post"}</section>` : ""}
    <section class="ui-card">
      ${uiCardHead("Posts", posts.length)}
      <div class="ui-feed">${posts.map((p) => `<article class="ui-feed-row"><div class="ui-feed-main"><div class="ui-feed-top"><b>${esc(p.title || "Post")}</b><span class="ui-badge">${esc(p.group || "All groups")}</span></div><p class="ui-prose">${esc(p.text)}</p></div></article>`).join("") || uiEmpty("No posts yet", "Share an update with your athletes.")}</div>
    </section>`, "team-feed");
}
function publishPost() {
  if (!state.draftBody) return;
  state.posts.unshift({ title: state.draftTitle || "Note", text: state.draftBody, group: state.teamGroup });
  state.draftBody = ""; state.draftTitle = ""; state.compose = false;
  toast("Posted");
  render();
}

function groupCardHtml(name, members, codesHtml, addCode, edit, remove) {
  return `<section class="ui-card">
    ${uiCardHead(name, members.length, null, `<span class="ui-inline"><button class="btn btn-ghost btn-sm" type="button" onclick="${edit}">Rename</button><button class="btn btn-ghost btn-sm btn-danger" type="button" onclick="${remove}">Delete</button></span>`)}
    <div class="ui-card-body">
      ${members.map((m) => `<div class="ui-list-row"><span class="ui-person">${uiAvatar(m.name)}<span class="who"><b>${esc(m.name)}</b>${m.email ? `<small>${esc(m.email)}</small>` : ""}</span></span></div>`).join("") || `<p class="ui-hint">No athletes yet.</p>`}
      <div class="ui-codes"><span class="ui-label">Athlete join codes</span>${codesHtml}<button class="btn btn-secondary btn-sm" type="button" onclick="${addCode}">New code</button></div>
    </div>
  </section>`;
}
function codeChip(code, copy, remove) {
  return `<span class="ui-code"><code>${esc(code)}</code><button type="button" title="Copy" aria-label="Copy ${esc(code)}" onclick="${copy}">Copy</button><button type="button" title="Delete code" aria-label="Delete ${esc(code)}" onclick="${remove}">✕</button></span>`;
}
function usersView() {
  if (state.userTab === "codes") state.userTab = "groups";
  const rows = state.userTab === "coaches" ? state.coaches : state.userTab === "athletes" ? state.athletes : [];
  const q = state.userQ.toLowerCase();
  const filtered = rows.filter((r) => (r.first + " " + r.last + " " + r.email).toLowerCase().includes(q));
  const ctx = state.gymContext;
  const teams = ctx && Array.isArray(ctx.teams) ? ledTeams(ctx) : [];
  const tab = (id, label) => `<button type="button" class="${state.userTab === id ? "on" : ""}" onclick="state.userTab='${id}';render()">${label}</button>`;
  const groupForm = `<section class="ui-card"><form class="ui-card-body ui-form-row" onsubmit="addGroupRecord(); return false;">
      ${uiField("New group", `<input class="input" placeholder="e.g. Varsity" data-focus="group-name" value="${esc(state.toolForm.group || "")}" oninput="state.toolForm.group=this.value">`)}
      <button class="btn btn-primary" type="submit">Add group</button>
    </form></section>`;
  let main = "";
  if (state.userTab === "groups") {
    let cards = "";
    if (ctx && Array.isArray(ctx.teams)) {
      const allCodes = (ctx.codes || []).filter((c) => c.kind === "team");
      const allAthletes = ctx.athletes || [];
      cards = teams.map((t) => groupCardHtml(t.name,
        allAthletes.filter((a) => a.team_id === t.id),
        allCodes.filter((c) => c.team_id === t.id).map((c) => codeChip(c.code, `copyText('${esc(c.code)}')`, `deleteServerJoinCode(${c.id})`)).join("") || `<span class="ui-hint">None yet</span>`,
        `createJoinCode('team', ${t.id})`, `editServerGroup(${t.id}, '${esc(t.name)}')`, `deleteServerGroup(${t.id})`)).join("");
    } else {
      cards = state.groups.map((g, i) => groupCardHtml(g,
        state.athletes.filter((a) => assignedGroups(a.groups).includes(g)).map((a) => ({ name: (a.first + " " + a.last).trim(), email: a.email })),
        state.joinCodes.map((c, idx) => ({ c, idx })).filter((row) => row.c.group === g).map(({ c, idx }) => codeChip(c.code, `copyJoinCode(${idx})`, `removeJoinCode(${idx})`)).join("") || `<span class="ui-hint">None yet</span>`,
        `addJoinCode(${i})`, `editGroup(${i})`, `removeGroup(${i})`)).join("");
    }
    main = `${uiHead("", "Groups", "An athlete who uses a group's join code joins that group on no calendar, and you choose their calendar. To put them straight on one, make a code under Calendars instead.", "")}
      ${groupForm}
      ${cards ? `<div class="ui-tiles">${cards}</div>` : `<section class="ui-card">${uiEmpty("No groups yet", "Add a group above, then create a join code for it.")}</section>`}`;
  } else if (state.userTab === "upload") {
    const byTeam = teams.length > 0;
    const options = byTeam
      ? teams.map((t) => `<option value="${t.id}" ${String(t.id) === String(state.toolForm.uploadTeamId || teams[0].id) ? "selected" : ""}>${esc(t.name)}</option>`).join("")
      : state.groups.map((g) => `<option value="${esc(g)}" ${g === (state.toolForm.uploadGroup || state.groups[0]) ? "selected" : ""}>${esc(g)}</option>`).join("");
    const preview = state.uploadPreview;
    main = `${uiHead("", "Upload athletes", "Paste one athlete per line, like <code>Sam Lee</code> or <code>Jo Kim, jo@gym.com</code>, paste cells copied from a spreadsheet, or choose a CSV file. A first row of headings such as <code>First name, Last name, Email</code> is used to find the columns. Each athlete gets an account in the group you choose.", "")}
      ${options ? `<section class="ui-card"><div class="ui-card-body ui-form">
        ${uiField("Group", `<select id="uploadGroup" class="select" onchange="state.toolForm.${byTeam ? "uploadTeamId" : "uploadGroup"}=this.value">${options}</select>`)}
        ${byTeam && ctx ? uiField("Calendar for new athletes", newAthleteCalendarSelect(ctx, "upload-calendar", "uploadCalendar", "A new calendar for each, named after them")) : ""}
        ${uiField("Athletes", `<textarea id="uploadBox" class="textarea" style="min-height:180px" data-focus="upload-box" placeholder="Sam Lee&#10;Jo Kim, jo@gym.com" oninput="state.toolForm.uploadText=this.value;if(state.uploadPreview){state.uploadPreview=null;render()}">${esc(state.toolForm.uploadText || "")}</textarea>`)}
        <div class="ui-inline">
          <label class="btn btn-secondary file-btn">Choose CSV file<input type="file" accept=".csv,.txt,text/csv,text/plain" onchange="loadUploadFile(this)"></label>
          <button class="btn btn-secondary" type="button" onclick="previewUpload()">Preview</button>
          ${preview ? `<button class="btn btn-primary" type="button" onclick="importUsers()" ${preview.ready ? "" : "disabled"}>Import ${preview.ready} athlete${preview.ready === 1 ? "" : "s"}</button>` : ""}
        </div>
      </div></section>
      ${preview ? uploadPreviewHtml(preview) : ""}` : `<section class="ui-card">${uiEmpty("Create a group first", "Uploaded athletes are placed in a group.", `<button class="btn btn-primary" type="button" onclick="state.userTab='groups';render()">Go to groups</button>`)}</section>`}`;
  } else if (state.userTab === "export") {
    main = `${uiHead("", "Export data", "Download calendars and the roster as a JSON file.", "")}
      <section class="ui-card"><div class="ui-card-body ui-inline" style="justify-content:space-between"><span>Everything on this gym's calendars, plus every athlete and coach.</span><button class="btn btn-primary" type="button" onclick="exportData()">Download</button></div></section>`;
  } else {
    const coaches = state.userTab === "coaches";
    const selectedRole = state.toolForm.role || (coaches ? "coach" : "student");
    const chosenTeamId = teams.some((t) => String(t.id) === String(state.toolForm.userTeamId))
      ? String(state.toolForm.userTeamId)
      : (teams[0] ? String(teams[0].id) : "");
    const sorted = filtered.slice().sort((a, b) => (a[state.userSort] || "").localeCompare(b[state.userSort] || ""));
    const body = sorted.map((r) => {
      const name = ((r.first || "") + " " + (r.last || "")).trim();
      const active = r.activity && r.activity !== "N/A";
      return `<tr>
        <td><span class="ui-person">${uiAvatar(name)}<span class="who"><b>${esc(name)}${r.linkSignIn ? ` <span class="ui-badge" title="Opens their workouts from an emailed link, with no password">Link sign-in</span>` : ""}${reminderBadge(r)}</b><small>${esc(r.email || "")}</small></span></span></td>
        <td>${assignedGroups(r.groups).map((g) => `<span class="ui-badge blue">${esc(g)}</span>`).join(" ") || `<span class="muted">—</span>`}</td>
        <td class="hide-sm">${r.role === "athlete" ? `<span class="ui-badge">${esc(r.cals || "—")}</span>` : `<span class="muted">${esc(r.cals || "—")}</span>`}</td>
        <td class="hide-sm">${active ? `<span class="ui-badge green">${esc(r.activity)}</span>` : `<span class="ui-badge amber">No activity</span>`}</td>
        <td class="row-actions">${r.role === "athlete" && r.serverId && ctx && r.email && !/\.wourkout\.app$/i.test(r.email) ? `<button class="btn btn-ghost btn-sm" type="button" title="Email ${esc(r.email)} a temporary password to sign in with" onclick="sendAthleteInvite(${r.serverId})">Send invite</button>` : ""}${r.role === "athlete" && r.serverId && ctx ? `<button class="btn btn-ghost btn-sm" type="button" title="A link that opens their workouts with no password. It works for 72 hours." onclick="openProgramLink(${r.serverId})">Send program link</button>` : ""}${sharesHealth(ctx, r.serverId) ? `<button class="btn btn-ghost btn-sm" type="button" title="What they share from Apple Health" onclick="openCoachHealth(${r.serverId})">Health</button>` : ""}<button class="btn btn-ghost btn-sm" type="button" onclick="editUser('${r.id}')">Edit</button><button class="btn btn-ghost btn-sm btn-danger" type="button" onclick="removeUser('${r.id}')">Remove</button></td>
      </tr>`;
    }).join("");
    main = `${uiHead("", coaches ? "Coaches" : "Athletes", coaches ? "Coaches in this gym." : "Athletes in this gym, unless another coach has hidden them.", "")}
      <section class="ui-card">
        ${uiCardHead("Add " + (selectedRole === "coach" ? "a coach" : "an athlete"))}
        <form class="ui-card-body ui-form-row" onsubmit="addUserRecord(event); return false;">
          ${uiField("First name", `<input class="input" data-focus="user-first" value="${esc(state.toolForm.first || "")}" oninput="state.toolForm.first=this.value">`)}
          ${uiField("Last name", `<input class="input" data-focus="user-last" value="${esc(state.toolForm.last || "")}" oninput="state.toolForm.last=this.value">`)}
          ${uiField("Email", `<input class="input" type="email" data-focus="user-email" value="${esc(state.toolForm.email || "")}" oninput="state.toolForm.email=this.value">`)}
          ${uiField("Role", `<select class="select" onchange="state.toolForm.role=this.value;render()"><option value="student" ${selectedRole !== "coach" ? "selected" : ""}>Athlete</option><option value="coach" ${selectedRole === "coach" ? "selected" : ""}>Coach</option></select>`)}
          ${selectedRole !== "coach" && teams.length ? uiField("Group", `<select class="select" id="user-team-id" onchange="state.toolForm.userTeamId=this.value">${teams.map((t) => `<option value="${t.id}" ${String(t.id) === chosenTeamId ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select>`) : ""}
          ${selectedRole !== "coach" && ctx ? uiField("Calendar", newAthleteCalendarSelect(ctx)) : ""}
          ${selectedRole !== "coach" && ctx ? uiField("Signs in with", `<select class="select" id="user-sign-in" aria-label="How they sign in" onchange="state.toolForm.userSignIn=this.value;render()"><option value="password" ${state.toolForm.userSignIn === "link" ? "" : "selected"}>A password</option><option value="link" ${state.toolForm.userSignIn === "link" ? "selected" : ""}>A link, no password</option></select>`) : ""}
          <button class="btn btn-primary" type="submit" ${state.toolForm.addingUser ? "disabled" : ""}>${state.toolForm.addingUser ? "Adding…" : "Add"}</button>
        </form>
        ${selectedRole !== "coach" && ctx ? `<div class="ui-card-body ui-hint" style="padding-top:0">${state.toolForm.userSignIn === "link"
          ? "For a patient or client who will not make an account. They get an email with a link that opens their workouts in a browser: no password, nothing to install. Each link works for 72 hours, and you can send another at any time."
          : "The athlete gets an email with a temporary password to sign in with. They can choose their own under Profile."}</div>` : ""}
      </section>
      <section class="ui-card">
        ${uiCardHead(coaches ? "Coaches" : "Athletes", filtered.length, null, `<span class="ui-inline">
          <select class="select auto" aria-label="Sort by" onchange="state.userSort=this.value;render()"><option value="last" ${state.userSort !== "first" ? "selected" : ""}>Last name</option><option value="first" ${state.userSort === "first" ? "selected" : ""}>First name</option></select>
          ${uiSearch("Search people", "user-q", state.userQ, "state.userQ=this.value;render()", "max-width:240px")}</span>`)}
        <div class="ui-table-wrap"><table class="ui-table">
          <thead><tr><th>Name</th><th>Groups</th><th class="hide-sm">Calendar</th><th class="hide-sm">Last activity</th><th></th></tr></thead>
          <tbody>${body || `<tr><td colspan="5">${uiEmpty(rows.length ? "No matches" : "Nobody here yet", rows.length ? "Try a different search." : "Add someone above, or use Upload athletes.")}</td></tr>`}</tbody>
        </table></div>
      </section>`;
  }
  return `<section class="stage ui-page" id="users"><div class="ui-wrap ui-settings">
    <nav class="ui-subnav" aria-label="Manage users">
      <div class="ui-subnav-title">Manage users</div>
      <div class="ui-subnav-sec">People</div>
      ${tab("athletes", "Athletes")}${tab("coaches", "Coaches")}${tab("groups", "Groups &amp; join codes")}
      <div class="ui-subnav-sec">Tools</div>
      ${tab("upload", "Upload athletes")}${tab("export", "Export data")}
    </nav>
    <div class="ui-stack" style="gap:20px">${main}</div>
  </div></section>`;
}
// Where a new athlete starts: an existing calendar, a new one named after them, or none yet.
function newAthleteCalendarSelect(ctx, elementId, formKey, newLabel) {
  const calendars = (ctx && ctx.calendars) || [];
  const key = formKey || "userCalendar";
  const chosen = state.toolForm[key] == null ? "new" : String(state.toolForm[key]);
  const first = (state.toolForm.first || "").trim();
  const last = (state.toolForm.last || "").trim();
  const named = (first + " " + last).trim();
  const opt = (value, label) => `<option value="${esc(value)}" ${chosen === String(value) ? "selected" : ""}>${esc(label)}</option>`;
  return `<select class="select" id="${elementId || "user-calendar"}" aria-label="Calendar for new athletes" onchange="state.toolForm.${key}=this.value">
    ${opt("new", newLabel || (named ? "New calendar: " + named : "New calendar named after them"))}
    ${opt("", "No calendar yet")}
    ${calendars.map((c) => opt(c.id, c.name + (c.athlete_count ? " (" + c.athlete_count + ")" : ""))).join("")}
  </select>`;
}
function inviteRedirect() {
  return typeof location !== "undefined" && location.origin ? location.origin + "/" : null;
}
// The sign-in details of an account a coach just made (or sent a new invite for), to pass on in
// person if the email goes astray. The password is not kept anywhere it can be read again.
function showCredentials(title, message, email, password) {
  state.modal = { type: "credentials", title, message: message || "", email: email || "", password };
  render();
}
// A message that stays until it is closed, for news too long or too important for a toast.
function showNotice(title, message) {
  state.modal = { type: "notice", title, message: message || "" };
  render();
}
function noticeHtml(m) {
  return `<div class="modal-back"><div class="modal cred-modal" role="dialog" aria-label="${esc(m.title)}" onclick="event.stopPropagation()">
    <h3>${esc(m.title)}</h3>
    <div class="modal-body"><div class="sub">${esc(m.message)}</div></div>
    <button class="full primary" type="button" onclick="state.modal=null;render()">Done</button>
  </div></div>`;
}
function credentialsHtml(m) {
  const details = "wourkout sign-in\nEmail: " + m.email + "\nTemporary password: " + m.password;
  return `<div class="modal-back"><div class="modal cred-modal" role="dialog" aria-label="${esc(m.title)}" onclick="event.stopPropagation()">
    <h3>${esc(m.title)}</h3>
    ${m.message ? `<div class="sub">${esc(m.message)}</div>` : ""}
    <div class="modal-body">
      <dl class="cred-box"><dt>Email</dt><dd>${esc(m.email)}</dd><dt>Temporary password</dt><dd class="cred-pass">${esc(m.password)}</dd></dl>
      <div class="hint">They sign in with this email and password, and can choose their own under Profile. This password is not shown again.</div>
    </div>
    <button class="full primary" type="button" onclick="copyText(${esc(JSON.stringify(details))})">Copy sign-in details</button>
    <button class="full" type="button" onclick="state.modal=null;render()">Done</button>
  </div></div>`;
}
// ---- Apple Health ----
// Only the iPhone app can read it. The app's own code reads and sends it, in the background too
// (mobile/ios/App/App/HealthSync.swift); this page asks for it, shows it, and says who sees it.
const HEALTH_KINDS = [
  { id: "sleep", label: "Sleep", field: "sleep_minutes", show: healthSleep },
  { id: "resting_hr", label: "Resting heart rate", short: "Resting HR", field: "resting_hr", show: (v) => v + " bpm" },
  { id: "hrv", label: "Heart rate variability", short: "HRV", field: "hrv_ms", show: (v) => v + " ms" },
  { id: "steps", label: "Steps", field: "steps", show: (v) => Number(v).toLocaleString("en-US") },
  { id: "workouts", label: "Workouts", field: "" }
];
function freshHealth() {
  return { data: null, phone: null, picked: [], busy: "", error: "" };
}
state.health = freshHealth();
function healthSleep(minutes) {
  return Math.floor(minutes / 60) + "h " + String(minutes % 60).padStart(2, "0") + "m";
}
function phoneHealth() {
  return (inPhoneApp() && window.Capacitor.Plugins && window.Capacitor.Plugins.WourkoutHealth) || null;
}
// In a browser there is nothing to connect, so the page is offered once there is something to see.
function healthInNav() {
  return state.role === "athlete" && !!(phoneHealth() || (state.health.data && state.health.data.connected));
}
async function stopPhoneHealth() {
  const phone = phoneHealth();
  if (!phone) return;
  try { await phone.stop(); } catch (e) { console.warn("Could not stop Apple Health:", e); }
}
async function loadHealth() {
  if (state.role !== "athlete" || storedLink()) return;
  const mine = state.health;
  const me = state.auth.user && state.auth.user.id;
  try {
    const phone = phoneHealth();
    if (phone) {
      let status = await phone.status();
      // Someone else's phone connection never carries on under this sign-in.
      if (status.userId && status.userId !== me) { await phone.stop(); status = await phone.status(); }
      mine.phone = status;
    }
    mine.data = await api("GET", "/api/health-data/me");
    mine.picked = mine.data.shared || [];
    mine.error = "";
    // Disconnected on another device: this phone has nowhere to send to.
    if (phone && mine.phone.userId && !mine.data.connected) { await phone.stop(); mine.phone = await phone.status(); }
  } catch (err) {
    mine.error = err.message || "Your health data could not be loaded.";
  }
  if (state.health === mine) render();
}
function healthPicksHtml() {
  const h = state.health;
  return `<div class="health-picks">${HEALTH_KINDS.map((k) => `<label class="health-pick"><input type="checkbox" ${h.picked.includes(k.id) ? "checked" : ""} ${h.busy ? "disabled" : ""} onchange="toggleHealthShare('${k.id}', this.checked)"><span>${k.label}</span></label>`).join("")}</div>`;
}
function healthFiguresHtml(data, kinds) {
  const days = data.days || [];
  const cols = HEALTH_KINDS.filter((k) => k.field && kinds.includes(k.id));
  const weekAgo = addDays(APP_TODAY, -7);
  const tiles = cols.map((k) => {
    const rows = days.filter((d) => d[k.field] != null);
    if (!rows.length) return `<div class="ui-stat"><div class="label">${k.label}</div><div class="value">—</div><div class="note">Nothing yet</div></div>`;
    // Today's steps are still being counted, so today is left out of the average.
    const week = rows.filter((d) => d.date >= weekAgo && d.date < APP_TODAY);
    const mean = week.length ? Math.round(week.reduce((sum, d) => sum + d[k.field], 0) / week.length) : null;
    const when = rows[0].date === APP_TODAY ? "Today" : fmtShortDate(rows[0].date);
    return `<div class="ui-stat"><div class="label">${k.label}</div><div class="value">${esc(k.show(rows[0][k.field]))}</div><div class="note">${esc(when)}${mean == null ? "" : ` · 7-day average ${esc(k.show(mean))}`}</div></div>`;
  }).join("");
  const table = days.length && cols.length ? `<section class="ui-card">${uiCardHead("Each day", null, "")}<div class="ui-table-wrap"><table class="ui-table"><thead><tr><th>Day</th>${cols.map((k) => `<th class="num">${k.short || k.label}</th>`).join("")}</tr></thead><tbody>${days.map((d) => `<tr><td>${esc(fmtShortDate(d.date))}</td>${cols.map((k) => `<td class="num">${d[k.field] == null ? "—" : esc(k.show(d[k.field]))}</td>`).join("")}</tr>`).join("")}</tbody></table></div></section>` : "";
  const list = (data.workouts || []);
  const workouts = kinds.includes("workouts") ? `<section class="ui-card">${uiCardHead("Recorded workouts", list.length, "")}${list.length
    ? `<div class="ui-table-wrap"><table class="ui-table"><tbody>${list.map((w) => `<tr><td>${esc(fmtShortDate(w.date))}, ${esc(w.started)}</td><td>${esc(w.name)}</td><td class="num">${w.minutes} min</td></tr>`).join("")}</tbody></table></div>`
    : uiEmpty("None in the last 30 days", "")}</section>` : "";
  return `${tiles ? `<div class="ui-stats health-stats">${tiles}</div>` : ""}${workouts}${table}`;
}
function healthWhen(iso) {
  if (!iso) return "";
  const at = new Date(/Z$|[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + "Z");
  return at.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
function healthView() {
  const h = state.health;
  const data = h.data;
  const phone = phoneHealth();
  let main = "";
  if (h.error) {
    main = `<section class="ui-card">${uiEmpty("Health did not load", h.error, `<button class="btn btn-primary" type="button" onclick="loadHealth()">Try again</button>`)}</section>`;
  } else if (!data || (phone && !h.phone)) {
    main = `<section class="ui-card">${uiEmpty("Loading…", "")}</section>`;
  } else if (!data.connected) {
    main = !phone
      ? `<section class="ui-card">${uiEmpty("Apple Health is not connected", "Open wourkout's iPhone app to connect it.")}</section>`
      : !h.phone.available
        ? `<section class="ui-card">${uiEmpty("This device has no Apple Health", "Open wourkout on your iPhone.")}</section>`
        : `<section class="ui-card"><div class="ui-card-body">
          <h2 class="ui-card-title">Connect Apple Health</h2>
          <p class="ui-prose">wourkout can read your sleep, resting heart rate, heart rate variability, steps and workouts, so your training can fit how you are recovering. It reads the last 30 days, then keeps up to date on its own. It never changes anything in Apple Health.</p>
          <h3 class="health-sub">What may your coaches see?</h3>
          <p class="ui-hint">Your gym's coaches and admins see only what you tick. You can change this at any time.</p>
          ${healthPicksHtml()}
          <button class="btn btn-primary" type="button" ${h.busy ? "disabled" : ""} onclick="connectHealth()">${h.busy ? "Connecting…" : "Connect Apple Health"}</button>
          <p class="ui-hint">Apple asks next which of these to allow. <a href="/privacy" target="_blank" rel="noopener">Privacy policy</a></p>
        </div></section>`;
  } else {
    const nothing = !data.days.length && !data.workouts.length;
    main = `${phone && !h.phone.userId ? `<section class="ui-card"><div class="ui-card-body ui-inline" style="justify-content:space-between"><span>This iPhone is not sending your health data.</span><button class="btn btn-primary" type="button" ${h.busy ? "disabled" : ""} onclick="connectHealth()">Connect this iPhone</button></div></section>` : ""}
      ${nothing ? `<section class="ui-card">${uiEmpty("Nothing has arrived yet", "If this stays empty, open the iPhone's Settings, then Health, then Data Access & Devices, then wourkout, and turn the switches on.")}</section>` : healthFiguresHtml(data, HEALTH_KINDS.map((k) => k.id))}
      <section class="ui-card"><div class="ui-card-body">
        <h2 class="ui-card-title">What your coaches see</h2>
        <p class="ui-hint">Your gym's coaches and admins see only what you tick.</p>
        ${healthPicksHtml()}
        <button class="btn btn-secondary btn-danger" type="button" ${h.busy ? "disabled" : ""} onclick="disconnectHealth()">Disconnect and delete</button>
        <p class="ui-hint">Stops sending and deletes everything wourkout holds from Apple Health.</p>
      </div></section>`;
  }
  const updated = data && data.last_upload_at ? `Last updated ${healthWhen(data.last_upload_at)}.` : "From Apple Health.";
  return uiPage(`${uiHead("", "Health", esc(updated), phone && h.phone && h.phone.userId ? `<button class="btn btn-secondary" type="button" ${h.busy ? "disabled" : ""} onclick="refreshHealth()">${h.busy === "sync" ? "Updating…" : "Update now"}</button>` : "")}${main}`, "health", true);
}
async function healthTask(name, work) {
  const h = state.health;
  if (h.busy) return;
  h.busy = name;
  render();
  try { await work(h); } catch (err) { toast(err.message || "That did not work. Try again."); }
  h.busy = "";
  if (state.health === h) render();
}
function connectHealth() {
  return healthTask("connect", async (h) => {
    const phone = phoneHealth();
    if (!phone) return;
    const me = state.auth.user.id;
    await phone.authorize();
    const { token } = await api("POST", "/api/health-data/connect", { shared: h.picked });
    // Signed out while Apple's screen was up: leave the phone sending nothing.
    if (state.health !== h) return;
    await phone.start({ token, userId: me });
    try { await phone.sync(); } catch (err) { toast("Connected. Your data will arrive in a few minutes."); }
    await loadHealth();
  });
}
function refreshHealth() {
  return healthTask("sync", async () => {
    try { await phoneHealth().sync(); } finally { await loadHealth(); }
  });
}
function toggleHealthShare(kind, on) {
  const h = state.health;
  const before = h.picked;
  h.picked = before.filter((k) => k !== kind).concat(on ? [kind] : []);
  if (!h.data || !h.data.connected) return;
  return healthTask("share", async () => {
    try { h.data = await api("PUT", "/api/health-data/sharing", { shared: h.picked }); } catch (err) { h.picked = before; throw err; }
    toast(on ? "Your coaches can see this now" : "Your coaches can no longer see this");
  });
}
function disconnectHealth() {
  if (!confirm("Stop sending Apple Health data and delete what wourkout holds?")) return;
  return healthTask("off", async () => {
    await api("DELETE", "/api/health-data/me");
    await stopPhoneHealth();
    await loadHealth();
    toast("Disconnected. Your Apple Health data was deleted.");
  });
}
// A coach sees what the athlete ticked, and nothing about the rest.
function sharesHealth(ctx, id) {
  const person = ctx && id && (ctx.athletes || []).find((a) => a.id === id);
  return !!(person && person.shares_health);
}
async function openCoachHealth(id) {
  const person = ((state.gymContext && state.gymContext.athletes) || []).find((a) => a.id === id);
  const m = state.modal = { type: "health", name: person ? person.name : "", data: null, error: "" };
  render();
  try { m.data = await api("GET", "/api/health-data/users/" + id); } catch (err) { m.error = err.message || "That did not load."; }
  if (state.modal === m) render();
}
function coachHealthHtml(m) {
  const d = m.data;
  const body = m.error ? uiEmpty("Health did not load", m.error)
    : !d ? uiEmpty("Loading…", "")
      : !d.connected ? uiEmpty("Not shared any more", "This athlete has turned sharing off.")
        : healthFiguresHtml(d, d.shared);
  return `<div class="modal-back" onclick="if(event.target===this){state.modal=null;render()}"><div class="modal edit-modal wide health-modal" role="dialog" aria-label="Health" onclick="event.stopPropagation()">
    <h3>${esc(m.name)}: Apple Health</h3>
    <div class="modal-body">${d && d.last_upload_at ? `<div class="ui-hint">Last updated ${esc(healthWhen(d.last_upload_at))}. They choose what you see here.</div>` : ""}${body}</div>
    <div class="modal-foot"><button class="full" type="button" onclick="state.modal=null;render()">Close</button></div>
  </div></div>`;
}
// ---- Deleting your own account ----
function openDeleteAccount() {
  state.modal = { type: "deleteAccount", confirm: "", busy: false, error: "" };
  state.pendingFocus = "delete-account";
  render();
}
function deleteAccountHtml(m) {
  return `<div class="modal-back"><div class="modal cred-modal" role="dialog" aria-label="Delete my account" onclick="event.stopPropagation()">
    <h3>Delete my account</h3>
    <div class="modal-body">
      <div class="sub">This deletes your account and everything you have logged: workouts, notes, records and Apple Health data. It cannot be undone. Calendars and invoices already sent stay with the coach.</div>
      <label class="edit-field"><span>Type DELETE to confirm</span><input class="field" data-focus="delete-account" autocomplete="off" autocapitalize="characters" value="${esc(m.confirm)}" oninput="state.modal.confirm=this.value"></label>
      ${m.error ? `<div class="auth-error-banner">${esc(m.error)}</div>` : ""}
    </div>
    <button class="full danger" type="button" ${m.busy ? "disabled" : ""} onclick="deleteAccount()">${m.busy ? "Deleting…" : "Delete my account"}</button>
    <button class="full" type="button" ${m.busy ? "disabled" : ""} onclick="state.modal=null;render()">Cancel</button>
  </div></div>`;
}
async function deleteAccount() {
  const m = state.modal;
  if (!m || m.type !== "deleteAccount" || m.busy) return;
  if (m.confirm.trim().toUpperCase() !== "DELETE") { m.error = "Type DELETE to confirm."; render(); return; }
  m.busy = true;
  m.error = "";
  render();
  try {
    await api("POST", "/api/auth/delete-account", { confirm: m.confirm });
    state.modal = null;
    handleLogout();
    state.auth.success = "Your account was deleted.";
  } catch (err) {
    m.busy = false;
    m.error = err.message || "Your account could not be deleted.";
  }
  render();
}
// Profile: a person's own name, units and password in one place.
function openProfile() {
  const user = state.auth && state.auth.user;
  if (!user) return;
  state.navOpen = false;
  if (state.notif) state.notif.open = false;
  state.modal = {
    type: "profile", name: user.name || "", loadUnit: normalizeUnit(user.load_unit), distanceUnit: normalizeDistanceUnit(user.distance_unit),
    current: "", next: "", again: "", saving: false
  };
  state.pendingFocus = "profile-name";
  render();
}
function profileHtml(m) {
  const user = (state.auth && state.auth.user) || {};
  const set = (key) => `oninput="state.modal.${key}=this.value"`;
  const pick = (key, value, label) => `<option value="${value}" ${m[key] === value ? "selected" : ""}>${label}</option>`;
  return `<div class="modal-back" onclick="if(event.target===this){state.modal=null;render()}"><div class="modal edit-modal wide profile-modal" role="dialog" aria-label="Profile" onclick="event.stopPropagation()">
    <h3>Profile</h3>
    <div class="modal-body edit-fields grid">
      <label class="edit-field span"><span>Name</span><input class="field" data-focus="profile-name" maxlength="255" autocomplete="name" value="${esc(m.name)}" ${set("name")}></label>
      <label class="edit-field span"><span>Email</span><input class="field" value="${esc(user.email || "")}" disabled><div class="hint">You sign in with this.${state.role === "athlete" ? " Ask your coach to change it." : ""}</div></label>
      <label class="edit-field"><span>Weight unit</span><select class="field" data-focus="profile-load" onchange="state.modal.loadUnit=this.value">${pick("loadUnit", "kg", "Kilograms (kg)")}${pick("loadUnit", "lbs", "Pounds (lbs)")}</select></label>
      <label class="edit-field"><span>Distance unit</span><select class="field" data-focus="profile-distance" onchange="state.modal.distanceUnit=this.value">${["m", "km", "yd", "mi"].map((unit) => pick("distanceUnit", unit, distanceChoice(unit).replace(/^./, (c) => c.toUpperCase()))).join("")}</select></label>
      <div class="edit-field span"><div class="hint">Units are for your own workouts: the weights and distances you see and log.</div></div>
      <div class="edit-field span profile-section"><span class="edit-label">Password</span><div class="hint">${user.password_is_temporary ? "You are signed in with the temporary password from your welcome email. Choose your own here." : "Leave these empty to keep your password."}</div></div>
      <label class="edit-field span"><span>Current password</span><input class="field" type="password" data-focus="profile-current" autocomplete="current-password" value="${esc(m.current)}" ${set("current")}><div class="hint">If you have only ever signed in with Google, leave this empty.</div></label>
      <label class="edit-field"><span>New password</span><input class="field" type="password" data-focus="profile-next" autocomplete="new-password" value="${esc(m.next)}" ${set("next")}><div class="hint">At least 6 characters.</div></label>
      <label class="edit-field"><span>New password again</span><input class="field" type="password" data-focus="profile-again" autocomplete="new-password" value="${esc(m.again)}" ${set("again")}></label>
      <div class="edit-field span profile-section"><span class="edit-label">Notifications</span><button type="button" class="pill" onclick="openNotificationSettings()">Notification settings</button></div>
      <div class="edit-field span profile-section"><span class="edit-label">Your information</span><div class="profile-links">${healthInNav() ? `<button type="button" class="pill" onclick="state.modal=null;go('health')">Apple Health</button>` : ""}<a class="pill" href="/privacy" target="_blank" rel="noopener">Privacy policy</a><button type="button" class="pill danger" onclick="openDeleteAccount()">Delete my account</button></div></div>
    </div>
    <div class="modal-foot"><button class="full" type="button" onclick="state.modal=null;render()">Cancel</button><button class="full save" type="button" ${m.saving ? "disabled" : ""} onclick="saveProfile()">${m.saving ? "Saving…" : "Save"}</button></div>
  </div></div>`;
}
async function saveProfile() {
  const m = state.modal;
  if (!m || m.type !== "profile" || m.saving) return;
  const name = (m.name || "").trim();
  if (!name) { toast("A name is required"); return; }
  const newPassword = !!(m.next || m.again || m.current);
  if (newPassword && (m.next || "").length < 6) { toast("The new password needs at least 6 characters"); return; }
  if (newPassword && m.next !== m.again) { toast("The two new passwords do not match"); return; }
  m.saving = true;
  render();
  try {
    const saved = await api("PUT", "/api/auth/me", { name, load_unit: m.loadUnit, distance_unit: m.distanceUnit });
    const user = state.auth.user;
    Object.assign(user, { name: saved.name || name });
    applyAthleteUnit(user.id, saved.load_unit || m.loadUnit);
    applyAthleteDistance(user.id, saved.distance_unit || m.distanceUnit);
    ((state.gymContext && state.gymContext.athletes) || []).concat((state.gymContext && state.gymContext.coaches) || []).forEach((row) => { if (row.id === user.id) row.name = user.name; });
    if (newPassword) {
      // The name and units are saved by now; a wrong current password leaves the dialog open.
      await api("POST", "/api/auth/change-password", { current_password: m.current || "", new_password: m.next });
      user.password_is_temporary = false;
      // Keep Supabase's copy in step too, for anything that signs in through it.
      if (window.supabaseClient && window.supabaseClient.auth) {
        try { await window.supabaseClient.auth.updateUser({ password: m.next }); } catch (_) { /* the app's own password is set */ }
      }
    }
  } catch (err) {
    m.saving = false;
    toast(err.message || "Could not save your profile");
    render();
    return;
  }
  if (state.modal === m) state.modal = null;
  toast(newPassword ? "Profile saved and password changed" : "Profile saved");
  render();
}
let invitingAthlete = false;
async function sendAthleteInvite(userId) {
  if (invitingAthlete) return;
  invitingAthlete = true;
  toast("Sending invite…");
  try {
    const res = await api("POST", "/api/gym/athletes/" + userId + "/invite", { redirect_to: inviteRedirect() });
    if (res.temporary_password) {
      const row = ((state.gymContext && state.gymContext.athletes) || []).find((a) => a.id === userId);
      showCredentials("Invite sent", (res.message || "") + " It carries a new temporary password; the earlier one no longer works.", row ? row.email : "", res.temporary_password);
      return;
    }
    if (res.status === "waiting") showNotice("Already sent", res.message);
    else toast(res.message || "Invite sent");
  } catch (err) {
    toast(err.message || "Could not send the invite");
  } finally {
    invitingAthlete = false;
  }
}
// A link that opens one athlete's workouts with no password, for a patient who will not make
// an account. The coach may add a line to the email, and gets the link back to pass on another
// way if they like.
function openProgramLink(userId) {
  const row = (state.athletes || []).find((a) => a.serverId === userId);
  if (!row) return;
  state.modal = {
    type: "program-link", userId, name: ((row.first || "") + " " + (row.last || "")).trim(), email: row.email || "",
    hasEmail: !!row.email && !/\.wourkout\.app$/i.test(row.email), linkSignIn: !!row.linkSignIn,
    note: "", busy: false, result: null
  };
  render();
}
// A patient was just added with a link: show it, so "copy the link" has a link to copy.
function showNewProgramLink(made) {
  openProgramLink(made.userId);
  const m = state.modal;
  if (!m || m.type !== "program-link" || m.userId !== made.userId) return false;
  m.linkSignIn = true;
  m.result = { status: made.status, message: "Athlete added. " + made.message, link: made.link };
  render();
  return true;
}
async function sendProgramLink() {
  const m = state.modal;
  if (!m || m.type !== "program-link" || m.busy) return;
  m.busy = true;
  render();
  try {
    m.result = await api("POST", "/api/gym/athletes/" + m.userId + "/program-link", { redirect_to: inviteRedirect(), note: m.note || "" });
    m.linkSignIn = true;
    const row = (state.athletes || []).find((a) => a.serverId === m.userId);
    if (row) row.linkSignIn = true;
  } catch (err) {
    toast(err.message || "Could not send the link");
  }
  m.busy = false;
  render();
}
function askTurnOffLinks() {
  const m = state.modal;
  if (!m || m.type !== "program-link") return;
  state.modal = {
    type: "confirm", parent: m,
    title: `Turn off links for ${m.name}?`,
    body: "Every link they have been sent stops working now, and reminders stop carrying new ones. Their workouts and what they logged stay. You can send a new link at any time.",
    confirmLabel: "Turn off links",
    onConfirm: () => turnOffLinks(m)
  };
  render();
}
async function turnOffLinks(m) {
  try {
    await api("DELETE", "/api/gym/athletes/" + m.userId + "/program-link");
    const row = (state.athletes || []).find((a) => a.serverId === m.userId);
    if (row) row.linkSignIn = false;
    state.modal = null;
    toast("Links turned off for " + m.name);
  } catch (err) {
    state.modal = m;
    toast(err.message || "Could not turn the links off");
  }
  render();
}
function programLinkHtml(m) {
  const r = m.result;
  const close = `<button class="full" type="button" onclick="state.modal=null;render()">${r ? "Done" : "Cancel"}</button>`;
  const body = r
    ? `<div class="ns-banner${r.status === "sent" ? " ok" : ""}">${esc(r.message || "")}</div>
       <label class="edit-field span"><span>The link</span><input class="field" readonly aria-label="Link to their workouts" value="${esc(r.link || "")}" onfocus="this.select()"></label>
       <div class="hint">Anyone with this link can open ${esc(m.name)}'s workouts and log for them until it runs out, so send it only to them.</div>`
    : `<div class="sub">${m.hasEmail ? `Emails ${esc(m.email)} a link that opens their workouts in a browser.` : `${esc(m.name)} has no email address, so nothing is emailed. You get a link to send them yourself.`} No password, nothing to install. They tick off exercises and you see what they log.</div>
       <label class="edit-field span"><span>Add a note to the email (optional)</span><textarea maxlength="1000" data-focus="link-note" oninput="state.modal.note=this.value">${esc(m.note || "")}</textarea></label>
       <div class="hint">The link works for 72 hours. A link that has run out offers to email them a new one, and each workout reminder carries a fresh one.</div>`;
  return `<div class="modal-back"><div class="modal cred-modal" role="dialog" aria-label="Send program link" onclick="event.stopPropagation()">
    <h3>${r ? "Program link" : `Send ${esc(m.name)} their program`}</h3>
    <div class="modal-body">${body}</div>
    ${r
      ? `<button class="full primary" type="button" onclick="copyText(${esc(JSON.stringify(r.link || ""))})">Copy link</button>`
      : `<button class="full primary" type="button" ${m.busy ? "disabled" : ""} onclick="sendProgramLink()">${m.busy ? "Sending…" : (m.hasEmail ? "Send link" : "Make link")}</button>`}
    ${close}
    ${m.linkSignIn ? `<button class="full btn-danger-text" type="button" onclick="askTurnOffLinks()">Turn off links for ${esc(m.name)}</button>` : ""}
  </div></div>`;
}
function assignedGroups(value) {
  return String(value || "").split(",").map((part) => part.trim()).filter(Boolean);
}
function parseRosterLine(line) {
  const raw = String(line || "").trim();
  if (!raw) return null;
  const found = raw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  const email = found ? found[0] : "";
  let name = raw;
  if (email) name = raw.replace(email, " ").replace(/[<>(),]/g, " ");
  name = name.replace(/\s+/g, " ").trim();
  if (!name && email) name = email.split("@")[0];
  if (!name) return null;
  const parts = name.split(" ");
  return { first: parts[0], last: parts.slice(1).join(" "), email };
}
// ---- Roster and library imports ------------------------------------------------------
// One reader for CSV files and cells pasted from a spreadsheet: tabs or commas, quoted cells,
// any line ending. Blank rows are dropped.
function parseTable(text) {
  const src = String(text || "").replace(/^\ufeff/, "");
  const firstLine = src.split(/\r?\n/).find((line) => line.trim()) || "";
  const delim = firstLine.indexOf("\t") >= 0 ? "\t" : (firstLine.indexOf(",") >= 0 ? "," : (firstLine.indexOf(";") >= 0 ? ";" : ","));
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
      continue;
    }
    if (ch === '"' && cell.trim() === "") { cell = ""; quoted = true; }
    else if (ch === delim) { row.push(cell.trim()); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell.trim());
  rows.push(row);
  return rows.filter((r) => r.some((c) => c !== ""));
}
function headerKey(cell) {
  return String(cell || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROSTER_HEADERS = {
  name: ["name", "full name", "athlete", "athlete name", "client", "client name", "player"],
  first: ["first", "first name", "firstname", "given name"],
  last: ["last", "last name", "lastname", "surname", "family name"],
  email: ["email", "e mail", "email address", "e mail address", "mail"]
};
// People from pasted text or a CSV. A heading row picks the columns; without one each line is
// read the old way: an email anywhere on it, the rest is the name.
function rosterFromText(text) {
  const rows = parseTable(text);
  if (!rows.length) return [];
  const columns = {};
  rows[0].forEach((cell, index) => {
    const key = headerKey(cell);
    Object.keys(ROSTER_HEADERS).forEach((field) => {
      if (columns[field] == null && ROSTER_HEADERS[field].indexOf(key) >= 0) columns[field] = index;
    });
  });
  const hasHeader = (columns.name != null || columns.first != null || columns.email != null) && !rows[0].some((cell) => EMAIL_RE.test(cell));
  if (!hasHeader) {
    return String(text || "").split(/\r?\n/).map((line) => parseRosterLine(line.replace(/\t/g, " "))).filter(Boolean);
  }
  return rows.slice(1).map((row) => {
    const pick = (field) => (columns[field] != null ? String(row[columns[field]] || "").trim() : "");
    let first = pick("first");
    let last = pick("last");
    const full = pick("name");
    if (!first && !last && full) {
      const parts = full.split(/\s+/);
      first = parts[0] || "";
      last = parts.slice(1).join(" ");
    }
    const email = pick("email");
    if (!first && !last && email) first = email.split("@")[0];
    return { first, last, email };
  }).filter((p) => p.first || p.last || p.email);
}
// What each row will do: be made, join the group (already in the gym), or be skipped and why.
function rosterPreview(people, ctx) {
  const known = {};
  ((ctx && ctx.athletes) || []).forEach((a) => { if (a.email) known[String(a.email).toLowerCase()] = a; });
  const seen = {};
  const rows = (people || []).map((p) => {
    const name = ((p.first || "") + " " + (p.last || "")).trim();
    const email = String(p.email || "").trim();
    const key = email ? email.toLowerCase() : "name:" + name.toLowerCase();
    let status = "new";
    if (!name) status = "no-name";
    else if (email && !EMAIL_RE.test(email)) status = "bad-email";
    else if (seen[key]) status = "duplicate";
    else if (email && known[email.toLowerCase()]) status = "existing";
    seen[key] = true;
    return { first: p.first || "", last: p.last || "", name, email, status };
  });
  return { rows, ready: rows.filter((r) => r.status === "new" || r.status === "existing").length };
}
const ROSTER_STATUS = {
  "new": ["green", "New"],
  existing: ["blue", "Already here: joins the group"],
  duplicate: ["amber", "Skipped: listed twice"],
  "bad-email": ["red", "Skipped: email looks wrong"],
  "no-name": ["red", "Skipped: no name"]
};
function uploadPreviewHtml(preview) {
  const body = preview.rows.map((r) => {
    const tag = ROSTER_STATUS[r.status] || ["", r.status];
    return `<tr><td>${esc(r.name || "—")}</td><td>${esc(r.email || "—")}</td><td><span class="ui-badge ${tag[0]}">${esc(tag[1])}</span></td></tr>`;
  }).join("");
  const noEmail = preview.rows.filter((r) => r.status === "new" && !r.email).length;
  return `<section class="ui-card">
    ${uiCardHead("Preview", preview.rows.length)}
    ${noEmail ? `<div class="ui-card-body ui-hint" style="padding-bottom:0">${noEmail} without an email can't be sent an invite. Add one later from Athletes → Edit, then Send invite.</div>` : ""}
    <div class="ui-table-wrap"><table class="ui-table"><thead><tr><th>Name</th><th>Email</th><th></th></tr></thead><tbody>${body}</tbody></table></div>
  </section>`;
}
function loadUploadFile(input) {
  const file = input && input.files && input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    state.toolForm.uploadText = String(reader.result || "");
    previewUpload();
  };
  reader.onerror = () => toast("Could not read that file");
  reader.readAsText(file);
}
function previewUpload() {
  const box = document.getElementById("uploadBox");
  if (box) state.toolForm.uploadText = box.value;
  const people = rosterFromText(state.toolForm.uploadText || "");
  if (!people.length) { state.uploadPreview = null; toast("Paste at least one name"); render(); return; }
  state.uploadPreview = rosterPreview(people, state.gymContext);
  render();
}
async function importUsers() {
  const box = document.getElementById("uploadBox");
  if (box) state.toolForm.uploadText = box.value;
  const select = document.getElementById("uploadGroup");
  const rawVal = ((select && select.value) || state.toolForm.uploadTeamId || state.toolForm.uploadGroup || "").trim();
  if (!rawVal) { toast("Choose a group"); return; }
  const preview = state.uploadPreview || rosterPreview(rosterFromText(state.toolForm.uploadText || ""), state.gymContext);
  const people = preview.rows.filter((r) => r.status === "new" || r.status === "existing");
  if (!people.length) { toast("Paste at least one name"); return; }

  const ctx = state.gymContext;
  const teams = ctx && Array.isArray(ctx.teams) ? ledTeams(ctx) : [];
  const teamObj = teams.find((t) => String(t.id) === rawVal || t.name === rawVal);

  if (teamObj && state.auth && state.auth.token) {
    // A second click while the first is on its way would send the list twice.
    if (state.toolForm.importing) return;
    state.toolForm.importing = true;
    const calEl = document.getElementById("upload-calendar");
    const calChoice = calEl ? calEl.value : (state.toolForm.uploadCalendar == null ? "new" : String(state.toolForm.uploadCalendar));
    try {
      const payload = {
        team_id: teamObj.id,
        redirect_to: inviteRedirect(),
        calendar_id: calChoice && calChoice !== "new" ? parseInt(calChoice, 10) : null,
        new_calendar: calChoice === "new",
        athletes: people.map((p) => ({
          name: p.name,
          email: p.email || null
        }))
      };
      const res = await api("POST", "/api/gym/athletes/bulk", payload);
      await loadGymContext();
      state.toolForm.uploadText = "";
      state.uploadPreview = null;
      state.toolForm.uploadTeamId = String(teamObj.id);
      state.userTab = "athletes";
      const count = (res && res.added_count) || people.length;
      const invited = ((res && res.users) || []).filter((row) => row.invite_status === "sent" || row.invite_status === "reset_sent").length;
      const unsent = ((res && res.users) || []).filter((row) => row.invite_status === "failed" || row.invite_status === "not_configured");
      let note = invited ? " · " + invited + " invite email" + (invited === 1 ? "" : "s") + " sent" : "";
      if (unsent.length) note += " · " + unsent[0].invite_message;
      toast(count + " athlete" + (count === 1 ? "" : "s") + " added to " + teamObj.name + note);
      render();
      return;
    } catch (err) {
      toast(err.message || "Could not import athletes");
      console.error(err);
      return;
    } finally {
      state.toolForm.importing = false;
    }
  }

  people.forEach((person) => {
    const id = uid();
    state.athletes.push({
      id, first: person.first, last: person.last, email: person.email,
      activity: "N/A", groups: rawVal, cals: "All"
    });
    ATHLETES.push({ id, name: person.name, email: person.email });
    state.calendars[id] = {};
  });
  state.toolForm.uploadGroup = rawVal;
  state.toolForm.uploadText = "";
  state.uploadPreview = null;
  state.userTab = "groups";
  toast(people.length + " athlete" + (people.length === 1 ? "" : "s") + " added to " + rawVal);
  render();
}
// A spreadsheet of exercises: headings pick the columns, and a sheet without headings is read
// as one exercise name per row.
const LIBRARY_HEADERS = {
  name: ["name", "exercise", "exercise name", "movement", "title"],
  category: ["category", "type", "exercise type", "category name"],
  default_sets: ["sets", "default sets", "set"],
  default_reps: ["reps", "default reps", "repetitions", "rep"],
  default_load: ["load", "weight", "default load", "load kg", "load lbs"],
  default_rest: ["rest", "rest s", "rest seconds", "rest sec", "default rest"],
  default_time: ["time", "time s", "seconds", "duration", "default time"],
  default_distance: ["distance", "default distance"],
  default_notes: ["notes", "note", "cues", "coaching cues", "description", "instructions"],
  video_url: ["video", "video url", "video link", "link", "url", "youtube", "youtube link"]
};
const LIBRARY_FIELD_LABEL = {
  category: "Category", default_sets: "Sets", default_reps: "Reps", default_load: "Load", default_rest: "Rest",
  default_time: "Time", default_distance: "Distance", default_notes: "Notes", video_url: "Video"
};
function libraryRowsFromText(text) {
  const table = parseTable(text);
  if (!table.length) return { rows: [], columns: [] };
  const columns = {};
  table[0].forEach((cell, index) => {
    const key = headerKey(cell);
    Object.keys(LIBRARY_HEADERS).forEach((field) => {
      if (columns[field] == null && LIBRARY_HEADERS[field].indexOf(key) >= 0) columns[field] = index;
    });
  });
  const headed = columns.name != null;
  const body = headed ? table.slice(1) : table;
  if (!headed) columns.name = 0;
  const rows = body.map((cells, index) => {
    const row = { line: index + (headed ? 2 : 1) };
    Object.keys(columns).forEach((field) => {
      const value = String(cells[columns[field]] == null ? "" : cells[columns[field]]).trim();
      if (value) row[field] = value;
    });
    if (row.category) {
      const canon = canonicalCategory(row.category);
      row.categoryFrom = row.category;
      row.category = EXERCISE_CATEGORIES.indexOf(canon) >= 0 ? canon : "Strength";
    }
    if (row.default_sets != null) {
      const n = parseInt(row.default_sets, 10);
      if (isNaN(n)) delete row.default_sets;
      else row.default_sets = Math.max(0, Math.min(10, n));
    }
    return row;
  }).filter((row) => Object.keys(row).some((key) => key !== "line"));
  return { rows, columns: Object.keys(columns).filter((field) => field !== "name") };
}
function libraryImportPreview(parsed) {
  const known = {};
  (state.serverExercises || []).forEach((row) => { known[String(row.name || "").toLowerCase()] = row; });
  const seen = {};
  const rows = parsed.rows.map((row) => {
    const key = String(row.name || "").toLowerCase();
    let status = "new";
    if (!row.name) status = "no-name";
    else if (seen[key]) status = "duplicate";
    else if (known[key]) status = known[key].hidden ? "hidden" : "existing";
    seen[key] = true;
    return Object.assign({ status }, row);
  });
  return { rows, columns: parsed.columns };
}
function openLibraryImport() {
  state.modal = { type: "library-import", text: "", onExisting: "skip", preview: null, result: null, busy: false };
  state.pendingFocus = "library-import-box";
  render();
}
function previewLibraryImport() {
  const m = state.modal;
  if (!m || m.type !== "library-import") return;
  const box = document.getElementById("library-import-box");
  if (box) m.text = box.value;
  const parsed = libraryRowsFromText(m.text);
  if (!parsed.rows.length) { toast("Paste or choose a file with at least one exercise"); return; }
  m.preview = libraryImportPreview(parsed);
  m.result = null;
  render();
}
function loadLibraryFile(input) {
  const file = input && input.files && input.files[0];
  const m = state.modal;
  if (!file || !m) return;
  const reader = new FileReader();
  reader.onload = () => { m.text = String(reader.result || ""); previewLibraryImport(); };
  reader.onerror = () => toast("Could not read that file");
  reader.readAsText(file);
}
async function runLibraryImport() {
  const m = state.modal;
  if (!m || m.type !== "library-import" || !m.preview || m.busy) return;
  const rows = m.preview.rows
    .filter((row) => row.status === "new" || row.status === "existing" || row.status === "hidden")
    .map((row) => {
      const out = {};
      ["name"].concat(Object.keys(LIBRARY_FIELD_LABEL)).forEach((field) => { if (row[field] != null && row[field] !== "") out[field] = row[field]; });
      return out;
    });
  if (!rows.length) { toast("Nothing to import"); return; }
  m.busy = true;
  render();
  try {
    const res = await api("POST", "/api/exercises/bulk", { rows, on_existing: m.onExisting });
    await loadExercises();
    const parts = [];
    if (res.created) parts.push(res.created + " added");
    if (res.updated) parts.push(res.updated + " updated");
    if (res.skipped) parts.push(res.skipped + " already there");
    if (res.unhidden) parts.push(res.unhidden + " shown again");
    toast(parts.length ? "Exercises: " + parts.join(", ") : "No exercises changed");
    if (res.errors && res.errors.length) {
      m.result = res;
      m.busy = false;
      if (state.modal === m) render();
      return;
    }
    state.modal = null;
    render();
  } catch (err) {
    m.busy = false;
    toast(err.message || "Could not import those exercises");
    render();
  }
}
const LIBRARY_STATUS = {
  "new": ["green", "New"],
  existing: ["blue", "In library"],
  hidden: ["blue", "Hidden: shows again"],
  duplicate: ["amber", "Listed twice"],
  "no-name": ["red", "No name"]
};
function libraryImportHtml(m) {
  const preview = m.preview;
  let table = "";
  if (preview) {
    const cols = preview.columns;
    const head = `<tr><th>Exercise</th>${cols.map((field) => `<th>${esc(LIBRARY_FIELD_LABEL[field])}</th>`).join("")}<th></th></tr>`;
    const body = preview.rows.map((row) => {
      const tag = LIBRARY_STATUS[row.status] || ["", row.status];
      const cells = cols.map((field) => {
        let value = row[field] == null ? "" : String(row[field]);
        if (field === "category" && row.categoryFrom && row.categoryFrom !== row.category) value = row.categoryFrom + " → " + row.category;
        return `<td>${esc(value.length > 40 ? value.slice(0, 40) + "…" : value)}</td>`;
      }).join("");
      return `<tr><td>${esc(row.name || "—")}</td>${cells}<td><span class="ui-badge ${tag[0]}">${esc(tag[1])}</span></td></tr>`;
    }).join("");
    const counts = { "new": 0, existing: 0, hidden: 0 };
    preview.rows.forEach((row) => { if (counts[row.status] != null) counts[row.status] += 1; });
    const already = counts.existing + counts.hidden;
    table = `<div class="import-summary">${counts["new"]} new · ${already} already in the library</div>
      ${already ? `<div class="row import-existing">For names already in the library:
        <label class="chk"><input type="radio" name="lib-existing" ${m.onExisting !== "update" ? "checked" : ""} onchange="state.modal.onExisting='skip'"> Leave them as they are</label>
        <label class="chk"><input type="radio" name="lib-existing" ${m.onExisting === "update" ? "checked" : ""} onchange="state.modal.onExisting='update'"> Fill in from the file (blank cells change nothing)</label></div>` : ""}
      <div class="import-scroll"><table class="import-table">${head}${body}</table></div>`;
  }
  const errors = m.result && m.result.errors && m.result.errors.length
    ? `<div class="import-errors"><b>Not imported:</b>${m.result.errors.map((e) => `<div>Row ${e.row}: ${esc(e.message)}</div>`).join("")}</div>`
    : "";
  return `<div class="modal-back" onclick="if(event.target===this){state.modal=null;render()}"><div class="modal edit-modal import-modal" onclick="event.stopPropagation()">
    <h3>Import exercises</h3>
    <div class="sub">Paste cells from a spreadsheet or choose a CSV file. A heading row picks the columns: Name, Category, Sets, Reps, Load, Rest, Time, Distance, Notes, Video. Without headings, each row is one exercise name.</div>
    <textarea class="field" id="library-import-box" data-focus="library-import-box" rows="6" placeholder="Name&#9;Category&#9;Reps&#9;Video&#10;Goblet Squat&#9;Strength&#9;8&#9;https://youtu.be/..." oninput="state.modal.text=this.value;if(state.modal.preview){state.modal.preview=null;render()}">${esc(m.text || "")}</textarea>
    <div class="row">
      <label class="pill file-btn">Choose CSV file<input type="file" accept=".csv,.txt,text/csv,text/plain" onchange="loadLibraryFile(this)"></label>
      <button type="button" class="pill" onclick="previewLibraryImport()">Preview</button>
    </div>
    ${table}
    ${errors}
    ${preview ? `<button class="full save" type="button" ${m.busy ? "disabled" : ""} onclick="runLibraryImport()">${m.busy ? "Importing…" : "Import"}</button>` : ""}
    <button class="full" type="button" onclick="state.modal=null;render()">${m.result ? "Close" : "Cancel"}</button>
  </div></div>`;
}
// ---- TeamBuildr import ------------------------------------------------------------------
// The server reads the PDF and suggests library matches; nothing is saved until the coach
// has checked the exercises and picked a start date. The days then go through the same
// autosave Build uses, so they save exactly as hand-built days do.
function openTeamBuildrImport(ev) {
  if (ev) ev.stopPropagation();
  state.athleteMenu = false;
  const target = athlete();
  if (!target || !target.isCalendar) { toast("Open a calendar in Build first"); return; }
  state.modal = { type: "tb-import", step: "pick", target: target.id, targetName: target.name, busy: false };
  render();
}
async function loadTeamBuildrFile(input) {
  const file = input && input.files && input.files[0];
  const m = state.modal;
  if (!file || !m || m.type !== "tb-import") return;
  m.busy = true;
  m.fileName = file.name;
  render();
  try {
    const body = await file.arrayBuffer();
    const headers = { "Content-Type": "application/pdf" };
    if (state.auth && state.auth.token) headers.Authorization = "Bearer " + state.auth.token;
    const res = await fetch("/api/import/teambuildr", { method: "POST", headers, body });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || "That PDF could not be read");
    setTeamBuildrData(m, data);
  } catch (err) {
    m.busy = false;
    m.error = err.message || "That PDF could not be read";
  }
  if (state.modal === m) render();
}
// The first date on or after today that falls on the same weekday as the PDF's first day.
function teamBuildrDefaultStart(firstDate) {
  const want = new Date(firstDate + "T12:00:00").getDay();
  let d = APP_TODAY;
  for (let i = 0; i < 7; i++) {
    if (new Date(d + "T12:00:00").getDay() === want) return d;
    d = addDays(d, 1);
  }
  return APP_TODAY;
}
const TB_CATEGORY = { lift: "Strength", circuit: "Circuit" };
function setTeamBuildrData(m, data) {
  m.data = data;
  m.step = "review";
  m.busy = false;
  m.error = "";
  m.placement = "bottom";
  m.start = teamBuildrDefaultStart(data.days[0].date);
  m.choices = {};
  m.kinds = {};
  data.days.forEach((d) => d.items.forEach((it) => {
    if (it.kind === "note" || m.kinds[it.name]) return;
    m.kinds[it.name] = it.kind === "text" ? (it.category || "Warm up") : (TB_CATEGORY[it.kind] || "Strength");
  }));
  Object.keys(data.matches || {}).forEach((name) => {
    const match = data.matches[name];
    const top = (match.suggestions || [])[0];
    if (match.status === "exact" && match.match) m.choices[name] = { mode: "existing", id: match.match.id, name: match.match.name };
    else if (top && top.score >= 0.9) m.choices[name] = { mode: "existing", id: top.id, name: top.name };
    else m.choices[name] = { mode: "new", name, category: m.kinds[name] || "Strength" };
  });
}
function teamBuildrTargetDate(m, date) {
  return addDays(m.start, daysBetween(m.data.days[0].date, date));
}
function pickTeamBuildrMatch(name, value) {
  const m = state.modal;
  if (!m || !m.choices) return;
  const match = (m.data.matches || {})[name] || {};
  if (value === "new") m.choices[name] = { mode: "new", name, category: m.kinds[name] || "Strength" };
  else if (value === "other") m.choices[name] = { mode: "other", name: "", id: null };
  else {
    const id = parseInt(String(value).replace(/^s:/, ""), 10);
    const hit = (match.suggestions || []).find((row) => row.id === id) || (match.match && match.match.id === id ? match.match : null);
    if (hit) m.choices[name] = { mode: "existing", id: hit.id, name: hit.name };
  }
  render();
}
function setTeamBuildrOther(name, typed) {
  const m = state.modal;
  if (!m || !m.choices) return;
  const want = String(typed || "").trim().toLowerCase();
  const hit = (state.serverExercises || []).find((row) => !row.hidden && String(row.name || "").toLowerCase() === want);
  m.choices[name] = hit ? { mode: "existing", id: hit.id, name: hit.name, other: true } : { mode: "other", name: typed, id: null };
  render();
}
function setTeamBuildrCategory(name, category) {
  const m = state.modal;
  if (m && m.choices && m.choices[name]) m.choices[name].category = category;
}
// One imported item as a Build item, under the library name the coach chose.
function teamBuildrItem(it, choices) {
  const pick = choices[it.name];
  const name = pick && pick.name ? pick.name : it.name;
  if (it.kind === "note") {
    const note = fromCatalog({ name: "Note", type: "note" });
    note.note = it.note || "";
    return note;
  }
  if (it.kind === "circuit") {
    const c = fromCatalog({ name, type: "circuit" });
    resizeSets(c, it.rounds || 1);
    c.reps = Array(c.sets).fill("1");
    c.letter = it.letter || "A";
    c.detail = it.detail || "";
    c.note = it.note || "";
    c.completionOnly = true;
    return c;
  }
  const out = fromCatalog({ name, type: "lift" });
  if (it.kind === "text") {
    resizeSets(out, 1);
    out.letter = "";
    out.completionOnly = true;
    out.textOnly = true;
    out.note = it.note || "";
    return out;
  }
  const sets = Math.max(1, Math.min(10, it.sets || 1));
  resizeSets(out, sets);
  // A set past the end of the list repeats the last one (a "3 x 8" row may print fewer cells).
  // A blank set inside the list stays blank: RPE often applies to the last sets only.
  const pad = (arr, fill) => Array.from({ length: sets }, (_, i) => {
    const list = arr || [];
    if (i < list.length) return list[i] == null || String(list[i]) === "" ? fill : String(list[i]);
    const last = list.filter((v) => v != null && String(v) !== "").slice(-1)[0];
    return last != null ? String(last) : fill;
  });
  out.letter = it.letter || "A";
  out.dose = 2;
  out.reps = pad(it.reps, "1");
  out.trackReps = it.track_reps !== false;
  out.trackTime = (it.times || []).length > 0;
  out.times = out.trackTime ? pad(it.times, "") : Array(sets).fill("");
  out.trackDistance = false;
  out.distances = Array(sets).fill("");
  out.perSide = !!it.per_side;
  out.completionOnly = false;
  out.textOnly = false;
  out.props = (out.props || []).filter((key) => key !== "intensity");
  if ((it.intensities || []).some((v) => v)) {
    out.intensities = pad(it.intensities, "");
    out.intensityKind = it.intensity_kind || "rpe";
    out.props.push("intensity");
  }
  // The PDF is the prescription: a library default load of 0 is not a load.
  if ((out.loads || []).every((v) => v === "" || v == null || Number(v) === 0)) {
    out.loads = Array(sets).fill("");
    out.props = out.props.filter((key) => key !== "load");
  }
  out.note = it.note || "";
  return out;
}
function teamBuildrUnresolved(m) {
  return Object.keys(m.choices || {}).filter((name) => m.choices[name].mode === "other");
}
async function runTeamBuildrImport() {
  const m = state.modal;
  if (!m || m.type !== "tb-import" || !m.data || m.busy) return;
  const open = teamBuildrUnresolved(m);
  if (open.length) { toast("Pick a library exercise for " + open[0]); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(m.start || "")) { toast("Choose a start date"); return; }
  if (state.athleteId !== m.target) { toast("Open " + m.targetName + " in Build to import into it"); return; }
  m.busy = true;
  render();
  try {
    const creating = Object.keys(m.choices).filter((name) => m.choices[name].mode === "new");
    for (const name of creating) {
      const made = await ensureExercise(name, m.choices[name].category || "Strength");
      if (made && made.id) rememberCreatedExercise(made);
    }
    if (m.data.days.some((d) => d.items.some((it) => it.kind === "note"))) {
      const note = await ensureExercise("Note", "Notes");
      if (note && note.id) rememberCreatedExercise(note);
    }
    // The days it lands on must be loaded, so Replace replaces what is saved there.
    const landing = m.data.days.map((d) => teamBuildrTargetDate(m, d.date)).sort();
    if (landing.length && calendarNeedsLoad(m.target, landing[0], landing[landing.length - 1])
      && !(await ensureCalendarRange(m.target, landing[0], landing[landing.length - 1]))) {
      throw new Error("Could not load the days this program lands on. Try again.");
    }
    if (state.modal !== m) return;
    snapshot();
    let count = 0;
    m.data.days.forEach((d) => {
      const date = teamBuildrTargetDate(m, d.date);
      const day = ensureDay(date, m.target);
      const items = d.items.map((it) => teamBuildrItem(it, m.choices));
      day.items = m.placement === "replace" ? items : (day.items || []).concat(items);
      count += items.length;
      noteDayEdit(date, m.target);
    });
    flushAutosaves();
    const days = m.data.days.length;
    const start = m.start;
    state.modal = null;
    state.weekStart = sundayOf(start);
    state.buildOrigin = null;
    state.buildWeekCount = 0;
    state.buildJumpWeek = sundayOf(start);
    toast(`Imported ${days} day${days === 1 ? "" : "s"} (${count} items) from ${fmtShort(start)}. Saving…`);
    render();
  } catch (err) {
    m.busy = false;
    toast(err.message || "Could not import that program");
    render();
  }
}
function teamBuildrMatchRow(m, name) {
  const match = (m.data.matches || {})[name] || {};
  const choice = m.choices[name] || {};
  const sel = (value, label) => `<option value="${esc(value)}" ${value === (choice.mode === "new" ? "new" : choice.mode === "other" || choice.other ? "other" : "s:" + choice.id) ? "selected" : ""}>${esc(label)}</option>`;
  const options = (match.suggestions || []).map((row) => sel("s:" + row.id, row.name + " (" + Math.round(row.score * 100) + "% match)")).join("")
    + sel("new", "Create new: " + name) + sel("other", "Another library exercise…");
  const other = choice.mode === "other" || choice.other
    ? `<input class="field tb-other" list="tb-library" placeholder="Type a library exercise" aria-label="Library exercise for ${esc(name)}" value="${esc(choice.name || "")}" onchange="setTeamBuildrOther(${esc(JSON.stringify(name))}, this.value)">`
    : "";
  const category = choice.mode === "new"
    ? `<select class="field tb-cat" aria-label="Category for ${esc(name)}" onchange="setTeamBuildrCategory(${esc(JSON.stringify(name))}, this.value)">${EXERCISE_CATEGORIES.filter((c) => c !== "Questionnaire" && c !== "Notes").map((c) => `<option ${c === (choice.category || "Strength") ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>`
    : "";
  return `<tr><td class="tb-name">${esc(name)}</td><td><select class="field" aria-label="Library match for ${esc(name)}" onchange="pickTeamBuildrMatch(${esc(JSON.stringify(name))}, this.value)">${options}</select>${other}${category}</td></tr>`;
}
function teamBuildrImportHtml(m) {
  const close = `<button class="full" type="button" onclick="state.modal=null;render()">Cancel</button>`;
  if (m.step === "pick" || !m.data) {
    return `<div class="modal-back" onclick="if(event.target===this){state.modal=null;render()}"><div class="modal edit-modal import-modal" onclick="event.stopPropagation()">
      <h3>Import a TeamBuildr program</h3>
      <div class="sub">In TeamBuildr, print the athlete's workouts and save them as a PDF. Choose that PDF here. Nothing is added to ${esc(m.targetName)} until you have checked it.</div>
      <label class="pill file-btn tb-pick">${m.busy ? "Reading " + esc(m.fileName || "PDF") + "…" : "Choose PDF"}<input type="file" accept="application/pdf,.pdf" ${m.busy ? "disabled" : ""} onchange="loadTeamBuildrFile(this)"></label>
      ${m.error ? `<div class="import-errors">${esc(m.error)}</div>` : ""}
      ${close}
    </div></div>`;
  }
  const days = m.data.days;
  const last = teamBuildrTargetDate(m, days[days.length - 1].date);
  const cal = state.calendars[m.target] || {};
  const busyDays = days.filter((d) => {
    const existing = cal[teamBuildrTargetDate(m, d.date)];
    return existing && (existing.items || []).length;
  }).length;
  const names = Object.keys(m.choices);
  const exact = names.filter((name) => ((m.data.matches || {})[name] || {}).status === "exact");
  const check = names.filter((name) => exact.indexOf(name) < 0);
  const creating = names.filter((name) => m.choices[name].mode === "new").length;
  const preview = days.map((d) => {
    const items = d.items.map((it) => teamBuildrItem(it, m.choices));
    const rows = items.map((it) => it.type === "note"
      ? `<div class="tb-item tb-note">${esc(String(it.note || "").split("\n")[0])}</div>`
      : `<div class="tb-item">${it.letter ? `<b class="tb-letter">${esc(it.letter)}</b>` : `<span class="tb-letter"></span>`}<span>${esc(it.name)}</span><span class="tb-sub">${esc(isTextOnlyItem(it) ? String(it.note || "").split("\n")[0] : scriptLine(it, { plain: true }))}</span></div>`).join("");
    return `<div class="tb-day"><div class="tb-day-h">${esc(fmtDay(teamBuildrTargetDate(m, d.date)))} <span class="tb-sub">from ${esc(fmtShort(d.date))}</span></div>${rows}</div>`;
  }).join("");
  const libraryOptions = (state.serverExercises || []).filter((row) => !row.hidden).map((row) => `<option value="${esc(row.name)}"></option>`).join("");
  const unresolved = teamBuildrUnresolved(m).length;
  return `<div class="modal-back" onclick="if(event.target===this){state.modal=null;render()}"><div class="modal edit-modal import-modal tb-modal" onclick="event.stopPropagation()">
    <h3>Import into ${esc(m.targetName)}</h3>
    <div class="sub">${esc(m.fileName || "TeamBuildr PDF")}${m.data.athlete ? " · " + esc(m.data.athlete) : ""} · ${days.length} day${days.length === 1 ? "" : "s"}, ${esc(fmtShort(days[0].date))} – ${esc(fmtShort(days[days.length - 1].date))}</div>
    <div class="tb-section">
      <label class="edit-field"><span>Start on</span><input class="field" type="date" value="${esc(m.start)}" onchange="state.modal.start=this.value;render()"></label>
      <div class="hint">Lands on ${esc(fmtDay(m.start))} – ${esc(fmtDay(last))}, keeping TeamBuildr's spacing between days.${busyDays ? ` ${busyDays} of those days already have workouts.` : ""}</div>
      <div class="row">
        <label class="chk"><input type="radio" name="tb-place" ${m.placement !== "replace" ? "checked" : ""} onchange="state.modal.placement='bottom'"> Add below what is there</label>
        <label class="chk"><input type="radio" name="tb-place" ${m.placement === "replace" ? "checked" : ""} onchange="state.modal.placement='replace'"> Replace what is there</label>
      </div>
    </div>
    <div class="tb-section">
      <div class="tb-section-h">Exercises</div>
      <div class="hint">${exact.length} matched your library by name.${check.length ? ` Check the ${check.length} below: pick a library match or create a new exercise.` : ""}${creating ? ` ${creating} new exercise${creating === 1 ? "" : "s"} will be added to your library.` : ""}</div>
      ${check.length ? `<div class="import-scroll"><table class="import-table tb-matches">${check.map((name) => teamBuildrMatchRow(m, name)).join("")}</table></div>` : ""}
      <datalist id="tb-library">${libraryOptions}</datalist>
    </div>
    ${(m.data.warnings || []).length ? `<div class="import-errors"><b>Check these:</b>${m.data.warnings.map((w) => `<div>${esc(w)}</div>`).join("")}</div>` : ""}
    <div class="tb-section">
      <div class="tb-section-h">Preview</div>
      <div class="import-scroll tb-preview">${preview}</div>
    </div>
    <button class="full save" type="button" ${m.busy || unresolved ? "disabled" : ""} onclick="runTeamBuildrImport()">${m.busy ? "Importing…" : `Import ${days.length} day${days.length === 1 ? "" : "s"}`}</button>
    ${close}
  </div></div>`;
}
function exportData() {
  const blob = new Blob([JSON.stringify({ calendars: state.calendars, athletes: state.athletes, coaches: state.coaches }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "wourkout-export.json";
  a.click();
}
function removeUser(id) {
  const row = state.coaches.concat(state.athletes).find((c) => c.id === id);
  const name = row ? ((row.first || "") + " " + (row.last || "")).trim() || row.email : "this person";
  const athlete = !row || row.role !== "coach";
  state.modal = {
    type: "confirm",
    title: "Remove " + name + "?",
    body: athlete
      ? "Their account and logged sets are removed. Their calendar stays, with all its workouts, and anyone else on it keeps it."
      : "They lose coach access to this gym.",
    confirmLabel: "Remove",
    onConfirm: () => { state.modal = null; render(); removeUserNow(id); }
  };
  render();
}
async function removeUserNow(id) {
  const row = state.coaches.concat(state.athletes).find((c) => c.id === id);
  const serverId = row ? row.serverId : (String(id).startsWith("srv") ? parseInt(String(id).slice(3), 10) : (String(id).startsWith("u") || String(id).startsWith("c") ? parseInt(String(id).slice(1), 10) : null));
  if (serverId) {
    try {
      if (state.auth && state.auth.token && state.auth.user && state.auth.user.gym_id) {
        if (row && row.role === "coach") {
          await api("DELETE", "/api/gym/coaches/" + serverId);
        } else {
          await api("DELETE", "/api/gym/athletes/" + serverId);
        }
        await loadGymContext();
        toast("User removed");
        render();
        return;
      } else {
        await api("DELETE", "/api/users/" + serverId);
      }
    } catch (e) {
      toast(e.message || "Could not remove user");
      console.warn("Failed to delete user on server:", e);
      return;
    }
  }
  state.coaches = state.coaches.filter((c) => c.id !== id);
  state.athletes = state.athletes.filter((c) => c.id !== id);
  const aIdx = ATHLETES.findIndex((a) => a.id === id || (row && a.email === row.email));
  if (aIdx >= 0) ATHLETES.splice(aIdx, 1);
  toast("User removed");
  render();
}
// Calendars by a label that stays unique when two share a name.
function calendarChoices() {
  const calendars = ((state.gymContext && state.gymContext.calendars) || []).slice().sort((a, b) => a.name.localeCompare(b.name));
  const counts = {};
  calendars.forEach((c) => { counts[c.name] = (counts[c.name] || 0) + 1; });
  return calendars.map((c) => ({ id: c.id, label: counts[c.name] > 1 ? c.name + " (#" + c.id + ")" : c.name }));
}
function signedInAdmin() {
  const user = state.auth && state.auth.user;
  return !!(user && ((user.roles || []).indexOf("admin") >= 0 || user.role === "admin" || state.role === "admin"));
}
function canHideAthlete(row) {
  if (signedInAdmin()) return true;
  const me = state.auth && state.auth.user;
  const team = ((state.gymContext && state.gymContext.teams) || []).find((t) => t.id === row.team_id);
  return !!(me && team && team.coach_id === me.id);
}
function canOwnCalendar(row) {
  if (signedInAdmin()) return true;
  const me = state.auth && state.auth.user;
  return !!(me && row && row.coachId === me.id);
}
function editUser(id) {
  const row = state.coaches.concat(state.athletes).find((r) => r.id === id);
  if (!row) return;
  const fields = [
    { key: "first", label: "First name", value: row.first || "" },
    { key: "last", label: "Last name", value: row.last || "" },
    { key: "email", label: "Email", value: row.email || "", type: "email" },
    { key: "load_unit", label: "Load unit", value: normalizeUnit(row.load_unit), options: ["kg", "lbs"] },
    { key: "distance_unit", label: "Distance unit", value: distanceChoice(row.distance_unit), options: ["metres", "km", "yards", "miles"] }
  ];
  const choices = calendarChoices();
  if (row.role === "athlete" && row.serverId && choices.length) {
    const current = choices.find((c) => c.id === row.calendar_id) || choices[0];
    fields.push({ key: "calendar", label: "Calendar", value: current.label, options: choices.map((c) => c.label) });
  }
  if (row.role === "athlete" && row.serverId) {
    const own = /^\d\d:\d\d$/.test(row.reminderTime || "");
    fields.push({
      key: "reminder", label: "Workout reminder email",
      value: own ? REMINDER_CHOICES[1] : row.reminderTime === "off" ? REMINDER_CHOICES[2] : REMINDER_CHOICES[0],
      options: REMINDER_CHOICES.slice(),
      hint: "Sent on days that have a workout. Your usual time is under the bell, in Settings."
    });
    fields.push({
      key: "reminder_time", label: "Their own time", type: "time", value: own ? row.reminderTime : "",
      hint: "Used when the reminder is set to their own time. Reminders are checked every 15 minutes."
    });
    if (canHideAthlete(row)) {
      fields.push({
        key: "hidden", label: "Other coaches",
        value: row.hiddenFromCoaches ? "Hidden from other coaches" : "Shared with coaches in this gym",
        options: ["Shared with coaches in this gym", "Hidden from other coaches"],
        hint: "A gym admin still sees a hidden athlete."
      });
    }
  }
  openEdit({
    title: "Edit user",
    fields,
    onSave: (values) => saveUserEdit(row, values)
  });
}
// An athlete's reminder: their coach's usual time, a time of their own, or none.
const REMINDER_CHOICES = ["At my usual time", "At their own time", "No reminders"];
function reminderChoice(values) {
  if (!values || values.reminder == null) return null;
  if (values.reminder === REMINDER_CHOICES[2]) return "off";
  if (values.reminder === REMINDER_CHOICES[1]) {
    const time = String(values.reminder_time || "").slice(0, 5);
    return /^\d\d:\d\d$/.test(time) ? time : "unset";
  }
  return "";
}
function clockLabel(time) {
  const m = String(time || "").match(/^(\d\d):(\d\d)$/);
  if (!m) return "";
  const hour = +m[1];
  return ((hour % 12) || 12) + ":" + m[2] + (hour < 12 ? " am" : " pm");
}
function reminderBadge(row) {
  if (!row || row.role !== "athlete" || !row.reminderTime) return "";
  if (row.reminderTime === "off") return ` <span class="ui-badge" title="No workout reminder emails. Change it under Edit.">No reminders</span>`;
  return ` <span class="ui-badge" title="Their own workout reminder time. Change it under Edit.">Reminder ${esc(clockLabel(row.reminderTime))}</span>`;
}
function editGroup(index) {
  openEdit({
    title: "Edit group",
    fields: [{ key: "name", label: "Group name", value: state.groups[index] || "" }],
    onSave: (values) => {
      const next = (values.name || "").trim();
      if (!next) { toast("Enter a group name"); return; }
      state.modal = null;
      renameGroup(index, next);
    }
  });
}
function editServerGroup(groupId, currentName) {
  openEdit({
    title: "Edit group",
    fields: [{ key: "name", label: "Group name", value: currentName || "" }],
    onSave: async (values) => {
      const next = (values.name || "").trim();
      if (!next) { toast("Enter a group name"); return; }
      try {
        await api("PUT", "/api/groups/" + groupId, { name: next });
        state.modal = null;
        await loadGymContext();
        toast("Group renamed");
      } catch (err) {
        toast(err.message || "Could not rename group");
      }
      render();
    }
  });
}
async function deleteServerGroup(groupId) {
  try {
    await api("DELETE", "/api/groups/" + groupId);
    await loadGymContext();
    toast("Group removed");
  } catch (err) {
    toast(err.message || "Could not remove group");
  }
  render();
}
async function deleteServerJoinCode(codeId) {
  try {
    await api("DELETE", "/api/join-codes/" + codeId);
    await loadGymContext();
    toast("Code removed");
  } catch (err) {
    toast(err.message || "Could not remove code");
  }
  render();
}
function copyText(text) {
  const done = () => toast("Copied");
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(done);
  } else done();
}
function addNamed(kind) {
  const name = (state.toolForm[kind] || "").trim();
  if (!name) { toast("Enter a name first"); return; }
  if (kind === "group" && !state.groups.includes(name)) state.groups.push(name);
  if (kind === "goal") state.goals.push(name);
  if (kind === "packet") state.packets.push(name);
  state.toolForm[kind] = "";
  toast("Saved");
  render();
}
function renameGroup(index, name) {
  const next = name.trim();
  if (!next) return;
  const prev = state.groups[index];
  state.groups[index] = next;
  state.joinCodes.forEach((c) => { if (c.group === prev) c.group = next; });
  state.athletes.forEach((a) => {
    const names = assignedGroups(a.groups);
    const at = names.indexOf(prev);
    if (at >= 0) {
      names[at] = next;
      a.groups = names.join(", ");
    }
  });
  toast("Group renamed");
  render();
}
function removeGroup(index) {
  const name = state.groups[index];
  if (name == null) return;
  state.groups.splice(index, 1);
  state.joinCodes = state.joinCodes.filter((c) => c.group !== name);
  render();
}
function addJoinCode(index) {
  const group = state.groups[index];
  if (!group) { toast("Add a group before creating a code"); return; }
  const used = new Set(state.joinCodes.map((c) => c.code));
  let code = "";
  for (let n = 0; n < 40; n++) {
    const candidate = "NEW" + Math.floor(Math.random() * 90 + 10);
    if (!used.has(candidate)) { code = candidate; break; }
  }
  if (!code) code = "NEW" + String(Date.now()).slice(-4);
  state.joinCodes.push({ code, group });
  toast("Code added for " + group);
  render();
}
function removeJoinCode(index) {
  if (!state.joinCodes[index]) return;
  state.joinCodes.splice(index, 1);
  render();
}
function copyJoinCode(index) {
  const row = state.joinCodes[index];
  if (!row) return;
  const done = () => toast("Copied");
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(row.code).then(done).catch(done);
  } else done();
}
async function loadRoster() {
  try {
    if (state.auth && state.auth.token && state.auth.user && state.auth.user.gym_id) {
      await loadGymContext();
      render();
      return;
    }
    const users = await api("GET", "/api/users");
    users.forEach((u) => {
      const parts = (u.name || "").split(" ");
      const row = {
        id: "srv" + u.id, serverId: u.id, first: parts[0] || u.name, last: parts.slice(1).join(" "),
        email: u.email, activity: "Saved", groups: (u.groups || []).map((g) => g.name).join(", ") || "—", cals: "All", role: u.role
      };
      const list = u.role === "coach" ? state.coaches : state.athletes;
      if (!list.some((r) => r.serverId === u.id || r.email === u.email)) list.push(row);
      if (u.role !== "coach" && !ATHLETES.some((a) => a.email === u.email)) {
        const id = "u" + u.id;
        ATHLETES.push({ id, name: u.name, email: u.email, serverId: u.id });
        if (!state.calendars[id]) state.calendars[id] = {};
      }
    });
    const groups = await api("GET", "/api/groups");
    groups.forEach((g) => { if (!state.groups.includes(g.name)) state.groups.push(g.name); });
    render();
  } catch (err) {
    console.error(err);
  }
}
async function addUserRecord(ev) {
  if (ev) ev.preventDefault();
  const first = (state.toolForm.first || "").trim();
  const last = (state.toolForm.last || "").trim();
  const email = (state.toolForm.email || "").trim();
  const role = state.toolForm.role || (state.userTab === "coaches" ? "coach" : "student");
  if (!first || !email) { toast("First name and email are required"); return; }
  // A second click while the first is on its way would add them twice.
  if (state.toolForm.addingUser) return;
  state.toolForm.addingUser = true;
  render();
  const fullName = (first + " " + last).trim();
  let added = "";
  let newLogin = null;
  let newLink = null;
  let newNotice = null;
  try {
    if (state.auth && state.auth.token && state.auth.user && state.auth.user.gym_id) {
      if (role === "coach") {
        const created = await api("POST", "/api/gym/coaches", { name: fullName, email, redirect_to: inviteRedirect() });
        if (created && created.temporary_password) newLogin = { title: "Coach added", message: created.invite_message || "", email: created.user.email, password: created.temporary_password };
        else if (created && created.invite_message) newNotice = { title: created.invite_status === "already_coach" ? "Already a coach" : "Coach added", message: created.invite_message };
      } else {
        const teams = ledTeams(state.gymContext);
        const teamEl = document.getElementById("user-team-id");
        const teamId = parseInt((teamEl && teamEl.value) || state.toolForm.userTeamId || (teams[0] && teams[0].id), 10);
        if (!teamId) {
          toast("Create a group first in the Groups tab");
          return;
        }
        const calEl = document.getElementById("user-calendar");
        const calChoice = calEl ? calEl.value : (state.toolForm.userCalendar == null ? "new" : String(state.toolForm.userCalendar));
        const created = await api("POST", "/api/gym/athletes", {
          name: fullName, email, team_id: teamId,
          calendar_id: calChoice && calChoice !== "new" ? parseInt(calChoice, 10) : null,
          new_calendar: calChoice === "new",
          redirect_to: inviteRedirect(),
          link_only: state.toolForm.userSignIn === "link"
        });
        added = created && created.invite_message ? "Athlete added. " + created.invite_message : "Athlete added";
        if (created && created.invite_status === "just_added") newNotice = { title: "Already added", message: created.invite_message };
        // No password and no email means the address already had an account.
        if (created && !created.temporary_password && !created.invite_message) newNotice = { title: "Athlete added", message: (created.user.name || email) + " already had an account, so they sign in the way they already do and no email was sent. If they cannot get in, use Send invite to email them a temporary password." };
        if (created && created.invite_link) newLink = { userId: created.user.id, status: created.invite_status, message: created.invite_message || "", link: created.invite_link };
        if (created && created.temporary_password) newLogin = { message: created.invite_message || "", email: created.user.email, password: created.temporary_password };
      }
      await loadGymContext();
      state.toolForm.first = "";
      state.toolForm.last = "";
      state.toolForm.email = "";
      state.userTab = role === "coach" ? "coaches" : "athletes";
      if (newLogin) showCredentials(newLogin.title || "Athlete added", newLogin.message, newLogin.email, newLogin.password);
      else if (newNotice) showNotice(newNotice.title, newNotice.message);
      else if (newLink && showNewProgramLink(newLink)) { /* the dialog shows the link to copy */ }
      else { toast(added || "User added"); render(); }
      return;
    }
    const user = await api("POST", "/api/users", {
      name: fullName, email, role, title: role === "coach" ? "Coach" : "Athlete"
    });
    const row = { id: "srv" + user.id, serverId: user.id, first, last, email, activity: "Just added", groups: "—", cals: "All", role };
    (role === "coach" ? state.coaches : state.athletes).push(row);
    if (role !== "coach") {
      const id = "u" + user.id;
      ATHLETES.push({ id, name: fullName, email, serverId: user.id });
      state.calendars[id] = {};
    }
    state.toolForm.first = "";
    state.toolForm.last = "";
    state.toolForm.email = "";
    state.userTab = role === "coach" ? "coaches" : "athletes";
    toast("User added");
    render();
  } catch (err) {
    toast(err.message || "Could not add that user");
    console.error(err);
  } finally {
    state.toolForm.addingUser = false;
    render();
  }
}
async function addGroupRecord() {
  const name = (state.toolForm.group || "").trim();
  if (!name) { toast("Enter a group name"); return; }
  try {
    await api("POST", "/api/groups", { name });
    if (state.auth && state.auth.token) {
      await refreshSignedInUser();
      await loadGymContext();
    }
    if (!state.groups.includes(name)) state.groups.push(name);
    state.toolForm.group = "";
    toast("Group saved");
  } catch (err) {
    toast(err.message || "Could not create that group");
    console.error(err);
  }
  render();
}
async function saveUserEdit(row, values) {
  if (!row || !values) return;
  const first = (values.first || "").trim();
  const last = (values.last || "").trim();
  const email = (values.email || "").trim();
  if (!first || !email) { toast("First name and email are required"); return; }
  const name = (first + " " + last).trim();
  const loadUnit = normalizeUnit(values.load_unit);
  const distanceUnit = normalizeDistanceUnit(values.distance_unit);
  const chosen = values.calendar ? calendarChoices().find((c) => c.label === values.calendar) : null;
  const calendarChanged = !!(chosen && chosen.id !== row.calendar_id);
  const reminder = row.role === "athlete" && row.serverId ? reminderChoice(values) : null;
  if (reminder === "unset") {
    toast("Pick the time for their reminder");
    return;
  }
  if (row.serverId) {
    const payload = { name, email, load_unit: loadUnit, distance_unit: distanceUnit };
    if (calendarChanged) payload.calendar_id = chosen.id;
    try { await api("PUT", "/api/users/" + row.serverId, payload); }
    catch (err) { toast(err.message || "Could not save user"); console.error(err); return; }
    if (reminder != null && reminder !== (row.reminderTime || "")) {
      try {
        const saved = await api("PUT", "/api/gym/athletes/" + row.serverId + "/reminder", { time: reminder, tz: deviceTimeZone() });
        row.reminderTime = (saved && saved.reminder_time) || "";
      } catch (err) { toast(err.message || "Could not save the reminder time"); console.error(err); return; }
    }
    if (values.hidden) {
      const hidden = values.hidden === "Hidden from other coaches";
      if (hidden !== !!row.hiddenFromCoaches) {
        try {
          const saved = await api("PUT", "/api/gym/athletes/" + row.serverId + "/sharing", { hidden_from_coaches: hidden });
          row.hiddenFromCoaches = !!(saved && saved.hidden_from_coaches);
        } catch (err) { toast(err.message || "Could not change who sees this athlete"); console.error(err); return; }
      }
    }
  }
  if (calendarChanged) {
    row.calendar_id = chosen.id;
    row.cals = chosen.label;
  }
  row.load_unit = loadUnit;
  row.distance_unit = distanceUnit;
  if (row.serverId) {
    applyAthleteUnit(row.serverId, loadUnit);
    applyAthleteDistance(row.serverId, distanceUnit);
  }
  const previousEmail = row.email;
  row.first = first;
  row.last = last;
  row.email = email;
  const athlete = ATHLETES.find((a) => a.id === row.id || a.email === previousEmail || a.email === email);
  if (athlete) {
    athlete.name = name;
    athlete.email = email;
  }
  state.modal = null;
  toast("User saved");
  if (calendarChanged && state.auth && state.auth.token) {
    try { await loadGymContext(); } catch (err) { console.error(err); }
    render();
  }
}

function canonicalCategory(category) {
  const raw = String(category || "").trim();
  const lower = raw.toLowerCase();
  const aliases = {
    strength: "Strength",
    lift: "Strength",
    lifts: "Strength",
    "warm up": "Warm up",
    warmup: "Warm up",
    "warm-up": "Warm up",
    "warm ups": "Warm up",
    warmups: "Warm up",
    "speed/agility/cardio": "Speed/agility/cardio",
    speed: "Speed/agility/cardio",
    agility: "Speed/agility/cardio",
    cardio: "Speed/agility/cardio",
    cooldown: "Cooldown",
    cooldowns: "Cooldown",
    "cool down": "Cooldown",
    "cool-down": "Cooldown",
    circuit: "Circuit",
    circuits: "Circuit",
    questionnaire: "Questionnaire",
    questionnaires: "Questionnaire",
    note: "Notes",
    notes: "Notes"
  };
  if (!lower) return "Strength";
  return aliases[lower] || raw;
}
function intensityKindCode(value) {
  const v = String(value || "").trim().toLowerCase();
  if (!v || v === "none" || v === "unset") return "";
  if (v === "rpe") return "rpe";
  if (v === "rir") return "rir";
  if (v === "pct1rm" || v === "% of 1-rep max" || v.indexOf("1-rep") >= 0 || v.indexOf("1 rep") >= 0 || v === "percent") return "pct1rm";
  return "";
}
function intensityChoice(kind) {
  const code = intensityKindCode(kind);
  if (code === "rir") return "RIR";
  if (code === "pct1rm") return "% of 1-rep max";
  if (code === "rpe") return "RPE";
  return "";
}
function intensityLabel(kind) {
  return intensityChoice(kind) || "Intensity";
}
function dayItemType(category, parsed) {
  const raw = String(category || "").trim();
  const lower = raw.toLowerCase();
  if (!raw) return parsed && parsed.plainLines && parsed.plainLines.length > 1 ? "circuit" : "lift";
  if (lower === "note" || lower === "notes") return "note";
  if (lower.indexOf("question") >= 0) return "questionnaire";
  if (lower.indexOf("circuit") >= 0) return "circuit";
  const known = canonicalCategory(raw);
  if (known === "Strength" || known === "Warm up" || known === "Speed/agility/cardio" || known === "Cooldown") return "lift";
  // Days saved since dose2 mark their lifts, so a lift with a two-line note under a category
  // this app does not name (say "Plyometrics") stays a lift instead of being read as a circuit.
  if (parsed && (parsed.flags || []).indexOf("dose2") >= 0) return "lift";
  if (parsed && parsed.plainLines && parsed.plainLines.length > 1) return "circuit";
  return "lift";
}
function dayTypeForCategory(category) {
  return dayItemType(category, { plainLines: [] });
}
function categoryVisible(category) {
  if (!state.managing || state.managing === "All") return true;
  const raw = String(category || "").trim();
  return (raw ? canonicalCategory(raw) : "Strength") === state.managing;
}
function categoryLabel(category) {
  const raw = String(category || "").trim();
  return raw ? canonicalCategory(raw) : "Strength";
}
function readIntensity(values) {
  const kind = intensityKindCode(values && values.intensity_kind);
  const raw = String(values && values.intensity_value != null ? values.intensity_value : "").trim();
  if (!kind) {
    if (raw) return { error: "Intensity needs one kind and one number" };
    return { intensity_kind: "", intensity_value: "" };
  }
  const one = (text) => {
    const clean = String(text).trim().replace(/%$/, "").trim();
    const num = Number(clean);
    if (clean === "" || !Number.isFinite(num)) return { error: "Enter an intensity number, or a range like 5-7" };
    if ((kind === "rpe" || kind === "rir") && (num < 1 || num > 10 || num !== Math.floor(num))) {
      return { error: "RPE and RIR stay between 1 and 10" };
    }
    if (kind === "pct1rm" && num <= 0) return { error: "Enter an intensity number, or a range like 5-7" };
    return { num, text: num === Math.floor(num) ? String(Math.floor(num)) : String(num) };
  };
  // One number, or a low-high range such as 5-7.
  const range = raw.match(/^(\d+(?:\.\d+)?)\s*%?\s*(?:-|\u2013|\u2014|to)\s*(\d+(?:\.\d+)?)\s*%?$/i);
  if (!range) {
    const single = one(raw);
    if (single.error) return { error: single.error };
    return { intensity_kind: kind, intensity_value: single.text };
  }
  const low = one(range[1]);
  const high = one(range[2]);
  if (low.error || high.error) return { error: low.error || high.error };
  if (low.num > high.num) return { error: "Put the lower intensity first, like 5-7" };
  return { intensity_kind: kind, intensity_value: low.num === high.num ? low.text : low.text + "-" + high.text };
}
// Warm-ups and cooldowns are a block of text the athlete ticks off, like a circuit without stations.
function isTextOnlyCategory(category) {
  const known = canonicalCategory(category || "");
  return known === "Warm up" || known === "Cooldown";
}
function libraryExercisePayload(values) {
  const name = (values.name || "").trim();
  const category = canonicalCategory(values.category || "Strength");
  const note = category === "Notes";
  const circuit = category === "Circuit";
  const textOnly = isTextOnlyCategory(category);
  const plain = note || textOnly;
  const intensity = plain ? { intensity_kind: "", intensity_value: "" } : readIntensity(values);
  if (intensity.error) return { error: intensity.error };
  const sets = note ? 0 : textOnly ? 1 : Math.max(1, Math.min(10, parseInt(values.default_sets, 10) || 1));
  const time = plain || circuit ? "" : String(values.default_time || "").trim().replace(/s$/i, "");
  const distance = plain ? "" : String(values.default_distance || "").trim();
  const repsGiven = values.default_reps != null && String(values.default_reps).trim() !== "";
  // Blank reps beside a time or distance means the exercise is not counted in reps.
  const blankReps = !circuit && (time !== "" || distance !== "") ? "" : "1";
  return {
    name,
    category,
    video_url: values.video_url || "",
    default_notes: String(values.default_notes || "").slice(0, plain ? 4000 : 255),
    default_sets: sets,
    default_reps: note ? "" : textOnly ? "1" : (repsGiven ? String(values.default_reps).trim() : blankReps),
    default_load: plain ? "" : (values.default_load || ""),
    default_rest: plain ? "" : (values.default_rest || ""),
    default_rest_rep: plain ? "" : (values.default_rest_rep || ""),
    default_distance: distance,
    default_time: time,
    default_tempo: plain ? "" : (values.default_tempo || ""),
    default_velocity: plain ? "" : (values.default_velocity || ""),
    default_power: plain ? "" : (values.default_power || ""),
    default_pct: plain ? "" : (values.default_pct || ""),
    default_stations: textOnly ? "" : (values.default_stations || ""),
    intensity_kind: intensity.intensity_kind,
    intensity_value: intensity.intensity_value,
    completion_only: textOnly || (!note && !circuit && !!values.completion_only)
  };
}
function trackingFields(row, opts) {
  const setsDefault = opts && opts.setsDefault != null ? opts.setsDefault : 1;
  const repsDefault = opts && opts.repsDefault != null ? opts.repsDefault : "1";
  const fields = [];
  if (!opts || opts.sets !== false) {
    fields.push({
      key: "default_sets",
      label: (opts && opts.setsLabel) || "Default sets",
      value: String(row.default_sets != null && row.default_sets !== "" ? row.default_sets : setsDefault),
      type: "number"
    });
  }
  const dosed = !!(opts && opts.dosed);
  const measured = dosed && (String(row.default_time || "") !== "" || String(row.default_distance || "") !== "");
  const repsValue = row.default_reps != null && String(row.default_reps) !== "" ? String(row.default_reps) : (measured ? "" : repsDefault);
  fields.push({
    key: "default_reps", label: "Default reps", value: repsValue,
    hint: dosed ? "Leave blank if it is only timed or only run for distance." : ""
  });
  if (dosed) fields.push({ key: "default_time", label: "Default time (s)", value: row.default_time || "" });
  fields.push(
    { key: "default_distance", label: dosed ? "Default distance" : "Distance", value: row.default_distance || "" },
    { key: "default_rest", label: "Default rest", value: row.default_rest || "" },
    { key: "default_rest_rep", label: "Rest/Rep (s)", value: row.default_rest_rep || "" }
  );
  return fields;
}
function intensityEditorFields(row) {
  const kind = intensityKindCode(row.intensity_kind);
  if (!kind) return [{ key: "add_intensity", label: "Intensity", button: "Add intensity" }];
  return [
    { key: "intensity_kind", label: "Intensity", value: intensityChoice(kind), options: ["RPE", "% of 1-rep max", "RIR"] },
    { key: "intensity_value", label: intensityLabel(kind), value: row.intensity_value || "", placeholder: kind === "pct1rm" ? "75 or 70-80" : "7 or 5-7", hint: "One number, or a range like " + (kind === "pct1rm" ? "70-80" : "5-7") + "." },
    { key: "remove_intensity", label: "Intensity", button: "Remove intensity" }
  ];
}
function exerciseFields(row) {
  const category = canonicalCategory(row.category || "Strength");
  const fields = [
    { key: "name", label: "Name", value: row.name || "" },
    { key: "category", label: "Category", value: category, options: EXERCISE_CATEGORIES.slice() },
    { key: "video_url", label: "YouTube link", value: row.video_url || "" }
  ];
  if (category === "Notes") {
    fields.push({ key: "default_notes", label: "Note", value: row.default_notes || "", multiline: true });
    return fields;
  }
  if (isTextOnlyCategory(category)) {
    fields.push({
      key: "default_notes", label: category === "Warm up" ? "What the warm-up looks like" : "What the cooldown looks like",
      value: row.default_notes || "", multiline: true, tall: true,
      hint: "Athletes read this and tick it off when done. No sets, reps, or load."
    });
    return fields;
  }
  if (category === "Circuit") {
    fields.push(
      { key: "default_stations", label: "Stations", value: row.default_stations || "", multiline: true },
      { key: "default_sets", label: "Rounds", value: String(row.default_sets || 1), type: "number" },
      { key: "default_notes", label: "Additional info", value: row.default_notes || "", multiline: true, maxlength: 255 }
    );
    fields.push.apply(fields, trackingFields(row, { sets: false, repsDefault: "1" }));
    fields.push.apply(fields, intensityEditorFields(row));
    return fields;
  }
  if (category === "Questionnaire") {
    fields.push.apply(fields, trackingFields(row, { setsDefault: 1, repsDefault: "1" }));
    fields.push.apply(fields, intensityEditorFields(row));
    return fields;
  }
  const tracking = trackingFields(row, { dosed: true });
  const restAt = tracking.findIndex((field) => field.key === "default_rest");
  tracking.splice(restAt, 0, { key: "default_load", label: "Default load", value: row.default_load || "" });
  fields.push.apply(fields, tracking);
  fields.push(
    { key: "default_tempo", label: "Default tempo", value: row.default_tempo || "" },
    { key: "default_velocity", label: "Default velocity", value: row.default_velocity || "" },
    { key: "default_power", label: "Default peak power", value: row.default_power || "" },
    { key: "default_pct", label: "Default %PR", value: row.default_pct || "" }
  );
  fields.push.apply(fields, intensityEditorFields(row));
  fields.push({
    key: "default_notes", label: "Notes and cues", value: row.default_notes || "", multiline: true, maxlength: 255,
    hint: "Fills in the additional info each time this exercise is added to a calendar. Athletes read it. Days already built do not change."
  });
  fields.push({
    key: "completion_only", label: "Workout options", checkbox: "Completion only",
    hint: "Athletes log their sets with no weight box. Sets, reps, and everything else work as usual. Applies when it is next added to a calendar.",
    value: row.completion_only ? "1" : ""
  });
  return fields;
}
// One shared list of exercises. Each default comes from the coach's own value, else their
// gym's (set by a gym admin), else the shared list's. The editor saves into one of those layers.
const LAYER_NAMES = { coach: "My defaults", gym: "Gym defaults", shared: "Shared list" };
const LAYER_TAGS = { coach: "Yours", gym: "Gym" };
const LAYER_HINTS = {
  coach: "Changes save as your own defaults. Other coaches and other gyms are not affected. Days already built do not change.",
  gym: "Changes reach every coach in your gym who has not set their own value. Days already built do not change.",
  shared: "Changes are the starting point for every gym. Gyms and coaches with their own values keep them."
};
const NAME_LOCK_HINT = "Only the coach who made it, or a gym admin, can rename it or change its category.";
const NAME_SCOPE_HINT = "A new name or category is for every coach in your gym.";
function layerSourceKey(key) {
  return key === "add_intensity" || key === "remove_intensity" || key === "intensity_value" ? "intensity_kind" : key;
}
function annotateLayerFields(m) {
  if (!m || !m.layer) return;
  const own = m.scope === "gym" ? "gym" : (m.scope === "shared" ? "" : "coach");
  (m.fields || []).forEach((f) => {
    if (f.key === "name" || f.key === "category") {
      f.disabled = !!m.lockName;
      if (f.key === "name") f.hint = m.lockName ? NAME_LOCK_HINT : NAME_SCOPE_HINT;
      return;
    }
    if (f.key === "intensity_value" || f.key === "remove_intensity") return;
    const source = m.scope === "shared" ? "" : (m.layer.sources[layerSourceKey(f.key)] || "");
    f.layer = source;
    f.resettable = !!source && source === own;
  });
}
function editValues(m) {
  const values = {};
  (m.fields || []).forEach((f) => { if (!f.button) values[f.key] = f.value; });
  return values;
}
function editExercise(id) {
  const row = state.serverExercises.find((e) => e.id === id);
  if (!row) return;
  const category = canonicalCategory(row.category || "Strength");
  const title = category === "Circuit" ? "Edit circuit" : category === "Notes" ? "Edit note" : "Edit exercise";
  openEdit({
    title,
    hint: LAYER_HINTS.coach,
    liveCategory: true,
    fields: exerciseFields(row),
    onSave: (values) => saveLibraryEdit(id, values)
  });
  const m = state.modal;
  m.exerciseId = id;
  m.scope = "coach";
  m.scopes = ["coach"];
  m.lockName = row.can_edit_name === false;
  m.layer = { sources: Object.assign({}, row.sources || {}), inherited: Object.assign({}, row.inherited || {}) };
  m.resetKeys = [];
  annotateLayerFields(m);
  m.baseline = libraryExercisePayload(editValues(m));
  render();
  loadExerciseLayers(id);
}
async function loadExerciseLayers(id) {
  try {
    const layers = await api("GET", "/api/exercises/" + id + "/layers");
    const m = state.modal;
    if (!m || m.type !== "edit" || m.exerciseId !== id || !layers) return;
    m.layers = layers;
    m.scopes = (layers.scopes || ["coach"]).slice();
    if (m.scopes.length > 1) render();
  } catch (err) { console.error(err); }
}
function switchEditScope(scope) {
  const m = state.modal;
  if (!m || m.type !== "edit" || !m.layers || !m.layers[scope] || m.scope === scope) return;
  const row = state.serverExercises.find((e) => e.id === m.exerciseId) || {};
  const values = editValues(m);
  const view = Object.assign({}, row, m.layers[scope].values, { name: values.name || row.name, category: values.category || row.category });
  m.scope = scope;
  m.hint = LAYER_HINTS[scope] || "";
  m.layer = { sources: Object.assign({}, m.layers[scope].sources || {}), inherited: Object.assign({}, m.layers[scope].inherited || {}) };
  m.resetKeys = [];
  m.draft = null;
  m.fields = mapEditFields(exerciseFields(view));
  annotateLayerFields(m);
  m.baseline = libraryExercisePayload(editValues(m));
  render();
}
function resetEditField(key) {
  const m = state.modal;
  if (!m || m.type !== "edit" || !m.layer) return;
  const source = layerSourceKey(key);
  const keys = source === "intensity_kind" ? ["intensity_kind", "intensity_value"] : [source];
  m.draft = Object.assign({}, m.draft || {}, editValues(m));
  keys.forEach((k) => {
    const inherited = m.layer.inherited[k];
    m.draft[k] = inherited == null ? "" : (k === "completion_only" ? (inherited ? "1" : "") : String(inherited));
    delete m.layer.sources[k];
    if (m.resetKeys.indexOf(k) < 0) m.resetKeys.push(k);
  });
  m.fields = mapEditFields(exerciseFields(m.draft));
  annotateLayerFields(m);
  render();
}
function changedLibraryValues(payload, baseline, reset) {
  // Only what the coach changed is sent, so untouched values keep following the gym.
  const out = { name: payload.name, category: payload.category };
  const before = baseline || {};
  Object.keys(payload).forEach((key) => {
    if (key === "name" || key === "category") return;
    if (String(payload[key]) !== String(before[key]) || (reset || []).indexOf(key) >= 0) out[key] = payload[key];
  });
  if ("intensity_kind" in out || "intensity_value" in out) {
    out.intensity_kind = payload.intensity_kind;
    out.intensity_value = payload.intensity_value;
  }
  return out;
}
// Days, chains and handout descriptions already on the page keep pointing at an exercise that was
// renamed. Renaming a shared one gives the gym its own version, which has a new id.
function followExercise(oldId, saved, oldName) {
  const was = String(oldName || "").toLowerCase();
  Object.keys(state.calendars || {}).forEach((who) => Object.keys(state.calendars[who] || {}).forEach((date) => {
    ((state.calendars[who][date] || {}).items || []).forEach((it) => {
      if (it.exerciseId === oldId) it.exerciseId = saved.id;
      if (was && it.type !== "note" && String(it.name || "").toLowerCase() === was) it.name = saved.name;
    });
  }));
  if (oldId === saved.id) return;
  (state.chains || []).forEach((chain) => (chain.members || []).forEach((member) => {
    if (member.exercise_id === oldId) member.exercise_id = saved.id;
  }));
  const rows = state.descriptions && state.descriptions.rows;
  if (rows && rows[oldId]) {
    rows[saved.id] = Object.assign({}, rows[oldId], { exercise_id: saved.id });
    delete rows[oldId];
  }
}
async function saveLibraryEdit(id, values) {
  const m = state.modal;
  const row = state.serverExercises.find((e) => e.id === id);
  if (!row || !m) return;
  const payload = libraryExercisePayload(values);
  if (payload.error) { toast(payload.error); return; }
  if (!payload.name) { toast("Name the exercise"); return; }
  const body = changedLibraryValues(payload, m.baseline, m.resetKeys);
  body.scope = m.scope || "coach";
  if ((m.resetKeys || []).length) body.reset_fields = m.resetKeys.slice();
  const previous = row.name;
  try {
    const updated = await api("PUT", "/api/exercises/" + id, body);
    Object.assign(row, updated);
    syncCatalogExercise(updated, previous || updated.name);
    followExercise(id, updated, previous);
    toast(body.scope === "gym" ? "Gym defaults saved" : body.scope === "shared" ? "Shared defaults saved" : "Exercise saved");
  } catch (err) {
    toast(err.message || "Could not save exercise");
    console.error(err);
    return;
  }
  state.modal = null;
  render();
}
function applyGymDefaultsToCoaches() {
  const parent = state.modal;
  if (!parent || parent.type !== "edit" || !parent.layers) return;
  const row = state.serverExercises.find((e) => e.id === parent.exerciseId) || {};
  const n = parent.layers.coaches_with_own_values || 0;
  state.modal = {
    type: "confirm",
    parent,
    title: "Bring " + n + " coach" + (n === 1 ? "" : "es") + " back to the gym's defaults?",
    body: "Their own values for " + (row.name || "this exercise") + " are cleared, and they follow the gym's defaults again. Days already built do not change.",
    confirmLabel: "Apply to all coaches",
    onConfirm: async () => {
      try {
        const res = await api("POST", "/api/exercises/" + parent.exerciseId + "/apply-gym-defaults");
        parent.layers.coaches_with_own_values = 0;
        toast(((res && res.coaches) || 0) + " coach" + (res && res.coaches === 1 ? "" : "es") + " now follow the gym's defaults");
        await loadExercises();
      } catch (err) {
        toast(err.message || "Could not apply the gym's defaults");
      }
      state.modal = parent;
      render();
    }
  };
  render();
}
function exerciseRows() {
  const q = state.liftQ;
  if (state.serverExercises.length) {
    const visible = state.serverExercises.filter((e) => (state.showHiddenLibrary || !e.hidden) && categoryVisible(e.category));
    return filterExercisesByQuery(visible, q).rows;
  }
  return state.lifts.filter((l) => {
    const mapped = l.type === "Circuits" || l.type === "circuit" ? "Circuit" : (l.type === "Questionnaires" || l.type === "questionnaire" ? "Questionnaire" : "Strength");
    return categoryVisible(mapped) && textMatches(l.name, q);
  });
}
function exerciseDefaultsText(l) {
  const category = canonicalCategory(l.category || "Strength");
  if (category === "Notes" || isTextOnlyCategory(category)) return "";
  if (category === "Circuit") return l.default_sets ? l.default_sets + " round" + (+l.default_sets === 1 ? "" : "s") : "";
  if (category === "Questionnaire") {
    const count = (l.questions || []).length;
    return count + " question" + (count === 1 ? "" : "s");
  }
  const sets = l.default_sets || "";
  const parts = [];
  if (l.default_reps) parts.push(String(l.default_reps));
  if (l.default_time) parts.push(String(l.default_time).replace(/s$/i, "") + "s");
  if (l.default_distance) parts.push("dist " + l.default_distance);
  if (sets && parts.length) return sets + " × " + parts.join(" · ");
  return sets ? sets + " sets" : "";
}
function liftsView() {
  const rows = exerciseRows();
  const server = state.serverExercises.length > 0;
  const fromDescriptions = server && filterExercisesByQuery(
    state.serverExercises.filter((e) => (state.showHiddenLibrary || !e.hidden) && categoryVisible(e.category)),
    state.liftQ
  ).fromDescriptions;
  const total = server ? state.serverExercises.filter((e) => !e.hidden).length : state.lifts.length;
  const hiddenCount = (server ? state.serverExercises.filter((e) => e.hidden).length : 0) + (state.chains || []).filter((c) => c.hidden).length;
  const filters = ["All"].concat(EXERCISE_CATEGORIES);
  const empty = state.managing === "All" ? "No exercises yet." : ("No " + state.managing + " exercises yet.");
  const body = rows.map((l) => {
    if (!server) return `<tr><td class="strong">${esc(l.name)}</td><td>${esc(l.type)}</td><td></td><td></td><td></td></tr>`;
    const tags = [
      l.hidden ? `<span class="ui-badge amber">Hidden</span>` : "",
      l.gym_id ? `<span class="ui-badge" title="Other gyms do not see this">Your gym only</span>` : "",
      safeVideoUrl(l.video_url)
        ? `<a class="ui-badge vid-badge" href="${esc(safeVideoUrl(l.video_url))}" target="_blank" rel="noopener" title="Watch the video" onclick="event.stopPropagation()">${VIDEO_ICON} Video</a>`
        : (l.video_url ? `<span class="ui-badge">${VIDEO_ICON} Video</span>` : ""),
      l.completion_only ? `<span class="ui-badge green">Completion only</span>` : ""
    ].join(" ");
    const actions = l.hidden
      ? `<button class="btn btn-ghost btn-sm" type="button" onclick="unhideExercise(${l.id})">Unhide</button>`
      : `<button class="btn btn-ghost btn-sm" type="button" onclick="${canonicalCategory(l.category || "") === "Questionnaire" ? "openQuestionnaireEditor" : "editExercise"}(${l.id})">Edit</button><button class="btn btn-ghost btn-sm" type="button" title="Take it out of your library. Days that use it keep it." onclick="hideExercise(${l.id})">Hide</button>`;
    return `<tr class="${l.hidden ? "is-hidden" : ""}">
      <td class="strong">${esc(l.name)}</td>
      <td><span class="ui-badge">${esc(categoryLabel(l.category))}</span></td>
      <td class="muted hide-sm">${esc(exerciseDefaultsText(l)) || "—"}</td>
      <td class="hide-sm">${tags}</td>
      <td class="row-actions">${actions}<button class="btn btn-ghost btn-sm btn-danger" type="button" title="Remove it from all of your programming" onclick="askRemoveExercise(${l.id})">Delete</button></td>
    </tr>`;
  }).join("");
  return `<section class="stage ui-page"><div class="ui-wrap">
    ${uiHead("Coach tools", "Exercise library", `${total} exercise${total === 1 ? "" : "s"} in your library. Defaults here fill in when an exercise is added to a calendar.`,
      `${state.gymContext && state.gymContext.can_manage_features ? `<button class="btn btn-secondary" type="button" title="Only you see this" onclick="openGymFeatures()">Gym features</button>` : ""}${handoutsOn() ? `<button class="btn btn-secondary" type="button" onclick="openDescriptions()">Handout descriptions</button>` : ""}<button class="btn btn-secondary" type="button" onclick="openLibraryImport()">Import</button><button class="btn btn-secondary" type="button" onclick="openQuestionnaireEditor()">New questionnaire</button><button class="btn btn-secondary" type="button" onclick="openChainEditor()">New chain</button>`)}
    <section class="ui-card">
      <div class="ui-card-body ui-inline">
        <div class="ui-search"><input class="input" placeholder="Search exercises and chains" aria-label="Search exercises" data-focus="lift-q" value="${esc(state.liftQ)}" oninput="state.liftQ=this.value;render()"></div>
        <select class="select auto" aria-label="Exercise category" onchange="state.managing=this.value;render()">${filters.map((t) => `<option ${state.managing === t ? "selected" : ""}>${t}</option>`).join("")}</select>
        <label class="ui-check"><input type="checkbox" ${state.showHiddenLibrary ? "checked" : ""} onchange="state.showHiddenLibrary=this.checked;render()"> Show hidden${hiddenCount ? " (" + hiddenCount + ")" : ""}</label>
        <form class="ui-inline" onsubmit="addExerciseRecord(); return false;">
          <input class="input auto" style="width:220px" placeholder="New exercise name" aria-label="New exercise name" data-focus="ex-name" value="${esc(state.toolForm.exName || "")}" oninput="state.toolForm.exName=this.value">
          <button class="btn btn-primary" type="submit">Add exercise</button>
        </form>
      </div>
      ${fromDescriptions ? `<p class="ui-card-note">${DESCRIPTION_SEARCH_HINT}</p>` : ""}
      <p class="ui-card-note"><b>Hide</b> takes an exercise or chain out of your library and pickers. Days that already use it keep it, and you can unhide it later. <b>Delete</b> also removes it from all of your programming, past and future, and cannot be undone. Both only affect you: other coaches keep their own library.</p>
    </section>
    <section class="ui-card">
      <div class="ui-card-head"><h2 class="ui-card-title">Exercises <span class="count">${rows.length}</span></h2></div>
      <div class="ui-table-wrap"><table class="ui-table">
        <thead><tr><th>Name</th><th>Category</th><th class="hide-sm">Defaults</th><th class="hide-sm">Tags</th><th></th></tr></thead>
        <tbody>${body || `<tr><td colspan="5"><div class="ui-empty"><b>${esc(empty)}</b>${state.liftQ ? "Try a different search." : "Add one above."}</div></td></tr>`}</tbody>
      </table></div>
    </section>
    ${chainLibraryHtml()}
    ${questionLibraryHtml()}
  </div></section>`;
}
// Questions are written once here, then strung into questionnaires the way exercises go into chains.
function questionUse(id) {
  return (state.serverExercises || []).filter((row) => (row.questions || []).some((q) => q.id === id));
}
function questionLibraryHtml() {
  if (state.managing !== "All" && state.managing !== "Questionnaire") return "";
  const q = state.liftQ.toLowerCase();
  const rows = (state.questionBank || []).filter((row) => !q || row.text.toLowerCase().includes(q));
  const body = rows.map((row) => {
    const used = questionUse(row.id);
    return `<tr>
      <td class="strong">${esc(row.text)}</td>
      <td><span class="ui-badge">${esc(answerLabel(row))}</span></td>
      <td class="muted hide-sm">${used.length ? esc(used.map((ex) => ex.name).join(", ")) : "—"}</td>
      <td class="row-actions"><button class="btn btn-ghost btn-sm" type="button" onclick="openQuestionEditor(${row.id})">Edit</button><button class="btn btn-ghost btn-sm btn-danger" type="button" onclick="askDeleteQuestion(${row.id})">Delete</button></td>
    </tr>`;
  }).join("");
  return `<section class="ui-card question-library">
    <div class="ui-card-head">
      <div><h2 class="ui-card-title">Questions <span class="count">${rows.length}</span></h2>
      <p class="ui-card-sub">Write a question once, pick how it is answered, then build questionnaires from the questions you have. Coaches in your gym share these. Other gyms never see them.</p></div>
      <div class="ui-inline"><button class="btn btn-secondary btn-sm" type="button" onclick="openQuestionEditor()">New question</button><button class="btn btn-secondary btn-sm" type="button" onclick="openQuestionnaireEditor()">New questionnaire</button></div>
    </div>
    <div class="ui-table-wrap"><table class="ui-table">
      <thead><tr><th>Question</th><th>Answer</th><th class="hide-sm">Used in</th><th></th></tr></thead>
      <tbody>${body || `<tr><td colspan="4"><div class="ui-empty"><b>No questions yet</b>Create one, then add it to a questionnaire.</div></td></tr>`}</tbody>
    </table></div>
  </section>`;
}
async function loadQuestions() {
  try {
    state.questionBank = await api("GET", "/api/questions");
  } catch (err) {
    console.error(err);
  }
}
// Days already on screen pick up a questionnaire's current questions.
function refreshQuestionnaireItems() {
  Object.keys(state.calendars || {}).forEach((who) => {
    Object.keys(state.calendars[who] || {}).forEach((date) => {
      ((state.calendars[who][date] || {}).items || []).forEach((it) => {
        if (it.type !== "questionnaire") return;
        const record = (it.exerciseId && state.serverExercises.find((row) => row.id === it.exerciseId)) || exerciseRecord(it.name);
        if (record && (record.questions || []).length) it.questions = questionObjects(record.questions);
      });
    });
  });
}
function openQuestionnaireEditor(exerciseId) {
  const record = exerciseId ? state.serverExercises.find((row) => row.id === exerciseId) : null;
  state.modal = {
    type: "questionnaire",
    exerciseId: record ? record.id : null,
    name: record ? record.name : "",
    pickQ: "",
    questions: record ? (record.questions || []).map(questionRow) : [],
    // What this questionnaire tells the coach ("" = their general setting), and their red flags.
    notify: "",
    flags: {}
  };
  state.pendingFocus = record ? "" : "questionnaire-name";
  if (!state.questionBank.length) loadQuestions().then(render);
  fillNotifyChoices(state.modal);
  render();
}
// Puts the coach's stored choices into an editor that just opened, unless they already changed them.
function fillNotifyChoices(m) {
  wantNotifPrefs().then((prefs) => {
    if (!prefs || state.modal !== m && !(state.modal && state.modal.parent === m)) return;
    if (!m.flagsTouched) m.flags = JSON.parse(JSON.stringify(prefs.flags || {}));
    if (m.type === "questionnaire" && !m.notifyTouched) {
      m.notify = (m.exerciseId && ((prefs.questionnaire || {}).modes || {})[m.exerciseId]) || "";
    }
    m.prefsReady = true;
    render();
  });
}
function addQuestionnaireQuestion(questionId) {
  const m = state.modal;
  if (!m || m.type !== "questionnaire") return;
  const row = (state.questionBank || []).find((q) => q.id === questionId);
  if (!row) return;
  if (m.questions.some((q) => q.id === row.id)) { toast("That question is already in this questionnaire"); return; }
  m.questions.push(questionRow(row));
  m.pickQ = "";
  state.pendingFocus = "questionnaire-pick";
  render();
}
function moveQuestionnaireQuestion(index, dir) {
  const m = state.modal;
  if (!m || m.type !== "questionnaire") return;
  const next = index + dir;
  if (next < 0 || next >= m.questions.length) return;
  const row = m.questions.splice(index, 1)[0];
  m.questions.splice(next, 0, row);
  render();
}
function removeQuestionnaireQuestion(index) {
  const m = state.modal;
  if (!m || m.type !== "questionnaire") return;
  m.questions.splice(index, 1);
  render();
}
async function saveQuestionnaire() {
  const m = state.modal;
  if (!m || m.type !== "questionnaire") return;
  const name = String(m.name || "").trim();
  if (!name) { toast("Name the questionnaire"); return; }
  if (!m.questions.length) { toast("Add a question to the questionnaire"); return; }
  const body = { name, question_ids: m.questions.map((q) => q.id) };
  try {
    const saved = m.exerciseId
      ? await api("PUT", "/api/questionnaires/" + m.exerciseId, body)
      : await api("POST", "/api/questionnaires", body);
    const before = m.exerciseId ? state.serverExercises.find((row) => row.id === m.exerciseId) : null;
    const previousName = before ? before.name : "";
    if (before) saved.hidden = before.hidden;
    rememberCreatedExercise(saved);
    if (previousName && previousName !== saved.name) {
      syncCatalogExercise(saved, previousName);
      renameLocalExercise(previousName, saved.name);
    }
    refreshQuestionnaireItems();
    state.modal = null;
    let told = true;
    if (m.prefsReady) {
      const stored = (((state.notifPrefs || {}).questionnaire || {}).modes || {})[saved.id] || "";
      if ((m.notify || "") !== stored) {
        try {
          const res = await api("PUT", "/api/notifications/questionnaires/" + saved.id, { mode: m.notify || "" });
          state.notifPrefs = res.prefs;
        } catch (err) {
          console.error(err);
          told = false;
        }
      }
      if (!(await saveQuestionFlags(m.flags || {}, m.questions.map((q) => q.id)))) told = false;
    }
    toast(told ? (m.exerciseId ? "Questionnaire updated" : "Questionnaire saved") : "Questionnaire saved, but its notification choices did not save");
  } catch (err) {
    toast(err.message || "Could not save that questionnaire");
  }
  render();
}
// A renamed questionnaire keeps its place on the days already showing it.
function renameLocalExercise(from, to) {
  const key = String(from || "").toLowerCase();
  Object.keys(state.calendars || {}).forEach((who) => {
    Object.keys(state.calendars[who] || {}).forEach((date) => {
      ((state.calendars[who][date] || {}).items || []).forEach((it) => {
        if (String(it.name || "").toLowerCase() === key) it.name = to;
      });
    });
  });
}
function openQuestionEditor(questionId, parent) {
  const row = questionId ? (state.questionBank || []).find((q) => q.id === questionId) : null;
  state.modal = {
    type: "question",
    questionId: row ? row.id : null,
    text: row ? row.text : ((parent && String(parent.pickQ || "").trim()) || ""),
    answer_type: row ? row.answer_type : "scale",
    note: row ? (row.note || "") : "",
    scale_min: String(row ? scaleRange(row)[0] : 1),
    scale_max: String(row ? scaleRange(row)[1] : 10),
    scale_low: row ? (row.scale_low || "") : "",
    scale_high: row ? (row.scale_high || "") : "",
    required: row ? row.required !== false : true,
    parent: parent || null,
    // This coach's red flag on the question, under its id (0 until a new question is saved).
    // Opened from a questionnaire, it starts from the flags set there and not saved yet.
    flags: parent && parent.flags ? JSON.parse(JSON.stringify(parent.flags)) : {},
    flagsTouched: !!(parent && parent.prefsReady)
  };
  state.pendingFocus = "question-text";
  fillNotifyChoices(state.modal);
  render();
}
function createQuestionForQuestionnaire() {
  const m = state.modal;
  if (!m || m.type !== "questionnaire") return;
  openQuestionEditor(null, m);
}
function editQuestionnaireQuestion(index) {
  const m = state.modal;
  if (!m || m.type !== "questionnaire" || !m.questions[index]) return;
  openQuestionEditor(m.questions[index].id, m);
}
// The scale being typed, or null when it is not a range a question can have.
function typedScale(m) {
  const low = Number(String(m.scale_min).trim() || NaN);
  const high = Number(String(m.scale_max).trim() || NaN);
  if (!Number.isInteger(low) || !Number.isInteger(high)) return null;
  return low >= SCALE_LOWEST && high <= SCALE_HIGHEST && low < high ? [low, high] : null;
}
// A red flag's number stays on the scale when the scale changes.
function flagOnScale(rule, range) {
  if (!rule || !range || (rule.op !== "lte" && rule.op !== "gte")) return rule;
  const value = Math.max(range[0], Math.min(range[1], parseInt(rule.value, 10)));
  return isNaN(value) ? rule : { op: rule.op, value: String(value) };
}
function setQuestionScale(end, value) {
  const m = state.modal;
  if (!m || m.type !== "question") return;
  m[end] = value;
  const id = m.questionId || 0;
  if (m.flags && m.flags[id]) {
    m.flags[id] = flagOnScale(m.flags[id], typedScale(m));
    m.flagsTouched = true;
  }
  render();
}
function closeQuestionEditor() {
  const m = state.modal;
  state.modal = (m && m.parent) || null;
  if (state.modal) state.pendingFocus = "questionnaire-pick";
  render();
}
async function saveQuestion() {
  const m = state.modal;
  if (!m || m.type !== "question") return;
  const text = String(m.text || "").trim();
  if (!text) { toast("Write the question"); return; }
  const body = { text, answer_type: m.answer_type, note: String(m.note || "").trim() };
  if (m.answer_type === "scale") {
    const range = typedScale(m);
    if (!range) { toast(`A scale needs two whole numbers from ${SCALE_LOWEST} to ${SCALE_HIGHEST}, lowest first`); return; }
    Object.assign(body, { scale_min: range[0], scale_max: range[1], scale_low: String(m.scale_low || "").trim(), scale_high: String(m.scale_high || "").trim() });
  }
  if (m.answer_type === "text") body.required = m.required !== false;
  try {
    const saved = m.questionId
      ? await api("PUT", "/api/questions/" + m.questionId, body)
      : await api("POST", "/api/questions", body);
    const index = state.questionBank.findIndex((q) => q.id === saved.id);
    if (index >= 0) state.questionBank[index] = saved;
    else state.questionBank.push(saved);
    // Every questionnaire asking this question shows the new wording.
    (state.serverExercises || []).forEach((row) => {
      row.questions = (row.questions || []).map((q) => (q.id === saved.id ? saved : q));
    });
    refreshQuestionnaireItems();
    if (m.prefsReady) {
      const rule = (m.flags || {})[m.questionId || 0] || null;
      const flags = {};
      if (rule && flagFitsAnswer(rule, saved.answer_type)) flags[saved.id] = rule;
      if (!(await saveQuestionFlags(flags, [saved.id]))) toast("The question saved, but its red flag did not");
      if (m.parent && m.parent.flags) {
        if (flags[saved.id]) m.parent.flags[saved.id] = flags[saved.id];
        else delete m.parent.flags[saved.id];
      }
    }
    if (m.parent) {
      const mine = m.parent.questions.find((q) => q.id === saved.id);
      if (mine) Object.assign(mine, questionRow(saved));
      else m.parent.questions.push(questionRow(saved));
      m.parent.pickQ = "";
      state.modal = m.parent;
      state.pendingFocus = "questionnaire-pick";
      toast(m.questionId ? "Question updated" : "Question added to the questionnaire");
    } else {
      state.modal = null;
      toast(m.questionId ? "Question updated" : "Question saved");
    }
  } catch (err) {
    toast(err.message || "Could not save that question");
  }
  render();
}
function askDeleteQuestion(id) {
  const row = (state.questionBank || []).find((q) => q.id === id);
  if (!row) return;
  const used = questionUse(id);
  if (used.length) {
    toast("Take it out of " + used.map((ex) => ex.name).join(", ") + " first");
    return;
  }
  state.modal = {
    type: "confirm",
    title: "Delete this question?",
    body: row.text,
    confirmLabel: "Delete question",
    onConfirm: () => deleteQuestion(id)
  };
  render();
}
async function deleteQuestion(id) {
  state.modal = null;
  try {
    await api("DELETE", "/api/questions/" + id);
    state.questionBank = state.questionBank.filter((q) => q.id !== id);
    toast("Question deleted");
  } catch (err) {
    toast(err.message || "Could not delete that question");
  }
  render();
}
function questionnaireEditorHtml(m) {
  const q = String(m.pickQ || "").trim().toLowerCase();
  const chosen = {};
  m.questions.forEach((row) => { chosen[row.id] = true; });
  const matches = (state.questionBank || []).filter((row) => !chosen[row.id] && (!q || row.text.toLowerCase().includes(q)));
  const options = matches.slice(0, 6);
  const members = m.questions.map((row, index) => `<div class="chain-member q-member">
      <span>${index + 1}. ${esc(row.text)} <span class="q-kind">${esc(answerLabel(row))}</span>${row.note ? `<span class="q-note">${esc(row.note)}</span>` : ""}</span>
      <button type="button" aria-label="Edit question ${index + 1}" onclick="editQuestionnaireQuestion(${index})">Edit</button>
      <button type="button" aria-label="Move question ${index + 1} up" onclick="moveQuestionnaireQuestion(${index}, -1)">Up</button>
      <button type="button" aria-label="Move question ${index + 1} down" onclick="moveQuestionnaireQuestion(${index}, 1)">Down</button>
      <button type="button" aria-label="Remove question ${index + 1}" onclick="removeQuestionnaireQuestion(${index})">Remove</button>
      ${m.prefsReady ? `<div class="q-flag"><span>⚑ Red flag</span>${notifFlagControl(row, (m.flags || {})[row.id])}</div>` : ""}
    </div>`).join("");
  const general = ((state.notifPrefs || {}).questionnaire || {}).which === "flagged" ? "only red-flagged answers" : "every response";
  const notify = m.prefsReady ? `<label class="edit-field"><span>Notify me</span><select class="field" aria-label="When to notify me about this questionnaire" onchange="state.modal.notify=this.value;state.modal.notifyTouched=true;render()">
        <option value="" ${m.notify ? "" : "selected"}>My general setting (${general})</option>
        ${QUESTIONNAIRE_NOTIFY.map(([value, label]) => `<option value="${value}" ${m.notify === value ? "selected" : ""}>${label}</option>`).join("")}
      </select></label>
      <p class="hint q-notify-hint">A red-flagged answer is marked ⚑ in the notification. Set a question's red flag on its row above. These choices are yours alone.</p>` : "";
  const rows = options.map((row) => `<button type="button" class="opt" onclick="addQuestionnaireQuestion(${row.id})"><span class="opt-name">${esc(row.text)}</span><span class="tag">${esc(answerLabel(row))}</span></button>`).join("");
  const more = matches.length > options.length ? `<div class="hint">${matches.length - options.length} more. Keep typing to narrow it down.</div>` : "";
  return `<div class="modal-back" onclick="if(event.target===this){state.modal=null;render()}"><div class="modal edit-modal chain-modal" onclick="event.stopPropagation()">
    <h3>${m.exerciseId ? "Edit questionnaire" : "New questionnaire"}</h3>
    <div class="sub">A questionnaire is a string of questions you have created, asked in this order. Changes reach every day that uses it.</div>
    <label class="edit-field"><span>Name</span><input class="field" data-focus="questionnaire-name" value="${esc(m.name || "")}" oninput="state.modal.name=this.value"></label>
    <div class="chain-members">${members || `<p class="hint">No questions in this questionnaire yet.</p>`}</div>
    <div class="chain-pick">
      <label class="edit-field"><span>Add a question</span><input class="field" type="text" autocomplete="off" data-focus="questionnaire-pick" placeholder="Search your questions" aria-label="Search questions to add to the questionnaire" value="${esc(m.pickQ || "")}" oninput="state.modal.pickQ=this.value;render()"></label>
      <div class="chain-pick-results">
        ${rows || `<div class="hint">${(state.questionBank || []).length ? "No other question matches that." : "No questions yet. Create your first one."}</div>`}
        ${more}
        <button type="button" class="opt create-row" onclick="createQuestionForQuestionnaire()">+ Create new question${q ? ` “${esc(String(m.pickQ).trim())}”` : ""}</button>
      </div>
    </div>
    ${notify}
    <button class="full save" type="button" onclick="saveQuestionnaire()">Save questionnaire</button>
    <button class="full" type="button" onclick="state.modal=null;render()">Cancel</button>
  </div></div>`;
}
function questionEditorHtml(m) {
  const elsewhere = m.questionId ? questionUse(m.questionId).filter((ex) => !m.parent || ex.id !== m.parent.exerciseId) : [];
  const about = m.questionId
    ? (elsewhere.length ? "Also asked in " + elsewhere.map((ex) => ex.name).join(", ") + ". Your change shows there too." : "Your change shows on every day that asks this question.")
    : (m.parent ? "Saved to your questions, then added to this questionnaire." : "Saved to your questions. Add it to a questionnaire to ask it.");
  const scale = m.answer_type === "scale" ? `<div class="q-scale-fields">
      <label class="edit-field"><span>Lowest number</span><input class="field" type="number" step="1" data-focus="scale-min" value="${esc(m.scale_min)}" onchange="setQuestionScale('scale_min', this.value)"></label>
      <label class="edit-field"><span>Highest number</span><input class="field" type="number" step="1" data-focus="scale-max" value="${esc(m.scale_max)}" onchange="setQuestionScale('scale_max', this.value)"></label>
      <label class="edit-field"><span>Lowest means (optional)</span><input class="field" maxlength="60" data-focus="scale-low" placeholder="Terrible" value="${esc(m.scale_low)}" oninput="state.modal.scale_low=this.value"></label>
      <label class="edit-field"><span>Highest means (optional)</span><input class="field" maxlength="60" data-focus="scale-high" placeholder="Great" value="${esc(m.scale_high)}" oninput="state.modal.scale_high=this.value"></label>
    </div>` : "";
  const required = m.answer_type === "text" ? `<label class="chk q-required"><input type="checkbox" ${m.required !== false ? "checked" : ""} onchange="state.modal.required=this.checked"> Response required</label>` : "";
  const range = typedScale(m) || [1, 10];
  return `<div class="modal-back" onclick="if(event.target===this){closeQuestionEditor()}"><div class="modal edit-modal chain-modal" onclick="event.stopPropagation()">
    <h3>${m.questionId ? "Edit question" : "New question"}</h3>
    <div class="sub">${esc(about)}</div>
    <label class="edit-field"><span>Question</span><input class="field" data-focus="question-text" maxlength="500" placeholder="How did you sleep last night?" value="${esc(m.text || "")}" oninput="state.modal.text=this.value" onkeydown="if(event.key==='Enter'){event.preventDefault();saveQuestion()}"></label>
    <label class="edit-field"><span>Note under the question (optional)</span><input class="field" data-focus="question-note" maxlength="500" placeholder="Optional detail for the athlete" value="${esc(m.note || "")}" oninput="state.modal.note=this.value"></label>
    <label class="edit-field"><span>Answer</span><select class="field" aria-label="Answer type" onchange="state.modal.answer_type=this.value;render()">${ANSWER_TYPES.map(([value, label]) => `<option value="${value}" ${m.answer_type === value ? "selected" : ""}>${label}</option>`).join("")}</select></label>
    ${scale}${required}
    ${m.prefsReady ? `<div class="edit-field q-flag-field"><span>⚑ Red flag</span><div class="q-flag">${notifFlagControl({ id: m.questionId || 0, text: m.text || "this question", answer_type: m.answer_type, scale_min: range[0], scale_max: range[1] }, flagFitsAnswer((m.flags || {})[m.questionId || 0], m.answer_type) ? m.flags[m.questionId || 0] : null)}</div>
      <p class="hint">An answer that trips the red flag is marked ⚑ when you are notified, and is what "only red-flagged answers" looks for. This choice is yours alone.</p></div>` : ""}
    <button class="full save" type="button" onclick="saveQuestion()">Save question</button>
    <button class="full" type="button" onclick="closeQuestionEditor()">${m.parent ? "Back" : "Cancel"}</button>
  </div></div>`;
}
function chainLibraryHtml() {
  const q = state.liftQ;
  const chains = (state.chains || []).filter((chain) => (state.showHiddenLibrary || !chain.hidden)
    && (textMatches(chain.name, q) || textMatches(chain.kind || "", q)));
  const body = chains.map((chain) => {
    const actions = chain.hidden
      ? `<button class="btn btn-ghost btn-sm" type="button" onclick="unhideChain(${chain.id})">Unhide</button>`
      : `<button class="btn btn-ghost btn-sm" type="button" onclick="openChainEditor(${chain.id})">Edit</button><button class="btn btn-ghost btn-sm" type="button" title="Take it out of your library. Days that use it keep their block." onclick="hideChain(${chain.id})">Hide</button>`;
    return `<tr class="${chain.hidden ? "is-hidden" : ""}">
    <td class="strong"><span class="chain-mark">Chain</span> ${esc(chain.name)}${chain.hidden ? ` <span class="ui-badge amber">Hidden</span>` : ""}</td>
    <td><span class="ui-badge">${esc(chain.kind || "")}</span></td>
    <td class="num">${(chain.members || []).length}</td>
    <td class="row-actions">${actions}<button class="btn btn-ghost btn-sm btn-danger" type="button" title="Remove its blocks from all of your programming" onclick="askRemoveChain(${chain.id})">Delete</button></td>
  </tr>`;
  }).join("");
  return `<section class="ui-card chain-library">
    <div class="ui-card-head">
      <div><h2 class="ui-card-title">Chains <span class="count">${chains.length}</span></h2>
      <p class="ui-card-sub">A saved group of exercises, added to a day in one go. Not a superset, not a stations circuit, and no video of its own.</p></div>
      <button class="btn btn-secondary btn-sm" type="button" onclick="openChainEditor()">New chain</button>
    </div>
    <div class="ui-table-wrap"><table class="ui-table">
      <thead><tr><th>Name</th><th>Kind</th><th class="num">Exercises</th><th></th></tr></thead>
      <tbody>${body || `<tr><td colspan="4"><div class="ui-empty"><b>No chains yet</b>Group a warm-up or cooldown you reuse.</div></td></tr>`}</tbody>
    </table></div>
  </section>`;
}
function rememberChain(chain) {
  if (!chain) return;
  const index = state.chains.findIndex((row) => row.id === chain.id);
  if (index >= 0) state.chains[index] = chain;
  else state.chains.push(chain);
}
async function loadChains() {
  try {
    state.chains = await api("GET", "/api/chains");
    markHiddenExercises();
  } catch (err) {
    console.error(err);
  }
}
function openChainEditor(chainId) {
  ensureSearchDescriptions();
  const chain = chainId ? (state.chains || []).find((row) => row.id === chainId) : null;
  state.modal = {
    type: "chain",
    source: "library",
    chainId: chain ? chain.id : null,
    date: null,
    workoutId: null,
    instance: "",
    name: chain ? chain.name : "",
    kind: chain ? chain.kind : "Warm up",
    pickQ: "",
    members: chain ? (chain.members || []).map((member) => chainMemberDraft(member)) : []
  };
  render();
}
function openChainFromDay(date, instance) {
  const day = ensureDay(date);
  const members = day.items.filter((it) => it.chainInstance === instance);
  if (!members.length || !members[0].chainId) return;
  state.focusDay = date;
  state.chainBox = null;
  state.modal = {
    type: "chain",
    source: "day",
    chainId: members[0].chainId,
    date,
    workoutId: day.savedWorkoutId || null,
    instance,
    name: members[0].chainName || "",
    kind: members[0].chainKind || "Warm up",
    pickQ: "",
    members: members.map((it, index) => {
      const record = it.exerciseId ? null : exerciseRecord(it.name);
      const template = (state.chains || []).find((row) => row.id === members[0].chainId);
      const templateMembers = (template && template.members) || [];
      const exerciseId = it.exerciseId || (record && record.id) || null;
      const fromTemplate = templateMembers[index] && templateMembers[index].exercise_id === exerciseId
        ? templateMembers[index]
        : (templateMembers.find((row) => row.exercise_id === exerciseId) || {});
      return chainMemberDraft({
        exercise_id: exerciseId,
        name: it.name,
        sets: fromTemplate.sets,
        reps: fromTemplate.reps,
        time: fromTemplate.time,
        distance: fromTemplate.distance,
        notes: fromTemplate.notes,
        per_side: fromTemplate.per_side != null ? fromTemplate.per_side : !!it.perSide
      });
    })
  };
  render();
}
function addChainMember(exerciseId) {
  const m = state.modal;
  if (!m || m.type !== "chain") return;
  const record = (state.serverExercises || []).find((row) => row.id === exerciseId);
  if (!record) { toast("Choose an exercise"); return; }
  m.members.push(chainMemberDraft({ exercise_id: record.id, name: record.name, exercise: record }));
  m.pickQ = "";
  state.pendingFocus = "chain-pick";
  render();
}
// A chain can only hold library exercises, so a missing one is made here and dropped straight in.
function createExerciseForChain() {
  const chainModal = state.modal;
  if (!chainModal || chainModal.type !== "chain") return;
  openEdit({
    title: "Create exercise",
    hint: "Saved to the exercise library, then added to this chain. Cancel goes back to the chain.",
    liveCategory: true,
    parent: chainModal,
    fields: exerciseFields(blankLibraryRow((chainModal.pickQ || "").trim())),
    onSave: async (values) => {
      const created = await postLibraryExercise(values);
      if (!created) return;
      rememberCreatedExercise(created);
      chainModal.members.push(chainMemberDraft({ exercise_id: created.id, name: created.name, exercise: created }));
      chainModal.pickQ = "";
      state.modal = chainModal;
      state.pendingFocus = "chain-pick";
      toast(created.name + " added to the chain");
      render();
    }
  });
  state.pendingFocus = "edit-name";
  render();
}
function moveChainMember(index, dir) {
  const m = state.modal;
  if (!m || m.type !== "chain") return;
  const next = index + dir;
  if (next < 0 || next >= m.members.length) return;
  const row = m.members[index];
  m.members.splice(index, 1);
  m.members.splice(next, 0, row);
  render();
}
function removeChainMember(index) {
  const m = state.modal;
  if (!m || m.type !== "chain") return;
  m.members.splice(index, 1);
  render();
}
// Chains belong to the gym. The coach who made one and the gym's admins change it; any other
// coach can change it on one day, or save their own copy under a new name.
function chainTemplate(chainId) {
  return chainId ? (state.chains || []).find((row) => row.id === chainId) || null : null;
}
function chainEditable(chainId) {
  const chain = chainTemplate(chainId);
  return !chain || chain.can_edit !== false;
}
function chainCopyOnly(m) {
  return !!(m && m.chainId && m.source === "library" && !chainEditable(m.chainId));
}
function chainLockHint(m) {
  if (!m || !m.chainId || chainEditable(m.chainId)) return "";
  const text = m.source === "library"
    ? "Only the coach who made this chain, or a gym admin, can change it. Give it a new name to save your own copy."
    : "Only the coach who made this chain, or a gym admin, can change the chain itself. You can change it on this day.";
  return `<div class="sub">${esc(text)}</div>`;
}
function chainEditorCommit() {
  const m = state.modal;
  if (!m || m.type !== "chain") return;
  const name = (m.name || "").trim();
  if (!name) { toast("Name the chain"); return; }
  if (!m.members.length) { toast("Add an exercise to the chain"); return; }
  if (m.members.some((mem) => !mem.exercise_id)) { toast("Each chain member needs a library exercise"); return; }
  if (["Warm up", "Circuit", "Cooldown"].indexOf(m.kind) < 0) { toast("Choose a warm-up, circuit, or cooldown"); return; }
  const draft = {
    chainId: m.chainId,
    name,
    kind: m.kind,
    addToDate: m.source === "build" && m.date ? m.date : null,
    members: m.members.map((mem) => chainMemberPayload(mem))
  };
  if (chainCopyOnly(m)) {
    const original = chainTemplate(m.chainId);
    if (original && name.toLowerCase() === String(original.name || "").toLowerCase()) {
      toast("Give your copy a new name");
      return;
    }
    draft.chainId = null;
    createChain(draft);
    return;
  }
  if (!m.chainId) {
    createChain(draft);
    return;
  }
  state.modal = {
    type: "chain-scope",
    source: m.source,
    date: m.date,
    workoutId: m.workoutId,
    instance: m.instance,
    draft
  };
  render();
}
async function createChain(draft) {
  try {
    const created = await api("POST", "/api/chains", {
      name: draft.name,
      kind: draft.kind,
      members: draft.members.map((mem) => chainMemberPayload(mem))
    });
    rememberChain(created);
    state.modal = null;
    if (draft.addToDate) {
      addChainToDay(draft.addToDate, created.id);
      return;
    }
    toast("Chain saved");
    render();
  } catch (err) {
    toast(err.message || "Could not save that chain");
  }
}
function rewriteLocalChain(day, instance, draft) {
  const pool = day.items.filter((it) => it.chainInstance === instance);
  if (!pool.length) return;
  const used = {};
  const chain = { id: draft.chainId, name: draft.name, kind: draft.kind };
  const letter = chainBlockLetter(day, instance);
  const rebuilt = draft.members.map((mem, index) => {
    const existing = pool.find((it) => !used[it.id] && it.exerciseId === mem.exercise_id);
    if (existing) {
      used[existing.id] = true;
      existing.chainId = draft.chainId;
      existing.chainInstance = instance;
      existing.chainName = draft.name;
      existing.chainKind = draft.kind;
      existing.chainOrder = index;
      applyExplicitChainFields(existing, mem);
      return existing;
    }
    return chainMemberItem(chain, mem, index, instance, day, letter);
  });
  pool.forEach((it) => {
    if (used[it.id]) return;
    it.chainId = null;
    it.chainInstance = "";
    it.chainName = "";
    it.chainKind = "";
    it.chainOrder = 0;
    rebuilt.push(it);
  });
  const first = day.items.findIndex((it) => it.chainInstance === instance);
  let insertAt = 0;
  for (let i = 0; i < first; i += 1) {
    if (day.items[i].chainInstance !== instance) insertAt += 1;
  }
  const rest = day.items.filter((it) => it.chainInstance !== instance);
  rest.splice(insertAt, 0, ...rebuilt);
  day.items = rest;
}
async function reloadChainWorkouts(ids) {
  const want = {};
  (ids || []).forEach((id) => { want[id] = true; });
  const jobs = [];
  Object.keys(state.calendars || {}).forEach((athleteId) => {
    Object.keys(state.calendars[athleteId] || {}).forEach((date) => {
      const day = state.calendars[athleteId][date];
      if (!day || !day.savedWorkoutId || !want[day.savedWorkoutId]) return;
      jobs.push(api("GET", "/api/workouts/" + day.savedWorkoutId).then((workout) => {
        day.items = workoutToDayItems(workout);
        day.edited = false;
        day.hydrated = true;
        clearDraft(athleteId, date);
      }));
    });
  });
  await Promise.all(jobs);
}
async function applyChainScope(scope) {
  const m = state.modal;
  if (!m || m.type !== "chain-scope") return;
  const draft = m.draft;
  let workoutId = m.workoutId || null;
  if (m.source === "day" && m.date) {
    await publishDay(m.date, { quiet: true });
    const day = ensureDay(m.date);
    workoutId = day.savedWorkoutId || workoutId;
    if (!workoutId && scope === "one") {
      rewriteLocalChain(day, m.instance, draft);
      noteDayEdit(m.date);
      state.modal = null;
      toast("Updated this day");
      render();
      return;
    }
    if (!workoutId) {
      toast("Save the day before updating other workouts");
      return;
    }
  }
  try {
    const result = await api("POST", "/api/chains/" + draft.chainId + "/edit", {
      scope,
      source: m.source,
      workout_id: workoutId,
      name: draft.name,
      kind: draft.kind,
      members: draft.members.map((mem) => chainMemberPayload(mem))
    });
    if (result && result.chain) rememberChain(result.chain);
    await reloadChainWorkouts((result && result.updated_workout_ids) || []);
    state.modal = null;
    toast("Chain updated");
    render();
  } catch (err) {
    toast(err.message || "Could not update that chain");
  }
}
function rememberExercise(id, key, value) {
  const row = state.serverExercises.find((e) => e.id === id);
  if (row) row[key] = value;
}
function syncCatalogExercise(e, previousName) {
  const type = dayTypeForCategory(e.category);
  const previous = String(previousName || e.name || "").toLowerCase();
  const found = CATALOG.find((c) => c.name.toLowerCase() === previous)
    || CATALOG.find((c) => c.name.toLowerCase() === String(e.name || "").toLowerCase());
  if (found) {
    if (found.type === "lift" || found.type === "circuit" || found.type === "questionnaire" || found.type === "note") found.type = type;
    found.name = e.name;
  } else {
    CATALOG.push({ name: e.name, type });
  }
}
// Several screens ask for the library as they open. One read serves them all.
function loadExercises() {
  if (loadExercises.pending) return loadExercises.pending;
  loadExercises.pending = (async () => {
    try {
      const [list] = await Promise.all([api("GET", "/api/exercises"), loadChains(), loadQuestions()]);
      state.serverExercises = list;
      markHiddenExercises();
      list.forEach((e) => syncCatalogExercise(e));
      refreshQuestionnaireItems();
      render();
    } catch (err) { console.error(err); }
  })().finally(() => { loadExercises.pending = null; });
  return loadExercises.pending;
}
function addExerciseRecord() {
  openNewLibraryExercise(null, (state.toolForm.exName || "").trim(), { libraryOnly: true });
}
async function hideExercise(id) {
  const row = state.serverExercises.find((e) => e.id === id);
  if (row) row.hidden = true;
  if (state.hiddenExerciseIds.indexOf(id) < 0) state.hiddenExerciseIds.push(id);
  render();
  try {
    await api("POST", "/api/gym/hidden-exercises", { exercise_id: id });
    toast((row ? row.name : "Exercise") + " hidden. Show hidden to bring it back.");
  } catch (err) {
    if (row) row.hidden = false;
    state.hiddenExerciseIds = state.hiddenExerciseIds.filter((n) => n !== id);
    toast(err.message || "Could not hide that exercise");
    render();
  }
}
async function unhideExercise(id, opts) {
  const row = state.serverExercises.find((e) => e.id === id);
  try {
    await api("DELETE", "/api/gym/hidden-exercises/" + id);
    if (row) row.hidden = false;
    state.hiddenExerciseIds = state.hiddenExerciseIds.filter((n) => n !== id);
    if (!(opts && opts.quiet)) toast((row ? row.name : "Exercise") + " is back in your library");
  } catch (err) {
    toast(err.message || "Could not unhide that exercise");
  }
  render();
}
async function hideChain(id) {
  const row = (state.chains || []).find((c) => c.id === id);
  try {
    await api("POST", "/api/gym/hidden-chains", { chain_id: id });
    if (row) row.hidden = true;
    if (state.hiddenChainIds.indexOf(id) < 0) state.hiddenChainIds.push(id);
    toast((row ? row.name : "Chain") + " hidden. Show hidden to bring it back.");
  } catch (err) {
    toast(err.message || "Could not hide that chain");
  }
  render();
}
async function unhideChain(id) {
  const row = (state.chains || []).find((c) => c.id === id);
  try {
    await api("DELETE", "/api/gym/hidden-chains/" + id);
    if (row) row.hidden = false;
    state.hiddenChainIds = state.hiddenChainIds.filter((n) => n !== id);
    toast((row ? row.name : "Chain") + " is back in your library");
  } catch (err) {
    toast(err.message || "Could not unhide that chain");
  }
  render();
}
// Spells out what Delete reaches before the coach confirms it.
function removalWarning(use, kind) {
  const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");
  const what = kind === "chain" ? "This chain's blocks are" : "It is";
  const where = use && use.days
    ? `${what} on ${plural(use.days, "day")} of your programming, reaching ${plural(use.athletes, "athlete")}. Every one is removed, past and future.`
    : (kind === "chain" ? "None of your days use this chain." : "It is not on any of your days.");
  const logs = use && use.logged_sets ? ` ${plural(use.logged_sets, "logged set")} on those days ${use.logged_sets === 1 ? "is" : "are"} erased with it.` : "";
  const keep = kind === "chain" ? "" : " PRs stay.";
  return `${where}${logs}${keep} It also leaves your library. Other coaches keep it. This cannot be undone.`;
}
async function askRemoveFromProgramming(kind, id) {
  const chain = kind === "chain";
  const row = chain ? (state.chains || []).find((c) => c.id === id) : state.serverExercises.find((e) => e.id === id);
  if (!row) return;
  let use;
  try {
    use = await api("GET", (chain ? "/api/chains/" : "/api/exercises/") + id + "/programming");
  } catch (err) {
    toast(err.message || "Could not check where that is used");
    return;
  }
  state.modal = {
    type: "confirm",
    title: `Delete ${row.name} from your programming?`,
    body: removalWarning(use, kind),
    confirmLabel: use.days ? `Delete from ${use.days} day${use.days === 1 ? "" : "s"}` : "Delete",
    onConfirm: () => removeFromProgramming(kind, id)
  };
  render();
}
function askRemoveExercise(id) { return askRemoveFromProgramming("exercise", id); }
function askRemoveChain(id) { return askRemoveFromProgramming("chain", id); }
async function removeFromProgramming(kind, id) {
  const chain = kind === "chain";
  const row = chain ? (state.chains || []).find((c) => c.id === id) : state.serverExercises.find((e) => e.id === id);
  state.modal = null;
  try {
    flushAutosaves();
    const result = await api("POST", (chain ? "/api/chains/" : "/api/exercises/") + id + "/remove-from-programming");
    if (row) row.hidden = true;
    const list = chain ? state.hiddenChainIds : state.hiddenExerciseIds;
    if (list.indexOf(id) < 0) list.push(id);
    await reloadChainWorkouts((result && result.workout_ids) || []);
    const days = (result && result.days) || 0;
    toast((row ? row.name : "It") + (days ? ` removed from ${days} day${days === 1 ? "" : "s"}` : " removed from your library"));
  } catch (err) {
    toast(err.message || "Could not delete that");
  }
  render();
}

function dailyView() {
  const date = APP_TODAY;
  const rows = ATHLETES.map((a) => {
    const day = (state.calendars[a.id] || {})[date];
    const count = day ? (day.items || []).length : 0;
    return `<tr>
      <td><span class="ui-person">${uiAvatar(a.name)}<span class="who"><b>${esc(a.name)}</b><small>${esc(a.team_name || "")}</small></span></span></td>
      <td>${count ? `<span class="strong">${esc(day.title || "Workout")}</span>` : `<span class="muted">Rest or not programmed</span>`}</td>
      <td class="num">${count || "—"}</td>
      <td class="row-actions"><button class="btn btn-secondary btn-sm" type="button" onclick="state.entryAthlete='${a.id}';state.entryDate='${date}';goTool('entry')">Open entry</button></td>
    </tr>`;
  }).join("");
  return uiPage(`
    ${uiHead("Workout tools", "Daily brief", esc(fmtLong(date)) + ". What each athlete has on today.", "")}
    <section class="ui-card">${uiCardHead("Today", ATHLETES.length)}
      <div class="ui-table-wrap"><table class="ui-table"><thead><tr><th>Athlete</th><th>Workout</th><th class="num">Exercises</th><th></th></tr></thead>
      <tbody>${rows || `<tr><td colspan="4">${uiEmpty("No athletes yet", "Add athletes in Manage Users.")}</td></tr>`}</tbody></table></div>
    </section>`, "daily");
}
function weightroomView() {
  const date = APP_TODAY;
  const tiles = ATHLETES.map((a) => {
    const day = (state.calendars[a.id] || {})[date];
    const count = day ? (day.items || []).length : 0;
    return `<button type="button" class="ui-card ui-tile-btn" onclick="state.entryAthlete='${a.id}';state.entryDate='${date}';goTool('entry')">
      ${uiAvatar(a.name, "lg")}
      <span class="who"><b>${esc(a.name)}</b><small>${count ? esc(day.title || "Workout") + " · " + count + " exercises" : "Nothing programmed today"}</small></span>
    </button>`;
  }).join("");
  return uiPage(`
    ${uiHead("Workout tools", "Weightroom", "Tap an athlete to open today's workout and log sets.", "")}
    ${tiles ? `<div class="ui-tiles">${tiles}</div>` : `<section class="ui-card">${uiEmpty("No athletes yet", "Add athletes in Manage Users.")}</section>`}`, "weightroom");
}
function boardView() {
  if (!state.boardDate) state.boardDate = state.entryDate || APP_TODAY;
  let name = "";
  let items = [];
  let picker = "";
  if (state.role === "athlete") {
    name = viewedAthleteName();
    wantMyRange(state.boardDate, state.boardDate);
    const day = savedDay(state.boardDate);
    items = day && day.items ? day.items : [];
  } else {
    const targets = buildAthletes().filter((t) => t.id !== "none");
    if (!state.boardAthlete || !targets.some((a) => a.id === state.boardAthlete)) {
      state.boardAthlete = targets.some((a) => a.id === state.athleteId) ? state.athleteId : (targets[0] ? targets[0].id : "");
      if (state.boardAthlete) loadCalendarSchedule(state.boardAthlete);
    }
    const person = targets.find((a) => a.id === state.boardAthlete) || { id: "", name: "Athlete" };
    name = person.name;
    wantCalendarDate(person.id, state.boardDate);
    const day = (state.calendars[person.id] || {})[state.boardDate];
    items = day && day.items ? day.items : [];
    picker = `<select class="select auto" aria-label="Athlete" onchange="state.boardAthlete=this.value;loadCalendarSchedule(this.value);render()">
        ${targets.map((a) => `<option value="${esc(a.id)}" ${a.id === person.id ? "selected" : ""}>${esc(a.name)}</option>`).join("") || `<option value="">No athletes or groups</option>`}
      </select>`;
  }
  let boardChain = "";
  const rows = items.map((it) => {
    const starts = !!it.chainInstance && it.chainInstance !== boardChain;
    boardChain = it.chainInstance || "";
    return (starts ? `<div class="ui-board-row"><span class="letter" style="background:${LETTER_COLOR[it.letter] || "#d1d5db"}">${esc(it.letter || "")}</span><b>${esc(it.chainName || "Chain")}</b><span>${esc(it.chainKind || "")}</span></div>` : "") + `<div class="ui-board-row"><span class="letter" style="background:${LETTER_COLOR[it.letter] || "#d1d5db"}">${esc(it.letter || "")}</span><b>${esc(it.name)}</b><span>${esc(scriptLine(it))}</span></div>`;
  }).join("");
  return uiPage(`
    ${uiHead("", "Whiteboard", esc(fmtLong(state.boardDate)) + " · " + esc(name), `${picker}<input class="input auto" type="date" aria-label="Day" value="${esc(state.boardDate)}" onchange="if(this.value){state.boardDate=this.value;render()}">`)}
    <section class="ui-card ui-board">${rows || uiEmpty("Nothing programmed", "Pick another day or athlete.")}</section>`, "whiteboard");
}
function maxesKey() {
  return state.role === "athlete" ? ("own:" + ownAthleteId()) : state.athleteId;
}
function addPr() {
  openEdit({
    title: "Add Personal Record",
    fields: [
      { key: "name", label: "Lift name", value: "" },
      { key: "kg", label: "Weight (kg)", value: "" }
    ],
    onSave: async (values) => {
      state.toolForm.goalName = (values.name || "").trim();
      state.toolForm.goalWeight = (values.kg || "").trim();
      state.modal = null;
      await addGoalRecord();
    }
  });
}
function editPr(index) {
  const rec = (state.serverRecords || [])[index];
  if (rec) {
    editGoal(rec.id);
  }
}
function boardLeader() {
  const dbRows = (state.gymActivity && state.gymActivity.leaderboard) || [];
  let rows = dbRows.map((r) => ({ name: r.name, team: r.team_name || "", tonnage: r.tonnage || 0, sessions: r.completed_sessions || 0, sets: r.completed_sets || 0, prs: r.pr_count || 0 }));
  if (!rows.length) {
    // Offline fallback: count what was logged in this browser.
    rows = ATHLETES.map((a) => {
      let t = 0;
      Object.entries(state.logs).forEach(([k, log]) => {
        if (!k.startsWith(a.id + ":")) return;
        Object.values(log.cells || {}).forEach((c) => { if (c.done) t += (+c.r || 0) * (+c.w || 0); });
      });
      return { name: a.name, team: a.team_name || "", tonnage: t, sessions: 0, sets: 0, prs: 0 };
    });
  }
  rows.sort((a, b) => b.tonnage - a.tonnage);
  const body = rows.map((r, i) => `<tr>
      <td class="num" style="width:48px">${i < 3 && r.tonnage ? `<span class="ui-rank r${i + 1}">${i + 1}</span>` : i + 1}</td>
      <td><span class="ui-person">${uiAvatar(r.name)}<span class="who"><b>${esc(r.name)}</b><small>${esc(r.team)}</small></span></span></td>
      <td class="num strong">${Math.round(r.tonnage).toLocaleString()}</td>
      <td class="num hide-sm">${r.sessions}</td>
      <td class="num hide-sm">${r.sets}</td>
      <td class="num hide-sm">${r.prs}</td>
    </tr>`).join("");
  return uiPage(`
    ${uiHead("Workout tools", "Leaderboard", "Total weight moved (weight × reps) across logged sets.", "")}
    <section class="ui-card">${uiCardHead("Athletes", rows.length)}
      <div class="ui-table-wrap"><table class="ui-table"><thead><tr><th class="num">#</th><th>Athlete</th><th class="num">Tonnage (kg)</th><th class="num hide-sm">Sessions</th><th class="num hide-sm">Sets</th><th class="num hide-sm">Goals</th></tr></thead>
      <tbody>${body || `<tr><td colspan="6">${uiEmpty("No logged sessions yet", "Tonnage adds up as athletes log sets.")}</td></tr>`}</tbody></table></div>
    </section>`, "leaderboard");
}
function evalView() {
  const add = `<button class="btn btn-primary" type="button" onclick="addEvaluation()">New evaluation</button>`;
  return uiPage(`
    ${uiHead("Coach tools", "Evaluations", "Notes from testing days and athlete reviews.", add)}
    ${state.evals.length
      ? `<div class="ui-tiles">${state.evals.map((e) => `<article class="ui-card ui-card-body"><p class="ui-prose" style="margin:0">${esc(e.text || e)}</p></article>`).join("")}</div>`
      : `<section class="ui-card">${uiEmpty("No evaluations yet", "Record test results or a review.", add)}</section>`}`, "evaluations", true);
}
function addEvaluation() {
  openEdit({
    title: "New evaluation",
    fields: [{ key: "text", label: "Evaluation", value: "", multiline: true }],
    onSave: async (values) => {
      const note = (values.text || "").trim();
      if (!note) { toast("Write the evaluation"); return; }
      try {
        const row = await createSaved("evaluation", { text: note });
        state.evals.push({ id: row.id, text: note });
        state.modal = null;
        render();
      } catch (err) {
        toast(err.message || "Could not save that evaluation");
      }
    }
  });
}
// Counted by the server: only some weeks of a calendar are loaded here at any time.
function programmedDayCount(target) {
  const saved = Object.values(state.calendars[target.id] || {}).filter((day) => day && day.savedWorkoutId).length;
  if (target.isCalendar) return target.programmedDays || 0;
  if (target.serverId) {
    return ((state.gymContext && state.gymContext.workouts) || []).filter((workout) => !workout.is_template && workout.scheduled_date && (workout.assigned_athlete_ids || []).indexOf(target.serverId) >= 0).length;
  }
  return saved;
}
// Fresh day counts for the calendars page, at most every half minute.
function calendarRepeats(calendarId) {
  const row = ((state.gymContext && state.gymContext.calendars) || []).find((c) => c.id === calendarId);
  return (row && row.recurring) || [];
}
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function repeatLine(rule) {
  const often = rule.frequency === "weekly" ? "Every " + WEEKDAYS[rule.weekday] : rule.frequency === "workouts" ? "Every workout day" : "Every day";
  return `${often}, ${rule.placement === "end" ? "at the end" : "at the beginning"}, ${fmtShort(rule.start_date)} to ${fmtShort(rule.end_date)}${rule.require_response ? "" : " · response not required"}`;
}
function questionnaireChoices() {
  return (state.serverExercises || []).filter((e) => /question/i.test(e.category || "") && (e.questions || []).length)
    .sort((a, b) => a.name.localeCompare(b.name));
}
function openRecurring(id, ev) {
  if (ev) ev.stopPropagation();
  const target = buildAthletes().find((a) => a.id === id);
  if (!target || !target.isCalendar) return;
  state.athleteMenu = false;
  state.modal = { type: "recurring", targetId: id, calendarId: target.calendarId, name: target.name, form: null };
  if (!calendarRepeats(target.calendarId).length) newRecurring();
  else render();
}
function newRecurring() {
  const first = questionnaireChoices()[0];
  // No end date is filled in: it is the coach's to choose.
  state.modal.form = { id: null, exercise_id: first ? first.id : null, frequency: "daily", weekday: new Date().getDay(), start_date: todayIso(), end_date: "", placement: "start", require_response: true };
  render();
}
function editRecurring(id) {
  const rule = calendarRepeats(state.modal.calendarId).find((r) => r.id === id);
  if (!rule) return;
  state.modal.form = Object.assign({}, rule, { weekday: rule.weekday == null ? new Date().getDay() : rule.weekday });
  render();
}
function closeRecurringForm() {
  if (calendarRepeats(state.modal.calendarId).length) state.modal.form = null;
  else state.modal = null;
  render();
}
function recurringHtml(m) {
  const f = m.form;
  const rules = calendarRepeats(m.calendarId);
  const shell = (body) => `<div class="modal-back" onclick="if(event.target===this){state.modal=null;render()}"><div class="modal edit-modal" onclick="event.stopPropagation()">
    <h3>Recurring questionnaires</h3><div class="sub">${esc(m.name)}. Everyone on this calendar gets them.</div>${body}</div></div>`;
  if (!f) {
    return shell(`<div class="chain-members">${rules.map((r) => `<div class="chain-member q-member">
        <span>${esc(r.name)}<span class="q-note">${esc(repeatLine(r))}</span></span>
        <button type="button" onclick="editRecurring(${r.id})">Edit</button>
        <button type="button" onclick="askStopRecurring(${r.id})">Stop</button>
      </div>`).join("")}</div>
      <button class="full save" type="button" onclick="newRecurring()">Add a recurring questionnaire</button>
      <button class="full" type="button" onclick="state.modal=null;render()">Close</button>`);
  }
  const choices = questionnaireChoices();
  if (!choices.length) {
    return shell(`<p class="hint">You have no questionnaires yet. Create one in the Exercise library first.</p>
      <button class="full" type="button" onclick="state.modal=null;render()">Close</button>`);
  }
  const option = (value, label, now) => `<option value="${value}" ${String(now) === String(value) ? "selected" : ""}>${esc(label)}</option>`;
  return shell(`
    <label class="edit-field"><span>Questionnaire</span><select class="field" onchange="state.modal.form.exercise_id=Number(this.value)">${choices.map((e) => option(e.id, e.name, f.exercise_id)).join("")}</select></label>
    <label class="edit-field"><span>Repeats</span><select class="field" onchange="state.modal.form.frequency=this.value;render()">${option("daily", "Every day, rest days included", f.frequency)}${option("workouts", "Every day with a workout", f.frequency)}${option("weekly", "Weekly, on one day", f.frequency)}</select></label>
    ${f.frequency === "weekly" ? `<label class="edit-field"><span>Day</span><select class="field" onchange="state.modal.form.weekday=Number(this.value)">${WEEKDAYS.map((d, i) => option(i, d, f.weekday)).join("")}</select></label>` : ""}
    <div class="edit-fields grid">
      <label class="edit-field"><span>First day</span><input class="field" type="date" value="${esc(f.start_date)}" onchange="state.modal.form.start_date=this.value"></label>
      <label class="edit-field"><span>Last day</span><input class="field" type="date" min="${todayIso()}" value="${esc(f.end_date)}" onchange="state.modal.form.end_date=this.value"></label>
    </div>
    <label class="edit-field"><span>Where in the day</span><select class="field" onchange="state.modal.form.placement=this.value">${option("start", "At the beginning", f.placement)}${option("end", "At the end", f.placement)}</select></label>
    <label class="chk"><input type="checkbox" ${f.require_response ? "checked" : ""} onchange="state.modal.form.require_response=this.checked"> Require Response</label>
    <p class="hint">${f.id ? "Days from today on are updated. Answers already given stay." : "A questionnaire on a rest day does not count as a workout, so skipping it is not a missed one."}</p>
    <button class="full save" type="button" ${m.busy ? "disabled" : ""} onclick="saveRecurring()">${m.busy ? "Saving…" : "Save"}</button>
    <button class="full" type="button" onclick="closeRecurringForm()">Cancel</button>`);
}
// Read a calendar's days again from the server, which has just changed them.
async function rereadCalendar(targetId) {
  state.gymContext.calendars = await api("GET", "/api/calendars");
  const days = state.calendars[targetId] || {};
  Object.keys(days).forEach((date) => { if (days[date] && days[date].hydrated && !days[date].edited) delete days[date]; });
  state.calendarRanges[targetId] = [];
  if (state.athleteId === targetId) await loadCalendarSchedule(targetId);
  else state.calendarLoaded[targetId] = false;
}
// What the coach has typed on this calendar goes in first, so it is not saved over the change.
async function finishDaySaves(targetId) {
  const days = state.calendars[targetId] || {};
  await Promise.all(Object.keys(days).filter((date) => days[date] && days[date].edited && days[date].hydrated)
    .map((date) => queueDaySave(targetId, date, { explicit: false })));
}
async function saveRecurring() {
  const m = state.modal;
  const f = m.form;
  if (m.busy) return;
  if (!f.end_date) { toast("Choose the last day"); return; }
  if (f.end_date < f.start_date) { toast("The last day is before the first day"); return; }
  m.busy = true;
  render();
  try {
    await finishDaySaves(m.targetId);
    const body = { exercise_id: f.exercise_id, frequency: f.frequency, weekday: f.frequency === "weekly" ? f.weekday : null, start_date: f.start_date, end_date: f.end_date, placement: f.placement, require_response: !!f.require_response, today: todayIso() };
    const saved = f.id ? await api("PUT", "/api/recurring/" + f.id, body) : await api("POST", "/api/calendars/" + m.calendarId + "/recurring", body);
    await rereadCalendar(m.targetId);
    m.form = null;
    toast(`${saved.name} is on ${saved.days} day${saved.days === 1 ? "" : "s"}`);
  } catch (err) {
    toast(err.message || "Could not save that");
  }
  m.busy = false;
  render();
}
function askStopRecurring(id) {
  const m = state.modal;
  const rule = calendarRepeats(m.calendarId).find((r) => r.id === id);
  if (!rule) return;
  state.modal = {
    type: "confirm",
    parent: m,
    title: `Stop repeating "${rule.name}"?`,
    body: "It comes off the days it was added to, from today on, where nobody has answered it. Answers already given stay, and so does any you placed yourself.",
    confirmLabel: "Stop repeating",
    onConfirm: async () => {
      state.modal = null;
      render();
      try {
        await finishDaySaves(m.targetId);
        await api("DELETE", "/api/recurring/" + id + "?today=" + todayIso());
        await rereadCalendar(m.targetId);
        toast("Stopped");
      } catch (err) {
        toast(err.message || "Could not stop that");
      }
      render();
    }
  };
  render();
}
async function refreshCalendarCounts() {
  const now = Date.now();
  if (refreshCalendarCounts.busy || now - (refreshCalendarCounts.at || 0) < 30000 || !state.gymContext) return;
  refreshCalendarCounts.busy = true;
  refreshCalendarCounts.at = now;
  try {
    const rows = await api("GET", "/api/calendars");
    if (state.gymContext && Array.isArray(rows)) {
      state.gymContext.calendars = rows;
      if (state.view === "calendars") render();
    }
  } catch (err) {
    console.error(err);
  } finally {
    refreshCalendarCounts.busy = false;
  }
}
function calendarsView() {
  const targets = buildAthletes().filter((t) => t.id !== "none" && t.isCalendar);
  refreshCalendarCounts();
  const body = targets.map((a) => `<tr>
      <td><span class="ui-person">${uiAvatar(a.name)}<span class="who"><b>${esc(a.name)}</b>${a.email ? `<small>${esc(a.email)}</small>` : ""}</span></span></td>
      <td>${a.athleteNames.length ? a.athleteNames.map((n) => `<span class="ui-badge blue">${esc(n)}</span>`).join(" ") : `<span class="ui-badge amber"><span class="ui-dot"></span>Nobody yet</span>`}</td>
      <td>${calendarCodesHtml(a.calendarId)}</td>
      <td class="num">${programmedDayCount(a)}</td>
      <td class="row-actions"><button class="btn btn-ghost btn-sm" type="button" onclick="editCalendar('${a.id}')">Edit</button>${canOwnCalendar(a) ? `<button class="btn btn-ghost btn-sm" type="button" onclick="toggleCalendarHidden(${a.calendarId})">${a.hiddenFromCoaches ? "Show to coaches" : "Hide from coaches"}</button>` : ""}<button class="btn btn-ghost btn-sm" type="button" onclick="openRecurring('${a.id}')">Questionnaires${calendarRepeats(a.calendarId).length ? ` (${calendarRepeats(a.calendarId).length})` : ""}</button>${canOwnCalendar(a) ? `<button class="btn btn-ghost btn-sm btn-danger" type="button" onclick="askDeleteCalendar('${a.id}')">Delete</button>` : ""}<button class="btn btn-secondary btn-sm" type="button" onclick="switchAthlete('${esc(a.id)}');state.view='build';render()">Open calendar</button></td>
    </tr>`).join("");
  return uiPage(`
    ${uiHead("Coach tools", "Calendars", "Every calendar you program. An athlete follows one calendar at a time and sees it live. Give new athletes a calendar's join code and they land on it when they sign up.", "")}
    <section class="ui-card"><form class="ui-card-body ui-form-row" onsubmit="addCalendar(); return false;">
      ${uiField("New calendar", `<input class="input" placeholder="e.g. Fall hockey block" data-focus="cal-name" value="${esc(state.toolForm.calName || "")}" oninput="state.toolForm.calName=this.value">`)}
      <button class="btn btn-primary" type="submit">Add calendar</button>
    </form></section>
    <section class="ui-card">${uiCardHead("Calendars", targets.length)}
      <div class="ui-table-wrap"><table class="ui-table"><thead><tr><th>Name</th><th>Athletes</th><th>Join code</th><th class="num">Programmed days</th><th></th></tr></thead>
      <tbody>${body || `<tr><td colspan="5">${uiEmpty("No calendars yet", "Add one above, or upload athletes in Manage Users.")}</td></tr>`}</tbody></table></div>
    </section>`, "calendars");
}
async function addCalendar() {
  const name = (state.toolForm.calName || "").trim();
  if (!name) { toast("Name the calendar"); return; }
  try {
    await api("POST", "/api/calendars", { name });
    await loadGymContext();
    state.toolForm.calName = "";
    toast("Calendar added");
  } catch (err) {
    toast(err.message || "Could not add that calendar");
  }
  render();
}
// From the Build tab's calendar menu: name a calendar, then land on it ready to program.
function openNewCalendar(ev) {
  if (ev) ev.stopPropagation();
  state.athleteMenu = false;
  openEdit({
    title: "Create new calendar",
    hint: "A blank calendar. Add athletes to it from Calendars.",
    fields: [{ key: "name", label: "Calendar name", value: "", placeholder: "e.g. Fall hockey block", maxlength: 255 }],
    focus: "name",
    onSave: (values) => createCalendarFromBuild(values.name)
  });
}
async function createCalendarFromBuild(rawName) {
  const name = String(rawName || "").trim();
  if (!name) { toast("Name the calendar"); state.pendingFocus = "edit-name"; render(); return; }
  if (createCalendarFromBuild.busy) return;
  createCalendarFromBuild.busy = true;
  try {
    const made = await api("POST", "/api/calendars", { name });
    await loadGymContext();
    state.modal = null;
    toast("Calendar created");
    if (made && made.id != null && buildAthletes().some((a) => a.id === "cal:" + made.id)) switchAthlete("cal:" + made.id);
    else render();
  } catch (err) {
    toast(err.message || "Could not create that calendar");
    render();
  } finally {
    createCalendarFromBuild.busy = false;
  }
}
// Rename a calendar and tick exactly who follows it.
function editCalendar(id) {
  const target = buildAthletes().find((a) => a.id === id);
  if (!target || !target.isCalendar) return;
  const athletes = ((state.gymContext && state.gymContext.athletes) || []).slice().sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  const fields = [{ key: "name", label: "Calendar name", value: target.name || "" }];
  athletes.forEach((a) => {
    const onIt = a.calendar_id === target.calendarId;
    fields.push({
      key: "ath_" + a.id,
      label: onIt ? "On this calendar" : (a.calendar_name ? "Now on " + a.calendar_name : "No calendar yet"),
      checkbox: a.name,
      value: onIt ? "1" : ""
    });
  });
  openEdit({
    title: "Edit calendar",
    hint: "Tick the athletes who follow this calendar. An athlete taken off it has no calendar until you choose one.",
    fields,
    onSave: async (values) => {
      const next = (values.name || "").trim();
      if (!next) { toast("Name the calendar"); return; }
      const athleteIds = athletes.filter((a) => values["ath_" + a.id]).map((a) => a.id);
      try {
        await api("PUT", "/api/calendars/" + target.calendarId, { name: next, athlete_ids: athleteIds });
        state.modal = null;
        await loadGymContext();
        toast("Calendar saved");
      } catch (err) {
        toast(err.message || "Could not save that calendar");
      }
      render();
    }
  });
}
function askDeleteCalendar(id) {
  const target = buildAthletes().find((a) => a.id === id);
  if (!target || !target.isCalendar) return;
  const names = target.athleteNames || [];
  const who = names.length
    ? " " + (names.length > 3 ? names.slice(0, 3).join(", ") + " and " + (names.length - 3) + " more" : names.join(", ")) +
      (names.length === 1 ? " is" : " are") + " on it and will have no calendar until you give them one. Their accounts and logs stay."
    : "";
  state.modal = {
    type: "confirm",
    title: `Delete the calendar "${target.name}"?`,
    body: "Every programmed day on it is removed. This cannot be undone." + who,
    confirmLabel: "Delete calendar",
    onConfirm: () => deleteCalendar(target.calendarId)
  };
  render();
}
async function deleteCalendar(calendarId) {
  state.modal = null;
  try {
    await api("DELETE", "/api/calendars/" + calendarId);
    delete state.calendars["cal:" + calendarId];
    if (state.athleteId === "cal:" + calendarId) state.athleteId = "";
    await loadGymContext();
    toast("Calendar deleted");
  } catch (err) {
    toast(err.message || "Could not delete that calendar");
  }
  render();
}
function goalUnit(userId) {
  const person = ATHLETES.find((a) => a.serverId === userId);
  if (person) return normalizeUnit(person.load_unit);
  const me = state.auth && state.auth.user;
  return normalizeUnit(me && me.id === userId ? me.load_unit : "kg");
}
function fmtLoad(value) {
  const num = Number(value);
  if (Number.isNaN(num)) return String(value || "");
  return String(Math.round(num * 10) / 10);
}
// One row per athlete and lift: the best logged set, plus the goal if one is set.
function prGoalRows() {
  const rows = new Map();
  (state.personalBests || []).forEach((pb) => {
    rows.set(pb.user_id + ":" + pb.exercise_id, {
      userId: pb.user_id, userName: pb.user_name, exerciseId: pb.exercise_id, lift: pb.exercise_name,
      best: pb, goal: null, unit: normalizeUnit(pb.load_unit)
    });
  });
  (state.serverRecords || []).forEach((r) => {
    const key = r.user_id + ":" + r.exercise_id;
    const row = rows.get(key) || {
      userId: r.user_id, userName: (r.user && r.user.name) || "Team", exerciseId: r.exercise_id,
      lift: (r.exercise && r.exercise.name) || "Lift", best: null, goal: null, unit: goalUnit(r.user_id)
    };
    if (!row.goal || r.weight > row.goal.weight) row.goal = r;
    rows.set(key, row);
  });
  return Array.from(rows.values()).sort((a, b) => (a.userName || "").localeCompare(b.userName || "") || a.lift.localeCompare(b.lift));
}
function goalsView() {
  const isCoach = state.role === "coach" || state.role === "admin";
  const filtered = isCoach && state.selectedGoalAthlete && state.selectedGoalAthlete !== "all";
  const showAthlete = isCoach && !filtered;
  const q = (state.goalQ || "").trim().toLowerCase();
  const all = prGoalRows();
  const rows = all.filter((r) => !q || r.lift.toLowerCase().includes(q) || String(r.userName || "").toLowerCase().includes(q));
  const monthAgo = addDays(APP_TODAY, -30);
  const prCount = all.filter((r) => r.best).length;
  const recent = all.filter((r) => r.best && r.best.date && r.best.date >= monthAgo).length;
  const goals = all.filter((r) => r.goal);
  const hit = goals.filter((r) => r.best && r.best.weight >= r.goal.weight).length;
  const who = filtered ? ((ATHLETES.find((a) => a.id === state.selectedGoalAthlete) || {}).name || "this athlete") : (isCoach ? "your athletes" : "you");
  const body = rows.map((r) => {
    const best = r.best
      ? `<span class="strong">${fmtLoad(r.best.weight)} ${esc(r.unit)}</span>${r.best.reps ? ` <span class="muted">× ${fmtLoad(r.best.reps)}</span>` : ""}`
      : `<span class="muted">Not logged yet</span>`;
    const goal = r.goal ? `${fmtLoad(r.goal.weight)} ${esc(r.unit)}` : `<span class="muted">—</span>`;
    let progress = "";
    if (r.goal && r.goal.weight > 0) {
      const pct = r.best ? Math.min(100, Math.round(r.best.weight / r.goal.weight * 100)) : 0;
      progress = pct >= 100
        ? `<span class="ui-badge green">✓ Goal hit</span>`
        : `<span class="ui-inline" style="flex-wrap:nowrap"><span class="ui-progress" style="flex:1"><span style="width:${pct}%"></span></span><span class="muted" style="font-size:12px">${pct}%</span></span>`;
    }
    const actions = r.goal
      ? `<button class="btn btn-ghost btn-sm" type="button" onclick="editGoal(${r.goal.id})">Edit goal</button><button class="btn btn-ghost btn-sm btn-danger" type="button" onclick="deleteGoalRecord(${r.goal.id})">Remove</button>`
      : `<button class="btn btn-ghost btn-sm" type="button" onclick="startGoal(${esc(JSON.stringify(r.lift))}, ${r.userId || 0})">Set goal</button>`;
    return `<tr>
      <td class="strong">${esc(r.lift)}</td>
      ${showAthlete ? `<td><span class="ui-person">${uiAvatar(r.userName)}<span class="who"><b>${esc(r.userName || "Team")}</b></span></span></td>` : ""}
      <td>${best}</td>
      <td class="muted hide-sm">${r.best && r.best.date ? esc(fmtShortDate(r.best.date)) : ""}</td>
      <td>${goal}</td>
      <td style="min-width:140px">${progress}</td>
      <td class="row-actions">${actions}</td>
    </tr>`;
  }).join("");
  const cols = showAthlete ? 7 : 6;
  const athleteOptions = ATHLETES.map((a) => `<option value="${a.id}" ${state.toolForm.goalAthlete === a.id ? "selected" : ""}>${esc(a.name)}</option>`).join("");
  const liftOptions = (state.serverExercises || []).filter((e) => !e.hidden).map((e) => `<option value="${esc(e.name)}"></option>`).join("");
  return `<section class="stage ui-page" id="goals"><div class="ui-wrap">
    ${uiHead(isCoach ? "Coach tools" : "", "Goals & PRs", `Personal records come from the sets ${isCoach ? "athletes log" : "you log"}. Set a goal next to any lift to track progress toward it.`,
      isCoach ? `<select class="select auto" aria-label="Filter athlete" onchange="filterGoalsAthlete(this.value)">
          <option value="all" ${!filtered ? "selected" : ""}>All athletes</option>
          ${ATHLETES.map((a) => `<option value="${a.id}" ${state.selectedGoalAthlete === a.id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}
        </select>` : "")}
    <div class="ui-stats">
      <div class="ui-stat"><div class="label">Lifts with a PR</div><div class="value">${prCount}</div><div class="note">For ${esc(who)}</div></div>
      <div class="ui-stat"><div class="label">New in the last 30 days</div><div class="value">${recent}</div><div class="note">Best set logged recently</div></div>
      <div class="ui-stat"><div class="label">Goals set</div><div class="value">${goals.length}</div><div class="note">Target weights</div></div>
      <div class="ui-stat"><div class="label">Goals hit</div><div class="value">${hit}</div><div class="note">${goals.length ? Math.round(hit / goals.length * 100) + "% of goals" : "No goals yet"}</div></div>
    </div>
    <section class="ui-card">
      <div class="ui-card-head"><div><h2 class="ui-card-title">Set a goal</h2><p class="ui-card-sub">A target weight for one lift. Progress fills in from logged sets.</p></div></div>
      <form class="ui-card-body goal-form" onsubmit="addGoalRecord(); return false;">
        <label class="ui-field"><span class="ui-label">Lift</span>
          <input class="input" list="goal-lifts" placeholder="e.g. Back Squat" data-focus="goal-name" value="${esc(state.toolForm.goalName || "")}" oninput="state.toolForm.goalName=this.value">
          <datalist id="goal-lifts">${liftOptions}</datalist></label>
        <label class="ui-field"><span class="ui-label">Target weight</span>
          <input class="input" type="number" min="0" step="0.5" inputmode="decimal" placeholder="e.g. 180" data-focus="goal-kg" value="${esc(state.toolForm.goalWeight || "")}" oninput="state.toolForm.goalWeight=this.value"></label>
        ${isCoach ? `<label class="ui-field"><span class="ui-label">Athlete</span>
          <select class="select" onchange="state.toolForm.goalAthlete=this.value">
            <option value="">${filtered ? "Filtered athlete" : "Myself"}</option>
            ${athleteOptions}
          </select></label>` : ""}
        <button class="btn btn-primary" type="submit">Save goal</button>
      </form>
    </section>
    <section class="ui-card">
      <div class="ui-card-head">
        <h2 class="ui-card-title">Personal records <span class="count">${rows.length}</span></h2>
        <div class="ui-search" style="max-width:280px"><input class="input" placeholder="Search lifts${showAthlete ? " or athletes" : ""}" aria-label="Search records" data-focus="goal-q" value="${esc(state.goalQ || "")}" oninput="state.goalQ=this.value;render()"></div>
      </div>
      <div class="ui-table-wrap"><table class="ui-table nowrap">
        <thead><tr><th>Lift</th>${showAthlete ? "<th>Athlete</th>" : ""}<th>Best set</th><th class="hide-sm">Date</th><th>Goal</th><th>Progress</th><th></th></tr></thead>
        <tbody>${body || `<tr><td colspan="${cols}"><div class="ui-empty"><b>${all.length ? "No matches" : "No records yet"}</b>${all.length ? "Try a different search." : "PRs appear here once weights are logged in Workout Entry."}</div></td></tr>`}</tbody>
      </table></div>
    </section>
  </div></section>`;
}
function fmtShortDate(iso) {
  const d = new Date(String(iso).slice(0, 10) + "T12:00:00");
  if (Number.isNaN(d.getTime())) return String(iso);
  const sameYear = String(iso).slice(0, 4) === String(APP_TODAY).slice(0, 4);
  return d.toLocaleDateString("en-US", sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}
function startGoal(lift, userId) {
  state.toolForm.goalName = lift;
  state.toolForm.goalWeight = "";
  const person = ATHLETES.find((a) => a.serverId === userId);
  state.toolForm.goalAthlete = person ? person.id : "";
  state.pendingFocus = "goal-kg";
  render();
}
async function filterGoalsAthlete(athleteId) {
  state.selectedGoalAthlete = athleteId;
  let targetUserId = null;
  if (athleteId !== "all") {
    const person = ATHLETES.find(a => a.id === athleteId);
    if (person) {
      const u = await ensureUser(person, "student");
      targetUserId = u.id;
    }
  }
  await loadGoals(targetUserId);
}
function rememberGoal(id, value) {
  const rec = state.serverRecords.find((r) => r.id === id);
  if (rec) rec.weight = value;
}
function editGoal(id) {
  const rec = state.serverRecords.find((r) => r.id === id);
  if (!rec) return;
  openEdit({
    title: "Edit goal",
    fields: [{ key: "weight", label: "Weight (kg)", value: rec.weight == null ? "" : String(rec.weight) }],
    onSave: async (values) => {
      rec.weight = values.weight;
      const ok = await saveGoalWeight(id);
      if (!ok) return;
      state.modal = null;
      render();
    }
  });
}
async function saveGoalWeight(id) {
  const rec = state.serverRecords.find((r) => r.id === id);
  if (!rec) return false;
  try {
    const updated = await api("PUT", "/api/records/" + id, { weight: parseFloat(rec.weight) || 0 });
    rec.weight = updated.weight;
    toast("Goal updated");
    return true;
  } catch (err) {
    toast("Could not update that goal");
    console.error(err);
    return false;
  }
}
async function loadGoals(userId) {
  if (!state.serverExercises.length) loadExercises();
  try {
    let query = "";
    if (userId) {
      query = "?user_id=" + userId;
    } else if (state.role === "athlete" && state.serverUserId) {
      query = "?user_id=" + state.serverUserId;
    }
    const [records, bests] = await Promise.all([
      api("GET", "/api/records" + query),
      api("GET", "/api/personal-bests" + query).catch(() => [])
    ]);
    state.serverRecords = records;
    state.personalBests = bests;
    state.entryBestsFor = null;
    render();
  } catch (err) { console.error(err); }
}
async function addGoalRecord() {
  const name = (state.toolForm.goalName || "").trim();
  const weight = parseFloat(state.toolForm.goalWeight || "0");
  if (!name) { toast("Name the lift"); return; }
  try {
    const exercise = await ensureExercise(name);
    let targetUserId = null;
    if (state.role === "athlete") {
      targetUserId = state.serverUserId;
    } else if (state.toolForm.goalAthlete) {
      const person = ATHLETES.find(a => a.id === state.toolForm.goalAthlete);
      if (person) {
        const u = await ensureUser(person, "student");
        targetUserId = u.id;
      }
    } else if (state.selectedGoalAthlete && state.selectedGoalAthlete !== "all") {
      const person = ATHLETES.find(a => a.id === state.selectedGoalAthlete);
      if (person) {
        const u = await ensureUser(person, "student");
        targetUserId = u.id;
      }
    } else if (state.auth && state.auth.user) {
      targetUserId = state.auth.user.id;
    }
    const rec = await api("POST", "/api/records", { exercise_id: exercise.id, weight: weight || 0, reps: 1, notes: "Goal", user_id: targetUserId });
    state.serverRecords.unshift(rec);
    state.toolForm.goalName = "";
    state.toolForm.goalWeight = "";
    toast("Goal saved");
    render();
  } catch (err) {
    toast("Could not save that goal");
    console.error(err);
  }
}
async function deleteGoalRecord(id) {
  try {
    await api("DELETE", "/api/records/" + id);
    state.serverRecords = state.serverRecords.filter(r => r.id !== id);
    toast("Goal deleted");
    render();
  } catch (err) {
    toast("Could not delete goal");
    console.error(err);
  }
}
function docsView() {
  const body = state.docs.map((d, i) => `<tr>
      <td class="strong">${esc(d.name)}</td>
      <td class="muted hide-sm" style="max-width:360px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(d.url)}</td>
      <td class="row-actions"><a class="btn btn-secondary btn-sm" href="${esc(d.url)}" target="_blank" rel="noopener">Open</a><button class="btn btn-ghost btn-sm" type="button" onclick="editDoc(${i})">Edit</button><button class="btn btn-ghost btn-sm btn-danger" type="button" onclick="removeSaved('docs', ${i})">Remove</button></td>
    </tr>`).join("");
  return uiPage(`
    ${uiHead("Coach tools", "Documents & links", "Programs, forms and videos your gym shares.", "")}
    <section class="ui-card"><form class="ui-card-body ui-form-row" onsubmit="addDoc(); return false;">
      ${uiField("Name", `<input class="input" placeholder="e.g. Warm-up guide" data-focus="doc-name" value="${esc(state.toolForm.docName || "")}" oninput="state.toolForm.docName=this.value">`)}
      ${uiField("URL", `<input class="input" type="url" placeholder="https://" data-focus="doc-url" value="${esc(state.toolForm.docUrl || "")}" oninput="state.toolForm.docUrl=this.value">`)}
      <button class="btn btn-primary" type="submit">Add link</button>
    </form></section>
    <section class="ui-card">${uiCardHead("Links", state.docs.length)}
      <div class="ui-table-wrap"><table class="ui-table"><thead><tr><th>Name</th><th class="hide-sm">URL</th><th></th></tr></thead>
      <tbody>${body || `<tr><td colspan="3">${uiEmpty("No links yet", "Add one above.")}</td></tr>`}</tbody></table></div>
    </section>`, "documents");
}
function editDoc(index) {
  const doc = state.docs[index];
  if (!doc) return;
  openEdit({
    title: "Edit document",
    fields: [
      { key: "name", label: "Name", value: doc.name || "" },
      { key: "url", label: "URL", value: doc.url || "" }
    ],
    onSave: async (values) => {
      const name = (values.name || "").trim();
      if (!name) { toast("Name the document"); return; }
      const url = (values.url || "").trim() || "#";
      try {
        if (doc.id) await updateSaved(doc.id, { name, url });
        doc.name = name;
        doc.url = url;
        state.modal = null;
        toast("Document saved");
      } catch (err) {
        toast(err.message || "Could not save that document");
      }
    }
  });
}
async function addDoc() {
  const name = (state.toolForm.docName || "").trim();
  const url = (state.toolForm.docUrl || "").trim() || "#";
  if (!name) { toast("Name the document"); return; }
  try {
    const row = await createSaved("document", { name, url });
    state.docs.push({ id: row.id, name, url });
    state.toolForm.docName = "";
    state.toolForm.docUrl = "";
    toast("Document saved");
  } catch (err) {
    toast(err.message || "Could not save that document");
  }
  render();
}
function packetsView() {
  const body = state.packets.map((p, i) => `<tr>
      <td class="strong">${esc(p.name || p)}</td>
      <td class="row-actions"><button class="btn btn-ghost btn-sm" type="button" onclick="editPacket(${i})">Rename</button><button class="btn btn-ghost btn-sm btn-danger" type="button" onclick="removeSaved('packets', ${i})">Remove</button></td>
    </tr>`).join("");
  return uiPage(`
    ${uiHead("Coach tools", "Packets & sheets", "Printable packets you hand out.", "")}
    <section class="ui-card"><form class="ui-card-body ui-form-row" onsubmit="addPacket(); return false;">
      ${uiField("Packet name", `<input class="input" placeholder="e.g. Summer off-season" data-focus="packet-name" value="${esc(state.toolForm.packet || "")}" oninput="state.toolForm.packet=this.value">`)}
      <button class="btn btn-primary" type="submit">Add packet</button>
    </form></section>
    <section class="ui-card">${uiCardHead("Packets", state.packets.length)}
      <div class="ui-table-wrap"><table class="ui-table"><thead><tr><th>Name</th><th></th></tr></thead>
      <tbody>${body || `<tr><td colspan="2">${uiEmpty("No packets yet", "Add one above.")}</td></tr>`}</tbody></table></div>
    </section>`, "packets", true);
}
function editPacket(index) {
  openEdit({
    title: "Edit packet",
    fields: [{ key: "name", label: "Packet name", value: (state.packets[index] && state.packets[index].name) || "" }],
    onSave: async (values) => {
      const name = (values.name || "").trim();
      if (!name) { toast("Name the packet"); return; }
      const packet = state.packets[index];
      try {
        if (packet && packet.id) await updateSaved(packet.id, { name });
        if (packet) packet.name = name;
        state.modal = null;
        toast("Packet saved");
      } catch (err) {
        toast(err.message || "Could not save that packet");
      }
    }
  });
}
async function addPacket() {
  const name = (state.toolForm.packet || "").trim();
  if (!name) { toast("Name the packet"); return; }
  try {
    const row = await createSaved("packet", { name });
    state.packets.push({ id: row.id, name });
    state.toolForm.packet = "";
    toast("Packet saved");
  } catch (err) {
    toast(err.message || "Could not save that packet");
  }
  render();
}
function markAllPresent() {
  ATHLETES.forEach((a) => { state.attendance[state.entryDate + ":" + a.id] = true; });
  toast("Marked everyone present");
  render();
}
function attendanceView() {
  const date = state.entryDate;
  const comp = state.compliance && state.compliance.date === date ? state.compliance : null;
  const compItems = (comp && comp.items) || [];
  let present = 0;
  const body = ATHLETES.map((a) => {
    const key = date + ":" + a.id;
    const cItem = compItems.find((ci) => ci.user && ci.user.id === a.serverId);
    const day = (state.calendars[a.id] || {})[date];
    const title = cItem && cItem.workout_title
      ? cItem.workout_title
      : (day && ((day.title || "").trim() || (day.items || []).length) ? (day.title || "Workout") + " · " + (day.items || []).length + " exercises" : "");
    const status = cItem && cItem.status;
    const checked = state.attendance[key] != null ? state.attendance[key] : (cItem && cItem.status === "completed");
    if (checked) present += 1;
    const note = state.attendance[key + ":note"];
    return `<tr>
      <td style="width:44px"><span class="ui-check"><input type="checkbox" aria-label="${esc(a.name)} present" ${checked ? "checked" : ""} onchange="toggleAttendance('${date}', '${a.id}', ${a.serverId || 0}, ${cItem && cItem.workout_id ? cItem.workout_id : 0}, this.checked)"></span></td>
      <td><span class="ui-person">${uiAvatar(a.name)}<span class="who"><b>${esc(a.name)}</b>${note ? `<small>${esc(note)}</small>` : ""}</span></span></td>
      <td class="hide-sm">${title ? esc(title) : `<span class="muted">No workout</span>`}</td>
      <td>${status === "completed" ? `<span class="ui-badge green">Completed</span>` : status ? `<span class="ui-badge amber">${esc(status.replace(/_/g, " "))}</span>` : ""}</td>
      <td class="row-actions"><button class="btn btn-ghost btn-sm" type="button" onclick="editAttendance('${a.id}')">${note ? "Edit note" : "Add note"}</button></td>
    </tr>`;
  }).join("");
  return uiPage(`
    ${uiHead("Coach tools", "Attendance", "Mark who is here. Each athlete's workout for the day is listed beside them.",
      `<input class="input auto" type="date" aria-label="Day" value="${date}" onchange="state.entryDate=this.value;loadCompliance()"><button class="btn btn-secondary" type="button" onclick="markAllPresent()">Mark everyone present</button>`)}
    <div class="ui-stats">
      <div class="ui-stat"><div class="label">Present</div><div class="value">${present}</div><div class="note">of ${ATHLETES.length} athletes</div></div>
      <div class="ui-stat"><div class="label">Completed workout</div><div class="value">${comp ? comp.completed_count : "—"}</div></div>
      <div class="ui-stat"><div class="label">Not started</div><div class="value">${comp ? comp.not_started_count : "—"}</div></div>
      <div class="ui-stat"><div class="label">Day</div><div class="value" style="font-size:20px">${esc(fmtShortDate(date))}</div></div>
    </div>
    <section class="ui-card">${uiCardHead("Athletes", ATHLETES.length)}
      <div class="ui-table-wrap"><table class="ui-table"><thead><tr><th>Here</th><th>Athlete</th><th class="hide-sm">Workout</th><th>Status</th><th></th></tr></thead>
      <tbody>${body || `<tr><td colspan="5">${uiEmpty("No athletes yet", "Add athletes in Manage Users.")}</td></tr>`}</tbody></table></div>
    </section>`, "attendance");
}
async function toggleAttendance(date, localId, serverId, workoutId, isPresent) {
  const key = date + ":" + localId;
  state.attendance[key] = isPresent;
  render();
  if (isPresent && serverId && workoutId) {
    try {
      await api("POST", "/api/coach/remediate/mark-present", { user_id: serverId, workout_id: workoutId, date });
      await loadCompliance();
      toast("Marked present & completed");
    } catch (e) {
      console.warn(e);
    }
  }
}
function editAttendance(athleteId) {
  const key = state.entryDate + ":" + athleteId + ":note";
  openEdit({
    title: "Edit attendance note",
    fields: [{ key: "note", label: "Note", value: state.attendance[key] || "", multiline: true }],
    onSave: (values) => {
      state.attendance[key] = values.note || "";
      state.modal = null;
      toast("Attendance saved");
    }
  });
}
async function loadCompliance() {
  try {
    state.compliance = await api("GET", "/api/coach/compliance?date=" + encodeURIComponent(state.entryDate));
    render();
  } catch (err) { console.error(err); }
}
function programmedRows() {
  const rows = [];
  const seen = new Set();
  buildAthletes().forEach((a) => {
    if (a.id === "none") return;
    Object.keys(state.calendars[a.id] || {}).sort().forEach((date) => {
      const day = state.calendars[a.id][date];
      if (!(day.items || []).length && !(day.title || "").trim()) return;
      const k = a.id + ":" + date;
      seen.add(k);
      rows.push({ athlete: a.name, athleteId: a.id, date, title: day.title || "Workout", count: (day.items || []).length });
    });
  });
  const ctxWorkouts = (state.gymContext && state.gymContext.workouts) || [];
  ctxWorkouts.forEach((w) => {
    if (w.is_template || !w.scheduled_date) return;
    if (!rows.some((r) => r.date === w.scheduled_date && r.title === w.title)) {
      rows.push({
        athlete: w.program_name ? w.program_name.replace(/^wourkout\s+/i, "") : "Gym",
        athleteId: state.athleteId || "",
        date: w.scheduled_date,
        title: w.title || "Workout",
        count: w.exercise_count || 0
      });
    }
  });
  return rows;
}
function reportingView() {
  const rows = programmedRows();
  const kpis = (state.gymActivity && state.gymActivity.kpis) || {};
  const progDays = kpis.programmed_days != null ? Math.max(kpis.programmed_days, rows.length) : rows.length;
  const exCount = kpis.total_exercises != null ? Math.max(kpis.total_exercises, rows.reduce((n, r) => n + r.count, 0)) : rows.reduce((n, r) => n + r.count, 0);
  const athCount = kpis.total_athletes != null ? kpis.total_athletes : state.athletes.length;
  const done = kpis.completed_sessions != null ? kpis.completed_sessions : "—";
  const body = rows.slice(0, 40).map((r) => `<tr>
      <td class="muted">${esc(fmtShortDate(r.date))}</td>
      <td class="strong">${esc(r.athlete)}</td>
      <td>${esc(r.title)}</td>
      <td class="num">${r.count}</td>
      <td class="row-actions"><button class="btn btn-ghost btn-sm" type="button" onclick="openReportDay('${esc(r.athleteId)}','${esc(r.date)}')">Open</button></td>
    </tr>`).join("");
  const notes = state.reports.map((r, i) => `<div class="ui-list-row"><span class="ui-prose" style="margin:0">${esc(r.text)}</span><span class="ui-inline" style="flex-wrap:nowrap"><button class="btn btn-ghost btn-sm" type="button" onclick="editReport(${i})">Edit</button><button class="btn btn-ghost btn-sm btn-danger" type="button" onclick="removeSaved('reports', ${i})">Remove</button></span></div>`).join("");
  return uiPage(`
    ${uiHead("Coach tools", "Reporting", "What has been programmed and logged across your athletes.", "")}
    <div class="ui-stats">
      <div class="ui-stat"><div class="label">Programmed days</div><div class="value">${progDays}</div></div>
      <div class="ui-stat"><div class="label">Exercises programmed</div><div class="value">${exCount}</div></div>
      <div class="ui-stat"><div class="label">Athletes</div><div class="value">${athCount}</div></div>
      <div class="ui-stat"><div class="label">Sessions logged</div><div class="value">${done}</div></div>
    </div>
    <div class="ui-grid side">
      <section class="ui-card">${uiCardHead("Programmed workouts", rows.length, rows.length > 40 ? "Showing the latest 40." : "")}
        <div class="ui-table-wrap"><table class="ui-table"><thead><tr><th>Date</th><th>Calendar</th><th>Workout</th><th class="num">Exercises</th><th></th></tr></thead>
        <tbody>${body || `<tr><td colspan="5">${uiEmpty("Nothing programmed yet", "Build a workout on a calendar.")}</td></tr>`}</tbody></table></div>
      </section>
      <section class="ui-card">${uiCardHead("Notes", state.reports.length)}
        <form class="ui-card-body ui-form" onsubmit="addReport(); return false;">
          ${uiField("New note", `<textarea class="textarea" style="min-height:72px" placeholder="What stood out this week?" data-focus="report-note" oninput="state.toolForm.report=this.value">${esc(state.toolForm.report || "")}</textarea>`)}
          <div><button class="btn btn-primary" type="submit">Add note</button></div>
          ${notes ? `<div>${notes}</div>` : ""}
        </form>
      </section>
    </div>`, "reporting");
}
function editReport(index) {
  const report = state.reports[index];
  if (!report) return;
  openEdit({
    title: "Edit note",
    fields: [{ key: "text", label: "Note", value: report.text || "", multiline: true }],
    onSave: async (values) => {
      const text = (values.text || "").trim();
      if (!text) { toast("Write a note"); return; }
      try {
        if (report.id) await updateSaved(report.id, { text });
        report.text = text;
        state.modal = null;
        toast("Note saved");
      } catch (err) {
        toast(err.message || "Could not save that note");
      }
    }
  });
}
async function addReport() {
  const text = (state.toolForm.report || "").trim();
  if (!text) { toast("Write a note"); return; }
  try {
    const row = await createSaved("report", { text });
    state.reports.push({ id: row.id, text });
    state.toolForm.report = "";
    toast("Report note saved");
  } catch (err) {
    toast(err.message || "Could not save that note");
  }
  render();
}
function openReportDay(id, date) {
  state.athleteId = id;
  state.weekStart = sundayOf(date);
  state.focusDay = date;
  state.view = "build";
  render();
}
const BILLING_EVERY = [["week", "Every week"], ["2weeks", "Every 2 weeks"], ["4weeks", "Every 4 weeks"], ["month", "Every month"]];
function billingMoney(cents, symbol) {
  const n = Math.abs(Math.round(Number(cents) || 0));
  const whole = String(Math.floor(n / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (Number(cents) < 0 ? "-" : "") + (symbol || "$") + whole + "." + String(n % 100).padStart(2, "0");
}
function billingDate(iso) {
  const d = new Date(String(iso || "").slice(0, 10) + "T12:00:00");
  if (Number.isNaN(d.getTime())) return String(iso || "");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
function billingHour(hour) {
  const h = Number(hour) || 0;
  return (h % 12 || 12) + (h < 12 ? " am" : " pm");
}
function applyBilling(data) {
  const b = state.billing;
  b.loaded = true;
  b.error = "";
  b.settings = data.settings || {};
  b.canEdit = !!data.can_edit_settings;
  b.emailReady = data.email_ready !== false;
  b.sendHour = data.send_hour == null ? 8 : data.send_hour;
  b.plans = data.plans || [];
  b.invoices = data.invoices || [];
}
async function loadBilling() {
  const b = state.billing;
  if (b.loading) return;
  b.loading = true;
  try {
    applyBilling(await api("GET", "/api/invoices"));
  } catch (err) {
    b.loaded = true;
    b.error = err.message || "Could not load invoices";
  }
  b.loading = false;
  if (state.view === "payments") renderQuiet();
}
function billingAthletes() {
  const rows = ATHLETES.filter((a) => a.serverId);
  const seen = {};
  rows.forEach((a) => { seen[a.name] = (seen[a.name] || 0) + 1; });
  return rows.map((a) => ({ id: a.serverId, label: seen[a.name] > 1 && a.email ? `${a.name} (${a.email})` : a.name }));
}
function billingLineText(row, symbol) {
  const first = (row.items || [])[0];
  if (!first) return "";
  const more = (row.items || []).length - 1;
  return `${first.description}${first.qty > 1 ? " × " + first.qty : ""}${more > 0 ? ` and ${more} more` : ""}`;
}
function invoiceStatusBadge(inv) {
  if (inv.status === "paid") return `<span class="ui-badge green">Paid${inv.paid_on ? " " + esc(billingDate(inv.paid_on)) : ""}</span>`;
  if (inv.status === "void") return `<span class="ui-badge">Void</span>`;
  if (inv.status === "unsent") return `<span class="ui-badge red" title="The email did not go out. Use Send again.">Not sent</span>`;
  if (inv.due_on && inv.due_on < todayIso()) return `<span class="ui-badge amber">Overdue</span>`;
  return `<span class="ui-badge blue">Sent</span>`;
}
function billingDetailsCard() {
  const b = state.billing;
  const st = b.settings || {};
  const lines = [st.name].concat(String(st.address || "").split("\n"), [st.phone, st.email]).filter((line) => line && String(line).trim());
  const terms = [
    `Amounts in ${st.currency || "$"}`,
    Number(st.tax_rate) ? `${st.tax_label || "Tax"} ${st.tax_rate}% added` : "No tax added",
    Number(st.due_days) ? `Due ${st.due_days} day${Number(st.due_days) === 1 ? "" : "s"} after sending` : "Due the day it is sent",
    `Numbered ${st.prefix || "INV"}-0001, ${st.prefix || "INV"}-0002…`,
    st.pay_url ? "Pay online link on" : "No Pay online link"
  ];
  const right = b.canEdit ? `<button class="btn btn-secondary btn-sm" type="button" onclick="editBillingDetails()">Edit</button>` : "";
  return `<section class="ui-card">${uiCardHead("Your invoice details", null, "Printed at the top of every invoice, with the gym logo if there is one.", right)}
    <div class="ui-card-body billing-details">
      <div>${lines.map((line, i) => i === 0 ? `<b>${esc(line)}</b>` : `<span>${esc(line)}</span>`).join("")}</div>
      <ul>${terms.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
    </div>
    ${b.canEdit ? "" : `<div class="ui-card-body"><p class="ui-hint">A gym admin sets these.</p></div>`}
  </section>`;
}
function editBillingDetails() {
  const st = state.billing.settings || {};
  openEdit({
    title: "Your invoice details",
    hint: "Printed on invoices sent from now on. Invoices already sent keep what they said.",
    fields: [
      { key: "name", label: "Business name", value: st.name || "", maxlength: 120 },
      { key: "address", label: "Address", value: st.address || "", multiline: true, placeholder: "Street\nCity, province, postal code" },
      { key: "phone", label: "Phone", value: st.phone || "", maxlength: 40 },
      { key: "email", label: "Business email", value: st.email || "", type: "email", hint: "Replies to an invoice go here." },
      { key: "currency", label: "Currency symbol", value: st.currency || "$", maxlength: 4, hint: "Such as $ or C$." },
      { key: "due_days", label: "Days until due", value: st.due_days == null ? 30 : st.due_days, type: "number", min: 0, max: 120 },
      { key: "tax_label", label: "Tax name", value: st.tax_label || "", maxlength: 20, placeholder: "e.g. HST" },
      { key: "tax_rate", label: "Tax rate (%)", value: Number(st.tax_rate) ? st.tax_rate : "", placeholder: "Leave blank for no tax" },
      { key: "prefix", label: "Invoice number starts with", value: st.prefix || "INV", maxlength: 12 },
      { key: "pay_url", label: "Pay online link", value: st.pay_url || "", type: "url", placeholder: "https://", hint: "Optional. A payment page of yours. Shown on the invoice as Pay online." }
    ],
    onSave: async (values) => {
      try {
        const due = String(values.due_days || "").trim();
        state.billing.settings = await api("PUT", "/api/invoices/settings", Object.assign({}, values, { due_days: due === "" ? 30 : Number(due) }));
        state.modal = null;
        toast("Invoice details saved");
        loadBilling();
      } catch (err) {
        toast(err.message || "Could not save those details");
      }
      render();
    }
  });
}
function invoiceFormFields(draft, opts) {
  const people = billingAthletes();
  const who = people.find((a) => a.id === draft.user_id) || people[0];
  const fields = [];
  if (opts.fixedAthlete) fields.push({ key: "athlete", label: "Athlete", value: draft.athlete_name || (who && who.label) || "", disabled: true });
  else fields.push({ key: "athlete", label: "Athlete", value: who ? who.label : "", options: people.map((a) => a.label) });
  const line = (draft.items || [])[0] || {};
  fields.push(
    { key: "description", label: "What it is for", value: line.description || "", maxlength: 200, placeholder: "e.g. Monthly training" },
    { key: "price", label: `Price (${(state.billing.settings || {}).currency || "$"})`, value: line.unit_cents ? (line.unit_cents / 100).toFixed(2) : "", placeholder: "e.g. 120" },
    { key: "qty", label: "Quantity", value: line.qty || 1, type: "number", min: 1, max: 999 }
  );
  if (opts.schedule) {
    const every = BILLING_EVERY.find((e) => e[0] === draft.every) || BILLING_EVERY[3];
    fields.push(
      { key: "every", label: "Repeats", value: every[1], options: BILLING_EVERY.map((e) => e[1]) },
      { key: "next_on", label: opts.fixedAthlete ? "Next invoice" : "First invoice", value: draft.next_on || todayIso(), type: "date", min: todayIso(), hint: `Sent that morning, from ${billingHour(state.billing.sendHour)}.` }
    );
  }
  fields.push(
    { key: "bill_name", label: "Bill to (name)", value: draft.bill_name || "", placeholder: "Leave blank for the athlete" },
    { key: "bill_email", label: "Bill to (email)", value: draft.bill_email || "", type: "email", placeholder: "Leave blank for the athlete's email", hint: "Fill these in when someone else pays, such as a parent." }
  );
  return fields;
}
function invoiceFormBody(values, opts) {
  const people = billingAthletes();
  const who = people.find((a) => a.label === values.athlete);
  if (!opts.fixedAthlete && !who) { toast("Pick an athlete"); return null; }
  if (!String(values.description || "").trim()) { toast("Say what the invoice is for"); return null; }
  if (!String(values.price || "").trim()) { toast("Enter a price"); return null; }
  const body = {
    items: [{ description: String(values.description).trim(), qty: Math.max(1, parseInt(values.qty, 10) || 1), price: String(values.price).trim() }],
    bill_name: String(values.bill_name || "").trim(),
    bill_email: String(values.bill_email || "").trim(),
    tz: deviceTimeZone()
  };
  if (!opts.fixedAthlete) body.user_id = who.id;
  if (opts.schedule) {
    if (!values.next_on) { toast("Pick the date of the invoice"); return null; }
    body.every = (BILLING_EVERY.find((e) => e[1] === values.every) || BILLING_EVERY[3])[0];
    body.next_on = values.next_on;
  }
  return body;
}
function billingNeedsAthletes() {
  if (billingAthletes().length) return false;
  toast("Add an athlete first, under Manage Users");
  return true;
}
function newInvoicePlan() {
  if (billingNeedsAthletes()) return;
  let busy = false;
  openEdit({
    title: "New invoice schedule",
    hint: "An invoice is made and emailed as a PDF on each date, without you doing anything. You can pause or remove it at any time.",
    saveLabel: "Start schedule",
    fields: invoiceFormFields({}, { schedule: true }),
    onSave: async (values) => {
      const body = invoiceFormBody(values, { schedule: true });
      if (!body || busy) return;
      busy = true;
      try {
        const plan = await api("POST", "/api/invoices/plans", body);
        state.billing.plans.push(plan);
        state.modal = null;
        toast(`Schedule started. First invoice ${billingDate(plan.next_on)}`);
        loadBilling();
      } catch (err) {
        toast(err.message || "Could not save that schedule");
      }
      busy = false;
      render();
    }
  });
}
function editInvoicePlan(id) {
  const plan = state.billing.plans.find((p) => p.id === id);
  if (!plan) return;
  let busy = false;
  openEdit({
    title: `Invoice schedule for ${plan.athlete_name || "athlete"}`,
    hint: "Changes apply from the next invoice. Invoices already sent stay as they are.",
    fields: invoiceFormFields(plan, { schedule: true, fixedAthlete: true }),
    onSave: async (values) => {
      const body = invoiceFormBody(values, { schedule: true, fixedAthlete: true });
      if (!body || busy) return;
      busy = true;
      try {
        Object.assign(plan, await api("PUT", "/api/invoices/plans/" + id, body));
        state.modal = null;
        toast("Schedule saved");
      } catch (err) {
        toast(err.message || "Could not save that schedule");
      }
      busy = false;
      render();
    }
  });
}
async function toggleInvoicePlan(id) {
  const plan = state.billing.plans.find((p) => p.id === id);
  if (!plan) return;
  try {
    Object.assign(plan, await api("PUT", "/api/invoices/plans/" + id, { active: !plan.active }));
    toast(plan.active ? "Schedule resumed" : "Schedule paused. Nothing is sent until you resume it");
  } catch (err) {
    toast(err.message || "Could not change that schedule");
  }
  render();
}
function removeInvoicePlan(id) {
  const plan = state.billing.plans.find((p) => p.id === id);
  if (!plan) return;
  state.modal = {
    type: "confirm", title: `Remove the invoice schedule for ${plan.athlete_name || "this athlete"}?`,
    body: "No more invoices are sent from it. The invoices it already sent stay on the list.",
    confirmLabel: "Remove schedule",
    onConfirm: async () => {
      state.modal = null;
      try {
        await api("DELETE", "/api/invoices/plans/" + id);
        state.billing.plans = state.billing.plans.filter((p) => p.id !== id);
        toast("Schedule removed");
      } catch (err) {
        toast(err.message || "Could not remove that schedule");
      }
      render();
    }
  };
  render();
}
function sendInvoiceNow() {
  if (billingNeedsAthletes()) return;
  let busy = false;
  openEdit({
    title: "Send an invoice now",
    hint: "The invoice is dated today and emailed as a PDF as soon as you press Send invoice.",
    saveLabel: "Send invoice",
    fields: invoiceFormFields({}, {}),
    onSave: async (values) => {
      const body = invoiceFormBody(values, {});
      if (!body || busy) return;
      busy = true;
      try {
        const done = await api("POST", "/api/invoices", body);
        state.billing.invoices.unshift(done.invoice);
        state.modal = null;
        toast(done.message || "Invoice saved");
      } catch (err) {
        toast(err.message || "Could not send that invoice");
      }
      busy = false;
      render();
    }
  });
}
// A PDF behind the sign-in: fetched with the session, then shown in a tab opened on the click itself
// (a tab opened after the wait would be blocked as a pop-up).
async function openBillingPdf(url, filename) {
  const tab = window.open("", "_blank");
  try {
    const res = await fetch(url, { headers: { Authorization: "Bearer " + ((state.auth && state.auth.token) || "") } });
    if (!res.ok) throw new Error("Could not open that invoice");
    const link = URL.createObjectURL(await res.blob());
    if (tab) {
      tab.location = link;
    } else {
      const a = document.createElement("a");
      a.href = link;
      a.download = filename || "invoice.pdf";
      a.click();
    }
  } catch (err) {
    if (tab) tab.close();
    toast(err.message || "Could not open that invoice");
  }
}
function openInvoicePdf(id) {
  const inv = state.billing.invoices.find((i) => i.id === id);
  openBillingPdf("/api/invoices/" + id + "/pdf", inv ? `Invoice-${inv.number}.pdf` : "invoice.pdf");
}
function previewInvoicePlan(id) {
  openBillingPdf("/api/invoices/plans/" + id + "/preview.pdf", "Invoice-preview.pdf");
}
async function markInvoice(id, status) {
  const inv = state.billing.invoices.find((i) => i.id === id);
  if (!inv) return;
  try {
    Object.assign(inv, await api("PUT", "/api/invoices/" + id, { status, tz: deviceTimeZone() }));
    toast(status === "paid" ? `Invoice ${inv.number} marked paid` : status === "void" ? `Invoice ${inv.number} is void` : `Invoice ${inv.number} is unpaid again`);
  } catch (err) {
    toast(err.message || "Could not change that invoice");
  }
  render();
}
function voidInvoice(id) {
  const inv = state.billing.invoices.find((i) => i.id === id);
  if (!inv) return;
  state.modal = {
    type: "confirm", title: `Void invoice ${inv.number}?`,
    body: "It stays on the list marked Void and cannot be sent or marked paid again. This does not email anyone.",
    confirmLabel: "Void invoice",
    onConfirm: () => { state.modal = null; markInvoice(id, "void"); }
  };
  render();
}
function resendInvoice(id) {
  const inv = state.billing.invoices.find((i) => i.id === id);
  if (!inv) return;
  state.modal = {
    type: "confirm", title: `Send invoice ${inv.number} again?`,
    body: inv.bill_email ? `It is emailed to ${inv.bill_email} now.` : "It is emailed to the athlete now, if they have an email address.",
    confirmLabel: "Send again",
    onConfirm: async () => {
      state.modal = null;
      render();
      try {
        const done = await api("POST", "/api/invoices/" + id + "/send");
        Object.assign(inv, done.invoice);
        toast(done.message);
      } catch (err) {
        toast(err.message || "Could not send that invoice");
      }
      render();
    }
  };
  render();
}
function billingSection() {
  const b = state.billing;
  if (!b.loaded) {
    if (!b.loading) loadBilling();
    return `<section class="ui-card"><div class="ui-card-body"><p class="ui-hint">Loading invoices…</p></div></section>`;
  }
  if (b.error) {
    return `<div class="ui-banner warn">${esc(b.error)} <button class="btn btn-ghost btn-sm" type="button" onclick="loadBilling()">Try again</button></div>`;
  }
  const symbol = (b.settings || {}).currency || "$";
  const planRows = b.plans.map((p) => `<tr class="${p.active ? "" : "is-paused"}">
      <td><span class="ui-person">${uiAvatar(p.athlete_name || "Athlete")}<span class="who"><b>${esc(p.athlete_name || "Athlete")}</b>${p.to_email ? `<small>${esc(p.bill_name ? p.to_name + " · " : "")}${esc(p.to_email)}</small>` : `<small class="billing-warn">No email address to send to</small>`}</span></span></td>
      <td>${esc(billingLineText(p, symbol))}</td>
      <td class="num strong">${esc(billingMoney(p.total_cents, symbol))}</td>
      <td>${esc(p.every_label || "")}</td>
      <td>${p.active ? esc(billingDate(p.next_on)) : `<span class="ui-badge amber">Paused</span>`}</td>
      <td class="row-actions"><button class="btn btn-ghost btn-sm" type="button" title="See the invoice that will be sent" onclick="previewInvoicePlan(${p.id})">Preview</button><button class="btn btn-ghost btn-sm" type="button" onclick="editInvoicePlan(${p.id})">Edit</button><button class="btn btn-ghost btn-sm" type="button" onclick="toggleInvoicePlan(${p.id})">${p.active ? "Pause" : "Resume"}</button><button class="btn btn-ghost btn-sm btn-danger" type="button" onclick="removeInvoicePlan(${p.id})">Remove</button></td>
    </tr>`).join("");
  const invoiceRows = b.invoices.map((inv) => {
    const open = inv.status === "sent" || inv.status === "unsent";
    return `<tr class="${inv.status === "void" ? "is-paused" : ""}">
      <td class="strong">${esc(inv.number)}</td>
      <td><b>${esc(inv.bill_name || "Athlete")}</b>${inv.bill_email ? `<br><small class="muted">${esc(inv.bill_email)}</small>` : ""}</td>
      <td>${esc(billingDate(inv.issued_on))}</td>
      <td>${esc(billingDate(inv.due_on))}</td>
      <td class="num strong">${esc(billingMoney(inv.total_cents, inv.currency))}</td>
      <td>${invoiceStatusBadge(inv)}</td>
      <td class="row-actions"><button class="btn btn-ghost btn-sm" type="button" onclick="openInvoicePdf(${inv.id})">PDF</button>${open ? `<button class="btn btn-ghost btn-sm" type="button" onclick="markInvoice(${inv.id}, 'paid')">Mark paid</button>` : ""}${inv.status === "paid" ? `<button class="btn btn-ghost btn-sm" type="button" onclick="markInvoice(${inv.id}, 'unpaid')">Mark unpaid</button>` : ""}${inv.status !== "void" ? `<button class="btn btn-ghost btn-sm" type="button" onclick="resendInvoice(${inv.id})">Send again</button><button class="btn btn-ghost btn-sm btn-danger" type="button" onclick="voidInvoice(${inv.id})">Void</button>` : ""}</td>
    </tr>`;
  }).join("");
  return `
    ${b.emailReady ? "" : `<div class="ui-banner warn">Email is not set up on this site, so invoices are saved here but not sent.</div>`}
    ${billingDetailsCard()}
    <section class="ui-card">${uiCardHead("Invoice schedules", b.plans.length, `Each one makes an invoice and emails it as a PDF on its date, from ${billingHour(b.sendHour)} that morning.`, `<button class="btn btn-primary btn-sm" type="button" onclick="newInvoicePlan()">New schedule</button>`)}
      <div class="ui-table-wrap"><table class="ui-table"><thead><tr><th>Athlete</th><th>For</th><th class="num">Amount</th><th>Repeats</th><th>Next invoice</th><th></th></tr></thead>
      <tbody>${planRows || `<tr><td colspan="6">${uiEmpty("No schedules yet", "Start one to send an athlete the same invoice every week or month.")}</td></tr>`}</tbody></table></div>
    </section>
    <section class="ui-card">${uiCardHead("Invoices sent", b.invoices.length, "Every invoice from a schedule, and any you sent yourself.", `<button class="btn btn-secondary btn-sm" type="button" onclick="sendInvoiceNow()">Send an invoice now</button>`)}
      <div class="ui-table-wrap"><table class="ui-table"><thead><tr><th>Number</th><th>Billed to</th><th>Sent</th><th>Due</th><th class="num">Amount</th><th>Status</th><th></th></tr></thead>
      <tbody>${invoiceRows || `<tr><td colspan="7">${uiEmpty("No invoices yet", "They appear here as they are sent.")}</td></tr>`}</tbody></table></div>
    </section>`;
}
function paymentsView() {
  const body = state.invoices.map((inv, i) => `<tr>
      <td><span class="ui-person">${uiAvatar(inv.who || "Athlete")}<span class="who"><b>${esc(inv.who || "Athlete")}</b></span></span></td>
      <td class="num strong">${esc(inv.amount || "")}</td>
      <td class="muted">${esc(inv.note || "")}</td>
      <td class="row-actions"><button class="btn btn-ghost btn-sm" type="button" onclick="editInvoice(${i})">Edit</button><button class="btn btn-ghost btn-sm btn-danger" type="button" onclick="removeSaved('invoices', ${i})">Remove</button></td>
    </tr>`).join("");
  return uiPage(`
    ${uiHead("Coach tools", "Payments", "Invoices emailed to athletes as a PDF, on a schedule or one at a time.", "")}
    ${billingSection()}
    <section class="ui-card">${uiCardHead("Your own payment notes", state.invoices.length, "Amounts you write down for your own records. Nothing here is sent to anyone.")}
      <form class="ui-card-body ui-form-row" onsubmit="addInvoice(); return false;">
      ${uiField("Athlete", `<select class="select" onchange="state.toolForm.payWho=this.value">${ATHLETES.map((a) => `<option ${state.toolForm.payWho === a.name ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>`)}
      ${uiField("Amount", `<input class="input" inputmode="decimal" placeholder="e.g. 120" data-focus="pay-amount" value="${esc(state.toolForm.payAmount || "")}" oninput="state.toolForm.payAmount=this.value">`)}
      ${uiField("Note", `<input class="input" placeholder="e.g. October training" data-focus="pay-note" value="${esc(state.toolForm.payNote || "")}" oninput="state.toolForm.payNote=this.value">`)}
      <button class="btn btn-secondary" type="submit">Add note</button>
    </form>
      <div class="ui-table-wrap"><table class="ui-table"><thead><tr><th>Athlete</th><th class="num">Amount</th><th>Note</th><th></th></tr></thead>
      <tbody>${body || `<tr><td colspan="4">${uiEmpty("No notes yet", "Add one above.")}</td></tr>`}</tbody></table></div>
    </section>`, "payments");
}
function editInvoice(index) {
  const inv = state.invoices[index];
  if (!inv) return;
  openEdit({
    title: "Edit payment note",
    fields: [
      { key: "who", label: "Athlete", value: inv.who || "" },
      { key: "amount", label: "Amount", value: inv.amount || "" },
      { key: "note", label: "Note", value: inv.note || "" }
    ],
    onSave: async (values) => {
      const amount = (values.amount || "").trim();
      if (!amount) { toast("Enter an amount"); return; }
      const next = { who: (values.who || "").trim(), amount, note: (values.note || "").trim() };
      try {
        if (inv.id) await updateSaved(inv.id, next);
        inv.who = next.who;
        inv.amount = next.amount;
        inv.note = next.note;
        state.modal = null;
        toast("Note saved");
      } catch (err) {
        toast(err.message || "Could not save that note");
      }
    }
  });
}
async function addInvoice() {
  const amount = (state.toolForm.payAmount || "").trim();
  if (!amount) { toast("Enter an amount"); return; }
  const body = { who: state.toolForm.payWho || athlete().name, amount, note: state.toolForm.payNote || "" };
  try {
    const row = await createSaved("invoice", body);
    state.invoices.push({ id: row.id, who: body.who, amount: body.amount, note: body.note });
    state.toolForm.payAmount = "";
    state.toolForm.payNote = "";
    toast("Note saved");
  } catch (err) {
    toast(err.message || "Could not save that note");
  }
  render();
}

function mapEditFields(rows) {
  return (rows || []).map((f) => ({
    key: f.key,
    label: f.label,
    value: f.value == null ? "" : String(f.value),
    multiline: !!f.multiline,
    tall: !!f.tall,
    maxlength: f.maxlength || 0,
    type: f.type || "text",
    options: f.options || null,
    button: f.button || "",
    checkbox: f.checkbox || "",
    hint: f.hint || "",
    placeholder: f.placeholder || "",
    min: f.min,
    max: f.max,
    disabled: !!f.disabled,
    layer: f.layer || "",
    resettable: !!f.resettable
  }));
}
function openEdit(opts) {
  state.modal = {
    type: "edit",
    title: opts.title,
    hint: opts.hint || "",
    date: opts.date,
    id: opts.id,
    fields: mapEditFields(opts.fields),
    onSave: opts.onSave,
    liveCategory: !!opts.liveCategory,
    saveLabel: opts.saveLabel || "",
    parent: opts.parent || null
  };
  if (opts.focus) state.pendingFocus = "edit-" + opts.focus;
  render();
  if (opts.focus) {
    // The caret lands after whatever is already written.
    const el = document.querySelector('[data-focus="edit-' + opts.focus + '"]');
    if (el && el.setSelectionRange) {
      try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) { /* ignore */ }
    }
  }
}
function setEditField(key, value) {
  const m = state.modal;
  if (!m || m.type !== "edit" || !m.fields) return;
  const field = m.fields.find((f) => f.key === key);
  if (field && !field.button) field.value = value;
  if (m.resetKeys && field && !field.button) {
    const keys = layerSourceKey(key) === "intensity_kind" ? ["intensity_kind", "intensity_value"] : [key];
    m.resetKeys = m.resetKeys.filter((k) => keys.indexOf(k) < 0);
  }
  const rebuild = m.liveCategory && (key === "category" || key === "add_intensity" || key === "remove_intensity" || key === "intensity_kind");
  if (!rebuild) return;
  m.draft = Object.assign({}, m.draft || {});
  m.fields.forEach((row) => { if (!row.button) m.draft[row.key] = row.value; });
  if (key === "add_intensity") {
    m.draft.intensity_kind = intensityKindCode(m.draft.intensity_kind) || "rpe";
    if (m.draft.intensity_value == null) m.draft.intensity_value = "";
  }
  if (key === "remove_intensity") {
    m.draft.intensity_kind = "";
    m.draft.intensity_value = "";
  }
  if (key === "intensity_kind") m.draft.intensity_kind = value;
  if (key === "category") m.draft.category = value;
  m.fields = mapEditFields(exerciseFields(m.draft));
  annotateLayerFields(m);
  render();
}
function closeEdit() {
  const m = state.modal;
  // An edit opened from another modal, such as a new exercise from the chain editor, goes back to it.
  state.modal = (m && m.parent) || null;
  render();
}
async function saveEdit() {
  const m = state.modal;
  if (!m || m.type !== "edit" || typeof m.onSave !== "function") return;
  document.querySelectorAll(".edit-modal [data-edit-key]").forEach((el) => {
    const field = m.fields.find((f) => f.key === el.dataset.editKey);
    if (field) field.value = el.type === "checkbox" ? (el.checked ? "1" : "") : el.value;
  });
  const values = {};
  m.fields.forEach((f) => { values[f.key] = f.value; });
  await m.onSave(values);
}
const EDIT_FULL_WIDTH = ["name", "video_url"];
function layerTagHtml(f) {
  if (!f.layer) return "";
  const tag = `<span class="layer-tag ${esc(f.layer)}">${esc(LAYER_TAGS[f.layer] || f.layer)}</span>`;
  const reset = f.resettable ? `<button type="button" class="layer-reset" onclick="event.preventDefault();event.stopPropagation();resetEditField('${esc(f.key)}')">Reset</button>` : "";
  return " " + tag + reset;
}
function layerBarHtml(m) {
  if (!m.scopes || m.scopes.length < 2) return "";
  const pills = m.scopes.map((scope) => `<button type="button" class="pill ${m.scope === scope ? "on" : ""}" onclick="switchEditScope('${esc(scope)}')">${esc(LAYER_NAMES[scope] || scope)}</button>`).join("");
  const n = m.layers && m.layers.coaches_with_own_values;
  const apply = m.scope === "gym" && n
    ? `<button type="button" class="pill layer-apply" onclick="applyGymDefaultsToCoaches()">Apply to all coaches (${n} ${n === 1 ? "has" : "have"} their own values)</button>`
    : "";
  return `<div class="layer-bar"><div class="row">${pills}</div>${apply}</div>`;
}
function editModalHtml(m) {
  const hint = m.hint ? `<div class="sub">${esc(m.hint)}</div>` : "";
  const grid = (m.fields || []).length > 4;
  const fields = (m.fields || []).map((f) => {
    const span = !grid || f.multiline || f.checkbox || f.button || EDIT_FULL_WIDTH.indexOf(f.key) >= 0 ? " span" : "";
    const max = f.maxlength ? ` maxlength="${f.maxlength}"` : "";
    const key = esc(f.key);
    const off = f.disabled ? " disabled" : "";
    let control;
    if (f.button) {
      control = `<button type="button" class="pill" onclick="setEditField('${key}', '1')">${esc(f.button)}</button>`;
    } else if (f.checkbox) {
      return `<div class="edit-field${span}"><span class="edit-label">${esc(f.label)}${layerTagHtml(f)}</span><label class="chk edit-check"><input type="checkbox" data-edit-key="${key}" ${f.value ? "checked" : ""} onchange="setEditField('${key}', this.checked ? '1' : '')"> ${esc(f.checkbox)}</label>${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ""}</div>`;
    } else if (f.options) {
      const options = f.options.slice();
      if (f.value && options.indexOf(f.value) < 0) options.unshift(f.value);
      control = `<select class="field" data-edit-key="${key}" data-focus="edit-${key}"${off} onchange="setEditField('${key}', this.value)">${options.map((opt) => `<option value="${esc(opt)}" ${opt === f.value ? "selected" : ""}>${esc(opt)}</option>`).join("")}</select>`;
    } else if (f.multiline) {
      control = `<textarea data-edit-key="${key}" data-focus="edit-${key}"${max}${f.tall ? ' style="min-height:220px"' : ""} oninput="setEditField('${key}', this.value)">${esc(f.value)}</textarea>`;
    } else {
      const bounds = f.min != null ? ` min="${esc(f.min)}"` : "";
      const maxBound = f.max != null ? ` max="${esc(f.max)}"` : "";
      const placeholder = f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : "";
      control = `<input class="field" type="${esc(f.type || "text")}" data-edit-key="${key}" data-focus="edit-${key}" value="${esc(f.value)}"${max}${bounds}${maxBound}${placeholder}${off}${(m.fields || []).length === 1 ? ` onkeydown="if(event.key==='Enter'){event.preventDefault();saveEdit()}"` : ""} oninput="setEditField('${key}', this.value)">`;
    }
    return `<label class="edit-field${span}"><span>${esc(f.label)}${layerTagHtml(f)}</span>${control}${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ""}</label>`;
  }).join("");
  return `<div class="modal-back" onclick="if(event.target===this) closeEdit()"><div class="modal edit-modal${grid ? " wide" : ""}" onclick="event.stopPropagation()"><h3>${esc(m.title)}</h3>${layerBarHtml(m)}${hint}<div class="modal-body edit-fields${grid ? " grid" : ""}">${fields}</div><div class="modal-foot"><button class="full" type="button" onclick="closeEdit()">Cancel</button><button class="full save" type="button" onclick="saveEdit()">${esc(m.saveLabel || "Save")}</button></div></div></div>`;
}
function chainMemberDraft(member) {
  const exercise = (member && member.exercise) || {};
  return {
    exercise_id: member.exercise_id,
    name: member.name || exercise.name || "Exercise",
    sets: member.sets == null || member.sets === "" ? "" : String(member.sets),
    reps: member.reps || "",
    time: member.time || "",
    distance: member.distance || "",
    notes: member.notes || "",
    per_side: !!member.per_side
  };
}
function chainMemberPayload(mem) {
  const sets = chainText(mem && mem.sets);
  const parsed = parseInt(sets, 10);
  return {
    exercise_id: mem.exercise_id,
    name: mem.name,
    sets: sets === "" || isNaN(parsed) ? null : parsed,
    reps: chainText(mem && mem.reps),
    time: chainText(mem && mem.time).replace(/s$/i, ""),
    distance: chainText(mem && mem.distance),
    notes: mem && mem.notes != null ? String(mem.notes) : "",
    per_side: !!(mem && mem.per_side)
  };
}
function toggleChainMemberSide(index) {
  const m = state.modal;
  if (!m || !m.members || !m.members[index]) return;
  m.members[index].per_side = !m.members[index].per_side;
  render();
}
// A rest in a saved chain is the library's "Rest Time" with its seconds. Up and Down place it.
async function addChainBuilderRest() {
  const m = state.modal;
  if (!m || m.type !== "chain") return;
  try {
    const ex = await ensureExercise(REST_NAME, "Strength");
    if (state.modal !== m) return;
    m.members.push(chainMemberDraft({ exercise_id: ex.id, name: REST_NAME, time: "60" }));
    state.pendingFocus = "chain-rest-" + (m.members.length - 1);
    render();
  } catch (err) {
    toast(err.message || "Could not add a rest");
  }
}
function setChainMemberField(index, key, value) {
  const m = state.modal;
  if (!m || !m.members || !m.members[index]) return;
  m.members[index][key] = value;
}
function chainEditorHtml(m) {
  const kinds = ["Warm up", "Circuit", "Cooldown"];
  const q = String(m.pickQ || "").trim();
  const matches = filterExercisesByQuery((state.serverExercises || []).filter((row) => !row.hidden), q).rows;
  const options = matches.slice(0, 6);
  const members = (m.members || []).map((mem, index) => isRestName(mem.name) ? `<div class="chain-member chain-member-rest">
      <span>${index + 1}. Rest</span>
      <button type="button" onclick="moveChainMember(${index}, -1)">Up</button>
      <button type="button" onclick="moveChainMember(${index}, 1)">Down</button>
      <button type="button" onclick="removeChainMember(${index})">Remove</button>
      <label class="chain-field">Seconds <input aria-label="Rest seconds" data-focus="chain-rest-${index}" inputmode="numeric" value="${esc(mem.time || "")}" oninput="setChainMemberField(${index}, 'time', this.value)"></label>
    </div>` : `<div class="chain-member">
      <span>${index + 1}. ${esc(mem.name)}</span>
      <button type="button" onclick="moveChainMember(${index}, -1)">Up</button>
      <button type="button" onclick="moveChainMember(${index}, 1)">Down</button>
      <button type="button" onclick="removeChainMember(${index})">Remove</button>
      <label class="chain-field">Sets <input aria-label="Sets for ${esc(mem.name)}" value="${esc(mem.sets || "")}" oninput="setChainMemberField(${index}, 'sets', this.value)"></label>
      <label class="chain-field">${mem.per_side ? "Reps/side" : "Reps"} <input aria-label="Reps for ${esc(mem.name)}" value="${esc(mem.reps || "")}" oninput="setChainMemberField(${index}, 'reps', effortFill(event, this, 'reps'))"></label>
      <button type="button" class="side-toggle${mem.per_side ? " on" : ""}" aria-pressed="${mem.per_side ? "true" : "false"}" title="Reps are done on each side" onclick="toggleChainMemberSide(${index})">${mem.per_side ? "✓ " : ""}/side</button>
      <label class="chain-field">Time (s) <input aria-label="Time in seconds for ${esc(mem.name)}" value="${esc(mem.time || "")}" oninput="setChainMemberField(${index}, 'time', effortFill(event, this, 'time'))"></label>
      <label class="chain-field">Distance (${esc(distanceAbbr(displayDistanceUnit()))}) <input aria-label="Distance for ${esc(mem.name)}" value="${esc(mem.distance || "")}" oninput="setChainMemberField(${index}, 'distance', effortFill(event, this, 'distance'))"></label>
      <label class="chain-field chain-notes">Notes <input aria-label="Notes for ${esc(mem.name)}" value="${esc(mem.notes || "")}" oninput="setChainMemberField(${index}, 'notes', this.value)"></label>
    </div>`).join("");
  const rows = options.map((row) => `<button type="button" class="opt" onclick="addChainMember(${row.id})"><span class="opt-name">${esc(row.name)}</span>${videoMark(row.video_url)}<span class="tag">${esc(categoryLabel(row.category))}</span></button>`).join("");
  const more = matches.length > options.length ? `<div class="hint">${matches.length - options.length} more. Keep typing to narrow it down.</div>` : "";
  return `<div class="modal-back" onclick="if(event.target===this){state.modal=null;render()}"><div class="modal edit-modal chain-modal" onclick="event.stopPropagation()">
    <h3>${m.chainId ? "Edit chain" : "New chain"}</h3>${chainLockHint(m)}
    <div class="sub">A chain groups library exercises. It has its own name and no video. Saving an existing chain asks which days change.</div>
    <div class="hint">Fill in reps, time, or distance for an exercise and it tracks exactly the ones you fill. Leave all three blank to use the exercise's own defaults.</div>
    <label class="edit-field"><span>Name</span><input class="field" data-focus="chain-name" value="${esc(m.name || "")}" oninput="state.modal.name=this.value"></label>
    <label class="edit-field"><span>Kind</span><select class="field" onchange="state.modal.kind=this.value">${kinds.map((kind) => `<option ${m.kind === kind ? "selected" : ""}>${esc(kind)}</option>`).join("")}</select></label>
    <div class="chain-members">${members || `<p class="hint">No exercises in this chain yet. The same exercise can be added twice.</p>`}</div>
    <button type="button" class="pill chain-add-rest" onclick="addChainBuilderRest()">+ Add rest</button>
    <div class="chain-pick">
      <label class="edit-field"><span>Add an exercise</span><input class="field" type="text" autocomplete="off" data-focus="chain-pick" placeholder="Search the exercise library" aria-label="Search exercises to add to the chain" value="${esc(m.pickQ || "")}" oninput="state.modal.pickQ=this.value;render()"></label>
      <div class="chain-pick-results">
        ${rows || `<div class="hint">No exercise matches that.</div>`}
        ${more}
        <button type="button" class="opt create-row" onclick="createExerciseForChain()">+ Create new exercise${q ? ` “${esc(String(m.pickQ).trim())}”` : ""}</button>
      </div>
    </div>
    <button class="full save" type="button" onclick="chainEditorCommit()">${!m.chainId ? "Save chain" : chainCopyOnly(m) ? "Save as my copy" : "Continue"}</button>
    <button class="full" type="button" onclick="state.modal=null;render()">Cancel</button>
  </div></div>`;
}
function chainScopeHtml(m) {
  const library = m.source === "library";
  const all = [
    ["one", "Only this one", library ? "Changes the chain template only." : "Changes this day only."],
    ["future", "Future workouts", library
      ? "Changes the template, and days dated today or later in Eastern Time. Past days stay as they are."
      : "Changes days dated today or later in Eastern Time. Past days stay as they are. The template stays as it is."],
    ["everywhere", "Change everywhere", "Changes the chain template and every day that uses it, including past days."]
  ];
  // A coach who did not make the chain changes it on this day only.
  const choices = chainEditable(m.draft.chainId) ? all : all.filter((choice) => !library && choice[0] === "one");
  return `<div class="modal-back" onclick="if(event.target===this){state.modal=null;render()}"><div class="modal" onclick="event.stopPropagation()">
    <h3>Update this chain</h3>
    <div class="sub">${esc(m.draft.name)} · ${esc(m.draft.kind)}</div>
    ${choices.map((choice) => `<button class="full scope-choice" type="button" onclick="applyChainScope('${choice[0]}')"><strong>${esc(choice[1])}</strong><span class="sub">${esc(choice[2])}</span></button>`).join("")}
    <button class="full" type="button" onclick="state.modal=null;render()">Cancel</button>
  </div></div>`;
}
// ---- Printed handouts ------------------------------------------------------------------
// A patient's program on paper: the days, then how to do each exercise, with a picture and a
// code to scan for the video. The gym's own descriptions are what print. An AI draft waits
// for a coach to read and save it. The app owner turns the whole thing on per gym.
function handoutsOn() {
  return !!(state.gymContext && state.gymContext.handouts_enabled) && state.role !== "athlete";
}
function describable(e) {
  const category = canonicalCategory((e && e.category) || "Strength");
  return !!e && !e.hidden && category !== "Notes" && category !== "Questionnaire";
}
// The gym's descriptions, by exercise id. Read once, then kept in step with each save.
async function loadDescriptions(force) {
  if (loadDescriptions.pending) {
    await loadDescriptions.pending;
    if (!force) return state.descriptions;
  }
  if (state.descriptions && !force) return state.descriptions;
  loadDescriptions.pending = (async () => {
    const got = await api("GET", "/api/handouts/descriptions");
    const rows = {};
    (got.rows || []).forEach((row) => { rows[row.exercise_id] = row; });
    state.descriptions = { rows, aiReady: !!got.ai_ready, used: got.drafts_used || 0, cap: got.drafts_cap || 0 };
    return state.descriptions;
  })().finally(() => { loadDescriptions.pending = null; });
  return loadDescriptions.pending;
}
function descriptionFor(exerciseId) {
  return (state.descriptions && state.descriptions.rows[exerciseId]) || { exercise_id: exerciseId, text: "", draft: "", image_url: "", image_mid_url: "", image_end_url: "" };
}
// A description's pictures: the start, middle and end of the movement, each a link the coach pasted.
const PICTURE_SLOTS = [["image_url", "image", "Start"], ["image_mid_url", "imageMid", "Middle"], ["image_end_url", "imageEnd", "End"]];
// The address a picture loads from. A Google Drive or Dropbox share link opens a page, not the
// picture, so it is turned into the address of the picture itself.
function pictureSrc(link) {
  const url = String(link || "").trim();
  if (!/^https:\/\//i.test(url)) return "";
  const drive = url.match(/^https:\/\/(?:drive|docs)\.google\.com\/(?:file\/d\/|open\?(?:.*&)?id=|uc\?(?:.*&)?id=|thumbnail\?(?:.*&)?id=)([\w-]{10,})/i);
  if (drive) return "https://drive.google.com/thumbnail?id=" + drive[1] + "&sz=w1000";
  if (/^https:\/\/(?:www\.)?dropbox\.com\//i.test(url)) {
    return /[?&]dl=0/.test(url) ? url.replace(/([?&])dl=0/, "$1raw=1") : url + (url.indexOf("?") < 0 ? "?" : "&") + "raw=1";
  }
  return url;
}
// A small look at what a pasted link loads, so a link that is not a picture shows up at once.
function pictureTryHtml(link) {
  const src = pictureSrc(link);
  if (!src) return String(link || "").trim() ? `<small class="bad">A picture link starts with https://</small>` : "";
  return `<img src="${esc(src)}" alt="" referrerpolicy="no-referrer" onerror="this.parentNode.classList.add('bad')"><small>This link did not load as a picture. Check that anyone with the link can view it.</small>`;
}
function tryPicture(input) {
  const holder = input && input.parentNode && input.parentNode.querySelector(".ho-pic-try");
  if (!holder) return;
  holder.classList.remove("bad");
  holder.innerHTML = pictureTryHtml(input.value);
}
// The pictures that print for a description, in order, each with what it shows.
function descriptionPictures(row) {
  return PICTURE_SLOTS
    .map(([field, , label]) => ({ src: pictureSrc(row && row[field]), label }))
    .filter((pic) => pic.src);
}
function keepDescription(row) {
  if (!state.descriptions || !row) return;
  state.descriptions.rows[row.exercise_id] = {
    exercise_id: row.exercise_id, text: row.text || "", draft: row.draft || "",
    image_url: row.image_url || "", image_mid_url: row.image_mid_url || "", image_end_url: row.image_end_url || ""
  };
  if (row.drafts_cap != null) {
    state.descriptions.used = row.drafts_used || 0;
    state.descriptions.cap = row.drafts_cap || 0;
  }
}
function descriptionStatus(exerciseId) {
  const row = descriptionFor(exerciseId);
  if (row.draft) return "draft";
  return row.text ? "done" : "none";
}
const DESCRIPTION_STATUS = { done: ["Approved", "green"], draft: ["Draft to review", "amber"], none: ["No description", ""] };
async function openDescriptions(exerciseId) {
  if (!handoutsOn()) return;
  state.modal = { type: "descriptions", loading: true, q: "", show: "all", open: null, text: "", image: "", imageMid: "", imageEnd: "", busy: "", bulk: null };
  render();
  try {
    await loadDescriptions(true);
  } catch (err) {
    state.modal = null;
    toast(err.message || "Could not load the descriptions");
    render();
    return;
  }
  if (!state.modal || state.modal.type !== "descriptions") return;
  state.modal.loading = false;
  if (exerciseId) openDescriptionRow(exerciseId);
  else render();
}
function openDescriptionRow(exerciseId) {
  const m = state.modal;
  if (!m || m.type !== "descriptions" || m.bulk) return;
  if (m.open === exerciseId) { m.open = null; render(); return; }
  const row = descriptionFor(exerciseId);
  m.open = exerciseId;
  // With nothing approved yet, the draft is what the coach starts from.
  m.text = row.text || row.draft || "";
  m.fromDraft = !row.text && !!row.draft;
  PICTURE_SLOTS.forEach(([field, key]) => { m[key] = row[field] || ""; });
  state.pendingFocus = "desc-text";
  render();
}
function useDescriptionDraft() {
  const m = state.modal;
  if (!m || m.type !== "descriptions" || !m.open) return;
  m.text = descriptionFor(m.open).draft || m.text;
  m.fromDraft = true;
  state.pendingFocus = "desc-text";
  render();
}
async function saveDescriptionRow() {
  const m = state.modal;
  if (!m || m.type !== "descriptions" || !m.open || m.busy) return;
  const id = m.open;
  m.busy = "save";
  render();
  try {
    keepDescription(await api("PUT", "/api/handouts/descriptions/" + id, Object.assign({ text: m.text || "" }, ...PICTURE_SLOTS.map(([field, key]) => ({ [field]: (m[key] || "").trim() })))));
    m.open = null;
    toast((m.text || "").trim() ? "Description approved. It will print on handouts." : "Description removed");
  } catch (err) {
    toast(err.message || "Could not save that description");
  }
  m.busy = "";
  render();
}
async function discardDescriptionDraft() {
  const m = state.modal;
  if (!m || m.type !== "descriptions" || !m.open || m.busy) return;
  const id = m.open;
  try {
    keepDescription(await api("PUT", "/api/handouts/descriptions/" + id, { discard_draft: true }));
    const row = descriptionFor(id);
    m.text = row.text || "";
    m.fromDraft = false;
    toast("Draft thrown away");
  } catch (err) {
    toast(err.message || "Could not throw that draft away");
  }
  render();
}
async function draftDescriptionRow() {
  const m = state.modal;
  if (!m || m.type !== "descriptions" || !m.open || m.busy) return;
  const id = m.open;
  m.busy = "draft";
  render();
  try {
    const row = await api("POST", "/api/handouts/descriptions/" + id + "/draft");
    keepDescription(row);
    if (state.modal === m && m.open === id) {
      // Never over what the coach has typed or approved: the draft sits beside it until they take it.
      if (!(m.text || "").trim()) { m.text = row.draft || ""; m.fromDraft = true; }
    }
  } catch (err) {
    toast(err.message || "Could not draft that description");
  }
  m.busy = "";
  render();
}
function descriptionsMissing() {
  return (state.serverExercises || []).filter((e) => describable(e) && descriptionStatus(e.id) === "none");
}
function askDraftAllDescriptions() {
  const m = state.modal;
  const d = state.descriptions;
  if (!m || m.type !== "descriptions" || !d || m.bulk) return;
  const missing = descriptionsMissing();
  const left = Math.max(0, d.cap - d.used);
  if (!missing.length) { toast("Every exercise has a description or a draft"); return; }
  if (!left) { toast(`This gym has used today's ${d.cap} AI drafts. More are available tomorrow.`); return; }
  const count = Math.min(missing.length, left);
  state.modal = {
    type: "confirm", parent: m,
    title: `Draft ${count} description${count === 1 ? "" : "s"} with AI?`,
    body: `Each exercise's name, category and your cues are sent to the AI service. Nothing about your athletes is. Drafts do not print until you read and approve them.${missing.length > left ? ` ${missing.length} exercises have none, and this gym has ${left} of today's ${d.cap} drafts left, so the rest wait until tomorrow.` : ""}`,
    confirmLabel: "Draft them",
    onConfirm: () => { state.modal = m; draftAllDescriptions(missing.slice(0, count)); }
  };
  render();
}
async function draftAllDescriptions(list) {
  const m = state.modal;
  if (!m || m.type !== "descriptions") return;
  m.open = null;
  m.bulk = { done: 0, total: list.length, drafted: 0, unsure: 0, stop: false, error: "" };
  render();
  for (const e of list) {
    if (m.bulk.stop || state.modal !== m) break;
    try {
      keepDescription(await api("POST", "/api/handouts/descriptions/" + e.id + "/draft"));
      m.bulk.drafted += 1;
    } catch (err) {
      // One the AI could not place is skipped. Anything else (the cap, the service being down) ends the run.
      if (err && err.status === 422) m.bulk.unsure += 1;
      else { m.bulk.error = (err && err.message) || "The AI service stopped answering."; m.bulk.stop = true; }
    }
    m.bulk.done += 1;
    if (state.modal === m) render();
  }
  const b = m.bulk;
  m.bulk = null;
  m.show = b.drafted ? "draft" : m.show;
  toast(`${b.drafted} drafted${b.unsure ? `, ${b.unsure} the AI could not place` : ""}.${b.error ? " Stopped: " + b.error : ""}`);
  if (state.modal === m) render();
}
// A new exercise gets a draft straight away, quietly: saving it never waits on this or fails with it.
function autoDraftDescription(exercise) {
  if (!handoutsOn() || !(state.gymContext && state.gymContext.ai_drafts_ready) || !describable(exercise)) return;
  api("POST", "/api/handouts/descriptions/" + exercise.id + "/draft")
    .then((row) => { keepDescription(row); })
    .catch(() => { /* the coach can ask again from the descriptions list */ });
}
function descriptionsHtml(m) {
  const close = `<button class="full" type="button" onclick="state.modal=null;render()">Done</button>`;
  if (m.loading || !state.descriptions) {
    return `<div class="modal-back"><div class="modal ns-modal ho-modal"><h3>Handout descriptions</h3><div class="modal-body"><p class="hx-empty">Loading…</p></div></div></div>`;
  }
  const d = state.descriptions;
  const all = (state.serverExercises || []).filter(describable);
  const counts = { all: all.length, none: 0, draft: 0, done: 0 };
  all.forEach((e) => { counts[descriptionStatus(e.id)] += 1; });
  const named = all.filter((e) => m.show === "all" || descriptionStatus(e.id) === m.show);
  const found = filterExercisesByQuery(named, m.q || "");
  const shown = found.rows;
  const pill = (key, label) => `<button type="button" class="pill ${m.show === key ? "on" : ""}" aria-pressed="${m.show === key}" onclick="state.modal.show='${key}';state.modal.open=null;render()">${label} ${counts[key]}</button>`;
  const left = Math.max(0, d.cap - d.used);
  const rows = shown.slice(0, 200).map((e) => {
    const status = descriptionStatus(e.id);
    const row = descriptionFor(e.id);
    const open = m.open === e.id;
    const [word, tone] = DESCRIPTION_STATUS[status];
    const thumb = (descriptionPictures(row)[0] || {}).src || videoThumb(e.video_url);
    const editor = open ? `<div class="ho-edit">
        ${row.draft && row.text ? `<div class="ho-draft"><b>AI draft</b><p>${esc(row.draft)}</p><div class="ns-row"><button type="button" class="auth-link" onclick="useDescriptionDraft()">Use this draft</button><button type="button" class="auth-link" onclick="discardDescriptionDraft()">Throw it away</button></div></div>` : ""}
        ${m.fromDraft ? `<div class="ns-banner">This is an AI draft. Read it against how you teach the exercise, change what is wrong, then approve it.${row.draft && !row.text ? ` <button type="button" class="auth-link" onclick="discardDescriptionDraft()">Throw it away</button>` : ""}</div>` : ""}
        <label class="edit-field span"><span>How to do it (prints on handouts)</span><textarea rows="7" maxlength="1200" data-focus="desc-text" oninput="state.modal.text=this.value">${esc(m.text || "")}</textarea></label>
        <div class="ho-pics">${PICTURE_SLOTS.map(([, key, label]) => `<label class="edit-field"><span>${label} picture link (optional)</span><input class="field" type="url" placeholder="https://…" value="${esc(m[key] || "")}" data-focus="desc-pic-${key}" oninput="state.modal.${key}=this.value" onchange="tryPicture(this)"><span class="ho-pic-try">${pictureTryHtml(m[key])}</span></label>`).join("")}</div>
        <p class="ns-hint">Paste a link to a picture on the web, or a Google Drive share link set to “Anyone with the link”. ${videoThumb(e.video_url) ? "With no links, the handout uses the video's preview picture." : "This exercise has no video, so with no links it prints with no picture."}</p>
        <div class="ns-row">
          <button type="button" class="btn btn-primary btn-sm" ${m.busy ? "disabled" : ""} onclick="saveDescriptionRow()">${m.busy === "save" ? "Saving…" : (m.fromDraft ? "Approve and save" : "Save")}</button>
          ${d.aiReady ? `<button type="button" class="btn btn-secondary btn-sm" ${m.busy || !left ? "disabled" : ""} onclick="draftDescriptionRow()">${m.busy === "draft" ? "Drafting…" : (row.draft || row.text ? "Draft again with AI" : "Draft with AI")}</button>` : ""}
        </div>
      </div>` : "";
    return `<div class="ho-row${open ? " open" : ""}">
      <button type="button" class="ho-main" aria-expanded="${open}" onclick="openDescriptionRow(${e.id})">
        <span class="ho-pic${thumb ? "" : " none"}">${thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}</span>
        <span class="ho-name"><b>${esc(e.name)}</b><small>${esc(row.text ? row.text.split("\n")[0] : (row.draft ? row.draft.split("\n")[0] : categoryLabel(e.category)))}</small></span>
        <span class="ui-badge ${tone}">${word}</span>
      </button>${editor}
    </div>`;
  }).join("");
  const bulk = m.bulk
    ? `<div class="ns-banner">Drafting ${Math.min(m.bulk.done + 1, m.bulk.total)} of ${m.bulk.total}… <button type="button" class="auth-link" onclick="state.modal.bulk.stop=true">Stop</button></div>`
    : "";
  const aiLine = d.aiReady
    ? `${left} of today's ${d.cap} AI drafts left for this gym.`
    : "AI drafts are not set up on the server, so descriptions are written by hand.";
  return `<div class="modal-back"><div class="modal ns-modal ho-modal" role="dialog" aria-label="Handout descriptions" onclick="event.stopPropagation()">
    <h3>Handout descriptions</h3>
    <div class="modal-body">
      <p class="ns-hint">How to do each exercise, in your gym's words. Only a description you have approved prints on a handout. ${aiLine}</p>
      <div class="ho-tools">
        <input class="field" type="search" placeholder="Search exercises" aria-label="Search exercises" data-focus="desc-q" value="${esc(m.q || "")}" oninput="state.modal.q=this.value;render()">
        ${d.aiReady && !m.bulk ? `<button type="button" class="btn btn-secondary btn-sm" ${counts.none && left ? "" : "disabled"} onclick="askDraftAllDescriptions()">Draft all missing with AI</button>` : ""}
      </div>
      <div class="ho-filter" role="group" aria-label="Which exercises to show">${pill("all", "All")}${pill("none", "None yet")}${pill("draft", "To review")}${pill("done", "Approved")}</div>
      ${bulk}
      ${found.fromDescriptions ? `<p class="ns-hint">${DESCRIPTION_SEARCH_HINT}</p>` : ""}
      <div class="ho-list">${rows || `<p class="hx-empty">${all.length ? "Nothing here." : "No exercises in your library yet."}</p>`}${shown.length > 200 ? `<p class="ns-hint">Showing 200 of ${shown.length}. Search to narrow it down.</p>` : ""}</div>
    </div>
    ${close}
  </div></div>`;
}

// ---- The app owner's switch ----
async function openGymFeatures() {
  state.modal = { type: "gym-features", loading: true, gyms: [] };
  render();
  try {
    const gyms = await api("GET", "/api/admin/gym-features");
    if (state.modal && state.modal.type === "gym-features") { state.modal.gyms = gyms; state.modal.loading = false; }
  } catch (err) {
    state.modal = null;
    toast(err.message || "Could not load the gyms");
  }
  render();
}
const GYM_FEATURES = { handouts_enabled: "Handouts", quick_add_enabled: "Quick add" };
function setGymHandouts(gymId, on) { return setGymFeature(gymId, "handouts_enabled", on); }
async function setGymFeature(gymId, field, on) {
  const m = state.modal;
  if (!m || m.type !== "gym-features" || !GYM_FEATURES[field]) return;
  try {
    const saved = await api("PUT", "/api/admin/gym-features/" + gymId, { [field]: !!on });
    m.gyms = m.gyms.map((g) => (g.id === saved.id ? saved : g));
    if (state.gymContext && state.gymContext.gym_id === saved.id) {
      state.gymContext.handouts_enabled = saved.handouts_enabled;
      // Quick add also needs the AI service, which the gym's own context already knows about.
      state.gymContext.quick_add_enabled = !!saved.quick_add_enabled && !!state.gymContext.ai_drafts_ready;
      if (saved.handouts_enabled) ensureSearchDescriptions();
    }
    toast(`${GYM_FEATURES[field]} ${saved[field] ? "on" : "off"} for ${saved.name}`);
  } catch (err) {
    toast(err.message || "Could not change that");
  }
  render();
}
function gymFeaturesHtml(m) {
  const used = (n, word) => (n ? ` · ${n} ${word}${n === 1 ? "" : "s"} today` : "");
  const rows = (m.gyms || []).map((g) => `<div class="ho-gym"><b>${esc(g.name)}</b>
      <label class="ns-check"><input type="checkbox" ${g.handouts_enabled ? "checked" : ""} onchange="setGymFeature(${g.id}, 'handouts_enabled', this.checked)"><span>Printed handouts${used(g.drafts_used, "AI draft")}</span></label>
      <label class="ns-check"><input type="checkbox" ${g.quick_add_enabled ? "checked" : ""} onchange="setGymFeature(${g.id}, 'quick_add_enabled', this.checked)"><span>Quick add${used(g.quick_adds_used, "quick add")}</span></label>
    </div>`).join("");
  return `<div class="modal-back"><div class="modal ns-modal" role="dialog" aria-label="Gym features" onclick="event.stopPropagation()">
    <h3>Features, by gym</h3>
    <div class="modal-body">
      <p class="ns-hint">Only you see this. A gym with handouts on can write and AI-draft exercise descriptions and print patient handouts. A gym with quick add on can say or type a day's plan on the build screen, read by the AI service, then approve the change plan.</p>
      ${m.loading ? `<p class="hx-empty">Loading…</p>` : (rows || `<p class="hx-empty">No gyms yet.</p>`)}
    </div>
    <button class="full" type="button" onclick="state.modal=null;render()">Done</button>
  </div></div>`;
}

// ---- The handout itself ----
function loadScriptOnce(src) {
  loadScriptOnce.done = loadScriptOnce.done || {};
  if (!loadScriptOnce.done[src]) {
    loadScriptOnce.done[src] = new Promise((resolve, reject) => {
      const tag = document.createElement("script");
      tag.src = src;
      tag.onload = resolve;
      tag.onerror = () => { delete loadScriptOnce.done[src]; reject(new Error("Could not load " + src)); };
      document.head.appendChild(tag);
    });
  }
  return loadScriptOnce.done[src];
}
// A code to scan with a phone camera, as a picture that prints sharply at any size.
function qrSvg(text) {
  if (typeof qrcode !== "function" || !text) return "";
  try {
    const code = qrcode(0, "M");
    code.addData(text);
    code.make();
    return code.createSvgTag({ cellSize: 3, margin: 0, scalable: true });
  } catch (err) { return ""; }
}
function openHandout() {
  if (!handoutsOn()) return;
  const target = athlete();
  if (!target || target.id === "none") { toast("Pick a calendar first"); return; }
  const start = state.focusDay && state.focusDay >= APP_TODAY ? state.focusDay : APP_TODAY;
  state.modal = { type: "handout", targetId: target.id, who: target.name || "", start, end: addDays(start, 6), how: true, busy: false, checked: false };
  render();
  loadDescriptions(true).then(() => { if (state.modal && state.modal.type === "handout") { state.modal.checked = true; render(); } }).catch(() => {});
  ensureCalendarRange(target.id, start, addDays(start, 6)).then(() => render());
}
const HANDOUT_MAX_DAYS = 92;
function setHandoutDates(start, end) {
  const m = state.modal;
  if (!m || m.type !== "handout") return;
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (iso.test(start || "")) m.start = start;
  if (iso.test(end || "")) m.end = end;
  if (m.end < m.start) m.end = m.start;
  if (m.end > addDays(m.start, HANDOUT_MAX_DAYS)) m.end = addDays(m.start, HANDOUT_MAX_DAYS);
  render();
  ensureCalendarRange(m.targetId, m.start, m.end).then(() => render());
}
// The days in range that have something to do, and each exercise on them once, in the order met.
function handoutContent(targetId, start, end) {
  const days = [];
  const seen = {};
  const exercises = [];
  const calendar = state.calendars[targetId] || {};
  for (let date = start; date <= end; date = addDays(date, 1)) {
    const day = calendar[date];
    const items = ((day && day.items) || []).filter((it) => it.type !== "break" && it.type !== "questionnaire");
    if (!items.length) continue;
    days.push({ date, title: day.title || "", items });
    items.forEach((it) => {
      if (it.type === "note" || it.type === "rest" || it.type === "video") return;
      const record = exerciseRecord(it.name);
      const key = record ? "id:" + record.id : "name:" + String(it.name || "").toLowerCase();
      if (!it.name || seen[key]) return;
      seen[key] = true;
      const row = record ? descriptionFor(record.id) : { text: "", image_url: "" };
      const video = safeVideoUrl(it.videoUrl || (record && record.video_url) || "");
      // The gym's own pictures, each named for what it shows. Without any, the video's preview.
      const own = descriptionPictures(row);
      const images = own.length ? own : (videoThumb(video) ? [{ src: videoThumb(video), label: "" }] : []);
      exercises.push({
        name: it.name, text: row.text || "", video,
        image: images.length ? images[0].src : "", images,
        cues: (record && record.default_notes) || ""
      });
    });
  }
  return { days, exercises };
}
const HANDOUT_CSS = `
  * { box-sizing: border-box; }
  body { margin: 0; font: 11pt/1.4 -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; color: #111; background: #eceef1; }
  .bar { position: sticky; top: 0; display: flex; gap: 12px; align-items: center; padding: 10px 16px; background: #111; color: #fff; font-size: 14px; }
  .bar button { font: inherit; font-weight: 600; padding: 8px 16px; border-radius: 8px; border: 0; background: #c8102e; color: #fff; cursor: pointer; }
  .bar span { color: #c9ccd1; }
  .sheet { max-width: 7.6in; margin: 16px auto; padding: 0.45in 0.5in; background: #fff; box-shadow: 0 1px 6px rgba(0,0,0,.15); }
  header { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 14px; }
  header h1 { margin: 0; font-size: 19pt; line-height: 1.15; }
  header .from { text-align: right; font-size: 9.5pt; color: #444; }
  h2 { font-size: 12.5pt; margin: 18px 0 6px; }
  .day { break-inside: avoid; margin-bottom: 12px; }
  .day-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; background: #f0f1f3; padding: 5px 8px; border-radius: 4px; font-weight: 700; }
  .day-head .done { font-weight: 400; font-size: 9.5pt; white-space: nowrap; }
  .box { display: inline-block; width: 11pt; height: 11pt; border: 1.2pt solid #111; border-radius: 2pt; vertical-align: -2pt; margin-left: 4pt; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 4.5pt 8px; border-bottom: 0.6pt solid #d5d8dd; vertical-align: top; }
  td.l { width: 22pt; font-weight: 700; color: #555; }
  td.n { width: 42%; font-weight: 600; }
  td.t { width: 16pt; }
  tr.note td { color: #333; font-style: italic; white-space: pre-wrap; }
  tr.chain td { font-weight: 700; background: #fafafa; }
  .sub { display: block; font-weight: 400; font-size: 9.5pt; color: #444; white-space: pre-wrap; }
  .how { display: flex; gap: 12px; padding: 10px 0; border-bottom: 0.6pt solid #d5d8dd; break-inside: avoid; }
  .how .pic { flex: 0 0 1.55in; }
  .how .pic img { width: 100%; border-radius: 4px; display: block; }
  .how .pic figure { margin: 0; }
  .how .pic figcaption { font-size: 8.5pt; color: #444; text-align: center; margin-top: 2px; }
  .how.wide { flex-wrap: wrap; }
  .how.wide > h3 { flex: 0 0 100%; margin: 0; }
  .how.wide .pic { flex: 0 0 100%; display: flex; gap: 10px; }
  .how.wide .pic figure { flex: 0 1 2.1in; min-width: 0; }
  .how.wide .pic img { max-height: 2in; object-fit: contain; object-position: left top; }
  .how .body { flex: 1; min-width: 0; }
  .how h3 { margin: 0 0 3px; font-size: 11.5pt; }
  .how p { margin: 0 0 4px; white-space: pre-wrap; }
  .how .cue { font-size: 9.5pt; color: #333; }
  .how .none { color: #777; font-style: italic; }
  .how .scan { flex: 0 0 0.9in; text-align: center; font-size: 7.5pt; color: #444; }
  .how .scan svg { width: 0.85in; height: 0.85in; display: block; margin: 0 auto 2px; }
  footer { margin-top: 16px; font-size: 8.5pt; color: #666; }
  @page { margin: 0.5in; }
  @media print {
    body { background: #fff; }
    .bar { display: none; }
    .sheet { max-width: none; margin: 0; padding: 0; box-shadow: none; }
    .day-head, tr.chain td { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
  @media (max-width: 600px) { .sheet { padding: 16px; margin: 0; } .how { flex-wrap: wrap; } .how .pic { flex-basis: 40%; } .how.wide .pic { flex-basis: 100%; } }
`;
function handoutDayLabel(date) {
  return new Date(date + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
}
function handoutDayHtml(day) {
  let rows = "";
  let chain = "";
  day.items.forEach((it) => {
    if (it.chainInstance && it.chainInstance !== chain) {
      chain = it.chainInstance;
      rows += `<tr class="chain"><td class="l">${esc(it.letter || "")}</td><td colspan="3">${esc(it.chainName || "Circuit")}</td></tr>`;
    }
    if (!it.chainInstance) chain = "";
    if (it.type === "note") {
      rows += `<tr class="note"><td class="l"></td><td colspan="3">${esc(String(it.note || "").trim() || it.name || "")}</td></tr>`;
      return;
    }
    if (it.type === "rest") {
      rows += `<tr class="note"><td class="l"></td><td colspan="3">Rest ${esc(scriptLine(it))}</td></tr>`;
      return;
    }
    if (it.type === "video") return;
    const textOnly = isTextOnlyItem(it);
    const dose = textOnly ? "" : scriptLine(Object.assign({}, it, { note: "" }));
    const extra = textOnly ? String(it.note || "").trim() : [it.type === "circuit" ? String(it.detail || "").split("\n").slice(1).join("\n") : "", String(it.note || "").trim()].filter(Boolean).join("\n");
    rows += `<tr><td class="l">${esc(it.chainInstance ? "" : (it.letter || ""))}</td><td class="n">${esc(it.name || "")}${extra ? `<span class="sub">${esc(extra)}</span>` : ""}</td><td>${esc(dose)}</td><td class="t"><span class="box"></span></td></tr>`;
  });
  return `<section class="day">
    <div class="day-head"><span>${esc(handoutDayLabel(day.date))}${day.title ? " · " + esc(day.title) : ""}</span></div>
    <table>${rows}</table>
  </section>`;
}
function handoutHowHtml(ex) {
  const code = ex.video ? qrSvg(ex.video) : "";
  const images = ex.images || (ex.image ? [{ src: ex.image, label: "" }] : []);
  const figure = (pic) => `<figure><img src="${esc(pic.src)}" alt="${esc(pic.label ? ex.name + ", " + pic.label.toLowerCase() : "")}" referrerpolicy="no-referrer" onerror="this.parentNode.remove()">${pic.label && images.length > 1 ? `<figcaption>${esc(pic.label)}</figcaption>` : ""}</figure>`;
  // Two or three pictures run across the page under the name; one sits beside the text.
  const wide = images.length > 1;
  return `<div class="how${wide ? " wide" : ""}">
    ${wide ? `<h3>${esc(ex.name)}</h3>` : ""}
    ${images.length ? `<div class="pic n${images.length}">${images.map(figure).join("")}</div>` : ""}
    <div class="body">${wide ? "" : `<h3>${esc(ex.name)}</h3>`}
      ${ex.text ? `<p>${esc(ex.text)}</p>` : ""}
      ${ex.cues ? `<p class="cue"><b>From your coach:</b> ${esc(ex.cues)}</p>` : ""}
      ${!ex.text && !ex.cues ? `<p class="none">Ask your coach to show you this one.</p>` : ""}
    </div>
    ${code ? `<div class="scan">${code}Scan to watch</div>` : ""}
  </div>`;
}
function handoutDocument(m, content) {
  const user = (state.auth && state.auth.user) || {};
  const gym = (state.gymContext && state.gymContext.gym_name) || "";
  const range = m.start === m.end ? fmtLong(m.start) : `${fmtLong(m.start)} to ${fmtLong(m.end)}`;
  const how = m.how && content.exercises.length
    ? `<h2>How to do each exercise</h2>${content.exercises.map(handoutHowHtml).join("")}`
    : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc((m.who || "Program") + " handout")}</title><style>${HANDOUT_CSS}</style></head><body>
<div class="bar"><button type="button" onclick="window.print()">Print or save as PDF</button><span>In the print window, choose "Save as PDF" to make a file.</span></div>
<div class="sheet">
  <header><div><h1>${esc(m.who || "Your program")}</h1><div>${esc(range)}</div></div>
    <div class="from">${esc(gym)}${gym && user.name ? "<br>" : ""}${esc(user.name || "")}</div></header>
  ${content.days.map(handoutDayHtml).join("")}
  ${how}
  <footer>Tick each box as you go. Stop and tell your coach or physio if anything causes pain that worries you.</footer>
</div></body></html>`;
}
async function makeHandout() {
  const m = state.modal;
  if (!m || m.type !== "handout" || m.busy) return;
  // The window is opened now, on the click, or the browser treats it as a pop-up and blocks it.
  const page = window.open("", "_blank");
  if (!page) { toast("Your browser blocked the new window. Allow pop-ups for this site and try again."); return; }
  m.busy = true;
  render();
  try {
    page.document.write("<p style=\"font:16px system-ui;padding:24px\">Making the handout…</p>");
    await Promise.all([
      loadDescriptions(),
      ensureCalendarRange(m.targetId, m.start, m.end),
      loadScriptOnce("/static/js/vendor/qrcode.js").catch(() => { /* prints without scan codes */ })
    ]);
    const content = handoutContent(m.targetId, m.start, m.end);
    if (!content.days.length) {
      page.close();
      toast("No workouts in those dates");
    } else {
      page.document.open();
      page.document.write(handoutDocument(m, content));
      page.document.close();
      state.modal = null;
    }
  } catch (err) {
    try { page.close(); } catch (e) { /* already gone */ }
    toast(err.message || "Could not make the handout");
  }
  m.busy = false;
  render();
}
function handoutHtml(m) {
  const content = handoutContent(m.targetId, m.start, m.end);
  const missing = content.exercises.filter((ex) => !ex.text);
  const summary = content.days.length
    ? `${content.days.length} day${content.days.length === 1 ? "" : "s"} with a workout, ${content.exercises.length} different exercise${content.exercises.length === 1 ? "" : "s"}.`
    : "No workouts in those dates.";
  const gap = m.how && m.checked && missing.length
    ? `<div class="ns-banner">${missing.length} of ${content.exercises.length} ${missing.length === 1 ? "has" : "have"} no approved description and will print with your cues only: ${esc(missing.slice(0, 6).map((ex) => ex.name).join(", "))}${missing.length > 6 ? ", and more" : ""}. <button type="button" class="auth-link" onclick="openDescriptions()">Write or approve them</button></div>`
    : "";
  return `<div class="modal-back"><div class="modal ns-modal" role="dialog" aria-label="Print a handout" onclick="event.stopPropagation();shutDatePop()">
    <h3>Print a handout</h3>
    <div class="modal-body">
      <p class="ns-hint">A page to print or save as a PDF: each day's exercises with a box to tick, then how to do each one.</p>
      <label class="edit-field span"><span>Name on the handout</span><input class="field" maxlength="80" value="${esc(m.who || "")}" oninput="state.modal.who=this.value"></label>
      <div class="ns-row">
        <div class="edit-field"><span class="edit-label">First day</span>${dateField("handout-start", m.start, "First day")}</div>
        <div class="edit-field"><span class="edit-label">Last day</span>${dateField("handout-end", m.end, "Last day")}</div>
      </div>
      <label class="ns-check"><input type="checkbox" ${m.how ? "checked" : ""} onchange="state.modal.how=this.checked;render()"><span>Include how to do each exercise, with pictures and video codes</span></label>
      <p class="ns-hint">${summary}</p>
      ${gap}
    </div>
    <button class="full primary" type="button" ${m.busy || !content.days.length ? "disabled" : ""} onclick="makeHandout()">${m.busy ? "Making it…" : "Open handout"}</button>
    <button class="full" type="button" onclick="state.modal=null;state.datePop=null;render()">Cancel</button>
  </div></div>`;
}
function modalHtml() {
  const m = state.modal;
  if (!m) return "";
  if (m.type === "descriptions") return descriptionsHtml(m);
  if (m.type === "gym-features") return gymFeaturesHtml(m);
  if (m.type === "handout") return handoutHtml(m);
  if (m.type === "edit") return editModalHtml(m);
  if (m.type === "install") return installHelpHtml(m);
  if (m.type === "chain") return chainEditorHtml(m);
  if (m.type === "library-import") return libraryImportHtml(m);
  if (m.type === "tb-import") return teamBuildrImportHtml(m);
  if (m.type === "questionnaire") return questionnaireEditorHtml(m);
  if (m.type === "question") return questionEditorHtml(m);
  if (m.type === "recurring") return recurringHtml(m);
  if (m.type === "chain-scope") return chainScopeHtml(m);
  if (m.type === "ex-history") return exerciseHistoryHtml(m);
  if (m.type === "ex-journal") return exerciseJournalHtml(m);
  if (m.type === "ex-feedback") return exerciseFeedbackHtml(m);
  if (m.type === "notif-settings") return notificationSettingsHtml(m);
  if (m.type === "credentials") return credentialsHtml(m);
  if (m.type === "bulk") return bulkEditHtml(m);
  if (m.type === "quick") return quickAddHtml(m);
  if (m.type === "notice") return noticeHtml(m);
  if (m.type === "deleteAccount") return deleteAccountHtml(m);
  if (m.type === "health") return coachHealthHtml(m);
  if (m.type === "program-link") return programLinkHtml(m);
  if (m.type === "profile") return profileHtml(m);
  if (m.type === "notif-detail") return notificationDetailHtml(m);
  if (m.type === "editor-name") {
    return `<div class="modal-back"><div class="modal" onclick="event.stopPropagation()"><h3>Name this exercise</h3><input class="field" data-focus="editor-name" aria-label="Exercise name" value="${esc(m.name || "")}" oninput="state.modal.name=this.value"><button class="full save" type="button" onclick="acceptEditorName()">Save</button><button class="full" type="button" onclick="dismissEditorName()">Cancel</button></div></div>`;
  }
  if (m.type === "remove-coach") {
    const coaches = ((state.gymContext && state.gymContext.coaches) || []).filter((c) => c.id !== m.coachId);
    return `<div class="modal-back" onclick="state.modal=null;render()"><div class="modal" onclick="event.stopPropagation()"><h3>Remove this coach?</h3><div class="sub">Their athletes and calendars move to the coach you pick. A gym admin can still see anything a coach has hidden.</div><label class="edit-field"><span>Move their work to</span><select class="field" onchange="state.modal.transferTo=Number(this.value)">${coaches.map((c) => `<option value="${c.id}" ${c.id === m.transferTo ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label><button class="full red" type="button" onclick="removeCoach(${m.coachId}, state.modal.transferTo)">Remove and transfer</button><button class="full" type="button" onclick="state.modal=null;render()">Cancel</button></div></div>`;
  }
  if (m.type === "confirm") {
    return `<div class="modal-back" onclick="state.modal=(state.modal&&state.modal.parent)||null;render()"><div class="modal" onclick="event.stopPropagation()"><h3>${esc(m.title)}</h3>${m.body ? `<div class="sub">${esc(m.body)}</div>` : ""}<button class="full red" type="button" onclick="state.modal.onConfirm()">${esc(m.confirmLabel || "Confirm")}</button><button class="full" type="button" onclick="state.modal=(state.modal&&state.modal.parent)||null;render()">Cancel</button></div></div>`;
  }
  if (m.type === "delete") {
    return `<div class="modal-back" onclick="state.modal=null;render()"><div class="modal" onclick="event.stopPropagation()"><h3>${m.chainName ? `Delete the chain "${esc(m.chainName)}" and its ${m.ids.length} exercise${m.ids.length > 1 ? "s" : ""}?` : `You are about to delete (${m.ids.length}) workout item${m.ids.length > 1 ? "s" : ""}`}</h3><button class="full red" onclick="confirmDelete()">DELETE</button><button class="full" onclick="state.modal=null;render()">CANCEL</button></div></div>`;
  }
  if (m.type === "copy") {
    const ranged = copyIsRanged(m);
    const count = ensureDay(m.date).items.length;
    const fromHint = ranged
      ? (() => { const n = daysBetween(m.date, m.sourceEnd) + 1; return n > 0 ? n + " day" + (n > 1 ? "s" : "") + ", pasted day for day from the date below." : "Pick a last day on or after the first."; })()
      : count + " workout item" + (count === 1 ? "" : "s") + " on this day";
    const from = m.mode === "workout" ? `<div class="split copy-head"><b>Copy from</b><div class="row"><button type="button" class="pill ${!m.sourceRange ? "on" : ""}" aria-pressed="${!m.sourceRange}" onclick="state.modal.sourceRange=false;state.datePop=null;render()">This day</button><button type="button" class="pill ${m.sourceRange ? "on" : ""}" aria-pressed="${!!m.sourceRange}" onclick="state.modal.sourceRange=true;state.datePop=null;render()">Range of days</button></div></div>
      <div class="copy-range">${dateField("copy-from", m.date, ranged ? "First day to copy" : "Day to copy")}${ranged ? `<span>to</span>${dateField("copy-from-end", m.sourceEnd >= m.date ? m.sourceEnd : m.date, "Last day to copy")}` : ""}</div>
      <div class="hint">${fromHint}</div>` : `<div class="sub">${m.ids.length} workout items selected</div>`;
    const pasteRange = m.range && !ranged;
    return `<div class="modal-back"><div class="modal copy-modal" onclick="event.stopPropagation();shutDatePop()"><div class="split"><h3>${m.mode === "move" ? "Move" : (m.mode === "workout" ? "Copy workouts" : "Copy")}</h3><button class="iconbtn" aria-label="Close" onclick="state.modal=null;render()">✕</button></div>
      ${from}
      <div class="copy-head"><b>To calendar</b></div>
      <div class="row"><select class="ghost" aria-label="Calendar to paste on" onchange="state.modal.athleteId=this.value;state.datePop=null;render()">${buildAthletes().filter((a) => a.id !== "none").map((a) => `<option value="${esc(a.id)}" ${a.id === (m.athleteId || state.athleteId) ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></div>
      <div class="split copy-head"><b>${ranged ? "Paste starting on" : "Paste on"}</b>${ranged ? "" : `<div class="row"><button type="button" class="pill ${!m.range ? "on" : ""}" aria-pressed="${!m.range}" onclick="state.modal.range=false;state.datePop=null;render()">Single date</button><button type="button" class="pill ${m.range ? "on" : ""}" aria-pressed="${!!m.range}" onclick="state.modal.range=true;state.datePop=null;render()">Date range</button></div>`}</div>
      <div class="copy-range">${dateField("copy-to", m.target, ranged ? "Day the copy starts on" : (pasteRange ? "First day to paste on" : "Day to paste on"))}${pasteRange ? `<span>to</span>${dateField("copy-to-end", m.rangeEnd > m.target ? m.rangeEnd : m.target, "Last day to paste on")}` : ""}</div>
      ${ranged ? `<div class="hint">Through ${esc(fmtShort(addDays(m.target, Math.max(0, daysBetween(m.date, m.sourceEnd) || 0))))}</div>` : ""}
      <div style="margin-top:8px">Options · Include</div>
      <label class="chk"><input type="checkbox" ${m.includeLoads ? "checked" : ""} onchange="state.modal.includeLoads=this.checked"> Prescribed loads</label>
      <label class="chk"><input type="checkbox" ${m.includeTitles ? "checked" : ""} onchange="state.modal.includeTitles=this.checked"> Workout titles and colors</label>
      <div>Placement · Existing workouts</div>
      <label class="chk"><input type="radio" name="pl" ${m.placement === "bottom" ? "checked" : ""} onchange="state.modal.placement='bottom'"> Bottom of workout</label>
      <label class="chk"><input type="radio" name="pl" ${m.placement === "clear" ? "checked" : ""} onchange="state.modal.placement='clear'"> Clear existing workouts</label>
      <button class="full primary" onclick="applyCopy()">${m.mode === "workout" && m.sourceRange ? "Copy days" : (m.mode === "move" ? "Move" : "Copy") + " to " + (m.range ? "range" : "1 day")}</button>
      <button class="full" onclick="state.modal=null;render()">Cancel</button>
    </div></div>`;
  }
  if (m.type === "clear") {
    return `<div class="modal-back"><div class="modal"><h3>Clear all workout items on ${fmtDay(m.date)}?</h3><button class="full red" onclick="confirmClear('${m.date}')">CLEAR</button><button class="full" onclick="state.modal=null;render()">CANCEL</button></div></div>`;
  }
  if (m.type === "share") {
    const link = location.origin + "/?day=" + m.date + "&athlete=" + state.athleteId;
    return `<div class="modal-back"><div class="modal"><h3>Share Workout</h3><input class="field" value="${esc(link)}" readonly><button class="full primary" onclick="navigator.clipboard.writeText('${link}');toast('Link copied')">Copy link</button><button class="full" onclick="state.modal=null;render()">Close</button></div></div>`;
  }
  if (m.type === "create") {
    return `<div class="modal-back"><div class="modal"><h3>Create New Exercise</h3><input class="field" data-focus="new-ex" placeholder="Exercise name" oninput="state.modal.name=this.value"><button class="full primary" onclick="openNewLibraryExercise(state.modal.date, (state.modal.name||'').trim())">CREATE</button><button class="full" onclick="state.modal=null;render()">CANCEL</button></div></div>`;
  }
  if (m.type === "journal") {
    return `<div class="modal-back" onclick="if(event.target===this){state.modal=null;render();}"><div class="modal"><h3>Journal entry</h3>${state.role === "athlete" ? `<div class="modal-sub sub">Your coach can read this.</div>` : ""}<div class="modal-body ui-form">${uiField("Title", `<input class="field" data-focus="jtitle" value="${esc(m.title || "")}" oninput="state.modal.title=this.value">`)}${uiField("Entry", `<textarea data-focus="jbody" oninput="state.modal.body=this.value">${esc(m.body || "")}</textarea>`)}</div><div class="modal-foot"><button class="full" onclick="state.modal=null;render()">Cancel</button><button class="full primary" onclick="saveJournalEntry()">Save</button></div></div></div>`;
  }
  return "";
}
function saveInfo() {
  const m = state.modal;
  if (!m) return;
  const it = findItem(m.date, m.id);
  if (!it) return;
  const field = (m.fields || []).find((f) => f.key === "text");
  snapshot();
  it.note = String((field && field.value) || "").slice(0, 255);
  refreshFutureCopies(m.date);
  noteDayEdit(m.date);
  state.modal = null;
  render();
}
window.addEventListener("resize", () => { if (state.editor || state.chainBox) placeEditorPop(); if (state.searchDay) placeSearchPop(); });
document.addEventListener("scroll", () => { if (state.editor || state.chainBox) placeEditorPop(true); if (state.searchDay) placeSearchPop(); }, true);
// Where the current press began. A box closes only when the press itself began outside it.
// A click's own target is not enough: typing in a field and then pressing a blank part of the
// box redraws the page between press and release, and some browsers then report the click as
// landing on the page behind. Selecting text and letting go outside the box is the same case.
const FLOAT_SELECTOR = ".build-editor, .modal, .modal-back, .menu, .pop";
let pressBeganInFloat = false;
function notePressStart(ev) {
  pressBeganInFloat = !!(ev.target && ev.target.closest && ev.target.closest(FLOAT_SELECTOR));
}
document.addEventListener("mousedown", notePressStart, true);
document.addEventListener("touchstart", notePressStart, true);
document.addEventListener("click", (ev) => {
  const inFloat = pressBeganInFloat || !!ev.target.closest(FLOAT_SELECTOR);
  pressBeganInFloat = false;
  if (state.editor && state.view === "build" && !inFloat) {
    closeEditor();
    return;
  }
  let changed = false;
  if (state.chainBox && !inFloat) { state.chainBox = null; changed = true; }
  if (inFloat && !ev.target.closest(FLOAT_SELECTOR)) return;
  if (ev.target.closest(".menu, .pop, .modal, .modal-back, .nav-anchor, .group-pop")) { if (changed) render(); return; }
  if (state.navMenu) { state.navMenu = null; changed = true; }
  if (state.dayMenu || state.recurMenu || state.propMenu || state.letterMenu || state.optionsMenu || state.supersetMenu || state.trackMenu || state.colorMenu || state.searchDay || state.selLetterMenu) {
    state.dayMenu = state.recurMenu = state.colorMenu = state.searchDay = state.swap = state.selLetterMenu = null;
    state.propMenu = state.letterMenu = state.optionsMenu = state.supersetMenu = state.trackMenu = false;
    changed = true;
  }
  if (state.teamFilter) { state.teamFilter = false; changed = true; }
  if (state.athleteMenu) { state.athleteMenu = false; changed = true; }
  if (changed) render();
});
document.addEventListener("compositionstart", (ev) => { composing.el = isTextBox(ev.target) ? ev.target : null; });
document.addEventListener("compositionend", () => {
  composing.el = null;
  renderWaiting();
});
// Leaving a box lets a redraw that was held for it go ahead.
document.addEventListener("focusout", () => {
  if (render.busy) return;
  composing.el = null;
  renderWaiting();
});
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && state.searchDay && state.view === "build" && !state.modal) {
    ev.preventDefault();
    if (!endSwap()) state.searchDay = null;
    render();
    return;
  }
  if (ev.key === "Escape" && state.chainBox && state.view === "build" && !state.modal) {
    ev.preventDefault();
    closeChainBox();
    return;
  }
  if (ev.key === "Escape" && state.editor && state.view === "build" && !state.modal) {
    ev.preventDefault();
    discardEditor();
    return;
  }
  if (ev.key === "Enter" && !ev.isComposing && ev.target.matches && ev.target.matches("table.sets input[data-keep]")) {
    ev.preventDefault();
    nextSetBox(ev.target);
    return;
  }
  const tag = (ev.target.tagName || "").toLowerCase();
  const typing = tag === "input" || tag === "textarea" || tag === "select" || (ev.target.isContentEditable);
  const zKey = ev.key.toLowerCase() === "z";
  if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && ((zKey && ev.shiftKey) || (ev.key.toLowerCase() === "y" && !ev.shiftKey))) {
    if (typing) return;
    ev.preventDefault();
    redo();
    return;
  }
  if ((ev.metaKey || ev.ctrlKey) && zKey) {
    if (typing) return;
    ev.preventDefault();
    undo();
    return;
  }
  // Shortcuts use Ctrl (or Cmd on a Mac), never Shift, so capital letters can still be typed.
  if (state.editor && (ev.metaKey || ev.ctrlKey) && !ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === "i") { ev.preventDefault(); focusInfo(state.editor.day, state.editor.id); return; }
  if (state.editor && (ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "p") {
    ev.preventDefault();
    state.propMenu = !state.propMenu;
    render();
    return;
  }
  if (state.searchDay && (ev.metaKey || ev.ctrlKey) && ev.key === "Enter") { ev.preventDefault(); createExercise(state.searchDay); return; }
  if (typing) return;
  if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "c") {
    ev.preventDefault();
    copySelection("copy");
  }
  if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "x") {
    ev.preventDefault();
    copySelection("cut");
  }
  if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "v" && state.clipboard) {
    ev.preventDefault();
    pasteOn(state.hoverDay || state.focusDay);
  }
});

window.go = go;
window.goTool = goTool;
window.toggleNav = toggleNav;
window.closeNav = closeNav;
window.selectEntryDate = selectEntryDate;
window.addPr = addPr;
window.openEdit = openEdit;
window.saveEdit = saveEdit;
window.closeEdit = closeEdit;
window.setEditField = setEditField;
window.switchEditScope = switchEditScope;
window.resetEditField = resetEditField;
window.applyGymDefaultsToCoaches = applyGymDefaultsToCoaches;
window.switchAthlete = switchAthlete;
window.shiftWeek = shiftWeek;
window.loadEarlierWeeks = loadEarlierWeeks;
window.jumpToday = jumpToday;
window.undo = undo;
window.askHistoryRestore = askHistoryRestore;
window.restoreHistory = restoreHistory;
window.answerContactConsent = answerContactConsent;
window.setReminderTime = setReminderTime;
window.addReminderTime = addReminderTime;
window.removeReminderTime = removeReminderTime;
window.toggleCalendarHidden = toggleCalendarHidden;
window.redo = redo;
window.tryPicture = tryPicture;
window.setGymFeature = setGymFeature;
window.openQuickAdd = openQuickAdd;
window.closeQuickAdd = closeQuickAdd;
window.toggleQuickListening = toggleQuickListening;
window.readQuickAdd = readQuickAdd;
window.addQuickItems = addQuickItems;
window.typeQuickText = typeQuickText;
window.setQuickScope = setQuickScope;
window.openSearch = openSearch;
window.addFromCatalog = addFromCatalog;
window.createExercise = createExercise;
window.createChainFromDay = createChainFromDay;
window.editorClick = editorClick;
window.blurWeekNote = blurWeekNote;
window.openEditor = openEditor;
window.setLetter = setLetter;
window.openTeamBuildrImport = openTeamBuildrImport;
window.loadTeamBuildrFile = loadTeamBuildrFile;
window.pickTeamBuildrMatch = pickTeamBuildrMatch;
window.setTeamBuildrOther = setTeamBuildrOther;
window.setTeamBuildrCategory = setTeamBuildrCategory;
window.runTeamBuildrImport = runTeamBuildrImport;
window.openLibraryImport = openLibraryImport;
window.previewLibraryImport = previewLibraryImport;
window.loadLibraryFile = loadLibraryFile;
window.runLibraryImport = runLibraryImport;
window.loadUploadFile = loadUploadFile;
window.previewUpload = previewUpload;
window.placeOnCalendar = placeOnCalendar;
window.newCalendarFor = newCalendarFor;
window.sendAthleteInvite = sendAthleteInvite;
window.openProfile = openProfile;
window.saveProfile = saveProfile;
window.completeAllSets = completeAllSets;
window.completeChain = completeChain;
window.ctrlPick = ctrlPick;
window.ctrlPickChain = ctrlPickChain;
window.openBulkEdit = openBulkEdit;
window.applyBulkEdit = applyBulkEdit;
window.pickGymLogo = pickGymLogo;
window.removeGymLogo = removeGymLogo;
Object.assign(window, {
  loadBilling, editBillingDetails, newInvoicePlan, editInvoicePlan, toggleInvoicePlan, removeInvoicePlan, previewInvoicePlan,
  sendInvoiceNow, openInvoicePdf, markInvoice, voidInvoice, resendInvoice
});
window.addChainRest = addChainRest;
window.removeChainRest = removeChainRest;
window.addChainBuilderRest = addChainBuilderRest;
window.toggleChainMemberSide = toggleChainMemberSide;
window.togglePerSide = togglePerSide;
window.toggleSelectedLetterMenu = toggleSelectedLetterMenu;
window.setSelectedLetter = setSelectedLetter;
window.changeSets = changeSets;
window.setSetsCount = setSetsCount;
window.addProp = addProp;
window.setCell = setCell;
window.setField = setField;
window.setRestSeconds = setRestSeconds;
window.toggleFlag = toggleFlag;
window.itRequire = itRequire;
window.cycleSuperset = cycleSuperset;
window.duplicateItem = duplicateItem;
window.editDetail = editDetail;
window.openInfo = openInfo;
window.effortFill = effortFill;
window.openNewCalendar = openNewCalendar;
window.renameDay = renameDay;
window.openDayMenu = openDayMenu;
window.openRecur = openRecur;
window.setRecur = setRecur;
window.applyRecur = applyRecur;
window.setRecurWeeks = setRecurWeeks;
window.changeRecurWeeks = changeRecurWeeks;
window.setRecurRange = setRecurRange;
window.openDatePop = openDatePop;
window.shutDatePop = shutDatePop;
window.datePopMove = datePopMove;
window.pickDate = pickDate;
window.setColor = setColor;
window.saveDay = saveDay;
window.saveFocused = saveFocused;
window.openAsAthlete = openAsAthlete;
window.backToCoach = backToCoach;
window.openAthleteWorkout = openAthleteWorkout;
window.openAthleteDay = openAthleteDay;
window.logAthleteSet = logAthleteSet;
window.setIntensityKind = setIntensityKind;
window.setAthleteDistanceUnit = setAthleteDistanceUnit;
window.shareDay = shareDay;
window.clearTitle = clearTitle;
window.resetOrder = resetOrder;
window.clearItems = clearItems;
window.confirmClear = confirmClear;
window.toggleAll = toggleAll;
window.toggleItem = toggleItem;
window.askDelete = askDelete;
window.askDeleteChain = askDeleteChain;
window.toggleExerciseComplete = toggleExerciseComplete;
window.closeEditor = closeEditor;
window.toggleWeekNote = toggleWeekNote;
window.setWeekNote = setWeekNote;
window.flushWeekNote = flushWeekNote;
window.doDelete = doDelete;
window.openCopy = openCopy;
window.applyCopy = applyCopy;
window.pasteOn = pasteOn;
window.dragStart = dragStart;
window.dragOver = dragOver;
window.dropOn = dropOn;
window.openPreview = openPreview;
window.stepPreview = stepPreview;
window.completeItem = completeItem;
window.pickAthlete = pickAthlete;
window.logCell = logCell;
window.logCheck = logCheck;
window.markDone = markDone;
window.setFeedMode = setFeedMode;
window.publishPost = publishPost;
window.importUsers = importUsers;
window.exportData = exportData;
window.removeUser = removeUser;
window.editUser = editUser;
window.addNamed = addNamed;
function adminView() {
  const ctx = state.gymContext || { coaches: [], codes: [], teams: [], gym_name: "wourkout" };
  const coaches = ctx.coaches || [];
  const codes = (ctx.codes || []).filter((c) => c.kind === "gym");
  const body = coaches.map((c) => `<tr>
      <td><span class="ui-person">${uiAvatar(c.name)}<span class="who"><b>${esc(c.name)}</b><small>${esc(c.email)}</small></span></span></td>
      <td>${(c.led_teams || []).map((t) => `<span class="ui-badge blue">${esc(t)}</span>`).join(" ") || `<span class="muted">No team</span>`}</td>
      <td class="row-actions"><button class="btn btn-ghost btn-sm btn-danger" type="button" onclick="removeCoach(${c.id})">Remove</button></td>
    </tr>`).join("");
  return `<section class="stage ui-page" id="admin-coaches"><div class="ui-wrap">
    ${uiHead("Admin", "Coaches in " + esc(ctx.gym_name || "this gym"), "Add and remove coaches. Removing a coach moves their athletes and calendars to another coach.", "")}
    ${state.roleError ? `<div class="ui-banner warn">${esc(state.roleError)}</div>` : ""}
    <div class="ui-grid side">
      <div class="ui-stack">
        <section class="ui-card"><form class="ui-card-body ui-form-row" onsubmit="addCoach(event); return false;">
          ${uiField("Coach name", `<input class="input" id="coach-name" required>`)}
          ${uiField("Email", `<input class="input" id="coach-email" type="email" required>`)}
          <button class="btn btn-primary" type="submit">Add coach</button>
        </form></section>
        <section class="ui-card">${uiCardHead("Coaches", coaches.length)}
          <div class="ui-table-wrap"><table class="ui-table"><thead><tr><th>Coach</th><th>Teams they lead</th><th></th></tr></thead>
          <tbody>${body || `<tr><td colspan="3">${uiEmpty("No coaches yet", "Add one above, or share the gym code.")}</td></tr>`}</tbody></table></div>
        </section>
      </div>
      <div class="ui-stack">
      <section class="ui-card">${uiCardHead("Gym code", null, "A new signup who enters this code joins as a coach.")}
        <div class="ui-card-body ui-stack" style="gap:12px">
          ${codes.map((c) => `<code class="join-code">${esc(c.code)}</code>`).join("") || `<p class="ui-hint">No gym code yet.</p>`}
          <button class="btn btn-secondary" type="button" onclick="createJoinCode('gym')">New gym code</button>
        </div>
      </section>
      ${gymLogoCard()}
      </div>
    </div>
  </div></section>`;
}
function ledTeams(ctx) {
  const id = state.auth && state.auth.user && state.auth.user.id;
  return ((ctx && ctx.teams) || []).filter((t) => t.coach_id === id);
}
function uiPage(inner, id, narrow) {
  return `<section class="stage ui-page"${id ? ` id="${id}"` : ""}><div class="ui-wrap${narrow ? " narrow" : ""}">${inner}</div></section>`;
}
function uiField(label, control, cls) {
  return `<label class="ui-field${cls ? " " + cls : ""}"><span class="ui-label">${esc(label)}</span>${control}</label>`;
}
function uiEmpty(title, text, action) {
  return `<div class="ui-empty"><b>${esc(title)}</b>${text ? esc(text) : ""}${action ? `<div>${action}</div>` : ""}</div>`;
}
function uiCardHead(title, count, sub, right) {
  return `<div class="ui-card-head"><div><h2 class="ui-card-title">${esc(title)}${count != null ? ` <span class="count">${count}</span>` : ""}</h2>${sub ? `<p class="ui-card-sub">${sub}</p>` : ""}</div>${right || ""}</div>`;
}
function uiSearch(placeholder, key, value, oninput, style) {
  return `<div class="ui-search"${style ? ` style="${style}"` : ""}><input class="input" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" data-focus="${key}" value="${esc(value || "")}" oninput="${oninput}"></div>`;
}
function uiHead(kicker, title, sub, actions) {
  return `<header class="ui-head"><div>
      ${kicker ? `<div class="ui-kicker">${esc(kicker)}</div>` : ""}
      <h1 class="ui-title">${esc(title)}</h1>
      ${sub ? `<p class="ui-sub">${sub}</p>` : ""}
    </div>${actions ? `<div class="ui-actions">${actions}</div>` : ""}</header>`;
}
function uiAvatar(name, cls) {
  const parts = String(name || "?").trim().split(/\s+/);
  const letters = (parts[0] || "?").charAt(0) + (parts.length > 1 ? parts[parts.length - 1].charAt(0) : "");
  return `<span class="ui-avatar${cls ? " " + cls : ""}" aria-hidden="true">${esc(letters.toUpperCase())}</span>`;
}
function groupControl(athlete, led) {
  if (athlete.team_id && led.some((t) => t.id === athlete.team_id)) {
    return `<button class="btn btn-ghost btn-sm" type="button" onclick="removeAthleteFromGroup(${athlete.team_id}, ${athlete.id})">Remove from group</button>`;
  }
  if (athlete.team_id || !led.length) return "";
  if (led.length === 1) {
    return `<button class="btn btn-secondary btn-sm" type="button" onclick="addAthleteToGroup(${led[0].id}, ${athlete.id})">Add to ${esc(led[0].name)}</button>`;
  }
  return `<span class="ui-inline">
    <select class="select auto" style="height:32px" id="add-team-${athlete.id}" aria-label="Group for ${esc(athlete.name)}">
      ${led.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join("")}
    </select>
    <button class="btn btn-secondary btn-sm" type="button" onclick="addAthleteToGroup(document.getElementById('add-team-${athlete.id}').value, ${athlete.id})">Add</button>
  </span>`;
}
function groupBadge(athlete) {
  if (athlete.team_id) return `<span class="ui-badge blue">${esc(athlete.team_name || "Group")}</span>`;
  return `<span class="ui-badge amber"><span class="ui-dot"></span>No group</span>`;
}
function groupCards(led, athletes) {
  const free = athletes.filter((a) => !a.team_id);
  const manage = `<button class="btn btn-ghost btn-sm" type="button" onclick="goTool('users');state.userTab='groups';render()">Manage</button>`;
  if (!led.length) {
    return `<section class="ui-card" id="group-cards"><div class="ui-card-head"><h2 class="ui-card-title">Your groups</h2>${manage}</div>
      <div class="ui-empty"><b>No groups yet</b>Create a group and its join code in Manage Groups.</div></section>`;
  }
  return led.map((t) => {
    const members = athletes.filter((a) => a.team_id === t.id);
    const memberHtml = members.map((a) => `<div class="ui-list-row"><span class="ui-person">${uiAvatar(a.name)}<span class="who"><b>${esc(a.name)}</b></span></span><button class="btn btn-ghost btn-sm" type="button" onclick="removeAthleteFromGroup(${t.id}, ${a.id})">Remove</button></div>`).join("")
      || `<p class="ui-hint">No athletes in this group yet.</p>`;
    const addHtml = free.length
      ? `<form class="ui-inline" style="margin-top:12px" onsubmit="addAthleteToGroup(${t.id}); return false;">
          <select class="select" style="flex:1;width:auto" id="add-athlete-${t.id}" aria-label="Athlete to add">
            ${free.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join("")}
          </select>
          <button class="btn btn-secondary" type="submit">Add</button>
        </form>`
      : `<p class="ui-hint" style="margin-top:10px">Everyone is in a group.</p>`;
    return `<section class="ui-card group-card" id="group-${t.id}">
      <div class="ui-card-head"><div><h2 class="ui-card-title">${esc(t.name)} <span class="count">${members.length}</span></h2><p class="ui-card-sub">An athlete is in one group at a time.</p></div>${manage}</div>
      <div class="ui-card-body">${memberHtml}${addHtml}</div>
    </section>`;
  }).join("");
}
function openAthleteCalendar(serverId) {
  const match = calendarForAthlete(serverId) || buildAthletes().find((a) => a.serverId === serverId);
  if (!match) { toast("That athlete has no calendar yet"); return; }
  state.athleteId = match.id;
  state.view = "build";
  render();
  loadCalendarSchedule(match.id);
  if (!state.serverExercises.length) loadExercises();
}
function squadView() {
  const ctx = state.gymContext || { athletes: [], teams: [], codes: [], workouts: [] };
  const athletes = ctx.athletes || [];
  const led = ledTeams(ctx);
  const teams = led.map((t) => t.name).join(", ") || "your teams";
  const assignableAthletes = athletes.filter(
    (a) => a.id === (state.auth.user && state.auth.user.id) || led.some((t) => t.id === a.team_id)
  );
  const defaultTarget = assignableAthletes.length ? "user:" + assignableAthletes[0].id : "";
  const selectedTarget = assignableAthletes.some((a) => "user:" + a.id === state.assignTarget) ? state.assignTarget : defaultTarget;
  const targetUserId = selectedTarget.startsWith("user:") ? parseInt(selectedTarget.slice(5), 10) : null;
  const selectedAthlete = targetUserId ? assignableAthletes.find((a) => a.id === targetUserId) : null;
  const calendars = (ctx.calendars || []).slice().sort((a, b) => a.name.localeCompare(b.name));
  const chosenCalendar = calendars.some((c) => String(c.id) === String(state.assignCalendarId))
    ? String(state.assignCalendarId)
    : (selectedAthlete && selectedAthlete.calendar_id ? String(selectedAthlete.calendar_id) : (calendars[0] ? String(calendars[0].id) : ""));
  const calendarOptionsHtml = calendars.map((c) => `<option value="${c.id}" ${String(c.id) === chosenCalendar ? "selected" : ""}>${esc(c.name)}${c.athlete_count ? " (" + c.athlete_count + ")" : ""}</option>`).join("");

  const q = (state.athleteQ || "").trim().toLowerCase();
  const shown = athletes.filter((a) => !q || [a.name, a.email, a.team_name].some((v) => String(v || "").toLowerCase().includes(q)));
  const rows = shown.map((a) => `<tr>
      <td><span class="ui-person">${uiAvatar(a.name)}<span class="who"><b>${esc(a.name)}</b><small>${esc(a.email || "")}</small></span></span></td>
      <td>${groupBadge(a)}</td>
      <td>${a.calendar_name ? `<span class="ui-badge">${esc(a.calendar_name)}</span>` : `<span class="muted">—</span>`}</td>
      <td class="muted hide-sm">${a.latest_note ? esc(a.latest_note) : "—"}</td>
      <td class="row-actions"><span class="ui-inline" style="justify-content:flex-end">${groupControl(a, led)}<button class="btn btn-secondary btn-sm" type="button" onclick="openAthleteCalendar(${a.id})">Calendar</button></span></td>
    </tr>`).join("");
  const emptyRow = athletes.length
    ? `<tr><td colspan="5"><div class="ui-empty"><b>No matches</b>Nobody matches "${esc(state.athleteQ)}".</div></td></tr>`
    : `<tr><td colspan="5"><div class="ui-empty"><b>No athletes yet</b>Share a team join code, or upload athletes in Manage Users.</div></td></tr>`;
  const unassigned = athletes.filter((a) => !a.team_id).length;
  return `<section class="stage ui-page" id="coach-assign"><div class="ui-wrap">
    ${uiHead("Coach", "Athletes", `${athletes.length} athlete${athletes.length === 1 ? "" : "s"} on ${esc(teams)}${unassigned ? ` · ${unassigned} without a group` : ""}. Coaches in this gym share athletes unless one is hidden.`,
      `<button class="btn btn-secondary" type="button" onclick="goTool('users');state.userTab='groups';render()">Groups &amp; join codes</button>
       <button class="btn btn-primary" type="button" onclick="openAthleteInBuild()">Build a workout</button>`)}
    ${state.assignResult ? `<div class="ui-banner ok">${esc(state.assignResult)}</div>` : ""}
    <div class="ui-grid side">
      <section class="ui-card">
        <div class="ui-card-head">
          <h2 class="ui-card-title">Athletes <span class="count">${athletes.length}</span></h2>
          <div class="ui-search" style="max-width:280px"><input class="input" placeholder="Search athletes" aria-label="Search athletes" data-focus="athlete-q" value="${esc(state.athleteQ || "")}" oninput="state.athleteQ=this.value;render()"></div>
        </div>
        <div class="ui-table-wrap"><table class="ui-table" id="coach-athletes">
          <thead><tr><th>Athlete</th><th>Group</th><th>Calendar</th><th class="hide-sm">Latest note to you</th><th></th></tr></thead>
          <tbody>${rows || emptyRow}</tbody>
        </table></div>
      </section>
      <div class="ui-stack">
        <section class="ui-card">
          <div class="ui-card-head"><div><h2 class="ui-card-title">Assign a calendar</h2><p class="ui-card-sub">An athlete follows one calendar and sees every day on it.</p></div></div>
          <form class="ui-card-body ui-form" onsubmit="assignCalendar(event); return false;">
            <label class="ui-field"><span class="ui-label">Who</span>
              <select class="select" id="assign-target" onchange="state.assignTarget=this.value;state.assignCalendarId='';render()" required>
                ${assignableAthletes.map((a) => `<option value="user:${a.id}" ${selectedTarget === "user:" + a.id ? "selected" : ""}>${esc(a.name)}${a.team_name ? " (" + esc(a.team_name) + ")" : ""}</option>`).join("") || `<option value="">No athletes yet</option>`}
              </select></label>
            <label class="ui-field"><span class="ui-label">Calendar</span>
              <select class="select" id="assign-calendar-id" onchange="state.assignCalendarId=this.value" required>
                ${calendarOptionsHtml || `<option value="">No calendars yet. Add one in Manage Calendars.</option>`}
              </select></label>
            <button class="btn btn-primary btn-block" type="submit" ${!calendarOptionsHtml || !assignableAthletes.length ? "disabled" : ""}>Assign calendar</button>
          </form>
        </section>
        ${groupCards(led, athletes)}
      </div>
    </div>
  </div></section>`;
}
function openAthleteInBuild() {
  const targetEl = document.getElementById("assign-target");
  const dateEl = document.getElementById("assign-date");
  const target = (targetEl && targetEl.value) || state.assignTarget || "";
  const date = (dateEl && dateEl.value) || state.assignDate || APP_TODAY;
  const list = buildAthletes();
  if (target.startsWith("calendar:")) {
    const cidNum = parseInt(target.slice(9), 10);
    const match = list.find((a) => a.calendarId === cidNum);
    if (match) state.athleteId = match.id;
  } else if (target.startsWith("user:")) {
    const uidNum = parseInt(target.slice(5), 10);
    const match = list.find((a) => a.isCalendar && a.athleteIds.indexOf(uidNum) >= 0) || list.find((a) => a.serverId === uidNum);
    if (match) state.athleteId = match.id;
  }
  if (date) {
    state.focusDay = date;
    state.weekStart = sundayOf(date);
  }
  state.view = "build";
  if (state.athleteId && state.athleteId !== "none") {
    loadCalendarSchedule(state.athleteId);
  }
  render();
}

function renderContactGate() {
  const err = state.auth.error ? `<div class="auth-error-banner">${esc(state.auth.error)}</div>` : "";
  return `<div class="auth-gate"><div class="auth-card">
    <h2>Can we contact you?</h2>
    <p>wourkout can email you about workouts, replies, and reminders. We keep the date and time of your answer. Email notifications stay off until you turn them on in Notification settings.</p>
    <p>Sign-in links, invites, and invoices your gym sends are separate from those notifications.</p>
    ${err}
    <button class="auth-submit-btn" type="button" onclick="answerContactConsent(true)">Yes, you may contact me</button>
    <button class="auth-submit-btn" type="button" onclick="answerContactConsent(false)">No, do not contact me</button>
  </div></div>`;
}
async function answerContactConsent(allowed) {
  state.auth.error = "";
  try {
    const user = await api("POST", "/api/auth/contact-consent", { allowed: !!allowed });
    state.auth.user = user;
    land(user);
    if (state.role === "athlete") {
      await loadMySchedule();
      await loadOwnJournal();
    } else await loadGymContext();
  } catch (err) {
    state.auth.error = err.message || "Could not save that answer";
  }
  render();
}
function renderCodeGate() {
  const err = state.auth.error ? `<div class="auth-error-banner">${esc(state.auth.error)}</div>` : "";
  const user = state.auth.user;
  const noGym = !user || !user.gym_id;
  const createGymForm = noGym ? `
    <div class="auth-divider">or start a gym</div>
    <form class="auth-form" id="create-gym-form" onsubmit="createGym(event); return false;">
      <div class="auth-input-group">
        <label>Gym name</label>
        <input class="auth-input" id="gym-name" placeholder="Northside Athletics" required autocomplete="organization">
      </div>
      <button class="auth-submit-btn secondary" id="create-gym-btn" type="submit">Create gym</button>
    </form>` : "";
  const blurb = noGym
    ? "You are signed in and not in a gym yet. A gym code makes you a coach. A team or calendar code from your coach makes you their athlete. Or create a gym and become its admin."
    : "You are signed in. Enter the team or calendar code your coach gave you.";
  return `<div class="auth-gate" id="code-gate">
    <div class="auth-card">
      <div class="auth-logo">w<span>ourkout</span></div>
      <div class="auth-sub">${noGym ? "Join or create a gym" : "Enter your code"}</div>
      <p class="auth-copy">${blurb}</p>
      ${err}
      <form class="auth-form" onsubmit="redeemCode(event); return false;">
        <div class="auth-input-group">
          <label>Join code</label>
          <input class="auth-input" id="join-code" placeholder="ABC123" ${noGym ? "" : "required autofocus"} autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false">
        </div>
        <button class="auth-submit-btn" type="submit">Continue</button>
      </form>
      ${createGymForm}
      <div class="auth-footer-links" style="justify-content:center">
        <button type="button" class="auth-link" onclick="handleLogout()">Sign out</button>
      </div>
    </div>
  </div>`;
}

async function addCoach(e) {
  if (e) e.preventDefault();
  state.roleError = "";
  try {
    const created = await api("POST", "/api/gym/coaches", {
      name: document.getElementById("coach-name").value.trim(),
      email: document.getElementById("coach-email").value.trim(),
      redirect_to: inviteRedirect()
    });
    await loadGymContext();
    if (created.temporary_password) showCredentials("Coach added", created.invite_message || "", created.user.email, created.temporary_password);
    else if (created.invite_message) showNotice(created.invite_status === "already_coach" ? "Already a coach" : "Coach added", created.invite_message);
    else toast("Coach added");
  } catch (err) {
    state.roleError = err.message || "Could not add that coach";
  }
  render();
}
async function removeCoach(id, transferTo) {
  state.roleError = "";
  const coaches = ((state.gymContext && state.gymContext.coaches) || []).filter((c) => c.id !== id);
  if (!transferTo && coaches.length) {
    state.modal = { type: "remove-coach", coachId: id, transferTo: coaches[0].id };
    render();
    return;
  }
  try {
    const query = transferTo ? "?transfer_to=" + encodeURIComponent(transferTo) : "";
    await api("DELETE", "/api/gym/coaches/" + id + query);
    state.modal = null;
    await loadGymContext();
    toast("Coach removed");
  } catch (err) {
    state.roleError = err.message || "Could not remove that coach";
    toast("Removal blocked");
  }
  render();
}
async function toggleCalendarHidden(calendarId) {
  const calendar = ((state.gymContext && state.gymContext.calendars) || []).find((c) => c.id === calendarId);
  if (!calendar) return;
  try {
    await api("PUT", "/api/calendars/" + calendarId + "/sharing", { hidden_from_coaches: !calendar.hidden_from_coaches });
    await loadGymContext();
    toast(calendar.hidden_from_coaches ? "Calendar shared with coaches" : "Calendar hidden from other coaches");
  } catch (err) {
    toast(err.message || "Could not change who sees this calendar");
  }
  render();
}
async function createJoinCode(kind, teamId, calendarId) {
  try {
    const body = kind === "calendar" ? { kind, calendar_id: calendarId, team_id: teamId || null } : kind === "team" ? { kind, team_id: teamId } : { kind: "gym" };
    await api("POST", "/api/join-codes", body);
    await loadGymContext();
    toast({ gym: "Gym code created", team: "Team code created", calendar: "Calendar code created" }[kind]);
  } catch (err) {
    toast(err.message || "Could not create that code");
  }
  render();
}
// A code for one calendar. An athlete also belongs to a group, so ask which when there is a choice.
function newCalendarCode(calendarId) {
  const ctx = state.gymContext || {};
  const led = ledTeams(ctx);
  const teams = led.length || !signedInAdmin() ? led : (ctx.teams || []);
  if (!teams.length) { toast("Create a group first, under Manage Users. Athletes who use the code join it."); return; }
  if (teams.length === 1) return createJoinCode("calendar", teams[0].id, calendarId);
  const calendar = (ctx.calendars || []).find((c) => c.id === calendarId);
  // Two groups can share a name, so the list numbers any that do.
  const names = teams.map((t, i) => (teams.some((o, j) => j !== i && o.name === t.name) ? t.name + " (" + (i + 1) + ")" : t.name));
  openEdit({
    title: "New join code",
    hint: "An athlete who signs up with this code follows " + ((calendar && calendar.name) || "this calendar") + " and joins the group you choose.",
    fields: [{ key: "team", label: "Group", value: names[0], options: names }],
    saveLabel: "Create code",
    onSave: async (values) => {
      state.modal = null;
      await createJoinCode("calendar", teams[Math.max(0, names.indexOf(values.team))].id, calendarId);
    }
  });
}
function calendarCodesHtml(calendarId) {
  const codes = ((state.gymContext && state.gymContext.codes) || []).filter((c) => c.kind === "calendar" && c.calendar_id === calendarId);
  const many = ((state.gymContext && state.gymContext.teams) || []).length > 1;
  return `<div class="ui-inline cal-codes">${codes.map((c) => `<span>${codeChip(c.code, `copyText('${esc(c.code)}')`, `deleteServerJoinCode(${c.id})`)}${many && c.team_name ? ` <small class="muted">joins ${esc(c.team_name)}</small>` : ""}</span>`).join("")}
    <button class="btn btn-ghost btn-sm" type="button" onclick="newCalendarCode(${calendarId})">New code</button></div>`;
}
async function refreshSignedInUser() {
  const me = await api("GET", "/api/auth/me");
  state.auth.user = me;
  return me;
}
async function createLedGroup(e) {
  if (e) e.preventDefault();
  const name = ((document.getElementById("new-group-name") || {}).value || "").trim();
  if (!name) { toast("Name the group"); return; }
  try {
    await api("POST", "/api/groups", { name });
    await refreshSignedInUser();
    await loadGymContext();
    toast("Group created");
  } catch (err) {
    toast(err.message || "Could not create that group");
  }
  render();
}
async function addAthleteToGroup(teamId, athleteId) {
  const picked = athleteId || parseInt((document.getElementById("add-athlete-" + teamId) || {}).value, 10);
  if (!picked) { toast("Choose an athlete"); return; }
  try {
    await api("POST", "/api/groups/" + teamId + "/members/" + picked);
    if (state.auth.user && picked === state.auth.user.id) await refreshSignedInUser();
    await loadGymContext();
    toast("Athlete added to the group");
  } catch (err) {
    toast(err.message || "Could not add that athlete");
  }
  render();
}
async function removeAthleteFromGroup(teamId, athleteId) {
  try {
    await api("DELETE", "/api/groups/" + teamId + "/members/" + athleteId);
    if (state.auth.user && athleteId === state.auth.user.id) await refreshSignedInUser();
    await loadGymContext();
    toast("Athlete removed from the group");
  } catch (err) {
    toast(err.message || "Could not remove that athlete");
  }
  render();
}
async function assignCalendar(e) {
  if (e) e.preventDefault();
  const targetEl = document.getElementById("assign-target");
  const calendarEl = document.getElementById("assign-calendar-id");
  const target = (targetEl && targetEl.value) || state.assignTarget || "";
  const calendarId = parseInt((calendarEl && calendarEl.value) || state.assignCalendarId, 10);
  const userId = parseInt(String(target).replace(/^user:/, ""), 10);
  if (!userId || !calendarId) {
    toast("Pick an athlete and a calendar");
    return;
  }
  const ctx = state.gymContext || { athletes: [], calendars: [] };
  const athlete = (ctx.athletes || []).find((a) => a.id === userId);
  const calendar = (ctx.calendars || []).find((c) => c.id === calendarId);
  try {
    await api("PUT", "/api/users/" + userId, { calendar_id: calendarId });
    await loadGymContext();
    state.assignResult = ((athlete && athlete.name) || "Athlete") + " now follows “" + ((calendar && calendar.name) || "that calendar") + "”.";
    toast("Calendar assigned");
  } catch (err) {
    state.assignResult = "";
    toast(err.message || "Could not assign that calendar");
  }
  render();
}
async function sendAthleteNote(e, workoutId) {
  if (e) e.preventDefault();
  const note = (document.getElementById("athlete-note").value || "").trim();
  if (!note) return;
  try {
    const row = await api("POST", "/api/my/note", { workout_id: workoutId, note });
    state.notesByWorkout[workoutId] = row.athlete_note || note;
    document.getElementById("athlete-note").value = "";
    // Read the thread again: it now holds this message.
    state.myNotes.at = 0;
    toast("Sent to your coach");
  } catch (err) {
    toast(err.message || "Could not send that note");
  }
  render();
}
async function createGym(e) {
  if (e) e.preventDefault();
  const name = (document.getElementById("gym-name").value || "").trim();
  if (!name) return;
  state.auth.error = "";
  try {
    const user = await api("POST", "/api/gyms", { name });
    state.auth.user = user;
    land(user);
    if (!user.needs_onboarding) await loadGymContext();
    toast("You're the admin of " + (user.gym_name || name));
  } catch (err) {
    state.auth.error = err.message || "Could not create that gym";
  }
  render();
}
async function redeemCode(e) {
  if (e) e.preventDefault();
  const code = (document.getElementById("join-code").value || "").trim();
  if (!code) return;
  state.auth.error = "";
  try {
    const user = await api("POST", "/api/join-codes/redeem", { code });
    state.auth.user = user;
    land(user);
    if (!user.needs_onboarding) {
      if (state.role === "athlete") {
        await loadMySchedule();
        await loadOwnJournal();
      } else await loadGymContext();
    }
    toast(state.role === "coach" ? "You're a coach in this gym" : "You're an athlete on this team");
  } catch (err) {
    state.auth.error = err.message || "That code was not accepted";
  }
  render();
}
async function switchRole(role) {
  try {
    const user = await api("POST", "/api/auth/view", { role });
    land(user);
    if (state.role === "athlete") {
      await loadMySchedule();
      await loadOwnJournal();
    } else await loadGymContext();
  } catch (err) {
    toast(err.message || "Could not switch view");
  }
  render();
}

function renderLoginGate() {
  const mode = state.auth.mode || "login";
  const errHtml = state.auth.error ? `<div class="auth-error-banner">${esc(state.auth.error)}</div>` : "";
  const succHtml = state.auth.success ? `<div class="auth-success-banner">${esc(state.auth.success)}</div>` : "";
  
  // Google refuses to sign anyone in inside an app's own web page. The iPhone app opens it in the
  // system's sign-in window instead (phoneGoogleSignIn).
  const googleBtn = (!inPhoneApp() || phoneSignIn()) && (mode === "login" || mode === "register") ? `
    <button type="button" class="google-btn" onclick="handleGoogleLogin()" ${state.auth.loading ? "disabled" : ""}>
      <svg viewBox="0 0 24 24">
        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
      </svg>
      ${state.auth.loading ? "Signing in..." : "Continue with Google"}
    </button>
    <div class="auth-divider">or continue with email</div>
  ` : "";

  let content = "";
  if (mode === "login") {
    content = `
      <form class="auth-form" onsubmit="handleLogin(event); return false;">
        <div class="auth-input-group">
          <label>Username or Email</label>
          <input class="auth-input" id="auth-identity" value="${esc(state.auth.identityDraft || "")}" oninput="state.auth.identityDraft=this.value" placeholder="you@example.com" required autofocus autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false">
        </div>
        <div class="auth-input-group">
          <label>Password</label>
          <input class="auth-input" id="auth-password" type="password" placeholder="••••••••" required autocomplete="current-password">
        </div>
        <button class="auth-submit-btn" type="submit" ${state.auth.loading ? "disabled" : ""}>
          ${state.auth.loading ? "Signing in..." : "Sign In"}
        </button>
        <div class="auth-footer-links">
          <button type="button" class="auth-link" onclick="setAuthMode('forgot')">Forgot password?</button>
          <button type="button" class="auth-link" onclick="setAuthMode('register')">Create an account</button>
        </div>
      </form>
    `;
  } else if (mode === "register") {
    const draft = state.auth.regDraft || { name: "", username: "", email: "", password: "" };
    content = `
      <form class="auth-form" onsubmit="handleRegister(event); return false;">
        <div class="auth-input-group">
          <label>Account Role</label>
          <div class="role-pill-group">
            <button type="button" class="role-pill ${state.auth.roleChoice === 'athlete' ? 'selected' : ''}" onclick="selectAuthRole('athlete')">Athlete</button>
            <button type="button" class="role-pill ${state.auth.roleChoice === 'coach' ? 'selected' : ''}" onclick="selectAuthRole('coach')">Coach</button>
            <button type="button" class="role-pill ${state.auth.roleChoice === 'admin' ? 'selected' : ''}" onclick="selectAuthRole('admin')">Admin</button>
          </div>
          <div class="hint" style="margin-top:6px">After sign-in, enter a code or create your own gym. One login can hold more than one role.</div>
        </div>
        <div class="auth-input-group">
          <label>Full Name</label>
          <input class="auth-input" id="reg-name" placeholder="Alex Morgan" value="${esc(draft.name || "")}" oninput="updateRegDraft('name', this.value)" required>
        </div>
        <div class="auth-input-group">
          <label>Username</label>
          <input class="auth-input" id="reg-username" placeholder="alexm" value="${esc(draft.username || "")}" oninput="updateRegDraft('username', this.value)" required autocomplete="username">
        </div>
        <div class="auth-input-group">
          <label>Email Address</label>
          <input class="auth-input" id="reg-email" type="email" placeholder="alex@example.com" value="${esc(draft.email || "")}" oninput="updateRegDraft('email', this.value)" required autocomplete="email">
        </div>
        <div class="auth-input-group">
          <label>Password (min. 6 characters)</label>
          <input class="auth-input" id="reg-password" type="password" placeholder="••••••••" value="${esc(draft.password || "")}" oninput="updateRegDraft('password', this.value)" required minlength="6" autocomplete="new-password">
        </div>
        <button class="auth-submit-btn" type="submit" ${state.auth.loading ? "disabled" : ""}>
          ${state.auth.loading ? "Creating Account..." : "Create Account"}
        </button>
        <div class="auth-footer-links" style="justify-content:center">
          <button type="button" class="auth-link" onclick="setAuthMode('login')">Already have an account? Sign In</button>
        </div>
      </form>
    `;
  } else if (mode === "claim") {
    content = claimHtml();
  } else if (mode === "link") {
    content = linkGateHtml();
  } else if (mode === "forgot") {
    content = `
      <form class="auth-form" onsubmit="handleForgotPassword(event); return false;">
        <p class="auth-copy">
          Enter your account email. We will email you a temporary password to sign in with. Your current password keeps working until you use it.
        </p>
        <div class="auth-input-group">
          <label>Email Address</label>
          <input class="auth-input" id="forgot-email" type="email" value="${esc(/@/.test(state.auth.identityDraft || "") ? state.auth.identityDraft : "")}" placeholder="your-email@example.com" required autocomplete="email">
        </div>
        <button class="auth-submit-btn" type="submit" ${state.auth.loading ? "disabled" : ""}>
          ${state.auth.loading ? "Sending..." : "Email me a temporary password"}
        </button>
        <div class="auth-footer-links" style="justify-content:center">
          <button type="button" class="auth-link" onclick="setAuthMode('login')">Back to Sign In</button>
        </div>
      </form>
    `;
  } else if (mode === "reset" || mode === "invite") {
    const invite = mode === "invite";
    content = `
      <form class="auth-form" onsubmit="handleResetPassword(event); return false;">
        <p class="auth-copy">
          ${invite ? "Welcome to wourkout. Your coach added you. Choose a password to finish setting up your account." : "Enter your new password below to reset your credentials."}
        </p>
        <div class="auth-input-group">
          <label>New Password (min. 6 characters)</label>
          <input class="auth-input" id="new-password" type="password" placeholder="••••••••" required minlength="6" autocomplete="new-password">
        </div>
        <div class="auth-input-group">
          <label>Confirm New Password</label>
          <input class="auth-input" id="confirm-password" type="password" placeholder="••••••••" required minlength="6" autocomplete="new-password">
        </div>
        <button class="auth-submit-btn" type="submit" ${state.auth.loading ? "disabled" : ""}>
          ${state.auth.loading ? (invite ? "Saving..." : "Resetting...") : (invite ? "Set password and sign in" : "Update Password")}
        </button>
        <div class="auth-footer-links" style="justify-content:center">
          <button type="button" class="auth-link" onclick="setAuthMode('login')">Back to Sign In</button>
        </div>
      </form>
    `;
  }

  const tabsHtml = (mode === "login" || mode === "register") ? `
    <div class="auth-tabs">
      <button type="button" class="auth-tab ${mode === 'login' ? 'active' : ''}" onclick="setAuthMode('login')">Sign In</button>
      <button type="button" class="auth-tab ${mode === 'register' ? 'active' : ''}" onclick="setAuthMode('register')">Sign Up</button>
    </div>
  ` : "";

  return `
    <div class="auth-gate">
      <div class="auth-card">
        <div class="auth-logo">w<span>ourkout</span></div>
        <div class="auth-sub">Athletic Performance & Training Platform</div>
        ${tabsHtml}
        ${errHtml}
        ${succHtml}
        ${googleBtn}
        ${content}
        <div class="auth-footer-links" style="justify-content:center"><a class="auth-link" href="/privacy" target="_blank" rel="noopener">Privacy policy</a></div>
      </div>
    </div>
  `;
}

function syncRegDraftFromDom() {
  if (!state.auth.regDraft) {
    state.auth.regDraft = { name: "", username: "", email: "", password: "" };
  }
  const nameEl = document.getElementById("reg-name");
  const usernameEl = document.getElementById("reg-username");
  const emailEl = document.getElementById("reg-email");
  const passwordEl = document.getElementById("reg-password");
  if (nameEl) state.auth.regDraft.name = nameEl.value;
  if (usernameEl) state.auth.regDraft.username = usernameEl.value;
  if (emailEl) state.auth.regDraft.email = emailEl.value;
  if (passwordEl) state.auth.regDraft.password = passwordEl.value;
}

function updateRegDraft(field, value) {
  if (!state.auth.regDraft) {
    state.auth.regDraft = { name: "", username: "", email: "", password: "" };
  }
  state.auth.regDraft[field] = value;
}

function selectAuthRole(role) {
  syncRegDraftFromDom();
  state.auth.roleChoice = role;
  render();
}

function setAuthMode(mode) {
  syncRegDraftFromDom();
  state.auth.mode = mode;
  state.auth.error = "";
  state.auth.success = "";
  render();
}

async function handleLogin(e) {
  if (e) e.preventDefault();
  const identity = (document.getElementById("auth-identity")?.value || "").trim();
  const password = document.getElementById("auth-password")?.value || "";
  if (!identity || !password) return;
  state.auth.loading = true;
  state.auth.error = "";
  state.auth.success = "";
  render();
  try {
    const data = await api("POST", "/api/auth/login", { email_or_username: identity, identity, password });
    await enterApp(data);
    toast(data.user.password_is_temporary
      ? "Signed in with your temporary password. Choose your own any time under Profile."
      : "Welcome back, " + (data.user.name || data.user.username));
  } catch (err) {
    state.auth.error = err.message || "Failed to sign in";
  } finally {
    state.auth.loading = false;
    render();
  }
}

async function handleRegister(e) {
  if (e) e.preventDefault();
  syncRegDraftFromDom();
  const name = (document.getElementById("reg-name")?.value || state.auth.regDraft?.name || "").trim();
  const username = (document.getElementById("reg-username")?.value || state.auth.regDraft?.username || "").trim();
  const email = (document.getElementById("reg-email")?.value || state.auth.regDraft?.email || "").trim();
  const password = document.getElementById("reg-password")?.value || state.auth.regDraft?.password || "";
  const role = state.auth.roleChoice || "athlete";
  if (!name || !username || !email || !password) return;
  state.auth.loading = true;
  state.auth.error = "";
  state.auth.success = "";
  render();
  try {
    const data = await api("POST", "/api/auth/register", {
      name,
      username,
      email,
      password,
      role,
      title: role === "coach" ? "Coach" : (role === "admin" ? "Administrator" : "Athlete")
    });
    state.auth.regDraft = { name: "", username: "", email: "", password: "" };
    await enterApp(data);
    toast("Account created! Welcome, " + (data.user.name || data.user.username));
  } catch (err) {
    state.auth.error = err.message || "Registration failed";
  } finally {
    state.auth.loading = false;
    render();
  }
}

// ---- Google in the iPhone app ----
// The system's sign-in window shows Google, then hands its answer back to the app alone. What
// comes back is a one-time code, useless without the secret made here (PKCE).
const PHONE_SIGN_IN_SCHEME = "org.ceteasystems.wourkout";
function phoneSignIn() {
  return (inPhoneApp() && window.Capacitor.Plugins && window.Capacitor.Plugins.WourkoutSignIn) || null;
}
function base64Url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function phoneGoogleSignIn(config) {
  const secret = base64Url(crypto.getRandomValues(new Uint8Array(48)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  const ask = new URLSearchParams({
    provider: "google", redirect_to: PHONE_SIGN_IN_SCHEME + "://signed-in",
    code_challenge: base64Url(new Uint8Array(digest)), code_challenge_method: "s256"
  });
  let back;
  try {
    back = await phoneSignIn().open({ url: config.supabase_url + "/auth/v1/authorize?" + ask, scheme: PHONE_SIGN_IN_SCHEME });
  } catch (err) {
    if (err && err.code === "CANCELLED") return;
    throw err;
  }
  const code = new URLSearchParams((String(back.url).split("?")[1] || "").split("#")[0]).get("code");
  if (!code) throw new Error("Google sign-in did not finish. Try again.");
  const res = await fetch(config.supabase_url + "/auth/v1/token?grant_type=pkce", {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: config.supabase_anon_key },
    body: JSON.stringify({ auth_code: code, code_verifier: secret })
  });
  const session = await res.json().catch(() => null);
  if (!res.ok || !session || !session.access_token) throw new Error("Google sign-in did not finish. Try again.");
  await syncSupabaseSession(session.access_token, true);
}
// A login nobody has used here before: it may belong to an account the coach already made under
// another address, so ask before making a second one.
function claimHtml() {
  const busy = state.auth.loading ? "disabled" : "";
  return `
      <form class="auth-form" onsubmit="claimAccount(event); return false;">
        <p class="auth-copy"><b>${esc(state.auth.claimNote || "")}</b> If your coach already set you up, sign in to that account once and we will connect the two.</p>
        <div class="auth-input-group">
          <label>Username or Email</label>
          <input class="auth-input" id="claim-identity" value="${esc(state.auth.identityDraft || "")}" oninput="state.auth.identityDraft=this.value" autocomplete="username" autocapitalize="none" required>
        </div>
        <div class="auth-input-group">
          <label>Password</label>
          <input class="auth-input" id="claim-password" type="password" autocomplete="current-password" required>
        </div>
        <button class="auth-submit-btn" type="submit" ${busy}>${state.auth.loading ? "Connecting..." : "Connect and sign in"}</button>
        <div class="auth-footer-links">
          <button type="button" class="auth-link" onclick="setAuthMode('forgot')">Forgot password?</button>
          <button type="button" class="auth-link" ${busy} onclick="claimNewAccount()">I am new, create an account</button>
        </div>
        <div class="auth-footer-links" style="justify-content:center"><button type="button" class="auth-link" onclick="dropClaim()">Back to Sign In</button></div>
      </form>
    `;
}
function dropClaim() {
  state.auth.claimToken = null;
  setAuthMode("login");
}
async function claimAccount(e) {
  if (e) e.preventDefault();
  if (state.auth.loading) return;
  const identifier = (document.getElementById("claim-identity")?.value || "").trim();
  const password = document.getElementById("claim-password")?.value || "";
  state.auth.loading = true;
  state.auth.error = "";
  render();
  try {
    const data = await api("POST", "/api/auth/link-supabase", { access_token: state.auth.claimToken, identifier, password });
    state.auth.claimToken = null;
    await enterApp(data);
    toast("Connected. Next time, just use Google.");
  } catch (err) {
    // Google's answer lasts an hour. After that it has to be asked again.
    if (err.status === 410) { state.auth.claimToken = null; state.auth.mode = "login"; }
    state.auth.error = err.message || "That did not work. Try again.";
  } finally {
    state.auth.loading = false;
    render();
  }
}
function claimNewAccount() {
  if (state.auth.loading) return;
  return syncSupabaseSession(state.auth.claimToken);
}

async function handleGoogleLogin() {
  if (state.auth.loading) return;
  state.auth.error = "";
  try {
    // The settings can fail to load when the page opens on a weak connection, so ask again here.
    if (!state.auth.config.supabase_url) await loadAuthConfig();
    const config = state.auth.config;
    if (!config.allow_google_oauth) {
      throw new Error("Google sign-in is not available right now. Sign in with your email and password.");
    }
    if (phoneSignIn()) { await phoneGoogleSignIn(config); return; }
    noteAppSignIn();
    const redirectTo = window.location.origin + window.location.pathname;
    if (window.supabaseClient) {
      const { error } = await window.supabaseClient.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo }
      });
      if (error) throw error;
    } else {
      // The Supabase script did not load (a content blocker, or its host is down). This is the
      // same address it would have opened.
      window.location.assign(config.supabase_url + "/auth/v1/authorize?" + new URLSearchParams({ provider: "google", redirect_to: redirectTo }));
    }
  } catch (err) {
    state.auth.error = isOffline(err) ? OFFLINE_MESSAGE : (err.message || "Google sign in error");
    render();
  }
}

async function syncSupabaseSession(accessToken, askFirst) {
  state.auth.loading = true;
  state.auth.error = "";
  render();
  try {
    const data = await api("POST", "/api/auth/sync-supabase", {
      access_token: accessToken,
      role: state.auth.roleChoice || "athlete",
      ask_first: !!askFirst
    });
    state.auth.claimToken = null;
    const sheet = inAppSignInSheet();
    await enterApp(data);
    if (sheet) state.auth.returnToApp = true;
    else toast("Welcome, " + (data.user.name || data.user.username));
  } catch (err) {
    if (askFirst && err.status === 409) {
      state.auth.claimToken = accessToken;
      state.auth.claimNote = err.message;
      state.auth.mode = "claim";
      return;
    }
    state.auth.error = err.message || "Failed to sync with Supabase session";
  } finally {
    state.auth.loading = false;
    render();
  }
}

async function handleForgotPassword(e) {
  if (e) e.preventDefault();
  const email = (document.getElementById("forgot-email")?.value || "").trim();
  if (!email) return;
  state.auth.loading = true;
  state.auth.error = "";
  state.auth.success = "";
  render();
  try {
    // wourkout's own email. Supabase only knows some of the accounts, and says nothing about the rest.
    const sent = await api("POST", "/api/auth/reset-password-request", { email });
    state.auth.success = sent.message;
    state.auth.identityDraft = email;
    state.auth.mode = state.auth.claimToken ? "claim" : "login";
  } catch (err) {
    state.auth.error = err.message || "Could not send that email. Try again in a few minutes.";
  } finally {
    state.auth.loading = false;
    render();
  }
}

async function handleResetPassword(e) {
  if (e) e.preventDefault();
  const pwd = document.getElementById("new-password")?.value || "";
  const confirm = document.getElementById("confirm-password")?.value || "";
  if (!pwd || !confirm) return;
  if (pwd !== confirm) {
    state.auth.error = "Passwords do not match";
    render();
    return;
  }
  state.auth.loading = true;
  state.auth.error = "";
  state.auth.success = "";
  render();
  try {
    const token = state.auth.resetToken || "";
    // The sign-in form checks wourkout's own copy of the password, so that is the one to set.
    // The emailed link's token proves who this is.
    await api("POST", "/api/auth/reset-password", { token: token || "mock-token", new_password: pwd });
    // Keep Supabase's copy in step too, for anything that signs in through it.
    if (window.supabaseClient && window.supabaseClient.auth) {
      try { await window.supabaseClient.auth.updateUser({ password: pwd }); } catch (_) { /* the app's own password is set */ }
    }
    state.auth.resetToken = null;
    if (token) {
      state.auth.loading = false;
      state.auth.mode = "login";
      await syncSupabaseSession(token);
      if (state.auth.isAuthenticated) return;
    }
    state.auth.success = "Password updated successfully! Please sign in.";
    state.auth.mode = "login";
  } catch (err) {
    state.auth.error = err.message || "Failed to update password";
  } finally {
    state.auth.loading = false;
    render();
  }
}

// A patient's emailed link. It signs them in with no password, for as long as the link lasts.
// The link is kept on this device only so that, once it has run out, they can ask for a new one
// to be emailed without having to find the old email.
const LINK_KEY = "wourkout_link";
function storedLink() {
  try { return localStorage.getItem(LINK_KEY) || ""; } catch (err) { return ""; }
}
function forgetLink() {
  try { localStorage.removeItem(LINK_KEY); } catch (err) { /* ignore */ }
}
function showLinkGate(token, expired, message) {
  state.auth.isAuthenticated = false;
  state.auth.mode = "link";
  state.auth.error = "";
  state.auth.success = "";
  state.auth.link = { token, expired: !!expired, message: message || "", sending: false, sent: false };
}
// Where a link lands: the day it names (a reminder's), else today's workout, else the next one
// coming up. Empty when nothing is scheduled, which leaves the schedule showing.
function linkLandingDate(wanted) {
  const has = (date) => { const day = savedDay(date); return !!(day && (day.items || []).length); };
  if (/^\d{4}-\d{2}-\d{2}$/.test(wanted || "") && has(wanted)) return wanted;
  if (has(APP_TODAY)) return APP_TODAY;
  const end = (state.myRange && state.myRange.end) || addDays(APP_TODAY, 28);
  for (let date = addDays(APP_TODAY, 1); date <= end; date = addDays(date, 1)) if (has(date)) return date;
  return "";
}
async function signInWithLink(token, day) {
  let res = null;
  let payload = null;
  try {
    res = await fetch("/api/auth/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
    try { payload = await res.json(); } catch (err) { payload = null; }
  } catch (err) {
    showLinkGate(token, false, OFFLINE_MESSAGE);
    return false;
  }
  if (!res.ok || !payload || !payload.access_token) {
    showLinkGate(token, res.status === 410, (payload && payload.detail) || "This link does not work. Ask your coach or physio to send a new one.");
    return false;
  }
  try { localStorage.setItem(LINK_KEY, token); } catch (err) { /* private mode */ }
  await enterApp(payload);
  // Straight to the workout, ready to log. The schedule is one tap back for any other day.
  if (state.role === "athlete" && state.view === "mine") {
    const date = linkLandingDate(day);
    if (date) await openAthleteDay(date);
  }
  return true;
}
async function requestNewLink() {
  const link = state.auth.link;
  if (!link || link.sending || link.sent) return;
  link.sending = true;
  render();
  try {
    const res = await api("POST", "/api/auth/link/renew", { token: link.token, redirect_to: inviteRedirect() });
    link.sent = true;
    link.message = (res && res.message) || "If that link was yours, a new one is on its way to your email.";
  } catch (err) {
    link.message = isOffline(err) ? OFFLINE_MESSAGE : (err.message || "Could not send a new link. Try again.");
  }
  link.sending = false;
  render();
}
function linkGateHtml() {
  const link = state.auth.link || {};
  return `<div class="auth-form">
      <p class="auth-link-note">${esc(link.message || "This link has expired.")}</p>
      ${link.expired && !link.sent ? `<button class="auth-submit-btn" type="button" ${link.sending ? "disabled" : ""} onclick="requestNewLink()">${link.sending ? "Sending…" : "Email me a new link"}</button>` : ""}
      <div class="auth-footer-links" style="justify-content:center">
        <button type="button" class="auth-link" onclick="setAuthMode('login')">Sign in with a password instead</button>
      </div>
    </div>`;
}
function handleLogout(reason) {
  localStorage.removeItem("wourkout_token");
  localStorage.removeItem("wourkout_token_at");
  localStorage.removeItem(APP_SIGN_IN_KEY);
  // Signing out on purpose also stops this phone sending. A session that ran out does not.
  if (!reason) stopPhoneHealth();
  state.health = freshHealth();
  // Someone who came in by link and whose session has ended is offered a new link, not a
  // password box. Signing out on purpose forgets the link.
  const lapsedLink = reason ? storedLink() : "";
  if (!reason) forgetLink();
  state.auth.returnToApp = false;
  state.auth.token = null;
  state.auth.user = null;
  state.auth.isAuthenticated = false;
  state.auth.mode = "login";
  state.auth.error = reason || "";
  state.auth.success = "";
  state.serverUserId = null;
  stopNotifications();
  reloadNotes();
  state.myNotes.items = [];
  state.coachNotes.items = [];
  state.replyDrafts = {};
  state.notifPrefs = null;
  if (window.supabaseClient) {
    try { window.supabaseClient.auth.signOut(); } catch (_) {}
  }
  if (lapsedLink) {
    showLinkGate(lapsedLink, true, "Your link has expired. We can email you a new one.");
    render();
    return;
  }
  if (reason) toast(reason);
  render();
}

const OFFLINE_MESSAGE = "Could not reach wourkout. Check your connection and try again.";
// fetch rejects with a TypeError when no answer came back at all.
function isOffline(err) {
  return !!err && err.name === "TypeError";
}
async function loadAuthConfig() {
  const config = await api("GET", "/api/auth/config");
  state.auth.config = config;
  if (!window.supabaseClient && window.supabase && config.supabase_url && config.supabase_anon_key) {
    window.supabaseClient = window.supabase.createClient(config.supabase_url, config.supabase_anon_key);
  }
}
async function initAuth() {
  // A key once typed into the old Google sign-in dialog must not replace the real one.
  localStorage.removeItem("wourkout_supabase_anon_key");
  try {
    await loadAuthConfig();
  } catch (e) {
    console.warn("Could not load auth config:", e);
  }

  // Handle URL hash fragments (Supabase OAuth callbacks & Password Reset recovery)
  if (window.location.hash) {
    const hashParams = new URLSearchParams(window.location.hash.slice(1));
    const accessToken = hashParams.get("access_token");
    const type = hashParams.get("type");
    if ((type === "recovery" || type === "invite") && accessToken) {
      // An invite link from a coach and a reset link both land here to choose a password.
      state.auth.mode = type === "invite" ? "invite" : "reset";
      state.auth.resetToken = accessToken;
      history.replaceState(null, "", window.location.pathname + window.location.search);
      render();
      return;
    } else if (accessToken) {
      history.replaceState(null, "", window.location.pathname + window.location.search);
      await syncSupabaseSession(accessToken);
      return;
    } else if (hashParams.get("error") || hashParams.get("error_code")) {
      // An emailed link that ran out, or that a mail scanner opened first. Say so, and offer a way in.
      history.replaceState(null, "", window.location.pathname + window.location.search);
      if (!localStorage.getItem("wourkout_token")) {
        state.auth.mode = "forgot";
        state.auth.error = "That link has run out or was already used. Enter your email to be sent a temporary password.";
        render();
        return;
      }
    }
  }

  // A link from an email signs its owner in, whoever was signed in on this device before.
  const linkToken = new URLSearchParams(window.location.search || "").get("link");
  if (linkToken) {
    const rest = new URLSearchParams(window.location.search);
    const linkDay = rest.get("day") || "";
    rest.delete("link");
    rest.delete("day");
    const query = rest.toString();
    history.replaceState(null, "", window.location.pathname + (query ? "?" + query : ""));
    state.auth.token = null;
    await signInWithLink(linkToken, linkDay);
    render();
    return;
  }

  await resumeStoredSession();
  render();
  watchForAppSignIn();
}
// Sign in with the token this device already holds, if it has one.
async function resumeStoredSession() {
  const token = localStorage.getItem("wourkout_token");
  if (!token) return false;
  state.auth.token = token;
  try {
    const me = await api("GET", "/api/auth/me");
    state.auth.isAuthenticated = true;
    renewSession();
    land(me);
    if (!me.needs_onboarding) {
      if (state.role === "athlete") {
        await loadMySchedule();
        await loadOwnJournal();
      } else {
        await loadGymContext();
        applyBuildQuery();
      }
    }
    return true;
  } catch (err) {
    console.warn("Could not resume the session:", err);
    // A refused token is already cleared by api(). Anything else, such as a dropped connection,
    // keeps it so the next visit is still signed in.
    if (localStorage.getItem("wourkout_token")) {
      state.auth.error = isOffline(err) ? OFFLINE_MESSAGE : "Could not open your account. Reload the page to try again.";
    }
    state.auth.token = null;
    state.auth.user = null;
    state.auth.isAuthenticated = false;
    return false;
  }
}
// Google sign-in from the home screen app. An iPhone shows Google in a sheet over the app and
// finishes the sign-in inside that sheet, leaving the app underneath on its sign-in screen.
// The app notes that it sent the athlete off to Google, the sheet then tells them to close it,
// and the app picks up the finished sign-in from the storage the two share.
const APP_SIGN_IN_KEY = "wourkout_app_sign_in";
const APP_SIGN_IN_WINDOW_MS = 15 * 60 * 1000;
function appSignInPending() {
  try {
    const at = +localStorage.getItem(APP_SIGN_IN_KEY) || 0;
    return at > 0 && Date.now() - at < APP_SIGN_IN_WINDOW_MS;
  } catch (e) { return false; }
}
function noteAppSignIn() {
  if (!isInstalledApp()) return;
  try { localStorage.setItem(APP_SIGN_IN_KEY, String(Date.now())); } catch (e) { /* ignore */ }
  watchForAppSignIn();
}
async function adoptAppSignIn() {
  if (adoptAppSignIn.busy || !isInstalledApp()) return false;
  if (state.auth.isAuthenticated) return false;
  let token = null;
  try { token = localStorage.getItem("wourkout_token"); } catch (e) { return false; }
  if (!token) return false;
  adoptAppSignIn.busy = true;
  try {
    const ok = await resumeStoredSession();
    if (ok) {
      try { localStorage.removeItem(APP_SIGN_IN_KEY); } catch (e) { /* ignore */ }
      state.auth.error = "";
    }
    render();
    return ok;
  } finally {
    adoptAppSignIn.busy = false;
  }
}
function watchForAppSignIn() {
  if (watchForAppSignIn.timer || !isInstalledApp() || state.auth.isAuthenticated || !appSignInPending()) return;
  watchForAppSignIn.timer = setInterval(() => {
    if (state.auth.isAuthenticated || !appSignInPending()) {
      clearInterval(watchForAppSignIn.timer);
      watchForAppSignIn.timer = null;
      return;
    }
    adoptAppSignIn();
  }, 1500);
}
// True in the sheet: the sign-in was started from the home screen app, and this is not it.
function inAppSignInSheet() {
  return !isInstalledApp() && appSignInPending();
}
function appSignInDoneHtml() {
  return `<div class="auth-gate"><div class="auth-card app-return">
    <div class="auth-logo">w<span>ourkout</span></div>
    <div class="app-return-tick" aria-hidden="true">✓</div>
    <h2>You are signed in</h2>
    <p>Close this window to go back to the app: tap <b>✕</b> or <b>Done</b> in the top corner.</p>
    <button type="button" class="auth-link" onclick="stayInSignInSheet()">Keep using this window instead</button>
  </div></div>`;
}
function stayInSignInSheet() {
  try { localStorage.removeItem(APP_SIGN_IN_KEY); } catch (e) { /* ignore */ }
  state.auth.returnToApp = false;
  render();
}

window.saveInfo = saveInfo;
window.openInstallHelp = openInstallHelp;
window.shiftMine = shiftMine;
window.shiftEntryMonth = shiftEntryMonth;
window.setMineMode = setMineMode;
window.mineToday = mineToday;
window.dismissInstallBanner = dismissInstallBanner;
window.runInstallPrompt = runInstallPrompt;
window.addEventListener("beforeinstallprompt", (ev) => {
  ev.preventDefault();
  installPromptEvent = ev;
  if (state.modal && state.modal.type === "install") render();
});
window.addEventListener("appinstalled", () => { installPromptEvent = null; });
window.stayInSignInSheet = stayInSignInSheet;
window.addEventListener("storage", (ev) => { if (!ev.key || ev.key === "wourkout_token") adoptAppSignIn(); });
window.addEventListener("focus", () => adoptAppSignIn());
window.addEventListener("pageshow", () => adoptAppSignIn());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") { appHiddenAt = Date.now(); return; }
  adoptAppSignIn();
  appResumed();
});
window.addItem = addItem;
window.snapshot = snapshot;
window.toast = toast;
window.renderLoginGate = renderLoginGate;
window.setAuthMode = setAuthMode;
window.selectAuthRole = selectAuthRole;
window.updateRegDraft = updateRegDraft;
window.handleLogin = handleLogin;
window.handleRegister = handleRegister;
window.handleGoogleLogin = handleGoogleLogin;
window.handleForgotPassword = handleForgotPassword;
window.handleResetPassword = handleResetPassword;
window.handleLogout = handleLogout;
window.switchRole = switchRole;
window.addCoach = addCoach;
window.removeCoach = removeCoach;
window.createJoinCode = createJoinCode;
window.createLedGroup = createLedGroup;
window.addAthleteToGroup = addAthleteToGroup;
window.removeAthleteFromGroup = removeAthleteFromGroup;
window.assignCalendar = assignCalendar;
window.addCalendar = addCalendar;
window.editCalendar = editCalendar;
Object.assign(window, { openRecurring, newRecurring, editRecurring, closeRecurringForm, saveRecurring, askStopRecurring });
window.askDeleteCalendar = askDeleteCalendar;
window.deleteCalendar = deleteCalendar;
window.openAthleteInBuild = openAthleteInBuild;
window.openAthleteCalendar = openAthleteCalendar;
window.saveSessionDuration = saveSessionDuration;
window.toggleBuildPanel = toggleBuildPanel;
window.addLibraryExercise = addLibraryExercise;
window.startGoal = startGoal;
window.editServerGroup = editServerGroup;
window.deleteServerGroup = deleteServerGroup;
window.deleteServerJoinCode = deleteServerJoinCode;
window.newCalendarCode = newCalendarCode;
window.copyText = copyText;
window.sendAthleteNote = sendAthleteNote;
window.redeemCode = redeemCode;
window.createGym = createGym;
window.deleteGoalRecord = deleteGoalRecord;
window.filterGoalsAthlete = filterGoalsAthlete;
window.toggleAttendance = toggleAttendance;
window.loadCalendarSchedule = loadCalendarSchedule;

// ---------------------------------------------------------------------------
// Exercise history, the exercise journal, and exercise feedback (the athlete's logging screen)
// ---------------------------------------------------------------------------
function fmtStamp(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
// Whose sets the logging screen is showing: the athlete's own, or the athlete a coach picked.
function entryPersonServerId() {
  if (state.role === "athlete") return state.serverUserId || null;
  const person = ATHLETES.find((a) => a.id === state.entryAthlete) || null;
  return person && person.serverId ? person.serverId : null;
}
function sessionExerciseNote(weId) {
  const notes = (state.openSession && state.openSession.exercise_notes) || [];
  const row = notes.find((n) => n.workout_exercise_id === weId);
  return row ? row.body || "" : "";
}
// Under an exercise's sets: a note for next time, and a button for every earlier day.
function exerciseThreadCount(weId) {
  const rows = (state.openSession && state.openSession.exercise_threads) || [];
  const row = rows.find((r) => r.workout_exercise_id === weId);
  return row ? row.count : 0;
}
// Under an exercise: buttons, not boxes. Journal is the athlete's own notes on the exercise,
// kept with its history. Feedback is a thread with the coach, who is told and can reply.
function entryExtrasHtml(it) {
  if (!it || it.type === "questionnaire" || it.type === "note" || it.type === "rest" || it.type === "break" || it.type === "video") return "";
  const canWrite = !!(it.weId && state.openSession && (state.role === "athlete" || state.coachSessionFor));
  const name = esc(it.name || "");
  let buttons = "";
  if (canWrite) {
    const noted = !!sessionExerciseNote(it.weId);
    const count = exerciseThreadCount(it.weId);
    buttons += `<button type="button" class="ex-history-btn${noted ? " has" : ""}" data-name="${name}" title="${noted ? "Your notes on this exercise today" : "Write a note on this exercise for yourself"}" onclick="openExerciseJournal(${it.weId}, this.dataset.name)">✎ Journal${noted ? `<i class="ex-dot" aria-label="has a note"></i>` : ""}</button>`;
    buttons += `<button type="button" class="ex-history-btn${count ? " has" : ""}" data-name="${name}" title="${state.role === "athlete" ? "Ask your coach or tell them something about this exercise" : "Messages with the athlete about this exercise"}" onclick="openExerciseFeedback(${it.weId}, this.dataset.name)">✉ Feedback${count ? `<i class="ex-count" aria-label="${count} message${count === 1 ? "" : "s"}">${count}</i>` : ""}</button>`;
  }
  if (it.exerciseId) buttons += `<button type="button" class="ex-history-btn" onclick="openExerciseHistory(${Number(it.exerciseId)})">↺ History</button>`;
  return buttons ? `<div class="entry-extras">${buttons}</div>` : "";
}
function openExerciseJournal(weId, name) {
  if (!state.openSession) return;
  state.modal = { type: "ex-journal", weId, name: name || "", text: sessionExerciseNote(weId) };
  state.pendingFocus = "ex-journal";
  render();
}
async function saveExerciseJournal() {
  const m = state.modal;
  if (!m || m.type !== "ex-journal") return;
  state.modal = null;
  await saveExerciseNote(m.weId, m.text);
  render();
}
function exerciseJournalHtml(m) {
  const close = `state.modal=null;render()`;
  const sub = state.role === "athlete"
    ? "Your own notes on this exercise for today: how it felt, what to change, what to remember. They show when you open its History. Your coach can read them, but is not notified."
    : "The athlete's notes on this exercise for this day. They show in its History.";
  return `<div class="modal-back" onclick="if(event.target===this){${close}}"><div class="modal hx-modal" role="dialog" aria-label="Journal">
    <h3>Journal · ${esc(m.name || "Exercise")}</h3>
    <div class="modal-sub sub">${sub}</div>
    <div class="modal-body"><textarea class="ex-pop-text" rows="5" maxlength="2000" data-focus="ex-journal" aria-label="Journal note on ${esc(m.name || "this exercise")}" placeholder="How it felt, what to change, what to remember." oninput="state.modal.text=this.value">${esc(m.text || "")}</textarea></div>
    <div class="modal-foot ex-pop-foot"><button type="button" onclick="${close}">Cancel</button><button class="primary" type="button" onclick="saveExerciseJournal()">Save</button></div>
  </div></div>`;
}
async function openExerciseFeedback(weId, name) {
  const session = state.openSession;
  if (!session) return;
  state.modal = { type: "ex-feedback", weId, sessionId: session.id, name: name || "", loading: true, messages: [], draft: "", error: "" };
  state.pendingFocus = "ex-feedback";
  render();
  const mine = () => state.modal && state.modal.type === "ex-feedback" && state.modal.weId === weId && state.modal.sessionId === session.id;
  try {
    const res = await api("GET", "/api/sessions/" + session.id + "/messages?workout_exercise_id=" + weId);
    if (!mine()) return;
    state.modal.messages = res.messages || [];
  } catch (err) {
    console.error(err);
    if (!mine()) return;
    state.modal.error = isOffline(err) ? OFFLINE_MESSAGE : (err.message || "Could not load the messages");
  }
  state.modal.loading = false;
  render();
}
async function sendExerciseFeedback(ev) {
  if (ev) ev.preventDefault();
  const m = state.modal;
  if (!m || m.type !== "ex-feedback" || m.sending) return;
  const text = String(m.draft || "").trim();
  if (!text) return;
  m.sending = true;
  try {
    const res = await api("POST", "/api/sessions/" + m.sessionId + "/messages", { body: text, workout_exercise_id: m.weId });
    m.messages = res.messages || [];
    m.draft = "";
    const session = state.openSession;
    if (session && session.id === m.sessionId) {
      session.exercise_threads = (session.exercise_threads || []).filter((r) => r.workout_exercise_id !== m.weId)
        .concat([{ workout_exercise_id: m.weId, count: m.messages.length }]);
    }
    reloadNotes();
    toast(state.role === "athlete" ? "Sent to your coach" : "Reply sent");
  } catch (err) {
    console.error(err);
    toast(isOffline(err) ? "Not sent: " + OFFLINE_MESSAGE : (err.message || "That message was not sent"));
  }
  m.sending = false;
  if (state.modal === m) state.pendingFocus = "ex-feedback";
  render();
}
function exerciseFeedbackHtml(m) {
  const close = `state.modal=null;render()`;
  const athleteSide = state.role === "athlete";
  const sub = athleteSide
    ? "Questions or feedback about this exercise for your coach. They are notified and can reply here."
    : "Messages with the athlete about this exercise. They are notified when you reply.";
  let body = "";
  if (m.loading) body = `<p class="hx-empty">Loading…</p>`;
  else if (m.error) body = `<p class="hx-empty">${esc(m.error)}</p>`;
  else if (!m.messages.length) body = `<p class="hx-empty">${athleteSide ? "Nothing sent yet." : "No messages on this exercise yet."}</p>`;
  else body = `<div class="nt-thread">${messagesHtml(m.messages)}</div>`;
  const label = athleteSide ? "Message your coach" : "Write to the athlete";
  return `<div class="modal-back" onclick="if(event.target===this){${close}}"><div class="modal hx-modal" role="dialog" aria-label="Feedback">
    <h3>Feedback · ${esc(m.name || "Exercise")}</h3>
    <div class="modal-sub sub">${sub}</div>
    <div class="modal-body hx-body">${body}</div>
    <form class="ex-pop-send" onsubmit="sendExerciseFeedback(event); return false;">
      <textarea class="ex-pop-text" rows="3" maxlength="2000" data-focus="ex-feedback" data-keep aria-label="${label}" placeholder="${label}" oninput="state.modal.draft=this.value">${esc(m.draft || "")}</textarea>
      <div class="modal-foot ex-pop-foot"><button type="button" onclick="${close}">Close</button><button class="primary" type="submit"${m.sending ? " disabled" : ""}>Send</button></div>
    </form>
  </div></div>`;
}
async function saveExerciseNote(weId, value) {
  const session = state.openSession;
  if (!session) return;
  const text = String(value || "").trim();
  if (text === sessionExerciseNote(weId)) return;
  const before = session.exercise_notes || [];
  session.exercise_notes = before.filter((n) => n.workout_exercise_id !== weId).concat(text ? [{ workout_exercise_id: weId, body: text }] : []);
  try {
    const saved = await api("PUT", "/api/sessions/" + session.id + "/exercise-notes", { workout_exercise_id: weId, body: text });
    const now = session.exercise_notes || [];
    session.exercise_notes = now.filter((n) => n.workout_exercise_id !== weId).concat(saved && saved.body ? [{ workout_exercise_id: weId, body: saved.body }] : []);
    state.myNotes.at = 0;
    state.coachNotes.at = 0;
    toast(text ? "Note saved" : "Note cleared");
  } catch (err) {
    console.error(err);
    session.exercise_notes = before;
    toast(isOffline(err) ? "Not saved: " + OFFLINE_MESSAGE : (err.message || "That note was not saved"));
  }
  render();
}
async function openExerciseHistory(exerciseId) {
  const userId = entryPersonServerId();
  state.modal = { type: "ex-history", exerciseId, loading: true, data: null, error: "" };
  render();
  const mine = () => state.modal && state.modal.type === "ex-history" && state.modal.exerciseId === exerciseId;
  try {
    const query = "?exercise_id=" + exerciseId + (state.role !== "athlete" && userId ? "&user_id=" + userId : "");
    const data = await api("GET", "/api/exercise-history" + query);
    if (!mine()) return;
    state.modal.data = data;
  } catch (err) {
    console.error(err);
    if (!mine()) return;
    state.modal.error = isOffline(err) ? OFFLINE_MESSAGE : (err.message || "Could not load the history");
  }
  state.modal.loading = false;
  render();
}
function historySetText(set, unit) {
  const entered = set.entered || {};
  const parts = [];
  if (set.weight > 0) parts.push(fmtLoad(set.weight) + " " + unit);
  if (set.reps > 0) parts.push(set.weight > 0 ? "× " + fmtLoad(set.reps) : fmtLoad(set.reps) + " reps");
  if (entered.time) parts.push(entered.time + "s");
  if (entered.distance) parts.push(entered.distance + " " + distanceAbbr(entryDistanceUnit()));
  if (!parts.length) return set.completed ? "Done" : "";
  return parts.join(" ");
}
function exerciseHistoryHtml(m) {
  const data = m.data;
  const close = `state.modal=null;render()`;
  let body = "";
  if (m.loading) body = `<p class="hx-empty">Loading…</p>`;
  else if (m.error) body = `<p class="hx-empty">${esc(m.error)}</p>`;
  else if (!data || !data.entries.length) body = `<p class="hx-empty">Nothing logged for this exercise yet. Once sets are logged, each day shows here with its weights and note.</p>`;
  else {
    const unit = data.load_unit || "kg";
    body = data.entries.map((entry) => {
      const sets = entry.sets.map((set) => {
        const text = historySetText(set, unit);
        return text ? `<li><span>Set ${set.set_number}</span><b>${esc(text)}</b></li>` : "";
      }).join("");
      return `<section class="hx-day">
        <div class="hx-day-h"><b>${esc(fmtShortDate(entry.date))}</b><span>${esc(entry.workout_title || "")}</span></div>
        ${sets ? `<ul class="hx-sets">${sets}</ul>` : `<p class="hx-none">No sets logged.</p>`}
        ${entry.note ? `<blockquote class="hx-note"><span>Note</span>${esc(entry.note)}</blockquote>` : ""}
      </section>`;
    }).join("");
  }
  const who = data && state.role !== "athlete" && data.user_name ? " · " + data.user_name : "";
  return `<div class="modal-back" onclick="if(event.target===this){${close}}"><div class="modal hx-modal" role="dialog" aria-label="Exercise history">
    <h3>${esc((data && data.exercise_name) || "History")}</h3>
    <div class="modal-sub sub">Every day this was logged, newest first${esc(who)}.</div>
    <div class="modal-body hx-body">${body}</div>
    <div class="modal-foot"><button class="full primary" type="button" onclick="${close}">Close</button></div>
  </div></div>`;
}

// ---------------------------------------------------------------------------
// Notes: exercise journals, feedback on an exercise, the thread on a workout, and journal entries.
// A coach reads their athletes'. An athlete reads their own, with the coach's replies.
// ---------------------------------------------------------------------------
const NOTES_FRESH_MS = 30000;
function wantNotes(store, url) {
  const box = state[store];
  if (box.loading || (box.at && Date.now() - box.at < NOTES_FRESH_MS)) return;
  box.loading = true;
  api("GET", url)
    .then((items) => { box.items = items || []; box.error = false; })
    .catch((err) => { console.error(err); box.error = true; })
    .then(() => { box.loading = false; box.at = Date.now(); box.loaded = true; renderSoon(); });
}
function wantMyNotes() { wantNotes("myNotes", "/api/notes/feed?mine=true"); }
function wantCoachNotes() { wantNotes("coachNotes", "/api/notes/feed"); }
function reloadNotes() {
  state.myNotes.at = 0;
  state.coachNotes.at = 0;
  state.panelNotes = { key: "", loading: false, items: [] };
}
// A thread is the one on a workout (kind "workout") or the Feedback on one exercise in it.
function threadItemId(sessionId, weId) {
  return weId ? "f" + sessionId + "-" + weId : "s" + sessionId;
}
function threadDraftKey(sessionId, weId) {
  return weId ? sessionId + ":" + weId : String(sessionId);
}
function threadFor(sessionId, weId) {
  const id = threadItemId(sessionId, weId);
  const stores = [state.myNotes.items, state.coachNotes.items, state.panelNotes.items];
  for (let i = 0; i < stores.length; i++) {
    const found = (stores[i] || []).find((item) => item.id === id);
    if (found) return found;
  }
  return null;
}
function myThreadForWorkout(workoutId) {
  return (state.myNotes.items || []).find((item) => item.kind === "workout" && item.workout_id === workoutId) || null;
}
function messagesHtml(messages) {
  return (messages || []).map((m) => {
    const name = m.mine ? "You" : (m.author_name || (m.from_athlete ? "Athlete" : "Coach"));
    return `<div class="nt-msg${m.mine ? " mine" : ""}${m.from_athlete ? "" : " coach"}">
      <div class="nt-msg-h"><b>${esc(name)}</b>${m.from_athlete ? "" : `<i>Coach</i>`}<span>${esc(fmtStamp(m.at))}</span></div>
      <div class="nt-msg-b">${esc(m.body)}</div>
    </div>`;
  }).join("");
}
function replyBoxHtml(sessionId, label, weId) {
  const key = threadDraftKey(sessionId, weId);
  const draft = state.replyDrafts[key] || "";
  return `<form class="nt-reply" onsubmit="sendThreadReply(event, ${sessionId}, ${weId || 0}); return false;">
    <textarea rows="1" maxlength="2000" data-focus="reply-${key}" data-keep aria-label="${esc(label)}" placeholder="${esc(label)}" oninput="state.replyDrafts['${key}']=this.value">${esc(draft)}</textarea>
    <button type="submit" class="nt-send">Send</button>
  </form>`;
}
function threadHtml(item) {
  const label = state.role === "athlete" ? "Message your coach" : "Reply to " + (item.user_name || "the athlete");
  return `<div class="nt-thread">${messagesHtml(item.messages)}${replyBoxHtml(item.session_id, label, item.workout_exercise_id)}</div>`;
}
function applyThread(sessionId, weId, messages) {
  const id = threadItemId(sessionId, weId);
  let found = false;
  [state.myNotes.items, state.coachNotes.items, state.panelNotes.items].forEach((items) => {
    (items || []).forEach((item) => {
      if (item.id !== id) return;
      found = true;
      item.messages = messages;
      if (messages.length) { item.body = messages[0].body; item.at = messages[messages.length - 1].at; }
    });
  });
  // A thread that was not on screen yet (the first reply to a note) arrives with the next read.
  if (!found) reloadNotes();
}
async function sendThreadReply(ev, sessionId, weId) {
  if (ev) ev.preventDefault();
  const key = threadDraftKey(sessionId, weId);
  const text = String(state.replyDrafts[key] || "").trim();
  if (!text) return;
  try {
    const body = weId ? { body: text, workout_exercise_id: weId } : { body: text };
    const res = await api("POST", "/api/sessions/" + sessionId + "/messages", body);
    delete state.replyDrafts[key];
    applyThread(sessionId, weId, res.messages || []);
    toast(state.role === "athlete" ? "Sent to your coach" : "Reply sent");
  } catch (err) {
    console.error(err);
    toast(isOffline(err) ? "Not sent: " + OFFLINE_MESSAGE : (err.message || "That message was not sent"));
  }
  render();
}
// One note, on a light page: who, when, what it is about, and the text or the thread.
function noteCardHtml(item, forAthlete) {
  let about = "";
  let badge = "";
  if (item.kind === "exercise") { about = item.exercise_name + (item.workout_title ? " · " + item.workout_title : ""); badge = `<span class="ui-badge blue">Exercise journal</span>`; }
  else if (item.kind === "feedback") { about = item.exercise_name + (item.workout_title ? " · " + item.workout_title : ""); badge = `<span class="ui-badge green">Feedback</span>`; }
  else if (item.kind === "workout") { about = item.workout_title || "Workout"; badge = `<span class="ui-badge green">Message</span>`; }
  else { about = item.title || "Journal entry"; badge = `<span class="ui-badge">Journal</span>${item.shared ? "" : ` <span class="ui-badge amber" title="Only you can see this">Private</span>`}`; }
  const body = item.kind === "workout" || item.kind === "feedback"
    ? threadHtml(item)
    : (item.body ? `<blockquote class="ui-quote">${esc(item.body)}</blockquote>` : "");
  return `<article class="ui-feed-row nt-card">
    ${forAthlete ? "" : uiAvatar(item.user_name || "Athlete")}
    <div class="ui-feed-main">
      <div class="ui-feed-top">${forAthlete ? "" : `<b>${esc(item.user_name || "Athlete")}</b>`}<span class="${forAthlete ? "nt-about" : "muted"}">${esc(about)}</span><span class="ui-feed-date">${item.date ? esc(fmtShortDate(item.date)) : ""}</span></div>
      <div class="ui-inline" style="margin-top:6px">${badge}</div>
      ${body}
    </div>
  </article>`;
}
function notesFeedView() {
  wantCoachNotes();
  const box = state.coachNotes;
  const q = (state.feedQ || "").toLowerCase();
  const items = (box.items || []).filter((item) => {
    if (state.feedWho !== "all" && item.user_name !== state.feedWho) return false;
    if (q) {
      const hay = [item.user_name, item.body, item.title, item.exercise_name, item.workout_title].concat((item.messages || []).map((m) => m.body)).join(" ").toLowerCase();
      if (hay.indexOf(q) < 0) return false;
    }
    return inFeedWindow(item.date);
  });
  const time = state.feedTime || "all";
  const empty = !box.loaded
    ? uiEmpty("Loading…", "")
    : box.error
      ? uiEmpty("Could not load notes", "Check your connection and open this page again.")
      : uiEmpty("No notes yet", "Feedback on an exercise, messages on a workout, exercise journals, and journal entries show up here.");
  return uiPage(`
    ${uiHead("Coach", "Athlete notes", "Feedback on exercises, messages on workouts, exercise journals, and journal entries from your athletes. Reply to feedback or a message right here.", feedTabs())}
    <section class="ui-card">
      <div class="ui-card-body ui-inline">
        ${uiSearch("Search notes", "feed-q", state.feedQ, "state.feedQ=this.value;render()")}
        <select class="select auto" aria-label="Athlete" onchange="state.feedWho=this.value;render()"><option value="all">All athletes</option>${ATHLETES.map((a) => `<option ${state.feedWho === a.name ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>
        <select class="select auto" aria-label="Time range" onchange="state.feedTime=this.value;render()">
          <option value="all" ${time === "all" ? "selected" : ""}>All time</option>
          <option value="week" ${time === "week" ? "selected" : ""}>This week</option>
          <option value="month" ${time === "month" ? "selected" : ""}>This month</option>
        </select>
      </div>
    </section>
    <section class="ui-card">
      ${uiCardHead("Notes", items.length)}
      <div class="ui-feed">${items.map((item) => noteCardHtml(item, false)).join("") || empty}</div>
    </section>`, "feed");
}
// The athlete's journal: what they wrote, on an exercise, to their coach, or as an entry.
function athleteJournalView() {
  wantMyNotes();
  const box = state.myNotes;
  const add = `<button class="btn btn-primary" type="button" onclick="state.modal={type:'journal'};render()">New entry</button>`;
  const items = box.items || [];
  const list = items.length
    ? `<section class="ui-card"><div class="ui-feed">${items.map((item) => noteCardHtml(item, true)).join("")}</div></section>`
    : `<section class="ui-card">${!box.loaded ? uiEmpty("Loading…", "") : uiEmpty("Nothing here yet", "Your exercise journals, your feedback and messages with your coach, and entries you write all show up here.", add)}</section>`;
  return uiPage(`
    ${uiHead("", "Journal", "Your notes, your messages with your coach, and your entries. Your coach can read everything here.", add)}
    ${list}`, "journal", true);
}
// Build's left rail: what the athletes on this calendar have written, newest first.
function queuePanelNotes() {
  const target = athlete();
  const key = target && target.id !== "none" ? target.id : "";
  if (!key || state.panelNotes.key === key) return;
  const scope = weekNoteTarget(key);
  if (!scope) return;
  state.panelNotes = { key, loading: true, items: [] };
  const query = scope.calendar_id ? "?calendar_id=" + scope.calendar_id : "?user_id=" + scope.user_id;
  api("GET", "/api/notes/feed" + query)
    .then((items) => { if (state.panelNotes.key === key) state.panelNotes = { key, loading: false, items: items || [] }; })
    .catch((err) => { console.error(err); if (state.panelNotes.key === key) state.panelNotes = { key, loading: false, items: [], error: true }; })
    .then(() => renderSoon());
}
function journalPanelHtml() {
  queuePanelNotes();
  const target = athlete();
  const box = state.panelNotes;
  if (!target || target.id === "none") return `<div class="bp-scroll"><div class="bp-empty">Pick a calendar to read its athletes' notes.</div></div>`;
  const q = (state.panelQ || "").trim().toLowerCase();
  const rows = (box.items || []).filter((item) => !q || [item.user_name, item.body, item.title, item.exercise_name, item.workout_title].join(" ").toLowerCase().includes(q)).map((item) => {
    const about = item.kind === "exercise" || item.kind === "feedback" ? item.exercise_name : item.kind === "workout" ? (item.workout_title || "Workout") : (item.title || "Journal entry");
    const kind = item.kind === "exercise" ? "Exercise journal" : item.kind === "feedback" ? "Feedback" : item.kind === "workout" ? "Message" : "Journal";
    const body = item.kind === "workout" || item.kind === "feedback" ? threadHtml(item) : `<div class="bp-note-b">${esc(item.body || "")}</div>`;
    return `<div class="bp-note-item">
      <div class="bp-note-h"><b>${esc(item.user_name || "Athlete")}</b><span>${item.date ? esc(fmtShortDate(item.date)) : ""}</span></div>
      <div class="bp-note-k"><i>${kind}</i>${esc(about)}</div>
      ${body}
    </div>`;
  }).join("");
  let empty = "No notes from this calendar's athletes yet.";
  if (box.loading) empty = "Loading…";
  else if (box.error) empty = "Could not load notes.";
  else if ((box.items || []).length) empty = "No matches.";
  return `<div class="bp-tools">
      <input type="search" placeholder="Search notes" aria-label="Search notes" data-focus="panel-q" value="${esc(state.panelQ || "")}" oninput="state.panelQ=this.value;render()">
      <div class="bp-note">${esc(target.name)}. Feedback, messages, exercise journals, and journal entries.</div>
    </div>
    <div class="bp-scroll nt-dark">${rows || `<div class="bp-empty">${empty}</div>`}</div>
    <div class="bp-foot"><button type="button" class="ghost" onclick="showCoachNotes()">Open all athlete notes →</button></div>`;
}
function showCoachNotes(athleteServerId) {
  if (state.editor && state.view === "build" && !closeEditor()) return;
  const person = athleteServerId ? ATHLETES.find((a) => a.serverId === athleteServerId) : null;
  state.navMenu = null;
  state.navOpen = false;
  state.view = "feed";
  state.feedMode = "notes";
  state.feedWho = person ? person.name : "all";
  state.feedQ = "";
  state.feedTime = "all";
  state.coachNotes.at = 0;
  closeFloats();
  render();
}

// ---------------------------------------------------------------------------
// Notifications: the bell, and a coach's choices about what rings it
// ---------------------------------------------------------------------------
const NOTIF_POLL_MS = 60000;
const BELL_SVG = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9zM10 20a2.2 2.2 0 0 0 4 0"/></svg>`;
const NOTIF_KINDS = [
  ["note", "Feedback and messages", "An athlete sends feedback on an exercise, sends you a message on a workout, or writes in their journal."],
  ["questionnaire", "Questionnaires", "An athlete finishes a questionnaire."],
  ["pr", "PRs", "An athlete beats their best on an exercise."]
];
function bellHtml() {
  const n = state.notif.unread || 0;
  return `<div class="nav-anchor bell-anchor">
    <button type="button" class="nav-bell${n ? " has" : ""}" aria-label="Notifications${n ? ", " + n + " unread" : ""}" aria-expanded="${state.notif.open ? "true" : "false"}" onclick="toggleBell(event)">${BELL_SVG}<span class="nav-bell-n"${n ? "" : " hidden"}>${n > 99 ? "99+" : n}</span></button>
    ${state.notif.open ? bellPopHtml() : ""}
  </div>`;
}
function bellPopHtml() {
  const box = state.notif;
  const rows = (box.items || []).map((n) => `<button type="button" class="bell-item${n.read ? "" : " unread"}${n.flagged ? " flagged" : ""}" onclick="openNotification(${n.id})">
      <b>${n.flagged ? "⚑ " : ""}${esc(n.title)}</b>
      ${n.body ? `<span>${esc(n.body)}</span>` : ""}
      <small>${esc(fmtStamp(n.at))}</small>
    </button>`).join("");
  const staff = state.role !== "athlete";
  return `<div class="bell-pop" role="dialog" aria-label="Notifications" onclick="event.stopPropagation()">
    <div class="bell-h"><b>Notifications</b>
      ${box.unread ? `<button type="button" class="bell-link" onclick="markAllNotificationsRead()">Mark all read</button>` : ""}
      <button type="button" class="bell-link" onclick="openNotificationSettings()">Settings</button>
    </div>
    <div class="bell-list">${rows || `<div class="bell-empty">${box.loaded ? (staff ? "Nothing yet. Notes, questionnaires, and PRs from your athletes show up here." : "Nothing yet. Replies from your coach show up here.") : "Loading…"}</div>`}</div>
  </div>`;
}
// The count changes without redrawing the page: someone may be typing.
function paintBell() {
  const btn = document.querySelector(".nav-bell");
  if (!btn) return;
  const n = state.notif.unread || 0;
  const badge = btn.querySelector(".nav-bell-n");
  if (badge) { badge.textContent = n > 99 ? "99+" : String(n); badge.hidden = !n; }
  if (btn.classList) btn.classList.toggle("has", !!n);
}
async function loadNotifications() {
  try {
    const res = await api("GET", "/api/notifications");
    state.notif.items = res.items || [];
    state.notif.unread = res.unread || 0;
    state.notif.loaded = true;
  } catch (err) {
    console.error("Could not load notifications:", err);
  }
}
async function pollNotifications() {
  if (!state.auth || !state.auth.isAuthenticated || !state.auth.user || state.auth.user.needs_onboarding) return;
  if (document.visibilityState === "hidden") return;
  try {
    const res = await api("GET", "/api/notifications/unread");
    const n = (res && res.unread) || 0;
    if (n === state.notif.unread) return;
    const more = n > state.notif.unread;
    state.notif.unread = n;
    paintBell();
    if (more) reloadNotes();
    if (state.notif.open) { await loadNotifications(); render(); }
  } catch (err) {
    /* The next poll tries again. */
  }
}
function startNotifications() {
  const sameUser = startNotifications.userId === state.serverUserId;
  startNotifications.userId = state.serverUserId;
  if (!sameUser) state.notif = { unread: 0, items: [], loaded: false, open: false };
  pollNotifications();
  if (startNotifications.timer) clearInterval(startNotifications.timer);
  startNotifications.timer = setInterval(pollNotifications, NOTIF_POLL_MS);
  // Outside a browser (the test runner) a timer must not keep the process alive.
  if (startNotifications.timer && startNotifications.timer.unref) startNotifications.timer.unref();
}
function stopNotifications() {
  if (startNotifications.timer) clearInterval(startNotifications.timer);
  startNotifications.timer = null;
  startNotifications.userId = null;
  state.notif = { unread: 0, items: [], loaded: false, open: false };
}
async function toggleBell(ev) {
  if (ev) ev.stopPropagation();
  state.notif.open = !state.notif.open;
  state.navMenu = null;
  render();
  if (!state.notif.open) return;
  await loadNotifications();
  render();
}
async function markAllNotificationsRead() {
  try {
    const res = await api("POST", "/api/notifications/read", { all: true });
    state.notif.items = res.items || [];
    state.notif.unread = res.unread || 0;
  } catch (err) {
    toast(err.message || "Could not mark them read");
  }
  render();
}
async function openNotification(id) {
  const row = (state.notif.items || []).find((n) => n.id === id);
  if (!row) return;
  state.notif.open = false;
  if (!row.read) {
    row.read = true;
    state.notif.unread = Math.max(0, (state.notif.unread || 0) - 1);
    api("POST", "/api/notifications/read", { ids: [id] }).catch((err) => console.error(err));
  }
  if (state.role === "athlete") {
    state.myNotes.at = 0;
    goTool("journal");
    return;
  }
  if (row.kind === "pr") { goTool("goals"); return; }
  if (row.kind === "questionnaire") {
    // The answers are in the notification itself: show them in full.
    state.modal = { type: "notif-detail", title: row.title, body: row.body, at: row.at, flagged: row.flagged };
    render();
    return;
  }
  showCoachNotes(row.athlete_id);
}
function notificationDetailHtml(m) {
  const close = `state.modal=null;render()`;
  return `<div class="modal-back" onclick="if(event.target===this){${close}}"><div class="modal hx-modal" role="dialog">
    <h3>${m.flagged ? "⚑ " : ""}${esc(m.title || "Notification")}</h3>
    <div class="modal-sub sub">${esc(fmtStamp(m.at))}</div>
    <div class="modal-body"><div class="ns-detail">${esc(m.body || "")}</div></div>
    <div class="modal-foot"><button class="full primary" type="button" onclick="${close}">Close</button></div>
  </div></div>`;
}

async function openNotificationSettings() {
  state.notif.open = false;
  state.modal = { type: "notif-settings", loading: true, prefs: null, emailReady: false, email: "", saving: false };
  render();
  try {
    const res = await api("GET", "/api/notifications/settings");
    state.notifPrefs = res.prefs;
    if (!state.modal || state.modal.type !== "notif-settings") return;
    Object.assign(state.modal, { loading: false, prefs: JSON.parse(JSON.stringify(res.prefs)), emailReady: !!res.email_ready, email: res.email || "", remindersReady: !!res.reminders_ready });
  } catch (err) {
    console.error(err);
    state.modal = null;
    toast(err.message || "Could not load notification settings");
  }
  render();
}
function deviceTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || FALLBACK_TIME_ZONE; } catch (err) { return FALLBACK_TIME_ZONE; }
}
// Turning reminders on sets their clock to where the coach is.
function reminderTimes() {
  const rem = state.modal && state.modal.prefs && state.modal.prefs.reminder;
  if (!rem) return ["09:00"];
  if (!Array.isArray(rem.times) || !rem.times.length) rem.times = [rem.time || "09:00"];
  return rem.times;
}
function setReminderTime(index, value) {
  const times = reminderTimes().slice();
  times[index] = value;
  state.modal.prefs.reminder.times = times;
  state.modal.prefs.reminder.time = times[0];
  render();
}
function addReminderTime() {
  const times = reminderTimes().slice();
  if (times.length >= 6) return;
  times.push("14:00");
  state.modal.prefs.reminder.times = times;
  render();
}
function removeReminderTime(index) {
  const times = reminderTimes().filter((_, i) => i !== index);
  state.modal.prefs.reminder.times = times.length ? times : ["09:00"];
  state.modal.prefs.reminder.time = state.modal.prefs.reminder.times[0];
  render();
}
function setReminderOn(on) {
  const m = state.modal;
  if (!m || m.type !== "notif-settings" || !m.prefs) return;
  if (!m.prefs.reminder) m.prefs.reminder = { on: false, time: "09:00", tz: "", scope: "all", athlete_ids: [], group_ids: [] };
  const rem = m.prefs.reminder;
  if (on && !rem.on) rem.tz = deviceTimeZone();
  rem.on = !!on;
  render();
}
function setNotifPref(kind, key, value) {
  const m = state.modal;
  if (!m || m.type !== "notif-settings" || !m.prefs) return;
  m.prefs[kind][key] = value;
  render();
}
function toggleNotifScope(kind, list, id, on) {
  const m = state.modal;
  if (!m || m.type !== "notif-settings" || !m.prefs) return;
  const ids = (m.prefs[kind][list] || []).filter((x) => x !== id);
  if (on) ids.push(id);
  m.prefs[kind][list] = ids;
  render();
}
// A coach's choices, kept for the question and questionnaire editors, where red flags and each
// questionnaire's own choice are set.
function wantNotifPrefs() {
  if (state.notifPrefs) return Promise.resolve(state.notifPrefs);
  if (!wantNotifPrefs.pending) {
    wantNotifPrefs.pending = api("GET", "/api/notifications/settings")
      .then((res) => { state.notifPrefs = res.prefs; return res.prefs; })
      .catch((err) => { console.error(err); return null; })
      .then((prefs) => { wantNotifPrefs.pending = null; return prefs; });
  }
  return wantNotifPrefs.pending;
}
// The red flags being edited: in the question editor or the questionnaire editor.
function setNotifFlag(questionId, op, value) {
  const m = state.modal;
  if (!m || !m.flags) return;
  if (!op) delete m.flags[questionId];
  else m.flags[questionId] = { op, value: value == null ? "" : String(value) };
  m.flagsTouched = true;
  render();
}
// A red flag belongs to one kind of answer: a number for a scale, Yes or No, or any typed text.
function flagFitsAnswer(rule, answerType) {
  if (!rule) return false;
  if (answerType === "scale") return rule.op === "lte" || rule.op === "gte";
  if (answerType === "yes_no") return rule.op === "eq";
  return rule.op === "any" || rule.op === "words";
}
// A list of words with nothing in it is no red flag at all.
function emptyWordsFlag(rule) {
  return !!rule && rule.op === "words" && !String(rule.value || "").replace(/[,;\s]/g, "");
}
function sameFlag(a, b) {
  if (!a && !b) return true;
  return !!a && !!b && a.op === b.op && String(a.value || "") === String(b.value || "");
}
// Saves the red flags that differ from what is stored. Returns false if one did not save.
async function saveQuestionFlags(flags, ids) {
  const stored = (state.notifPrefs && state.notifPrefs.flags) || {};
  let ok = true;
  for (const id of ids) {
    const rule = flags[id] && !emptyWordsFlag(flags[id]) ? flags[id] : null;
    if (sameFlag(rule, stored[id])) continue;
    try {
      const res = await api("PUT", "/api/notifications/questions/" + id + "/flag", rule ? { op: rule.op, value: rule.value } : { op: "", value: "" });
      state.notifPrefs = res.prefs;
    } catch (err) {
      console.error(err);
      ok = false;
    }
  }
  return ok;
}
const QUESTIONNAIRE_NOTIFY = [["all", "Every response"], ["flagged", "Only red-flagged answers"], ["off", "Never"]];
function notifFlagControl(q, rule) {
  const id = q.id;
  if (q.answer_type === "scale") {
    const op = rule && (rule.op === "lte" || rule.op === "gte") ? rule.op : "";
    // A new flag starts a fifth of the way in from its end: 3 or 8 on a 1-10 scale.
    const [low, high] = scaleRange(q);
    const step = Math.round((high - low) / 5);
    const starts = { lte: String(low + step), gte: String(high - step) };
    const value = rule && rule.value != null && rule.value !== "" ? rule.value : starts[op || "lte"];
    const listed = Array.from({ length: Math.min(high - low + 1, SCALE_BUTTONS_MAX) }, (_, n) => String(low + n));
    const number = high - low < SCALE_BUTTONS_MAX
      ? `<select aria-label="Number" onchange="setNotifFlag(${id}, '${op}', this.value)">${(listed.indexOf(String(value)) < 0 ? [String(value)] : []).concat(listed).map((n) => `<option ${n === String(value) ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>`
      : `<input type="number" step="1" min="${low}" max="${high}" aria-label="Number" value="${esc(value)}" onchange="setNotifFlag(${id}, '${op}', this.value)">`;
    return `<select aria-label="Red flag for ${esc(q.text)}" onchange="setNotifFlag(${id}, this.value, this.value==='gte'?'${starts.gte}':'${starts.lte}')">
        <option value="" ${op ? "" : "selected"}>No red flag</option>
        <option value="lte" ${op === "lte" ? "selected" : ""}>Flag at or below</option>
        <option value="gte" ${op === "gte" ? "selected" : ""}>Flag at or above</option>
      </select>${op ? number : ""}`;
  }
  if (q.answer_type === "yes_no") {
    const value = rule && rule.op === "eq" ? rule.value : "";
    return `<select aria-label="Red flag for ${esc(q.text)}" onchange="setNotifFlag(${id}, this.value ? 'eq' : '', this.value)">
        <option value="" ${value ? "" : "selected"}>No red flag</option>
        <option value="Yes" ${value === "Yes" ? "selected" : ""}>Flag a Yes</option>
        <option value="No" ${value === "No" ? "selected" : ""}>Flag a No</option>
      </select>`;
  }
  const op = rule && (rule.op === "any" || rule.op === "words") ? rule.op : "";
  const words = op === "words"
    ? `<input type="text" class="q-flag-words" maxlength="300" aria-label="Words to flag" placeholder="pain, sharp, dizzy" value="${esc(rule.value || "")}" onchange="setNotifFlag(${id}, 'words', this.value)">
       <span class="q-flag-hint">Separate words or phrases with commas. Capitals do not matter, and "pain" also flags "painful".</span>`
    : "";
  return `<select aria-label="Red flag for ${esc(q.text)}" onchange="setNotifFlag(${id}, this.value, '')">
      <option value="" ${op ? "" : "selected"}>No red flag</option>
      <option value="any" ${op === "any" ? "selected" : ""}>Flag any answer</option>
      <option value="words" ${op === "words" ? "selected" : ""}>Flag these words</option>
    </select>${words}`;
}
function notificationSettingsHtml(m) {
  const close = `state.modal=null;render()`;
  if (m.loading || !m.prefs) {
    return `<div class="modal-back"><div class="modal ns-modal"><h3>Notification settings</h3><div class="modal-body"><p class="hx-empty">Loading…</p></div></div></div>`;
  }
  const teams = ((state.gymContext && state.gymContext.teams) || []);
  const people = ATHLETES.filter((a) => a.serverId);
  const check = (checked, handler, label, disabled) => `<label class="ns-check${disabled ? " off" : ""}"><input type="checkbox" ${checked ? "checked" : ""} ${disabled ? "disabled" : ""} onchange="${handler}"><span>${label}</span></label>`;
  const sections = NOTIF_KINDS.map(([kind, title, what]) => {
    const p = m.prefs[kind];
    const some = p.scope === "some";
    const nobody = some && !p.group_ids.length && !p.athlete_ids.length;
    const scopeBox = some ? `${nobody ? `<p class="ns-hint ns-warn">Nothing is picked yet, so you will not be told about anyone.</p>` : ""}<div class="ns-pick">
        ${teams.length ? `<div class="ns-pick-h">Groups</div>${teams.map((t) => check(p.group_ids.indexOf(t.id) >= 0, `toggleNotifScope('${kind}','group_ids',${t.id},this.checked)`, esc(t.name))).join("")}` : ""}
        <div class="ns-pick-h">Athletes</div>
        ${people.map((a) => check(p.athlete_ids.indexOf(a.serverId) >= 0, `toggleNotifScope('${kind}','athlete_ids',${a.serverId},this.checked)`, esc(a.name))).join("") || `<p class="ns-hint">No athletes yet.</p>`}
      </div>` : "";
    let extra = "";
    if (kind === "questionnaire" && p.on) {
      extra = `<div class="ns-row"><span class="ns-label">Tell me about</span>
          <label class="ns-radio"><input type="radio" name="ns-which" ${p.which !== "flagged" ? "checked" : ""} onchange="setNotifPref('questionnaire','which','all')"> Every finished questionnaire</label>
          <label class="ns-radio"><input type="radio" name="ns-which" ${p.which === "flagged" ? "checked" : ""} onchange="setNotifPref('questionnaire','which','flagged')"> Only red-flagged answers</label>
        </div>
        <p class="ns-hint">This is for questionnaires with no choice of their own. Each questionnaire's own choice, and each question's red flag, are set where you edit them: Workout tools → Exercises, then Edit on the questionnaire or the question.</p>`;
    }
    if (kind === "pr" && p.on) {
      extra = `<div class="ns-row"><span class="ns-label">Count as a PR</span>
          <label class="ns-radio"><input type="radio" name="ns-pr" ${p.reps ? "" : "checked"} onchange="setNotifPref('pr','reps',false)"> Heaviest weight only</label>
          <label class="ns-radio"><input type="radio" name="ns-pr" ${p.reps ? "checked" : ""} onchange="setNotifPref('pr','reps',true)"> Heaviest weight, and rep maxes</label>
        </div>
        <p class="ns-hint">A rep max is more reps than ever before at that weight or heavier. The first day on an exercise never counts.</p>`;
    }
    return `<section class="ns-kind${p.on ? "" : " is-off"}">
      <div class="ns-kind-h"><div><b>${title}</b><p>${what}</p></div>
        ${check(p.on, `setNotifPref('${kind}','on',this.checked)`, "Notify me")}
      </div>
      ${p.on ? `<div class="ns-row">
          ${check(p.email, `setNotifPref('${kind}','email',this.checked)`, "Also email me")}
        </div>
        <div class="ns-row"><span class="ns-label">From</span>
          <label class="ns-radio"><input type="radio" name="ns-scope-${kind}" ${some ? "" : "checked"} onchange="setNotifPref('${kind}','scope','all')"> All my athletes</label>
          <label class="ns-radio"><input type="radio" name="ns-scope-${kind}" ${some ? "checked" : ""} onchange="setNotifPref('${kind}','scope','some')"> Only the groups and athletes I pick</label>
        </div>${scopeBox}${extra}` : ""}
    </section>`;
  }).join("");
  // Workout reminders: an email to the coach's athletes on each day that has a workout.
  const rem = m.prefs.reminder || { on: false, time: "09:00", times: ["09:00"], tz: deviceTimeZone(), scope: "all", athlete_ids: [], group_ids: [] };
  const remTimes = (rem.times && rem.times.length ? rem.times : [rem.time || "09:00"]);
  const remSome = rem.scope === "some";
  const remNobody = remSome && !rem.group_ids.length && !rem.athlete_ids.length;
  const here = deviceTimeZone();
  const remPick = remSome ? `${remNobody ? `<p class="ns-hint ns-warn">Nothing is picked yet, so nobody is reminded.</p>` : ""}<div class="ns-pick">
      ${teams.length ? `<div class="ns-pick-h">Groups</div>${teams.map((t) => check(rem.group_ids.indexOf(t.id) >= 0, `toggleNotifScope('reminder','group_ids',${t.id},this.checked)`, esc(t.name))).join("")}` : ""}
      <div class="ns-pick-h">Athletes</div>
      ${people.map((a) => check(rem.athlete_ids.indexOf(a.serverId) >= 0, `toggleNotifScope('reminder','athlete_ids',${a.serverId},this.checked)`, esc(a.name))).join("") || `<p class="ns-hint">No athletes yet.</p>`}
    </div>` : "";
  const reminderSection = `<section class="ns-kind${rem.on ? "" : " is-off"}">
      <div class="ns-kind-h"><div><b>Workout reminders</b><p>Your athletes and patients get an email on each day that has a workout, unless they have already finished it. Someone who signs in by link gets a fresh link in it.</p></div>
        ${check(rem.on, "setReminderOn(this.checked)", "Send reminders")}
      </div>
      ${rem.on ? `<div class="ns-row"><span class="ns-label">Send at</span>
          <span class="ns-hint ns-inline">${esc(String(rem.tz || here).replace(/_/g, " "))} time${rem.tz && rem.tz !== here ? ` <button type="button" class="auth-link" onclick="setNotifPref('reminder','tz',deviceTimeZone())">Use ${esc(here.replace(/_/g, " "))}</button>` : ""}</span>
        </div>
        ${remTimes.map((clock, i) => `<div class="ns-row"><input type="time" class="ns-time" step="900" aria-label="Reminder time ${i + 1}" value="${esc(clock)}" onchange="setReminderTime(${i}, this.value||'09:00')">${remTimes.length > 1 ? `<button type="button" class="auth-link" onclick="removeReminderTime(${i})">Remove</button>` : ""}</div>`).join("")}
        ${remTimes.length < 6 ? `<div class="ns-row"><button type="button" class="auth-link" onclick="addReminderTime()">Add another time</button></div>` : ""}
        <div class="ns-row"><span class="ns-label">To</span>
          <label class="ns-radio"><input type="radio" name="ns-scope-reminder" ${remSome ? "" : "checked"} onchange="setNotifPref('reminder','scope','all')"> All my athletes</label>
          <label class="ns-radio"><input type="radio" name="ns-scope-reminder" ${remSome ? "checked" : ""} onchange="setNotifPref('reminder','scope','some')"> Only the groups and athletes I pick</label>
        </div>${remPick}
        <p class="ns-hint">A reminder goes out at each time, unless that person has already finished the day's workout. Every reminder has a link to stop them. To give one athlete a different time, or none, use Edit beside their name in Manage Users.${m.remindersReady ? "" : " Reminders are not being sent yet: the server's reminder schedule is not set up."}</p>` : ""}
    </section>`;
  const emailNote = !m.emailReady
    ? `<div class="ns-banner">Email is not set up on the server yet, so nothing is emailed. Notifications still show in the app.</div>`
    : (m.email ? `<div class="ns-banner ok">Emails go to ${esc(m.email)}.</div>` : `<div class="ns-banner">Your account has no real email address, so nothing can be emailed to you.</div>`);
  // As an athlete there is one thing to be told about: a reply from the coach.
  const reply = m.prefs.reply || { email: false };
  const athleteSide = state.role === "athlete";
  const reminders = m.prefs.reminders || { email: false };
  const mine = `<section class="ns-kind">
      <div class="ns-kind-h"><div><b>Replies from your coach</b><p>Your coach answers your feedback or a message. It always shows under the bell.</p></div></div>
      <div class="ns-row">${check(reply.email === true, "state.modal.prefs.reply={email:this.checked};render()", "Also email me")}</div>
    </section>
    <section class="ns-kind">
      <div class="ns-kind-h"><div><b>Workout reminders</b><p>If your coach sends reminders, you get an email on each day that has a workout.</p></div></div>
      <div class="ns-row">${check(reminders.email === true, "state.modal.prefs.reminders={email:this.checked};render()", "Email me reminders")}</div>
    </section>`;
  return `<div class="modal-back"><div class="modal ns-modal" role="dialog" aria-label="Notification settings" onclick="event.stopPropagation()">
    <h3>Notification settings</h3>
    <div class="modal-sub sub">${athleteSide ? "These choices are yours alone." : "You are told about athletes on calendars you own. These choices are yours alone."}</div>
    <div class="modal-body ns-body">${emailNote}${athleteSide ? mine : sections + reminderSection}</div>
    <div class="modal-foot"><button class="full" type="button" onclick="${close}">Cancel</button><button class="full primary save" type="button" ${m.saving ? "disabled" : ""} onclick="saveNotificationSettings()">${m.saving ? "Saving…" : "Save"}</button></div>
  </div></div>`;
}
async function saveNotificationSettings() {
  const m = state.modal;
  if (!m || m.type !== "notif-settings" || !m.prefs || m.saving) return;
  m.saving = true;
  render();
  try {
    const res = await api("PUT", "/api/notifications/settings", { prefs: m.prefs });
    state.notifPrefs = res.prefs;
    state.modal = null;
    toast("Notification settings saved");
  } catch (err) {
    console.error(err);
    m.saving = false;
    toast(err.message || "Could not save those settings");
  }
  render();
}
document.addEventListener("click", (ev) => {
  if (!state.notif.open) return;
  if (ev.target && ev.target.closest && ev.target.closest(".bell-anchor")) return;
  state.notif.open = false;
  render();
});
window.openVideoMark = openVideoMark;
window.saveExerciseNote = saveExerciseNote;
window.openExerciseHistory = openExerciseHistory;
window.sendThreadReply = sendThreadReply;
window.openExerciseJournal = openExerciseJournal;
window.saveExerciseJournal = saveExerciseJournal;
window.openExerciseFeedback = openExerciseFeedback;
window.sendExerciseFeedback = sendExerciseFeedback;
window.setPhaseBox = setPhaseBox;
window.noteKey = noteKey;
window.fitNoteBoxes = fitNoteBoxes;
window.showCoachNotes = showCoachNotes;
window.toggleBell = toggleBell;
window.openNotification = openNotification;
window.markAllNotificationsRead = markAllNotificationsRead;
window.openNotificationSettings = openNotificationSettings;
window.saveNotificationSettings = saveNotificationSettings;
window.setNotifPref = setNotifPref;
window.toggleNotifScope = toggleNotifScope;
window.setNotifFlag = setNotifFlag;

installBuildAutosave();

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    initAuth();
  });
} else {
  initAuth();
}
