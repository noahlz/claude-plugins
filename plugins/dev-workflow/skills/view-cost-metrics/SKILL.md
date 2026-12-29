---
name: view-cost-metrics
description: Show what each worktree of the repository has cost since its last cost commit and, with `ext`, the repository's total. Use when the user asks to see current costs, cost usage, or how much the session has cost so far.
effort: low
argument-hint: "[ext|full]"
allowed-tools:
  - Bash(node *)
---

!`node "${CLAUDE_PLUGIN_ROOT}/lib/check-node-version.js"`
!`node "${CLAUDE_PLUGIN_ROOT}/lib/check-dependencies.js" "${CLAUDE_PLUGIN_ROOT}"`

Show the user this report as it is, without running any tools:

```!
node "${CLAUDE_SKILL_DIR}/scripts/cost-workflow.js" <<'ARGS'
$ARGUMENTS
ARGS
```
