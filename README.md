# wourkout

A workout-programming app for athletic trainers and personal trainers. Build a calendar of dated workouts, put athletes on it, and they follow it live. Groups hold the roster and join codes; calendars hold the programming. Built with **FastAPI**, **SQLAlchemy**, and a touch-friendly web UI. Runs locally and can deploy to **Google Cloud Run** with **Cloud SQL** or **Supabase**.

---

## 🚀 Quick Access (Tailscale)

When running locally, access the app from any device on your Tailnet (e.g., iPhone, iPad, Android, Mac):

👉 **[http://100.80.166.28:8000](http://100.80.166.28:8000)**

---

## 🏆 Key Features

### 1. Strength Coach Experience
* **Live Compliance Dashboard:**
  * Real-time KPI summary: Total Prescribed Athletes, Completed, In-Progress, Missed/Not Started, and **Compliance Percentage**.
  * Dynamic date navigation to review athlete completion for any calendar date.
  * Live athlete activity feed with status badges, set completion ratios, and completion timestamps.
  * **Inspect Logged Sets Drawer:** Click into any athlete's session to view their exact logged weights and reps per set.
  * **"Preview as Athlete" Mode:** 1-click preview mode allowing coaches to experience the app through any athlete's eyes without logging out.
* **Roster & Cohort Management:**
  * Organize athletes into training groups (e.g. *Varsity Strength Cohort*, *Speed & Agility Track*, *Personal Training (1-on-1)*).
  * Assign / remove athletes from groups with instant UI updates.
  * Register new athletes and coaches. A new account gets a welcome email as soon as it is made, with the email address and a temporary password to sign in with; the coach is shown the same details once, to pass on in person. **Send invite** in Manage Users sends it again: a new temporary password for someone still on the first one. Someone who has chosen their own is emailed a temporary one too; the coach is not shown it, and their own keeps working. A second click on Add or Send invite within a minute sends nothing more, so the password already emailed keeps working.
  * **Forgot password** on the sign-in page emails a temporary password. It works for 24 hours, and the account's own password keeps working until it is used, so nobody can lock someone else out by typing their address. At most five are sent to one account in a day.
  * **Join codes:** a gym code makes a new coach. A group's code (Manage Users → Groups) puts a new athlete in that group on no calendar, and the coach picks one. A calendar's code (Manage Calendars) puts them in a group and on that calendar.
  **Profile** (beside Log out) is where anyone signed in changes their name, their weight and distance units, and their password.
* **Gym logo:** a gym admin uploads a logo on the Admin → Coaches page (PNG, JPEG or WebP; it is shrunk in the browser before it is sent). It takes the place of the wourkout name in the top bar and the menu for every coach and athlete signed in to that gym. Sign-in pages and the home-screen icon stay wourkout.
* **Calendars:**
  * A calendar is a named programme of dated workouts. When a coach adds an athlete they pick the athlete's calendar: an existing one, a new one named after them, or none yet. A coach can move any athlete onto another calendar from Manage Calendars, Manage Users, the Athletes tab, or Build.
  * An athlete follows at most one calendar at a time and sees it live, so an edit to the calendar reaches everyone on it. Set logs stay per athlete.
  * Athletes and calendars are separate: removing an athlete keeps their calendar, and deleting a calendar leaves the people on it with no calendar (their accounts and logs stay). Nothing makes a calendar behind the coach's back.
  * Coaches in a gym see each other's athletes and calendars. A coach can hide one of their athletes, or a calendar they own, from the other coaches. A gym admin still sees hidden athletes and calendars. Removing a coach asks which coach should receive their teams, athletes, and calendars.
* **Programming builder (phases):**
  * From the Build calendar's left rail, drag across a small calendar of empty day boxes to group days or weeks into a phase, then name it, colour it, and add notes.
  * A phase has three boxes: goals, schedule, and notes. A week's banner shows them as three columns of the same height, typed in right there or in the phase form, with the week's own notes in one full-width box below. In these boxes `- ` starts a bullet, Enter carries the list on, and Tab indents a bullet. Phases are per calendar and coaches only.
* **Exercise library across gyms (`app/library.py`):**
  * There is one shared list of exercises. A new exercise goes straight into it.
  * **Closing the shared list:** set the GitHub Actions variable `SHARED_LIBRARY_OPEN` to `false` and deploy. From then on an exercise a coach adds or imports stays in their gym (tagged "Your gym only"), and only the app owner (`SUPER_ADMIN_EMAILS`) adds to, renames or recategorises the shared list itself. Nothing already in the list changes: days, defaults and videos stay as they are. Set it back to `true` to reopen. Exercises added while it was closed stay in their gym.
  * Each default (sets, reps, time, load, rest, video, intensity…) is worked out on its own: the coach's own value, else their gym's, else the shared list's. A coach's edit saves only the values they changed, so it reaches no other coach and no other gym. The editor tags each value "Yours" or "Gym", with Reset.
  * A gym admin switches the editor to **Gym defaults** to set values for every coach in the gym, and can **Apply to all coaches** to clear coaches' own values for that exercise.
  * Any coach renames any exercise or changes its category, the preloaded ones included. When the coach who added a shared exercise or the app owner does it, the shared list changes. When any other coach does, the change stays in their gym: the gym gets its own version, its days, records, notes, chains and defaults move to it, and other gyms see no difference. A questionnaire is still changed only by whoever made it or a gym admin. The app owner is whoever signs in with an email listed in `SUPER_ADMIN_EMAILS` (comma-separated); they can also edit the shared list's defaults.
  * Athletes see the video set by the coach who programmed the day (else the gym's, else the shared list's). Days already built keep the values they were built with.
  * The video icon beside an exercise, in the library and in the calendar's exercise search, opens that exercise's video in a new tab.
* **Chains:**
  * Chains belong to one gym, and every coach in it can use them. The coach who made a chain and the gym's admins change it; other coaches change it on one day, or save their own copy under a new name. Chains made before this were given to the gym whose days use them (a copy for each other gym that uses them).
  * Clicking a chain on a day opens every exercise in it, with sets and reps, time, or distance editable in place for that day. It also selects the chain, so the day's Letter, Edit all, Copy, Move and Delete buttons work on it as they do on an exercise. A chain gets the next free letter when it is added, and joins or leaves a superset whole. An exercise picked out of a chain and moved or copied becomes an exercise of its own.
* **Selecting exercises in Build:** Ctrl+click (Cmd+click on a Mac) adds an exercise to the day's selection or takes it out, without opening it, the same as its tick box. The selection is then copied, cut, deleted, or given a letter together. A selection stays within one day.
* **Typing and dictating in Build:** the page is not redrawn under a box someone is typing in. An autosave's redraw waits until the box is left, so voice dictation (which writes its text twice when its box is swapped out) and composing keyboards work.
  * A saved chain can set reps, time, or distance per exercise.
* **Questions and questionnaires:**
  * Questions and questionnaires belong to one gym. Its coaches share them, and no other gym sees them. Ones made before this were split at startup (`app/questionnaires.py`): each gym that used one has its own copy, with its days, answers and red flags.
  * Write a question once and pick how it is answered: a scale (1-10, or any range, with a word for each end), yes/no, or free text, which can be optional. A note can sit under the question. The note field starts empty; its example text is only a placeholder. Edit opens a question from inside a questionnaire.
  * **Recurring questionnaires** are set on a calendar (Calendars, or the calendar's menu in Build): every day, every day with a workout, or one day a week, at the beginning or end of the day, and always until an end date. They are put on real days (`app/recurring.py`), so a workout programmed later gets its questionnaire too. A day with only a questionnaire is not counted as a workout, done or missed. Changing or stopping one leaves past days, answers, and anything placed by hand alone.
  * **Require Response** on a questionnaire in a day fades and locks everything below it for the athlete until it is complete. Coaches always see and can log the whole day.
  * A questionnaire is a string of those questions, built the way a chain is built from exercises. Athletes answer each one in Workout Entry.
* **Workout Entry dots:** the week strip and a month calendar under the session summary show each day's progress: green when everything is ticked, orange when some is, red for a past workout with nothing ticked, hollow for one still to do. A day with only a questionnaire is never red. Click a day to open it.
* **Preview Athlete Workout:** shows what the athlete has entered on that day, set by set, with their answers. On a calendar several athletes follow, pick whose to show. It is read-only, and opening it does not start the workout.
* **Workout Assignment Manager:**
  * Assign workouts to a calendar or 1-on-1 to individual athletes on specific calendar dates.
  * Add custom coaching instructions and session notes.
  * Real-time management table with 1-click unassign.
* **Workout Planner & Builder:**
  * **Single Workout Builder:** Prescribe exercises with superset groupings (A1, A2, B1, etc.), sets, reps, weight prescriptions, tempo/coaching cues, and briefing videos.
  * **Multi-Day Week Planner:** Schedule workouts across Monday–Sunday with weekend support.
  * **Bulk Copy:** Effortlessly duplicate an entire week's program into future weeks.
  * **Program Templates:** Save and load full weekly training templates.
  * **Edit Workout Sub-tab:** Modify existing workouts and update exercise parameters.
* **Notes, messages, and the journal:**
  * Under each exercise an athlete has two buttons. **Journal** is their own note on the exercise for that day: it is kept with the exercise's history, their coach can read it, and nobody is notified. **Feedback** is a thread with their coach about that exercise: the coach is notified and replies in it.
  * The note to the coach on a workout is a thread of the same kind. The coach replies to either (Activity → Athlete activity or Athlete notes, or the Journal panel in Build), and the athlete sees the reply where they wrote and in their Journal.
  * Activity → **Athlete notes** lists all feedback, messages, exercise journals, and journal entries from the coach's athletes. Build's left rail has the same list for the calendar on screen (**Journal**), next to **Maxes / PRs**.
  * An athlete's journal entries are shared with their coach, and the Journal page says so. That includes entries written before the page said so. A coach's own journal stays private.
* **Notifications (`app/notify.py`):**
  * The bell in the top bar lists what happened: an athlete sent feedback or a message or wrote in their journal, finished a questionnaire, or hit a PR (a set heavier than on any earlier day and, if the coach asks for them, rep maxes: more reps than before at that weight or heavier; the first day an exercise is logged does not count). An athlete's bell shows their coach's replies.
  * Only the coach who owns the athlete's calendar is told. An athlete on no calendar falls to their team's coach. Someone who coaches and trains on their own programming is told about both sides: what they wrote as the athlete shows under the bell in the coach view, and their reply in the athlete view.
  * **Settings** in the bell: each kind on or off, an email as well or not (off until turned on), and all athletes or only chosen groups and athletes. An athlete's settings hold one choice: whether a coach's reply is emailed too. After the first sign-in, and for anyone who has not answered yet, the app asks whether we may contact them and stores the date and time of a yes. Notification and reminder emails are sent only after that yes, and only when the person has turned those emails on. What a questionnaire tells a coach is set where it is edited: every response, only red-flagged answers, or never, with the general setting for those left alone. Red flags are set on each question in the question and questionnaire editors (a scale at or below / at or above a number, a Yes or a No, any typed answer) and belong to the coach who set them.
  * Emails go through [Resend](https://resend.com) once `RESEND_API_KEY` and `NOTIFY_FROM_EMAIL` are set (`APP_URL` adds a link back to the app). Without them no email is sent and the in-app notifications still work.
* **Imports (no AI involved):**
  * **Roster:** Manage Users → Upload athletes takes a CSV file, cells pasted from a spreadsheet, or one athlete per line. A heading row (First name, Last name, Email…) picks the columns, a preview shows what each row will do, and new athletes start on the calendar you pick. Invite emails go out as for a single athlete.
  * **Exercise library:** Import on the library page reads a spreadsheet of exercises (Name, Category, Sets, Reps, Load, Rest, Time, Distance, Notes, Video). Names already in the library are left alone or filled in from the file.
  * **TeamBuildr:** Build → calendar menu → Import TeamBuildr PDF reads TeamBuildr's "Printable Workout" PDF (`app/teambuildr.py`): letters, sets, reps, per side, seconds, RPE, notes, circuits and warm-up/cooldown text. Both TeamBuildr's older layout (with a Max/PR column) and its current one (up to five sets, no Max/PR) are read. A review screen matches each exercise to the library (or creates it), and the days land from a start date you choose, keeping their spacing. Other programs' PDFs are not supported.

### 2. Athlete / Student Experience
* **Focused Daily View:** Athletes exclusively see workouts prescribed to them or their training cohort for the selected date.
* **Interactive Set Logging:** Real-time logging of weight and reps per set with auto-save and completion checkmarks. **Complete all sets** under an exercise marks its sets done with the numbers shown, and **Complete all sets in this chain** at the bottom of a chain does that for every exercise in it (questionnaires still need their answers). A set counts as done with a 0 in the weight box (bodyweight), and RPE or other intensity is never a box the athlete has to fill: the coach's number stands unless they change it.
* **Exercise History:** A History button on every exercise shows each earlier day it was logged, with the weights and reps of every set and the journal note left that day.
* **Integrated Rest Timer:** Built-in countdown timer with sound chimes and quick-select presets (60s, 90s, 120s, etc.).
* **Video Demonstrations:** Movement titles overlaid on preview thumbnails linking to exercise explainer videos.
* **Personal Calendar:** Month-at-a-glance view showing their assigned workouts with green completion checkmarks.
* **Read-Only Protection:** Coaching administrative actions and edit buttons are automatically hidden in student mode.

### 3. Role Switcher & Mock Auth
* **1-Click Profile Switching:** Top-right user avatar lets you instantly toggle between coach profiles (e.g., *Coach Nishaan*) and various athlete profiles (*Alex Rivera*, *Maya Lin*, *Chris Evans*, etc.) for rapid testing.

---

## 🏗️ Architecture & Cloud Portability

The platform was built from the ground up for zero-friction transition between local SQLite and production cloud databases:

```
                  ┌───────────────────────────────────────────────┐
                  │           Google Cloud Run Container          │
                  │  (uvicorn app.main:app --port $PORT)          │
                  │                                               │
                  │  ┌───────────────┐     ┌───────────────────┐  │
Tailscale / Web ──┼─>│ FastAPI API   │<───>│ Responsive HTML5  │  │
                  │  │ (REST Routes) │     │ (wourkout UI)     │  │
                  │  └───────┬───────┘     └───────────────────┘  │
                  └──────────┼────────────────────────────────────┘
                             │
            ┌────────────────┴────────────────┐
            ▼                                 ▼
   Local Development:                Production Cloud:
   SQLite File (workout.db)          Google Cloud SQL / Supabase (PostgreSQL)
```

* **Database Abstraction:** Built on SQLAlchemy ORM. Configure `DATABASE_URL` to connect to PostgreSQL (e.g. Google Cloud SQL or Supabase) without code changes.
* **Stateless Container:** All session data, compliance reports, and workout logs persist in the database.
* **Cloud Run Port Compatibility:** Listens on `$PORT` (default 8000, automatically mapped to 8080 by Cloud Run).

---

## ☁️ Deployment Guide (Google Cloud Run & Cloud SQL)

### Step 1: Create a Google Cloud SQL (PostgreSQL) Instance
```bash
# 1. Create a PostgreSQL instance (f1-micro is free-tier eligible)
gcloud sql instances create workout-db \
    --database-version=POSTGRES_15 \
    --tier=db-f1-micro \
    --region=us-central1

# 2. Create the database and user
gcloud sql databases create workout_db --instance=workout-db
gcloud sql users create workout_user --instance=workout-db --password='YOUR_SECURE_PASSWORD'
```

### Step 2: Build & Push Container Image
```bash
gcloud auth configure-docker us-central1-docker.pkg.dev

gcloud builds submit --tag us-central1-docker.pkg.dev/YOUR_PROJECT_ID/workout-repo/workout-app:v1
```

### Step 3: Deploy to Cloud Run
```bash
gcloud run deploy workout-app \
    --image=us-central1-docker.pkg.dev/YOUR_PROJECT_ID/workout-repo/workout-app:v1 \
    --region=us-central1 \
    --platform=managed \
    --allow-unauthenticated \
    --add-cloudsql-instances=YOUR_PROJECT_ID:us-central1:workout-db \
    --set-env-vars="DATABASE_URL=postgresql+psycopg2://workout_user:YOUR_SECURE_PASSWORD@/workout_db?host=/cloudsql/YOUR_PROJECT_ID:us-central1:workout-db"
```

Set `SUPER_ADMIN_EMAILS` to the app owner's sign-in email (comma-separate several) so they can rename any exercise and edit the shared list's defaults.

The welcome email goes through Resend when the notification email settings below are set. Forgot password uses the same settings. Without them Supabase sends its invite email, and the temporary password reaches it as template data, so paste this into the Supabase dashboard under Authentication → Emails → Invite user (until then the invite only carries the choose-a-password link):

```html
<h2>Welcome to wourkout</h2>
<p>Your coach added you. Sign in at <a href="{{ .Data.sign_in_url }}">{{ .Data.sign_in_url }}</a> with:</p>
<p>Email: <strong>{{ .Email }}</strong><br>Temporary password: <strong>{{ .Data.temp_password }}</strong></p>
<p>Once you are in, you can choose your own password under Profile.</p>
<p>Or <a href="{{ .ConfirmationURL }}">choose a password now</a>.</p>
```

For notification emails, add `RESEND_API_KEY` (a GitHub Actions secret) and `NOTIFY_FROM_EMAIL` and `APP_URL` (GitHub Actions variables). `NOTIFY_FROM_EMAIL` is the From line on a domain verified with Resend, such as `wourkout <notifications@yourdomain.com>`; `APP_URL` is the site's address.

For workout reminders, add `CRON_SECRET` (a GitHub Actions secret, any long random string) and have a scheduler call the app every 15 minutes with it. Without `CRON_SECRET` the route answers 404 and no reminders go out; everything else works.

The free way is from the Supabase database itself, with the `pg_cron` and `pg_net` extensions (Database → Extensions). Run this once in the SQL editor, with the site's address and the secret filled in:

```sql
select vault.create_secret('<CRON_SECRET>', 'wourkout_cron_key');

select cron.schedule(
  'wourkout-reminders-15min',
  '*/15 * * * *',
  $cron$
  select net.http_post(
    url := 'https://<the site's address>/api/cron/reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Cron-Key', (select decrypted_secret from vault.decrypted_secrets where name = 'wourkout_cron_key')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $cron$
);
```

`select status_code, content, created from net._http_response order by created desc limit 5;` shows what the app answered; `200` with a count is a working schedule, `403` is a wrong key. To stop it: `select cron.unschedule('wourkout-reminders-15min');`.

A Cloud Scheduler job does the same thing, at about $0.10 a month once the billing account's three free jobs are taken:

```bash
gcloud scheduler jobs create http wourkout-reminders \
  --project workout-nish --location us-east1 \
  --schedule "*/15 * * * *" --http-method POST \
  --uri "https://<the site's address>/api/cron/reminders" \
  --headers "X-Cron-Key=<CRON_SECRET>"
```

**Invoices.** Coach tools → Payments sends invoices as a PDF by email. A gym admin sets the details printed on them (business name, address, currency symbol, an optional tax, days until due, the number prefix, and an optional Pay online link to a payment page of their own); the gym logo is printed too. A coach starts a schedule for an athlete (what it is for, price, quantity, every week, 2 weeks, 4 weeks or month, and the first date), and can bill someone else, such as a parent. On each date the reminder scheduler above issues the invoice, emails it from 8:00 on the clock of whoever set the schedule up, and moves the schedule to its next date. So scheduled invoices need the same `CRON_SECRET`, Resend settings and 15-minute scheduler as reminders, and nothing more. A schedule issues at most one invoice a day and a missed day is not made up with several. An email that fails leaves the invoice marked Not sent with a Send again button. A coach can also send a one-off invoice, open any invoice's PDF, preview a schedule's next invoice, mark invoices paid or void, and pause or remove a schedule. The app does not take payments: Pay online is only a link, and paid is marked by hand. Each issued invoice keeps its own copy of what was printed on it.

For printed handouts, set `SUPER_ADMIN_EMAILS` (a GitHub Actions variable) to the app owner's sign-in email. Handouts are off for every gym until the app owner turns them on: Exercise library → Gym features. A gym with handouts on gets a Handout button on the build screen (a page to print or save as a PDF: each day's exercises, then how to do each one with a picture and a code to scan for the video) and Handout descriptions in the exercise library.

Descriptions belong to the gym, not to the shared exercise list, and only one a coach has saved prints. Searching the library looks at exercise names first. If no name matches, it looks through those saved descriptions. To let coaches draft them with AI, add `OPENAI_API_KEY` (a GitHub Actions secret). A draft is kept beside the gym's text until a coach reads and saves it. Only the exercise's name, category and the coach's cues are sent; nothing about an athlete is. Each gym may ask for `AI_DRAFTS_PER_DAY` drafts a day (100 unless set), counted when asked for, so a fault cannot run up the bill. `OPENAI_MODEL` picks the model (`gpt-6-luna` unless set) and `OPENAI_BASE_URL` points at any service that speaks the same chat completions API. Without the key, coaches write descriptions by hand and everything else works.

Each description can carry up to three picture links, for the start, middle and end of the movement. A link is any `https://` address of a picture, or a Google Drive or Dropbox share link that anyone with the link can view. With no links, the handout prints the video's preview picture.

Quick add on the build screen uses the same key and its own per-gym switch, off until the app owner turns it on in the same Gym features list. In a gym with it on, the microphone button on a day lets a coach say or type the plan for that day ("call it Lower body, then B: back squats, 5 sets of 5 at 100, last two sets at 7-8 RPE"). The AI service returns a structured plan: a workout name if one was asked for, and rows with the name as said, a letter, and the dose. The app then matches each row to the library. Names come first; a saved handout description is used only when no name matches. One clear match is shown; several matches wait for the coach to pick. Chains, letters, and a per-set dose are kept. A chain already on the calendar can be named, moved, removed or given new sets as one thing. The coach sees the change plan and applies it. Only library exercises and chains are added. What the coach said, the library's exercise names, and the gym's chain names are sent to the AI service. Descriptions stay on the server. Listening uses the browser's own speech recognition (Chrome, Edge, Safari); elsewhere the coach types. Each gym may ask `AI_QUICK_ADDS_PER_DAY` times a day (200 unless set).

Quick add also changes what is already on the calendar: move or copy a day, repeat it for a number of weeks (up to 8) or to the end of a phase, move blocks down to make room for a new one, and edit, move or remove an exercise. The coach chooses the dates to work in: the week of the open day (the default), that week and the next, a phase, or custom dates up to 26 weeks. Only workouts on those dates (workout and phase names, exercises, sets and reps; not notes) are sent to the AI service with the words, and only those can be changed. A workout can still be moved, copied or repeated onto a later date. Each change is listed with what it would replace or erase, one that would erase logged sets starts unticked, and one undo takes back the whole plan.

Set `JWT_SECRET` (a GitHub Actions secret, any long random string) as well. It signs sign-in tokens; without it the app uses a fallback that is written in this repository. Setting or changing it signs everyone out once.

Each coach turns reminders on and picks one or more times of day under Notification settings (9:00 unless they change it). One athlete can have a different time, or none: Manage Users → Edit → Workout reminder email. An athlete's own time is read in their coach's time zone and goes out even when the coach's general reminders are off. A reminder is sent at each chosen time unless that person has already finished the day's workout, and the same time is not sent twice. Reminder emails also wait until the athlete has agreed we may contact them and has turned reminder email on. Patient sign-in links last `PATIENT_LINK_HOURS` (72 unless set).

---

## 💳 Plans (what gyms pay for wourkout)

Off until both Stripe values below are set. Until then there are no plans, trials or limits. Every gym that already exists when they are first set stays free, with every feature. A gym founded after that gets a 14-day trial of Plus, then its admin chooses Basic or Plus on the Plan page. The rules are in `app/plans.py`; the prices are in `scripts/stripe_setup.py`.

Use the ordinary Stripe account, not the Connect platform. Do all of this with a **test** key first, on a local or test copy of the site. Setting the values on the live site is what starts plans there: gyms founded while a test key is set could then "pay" with a test card.

1. Make the products, prices, billing page and webhook. The signing secret goes to a file and is not printed:
   ```bash
   STRIPE_SECRET_KEY=sk_test_... python scripts/stripe_setup.py --site https://your-site --secret-file ~/stripe-webhook-secret
   ```
   For a local copy, leave out `--site` and `--secret-file`, run `stripe listen --forward-to localhost:8000/api/stripe/webhook`, and use the secret it shows.
2. Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (GitHub Actions secrets for the live site), and `BILLING_CONTACT_EMAIL` (a variable) for gyms over 150 athletes.
3. In Stripe, under Settings → Billing → Subscriptions and emails, turn on retries and the emails for failed payments. Whatever Stripe does, a gym keeps working for 14 days after a payment fails.
4. Sales tax is not added unless `STRIPE_TAX=true`, which needs Stripe Tax set up first.
5. For real payments, run step 1 again with the live key and `--live`, then store the live values.

Trial and payment emails go out with the workout reminders, so they need `CRON_SECRET` and Resend.

---

## 🛠️ Local Development

### Prerequisites
* Python 3.10+
* SQLite 3

### Installation & Running
```bash
# Install dependencies
pip install -r requirements.txt

# Start local server
./run.sh

# Or start directly with uvicorn
python3 -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

---

## 📄 License
MIT License.
