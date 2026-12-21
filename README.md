# Resona

Resona is a local-first research workspace. Import PDFs and BibTeX, search the indexed text, and open a match on the original page. The default install does not call a hosted model and does not send papers off the machine.

## What works

- Project-scoped paper library with content-addressed PDF storage
- Duplicate detection by SHA-256
- BibTeX records, including metadata-only entries with no full text
- SQLite FTS5 search, including exact phrases
- PDF reader that opens the matching page
- Optional provider settings for Ollama, OpenAI, Anthropic, Google Gemini, and Kimi

Ask currently searches papers already imported into the project. It does not write an AI answer. Live discovery, the multi-agent research run, manuscript audit, and exports are not implemented yet.

## Prerequisites

- Python 3.14
- Node.js 20+

Ollama is optional. Local library search works without it.

## Setup

```bash
cd backend
python3.14 -m venv .venv
source .venv/bin/activate
pip install -e .

cd ../frontend
npm install
```

Copy `backend/.env.example` to `backend/.env` only if you want to override defaults. Do not commit `.env` or `.resona-runtime.json`.

## Run

From the repository root:

```bash
make dev
```

Or start each process yourself:

```bash
cd backend
source .venv/bin/activate
uvicorn app.main:app --reload --port 8000
```

```bash
cd frontend
npm run dev
```

Open `http://localhost:3000`. The API is `http://localhost:8000`. API docs are at `http://localhost:8000/docs`.

## Test

```bash
make test
```

The library tests use synthetic fixtures only. Those documents are invented for software checks and are not research papers.

## Configuration

Settings use the `RESONA_` prefix. See [`backend/README.md`](backend/README.md) and [`backend/.env.example`](backend/.env.example).

Hosted providers stay unused until you choose one in Preferences and save a key. Runtime overrides are stored locally as `.resona-runtime.json`.

## License

Apache-2.0
