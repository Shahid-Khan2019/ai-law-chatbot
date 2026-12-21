# Qanoon AI — Pakistani Law Chatbot

Legal information assistant for Pakistani law. The FastAPI backend uses Gemini and hybrid FAISS/BM25 retrieval; the static HTML/CSS/JavaScript frontend displays cited answers.

## Run locally

1. Put the source PDFs in `backend/data/`.
2. Set `GOOGLE_API_KEY` in `backend/.env`.
3. From `backend/`, install `requirements.txt`, run `python ingest.py`, then start the API with `uvicorn main:app --reload --port 8000`.
4. Serve `frontend/` locally (for example, `python -m http.server 8080`) and open `http://localhost:8080`.

## Deploy

### Render API (free web service)

The root `render.yaml` defines the backend Blueprint. In Render, create a Blueprint from this repository and provide `GOOGLE_API_KEY` as a secret. This uses a paid Starter web service plus a 1 GB persistent disk; review the current Render pricing before confirming. The health endpoint is `/health`.

After the Cloudflare Pages URL is known, change the Render `ALLOWED_ORIGINS` environment variable from `*` to that exact origin (for example, `https://your-project.pages.dev`).

### Cloudflare Workers frontend (Wrangler)

This repository includes `wrangler.jsonc` for deploying the `frontend/` directory as static assets. Set the production Render API URL in `frontend/config.js`, then deploy from the repository root with `npx wrangler deploy`.

### Alternative: Cloudflare Pages frontend

Connect this GitHub repository as a Pages project with the root directory `frontend`, build command `node build.mjs`, and output directory `dist`. Set the Pages build environment variable `BACKEND_API_URL` to the Render service URL (for example, `https://ai-law-chatbot-api.onrender.com`). The build writes that URL into the generated `config.js`; the checked-in `config.js` continues to point local development to `localhost`.

### Required search index

The backend needs `backend/index/` (`chunks.json`, `index.faiss`, `index.pkl`) to answer questions. Build it locally with `python ingest.py` and commit it (this repo is private; keep it private, since the index contains law text). The source PDFs stay out of Git. `/health` reports `index_ready`.
