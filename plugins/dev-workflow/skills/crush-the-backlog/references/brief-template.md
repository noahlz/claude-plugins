Fill in the `<...>` parts, drop lines that don't apply, and send everything below the line.

---

# <#12: issue title>

**Goal:** <what to change and why, with the user's decisions so far>

**Done when:** <observable result, and the checks to run. For a check that needs the dev server, the exact command with
the full URL>

<For an "investigate first" issue: "**Investigate only:** change no code yet. Send the orchestrator the cause, the
options with your recommendation, and the decisions needed, then end your turn. Build only when the orchestrator tells
you to.">

**Limits:** <specific to the issue, e.g. "no new visual design">

**Start with:** <the issue, the project's instructions, and the files or functions involved>

**Your worktree:** <absolute path, or "the folder this session started in">. Work only there. Before anything else, run
`git merge-base --is-ancestor <latest commit of the local default branch> HEAD`. If it fails, run
`git merge --ff-only <the same commit>`. If that fails too, stop and tell the orchestrator.

**Your files:** <files or folders. For a file shared with another issue, which part is yours and which is theirs>

**Files others own:** <files, with the issue that owns them>. <For a repo-wide issue: "Skip these. When the rest is done,
report and end your turn. The orchestrator tells you when you can do them.">

**Dev server:** <command> on port <port>. Open <full URL with this port and any base path, e.g.
`http://localhost:5174/app/`>. <Leave it running for the user to look at, and say how to see the change.>

**Never touch:** <ports and servers in use, e.g. the user's own on 5173>

**Orchestrator:** <how to reach the orchestrator>

**Commit points:** <e.g. after each working step>

**Unrelated problems:** <report them instead of fixing them, or file them as the project's instructions say>

**Skill folder:** <skill folder>. It may be missing from your worktree, so use this absolute path.

<Claude Desktop only: "**Before you start:** read `<skill folder>/references/agent-rules.md` and follow it.">
