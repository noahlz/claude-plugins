# Testing: commit-with-costs

Helpers in [`./helpers.js`](./helpers.js). Integration tests use `setupGitRepo(testEnv)` — must be called in `beforeEach()` to configure git user. `writeTranscript` and `runCostScript` keep the scripts inside the test directory, away from your real `~/.claude` and `~/.cache`. `runCostScript` also writes a fresh price cache, so use the `claude-test` model: any other `claude-*` model triggers a download.

## Trailer Formats

The [skill README](../../../plugins/dev-workflow/skills/commit-with-costs/README.md#trailer-format) documents the current format. Git history also has older ones, most with a `method` such as `inc`, `cum` or `merge`. `listCostTrailers` accepts any of them whose `sessionId` matches, and otherwise reads only `worktree`, `branch` and `until`. Trailers without `until` (0.15.1 and older) count up to the commit's author date. Trailers without `worktree` (0.15.0 and older) cover the whole repository. Commits from before 0.15.0 may name a worktree's session.
