# Testing: commit-with-costs

Helpers in [`./helpers.js`](./helpers.js). Integration tests use `setupGitRepo(testEnv)` — must be called in `beforeEach()` to configure git user. `writeTranscript` and `runCostScript` keep the scripts inside the test directory, away from your real `~/.claude` and `~/.cache`. `runCostScript` also writes a fresh price cache, so use the `claude-test` model: any other `claude-*` model triggers a download.

## Trailer Formats

The [skill README](../../../plugins/dev-workflow/skills/commit-with-costs/README.md#trailer-format) documents the current format. Git history also has older ones: method `incremental`, method `merge`, or no `method`. `getLastCostCommitDate` accepts any of them whose `sessionId` matches, and reads no other field. Commits from before the skills pooled worktrees may name a worktree's session.
