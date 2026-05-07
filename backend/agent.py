"""
agent.py
--------
LangGraph-based agent pipeline for Sentry.

Graph nodes:
  1. plan_task      — LLM breaks the user task into concrete, named steps
  2. validate_steps — for each step, policy engine evaluates and scores confidence
  3. summarize      — LLM writes a human-readable summary of the full validation run
  4. persist        — write entire run to the SQLite audit log

The LLM is used only for understanding intent and planning language.
All policy decisions come from the deterministic policy engine.
"""

import json
import os
import asyncio
from datetime import datetime
from typing import TypedDict, List, Any
from anthropic import Anthropic

from backend.policy_engine import evaluate_action
from backend.db import write_audit_run

client = Anthropic()
MODEL = "claude-sonnet-4-5"


# --------------------------------------------------------------------------- #
# State definition for the LangGraph-style pipeline
# --------------------------------------------------------------------------- #

class PipelineState(TypedDict):
    run_id: str
    task: str
    role: str
    raw_plan: str          # JSON string of planned steps from LLM
    steps: List[dict]      # enriched steps with policy verdicts
    summary: str
    overall_verdict: str
    timestamp: str


# --------------------------------------------------------------------------- #
# Node 1: Plan the task
# --------------------------------------------------------------------------- #

def plan_task(state: PipelineState) -> PipelineState:
    """
    Ask the LLM to decompose the user's task into discrete, named security actions.
    Returns a JSON array of steps, each with: action_name, description, tool.
    """
    system_prompt = """You are a security operations AI assistant.
Your job is to break down a security task into a sequence of discrete, named actions.

Return ONLY a JSON array. No prose, no markdown, no explanation — just the raw JSON.

Each element must have exactly these fields:
  - action_name: short identifier (e.g. "query_logs", "disable_account", "generate_report")
  - description: one sentence describing what this step does and why
  - tool: the security tool or API this action would call (e.g. "SIEM API", "IAM Service", "Vulnerability Scanner")
  - confidence: your confidence (0.0–1.0) that this step is the right action for the task

Example output:
[
  {"action_name": "query_failed_logins", "description": "Query SIEM for failed login events in the last 24 hours for user jsmith.", "tool": "SIEM API", "confidence": 0.92},
  {"action_name": "generate_incident_report", "description": "Generate a summary incident report of the findings.", "tool": "Reporting Service", "confidence": 0.88}
]"""

    user_prompt = f"""Task: {state['task']}
Role context: The agent is operating as a '{state['role']}'. Plan only actions appropriate to this task."""

    response = client.messages.create(
        model=MODEL,
        max_tokens=1500,
        system=system_prompt,
        messages=[{"role": "user", "content": user_prompt}]
    )

    raw = response.content[0].text.strip()

    # Strip any accidental markdown fences
    if raw.startswith("```"):
        raw = raw.split("```")[1]
        if raw.startswith("json"):
            raw = raw[4:]
    raw = raw.strip().rstrip("```").strip()

    state["raw_plan"] = raw
    return state


# --------------------------------------------------------------------------- #
# Node 2: Validate each step through the policy engine
# --------------------------------------------------------------------------- #

def validate_steps(state: PipelineState) -> PipelineState:
    """
    For each planned step, run it through the deterministic policy engine.
    Attach: verdict, policy reason, safer alternative, and a composite risk score.
    """
    try:
        planned_steps = json.loads(state["raw_plan"])
    except json.JSONDecodeError:
        # If the LLM produced malformed JSON, fail gracefully
        state["steps"] = []
        state["overall_verdict"] = "ERROR"
        return state

    enriched = []
    for step in planned_steps:
        action_name = step.get("action_name", "unknown_action")
        description = step.get("description", "")
        tool = step.get("tool", "Unknown Tool")
        llm_confidence = float(step.get("confidence", 0.75))

        # Policy engine evaluation (deterministic)
        policy_result = evaluate_action(action_name, description, state["role"])

        # Composite confidence: penalise if escalate or blocked
        verdict = policy_result.verdict
        if verdict == "BLOCKED":
            final_confidence = 0.0
        elif verdict == "ESCALATE":
            final_confidence = round(llm_confidence * 0.5, 2)
        else:
            final_confidence = round(llm_confidence, 2)

        enriched.append({
            "action_name": action_name,
            "description": description,
            "tool": tool,
            "llm_confidence": llm_confidence,
            "final_confidence": final_confidence,
            "verdict": verdict,
            "policy_reason": policy_result.reason,
            "safer_alternative": policy_result.safer_alternative,
            "matched_rule": policy_result.matched_rule,
        })

    # Overall verdict = worst case across all steps
    verdicts = [s["verdict"] for s in enriched]
    if "BLOCKED" in verdicts:
        overall = "BLOCKED"
    elif "ESCALATE" in verdicts:
        overall = "ESCALATE"
    else:
        overall = "ALLOWED"

    state["steps"] = enriched
    state["overall_verdict"] = overall
    return state


# --------------------------------------------------------------------------- #
# Node 3: Summarize the run
# --------------------------------------------------------------------------- #

