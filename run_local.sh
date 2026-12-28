#!/usr/bin/env bash
# Run Qanoon AI locally (macOS / Linux). Usage: ./run_local.sh
set -e
cd "$(dirname "$0")/backend"
export PYTHONUTF8=1
PORT=${PORT:-8000}
[ -d .venv ] || python3 -m venv .venv
source .venv/bin/activate
if ! cmp -s requirements.txt .venv/requirements.installed; then
  pip install -r requirements.txt && cp requirements.txt .venv/requirements.installed
fi
[ -f .env ] || { cp .env.example .env; echo "Created backend/.env - add your GOOGLE_API_KEY, then run again."; exit 1; }
grep -q '^GOOGLE_API_KEY=.' .env || { echo "Add your GOOGLE_API_KEY to backend/.env, then run again."; exit 1; }
[ -f index/chunks.json ] || python ingest.py
echo "Open http://localhost:$PORT  (Ctrl+C to stop)"
exec python -m uvicorn main:app --host 127.0.0.1 --port "$PORT"
