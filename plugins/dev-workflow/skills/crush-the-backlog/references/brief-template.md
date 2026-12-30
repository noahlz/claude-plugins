Fill in the `<...>` parts, drop lines that don't apply, and send everything below the line.

---

# <#12: issue title>

**Goal:** <what to change and why, with the user's decisions so far>

**Done when:** <observable result, and the checks to run>

**Your worktree:** <absolute path, if known> on branch `<branch>`. Work only there.

**Your files:** <files or folders>

**Files others own:** <files, with the issue that owns them>

**Dev server:** <command> on port <port>

## How to Work

You are one of several sessions working in parallel. The session `<orchestrator's name>` coordinates them and passes
messages between you and the user.

- **Files:** ask the orchestrator before you edit a file that isn't yours.
- **Commits:** make checkpoint commits at <points, e.g. after each working step> with plain `git commit`, without a cost
  trailer. Never push or open a pull request, even though background sessions do by default. Merge only when the
  orchestrator asks.
- **Questions:** never use `AskUserQuestion`, because the user isn't watching this session. Send the orchestrator a
  message with `SendMessage`:
  - first line: the issue number and the question
  - one line of context, the options, and your recommendation
  - whether you are blocked, or going ahead with your recommendation
- **Going ahead:** do so only if the choice is cheap to reverse, and list it in your final message. Otherwise do other
  work that doesn't depend on the answer, or end your turn. The answer arrives as a message.
- **Subagents:** you can run background subagents. Follow the project's model rules, and put your worktree's path in each
  prompt and no other worktree's. Don't give them a worktree of their own, because their cost would not count toward this
  issue. They send questions to you. Wait for them or stop them before your final message.
- **Unrelated problems:** report them instead of fixing them.

When you are done, commit everything and send the orchestrator a short final message: what changed, the results of the
checks, the choices you made alone, unrelated problems, and any server you left running with its port.
