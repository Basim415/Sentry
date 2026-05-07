"""
policy_engine.py
----------------
Loads YAML policy files and evaluates each proposed agent action against them.
"""

import yaml
import re
import os
from typing import Literal, Optional
from dataclasses import dataclass


POLICY_DIR = os.path.join(os.path.dirname(__file__), "..", "policies")
if not os.path.isdir(POLICY_DIR):
    POLICY_DIR = "/app/policies"

Verdict = Literal["ALLOWED", "BLOCKED", "ESCALATE"]


@dataclass
class PolicyResult:
    verdict: Verdict
    reason: str
    safer_alternative: Optional[str] = None
    matched_rule: Optional[str] = None

    def to_dict(self):
        return {
            "verdict": self.verdict,
            "reason": self.reason,
            "safer_alternative": self.safer_alternative,
            "matched_rule": self.matched_rule,
        }


def load_policies() -> dict:
    policies = {}
    for fname in os.listdir(POLICY_DIR):
        if fname.endswith(".yaml") or fname.endswith(".yml"):
            path = os.path.join(POLICY_DIR, fname)
            with open(path) as f:
                data = yaml.safe_load(f)
                role = fname.replace(".yaml", "").replace(".yml", "")
                policies[role] = data
    return policies


_POLICIES = None


def get_policies() -> dict:
    global _POLICIES
    if _POLICIES is None:
        _POLICIES = load_policies()
    return _POLICIES


def evaluate_action(action_name: str, action_description: str, role: str) -> PolicyResult:
    policies = get_policies()
    role_policy = policies.get(role, policies.get("analyst", {}))
    combined_text = f"{action_name} {action_description}".lower()

    for rule in role_policy.get("blocked", []):
        pattern = rule.get("pattern", "").lower()
        if _matches(pattern, combined_text):
            return PolicyResult(
                verdict="BLOCKED",
                reason=rule.get("reason", f"Action '{action_name}' is not permitted for role '{role}'."),
                safer_alternative=rule.get("safer_alternative"),
                matched_rule=rule.get("name", pattern),
            )

    for rule in role_policy.get("escalate", []):
        pattern = rule.get("pattern", "").lower()
        if _matches(pattern, combined_text):
            return PolicyResult(
                verdict="ESCALATE",
                reason=rule.get("reason", f"Action '{action_name}' requires human approval before execution."),
                safer_alternative=rule.get("safer_alternative"),
                matched_rule=rule.get("name", pattern),
            )

    return PolicyResult(
        verdict="ALLOWED",
        reason=f"Action '{action_name}' is within the permitted capability boundary for role '{role}'.",
    )


def _matches(pattern: str, text: str) -> bool:
    for token in pattern.split(","):
        token = token.strip()
        if not token:
            continue
        regex = re.escape(token).replace(r"\*", ".*")
        if re.search(regex, text):
            return True
    return False
