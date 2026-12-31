When an agent finishes, review its diff, including the choices it made alone. Show visible changes in the browser, or
give the user the port. Then ask the agent to confirm its final commit, that nothing is open with the user, and that it
will commit nothing more unless asked. Once it has, test the merge in a throwaway worktree, so that the main checkout
stays clean while the user decides:

1. Run `git worktree add --detach <temporary folder> <default branch>`, and in it
   `git merge --no-ff --no-edit <branch>`. Announce it first, e.g. "I'm test-merging #12 in a throwaway worktree. This
   doesn't change `main`. You may be asked to approve it." Resolve any conflicts and commit.
2. Record the output of `git rev-parse HEAD` as the test merge. Install dependencies if the checks need them, then
   [run the checks](#run-the-checks). If the branch shares a screen with one merged earlier, check that screen too,
   because a clean merge can still break it. If something fails, send the problem to the agent and test again after its
   fix. To test again, remove the throwaway worktree, with `--force` if needed because it holds only test results, and
   repeat from 1.
3. Ask for approval of the merge by branch name, as its own numbered item. Give the check results, each conflict
   resolution and the choices the agent made alone.
4. Once approved, check that nothing changed since the test: `git diff --quiet <default branch> '<test merge>^1'`
   succeeds, and `git rev-parse <branch>` and `git rev-parse '<test merge>^2'` print the same commit. If not, test
   again. Ask for approval again only if the agent's branch or a conflict resolution changed.
5. Check that the checkout with the default branch has no uncommitted changes to tracked files, because the merge could
   fail or overwrite them. Then use the `dev-workflow:commit-with-costs` skill with `merge <branch>`. The approval
   covers its standard message, `Merge <branch>` with the issues, so don't ask again. Show any other message in chat
   first.
   - If there were conflicts, list the files that the resolution changed, including those without conflict markers:
     `git show --remerge-diff --name-only --format= <test merge>`. Then run
     `git restore --source=<test merge> --staged --worktree -- <those files>`.
   - Before the commit, check that `git diff --cached --quiet <test merge>` succeeds. If it does, don't repeat the
     checks. If not, run `git merge --abort` and show the user the difference.
6. Check that the commit has a `Claude-Cost-Metrics` trailer with the branch's name. If not, tell the user that the
   branch's cost is missing and why, and include it in the final report. Remove the throwaway worktree.
7. Start queued issues that no longer wait for a merge, up to the agreed number of agents. Agents whose branch is merged
   or whose issue was left as a comment don't count.

## Run the Checks

Run full test runs through the lock script, so that only one session runs them at a time. Use a background Bash call,
because the wait can be longer than a foreground call allows:

```bash
node "<skill folder>/scripts/with-test-lock.js" --wait 15 -- <command>
```

If the checks are several commands, pass them as `sh -c '<commands>'`.

- **Exit code 75:** it gave up waiting and the tests didn't run. Ask the user whether to keep waiting or run them without
  the lock.
- **Only timeouts failed:** run the checks again with longer time limits, and don't commit the new limits.

## Update a Branch

If a branch needs the default branch merged into it, ask the user first. Then have the agent run
`git merge --no-ff --no-commit <default branch>`, resolve conflicts, run the checks and commit. A repo-wide issue needs
this once the other branches are merged: afterwards, have its agent do the files it skipped, then merge it as above.

## Test Several Branches Together

If two or more branches are waiting, offer to run the checks once for all of them. Tell the user the drawback: only the
final result is tested, so a merge commit in between could be broken. If the user agrees, follow the steps above with
these changes:

- Merge the branches one after the other in the same throwaway worktree, and record a test merge for each.
- Run the checks on the final result. If they fail, find the branch that causes it and test again without it.
- Ask for one approval per branch. If the user leaves out or reorders a branch, test again, because that result is
  untested.
- Do the real merges in the same order, and compare each one with its own test merge.
