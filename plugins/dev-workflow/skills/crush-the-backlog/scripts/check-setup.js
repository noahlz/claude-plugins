#!/usr/bin/env node

// Usage: check-setup.js [--base <default branch>]
//
// Prints what the orchestrator has to know before a run: the default branch and whether it is checked out here,
// uncommitted changes where merges will run, whether git ignores the worktree folder, and leftover worktrees and merged
// branches. Changes nothing. Without --base, it asks GitHub for the default branch.
//
// On failure: reason on stderr, nothing on stdout, exit 1.

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { countUnmergedCommits, execGit, getRepoRoot, listWorktrees, resolveCommit } from '../../../lib/git-operations.js';

const WORKTREE_FOLDER = '.claude/worktrees';

function git(args, cwd) {
  const { exitCode, stdout, stderr } = execGit(args, { cwd });
  if (exitCode !== 0) throw new Error(`git ${args[0]} failed: ${stderr.trim()}`);
  return stdout;
}

const splitLines = output => output.split('\n').filter(Boolean);

function findDefaultBranch() {
  const args = ['repo', 'view', '--json', 'defaultBranchRef', '--jq', '.defaultBranchRef.name'];
  const { status, stdout, stderr, error } = spawnSync('gh', args, { encoding: 'utf8' });
  const name = stdout?.trim();
  if (status !== 0 || !name) {
    const reason = error?.message ?? stderr.trim();
    throw new Error(`Could not get the default branch from GitHub. Pass it with --base.\n${reason}`.trim());
  }
  return name;
}

function isIgnored(file, cwd) {
  const { exitCode, stderr } = execGit(['check-ignore', '--quiet', file], { cwd });
  if (exitCode > 1) throw new Error(`git check-ignore failed: ${stderr.trim()}`);
  return exitCode === 0;
}

/** @param {Set<string>} mainline - The commits made or fast-forwarded directly on the base */
function describeBranch(base, branch, mainline) {
  const unmerged = countUnmergedCommits(base, branch);
  if (unmerged > 0) return `${unmerged} unmerged commit${unmerged === 1 ? '' : 's'}`;
  return mainline.has(resolveCommit(`refs/heads/${branch}`))
    ? 'no commits of its own, or fast-forwarded: possibly in use'
    : 'merged';
}

/** Uncommitted and ignored files, which are lost when the worktree is removed. */
function listLooseFiles(worktree) {
  const entries = splitLines(git(['status', '--porcelain', '--ignored'], worktree));
  const ignored = entries.filter(entry => entry.startsWith('!! ')).map(entry => entry.slice(3));
  const uncommitted = entries.filter(entry => !entry.startsWith('!! ')).map(entry => entry.slice(3));
  return [
    ...(uncommitted.length > 0 ? [`    Uncommitted: ${uncommitted.join(', ')}`] : []),
    ...(ignored.length > 0 ? [`    Ignored: ${ignored.join(', ')}`] : [])
  ];
}

function listLeftovers(base, worktrees) {
  const mainline = new Set(splitLines(git(['rev-list', '--first-parent', `refs/heads/${base}`])));
  const here = getRepoRoot();
  const leftovers = worktrees.slice(1).filter(({ path: folder, branch }) => folder !== here && branch !== base);

  const inWorktrees = leftovers.flatMap(({ path: folder, branch, exists }) => [
    `  ${branch ?? 'Detached HEAD'} in ${folder}${branch ? ` – ${describeBranch(base, branch, mainline)}` : ''}`,
    ...(exists ? listLooseFiles(folder) : ['    The folder is missing'])
  ]);

  const checkedOut = new Set([base, ...worktrees.map(({ branch }) => branch)]);
  const merged = splitLines(git(['for-each-ref', '--format=%(refname:lstrip=2)', `--merged=refs/heads/${base}`, 'refs/heads']));
  const withoutWorktree = merged
    .filter(branch => !checkedOut.has(branch))
    .map(branch => `  ${branch}, without a worktree – ${describeBranch(base, branch, mainline)}`);

  return [...inWorktrees, ...withoutWorktree];
}

function checkSetup({ base: givenBase }) {
  const worktrees = listWorktrees();
  if (worktrees.length === 0) throw new Error('Not in a git repository');
  const base = givenBase ?? findDefaultBranch();
  if (!resolveCommit(`refs/heads/${base}`)) throw new Error(`No local branch ${base}`);

  const current = git(['branch', '--show-current']).trim() || 'a detached HEAD';
  const main = worktrees[0].path;
  // Merges run where the default branch is checked out, or else in the main checkout after switching it
  const mergeCheckout = worktrees.find(({ branch }) => branch === base)?.path ?? main;
  const changes = splitLines(git(['status', '--short', '--untracked-files=no'], mergeCheckout));
  const leftovers = listLeftovers(base, worktrees);

  return [
    `Default branch: ${base}`,
    `Checked out here: ${current}${current === base ? '' : ', not the default branch'}`,
    `Uncommitted changes to tracked files in ${mergeCheckout}: ${changes.length === 0 ? 'none' : ''}`.trimEnd(),
    ...changes.map(change => `  ${change}`),
    `${WORKTREE_FOLDER}/ ignored by git: ${isIgnored(path.posix.join(WORKTREE_FOLDER, 'issue-1'), main) ? 'yes' : 'no'}`,
    `Leftover worktrees and merged branches:${leftovers.length === 0 ? ' none' : ''}`,
    ...leftovers
  ].join('\n');
}

try {
  const { values } = parseArgs({ options: { base: { type: 'string' } } });
  console.log(checkSetup(values));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
