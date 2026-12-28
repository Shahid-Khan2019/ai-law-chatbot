import os
from pathlib import Path
from dotenv import load_dotenv

BASE = Path(__file__).parent
load_dotenv(BASE / ".env")

DATA_DIR = BASE / "data"
INDEX_DIR = Path(os.getenv("INDEX_DIR", str(BASE / "index")))
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
EMBED_MODEL = "BAAI/bge-small-en-v1.5"
ALLOWED_ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "*").split(",") if o.strip()]

CHUNK_SIZE = 1100
CHUNK_OVERLAP = 150
EMBED_BATCH = 256          # chunks per embedding request group
EMBED_PAUSE = 0          # seconds between groups (keeps under free per-minute limit)
TOP_K_FINAL = 10
TOP_K_EACH = 15

# Abuse protection for the public deployment (0 disables a limit). Never applied to localhost.
RATE_LIMIT_PER_HOUR = int(os.getenv("RATE_LIMIT_PER_HOUR", "30"))               # questions per visitor per hour
RATE_LIMIT_GLOBAL_PER_HOUR = int(os.getenv("RATE_LIMIT_GLOBAL_PER_HOUR", "400"))  # questions for everyone per hour
