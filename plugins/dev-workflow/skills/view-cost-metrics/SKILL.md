---
name: view-cost-metrics
description: Display current session cost metrics. Use when the user asks to see current costs, cost usage, or how much the session has cost so far.
effort: low
argument-hint: "[incremental|inc|cumulative|cum]"
allowed-tools:
  - Bash(node *)
  - Read
  - Grep

---

Use this skill to display current session cost metrics without creating a commit.

**MANDATORY** only activate this skill when the user invokes it directly (`/view-cost-metrics`) OR asks about current session costs.

Follow the workflow steps EXACTLY.

---

# Skill Workflow Checklist

```
- [ ] 1. Fetch cost data
- [ ] 2. Display costs
```

---

# Skill Context

**Node.js Check**: !`node "${CLAUDE_PLUGIN_ROOT}/lib/check-node-version.js"`

⛔ **HALT** if Node.js Check shows `ERROR`.

**Dependencies**: !`node "${CLAUDE_PLUGIN_ROOT}/lib/check-dependencies.js" "${CLAUDE_PLUGIN_ROOT}"`

## Workflow Rules & Guardrails

**MANDATORY:** FOLLOW THESE RULES FOR THE ENTIRE WORKFLOW.

### A. Narration Control

⚠️  **SILENCE PROTOCOL**
Only narrate steps with a STEP_DESCRIPTION field. Execute all other steps and tool calls silently - no explanatory text.

### B. JSON Response Protocol

All script outputs return JSON. Extract fields and store in variables.

---

# Skill Workflow Instructions

## 1. Fetch Cost Data

**STEP_DESCRIPTION**: "Fetching session cost metrics"

**MODE**: `cumulative` if `$ARGUMENTS` contains "cumulative" or "cum", otherwise `incremental`.

→ Execute using Bash tool:
```bash
node "${CLAUDE_SKILL_DIR}/scripts/cost-workflow.js" {{MODE}}
```

→ Parse JSON output.

DELEGATE_TO: `references/display_costs.md`
⛔ READ FILE AND FOLLOW INSTRUCTIONS, THEN RETURN HERE

## 2. Display Summary

**STEP_DESCRIPTION**: "Displaying cost metrics"

→ Display cost metrics to user in the format from display_costs.md.
→ Return to user.
