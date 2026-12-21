# Resona Backend

FastAPI service that powers Resona. Wraps academic search APIs (ArXiv, Semantic Scholar, IEEE Xplore), PDF parsing via PyMuPDF, and a pluggable LLM layer that routes to Ollama, OpenAI, Anthropic, Google Gemini, or Moonshot Kimi behind a single interface.

## Stack

- Python 3.14
- FastAPI + Uvicorn (async)
- SQLAlchemy 2.x + aiosqlite (default), swappable via `RESONA_DATABASE_URL`
- pydantic-settings for configuration
- Hatchling build backend

## Layout

```
app/
  main.py            FastAPI app, CORS, lifespan, router wiring
  config.py          Settings (env-prefixed RESONA_)
  database.py        Async engine + session factory
  models.py          SQLAlchemy models
  schemas.py         Pydantic request/response models
  routers/           research, papers, annotations, insights, graph
  services/
    paper_fetcher.py     ArXiv / Semantic Scholar / IEEE Xplore clients
    paper_processor.py   PDF + BibTeX ingestion
    llm.py               Provider-agnostic chat completion
    summarizer.py        Per-paper insight extraction
    knowledge_graph.py   Concept + relation extraction across a project
```

## Install

Requires Python 3.14.

```bash
python3.14 -m venv .venv
source .venv/bin/activate
pip install -e .
```

## Run

```bash
uvicorn app.main:app --reload --port 8000
```

Interactive API docs at `http://localhost:8000/docs`. Health check at `GET /api/health`.

## Configuration

All settings live in `app/config.py`. Override via environment variables prefixed with `RESONA_`, or via `backend/.env`.

| Variable | Default | Notes |
|---|---|---|
| `RESONA_DATABASE_URL` | `sqlite+aiosqlite:///./resona.db` | Any SQLAlchemy async URL |
| `RESONA_LLM_PROVIDER` | `ollama` | One of `ollama`, `openai`, `anthropic`, `google`, `kimi` |
| `RESONA_OLLAMA_HOST` | `http://localhost:11434` | |
| `RESONA_OLLAMA_MODEL` | `llama3` | Model must already be pulled |
| `RESONA_OPENAI_API_KEY` | — | Required when provider is `openai` |
| `RESONA_OPENAI_MODEL` | `gpt-6-luna` | |
| `RESONA_ANTHROPIC_API_KEY` | — | Required when provider is `anthropic` |
| `RESONA_ANTHROPIC_MODEL` | `claude-haiku-5-5` | |
| `RESONA_GOOGLE_API_KEY` | — | Required when provider is `google` |
| `RESONA_GOOGLE_MODEL` | `gemini-helium` | |
| `RESONA_KIMI_API_KEY` | — | Required when provider is `kimi` |
| `RESONA_KIMI_MODEL` | `kimi-k3.1-pro` | e.g. `kimi-k3.1-pro`, `kimi-k3.1-pro-highspeed`, `kimi-k3` |
| `RESONA_KIMI_BASE_URL` | `https://api.moonshot.ai/v1` | Use `https://api.moonshot.cn/v1` for the China endpoint |
| `RESONA_SEMANTIC_SCHOLAR_API_KEY` | — | Optional; raises rate limits |
| `RESONA_IEEE_API_KEY` | — | Required for IEEE Xplore queries |
| `RESONA_CORS_ORIGINS` | localhost and 127.0.0.1 on ports 3000 and 3001 | JSON array |

## LLM provider switching

`app/services/llm.py` exposes `complete_chat(user_content, temperature)` and dispatches on `RESONA_LLM_PROVIDER`. To add a provider:

1. Install its client and add it to `pyproject.toml`.
2. Add a `_complete_<name>` async helper.
3. Add a branch in `complete_chat` and validation in `_ensure_provider_credentials`.
4. Add the model + key fields to `Settings` in `config.py`.

The four call sites (`extract_keywords`, `generate_summary`, `auto_tag`, `extract_graph_relations`) all go through `complete_chat`, so adding a provider does not require touching domain code.

## Database

Schema is created on startup via `Base.metadata.create_all` in the FastAPI lifespan. There are no migrations; delete `resona.db` to reset state during development. For anything beyond local use, swap to Postgres (`RESONA_DATABASE_URL=postgresql+asyncpg://...`) and add Alembic.

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/research` | Create a research project from a free-form query |
| `POST` | `/api/research/{id}/clarify` | Submit answers to clarification questions |
| `GET` | `/api/research/{id}` | Fetch a project |
| `GET` | `/api/research` | List projects |
| `GET` | `/api/papers?project_id=` | List papers in a project |
| `GET` | `/api/papers/{id}` | Fetch a single paper |
| `POST` | `/api/papers/upload?project_id=` | Upload a PDF or BibTeX file |
| `DELETE` | `/api/papers/{id}` | Delete a paper |
| `GET`/`POST` | `/api/papers/{id}/annotations` | List or create annotations |
| `PUT`/`DELETE` | `/api/annotations/{id}` | Update or delete an annotation |
| `GET`/`POST` | `/api/papers/{id}/insights` | Read or generate AI insights for a paper |
| `POST` | `/api/projects/{id}/insights` | Batch-generate insights for every paper in a project |
| `GET` | `/api/projects/{id}/graph` | Read the knowledge graph |
| `POST` | `/api/projects/{id}/graph/generate` | (Re)build the knowledge graph |

## License

Apache-2.0
