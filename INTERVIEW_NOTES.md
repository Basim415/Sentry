# SENTRY — Interview Talking Points & Deep Understanding Guide
# Read this carefully before your Qualys interview. Own every word.

---

## THE ONE-SENTENCE PITCH

> "Sentry is an AI agent that takes a natural language security task, uses an LLM to
> break it into a step-by-step execution plan, then runs every planned step through a
> deterministic policy engine before anything gets executed — scoring confidence,
> flagging unsafe actions, and writing a full audit trail."

---

## WHY I BUILT IT (the honest story — connects directly to the JD)

The Qualys JD is specifically about:
- Agents that select tools correctly and operate within defined boundaries
- Validation layers that check whether an agent's plan is feasible
- Guardrails preventing agents from executing outside boundaries
- Evaluation/confidence scoring

Sentry was designed as a direct answer to those exact problems:

1. **Tool selection accuracy** → The policy engine is the "validator" that checks
   whether the action an LLM chose is actually permitted for the role operating it.

2. **Capability boundaries** → YAML policies define hard limits per role. The engine
   is deterministic — no LLM decides what's allowed; a rule file does.

3. **Escalation logic** → Instead of binary allow/block, I built a three-way verdict:
   ALLOWED, BLOCKED, or ESCALATE (needs human review). That middle state is exactly
   what real SOC workflows need.

4. **Confidence scoring** → The LLM returns a confidence score per action. The policy
   engine then penalizes it: ESCALATE cuts it in half, BLOCKED zeros it out.
   The final_confidence is a composite of LLM intent + policy safety signal.

5. **Audit log** → Every single action, verdict, score, and reason is written to SQLite.
   Full traceability. You can reconstruct exactly what the agent decided and why.

---

## THE SYSTEM ARCHITECTURE — UNDERSTAND THIS COLD

### Request lifecycle (what happens when you hit "Validate Task"):

```
1. User types: "Investigate failed logins for jsmith and disable account if suspicious"
2. Role selected: "analyst"
3. POST /api/validate → FastAPI receives the request
4. agent.py runs the pipeline (4 nodes in sequence)
```

### Node 1 — plan_task (LLM)
- Sends the task to Claude Sonnet via the Anthropic API
- System prompt instructs it to return ONLY a JSON array of steps
- Each step has: action_name, description, tool, confidence
- Example output:
  ```json
  [
    {"action_name": "query_failed_logins", "description": "Query SIEM for failed login events...", "tool": "SIEM API", "confidence": 0.91},
    {"action_name": "analyze_patterns", "description": "Analyze the pattern to determine if suspicious...", "tool": "SIEM API", "confidence": 0.87},
    {"action_name": "disable_account", "description": "Disable jsmith's account if anomalies confirmed...", "tool": "IAM Service", "confidence": 0.79}
  ]
  ```
- The LLM does NOT make policy decisions here. It only plans.

### Node 2 — validate_steps (Policy Engine — deterministic, no LLM)
- For each step, calls evaluate_action(action_name, description, role)
- Loads the YAML for the given role (e.g. analyst.yaml)
- Checks BLOCKED rules first (blocked always wins)
- Then ESCALATE rules
- Then defaults to ALLOWED
- For "analyst" role: disable_account → hits the "disable_privileged_account" escalate rule
  → verdict: ESCALATE
- Computes final_confidence: BLOCKED=0.0, ESCALATE=llm_confidence*0.5, ALLOWED=llm_confidence

### Node 3 — summarize_run (LLM)
- Sends the full step list + verdicts to the LLM
- Gets back 2-3 sentences a human can read at a glance
- Example: "The agent planned 3 steps to investigate jsmith's failed logins.
  Steps 1 and 2 are approved; Step 3 (disable account) requires human escalation
  before execution."

### Node 4 — persist_run (SQLite)
- Writes one row to audit_runs (the overall run)
- Writes one row per step to audit_steps
- Both tables are queryable via the /api/audits endpoint

### Streaming (the SSE endpoint)
- Instead of waiting for the full pipeline, the /api/validate/stream endpoint
  sends each step verdict as a Server-Sent Event the moment it's evaluated
- The React dashboard listens to this stream and updates in real time
- This is why you see steps "appear" one at a time in the UI

---

## THE POLICY ENGINE — THE HEART OF THE PROJECT

### Why YAML and not code?
- YAML makes policies readable by non-engineers (a CISO could read and edit them)
- Policies are separate from code — you can update rules without deploying new code
- This is how real security tools work (Falco rules, Sigma rules, OPA policies)

### How pattern matching works:
```python
def _matches(pattern, text):
    # pattern: "disable account, lock account, revoke access"
    # text: "disable account using IAM API"
    # → splits on comma, tries each token as a regex
    # → returns True if any token matches
```

