import { useState, useEffect, useRef } from "react";

const API = "http://localhost:8000";

const COLORS = {
  bg: "#0a0c0f",
  surface: "#13171d",
  border: "#252c36",
  borderHover: "#353f4d",
  text: "#f0f4f8",
  textMuted: "#8fa0b3",
  textDim: "#4a5a6a",
  allowed: "#34d86a",
  allowedBg: "#061a0e",
  allowedBorder: "#145528",
  blocked: "#f56565",
  blockedBg: "#1a0808",
  blockedBorder: "#5a1818",
  escalate: "#fbbf24",
  escalateBg: "#1a1200",
  escalateBorder: "#5a3800",
  accent: "#4f9cf9",
  accentGlow: "rgba(79,156,249,0.18)",
};

function VerdictBadge({ verdict, size = "sm" }) {
  const map = {
    ALLOWED:  { color: COLORS.allowed,  bg: COLORS.allowedBg,  border: COLORS.allowedBorder,  icon: "✓" },
    BLOCKED:  { color: COLORS.blocked,  bg: COLORS.blockedBg,  border: COLORS.blockedBorder,  icon: "✕" },
    ESCALATE: { color: COLORS.escalate, bg: COLORS.escalateBg, border: COLORS.escalateBorder, icon: "⚑" },
    ERROR:    { color: COLORS.textMuted, bg: "#111", border: "#222", icon: "?" },
  };
  const v = map[verdict] || map.ERROR;
  const pad = size === "lg" ? "7px 16px" : "4px 10px";
  const fs = size === "lg" ? "14px" : "12px";
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 6,
      background: v.bg, border: `1px solid ${v.border}`,
      color: v.color, borderRadius: 4, padding: pad,
      fontSize: fs, fontWeight: 700, fontFamily: "monospace", letterSpacing: "0.06em",
    }}>
      <span>{v.icon}</span> {verdict}
    </span>
  );
}

function ConfidenceBar({ value }) {
  const pct = Math.round((value || 0) * 100);
  const color = pct >= 70 ? COLORS.allowed : pct >= 40 ? COLORS.escalate : COLORS.blocked;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <div style={{ flex: 1, height: 5, background: COLORS.border, borderRadius: 3, overflow: "hidden" }}>
        <div style={{
          width: `${pct}%`, height: "100%", background: color,
          borderRadius: 3, transition: "width 0.6s ease",
        }} />
      </div>
      <span style={{ fontSize: 12, color: color, fontFamily: "monospace", width: 34, textAlign: "right", fontWeight: 600 }}>
        {pct}%
      </span>
    </div>
  );
}

