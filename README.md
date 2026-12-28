# Qanoon AI — Pakistani Law Chatbot

Legal information assistant for Pakistani law. The FastAPI backend uses Gemini and hybrid FAISS/BM25 retrieval; the static HTML/CSS/JavaScript frontend displays cited answers.

## Run locally

Windows: double-click **`run_local.bat`** in the project folder. The first run creates the Python environment, installs the packages, asks for your Gemini key (saved in `backend\.env`), builds the search index if it is missing, then opens **http://localhost:8000**. Keep the window open while you chat; press Ctrl+C to stop.

macOS / Linux: `./run_local.sh`.

The one server on port 8000 serves both the website and the API, so every feature works locally: streamed answers, citations, source pop-ups and the saved-chats sidebar. Put the law PDFs in `backend/data` (only needed if the index has to be rebuilt with `python ingest.py`).

## Deploy

### Render API (free web service)

The root `render.yaml` defines the backend Blueprint. In Render, create a Blueprint from this repository and provide `GOOGLE_API_KEY` as a secret. This uses a paid Starter web service plus a 1 GB persistent disk; review the current Render pricing before confirming. The health endpoint is `/health`.

After the Cloudflare Pages URL is known, change the Render `ALLOWED_ORIGINS` environment variable from `*` to that exact origin (for example, `https://your-project.pages.dev`).

### Cloudflare Workers frontend (Wrangler)

This repository includes `wrangler.jsonc` for deploying the `frontend/` directory as static assets. Set the production Render API URL in `frontend/config.js`, then deploy from the repository root with `npx wrangler deploy`.

### Alternative: Cloudflare Pages frontend

Connect this GitHub repository as a Pages project with the root directory `frontend`, build command `node build.mjs`, and output directory `dist`. Set the Pages build environment variable `BACKEND_API_URL` to the Render service URL (for example, `https://ai-law-chatbot-api.onrender.com`). The build writes that URL into the generated `config.js`; the checked-in `config.js` continues to point local development to `localhost`.

### Required search index

The backend needs `backend/index/` (`chunks.json`, `index.faiss`, `index.pkl`) to answer questions. Build it locally with `python ingest.py` and commit it. The index contains text from public Pakistani statutes; the source PDFs themselves stay out of Git (add your own to `backend/data`). `/health` reports `index_ready`.

## Public deployment limits

To protect the shared Gemini quota, the hosted API allows 30 questions per visitor per hour and 400 per hour overall (set `RATE_LIMIT_PER_HOUR` / `RATE_LIMIT_GLOBAL_PER_HOUR`; `0` turns a limit off). Running locally is never limited. Bring your own free Gemini key from Google AI Studio.

## License

MIT, see `LICENSE`.

## Disclaimer

Qanoon AI provides legal information, not legal advice. Answers can be incomplete or wrong: check anything important against the source text and a qualified lawyer.
