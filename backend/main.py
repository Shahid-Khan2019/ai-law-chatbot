from typing import List, Literal
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import config
import threading
import traceback

app = FastAPI(title="AI Law Chatbot (Pakistan)")
app.add_middleware(CORSMiddleware, allow_origins=config.ALLOWED_ORIGINS,
                   allow_methods=["*"], allow_headers=["*"])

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
                get_rag()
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
            "missing_index_files": missing_index_files}


@app.post("/chat")
def chat(body: ChatIn):
    required_index_files = ("chunks.json", "index.faiss", "index.pkl")
    missing_index_files = [
        name for name in required_index_files
        if not (config.INDEX_DIR / name).is_file()
    ]
    if missing_index_files:
        missing = ", ".join(missing_index_files)
        raise HTTPException(
            503,
            f"Search index is not installed on the server. Missing: {missing}. "
            "Upload the index files to the configured INDEX_DIR.",
        )
    try:
        return get_rag().answer(body.question, [m.model_dump() for m in body.history])
    except Exception as e:
        traceback.print_exc()
        message = str(e)
        lowered = message.lower()
        if "429" in message or "quota" in lowered or "resource_exhausted" in lowered:
            raise HTTPException(429, "The free AI quota is used up for now. Please try again in a minute.")
        if "timeout" in lowered or "timed out" in lowered:
            raise HTTPException(504, "The AI response timed out. Please try again.")
        raise HTTPException(500, f"Something went wrong: {message[:200]}")
