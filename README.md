# GlobalPulse

A Next.js frontend and FastAPI backend in one repository.

## Structure

```text
frontend/             Next.js application (App Router and TypeScript)
  src/app/            Pages, layout, and global styles
backend/              FastAPI application
  app/api/            API route modules
  app/main.py         Application entry point
```

## Getting started

Requirements: Node.js 20.9 or newer, pnpm, and Python 3.10 or newer. Install pnpm following the [official instructions](https://pnpm.io/installation).

Start the API in one terminal:

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -e .
uvicorn app.main:app --reload
```

Start the frontend in another terminal:

```bash
cd frontend
pnpm install
pnpm dev
```

Open http://localhost:3000. The backend runs at http://127.0.0.1:8000; its interactive API documentation is at http://127.0.0.1:8000/docs. The frontend proxies `/api/*` to the backend, so http://localhost:3000/api/health reaches the health endpoint. Set `BACKEND_URL` in `frontend/.env.local` if the backend is hosted elsewhere, and restart Next.js after changing it.
