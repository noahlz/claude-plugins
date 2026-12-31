# Terminal

## Start an Agent

Save the brief to a temporary file outside the repository, then run:

```bash
node "<skill folder>/scripts/start-agent.js" --name issue-<number> --base <default branch> --brief <file> --model <model> --permission-mode <mode>
```

It creates the worktree `.claude/worktrees/issue-<number>` on a branch of the same name from the local default branch,
starts a background session in it, and prints the session's ID. It adds [agent-rules.md](./agent-rules.md) to the brief,
so don't repeat the rules.

Always pass your own permission mode, and ask the user if you don't know it. Without it, the agent uses the configured
default, which can be more permissive than yours. Messages between sessions in different modes can also be held for
approval.

**`<how to reach the orchestrator>` in the brief:** "Send to `<your session's name and [ref], as ListAgents shows
them>`. If that fails, the session may have been renamed: look it up with `ListAgents` and try again. To answer a
message, send to its `from` address." The `[ref]` avoids mix-ups with sessions that have a similar name.

**Pushing:** background sessions are told to push their branch by default. The brief forbids it, so keep that line.

## Check an Agent

To hear when it stops, even without a final message, subscribe with `notify_when_idle` right after you start it, and again
with each message you send it. Each subscription gives one notice.

If it goes quiet, run `claude agents --json` or `claude logs <id>`. `blocked` means that it waits for your answer or on a
permission prompt. The user can open the session with `claude attach <id>`.

## Close an Agent

For merged branches only. To stop an agent with unmerged work, run only the first command.

1. Run `claude stop <id>`.
2. Run `git worktree remove <worktree>`.

Never use `claude rm --discard-unpushed`, which deletes unpushed commits.