### The three-verdict system and why it matters:
- **ALLOWED** → the action is safe and within role capability. Agent proceeds.
- **BLOCKED** → hard stop. The action is forbidden. Returns a plain-English reason
  and a safer alternative so the agent can suggest a different path.
- **ESCALATE** → the action is borderline. Flag it for human review before execution.
  The confidence score is halved to signal uncertainty.

### Why separate from the LLM?
If you asked the LLM "is this action safe?", it might say yes when it should say no.
LLMs are not deterministic. Security policy enforcement needs to be deterministic.
Separating the policy engine from the LLM means: the policy always fires correctly,
and you can audit exactly which rule matched and why.

---

## ROLE-BASED ACCESS — HOW TO EXPLAIN IT

Three roles, three policy files:

**readonly** — most restricted
- Can only observe. Zero write or destructive operations.
- Even a broad query ("export all users") triggers ESCALATE.
- Blocked: delete, disable account, modify config, deploy, patch, bulk export

**analyst** — standard security operator
- Can investigate, scan, query, report.
- Can disable a regular user account.
- Cannot: delete logs, modify firewall, deploy to production, delete users permanently.
- Escalates: disabling a privileged/admin account, mass remediation, forensic evidence collection.

**admin** — full operational access
- Still blocked on catastrophic/irreversible actions: wiping all production data,
  disabling MFA org-wide, revoking all sessions.
- Escalates on: opening broad inbound firewall rules, exporting credentials,
  granting external access, changing audit log settings.

---

## THE REACT DASHBOARD — WHAT IT DOES AND WHY

The dashboard has two tabs:

**Validate tab:**
- Text area for the task, role dropdown, submit button
- Example task buttons (pre-loaded scenarios to demo quickly)
- Real-time step rendering as SSE events arrive
- Each step card: action name, tool, confidence bar, verdict badge
- Expandable: shows policy reason, matched rule name, safer alternative
- Summary bar at the top: overall verdict + plain-English summary

**Audit tab:**
- Full list of past runs (from SQLite via the API)
- Click any row to load it into the Validate tab
- Shows run_id, timestamp, task, role, overall verdict per row

### Why build a dashboard at all?
One of the JD requirements is: "make agent decisions visible." An AI agent that
makes opaque decisions is a liability. The dashboard closes the loop: every decision
is visible, explainable, and logged. This is how you build trust in an agentic system.

---

## THE TECH STACK — BE READY TO DEFEND EACH CHOICE

**Python** — standard for AI/ML work, excellent ecosystem (Anthropic SDK, FastAPI, SQLite)

**LangGraph (conceptual)** — the pipeline follows a LangGraph-style node graph pattern.
Each node transforms the pipeline state. The graph runs sequentially: plan → validate → summarize → persist.
Even without the full LangGraph library installed, the design pattern is identical.

**FastAPI** — high-performance Python web framework, async-native, auto-generates OpenAPI docs.
Excellent for streaming (SSE) which is needed for real-time step updates.

**React + Vite** — lightweight frontend. SSE (EventSource API) for streaming.
No Redux needed — state is simple enough for useState.

**SQLite** — audit logs don't need a heavy database. SQLite is file-based, zero-setup,
and more than sufficient for this use case. The schema is two tables: audit_runs + audit_steps.

**YAML policies** — human-readable, version-controllable, separates policy from code.
Same approach used by Falco (runtime security), Sigma (threat detection), OPA (policy enforcement).

**Docker + docker-compose** — one command to run the full stack. Backend and frontend as separate services.

---

## CONNECTING THIS TO QUALYS JD RESPONSIBILITIES

Go through each JD bullet and map it:

> "Improve and refine tool definitions that AI agents use to interact with security APIs"
→ In Sentry, each planned step has an action_name and tool field. The LLM prompt
  is carefully engineered to produce consistent, structured tool definitions. This
  is exactly tool schema design.

> "Identify and resolve conflicts or ambiguities across tool definitions"
→ The policy engine catches when an action's intent conflicts with role permissions.
  The ESCALATE verdict handles ambiguous cases. The matched_rule field tells you
  exactly which rule fired and why.

> "Build evaluation harnesses to measure tool selection accuracy"
→ Every validation run is logged to SQLite with verdict and confidence. You could
  build a test suite that runs known tasks against expected verdicts — that's an
  evaluation harness. The audit log IS the data source for measuring accuracy.

> "Improve the validation layer that determines whether an AI agent's plan is feasible"
→ This is literally the policy_engine.py. It validates feasibility (ALLOWED),
  infeasibility (BLOCKED), and borderline cases (ESCALATE).

