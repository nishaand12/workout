import logging
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import declarative_base, sessionmaker
from app.config import settings

logger = logging.getLogger(__name__)

# Handle SQLite vs PostgreSQL/Supabase
db_url = settings.DATABASE_URL.strip()

# Detect unconfigured placeholder password from Supabase dashboard template
if "[YOUR-PASSWORD]" in db_url or "YOUR-PASSWORD" in db_url:
    logger.warning("DATABASE_URL contains unconfigured placeholder [YOUR-PASSWORD]. Falling back to SQLite.")
    db_url = "sqlite:///./workout.db"

if db_url.startswith("postgres://"):
    db_url = db_url.replace("postgres://", "postgresql+psycopg://", 1)
elif db_url.startswith("postgresql://") and not db_url.startswith("postgresql+"):
    db_url = db_url.replace("postgresql://", "postgresql+psycopg://", 1)

def uses_transaction_pooler(url: str) -> bool:
    """Supabase's transaction pooler listens on 6543; its session pooler and Postgres on 5432.
    prepare_threshold is a psycopg 3 option, so only that driver is matched."""
    try:
        parsed = make_url(url)
        return parsed.port == 6543 and parsed.get_driver_name() == "psycopg"
    except Exception:
        return False

def build_engine(url: str):
    if url.startswith("sqlite"):
        return create_engine(
            url,
            connect_args={"check_same_thread": False},
            pool_pre_ping=True
        )
    else:
        # One Cloud Run instance runs many requests at once, and each request
        # holds a connection until its session is closed. pool_size 5 +
        # max_overflow 5 is 10, so the next checkout waits the default 30s
        # and raises QueuePool TimeoutError. That was the November outage.
        #
        # Supabase's session pooler (port 5432) keeps one Postgres backend per
        # client connection and caps clients at 15 on small computes. Cloud
        # Run scales to more than one instance, and two instances holding up
        # to 15 each ran it out on 20 Dec (EMAXCONNSESSION, 500s). So
        # production uses the transaction pooler (port 6543): it accepts many
        # more clients and hands a backend out only for each transaction.
        # It cannot keep prepared statements between transactions, so psycopg
        # must not prepare them (prepare_threshold=None). Nothing here relies
        # on session state; the one advisory lock is transaction scoped.
        # Overflow connections are closed when returned; an idle instance
        # keeps only pool_size. pool_pre_ping and pool_recycle drop
        # connections the pooler has already closed.
        connect_args = {"prepare_threshold": None} if uses_transaction_pooler(url) else {}
        return create_engine(
            url,
            connect_args=connect_args,
            pool_size=5,
            max_overflow=10,
            pool_timeout=30,
            pool_recycle=300,
            pool_pre_ping=True,
            pool_use_lifo=True,
        )

engine = build_engine(db_url)

# If PostgreSQL was configured, test connection; fall back to SQLite if unreachable or auth fails
if not db_url.startswith("sqlite"):
    try:
        with engine.connect() as conn:
            pass
    except Exception as exc:
        host_info = db_url.split("@")[-1] if "@" in db_url else db_url
        logger.error(
            f"Failed to connect to database at {host_info}: {exc}. "
            "Falling back to local SQLite database."
        )
        db_url = "sqlite:///./workout.db"
        engine = build_engine(db_url)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

def get_db():
    """One session per request. Always returned to the pool, including on errors."""
    db = SessionLocal()
    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()

