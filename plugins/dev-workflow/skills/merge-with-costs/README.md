# merge-with-costs

Merge the branches a sub-agent development session left behind, resolve any conflicts, and record the project session's cost in the merge commit.

## The Problem It Solves

A merge commit made by hand carries no cost data at all, and the branches being merged carry none either — a sub-agent's commits inside a worktree have no `Claude-Cost-Metrics` trailer to anchor against. The cost of the work being integrated goes unrecorded.

## What It Does

Discovers unmerged branches, stages the merge, walks you through any conflict, then commits it with the project session's cost since its own last cost-trailered commit.

```bash
/merge-with-costs
```

## Where the Cost Comes From

Claude Code keys a project session to the directory the session was launched from, and **a sub-agent's transcripts are written under the session that dispatched it, whatever directory the sub-agent works in**. So a session run from the project root already accounts for everything its sub-agents did inside worktrees. That one session is the whole cost source:

| Source | Counted | Why |
|--------|---------|-----|
| Project-root session | Since its own last cost-trailered commit | Dispatch, review, and every sub-agent turn it spawned |
| A Claude session launched *inside* a worktree | Not counted | Its transcripts belong to that worktree's own project session |

The trailer carries `"method":"merge"` and the project `sessionId`, so the next `/commit-with-costs` on the branch anchors incrementally against the merge commit. Nothing is counted twice.

## What It Refuses To Do

Rather than record a figure it cannot stand behind, the skill stops and says why:

| Condition | Refusal |
|-----------|---------|
| Run from inside a linked worktree | Names the main working tree and asks you to run there |
| Config `sessionId` names a different project than the working directory | Cost would be read from the wrong session |
| A merged branch has its own worktree session still holding transcripts | Names the branch and session, and makes continuing an explicit choice |
| No earlier commit anchors this session | Shows the whole-session figure and asks before writing it |

## Merge Conflicts

A single-branch merge that conflicts is **left staged**, not rolled back. Paths that `git rerere` settled from a recorded resolution are staged and reported by name; the rest are walked one at a time — the conflict shown, a resolution proposed, your approval taken, then staged. Staging refuses any path still holding conflict markers, and the commit refuses while anything is unmerged. Aborting is available at every step.

Enable `git config rerere.enabled true` and git records each resolution, so the same conflict resolves itself next time.

Two or more branches are merged as one octopus commit. A failed octopus has already fast-forwarded to its first branch and leaves a half-merged tree with no conflict markers in it, so nothing there is safe to resolve in place: the skill rolls it back and asks you to re-run one branch at a time.

## Configuration

None needed. The session ID comes from the project root, or from `.claude/settings.plugins.commit-with-costs.json` if that file exists.
