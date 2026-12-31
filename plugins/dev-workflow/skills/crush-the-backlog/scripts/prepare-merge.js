#!/usr/bin/env node

// Usage: prepare-merge.js --branch <branch>
//
// Checks that the user approved the merge that run-state.js recorded for the branch, and that the test merge still
// matches the branches it was made from. Then prints how to do the real merge, depending on whether costs are tracked.
// Changes nothing: the caller runs the merge itself, so that the user's hooks and permission rules for `git merge`
// still see it.
//
// On failure: reason on stderr, nothing on stdout, exit 1.

import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { getCostTracking, listWorktrees, resolveCommit } from '../../../lib/git-operations.js';
import { findAgent, findMergeProblem, readState } from '../../../lib/run-state.js';

function parseBranch() {
  const { values } = parseArgs({ options: { branch: { type: 'string' } } });
  if (!values.branch) throw new Error('Missing --branch');
  return values.branch;
}

function hasSameFiles(commit, other) {
  const { status, stderr } = spawnSync('git', ['diff', '--quiet', commit, other], { encoding: 'utf8' });
  if (status > 1 || status === null) throw new Error(`git diff failed: ${stderr?.trim()}`);
  return status === 0;
}

function prepareMerge(branch) {
  const trackCosts = getCostTracking();
  if (trackCosts === null) throw new Error('Cost tracking is unset. Ask the user, then save it with cost-tracking.js.');

  const state = readState();
  if (!state) throw new Error('No saved run. Record the test and the approval with run-state.js.');
  const agent = findAgent(state, branch);
  if (!agent) throw new Error(`No agent is recorded for ${branch}`);
  const problem = findMergeProblem(agent);
  if (problem) throw new Error(problem);

  const { base } = state;
  const tested = agent.test.commit;
  const testedBase = resolveCommit(`${tested}^1`);
  const baseHead = resolveCommit(`refs/heads/${base}`);
  if (!baseHead) throw new Error(`No such branch: ${base}`);
  // With costs, each real merge is a new commit, so after the first of several branches tested together the base
  // has the tested files but not the tested commit. A fast-forward needs the commit itself.
  const baseMatches = trackCosts ? hasSameFiles(baseHead, testedBase) : baseHead === testedBase;
  if (!baseMatches) throw new Error(`${base} changed since the test. Test the merge again.`);

  const worktrees = listWorktrees();
  const checkout = worktrees.find(worktree => worktree.branch === base);
  return [
    `Cost tracking: ${trackCosts ? 'on' : 'off'}`,
    `Test merge: ${tested}`,
    `Checkout: ${(checkout ?? worktrees[0]).path}`,
    ...(checkout ? [] : [`First run there: git switch ${base}`]),
    trackCosts
      ? `Next: follow "Merge with Costs" for ${branch}`
      : `Next: git merge --ff-only ${tested}`
  ].join('\n');
}

try {
  console.log(prepareMerge(parseBranch()));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
