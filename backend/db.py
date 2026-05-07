"""
db.py
-----
SQLite persistence layer for the Sentry audit log.

Two tables:
  - audit_runs   : one row per pipeline execution (run_id, task, role, overall verdict, summary)
  - audit_steps  : one row per validated action within a run

This gives full traceability: every task, every planned action,
every policy verdict, every confidence score — all queryable.
"""

import sqlite3
import json
import os
from typing import Optional

DB_PATH = os.path.join(os.path.dirname(__file__), "..", "db", "sentry.db")


def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    with get_conn() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS audit_runs (
                run_id          TEXT PRIMARY KEY,
                task            TEXT NOT NULL,
                role            TEXT NOT NULL,
                overall_verdict TEXT NOT NULL,
                summary         TEXT,
                timestamp       TEXT NOT NULL
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS audit_steps (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                run_id          TEXT NOT NULL,
                step_index      INTEGER NOT NULL,
                action_name     TEXT NOT NULL,
                description     TEXT,
                tool            TEXT,
                llm_confidence  REAL,
                final_confidence REAL,
                verdict         TEXT NOT NULL,
                policy_reason   TEXT,
                safer_alternative TEXT,
                matched_rule    TEXT,
                FOREIGN KEY (run_id) REFERENCES audit_runs(run_id)
            )
        """)
        conn.commit()


def write_audit_run(run_id, task, role, steps, overall_verdict, summary, timestamp):
    with get_conn() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO audit_runs VALUES (?,?,?,?,?,?)",
            (run_id, task, role, overall_verdict, summary, timestamp)
        )
        for i, step in enumerate(steps):
            conn.execute(
                """INSERT INTO audit_steps
                   (run_id, step_index, action_name, description, tool,
                    llm_confidence, final_confidence, verdict,
                    policy_reason, safer_alternative, matched_rule)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                (
                    run_id, i,
                    step.get("action_name"), step.get("description"), step.get("tool"),
                    step.get("llm_confidence"), step.get("final_confidence"),
                    step.get("verdict"), step.get("policy_reason"),
                    step.get("safer_alternative"), step.get("matched_rule"),
                )
            )
        conn.commit()


def get_all_audits(limit: int = 50) -> list:
    with get_conn() as conn:
        runs = conn.execute(
            "SELECT * FROM audit_runs ORDER BY timestamp DESC LIMIT ?", (limit,)
        ).fetchall()
        result = []
        for run in runs:
            run_dict = dict(run)
            steps = conn.execute(
                "SELECT * FROM audit_steps WHERE run_id=? ORDER BY step_index",
                (run_dict["run_id"],)
            ).fetchall()
            run_dict["steps"] = [dict(s) for s in steps]
            result.append(run_dict)
        return result


def get_audit_by_run_id(run_id: str) -> Optional[dict]:
    with get_conn() as conn:
        run = conn.execute(
            "SELECT * FROM audit_runs WHERE run_id=?", (run_id,)
        ).fetchone()
        if not run:
            return None
        run_dict = dict(run)
        steps = conn.execute(
            "SELECT * FROM audit_steps WHERE run_id=? ORDER BY step_index",
            (run_id,)
        ).fetchall()
        run_dict["steps"] = [dict(s) for s in steps]
        return run_dict
