"""
Sentry — AI Security Action Validator
FastAPI backend: receives natural language security tasks, runs the LangGraph agent pipeline,
validates every planned action through the policy engine, and streams results to clients.
"""

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from typing import Optional
import json
import asyncio
import uuid
from datetime import datetime

from backend.agent import run_agent_pipeline, run_agent_pipeline_stream
from backend.db import init_db, get_all_audits, get_audit_by_run_id

app = FastAPI(title="Sentry AI Security Action Validator", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

init_db()


class TaskRequest(BaseModel):
    task: str
    role: str = "analyst"  # analyst | admin | readonly


class TaskResponse(BaseModel):
    run_id: str
    task: str
    role: str
    steps: list
    overall_verdict: str
    summary: str
    timestamp: str


@app.get("/")
def root():
    return {"status": "Sentry is running", "version": "1.0.0"}


@app.post("/api/validate", response_model=TaskResponse)
async def validate_task(req: TaskRequest):
    """
    Main endpoint: takes a natural language security task and role,
    runs it through the full agent + policy pipeline,
    returns the full validated plan.
    """
    if not req.task.strip():
        raise HTTPException(status_code=400, detail="Task cannot be empty")

    run_id = str(uuid.uuid4())[:8]
    result = await run_agent_pipeline(task=req.task, role=req.role, run_id=run_id)
    return result


@app.get("/api/validate/stream")
async def validate_task_stream(task: str, role: str = "analyst"):
    """
    SSE streaming endpoint — sends each step verdict as it is evaluated
    so the React dashboard can update in real time.
    """
    run_id = str(uuid.uuid4())[:8]

    async def event_generator():
        async for event in run_agent_pipeline_stream(task=task, role=role, run_id=run_id):
            yield f"data: {json.dumps(event)}\n\n"
            await asyncio.sleep(0.05)

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@app.get("/api/audits")
def list_audits(limit: int = 50):
    """Return the audit log — every past run, its steps, verdicts, and confidence scores."""
    return get_all_audits(limit=limit)


@app.get("/api/audits/{run_id}")
def get_audit(run_id: str):
    audit = get_audit_by_run_id(run_id)
    if not audit:
        raise HTTPException(status_code=404, detail="Run not found")
    return audit


@app.get("/api/roles")
def list_roles():
    """Return available roles and their descriptions for the UI dropdown."""
    return [
        {"id": "readonly", "label": "Read-Only Analyst", "description": "Can only query and observe — no write or destructive actions"},
        {"id": "analyst",  "label": "Security Analyst",  "description": "Can run scans, query logs, and generate reports"},
        {"id": "admin",    "label": "Security Admin",    "description": "Full access including remediation and config changes"},
    ]
