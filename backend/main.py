from typing import List, Literal
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import config
import traceback

app = FastAPI(title="AI Law Chatbot (Pakistan)")
app.add_middleware(CORSMiddleware, allow_origins=config.ALLOWED_ORIGINS,
                   allow_methods=["*"], allow_headers=["*"])

_rag = None


def get_rag():
    global _rag
    if _rag is None:
        from rag import LawRAG
        _rag = LawRAG()
    return _rag


class Msg(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatIn(BaseModel):
    question: str = Field(min_length=2, max_length=1500)
    history: List[Msg] = []


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/chat")
def chat(body: ChatIn):
    if not (config.INDEX_DIR / "chunks.json").exists():
        raise HTTPException(503, "Index not built yet. Run python ingest.py first.")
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
