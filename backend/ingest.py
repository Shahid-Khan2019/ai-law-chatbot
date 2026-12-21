"""Reads PDFs in data/, splits them, embeds them with Gemini, saves a local index.
Safe to stop and re-run: it resumes where it stopped.
If you remove/replace a PDF, delete the 'index' folder first."""
import json, re, time, sys
from pypdf import PdfReader
from langchain_core.documents import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_community.vectorstores import FAISS
from langchain_community.embeddings import FastEmbedEmbeddings
import config


def clean(t: str) -> str:
    t = t.replace("\u00ad", "-")
    t = re.sub(r"-\n(?=[a-z])", "", t)
    t = re.sub(r"[ \t]+", " ", t)
    return re.sub(r"\n{3,}", "\n\n", t).strip()


def load_chunks():
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=config.CHUNK_SIZE, chunk_overlap=config.CHUNK_OVERLAP,
        separators=["\n\n", "\n", ". ", " "])
    chunks = []
    pdfs = sorted(config.DATA_DIR.glob("*.pdf"))
    if not pdfs:
        sys.exit(f"No PDFs found in {config.DATA_DIR}")
    for pdf in pdfs:
        name = pdf.stem.title() if pdf.stem.isupper() else pdf.stem
        reader = PdfReader(str(pdf))
        empty = 0
        for i, page in enumerate(reader.pages, start=1):
            text = clean(page.extract_text() or "")
            if len(text) < 30:
                empty += 1
                continue
            if len(re.findall(r"^\s*\d+[A-Z]?\.\s", text, re.M)) >= 15:
                continue  # skip table-of-contents pages
            for part in splitter.split_text(text):
                chunks.append({"text": part, "source": name, "page": i})
        if empty > len(reader.pages) * 0.5:
            print(f"WARNING: {pdf.name} looks scanned (little selectable text). Use a text-based PDF.")
        print(f"Read {pdf.name}: {len(reader.pages)} pages")
    return chunks


def main():
    config.INDEX_DIR.mkdir(exist_ok=True)
    chunks = load_chunks()
    chunks_file = config.INDEX_DIR / "chunks.json"
    state_file = config.INDEX_DIR / "state.json"

    # If the PDFs changed since last run, the saved progress is invalid.
    sig = [len(chunks), chunks[0]["text"][:50], chunks[-1]["text"][:50]]
    state = json.loads(state_file.read_text(encoding="utf-8")) if state_file.exists() else {}
    if state.get("sig") != sig:
        if state.get("done"):
            print("Documents changed since last run. Delete the 'index' folder and run again.")
            sys.exit(1)
        state = {"sig": sig, "done": 0}

    chunks_file.write_text(json.dumps(chunks, ensure_ascii=False), encoding="utf-8")
    emb = FastEmbedEmbeddings(model_name=config.EMBED_MODEL)
    total = len(chunks)
    done = state["done"]
    store = FAISS.load_local(str(config.INDEX_DIR), emb, allow_dangerous_deserialization=True) if done else None
    print(f"{total} chunks total, {done} already indexed.")

    while done < total:
        batch = chunks[done:done + config.EMBED_BATCH]
        docs = [Document(page_content=c["text"], metadata={"source": c["source"], "page": c["page"]}) for c in batch]
        for attempt in range(6):
            try:
                if store is None:
                    store = FAISS.from_documents(docs, emb)
                else:
                    store.add_documents(docs)
                break
            except Exception as e:
                msg = str(e)
                if "429" in msg or "quota" in msg.lower() or "RESOURCE_EXHAUSTED" in msg:
                    print(f"Rate limit hit, waiting 70s (try {attempt+1}/6)...")
                    time.sleep(70)
                else:
                    raise
        else:
            print("Daily limit probably reached. Progress is saved. Run again later.")
            return
        done += len(batch)
        store.save_local(str(config.INDEX_DIR))
        state["done"] = done
        state_file.write_text(json.dumps(state), encoding="utf-8")
        print(f"Indexed {done}/{total}")
        if done < total:
            time.sleep(config.EMBED_PAUSE)
    print("Finished. Now run: uvicorn main:app --reload")


if __name__ == "__main__":
    main()
