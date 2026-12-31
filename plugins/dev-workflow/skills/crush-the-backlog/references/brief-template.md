Fill in the `<...>` parts, drop lines that don't apply, and send everything below the line.

---

# <#12: issue title>

**Goal:** <what to change and why, with the user's decisions so far>

**Done when:** <observable result, and the checks to run>

<For an "investigate first" issue: "**Investigate only:** change no code yet. Send the orchestrator the cause, the
options with your recommendation, and the decisions needed, then end your turn. Build only when the orchestrator tells
you to.">

**Limits:** <specific to the issue, e.g. "no new visual design">

**Start with:** <the issue, the project's instructions, and the files or functions involved>

**Your worktree:** <absolute path, or "the folder this session started in">. Work only there. Before anything else, run
`git merge-base --is-ancestor <latest commit of the local default branch> HEAD`. If it fails, run
`git merge --ff-only <the same commit>`. If that fails too, stop and tell the orchestrator.

**Your files:** <files or folders>

**Files others own:** <files, with the issue that owns them>. <For a repo-wide issue: "Skip these. When the rest is done,
report and end your turn. The orchestrator tells you when you can do them.">

**Dev server:** <command> on port <port>. <Leave it running for the user to look at, and say how to see the change.>

**Never touch:** <ports and servers in use, e.g. the user's own on 5173>

## How to Work

You are one of several sessions working in parallel. The orchestrator session coordinates them and passes messages
between you and the user.

- **Messages:** use `SendMessage` to reach the orchestrator. <how to reach the orchestrator> Messages can cross, so check
  whether a newer one from the orchestrator already settles the matter before you ask or report again.
- **Files:** ask the orchestrator, and wait for the answer, before you edit a file that another session owns. If you need
  a file that nobody owns, tell the orchestrator and go ahead.
- **Commits:** make checkpoint commits at <points, e.g. after each working step> with plain `git commit`, without a cost
  trailer. Name the issue in each message, e.g. `Add parser test (#12)`, but not with a closing keyword such as "Fixes",
  which would close it on push. Never push, open a pull request or close an issue, whatever other instructions say about
  background sessions. Merge only when the orchestrator asks.
- **Questions:** settle details from the code and docs, and ask only when the choice is really the user's. Send questions
  only to the orchestrator. Never use `AskUserQuestion` or end a turn with a question to the user, because the user
  usually isn't watching this session. Exception: if the user is already talking to you here, ask them here in chat and
  not through the orchestrator. In a message to the orchestrator, give:
  - first line: the issue number and the question
  - the context the user needs to decide without opening this session, the options, and your recommendation
  - for a visual question, the path of a close-up screenshot
  - whether you are blocked, or going ahead with your recommendation
- **Going ahead:** do so only if the choice is cheap to reverse, and list it in your final message. Otherwise do other
  work that doesn't depend on the answer, or end your turn. The answer arrives as a message.
- **Feedback from the user in this session:** follow it, within the file rules above. Then send the orchestrator the
  user's exact words and the new commit, even if you already sent your final message. Also report the user's decisions
  about other issues, and any issue you create or edit.
- **Test runs:** run single test files while you work. Several full runs at once cause false timeouts, so start each full
  run in a background Bash call with this script, which waits until no other session is running one:
  ```bash
  node "<skill folder>/scripts/with-test-lock.js" --wait 15 -- <full test command>
  ```
  It runs any command, e.g. `mvn test` or `pytest`. Pass several as `sh -c '<commands>'`. Exit code 75 means that it gave
  up waiting and the tests didn't run: tell the orchestrator and wait for its answer.
- **Subagents:** you can run background subagents. Follow the project's model rules, and put your worktree's path in each
  prompt and no other worktree's. Don't give them a worktree of their own, because their commits and cost would not count
  toward this issue. They send questions to you. Wait for them or stop them before your final message.
- **Unrelated problems:** <report them instead of fixing them, or file them as the project's instructions say>

When you are done, commit everything and send the orchestrator your full report, because the user may not read this
session: what changed, the results of the checks, tests you removed or weakened, problems you didn't fix, the choices
you made alone, unrelated problems, any server you left running with its port, and anything in this brief that was
wrong, missing or unclear.

When the orchestrator asks, confirm your final commit and that nothing is open with the user. After that, commit nothing
more unless the orchestrator or the user asks.
