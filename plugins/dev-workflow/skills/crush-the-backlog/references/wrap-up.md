If branches are unmerged, first ask for each one whether its agent finishes or stops. To stop it, have it commit its
work. Keep its branch and worktree, and tell the user where they are. Name one way to continue, so that two sessions
never work on the same branch: the agent's existing session, or a new one after the existing one is closed. Save the
choice with `run-state.js agent <branch> --status '<text>'`. Then, in this order:

1. Ask each agent to stop its dev server for good, change nothing else and end its turn, then wait until it is idle. If
   its port is still in use by a process that runs in the agent's worktree, record the process ID. Don't kill it yet:
   that wakes the agent, which can restart it.
2. Run `git -C <worktree> status --short --ignored` for each merged branch. Then ask whether to close the sessions and
   remove the worktrees of merged branches, naming each one. Say that git-ignored files are deleted too, name those that
   aren't packages, logs or build output, e.g. `.env`, local databases or an agent's scripts, and offer to copy them
   elsewhere first.
3. Do so for the ones the user agreed to, as [desktop.md](./desktop.md#close-an-agent) or
   [terminal.md](./terminal.md#close-an-agent) describes. If git refuses to remove a worktree, show why and don't force
   it.
4. If a process recorded in 1 still uses its port and its session is closed, stop it.
5. Ask before running `git branch -d` for merged branches.
6. Report the issues finished, the cost per branch if costs are tracked, the choices agents made alone, new issues and
   anything left unmerged.

After a push, offer to close the finished issues, unless the project's instructions say how to close them.

## Review the Run

Review how this skill worked, so that it can be improved. Use the problems that `run-state.js show`
lists, the agents' reports and this conversation. Look for:

- instructions that were wrong, missing, unclear or contradictory, or that you or an agent didn't follow
- commands or tool calls that failed or needed a workaround
- corrections by the user, and questions that the skill or the brief should have settled
- avoidable waiting, conflicts, repeated tests or cost

For each problem, most costly first, give what happened, its effect, and the change you suggest with the file it belongs
in: this skill, or the project's instructions if it is specific to the project. Report only what happened in this run.
If nothing went wrong, say so in one line.

Ask which changes to make, and make none without a yes:

- **This repository contains the skill's source:** offer to edit it there.
- **Otherwise:** offer to draft an issue for the plugin's repository, without the project's code, names or other private
  details. Show the full text before filing it. Don't edit the installed copy, because updates overwrite it.

Finally, unless agents are still running, run `run-state.js delete`, which refuses while a branch is unmerged. Then
propose the next batch, without paused issues, with a command the user can paste into a new session:
`/crush-the-backlog <issues>`.
