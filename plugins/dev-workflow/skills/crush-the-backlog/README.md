# crush-the-backlog

Works through a GitHub issue backlog with several Claude Code sessions in parallel, each in its own git worktree. You stay in one session: it chooses issues that can run together, passes questions on to you, and merges one branch at a time after you approve it.

## Usage

```
/crush-the-backlog
/crush-the-backlog 12 15 18
/crush-the-backlog 12 15 18 track costs
```

Run it from the default branch, because agents start from that branch and merge into it. On another branch, it warns you and asks before it continues. Without issue numbers, it considers all open issues. Only you can start it, because it starts several sessions that each use tokens.

Requires the [GitHub CLI](https://cli.github.com), Node.js 24+, git 2.38+ and, in the terminal, a Claude Code version with [background sessions](https://code.claude.com/docs/en/agent-view). Add `.claude/worktrees/` to `.gitignore`.

## How It Works

| Step | What happens | What you do |
|------|--------------|-------------|
| Choose the batch | Compares the issues for shared code, shared screens and dependencies | Confirm the issues and the number of agents |
| Start the agents | One session per issue, or per group of small issues on the same code, in Claude Desktop or as terminal background sessions | – |
| Relay questions | Questions from all agents are in one numbered list | Answer in chat, or in the agent's own session |
| Merge | Tests each merge in a throwaway worktree, then merges. If you track costs, it also records them with [`commit-with-costs`](../commit-with-costs/README.md) | Approve each merge by name, which also covers the standard commit message |
| Wrap up | Stops servers and sessions, removes the worktrees of merged branches, and reviews how the run went | Approve removing worktrees and branches, and choose which improvements to make |

**Number of agents:** it usually suggests 4–6, or fewer if the issues overlap. You can choose any number. With 10 or more, your answers and merges are likely to be the bottleneck.

**Overlapping issues** wait until the one before them is merged. Pairs with little overlap are pointed out, and you can choose to run them together and accept conflicts.

**Choices agents make alone:** an agent can go ahead with its own recommendation if the choice is cheap to reverse. You see these before you approve the merge.

**Issues without a known cause or solution** start with an investigation only. You then choose whether to build the solution in this run or leave the findings as a comment on the issue.

**Feedback in an agent's session** works too, because the agent passes it on. If the branch changes after its merge was tested, the merge is tested again.

**Full test runs** take turns, because several at once can cause false timeouts. A script holds a lock that all worktrees of the repository share.

**Docs-only changes** don't repeat the checks. The first run in a repository asks which files no check reads, such as `docs/**`, and saves the answer in the repository's git config (`crush-the-backlog.uncheckedFiles`). If the same checks passed before and only those files changed since, a script carries the result over. To change the list, ask Claude to.

**Cost tracking** is optional. The first run in a repository asks whether to record each branch's cost in its merge commit, unless your prompt already says so. The answer is saved in the repository's git config (`crush-the-backlog.trackCosts`) and used for later runs. To change it, add "track costs" or "no costs" to the prompt. Without cost tracking, the default branch is fast-forwarded to the merge commit that was tested.

**Several finished branches:** with two or more waiting, you can have the checks run once on all of them merged together. This is faster, but only the final result is tested, not each merge on its own. You still approve each merge by name.

**The run's state** – agents, queue, open decisions, test results and approvals – is saved by a script, so that it survives a compaction. A merge is refused unless an approval is saved for the branch's latest commit. Claude saves the approval itself, so this catches a missing or outdated approval, not a misunderstood one.

**File owners:** each issue claims the files it will change. A script reports claims that conflict, and files that a branch changed without owning them. Issues that change different parts of one file can share it, if each claim names its part. Claude checks in the diff that a branch kept to its part, because the script can't.

**Permission prompts** appear in the agent's own session. Claude tells you which one to open: in the sidebar in Claude Desktop, or with `claude attach <id>` in the terminal.

**Unmerged branches** keep their worktree at the end of the run. Claude names one session to continue each of them in, and records them for the next run in `.claude/worktrees/crush-the-backlog-state.json` in the main checkout. Don't delete that file while a branch is unmerged.

**Run review:** at the end, Claude lists problems with the skill itself, such as unclear instructions or failed commands, and suggests fixes. It changes or files nothing without your approval.

Nothing is pushed unless you ask. After a push, Claude offers to close the finished issues.

## When to Use Claude Projects Instead

[Claude Projects](https://code.claude.com/docs/en/claude-projects) (beta) also runs parallel sessions from one conversation, in the cloud by default.

| Use | When |
|-----|------|
| This skill | You have a batch of issues that may overlap, and want to merge locally in a tested order, optionally recording the cost of each branch |
| A project | The work is ongoing, the issues are mostly independent, and you merge through GitHub pull requests with good CI |

A project keeps working while your laptop is closed, and can fix CI failures and respond to review comments. Its documentation doesn't describe checking issues for overlap, ordering merges or resolving conflicts between threads. Cloud threads also don't use your local hooks or permission rules.
