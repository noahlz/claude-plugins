## Merge a Branch

When an agent finishes, review its diff, including the choices it made alone. Run `run-state.js check-files`, and ask
the agent about files it changed without owning them, except for outdated test values listed in its report. Where it says
that the branch owns only part of a file, check that the diff stays within that part. Show visible
changes in the browser, or give the user the port. If its report names a drawback that the user hasn't accepted, e.g. a
slower or worse result, ask the user what is acceptable before you test. If the report doesn't confirm its final commit
and that nothing is open with the user, ask the agent. Then test the merge in a throwaway worktree, so that the main
checkout stays clean while the user decides:

1. Create the test merge. Never build one with your own git commands:
   ```bash
   node "<skill folder>/scripts/test-merge.js" create <branch>
   ```
   It prints the worktree and the test merge's commit. To test again, run it again: it replaces the earlier worktree.
   Without cost tracking, this commit becomes the real merge, so add any trailers that your git instructions require,
   each with `--trailer '<name>: <value>'`.

   If it reports conflicts, resolve them in the worktree it names, stage the files with `git -C <worktree> add <files>`,
   and run `test-merge.js continue <branch>`.
2. If an earlier test merge of this branch passed, see whether you can [carry over its result](#carry-over-a-passed-result).
   Otherwise run the project's checks in a background Bash call, because they can outlast a foreground call:
   ```bash
   node "<skill folder>/scripts/test-merge.js" check <branch> --setup '<install command>' --check '<command>' --check '<command>'
   ```
   Pass each check separately, without log redirects or `with-test-lock.js`, because the script handles both. Leave out
   `--setup` if the checks need no packages. If a check needs a server, start it, wait until it answers and stop it
   within that one `--check`. See [If the Checks Don't Pass](#if-the-checks-dont-pass).

   If the branch shares a screen with one merged earlier, check that screen too, because a clean merge can still break it.
   Save the result:
   ```bash
   node "<skill folder>/scripts/run-state.js" tested <branch> --test-merge <test merge> --checks <passed|failed> --note '<results>'
   ```
   If something fails, send the problem to the agent and test again from 1 after its fix.
3. Ask for approval of the merge as its own numbered item. Give the check results, including any carried over,
   each conflict resolution and the choices the agent made alone.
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
6. Run `test-merge.js remove <branch>`.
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

## Carry Over a Passed Result

After a small change such as a docs-only commit, the new test merge may not need the checks again. Always create it,
because `prepare-merge.js` needs one with the branch's latest commit. Take the earlier test merge from
`run-state.js show` before you save a new result, and compare the two:

```bash
git diff --no-renames --name-only <old test merge> <new test merge>
```

- **No check reads any listed file, or none is listed:** don't run the checks. Save the result:
  ```bash
  node "<skill folder>/scripts/run-state.js" tested <branch> --test-merge <new test merge> --checks passed --note 'carried over from <old test merge>, only <files> differ'
  ```
- **Anything else, or you aren't sure:** run the checks. The list also shows what the default branch brought in. A
  Markdown linter, a docs build or a test can read docs, so look at the check commands and search the tests for the
  file's name and folder.

Never carry over a failed result, even if the user accepted it.

## If the Checks Don't Pass

- **Exit code 75:** it gave up waiting for the test lock and the checks didn't run. Ask the user whether to keep waiting
  (`--wait <minutes>`) or run them without the lock.
- **Only timeouts failed:** run the checks again with longer time limits, and don't commit the new limits.

## Update a Branch

If a branch needs the default branch merged into it, ask the user first. Then have the agent run
`git merge --no-ff --no-commit <default branch>`, resolve conflicts, run the checks and commit. A repo-wide issue needs
this once the other branches are merged: afterwards, have its agent do the files it skipped, then
[merge it](#merge-a-branch).

## Test Several Branches Together

If two or more branches are waiting, offer to run the checks once for all of them. Tell the user the drawback: only the
final result is tested, so a merge commit in between could be broken. If the user agrees, follow
[Merge a Branch](#merge-a-branch) with these changes:

- Pass all branches to one `test-merge.js create <branch> <branch> ...`, in merge order. It prints a test merge for each.
  For `continue`, `check` and `remove`, pass only the first branch.
- The checks run on the final result. Save it with `run-state.js tested` for each branch. If they fail, find the branch
  that causes it and test again without it. To [carry over a result](#carry-over-a-passed-result), compare the last test
  merge of each run, because the checks ran only on that one.
- Ask for one approval per branch. If the user leaves out or reorders a branch, test again, because that result is
  untested.
- Do the real merges in the same order, each with its own test merge. Remove the throwaway worktree after the last one.
