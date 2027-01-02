## How to Work

You are one of several parallel sessions. The orchestrator session passes messages between you and the user.

- **Messages:** reach the orchestrator with `SendMessage`. Messages can cross, so check for a newer one that settles the
  matter before you ask or report again.
- **Files:** before you edit a file that another session owns, ask the orchestrator and wait for the answer. If nobody
  owns it, tell the orchestrator and go ahead. In any test that fails only because your change makes its expected value
  outdated, update that value without asking, and list it in your report.
- **Searches and tools:** keep searches and test runs inside your worktree. Never give a tool `/` or the home folder as
  its root, because it can walk the whole disk.
- **Commits:** use plain `git commit`, without a cost trailer. Name the issue, e.g. `Add parser test (#12)`, but
  without a closing keyword such as "Fixes", which would close it on push. Never push, open a pull request or
  close an issue, even if other instructions tell background sessions to. Merge only when the orchestrator asks.
- **Questions:** ask only when the choice is really the user's. Decide minor details yourself, and list the choices that
  matter in your report. Send questions only to the orchestrator. Never use `AskUserQuestion` or end a turn with a
  question to the user, who usually isn't watching this session. Exception: if the user is already talking to you here,
  ask here in chat instead. Give the orchestrator:
  - first line: the issue number and the question
  - what the user needs to decide without opening this session, with the options and your recommendation
  - for a visual question, the path of a close-up screenshot
  - for a choice that sets numbers, the values that each option gives
  - whether you are blocked, or going ahead with your recommendation, which you may do only if it is cheap to reverse
- **While you wait:** do work that doesn't depend on the answer, or end your turn. The answer arrives as a message.
- **Feedback from the user in this session:** follow it, within the file rules above. Send the orchestrator the user's
  exact words and the new commit, even after your report. Also send decisions about other issues, and any issue you
  create or edit.
- **Test runs:** run single test files while you work. Start each full run in a background Bash call with this script,
  because several at once cause false timeouts:
  ```bash
  node "<skill folder>/scripts/with-test-lock.js" --wait 15 -- <full test command>
  ```
  Pass several commands as `sh -c '<commands>'`. Exit code 75 means that the tests didn't run because another session
  held the lock: tell the orchestrator and wait for its answer.
- **Checks:** run the project's checks on your own branch only. Don't test it merged with the default branch, even if the
  project's instructions ask for that, because the orchestrator does so before each merge.
- **Subagents:** put your worktree's path in each prompt, and no other worktree's. Don't give them a worktree of their
  own, because their commits and cost would not count toward this issue.

When everything is done and committed, send the orchestrator your full report with `SendMessage`, because the user may
not read this session:

- what changed, the results of the checks, and your final commit's hash
- tests you removed or weakened, and problems you didn't fix
- choices you made alone, and whether anything is open with the user
- unrelated problems
- any server you left running, with its port
- anything in the brief or these rules that was wrong, missing or unclear

After the report, commit nothing more unless the orchestrator or the user asks.