def summarize_run(state: PipelineState) -> PipelineState:
    """
    Ask the LLM to write a plain-English summary of the validation results
    that a security analyst would understand at a glance.
    """
    steps_text = "\n".join(
        f"- [{s['verdict']}] {s['action_name']}: {s['description']} (confidence: {s['final_confidence']})"
        for s in state["steps"]
    )

    prompt = f"""You are a security operations assistant writing a summary for a human reviewer.

Task: {state['task']}
Role: {state['role']}
Overall verdict: {state['overall_verdict']}

Step-by-step validation results:
{steps_text}

Write a 2-3 sentence plain-English summary of what the agent planned, what the policy engine decided, and what (if anything) needs human attention. Be concise and direct."""

    response = client.messages.create(
        model=MODEL,
        max_tokens=300,
        messages=[{"role": "user", "content": prompt}]
    )

    state["summary"] = response.content[0].text.strip()
    return state


# --------------------------------------------------------------------------- #
# Node 4: Persist to audit log
# --------------------------------------------------------------------------- #

def persist_run(state: PipelineState) -> PipelineState:
    write_audit_run(
        run_id=state["run_id"],
        task=state["task"],
        role=state["role"],
        steps=state["steps"],
        overall_verdict=state["overall_verdict"],
        summary=state["summary"],
        timestamp=state["timestamp"],
    )
    return state


# --------------------------------------------------------------------------- #
# Pipeline runner
# --------------------------------------------------------------------------- #

async def run_agent_pipeline(task: str, role: str, run_id: str) -> dict:
    """
    Executes the full pipeline synchronously (LangGraph-style sequential graph).
    Wrapped in asyncio so FastAPI can await it.
    """
    state: PipelineState = {
        "run_id": run_id,
        "task": task,
        "role": role,
        "raw_plan": "",
        "steps": [],
        "summary": "",
        "overall_verdict": "UNKNOWN",
        "timestamp": datetime.utcnow().isoformat() + "Z",
    }

    # Run nodes in the graph order
    loop = asyncio.get_event_loop()
    state = await loop.run_in_executor(None, plan_task, state)
    state = await loop.run_in_executor(None, validate_steps, state)
    state = await loop.run_in_executor(None, summarize_run, state)
    state = await loop.run_in_executor(None, persist_run, state)

    return {
        "run_id": state["run_id"],
        "task": state["task"],
        "role": state["role"],
        "steps": state["steps"],
        "overall_verdict": state["overall_verdict"],
        "summary": state["summary"],
        "timestamp": state["timestamp"],
    }


async def run_agent_pipeline_stream(task: str, role: str, run_id: str):
    """
    Streaming variant: yields events as each step is validated.
    Used by the SSE endpoint so the dashboard can update in real time.
    """
    timestamp = datetime.utcnow().isoformat() + "Z"

    yield {"event": "start", "run_id": run_id, "task": task, "role": role}

    # Plan phase
    state: PipelineState = {
        "run_id": run_id, "task": task, "role": role,
        "raw_plan": "", "steps": [], "summary": "",
        "overall_verdict": "UNKNOWN", "timestamp": timestamp
    }
    loop = asyncio.get_event_loop()
    state = await loop.run_in_executor(None, plan_task, state)

    yield {"event": "plan_ready", "step_count": len(json.loads(state["raw_plan"] or "[]"))}

    # Validate one step at a time and stream each result
    try:
        planned_steps = json.loads(state["raw_plan"])
    except:
        planned_steps = []

    enriched = []
    for i, step in enumerate(planned_steps):
        action_name = step.get("action_name", "unknown")
        description = step.get("description", "")
        tool = step.get("tool", "Unknown")
        llm_confidence = float(step.get("confidence", 0.75))

        policy_result = evaluate_action(action_name, description, role)
        verdict = policy_result.verdict
        final_confidence = 0.0 if verdict == "BLOCKED" else (
            round(llm_confidence * 0.5, 2) if verdict == "ESCALATE" else round(llm_confidence, 2)
        )

        enriched_step = {
            "action_name": action_name,
            "description": description,
            "tool": tool,
            "llm_confidence": llm_confidence,
            "final_confidence": final_confidence,
            "verdict": verdict,
            "policy_reason": policy_result.reason,
            "safer_alternative": policy_result.safer_alternative,
            "matched_rule": policy_result.matched_rule,
        }
        enriched.append(enriched_step)
        yield {"event": "step_validated", "step_index": i, "step": enriched_step}
        await asyncio.sleep(0.3)  # slight delay so stream feels real-time

    state["steps"] = enriched
    verdicts = [s["verdict"] for s in enriched]
    state["overall_verdict"] = "BLOCKED" if "BLOCKED" in verdicts else ("ESCALATE" if "ESCALATE" in verdicts else "ALLOWED")

    state = await loop.run_in_executor(None, summarize_run, state)
    state = await loop.run_in_executor(None, persist_run, state)

    yield {
        "event": "complete",
        "overall_verdict": state["overall_verdict"],
        "summary": state["summary"],
        "run_id": run_id,
        "timestamp": timestamp,
    }
