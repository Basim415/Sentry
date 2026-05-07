# Sentry — AI Security Action Validator

An AI agent that interprets natural language security tasks, generates step-by-step execution plans,
and validates each planned action through a deterministic policy engine before anything is executed.

## Architecture

```
User Task (natural language)
        │
        ▼
  ┌─────────────────────┐
  │   FastAPI Backend    │
  │    (main.py)         │
  └────────┬────────────┘
           │
           ▼
  ┌─────────────────────┐
  │  LangGraph Pipeline  │
  │    (agent.py)        │
  │                      │
  │  Node 1: plan_task   │  ← LLM breaks task into discrete actions
  │  Node 2: validate    │  ← Policy engine evaluates each action
  │  Node 3: summarize   │  ← LLM writes human-readable summary
  │  Node 4: persist     │  ← Writes full run to SQLite audit log
  └────────┬────────────┘
           │
           ▼
  ┌─────────────────────┐
  │   Policy Engine      │
  │  (policy_engine.py)  │
  │                      │
  │  Loads YAML rules    │
  │  per role            │
  │  → ALLOWED           │
  │  → BLOCKED           │
  │  → ESCALATE          │
  └─────────────────────┘
           │
           ▼
  ┌─────────────────────┐
  │   SQLite Audit Log   │
  │      (db.py)         │
  │  audit_runs table    │
  │  audit_steps table   │
  └─────────────────────┘
           │
           ▼
  ┌─────────────────────┐
  │   React Dashboard    │
  │   (App.jsx)          │
  │  Real-time SSE       │
  │  Audit log viewer    │
  └─────────────────────┘
```

## Setup

### Prerequisites
- Python 3.11+
- Node.js 18+
- Anthropic API key

### Option A: Docker (recommended)

```bash
export ANTHROPIC_API_KEY=sk-ant-...
docker-compose up --build
```

Frontend: http://localhost:5173
Backend API: http://localhost:8000
API docs: http://localhost:8000/docs

### Option B: Manual

**Backend:**
```bash
cd backend
pip install -r requirements.txt
export ANTHROPIC_API_KEY=sk-ant-...
uvicorn main:app --reload --port 8000
```

**Frontend:**
```bash
cd frontend
npm install
npm run dev
```

## Policy Files

Policies live in `policies/` as YAML files, one per role:

- `readonly.yaml` — most restrictive, view-only
- `analyst.yaml`  — can scan, query, report; no destructive changes
- `admin.yaml`    — full access with guardrails on catastrophic actions

Each file defines `blocked` and `escalate` rule lists. Each rule has:
- `pattern`: comma-separated keywords to match against the action
- `reason`: plain-English explanation returned to the user
- `safer_alternative`: what to do instead

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | /api/validate | Run full pipeline, return complete result |
| GET | /api/validate/stream | SSE stream of step-by-step verdicts |
| GET | /api/audits | Full audit log |
| GET | /api/audits/{run_id} | Single run detail |
| GET | /api/roles | Available roles |