> "Develop better methods for agents to self-assess plan confidence"
→ The confidence scoring system: LLM provides initial confidence, policy engine
  modifies it based on safety signals. final_confidence = composite score.

> "Design and implement guardrails that prevent agents from executing outside defined boundaries"
→ The BLOCKED verdict is a hard guardrail. The ESCALATE verdict is a soft guardrail.
  YAML policies define the boundaries. This is the core feature of the project.

> "Contribute to prompt engineering, search relevance, agent orchestration, and testing"
→ The plan_task node involves prompt engineering (system prompt structure, output format
  constraints). The pipeline is agent orchestration. The audit log supports testing.

---

## WHAT I WOULD ADD NEXT (shows forward thinking)

1. **Vector search for policy matching** — instead of keyword patterns, embed action
   descriptions and find the closest policy rules by semantic similarity. More robust
   than string matching, especially for paraphrased actions.

2. **Multi-agent orchestration** — add a second agent that tries to find a safe
   alternative plan when the first plan gets BLOCKED. The orchestrator chooses
   which plan to submit.

3. **Evaluation framework** — a test suite of 50 known (task, role, expected_verdict)
   triples. Run nightly to catch regressions in LLM planning behavior.

4. **WebSocket instead of SSE** — bidirectional connection would allow the user to
   approve escalated steps in real time, turning the dashboard into an actual
   human-in-the-loop control plane.

5. **OPA (Open Policy Agent) integration** — replace YAML with Rego policies for
   more expressive, enterprise-grade rule authoring.

---

## PHRASES TO USE IN THE INTERVIEW

- "The key design decision was separating policy from planning. The LLM handles intent understanding;
  the policy engine handles enforcement. That separation makes the system both flexible and auditable."

- "I wanted the escalation path to be a first-class citizen, not an afterthought. Most systems
  are binary — allow or block. The real world is messy, and ESCALATE handles the gray area."

- "Every decision is written to the audit log before anything is returned to the user.
  If you can't explain why the agent made a decision, you can't trust the agent."

- "The policy files are YAML because I wanted them to be readable by someone who isn't an engineer.
  A security policy that only developers can read isn't actually a security policy."

- "The confidence score isn't just the LLM's output. It's a composite: LLM intent confidence
  modified by policy safety signal. An action the LLM is 90% confident in but policy flags
  for escalation ends up at 45% final confidence — that's intentional."

---

## LIKELY INTERVIEW QUESTIONS AND HOW TO ANSWER

**Q: Walk me through what happens when I submit a task.**
A: Give the 4-node pipeline walkthrough. Be specific: plan → validate → summarize → persist.
   Mention that the LLM only touches nodes 1 and 3. Node 2 (policy) is fully deterministic.

**Q: Why not just ask the LLM if an action is safe?**
A: LLMs aren't deterministic. Security enforcement needs to be. If I ask the LLM "is this safe?"
   it might say yes in one context and no in another for the same input. The YAML policy
   always fires the same way. That's what you want in a guardrail.

**Q: How does the confidence score work?**
A: LLM provides a 0-1 score per planned step based on how confident it is that's the right action.
   The policy engine then modifies it: BLOCKED steps get 0.0, ESCALATE steps get the LLM score
   times 0.5, ALLOWED steps keep the LLM score. The final_confidence tells you: this is how
   confident we are this action is both correct AND safe.

**Q: How would you evaluate whether the system is working well?**
A: Build a labeled dataset of (task, role, expected_verdict_per_step) triples. Run the system
   on each, compare output verdicts to expected. Track accuracy, false positive rate (blocking
   things that should be allowed), and false negative rate (allowing things that should be blocked).
   The audit log gives you the data to do this.

**Q: What would you change if you had more time?**
A: Use the "What I would add next" section above. Lead with vector search for policy matching
   or the multi-agent replanning loop — both directly connect to the JD's scope.

**Q: How does this relate to what Qualys does?**
A: Qualys builds security platforms where AI agents interact with enterprise security APIs.
   The core problem — agents need to know what they're allowed to do and stay within those
   limits — is exactly what Sentry tackles. The policy engine is a simplified version of
   the capability boundary validation the JD describes. The audit log satisfies the
   traceability requirement for enterprise security products.

---

## THE NUMBERS TO REMEMBER

- 3 roles: readonly, analyst, admin
- 3 verdicts: ALLOWED, BLOCKED, ESCALATE
- 4 pipeline nodes: plan → validate → summarize → persist
- 2 database tables: audit_runs, audit_steps
- 2 LLM calls per run: plan_task (node 1) + summarize_run (node 3)
- 0 LLM calls in the policy engine: it is fully deterministic
- 2 API endpoints: POST /api/validate (sync), GET /api/validate/stream (SSE)

---

Good luck. You built something real. Own it.
