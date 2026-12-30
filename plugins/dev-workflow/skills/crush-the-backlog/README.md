# crush-the-backlog

Works through a GitHub issue backlog with several Claude Code sessions in parallel, each in its own git worktree. You stay in one session: it chooses issues that can run together, passes questions on to you, and merges one branch at a time after you approve it.

## Usage

```
/crush-the-backlog
/crush-the-backlog 12 15 18
```

Without issue numbers, it considers all open issues. Only you can start it, because it starts several sessions that each use tokens.

Requires the [GitHub CLI](https://cli.github.com), Node.js 22+, git 2.38+ and, in the terminal, a Claude Code version with [background sessions](https://code.claude.com/docs/en/agent-view). Add `.claude/worktrees/` to `.gitignore`.

## How It Works

| Step | What happens | What you do |
|------|--------------|-------------|
| Choose the batch | Compares the issues for shared code, shared screens and dependencies | Confirm the issues and the number of agents |
| Start the agents | One session per issue, in Claude Desktop or as terminal background sessions | – |
| Relay questions | Questions from all agents are in one numbered list | Answer in chat |
| Merge | Tests for conflicts, runs the checks, and records costs with [`commit-with-costs`](../commit-with-costs/README.md) | Approve each merge by name |
| Wrap up | Stops servers and sessions, and removes the worktrees of merged branches | Approve deleting branches |

**Number of agents:** it usually suggests 4–6, or fewer if the issues overlap. You can choose any number. With 10 or more, your answers and merges are likely to be the bottleneck.

**Overlapping issues** wait until the one before them is merged. You can choose to run them together and accept conflicts.

**Choices agents make alone:** an agent can go ahead with its own recommendation if the choice is cheap to reverse. You see these before you approve the merge.

**Permission prompts** appear in the agent's own session. Claude tells you which one to open. In the terminal, use `claude attach <id>` or `claude agents`.

Nothing is pushed unless you ask.
