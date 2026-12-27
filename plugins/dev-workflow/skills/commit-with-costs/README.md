# commit-with-costs

Adds the repository's cost since the last cost commit to a git commit or merge commit, as a [Git trailer](https://git-scm.com/docs/git-interpret-trailers). Claude Code does the rest of the commit: staging, message and attribution. You approve the message first.

## Usage

```bash
/commit-with-costs
/commit-with-costs merge my-branch
```

Or tell Claude: "commit with costs" or "merge my-branch with costs". The message is one line unless you ask for more, e.g. "commit with costs, detailed message". A plain "commit" does not record costs.

Before committing, the skill shows the message and asks what to do:

| Option | Result |
|--------|--------|
| Commit | Commits with the message as shown |
| More details | Adds a body, then asks again. Becomes "Shorter" once there is a body |
| Cancel | Stops without committing, and aborts a merge |
| Other | Type your own changes. The message is redrafted, then you are asked again |

Merges always create a merge commit (`--no-ff`). If the commit itself fails, for example in a hook, the merge stays staged.

Requires Node.js 22+ and git 2.32+ (for `git commit --trailer`). The plugin installs [ccusage](https://github.com/ryoppippi/ccusage), which reads the usage data.

## Trailer Format

```
Claude-Cost-Metrics: {"method":"inc","cost":[{"model":"...","cost":N.NN,"in":N,"out":N,"cacheWrites":"Nk","cacheReads":"Nk"}],"since":"<ISO timestamp>","sessionId":"..."}
```

| `method` | Cost covers |
|----------|-------------|
| `inc` | Usage since the last commit with a cost trailer for this repository |
| `cum` | All recorded usage. Used when no earlier commit has a matching trailer |

`since` is the date of that earlier commit. It is omitted for `cum`. Older merge commits may have the method `merge`, which means the same as `inc`.

## Cost Method

- **Scope:** every Claude Code session run in the repository, including its worktrees, not only the one making the commit.
- **Session ID:** the main checkout's absolute path with every non-alphanumeric character replaced by `-`, e.g. `/Users/me/my-project` → `-Users-me-my-project`. Commits made in a worktree use the same ID.
- **Start of the window:** the latest cost commit on any branch, local or remote. Commits without a cost trailer do not count.
- **Subagents:** their usage is included, with duplicate entries removed.
- **Failure:** if there is no usage to record, the script reports why and the commit does not run.

### Worktrees

Claude Code files a transcript under the directory its session runs in, and moves it when the session enters or leaves a worktree. The script therefore adds up the main checkout and all worktrees, and counts from one shared starting point, so no usage is missed or counted twice.

- With worktrees in parallel, the branch that commits first records the cost of both.
- Usage from a removed worktree is found only if the worktree was under `.claude/worktrees/`. If you ran `claude` inside one elsewhere, make a cost commit before removing it.
- Usage is lost once Claude Code deletes the transcripts, after 30 days by default.
