import os

class Settings:
    PROJECT_NAME: str = "wourkout"
    PORT: int = int(os.getenv("PORT", 8000))
    HOST: str = os.getenv("HOST", "0.0.0.0")
    DATABASE_URL: str = os.getenv("DATABASE_URL", "sqlite:///./workout.db").strip()
    SEED_DATA_PATH: str = os.getenv("SEED_DATA_PATH", "reference/clean_seed_data.json")

    # Supabase & Auth
    SUPABASE_URL: str = os.getenv("SUPABASE_URL", "https://kqznlgtnexcsgpgifaou.supabase.co").strip().rstrip("/")
    SUPABASE_ANON_KEY: str = os.getenv("SUPABASE_ANON_KEY", os.getenv("SUPABASE_KEY", "")).strip()
    SUPABASE_SERVICE_ROLE_KEY: str = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    # Signs every session token and stop-reminders link. The fallback is public
    # (it is in the repository), so production must set JWT_SECRET; an empty
    # value from the deploy workflow counts as unset.
    JWT_SECRET: str = os.getenv("JWT_SECRET", "").strip() or "wourkout-secret-salt-key-2026"
    ACCESS_TOKEN_EXPIRE_HOURS: int = 168  # 7 days
    # Athletes mostly use the site from a phone, so their sign-in lasts much longer and is
    # renewed each time they open the app. Coaches and admins keep the shorter session.
    ATHLETE_SESSION_DAYS: int = int(os.getenv("ATHLETE_SESSION_DAYS", 90))

    # The app owner: may rename any exercise or change its category, and edit the shared
    # list's defaults. Comma-separated sign-in emails.
    SUPER_ADMIN_EMAILS: frozenset = frozenset(
        email.strip().lower() for email in os.getenv("SUPER_ADMIN_EMAILS", "").split(",") if email.strip()
    )

    # While on, an exercise any coach adds goes into the list every gym shares. Turn it off once
    # the shared list is big enough: from then on what a coach adds stays in their own gym, and
    # only the app owner adds to, renames or recategorises the shared list. Nothing already in
    # the list changes, and it can be turned back on.
    SHARED_LIBRARY_OPEN: bool = os.getenv("SHARED_LIBRARY_OPEN", "").strip().lower() not in ("false", "0", "no", "off")

    # Notification emails go through Resend (resend.com). Leave these unset and no email is
    # sent; the in-app notifications still work.
    RESEND_API_KEY: str = os.getenv("RESEND_API_KEY", "").strip()
    # The From line, on a domain verified with Resend: "wourkout <notifications@yourdomain.com>".
    NOTIFY_FROM_EMAIL: str = os.getenv("NOTIFY_FROM_EMAIL", "").strip()
    # Where the app lives, for the link at the foot of each email.
    APP_URL: str = os.getenv("APP_URL", "").strip().rstrip("/")

    # Exercise descriptions for printed handouts can be drafted by an OpenAI model. Leave the key
    # unset and coaches write them by hand; everything else about handouts still works.
    OPENAI_API_KEY: str = os.getenv("OPENAI_API_KEY", "").strip()
    OPENAI_MODEL: str = os.getenv("OPENAI_MODEL", "").strip() or "gpt-6-luna"
    # Any service that speaks OpenAI's chat completions API.
    OPENAI_BASE_URL: str = (os.getenv("OPENAI_BASE_URL", "").strip() or "https://api.openai.com/v1").rstrip("/")
    # The most drafts one gym may ask for in a day, so a mistake cannot run up the bill.
    AI_DRAFTS_PER_DAY: int = int(os.getenv("AI_DRAFTS_PER_DAY", "").strip() or 100)
    # How many times a day one gym may ask the model to read a quick add.
    AI_QUICK_ADDS_PER_DAY: int = int(os.getenv("AI_QUICK_ADDS_PER_DAY", "").strip() or 200)

    # What gyms pay for wourkout (app/plans.py). While either Stripe value is unset there are no
    # plans, trials or limits, and every gym works as before. Gyms that already exist when both
    # are first set stay free.
    STRIPE_SECRET_KEY: str = os.getenv("STRIPE_SECRET_KEY", "").strip()
    STRIPE_WEBHOOK_SECRET: str = os.getenv("STRIPE_WEBHOOK_SECRET", "").strip()
    # Turn on only once Stripe Tax is set up in Stripe: it then adds sales tax at checkout.
    STRIPE_TAX: bool = os.getenv("STRIPE_TAX", "").strip().lower() in ("true", "1", "yes", "on")
    # Shown to a gym with more athletes than the biggest plan covers.
    BILLING_CONTACT_EMAIL: str = os.getenv("BILLING_CONTACT_EMAIL", "").strip()

    # A patient's sign-in link stops working this long after it is sent.
    PATIENT_LINK_HOURS: int = int(os.getenv("PATIENT_LINK_HOURS", 72))
    # Workout reminders are sent when a scheduler calls POST /api/cron/reminders with this value
    # in the X-Cron-Key header. Leave it unset and the route answers 404: no reminders are sent.
    CRON_SECRET: str = os.getenv("CRON_SECRET", "").strip()

settings = Settings()
