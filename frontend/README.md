# Resona frontend

Next.js app for the Resona workspace. It talks to the FastAPI backend at `http://localhost:8000`.

## Stack

- Next.js 16
- React 19
- TypeScript 5
- Tailwind CSS 4
- PDF.js for the paper reader

## Setup

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. Start the backend first, otherwise the workspace shows that the API is unreachable.

The current screens are Ask, Research runs, Paper library, Evidence, Manuscript, Experiments, and Updates. Ask searches imported papers. It does not generate an AI answer.
