from typing import List, Literal
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pathlib import Path
from pydantic import BaseModel, Field, ValidationError
import config
import json
import threading
import time
import traceback

app = FastAPI(title="AI Law Chatbot (Pakistan)")
app.add_middleware(CORSMiddleware, allow_origins=config.ALLOWED_ORIGINS,
                   allow_methods=["*"], allow_headers=["*"], max_age=7200)

_rag = None
_rag_lock = threading.Lock()


def get_rag():
    global _rag
    with _rag_lock:
        if _rag is None:
            from rag import LawRAG
            _rag = LawRAG()
    return _rag


def _index_present():
    return all((config.INDEX_DIR / n).is_file() for n in ("chunks.json", "index.faiss", "index.pkl"))


@app.on_event("startup")
def warm_up():
    # Load the model + index in the background so the port opens immediately
    # but the first question does not pay the loading cost.
    def _load():
        try:
            if _index_present():
                rag = get_rag()
                rag.retrieve("Section 302 punishment")  # warm the embedding model so the first real question is fast
        except Exception:
            traceback.print_exc()
    threading.Thread(target=_load, daemon=True).start()


class Msg(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatIn(BaseModel):
    question: str = Field(min_length=2, max_length=1500)
    history: List[Msg] = []


@app.get("/health")
def health():
    required_index_files = ("chunks.json", "index.faiss", "index.pkl")
    missing_index_files = [
        name for name in required_index_files
        if not (config.INDEX_DIR / name).is_file()
    ]
    return {"status": "ok", "index_ready": not missing_index_files,
            "missing_index_files": missing_index_files, "rag_ready": _rag is not None}


def _friendly(e: Exception):
    message = str(e)
    lowered = message.lower()
    if "429" in message or "quota" in lowered or "resource_exhausted" in lowered:
        return 429, "The free AI quota is used up for now. Please try again in a minute."
    if "timeout" in lowered or "timed out" in lowered:
        return 504, "The AI response timed out. Please try again."
    return 500, f"Something went wrong: {message[:200]}"


def _missing_index():
    return [n for n in ("chunks.json", "index.faiss", "index.pkl") if not (config.INDEX_DIR / n).is_file()]


def _event(obj) -> bytes:
    return (json.dumps(obj, ensure_ascii=False) + "\n").encode("utf-8")


@app.post("/chat/stream")
async def chat_stream(request: Request):
    # The browser sends this as text/plain on purpose: that is a "simple" CORS request, so it skips the
    # extra OPTIONS pre-flight round-trip (about one network round-trip saved per question).
    try:
        body = ChatIn.model_validate_json(await request.body())
    except ValidationError:
        raise HTTPException(422, "Invalid request body")
    missing = _missing_index()
    if missing:
        raise HTTPException(503, "Search index is not installed on the server. Missing: " + ", ".join(missing))
    history = [m.model_dump() for m in body.history]

    def gen():
        t0 = time.perf_counter()
        try:
            if _rag is None:
                yield _event({"type": "status", "message": "Waking up the legal database. This only happens after a quiet period."})
            rag = get_rag()
            t1 = time.perf_counter()
            q, messages, sources = rag.prepare(body.question, history)
            t2 = time.perf_counter()
            yield _event({"type": "sources", "sources": sources, "standalone_question": q})
            sent = 0
            first = None
            for piece in rag.stream(messages):
                if first is None:
                    first = time.perf_counter()
                sent += 1
                yield _event({"type": "token", "text": piece})
            if not sent:
                yield _event({"type": "error", "message": "The AI returned no answer for this question. Please rephrase it and try again."})
                return
            yield _event({"type": "done"})
            print(f"[timing] load={t1-t0:.1f}s retrieve+rewrite={t2-t1:.1f}s "
                  f"first_token={(first or t2)-t2:.1f}s total={time.perf_counter()-t0:.1f}s", flush=True)
        except Exception as e:
            traceback.print_exc()
            yield _event({"type": "error", "message": _friendly(e)[1]})

    return StreamingResponse(gen(), media_type="application/x-ndjson",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.post("/chat")
def chat(body: ChatIn):
    missing = _missing_index()
    if missing:
        raise HTTPException(
            503,
            f"Search index is not installed on the server. Missing: {', '.join(missing)}. "
            "Upload the index files to the configured INDEX_DIR.",
        )
    try:
        return get_rag().answer(body.question, [m.model_dump() for m in body.history])
    except Exception as e:
        traceback.print_exc()
        status, msg = _friendly(e)
        raise HTTPException(status, msg)


# ---- Local mode: serve the website from this same server ---------------------------------
# With the frontend folder next to backend/, opening http://localhost:8000 gives the full app
# (chat, sidebar, streaming, citations) from one process, with no separate web server needed.
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
if FRONTEND_DIR.is_dir():
    @app.get("/config.js", include_in_schema=False)
    def local_config():
        return Response("window.API_URL = location.origin;\n", media_type="application/javascript",
                        headers={"Cache-Control": "no-store"})

    # Must be registered last so the API routes above take priority.
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")
