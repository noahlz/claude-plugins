## Merge a Branch

When an agent finishes, review its diff, including the choices it made alone. Show visible changes in the browser, or
give the user the port. If its report names a drawback that the user hasn't accepted, e.g. a slower or worse result, ask
the user what is acceptable before you test. If the report doesn't confirm its final commit and that nothing is open
with the user, ask the agent. Then test the merge in a throwaway worktree, so that the main checkout stays clean while
the user decides:

1. Run `git worktree add --detach <temporary folder> <default branch>`, and in it
   `git merge --no-ff -m "Merge <branch> (<issues, e.g. #12, #15>)" <branch>`. Resolve any conflicts and run
   `git commit --no-edit --cleanup=strip`. Without cost tracking, this commit becomes the real merge, so add any
   trailers that your git instructions require.
2. Note the output of `git rev-parse HEAD` as the test merge. Install dependencies if the checks need them, then
   [run the checks](#run-the-checks). If the branch shares a screen with one merged earlier, check that screen too,
   because a clean merge can still break it. Save the result:
   ```bash
   node "<skill folder>/scripts/run-state.js" tested <branch> --test-merge <test merge> --checks <passed|failed> --note '<results>'
   ```
   If something fails, send the problem to the agent and test again after its fix. To test again, remove the throwaway
   worktree, with `--force` if needed because it holds only test results, and repeat from 1.
3. Ask for approval of the merge as its own numbered item. Give the check results, each conflict resolution and the
   choices the agent made alone.
4. Once the user has approved this merge, save the approval, then check that it still applies:
   ```bash
   node "<skill folder>/scripts/run-state.js" approve <branch> --test-merge <test merge>
   ```
   ```bash
   node "<skill folder>/scripts/prepare-merge.js" --branch <branch>
   ```
   If it says to test again, do so, save the result and run it again. Ask for approval again only if it says so. If the
   user takes an approval back, run `run-state.js withdraw <branch>`.
5. Do what it prints, in the checkout it names:
   - **Cost tracking off:** run the printed `git merge --ff-only`. It moves the default branch to the tested commit, so
     don't repeat the checks. If git refuses, show the user the error and stop.
   - **Cost tracking on:** follow [Merge with Costs](#merge-with-costs).
6. Remove the throwaway worktree.
7. Start queued issues that no longer wait for a merge, up to the agreed number of agents. Agents whose branch is merged
   or whose issue was left as a comment don't count.

## Merge with Costs

Only when cost tracking is on:

1. Check that the checkout has no uncommitted changes to tracked files, because the merge could fail or overwrite them.
2. Use the `dev-workflow:commit-with-costs` skill with `merge <branch>`. The approval covers its standard message,
   `Merge <branch>` with the issues, so don't ask again. Show any other message in chat first.
   - If there were conflicts, list the files that the resolution changed, including those without conflict markers:
     `git show --remerge-diff --name-only --format= <test merge>`, with the test merge that `prepare-merge.js` printed.
     Then run `git restore --source=<test merge> --staged --worktree -- <those files>`.
   - Before the commit, check that `git diff --cached --quiet <test merge>` succeeds. If it does, don't repeat the
     checks. If not, run `git merge --abort` and show the user the difference.
3. Check that the commit has a `Claude-Cost-Metrics` trailer with the branch's name. If not, tell the user that the
   branch's cost is missing and why, and include it in the final report.

## Run the Checks

Run full test runs through the lock script, so that only one session runs them at a time. Use a background Bash call,
because the wait can be longer than a foreground call allows:

```bash
node "<skill folder>/scripts/with-test-lock.js" --wait 15 -- <command>
```

If the checks are several commands, pass them as `sh -c '<commands>'`.

- **Exit code 75:** it gave up waiting and the tests didn't run. Ask the user whether to keep waiting or run them without
  the lock.
- **Only timeouts failed:** run the checks again through the lock script with longer time limits, and don't commit the
  new limits.

## Update a Branch

If a branch needs the default branch merged into it, ask the user first. Then have the agent run
`git merge --no-ff --no-commit <default branch>`, resolve conflicts, run the checks and commit. A repo-wide issue needs
this once the other branches are merged: afterwards, have its agent do the files it skipped, then
[merge it](#merge-a-branch).

## Test Several Branches Together

If two or more branches are waiting, offer to run the checks once for all of them. Tell the user the drawback: only the
final result is tested, so a merge commit in between could be broken. If the user agrees, follow
[Merge a Branch](#merge-a-branch) with these changes:

- Merge the branches one after the other in the same throwaway worktree, and note a test merge for each.
- Run the checks on the final result, and save it with `run-state.js tested` for each branch. If they fail, find the
  branch that causes it and test again without it.
- Ask for one approval per branch. If the user leaves out or reorders a branch, test again, because that result is
  untested.
- Do the real merges in the same order, each with its own test merge.
