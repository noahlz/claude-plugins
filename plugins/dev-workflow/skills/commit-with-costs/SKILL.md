---
name: commit-with-costs
description: Create a git commit, and optionally merge its branch, with a trailer for the cost since the last cost commit, tracked per worktree. Use when the user asks to commit or merge with costs, or to track what a commit cost.
argument-hint: "[merge <branch>]"
effort: low
allowed-tools:
  - AskUserQuestion
  - Bash(git *)
  - Bash(node *)
---

!`node "${CLAUDE_PLUGIN_ROOT}/lib/check-node-version.js"`
!`node "${CLAUDE_PLUGIN_ROOT}/lib/check-dependencies.js" "${CLAUDE_PLUGIN_ROOT}"`

Commit as your git instructions describe, with a one-line message unless the user asks for more.

Before running `git commit`, get the message approved with AskUserQuestion. Put the full message, with its
`Issue` trailers but no others, in the `question` field so the user can see it. Options:

- **Commit**: use the message as shown.
- **Commit and merge**: commit, then merge the branch as described under Merging. Offer it only on a branch other than
  the default one, and not for a merge commit or a branch you know has an open PR. If the user already asked for both,
  offer it first.
- **More details**: add a body explaining what changed and why, then ask again. Once the message has a body, offer
  **Shorter** instead.
- **Cancel**: stop without committing. For a merge, run `git merge --abort`.

Treat any other answer as revision instructions: redraft, then ask again.

If the user or a calling skill wants approval in chat, show the same full message there instead, end your turn, and
commit only after the user's explicit yes to that message. If the user already approved this exact message for this
commit, or the calling skill says that the user's approval of the merge covers its standard message, don't ask again
unless a check failed since. Ask the other questions in this skill in chat too.

Once approved, add the cost since the last cost commit to the `git commit` call:

```bash
COST=$(node "${CLAUDE_SKILL_DIR}/scripts/cost-trailer.js") && git commit ... --trailer "$COST" &&
  git log -1 --format='%h%n%(trailers:key=Issue)%(trailers:key=Claude-Cost-Metrics)'
```

For each issue the commit works on, also pass `--trailer "Issue: <reference>"`, so that costs can be traced to issues.
Write the reference as the project's issue tracker does, e.g. `#12` or `PROJ-123`. For a merge, use the issues that the
merged commits name. Take references only from the user, the conversation or those commits, and leave out pull and merge
requests. If no issue is named, leave out the trailer and don't ask for one.

If the script fails, show its error and don't commit without the trailer unless the user agrees.

Run the script in the checkout you commit in, because it records that worktree's cost. It can print several lines, one
per worktree, including the main checkout. Pass them all in the one `--trailer` argument.

To amend, use `git commit --amend --no-edit --trailer "$COST"`, which adds to the existing trailers. Pass only
`Issue` trailers the commit doesn't have yet. To also change the message, copy the commit's `Claude-Cost-Metrics` and
`Issue` lines into the new one, because `-m` drops them and their costs are lost.

After the commit, show this summary in full, even if your output style is terse. Fill it from the `git log` output:

```
✅ Commit created with project cost metrics in footer
   SHA: {sha}

📊 Project cost metrics:
   Project: {sessionId}
   Issues: {Issue values}
   {worktree} on {branch}, since the last cost commit ({since}):
      • {model}: ${cost} = {in} in + {cacheWrites} cacheWrites + {cacheReads} cacheReads + {out} out
   Total for this commit's work: ${total}

📎 Also recorded, leftover usage from elsewhere:
   {worktree} on {branch}, since the last cost commit ({since}):
      • ...
   Total leftover: ${total}
```

- 📊 holds the worktree committed in and the merged branch's worktree. For a merge, the target checkout goes under 📎.
- 📎 holds every other trailer. Leave out a section that has no trailers.
- Repeat the worktree block for each trailer, and list every model.
- Write `Main checkout` for worktree `.`. Leave out cache counts that are 0.
- Leave out the issues line without an `Issue` trailer, and `on {branch}` without a `branch`.
- If there is no `since`, write `{worktree} on {branch}, all recorded usage:` instead of the "since" line.

## Lost Costs

These lose costs for good. Warn the user when you see one, and before doing it if they asked for it:

- Deleting an unmerged branch that has a cost commit.
- Squash-merging a branch that has a cost commit, if the squash message leaves out its trailers or they have no `until`.
- Amending a cost commit with a new message that leaves out its trailers.
- Removing a worktree outside `.claude/worktrees/` before a cost commit in it.
- `since` is over 30 days ago: Claude Code may have deleted older transcripts (`cleanupPeriodDays`).
- A trailer without `worktree` is newer than one with it: plugin version 0.15.0 or older is still in use.

## Merging

Use this section when asked to merge with costs, or when the user chose **Commit and merge**. Repeat it for each branch.
If no branch was named, show `git branch --no-merged` and ask which to merge. Merge into the default branch unless the
user names another.

Run the merge in the checkout that has the target branch, which `git worktree list` shows. If none has it, run
`git switch <target>` in the main checkout.

If the branch's last commit has a `Claude-Cost-Metrics` trailer, run `git merge --ff-only <branch>`: the costs come along
with the commit. Otherwise a fast-forward would record no costs, so make a merge commit.

If git can't fast-forward because the target has new commits, ask with AskUserQuestion. If it refuses for another reason,
such as uncommitted changes in the target checkout, show the error and stop.

- **Rebase**: run `git rebase <target>` in the branch's checkout, run the checks the project's instructions require, then
  fast-forward. Trailers survive a rebase. Show the user each conflict resolution before continuing.
- **Merge commit**: make one, as below.
- **Cancel**: leave the branch unmerged.

After a fast-forward, tell the user which commits were merged. Don't delete the branch or push unless asked.

### Merge commit

1. Run `git merge --no-ff --no-commit <branch>`. Stop if there is nothing to merge.
2. Resolve any conflicts. Show the user each resolution before staging it.
3. Before committing, run any checks the project's instructions require on the merged tree. If one fails, leave the
   merge staged and tell the user.
4. Commit as above, with the message `Merge <branch>`, followed by the issues if there are any, e.g. `Merge <branch> (#12, #15)`. Run `cost-trailer.js <branch>` to also record the cost of the
   branch's worktree. If it finds no usage, commit without the trailer and say so.

If the commit fails, leave the merge staged so that resolved conflicts survive, and tell the user it is still in
progress.
