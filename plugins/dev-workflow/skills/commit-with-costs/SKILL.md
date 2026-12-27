---
name: commit-with-costs
description: Create a git commit with a trailer for the project's cost since the last cost commit. Use when the user asks to commit with costs or to track what a commit cost.
effort: low
allowed-tools:
  - AskUserQuestion
  - Bash(git *)
  - Bash(node *)
---

!`node "${CLAUDE_PLUGIN_ROOT}/lib/check-node-version.js"`
!`node "${CLAUDE_PLUGIN_ROOT}/lib/check-dependencies.js" "${CLAUDE_PLUGIN_ROOT}"`

Commit as your git instructions describe, with a one-line message unless the user asks for more.

Before running `git commit`, get the message approved with AskUserQuestion. Put the full message, without trailers, in
the `question` field so the user can see it. Options:

- **Commit**: use the message as shown.
- **More details**: add a body explaining what changed and why, then ask again. Once the message has a body, offer
  **Shorter** instead.
- **Cancel**: stop without committing.

Treat any other answer as revision instructions: redraft, then ask again.

Once approved, add the project's cost since the last cost commit to the `git commit` call:

```bash
COST=$(node "${CLAUDE_SKILL_DIR}/scripts/cost-trailer.js") && git commit ... --trailer "$COST"
```

If the script fails, show its error and don't commit without the trailer unless the user agrees.
