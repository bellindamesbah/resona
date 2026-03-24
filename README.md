# Resona

Open-source AI research assistant. Fetches, organizes, annotates, and analyzes academic papers using local LLMs via Ollama.

## Prerequisites

- Python 3.11+
- Node.js 20+
- [Ollama](https://ollama.com) running locally with a model pulled (e.g. `ollama pull llama3`)

## Backend Setup

```bash
cd backend
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -e .
```

### Configuration

Create `backend/.env` (optional):

```
RESONA_OLLAMA_MODEL=llama3
RESONA_SEMANTIC_SCHOLAR_API_KEY=your_key_here
RESONA_IEEE_API_KEY=your_key_here
```

### Run

```bash
cd backend
uvicorn app.main:app --reload --port 8000
```

API docs available at `http://localhost:8000/docs`.

## Frontend Setup

```bash
cd frontend
npm install
```

### Run

```bash
cd frontend
npm run dev
```

Open `http://localhost:3000`.

## How It Works

1. **Chat** — Describe your research area. Resona extracts keywords via Ollama and fetches papers from ArXiv, Semantic Scholar, and IEEE Xplore.
2. **Results** — Browse, filter, and upload papers. Click any paper to read its abstract and add annotations with color-coded highlights.
3. **Insights** — Generate AI summaries per paper: key contributions, mathematical insights, benchmarks, and open challenges.
4. **Knowledge Graph** — Build an interactive concept map linking ideas across your paper collection.

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/research` | Submit research query |
| POST | `/api/research/{id}/clarify` | Answer clarification questions |
| GET | `/api/research/{id}` | Get project details |
| GET | `/api/papers?project_id=X` | List papers |
| POST | `/api/papers/upload` | Upload PDF or BibTeX |
| POST | `/api/papers/{id}/annotations` | Create annotation |
| POST | `/api/papers/{id}/insights` | Generate AI insights |
| GET | `/api/projects/{id}/graph` | Get knowledge graph |
| POST | `/api/projects/{id}/graph/generate` | Generate knowledge graph |

## License

Apache-2.0
