#!/usr/bin/env node

// Usage: prepare-merge.js --base <default branch> --branch <branch> --test-merge <commit>
//
// Checks that a test merge still matches the branches it was made from, then prints how to do the real merge,
// depending on whether costs are tracked. Changes nothing: the caller runs the merge itself, so that the user's
// hooks and permission rules for `git merge` still see it.
//
// On failure: reason on stderr, nothing on stdout, exit 1.

import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { getCostTracking, listWorktrees } from '../../../lib/git-operations.js';

function parseOptions() {
  const { values } = parseArgs({
    options: {
      base: { type: 'string' },
      branch: { type: 'string' },
      'test-merge': { type: 'string' }
    }
  });
  for (const required of ['base', 'branch', 'test-merge']) {
    if (!values[required]) throw new Error(`Missing --${required}`);
  }
  return values;
}

function resolveCommit(revision, problem) {
  const { status, stdout } = spawnSync('git', ['rev-parse', '--verify', '--quiet', `${revision}^{commit}`], {
    encoding: 'utf8'
  });
  if (status !== 0) throw new Error(problem);
  return stdout.trim();
}

function hasSameFiles(commit, other) {
  const { status, stderr } = spawnSync('git', ['diff', '--quiet', commit, other], { encoding: 'utf8' });
  if (status > 1 || status === null) throw new Error(`git diff failed: ${stderr?.trim()}`);
  return status === 0;
}

function prepareMerge({ base, branch, 'test-merge': testMerge }) {
  const trackCosts = getCostTracking();
  if (trackCosts === null) throw new Error('Cost tracking is unset. Ask the user, then save it with cost-tracking.js.');

  const tested = resolveCommit(testMerge, `No such commit: ${testMerge}`);
  const testedBranch = resolveCommit(`${tested}^2`, `${testMerge} is not a merge commit`);
  const testedBase = resolveCommit(`${tested}^1`, `${testMerge} has no parent`);
  const branchHead = resolveCommit(`refs/heads/${branch}`, `No such branch: ${branch}`);
  const baseHead = resolveCommit(`refs/heads/${base}`, `No such branch: ${base}`);

  if (branchHead !== testedBranch) throw new Error(`${branch} changed since the test. Test the merge again.`);
  // With costs, each real merge is a new commit, so after the first of several branches tested together the base
  // has the tested files but not the tested commit. A fast-forward needs the commit itself.
  const baseMatches = trackCosts ? hasSameFiles(baseHead, testedBase) : baseHead === testedBase;
  if (!baseMatches) throw new Error(`${base} changed since the test. Test the merge again.`);

  const worktrees = listWorktrees();
  const checkout = worktrees.find(worktree => worktree.branch === base);
  return [
    `Cost tracking: ${trackCosts ? 'on' : 'off'}`,
    `Checkout: ${(checkout ?? worktrees[0]).path}`,
    ...(checkout ? [] : [`First run there: git switch ${base}`]),
    trackCosts
      ? `Next: follow "Merge with Costs" for ${branch}`
      : `Next: git merge --ff-only ${tested}`
  ].join('\n');
}

try {
  console.log(prepareMerge(parseOptions()));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
