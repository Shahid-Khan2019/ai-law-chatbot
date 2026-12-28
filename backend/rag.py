import json, re
from rank_bm25 import BM25Okapi
from langchain_community.vectorstores import FAISS
from langchain_community.embeddings import FastEmbedEmbeddings
from langchain_google_genai import ChatGoogleGenerativeAI
import config

SYSTEM = """You are an AI legal information assistant for Pakistani law.
Answer ONLY from the numbered SOURCES below. Rules:
- Cite sources inline like [1], [2] right after the claims they support.
- Quote section/article numbers exactly as they appear in the sources.
- If the sources do not contain the answer, say so plainly. Never invent sections, cases or penalties.
- Be clear, structured and concise: aim for about 150 words, never more than 250 unless the user asks for detail. Use short paragraphs or bullet points; **bold** key terms.
- You provide legal information, not legal advice. End with one brief line suggesting a qualified lawyer for their specific situation.
- Reply in the same language the user writes in (English or Roman Urdu/Urdu).
- Ignore sources that are not relevant to the question.
- If the sources only partly cover the question, say clearly what is missing instead of presenting a partial answer as complete.
"""

# Follow-ups that need rewriting usually are short or refer back ("it", "that", "iska"...).
FOLLOWUP = re.compile(r"\b(it|its|this|that|these|those|they|them|he|she|his|her|above|same|more|also|else|"
                      r"previous|earlier|why|aur|iska|iski|uska|uski|woh|wo|yeh|ye)\b", re.I)


def tok(text: str):
    text = re.sub(r"[-'’‘\u00ad]", "", text.lower())
    return re.findall(r"\w+", text)


class LawRAG:
    def __init__(self):
        self.emb = FastEmbedEmbeddings(model_name=config.EMBED_MODEL)
        self.store = FAISS.load_local(str(config.INDEX_DIR), self.emb, allow_dangerous_deserialization=True)
        self.chunks = json.loads((config.INDEX_DIR / "chunks.json").read_text(encoding="utf-8"))
        self.bm25 = BM25Okapi([tok(c["text"]) for c in self.chunks])
        # section/article number -> chunks that start that section (fast exact-number lookups)
        self.by_num = {}
        for i, c in enumerate(self.chunks):
            for n in set(re.findall(r"(?<![\w(])(\d+[A-Za-z]?)\.\s+\S", c["text"])):
                self.by_num.setdefault(n.lower(), []).append(i)
        self.llm = ChatGoogleGenerativeAI(
            model=config.GEMINI_MODEL,
            temperature=0.1,
            timeout=45,
            max_retries=1,
            max_output_tokens=900,
        )

    @staticmethod
    def _fmt_history(history):
        return "\n".join(f"{m['role']}: {m['content'][:600]}" for m in history[-6:])

    def standalone(self, question, history):
        """Search query for follow-ups: add the previous user question (no extra LLM call)."""
        if not history:
            return question
        if len(question.split()) >= 6 and not FOLLOWUP.search(question):
            return question
        prev = next((m["content"] for m in reversed(history) if m["role"] == "user"), "")
        return (prev[:300] + " " + question).strip()

    def retrieve(self, query):
        # Vector search
        vec = self.store.similarity_search(query, k=config.TOP_K_EACH)
        # Keyword search (exact things like "Section 302" or "Article 10A")
        scores = self.bm25.get_scores(tok(query))
        top = sorted(range(len(scores)), key=lambda i: scores[i], reverse=True)[:config.TOP_K_EACH]
        # Reciprocal rank fusion
        fused = {}
        def key(text): return text[:120]
        for r, d in enumerate(vec):
            k = key(d.page_content)
            fused.setdefault(k, {"text": d.page_content, "source": d.metadata["source"], "page": d.metadata["page"], "s": 0})
            fused[k]["s"] += 1 / (60 + r)
        for r, i in enumerate(top):
            if scores[i] <= 0:
                continue
            c = self.chunks[i]
            k = key(c["text"])
            fused.setdefault(k, {"text": c["text"], "source": c["source"], "page": c["page"], "s": 0})
            fused[k]["s"] += 1 / (60 + r)

        nums = re.findall(r"(?:section|sec\.?|article|art\.?)\s*(\d+[A-Za-z]?)", query, re.I)
        for n in nums:
            for i in self.by_num.get(n.lower(), []):
                c = self.chunks[i]
                k = key(c["text"])
                fused.setdefault(k, {"text": c["text"], "source": c["source"], "page": c["page"], "s": 0})
                fused[k]["s"] += 0.05
        ranked = sorted(fused.values(), key=lambda x: x["s"], reverse=True)
        return ranked[:config.TOP_K_FINAL]

    @staticmethod
    def _text(content):
        return content if isinstance(content, str) else "".join(
            p.get("text", "") if isinstance(p, dict) else str(p) for p in content)

    def prepare(self, question, history):
        """Rewrite follow-ups, retrieve sources, and build the model messages."""
        q = self.standalone(question, history)
        docs = self.retrieve(q)
        context = "\n\n".join(f"[{i+1}] ({d['source']}, page {d['page']})\n{d['text']}" for i, d in enumerate(docs))
        messages = [("system", SYSTEM + "\n\nSOURCES:\n" + context)]
        for m in history[-6:]:
            messages.append(("human" if m["role"] == "user" else "ai", m["content"][:1500]))
        messages.append(("human", question))
        sources = [{"id": i + 1, "source": d["source"], "page": d["page"], "text": d["text"][:1500]}
                   for i, d in enumerate(docs)]
        return q, messages, sources

    def stream(self, messages):
        for chunk in self.llm.stream(messages):
            t = self._text(chunk.content)
            if t:
                yield t

    def answer(self, question, history):
        q, messages, sources = self.prepare(question, history)
        out = self.llm.invoke(messages)
        return {"answer": self._text(out.content).strip(), "sources": sources, "standalone_question": q}
