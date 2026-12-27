# commit-with-costs

Adds the project's cost since the last cost commit to a git commit, as a [Git trailer](https://git-scm.com/docs/git-interpret-trailers). Claude Code does the rest of the commit: staging, message and attribution. You approve the message first.

## Usage

```bash
/commit-with-costs
```

Or tell Claude: "commit with costs". The message is one line unless you ask for more, e.g. "commit with costs, detailed message". A plain "commit" does not record costs.

Before committing, the skill shows the message and asks what to do:

| Option | Result |
|--------|--------|
| Commit | Commits with the message as shown |
| More details | Adds a body, then asks again. Becomes "Shorter" once there is a body |
| Cancel | Stops without committing |
| Other | Type your own changes. The message is redrafted, then you are asked again |

Requires Node.js 22+ and git 2.32+ (for `git commit --trailer`). The plugin installs [ccusage](https://github.com/ryoppippi/ccusage), which reads the usage data.

## Trailer Format

```
Claude-Cost-Metrics: {"method":"inc","cost":[{"model":"...","cost":N.NN,"in":N,"out":N,"cacheWrites":"Nk","cacheReads":"Nk"}],"since":"<ISO timestamp>","sessionId":"..."}
```

| `method` | Cost covers |
|----------|-------------|
| `inc` | Usage since the last commit with a cost trailer for this session ID |
| `cum` | All recorded usage for the session ID. Used when no earlier commit has a matching trailer |
| `merge` | Same as `inc`, for a merge commit. Written by [`merge-with-costs`](../merge-with-costs/README.md) |

`since` is the date of that earlier commit. It is omitted for `cum`.

## Cost Method

- **Scope:** every Claude Code session run in the project directory, not only the one making the commit.
- **Session ID:** the project root's absolute path with every non-alphanumeric character replaced by `-`, e.g. `/Users/me/my-project` → `-Users-me-my-project`. Each git worktree has its own path, so its own session and costs.
- **Override:** if `.claude/settings.plugins.commit-with-costs.json` exists, its `sessionId` is used instead. The skill never creates this file.
- **Skipped commits:** commits without a cost trailer, or with another session's, do not move the start of the cost window.
- **Subagents:** their usage is included, with duplicate entries removed.
- **Failure:** if there is no usage to record, the script reports why and the commit does not run.
