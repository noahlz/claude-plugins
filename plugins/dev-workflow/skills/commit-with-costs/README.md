# commit-with-costs

Adds the cost since the last cost commit to a git commit, tracked per worktree, as a [Git trailer](https://git-scm.com/docs/git-interpret-trailers). Claude Code does the rest of the commit: staging, message and attribution. You approve the message first. It can also merge the branch without a PR.

## Usage

```bash
/commit-with-costs
/commit-with-costs merge my-branch
```

Or tell Claude: "commit with costs", "commit and merge with costs" or "merge my-branch with costs". The message is one line unless you ask for more, e.g. "commit with costs, detailed message". A plain "commit" does not record costs.

Before committing, the skill shows the message and asks what to do:

| Option | Result |
|--------|--------|
| Commit | Commits with the message as shown |
| Commit and merge | Commits, then merges the branch into the default branch. Offered on other branches, unless Claude knows of an open PR |
| More details | Adds a body, then asks again. Becomes "Shorter" once there is a body |
| Cancel | Stops without committing, and aborts a merge |
| Other | Type your own changes. The message is redrafted, then you are asked again |

To approve without a dialog, ask for it: "commit with costs, approve in chat". Claude then shows the message and waits for your yes. [`crush-the-backlog`](../crush-the-backlog/README.md) works this way.

Requires Node.js 22+ and git 2.32+ (for `git commit --trailer`). The plugin installs [genai-prices](https://github.com/pydantic/genai-prices), which calculates the costs.

### Merging

| Branch | Merge |
|--------|-------|
| Ends with a cost commit | Fast-forward, so no second commit is needed. The costs come along with the commit |
| Ends with a commit without costs | Merge commit that records them |
| Can't fast-forward because the target has new commits, e.g. from a parallel worktree | You choose between a rebase and a merge commit |

Usage after the last cost commit, such as the merge itself, goes into a later cost commit. If a merge commit itself fails, for example in a hook, the merge stays staged.

## Trailer Format

```
Claude-Cost-Metrics: {"cost":[{"model":"...","cost":N.NN,"in":N,"out":N,"cacheWrites":"Nk","cacheReads":"Nk"}],"since":"<ISO timestamp>","until":"<ISO timestamp>","worktree":"...","branch":"...","sessionId":"..."}
Issue: <reference>
```

A commit has one trailer for each worktree it records. Amending it with costs adds more, each for the usage since the one before.

The cost covers the worktree's usage after `since`, up to and including `until`, the time of the last message counted. The next trailer starts there, so amending, rebasing or squashing a commit doesn't change what is counted, as long as its trailers stay in the message. Trailers up to version 0.15.1 have no `until`, and the commit's author date is used instead. The first cost commit has none to count from, so it covers all the worktree's usage still in the transcripts and leaves out `since`.

`worktree` is the path relative to the main checkout, which is `.` itself. Trailers up to version 0.15.0 have no `worktree` and cover the whole repository, so every worktree counts from the latest of them or from its own. Older trailers may also have a `method`, which can be ignored.

`branch` is the branch checked out in that worktree when the trailer was written. For a removed or detached worktree, it is the branch in its latest trailer. It is left out if neither gives one, and trailers up to version 0.15.1 don't have it.

`Issue` is a separate trailer, one for each issue the commit works on, written as your issue tracker does, e.g. `#12` for GitHub, GitLab and Bitbucket or `PROJ-123` for Jira. Claude adds it when you, the conversation or the merged commits name an issue, and shows it with the message for approval.

## Cost Method

- **Scope:** every Claude Code session that worked in the worktree, not only the one making the commit. See [Worktrees](#worktrees).
- **Session ID:** the main checkout's absolute path with every non-alphanumeric character replaced by `-`, e.g. `/Users/me/my-project` → `-Users-me-my-project`. Commits made in a worktree use the same ID.
- **Start of the window:** the latest `until` among the worktree's trailers on any branch, local or remote. Commits without a cost trailer do not count.
- **Subagents:** their usage is included, with duplicate entries removed.
- **Failure:** if there is no usage to record, the script reports why and the commit does not run.

### Pricing

The script reads token counts from Claude Code's transcripts and prices each message with genai-prices. This covers 5-minute and 1-hour cache writes, higher rates for long prompts, and fast mode.

- **Price list:** downloaded at most once a day to `~/.cache/dev-workflow/claude-prices.json` (or under `$XDG_CACHE_HOME`), which all repositories share. If the download fails, the script uses the old list and says so. With no list at all, it fails.
- **New Claude models:** if the list lacks a model, the script downloads it again. If the model is still missing, the script fails and names it, and the next cost commit picks up the usage.
- **Other models**, such as local ones, count as $0.
- **Not included:** the surcharge for US-only inference.

Trailers written up to version 0.14.3 are too low, by about 20% with 1-hour prompt caching. That version priced 1-hour cache writes at the 5-minute rate.

### Worktrees

Each worktree has its own cost, so you can work on several issues in parallel and see what each one cost.

| Usage | Belongs to |
|-------|------------|
| Sent while working in a worktree, wherever the session started | That worktree |
| From a subagent working in the main checkout, whose prompt names one worktree by path | That worktree |
| Everything else, including planning in the main checkout and branches without a worktree | The main checkout |

When you dispatch subagents from the main checkout, put the worktree's path in each prompt, e.g. `.claude/worktrees/my-issue`. Otherwise their usage can end up under the main checkout.

A cost commit has a separate trailer for each of these with unrecorded usage:

- the worktree it is made in
- the worktree of the branch being merged
- the main checkout
- removed worktrees

Other worktrees are left for their own cost commits.

The last two can include usage unrelated to the commit, such as work in another worktree after its last cost commit. The summary after the commit lists it separately, with its own total.

To get the total cost of an issue, first find its commits and the branches they record:

```bash
git log --grep='^Issue: #12$' --format='%h %s%n%(trailers:key=Claude-Cost-Metrics)'
```

Then add up all trailers with the issue's `branch`, including those in other commits. This needs [jq](https://jqlang.org):

```bash
git log --format='%(trailers:key=Claude-Cost-Metrics,valueonly)' | grep '"branch":"my-branch"' | jq -s 'map(.cost[].cost) | add'
```

For trailers without `branch`, filter by `"worktree":".claude/worktrees/my-issue"` instead. If one branch covers several issues, their costs can't be told apart.

**Reused folders:** a worktree's folder name doesn't identify one piece of work. When you archive a session, Claude Desktop can give its folder to a later session, on a new branch but under the old name. Both then have the same `worktree`, and only `branch` tells them apart. Usage from after the first session's last cost commit is recorded under the second one's branch.

- A subagent with its own temporary worktree is recorded under that worktree, not the one that started it.
- If two worktrees commit at the same time, both can record the main checkout and removed worktrees. Those trailers then have the same `since`.
- A new worktree with the name of a removed one continues its cost, including usage not recorded yet.

### Lost Costs

Unrecorded usage normally goes into a later cost commit. These lose costs for good, and the skill warns you when it notices one:

- Transcripts deleted before a cost commit, after 30 days by default (`cleanupPeriodDays`).
- A branch with a cost commit deleted unmerged.
- A branch with a cost commit squash-merged, if the squash message leaves out its trailers or they have no `until`.
- A cost commit amended with a new message that leaves out its trailers.
- A worktree outside `.claude/worktrees/` removed before a cost commit in it.
- Version 0.15.0 or older used in the same repository: it reads any trailer as covering all worktrees.
