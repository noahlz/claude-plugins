---
name: commit-with-costs
description: Create a git commit with a trailer for session cost metrics. Use when the user asks to commit with costs or to track what a commit cost.
effort: low
allowed-tools:
  - Bash(git *)
  - Bash(node *)
---

!`node "${CLAUDE_PLUGIN_ROOT}/lib/check-node-version.js"`
!`node "${CLAUDE_PLUGIN_ROOT}/lib/check-dependencies.js" "${CLAUDE_PLUGIN_ROOT}"`

Commit as your git instructions describe, with a one-line message unless the user asks for more. Add the session's
cost to the `git commit` call:

```bash
COST=$(node "${CLAUDE_SKILL_DIR}/scripts/cost-trailer.js") && git commit ... --trailer "$COST"
```

If the script fails, show its error and don't commit without the trailer unless the user agrees.