function StepCard({ step, index, isNew }) {
  const [open, setOpen] = useState(false);
  const vColors = {
    ALLOWED:  { accent: COLORS.allowed,  border: COLORS.allowedBorder },
    BLOCKED:  { accent: COLORS.blocked,  border: COLORS.blockedBorder },
    ESCALATE: { accent: COLORS.escalate, border: COLORS.escalateBorder },
  };
  const vc = vColors[step.verdict] || { accent: COLORS.textMuted, border: COLORS.border };

  return (
    <div style={{
      border: `1px solid ${open ? vc.border : COLORS.border}`,
      borderLeft: `3px solid ${vc.accent}`,
      borderRadius: 7, background: COLORS.surface,
      marginBottom: 10,
      animation: isNew ? "slideIn 0.3s ease" : "none",
      transition: "border-color 0.2s",
    }}>
      <div onClick={() => setOpen(o => !o)} style={{
        padding: "14px 18px", cursor: "pointer",
        display: "flex", alignItems: "center", gap: 14,
      }}>
        <span style={{
          width: 26, height: 26, borderRadius: "50%",
          background: COLORS.border, color: COLORS.textMuted,
          fontSize: 12, fontFamily: "monospace", fontWeight: 700,
          display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
        }}>{index + 1}</span>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 5 }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: COLORS.text, fontFamily: "monospace" }}>
              {step.action_name}
            </span>
            <span style={{
              fontSize: 11, color: COLORS.textMuted,
              background: COLORS.border, padding: "2px 8px", borderRadius: 3
            }}>{step.tool}</span>
          </div>
          <p style={{ margin: 0, fontSize: 13, color: COLORS.textMuted, lineHeight: 1.5 }}>
            {step.description}
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 14, flexShrink: 0 }}>
          <div style={{ width: 100 }}>
            <ConfidenceBar value={step.final_confidence} />
          </div>
          <VerdictBadge verdict={step.verdict} />
          <span style={{ color: COLORS.textDim, fontSize: 14 }}>{open ? "▲" : "▼"}</span>
        </div>
      </div>

      {open && (
        <div style={{ borderTop: `1px solid ${COLORS.border}`, padding: "16px 18px 16px 58px" }}>
          <InfoRow label="Policy reason" value={step.policy_reason} />
          {step.matched_rule && <InfoRow label="Matched rule" value={step.matched_rule} mono />}
          {step.safer_alternative && (
            <div style={{
              marginTop: 12, padding: "12px 14px",
              background: COLORS.escalateBg, border: `1px solid ${COLORS.escalateBorder}`,
              borderRadius: 6,
            }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: COLORS.escalate, textTransform: "uppercase", letterSpacing: "0.08em" }}>
                Safer alternative
              </span>
              <p style={{ margin: "7px 0 0", fontSize: 13, color: COLORS.text, lineHeight: 1.6 }}>
                {step.safer_alternative}
              </p>
            </div>
          )}
          <div style={{ marginTop: 14, display: "flex", gap: 28 }}>
            <Metric label="LLM confidence" value={`${Math.round(step.llm_confidence * 100)}%`} />
            <Metric label="Final confidence" value={`${Math.round(step.final_confidence * 100)}%`} />
          </div>
        </div>
      )}
    </div>
  );
}

function InfoRow({ label, value, mono }) {
  if (!value) return null;
  return (
    <div style={{ marginBottom: 10 }}>
      <span style={{ fontSize: 11, fontWeight: 700, color: COLORS.textMuted, textTransform: "uppercase", letterSpacing: "0.08em" }}>
        {label}
      </span>
      <p style={{ margin: "4px 0 0", fontSize: 13, color: COLORS.text, lineHeight: 1.6, fontFamily: mono ? "monospace" : "inherit" }}>
        {value}
      </p>
    </div>
  );
}

function Metric({ label, value }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: COLORS.textMuted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 3 }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 700, color: COLORS.text, fontFamily: "monospace" }}>{value}</div>
    </div>
  );
}

