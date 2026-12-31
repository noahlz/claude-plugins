# Claude Desktop

The session tools can be deferred. Load `start_session`, `get_session`, `list_sessions`, `list_events` and
`archive_session`, and follow their descriptions where they differ from this file. Address sessions by their `local_…`
ID, because titles can change.

## Start an Agent

Call `start_session` with:

| Parameter | Value |
|-----------|-------|
| `initiation` | `user_asked`, because the user approved the batch |
| `use_worktree` | `true`. Without it, an agent started from a normal checkout works in that checkout |
| `source_branch` | The local default branch |
| `branch_name` | `issue-<number>`. The app adds a prefix and a suffix |
| `title`, `name` | The issue number and title, and `issue-<number>` |
| `prompt` | The brief |
| `background` | The goal of the batch and how this issue fits in, at least 80 characters |
| `model` | Optional: the same as yours or cheaper. A higher one is ignored |

Leave out `permission_mode`: the agent inherits yours.

The brief has the agent read `agent-rules.md`, which is outside its worktree. In `default` and `acceptEdits` mode, that
needs the user's approval unless a `Read` permission rule covers the skill folder. In those modes without such a rule,
or if you don't know the mode, put the file's text at the end of the brief instead of the line that points to it.

The app can cut the worktree from `origin/<default branch>` even when you pass the local branch, so it can lack merges
that aren't pushed yet. The agent starts immediately, so you can't check first. The brief has it check and fast-forward.
Read its real branch and worktree from `get_session` and record them.

The app can refuse a start in a turn that another session's message began. Start queued agents in a turn that the user's
message began, such as the one that approves a merge.

**`<how to reach the orchestrator>` in the brief:** "Send to `<your local_… ID, from get_session with "self">`."

## Check an Agent

- **Messages:** an agent's message starts a turn here. The app's own note at the end of an agent's turn may not, while
  other agents are still working. The brief therefore has agents send questions and the final message themselves.
- **Missing report:** if an agent finished without sending its report, read it with `list_events`. The app's note can
  quote only a later, shorter message.
- **State:** if an agent goes quiet, call `list_sessions` with `{"linked": true}`. `needs_input` means that it waits on the
  user, e.g. on a permission prompt or a question. Link the session for the user as `[<title>](#<local_… ID>)`. If it is
  a question, don't ask it here too: list it as a statement with the link, and offer to pass the answer on.

## Close an Agent

For merged branches only:

1. Wait until the agent has stopped its server and is idle. Otherwise `archive_session` can refuse, and the app can
   create a new worktree on the same branch.
2. Run `git worktree remove <worktree>` before archiving. Archiving can keep the folder and give it to a later session.
3. Call `archive_session` for each session the user agreed to. It also stops the session, which can be reopened later.