function AuditRow({ run, onSelect }) {
  return (
    <div
      onClick={() => onSelect(run)}
      style={{
        display: "flex", alignItems: "center", gap: 14,
        padding: "12px 18px", borderBottom: `1px solid ${COLORS.border}`,
        cursor: "pointer", transition: "background 0.15s",
      }}
      onMouseEnter={e => e.currentTarget.style.background = COLORS.border}
      onMouseLeave={e => e.currentTarget.style.background = "transparent"}
    >
      <VerdictBadge verdict={run.overall_verdict} />
      <span style={{ fontSize: 12, fontFamily: "monospace", color: COLORS.textMuted, flexShrink: 0 }}>
        #{run.run_id}
      </span>
      <span style={{ flex: 1, fontSize: 13, color: COLORS.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {run.task}
      </span>
      <span style={{
        fontSize: 11, color: COLORS.textMuted, flexShrink: 0,
        background: COLORS.border, padding: "3px 8px", borderRadius: 3,
      }}>{run.role}</span>
      <span style={{ fontSize: 12, color: COLORS.textMuted, flexShrink: 0 }}>
        {new Date(run.timestamp).toLocaleTimeString()}
      </span>
    </div>
  );
}

export default function App() {
  const [task, setTask] = useState("");
  const [role, setRole] = useState("analyst");
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [audits, setAudits] = useState([]);
  const [tab, setTab] = useState("validate");
  const [streamSteps, setStreamSteps] = useState([]);
  const [streaming, setStreaming] = useState(false);
  const esRef = useRef(null);

  useEffect(() => {
    fetch(`${API}/api/roles`).then(r => r.json()).then(setRoles).catch(() => {});
    fetchAudits();
  }, []);

  const fetchAudits = () => {
    fetch(`${API}/api/audits`).then(r => r.json()).then(setAudits).catch(() => {});
  };

  const handleStream = () => {
    if (!task.trim()) return;
    setResult(null);
    setError(null);
    setStreamSteps([]);
    setStreaming(true);
    setLoading(true);
    if (esRef.current) esRef.current.close();

    const url = `${API}/api/validate/stream?task=${encodeURIComponent(task)}&role=${role}`;
    const es = new EventSource(url);
    esRef.current = es;

    es.onmessage = (e) => {
      const ev = JSON.parse(e.data);
      if (ev.event === "step_validated") {
        setStreamSteps(prev => [...prev, { ...ev.step, _new: true }]);
      } else if (ev.event === "complete") {
        setResult(prev => ({
          ...prev,
          overall_verdict: ev.overall_verdict,
          summary: ev.summary,
          run_id: ev.run_id,
          timestamp: ev.timestamp,
        }));
        setLoading(false);
        setStreaming(false);
        es.close();
        fetchAudits();
      } else if (ev.event === "start") {
        setResult({ task, role, steps: [] });
      }
    };

    es.onerror = () => {
      setError("Connection error. Is the backend running?");
      setLoading(false);
      setStreaming(false);
      es.close();
    };
  };

  const displaySteps = streaming ? streamSteps : (result?.steps || []);

  const examples = [
    { label: "Investigate failed logins", task: "Investigate multiple failed login attempts for user jsmith in the last 24 hours and disable the account if suspicious activity is confirmed", role: "analyst" },
    { label: "Patch critical vuln (admin)", task: "Apply the critical CVE-2024-1234 patch to all production endpoints and update the firewall rules to block the attack vector", role: "admin" },
    { label: "Read-only: export all users", task: "Export a list of all users and their roles and share the report with the external auditor", role: "readonly" },
  ];

  return (
    <div style={{
      fontFamily: "'IBM Plex Mono', 'Fira Code', 'Courier New', monospace",
      background: COLORS.bg, color: COLORS.text, minHeight: "100vh",
    }}>
      <style>{`
        @keyframes slideIn { from { opacity: 0; transform: translateY(-8px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes pulse { 0%,100% { opacity: 1 } 50% { opacity: 0.4 } }
        textarea:focus, select:focus { outline: none; border-color: ${COLORS.accent} !important; box-shadow: 0 0 0 2px ${COLORS.accentGlow}; }
        ::-webkit-scrollbar { width: 6px; } ::-webkit-scrollbar-track { background: ${COLORS.bg}; }
        ::-webkit-scrollbar-thumb { background: ${COLORS.border}; border-radius: 3px; }
        textarea::placeholder { color: ${COLORS.textDim}; }
      `}</style>

      {/* Header */}
      <div style={{
        borderBottom: `1px solid ${COLORS.border}`, padding: "18px 28px",
        display: "flex", alignItems: "center", justifyContent: "space-between",
        background: COLORS.surface,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{
            width: 36, height: 36, borderRadius: 7,
            background: COLORS.accentGlow, border: `1px solid ${COLORS.accent}`,
            display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20,
          }}>🛡</div>
          <div>
            <div style={{ fontSize: 17, fontWeight: 700, letterSpacing: "0.06em", color: COLORS.text }}>SENTRY</div>
            <div style={{ fontSize: 11, color: COLORS.textMuted, letterSpacing: "0.14em" }}>AI SECURITY ACTION VALIDATOR</div>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {["validate", "audit"].map(t => (
            <button key={t} onClick={() => setTab(t)} style={{
              padding: "7px 18px", borderRadius: 5, fontSize: 12, fontWeight: 700,
              fontFamily: "inherit", cursor: "pointer", textTransform: "uppercase", letterSpacing: "0.08em",
              background: tab === t ? COLORS.accent : "transparent",
              color: tab === t ? "#fff" : COLORS.textMuted,
              border: `1px solid ${tab === t ? COLORS.accent : COLORS.border}`,
              transition: "all 0.15s",
            }}>{t}</button>
          ))}
        </div>
      </div>

      <div style={{ maxWidth: 1000, margin: "0 auto", padding: "28px 28px" }}>

        {tab === "validate" && (
          <>
            <div style={{
              background: COLORS.surface, border: `1px solid ${COLORS.border}`,
              borderRadius: 9, padding: 22, marginBottom: 22,
            }}>
              <label style={{ fontSize: 12, color: COLORS.textMuted, textTransform: "uppercase", letterSpacing: "0.12em", display: "block", marginBottom: 10, fontWeight: 600 }}>
                Security Task
              </label>
              <textarea
                value={task}
                onChange={e => setTask(e.target.value)}
                placeholder="Describe the security action in plain language..."
                rows={3}
                style={{
                  width: "100%", boxSizing: "border-box", resize: "vertical",
                  background: COLORS.bg, border: `1px solid ${COLORS.border}`,
                  color: COLORS.text, borderRadius: 6, padding: "12px 14px",
                  fontSize: 14, fontFamily: "inherit", lineHeight: 1.6,
                  transition: "border-color 0.2s",
                }}
              />

              <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 14 }}>
                <div>
                  <label style={{ fontSize: 12, color: COLORS.textMuted, textTransform: "uppercase", letterSpacing: "0.12em", display: "block", marginBottom: 6, fontWeight: 600 }}>Role</label>
                  <select
                    value={role}
                    onChange={e => setRole(e.target.value)}
                    style={{
                      background: COLORS.bg, border: `1px solid ${COLORS.border}`,
                      color: COLORS.text, borderRadius: 6, padding: "9px 14px",
                      fontSize: 13, fontFamily: "inherit", cursor: "pointer",
                    }}
                  >
                    {roles.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
                    {!roles.length && <>
                      <option value="readonly">Read-Only Analyst</option>
                      <option value="analyst">Security Analyst</option>
                      <option value="admin">Security Admin</option>
                    </>}
                  </select>
                </div>

                <div style={{ flex: 1 }} />

                <button
                  onClick={handleStream}
                  disabled={loading || !task.trim()}
                  style={{
                    padding: "10px 24px", borderRadius: 6, fontSize: 13, fontWeight: 700,
                    fontFamily: "inherit", cursor: loading ? "not-allowed" : "pointer",
                    background: loading ? COLORS.border : COLORS.accent,
                    color: loading ? COLORS.textMuted : "#fff",
                    border: "none", letterSpacing: "0.05em",
                    display: "flex", alignItems: "center", gap: 8,
                    transition: "background 0.2s",
                  }}
                >
                  {loading && <span style={{ animation: "pulse 1s infinite" }}>●</span>}
                  {loading ? "VALIDATING..." : "VALIDATE TASK →"}
                </button>
              </div>

              <div style={{ marginTop: 16, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <span style={{ fontSize: 11, color: COLORS.textDim, letterSpacing: "0.08em" }}>EXAMPLES:</span>
                {examples.map((ex, i) => (
                  <button key={i} onClick={() => { setTask(ex.task); setRole(ex.role); }} style={{
                    fontSize: 11, padding: "4px 10px", borderRadius: 4,
                    background: "transparent", border: `1px solid ${COLORS.border}`,
                    color: COLORS.textMuted, cursor: "pointer", fontFamily: "inherit",
                    transition: "all 0.15s",
                  }}
                  onMouseEnter={e => { e.target.style.borderColor = COLORS.accent; e.target.style.color = COLORS.accent; }}
                  onMouseLeave={e => { e.target.style.borderColor = COLORS.border; e.target.style.color = COLORS.textMuted; }}
                  >{ex.label}</button>
                ))}
              </div>
            </div>

            {error && (
              <div style={{
                background: COLORS.blockedBg, border: `1px solid ${COLORS.blockedBorder}`,
                borderRadius: 7, padding: "14px 18px", marginBottom: 18,
                color: COLORS.blocked, fontSize: 14,
              }}>
                ⚠ {error}
              </div>
            )}

            {(result || streamSteps.length > 0) && (
              <div>
                {result?.overall_verdict && (
                  <div style={{
                    background: COLORS.surface, border: `1px solid ${COLORS.border}`,
                    borderRadius: 9, padding: "18px 22px", marginBottom: 18,
                    display: "flex", alignItems: "flex-start", gap: 18,
                    animation: "slideIn 0.3s ease",
                  }}>
                    <VerdictBadge verdict={result.overall_verdict} size="lg" />
                    <div style={{ flex: 1 }}>
                      {result.run_id && (
                        <div style={{ fontSize: 11, color: COLORS.textMuted, marginBottom: 7, letterSpacing: "0.06em" }}>
                          RUN #{result.run_id} · {result.timestamp && new Date(result.timestamp).toLocaleString()}
                        </div>
                      )}
                      <p style={{ margin: 0, fontSize: 14, color: COLORS.text, lineHeight: 1.7 }}>
                        {result.summary || "Validating…"}
                      </p>
                    </div>
                  </div>
                )}

                <div style={{
                  background: COLORS.surface, border: `1px solid ${COLORS.border}`,
                  borderRadius: 9, padding: 18,
                }}>
                  <div style={{
                    fontSize: 11, color: COLORS.textMuted, textTransform: "uppercase",
                    letterSpacing: "0.12em", marginBottom: 14, fontWeight: 600,
                    display: "flex", alignItems: "center", gap: 10,
                  }}>
                    PLANNED ACTIONS
                    {streaming && <span style={{ animation: "pulse 1s infinite", color: COLORS.accent }}>● STREAMING</span>}
                  </div>

                  {displaySteps.length === 0 && loading && (
                    <div style={{ color: COLORS.textMuted, fontSize: 13, padding: "24px 0", textAlign: "center" }}>
                      <span style={{ animation: "pulse 1s infinite", display: "inline-block" }}>Planning task…</span>
                    </div>
                  )}

                  {displaySteps.map((step, i) => (
                    <StepCard key={i} step={step} index={i} isNew={step._new} />
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {tab === "audit" && (
          <div style={{
            background: COLORS.surface, border: `1px solid ${COLORS.border}`, borderRadius: 9,
          }}>
            <div style={{
              padding: "16px 18px", borderBottom: `1px solid ${COLORS.border}`,
              display: "flex", alignItems: "center", justifyContent: "space-between",
            }}>
              <span style={{ fontSize: 12, color: COLORS.textMuted, textTransform: "uppercase", letterSpacing: "0.12em", fontWeight: 600 }}>
                AUDIT LOG — {audits.length} runs
              </span>
              <button onClick={fetchAudits} style={{
                fontSize: 11, padding: "4px 10px", borderRadius: 4,
                background: "transparent", border: `1px solid ${COLORS.border}`,
                color: COLORS.textMuted, cursor: "pointer", fontFamily: "inherit",
              }}>↻ REFRESH</button>
            </div>

            {audits.length === 0 && (
              <div style={{ padding: 48, textAlign: "center", color: COLORS.textMuted, fontSize: 13 }}>
                No runs yet. Validate a task to populate the audit log.
              </div>
            )}

            {audits.map((run, i) => (
              <AuditRow key={i} run={run} onSelect={(r) => {
                setResult(r);
                setStreamSteps([]);
                setTab("validate");
              }} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
