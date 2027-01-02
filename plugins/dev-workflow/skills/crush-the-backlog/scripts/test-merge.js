#!/usr/bin/env node

// Usage: test-merge.js <command> (see COMMANDS)
//
// Merges branches into the default branch in a throwaway worktree with a detached HEAD, so that the result can be
// tested. Moves no branch and changes no checkout.
//
// Each checkout that runs this has its own test merges, so sessions in different worktrees can't replace each other's.
// A test merge is named after its first branch. Its folder is in the system's temporary folder, because
// inside the repository, tools could find the main checkout's packages and settings:
//   worktree/   the throwaway worktree
//   merge.json  what is being merged
//   logs/       one log per check
//   passed.json the last commit on which all checks passed, and their commands. `create` keeps it.
//
// `check` doesn't run the checks if the same commands passed before and since then only files changed that no check
// reads, as saved by unchecked-files.js. To run them anyway, use `remove` and `create` first.
//
// `create` uses the base branch and issue numbers that run-state.js saved.
//
// On failure: reason on stderr, exit 1. `check` also exits with 1 if a check failed, and with 75 if it gave up waiting
// for the test lock and ran no checks.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { execGit, getRepoRoot, getUncheckedFiles, listWorktrees, resolveCommit } from '../../../lib/git-operations.js';
import { findAgent, readState } from '../../../lib/run-state.js';

const LOCK_SCRIPT = fileURLToPath(new URL('./with-test-lock.js', import.meta.url));
const LOG_TAIL_LINES = 20;

// Runs every check even if one fails. Always exits with 0, so that other codes come from the lock script.
const RUN_CHECKS = `
logs=$1; shift; number=0
for check; do
  number=$((number + 1))
  sh -c "$check" > "$logs/$number.log" 2>&1 < /dev/null
  echo $? > "$logs/$number.exit"
done
exit 0`;

const text = { type: 'string' };
const list = { type: 'string', multiple: true };

const COMMANDS = {
  create: { usage: '<branch> ... [--base <default branch>] [--trailer <trailer> ...]', options: { base: text, trailer: list }, run: create },
  continue: { usage: '<first branch>', run: continueMerge },
  check: {
    usage: '<first branch> [--setup <command>] --check <command> [--check <command> ...] [--wait <minutes>]',
    options: { setup: text, check: list, wait: { type: 'string', default: '15' } },
    run: check
  },
  remove: { usage: '<first branch>', run: remove }
};

function git(cwd, ...args) {
  const { exitCode, stdout, stderr } = execGit(args, { cwd });
  if (exitCode !== 0) throw new Error(`git ${args[0]} failed: ${(stderr || stdout).trim()}`);
  return stdout.trim();
}

function locate(branch) {
  const checkout = getRepoRoot();
  if (!checkout) throw new Error('Not in a git repository');
  const hash = createHash('sha256').update(checkout).digest('hex').slice(0, 8);
  const folder = path.join(
    realpathSync(tmpdir()), 'crush-the-backlog', `${path.basename(checkout)}-${hash}`, branch.replaceAll('/', '-')
  );
  return {
    folder,
    worktree: path.join(folder, 'worktree'),
    mergeFile: path.join(folder, 'merge.json'),
    logs: path.join(folder, 'logs'),
    passedFile: path.join(folder, 'passed.json')
  };
}

function open(branch) {
  const location = locate(branch);
  try {
    return { ...location, ...JSON.parse(readFileSync(location.mergeFile, 'utf8')) };
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`No test merge for ${branch}. Run create first.`);
    throw error;
  }
}

function readPassed({ passedFile }) {
  try {
    return JSON.parse(readFileSync(passedFile, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

/** @returns {boolean} Whether there was anything to delete */
function discard({ folder, worktree }) {
  const exists = listWorktrees().some(({ path: known }) => known === worktree);
  if (exists) git(process.cwd(), 'worktree', 'remove', '--force', worktree);
  rmSync(folder, { recursive: true, force: true });
  return exists;
}

/** The finished test merges, in the order of the branches. */
function listMerges({ worktree, baseCommit }) {
  return git(worktree, 'rev-list', '--first-parent', '--reverse', `${baseCommit}..HEAD`).split('\n').filter(Boolean);
}

function isMerging(worktree) {
  return resolveCommit('MERGE_HEAD', { cwd: worktree }) !== null;
}

function mergeMessage(branch, trailers) {
  const state = readState();
  const issues = (state && findAgent(state, branch)?.issues) ?? [];
  const subject = `Merge ${branch}${issues.length > 0 ? ` (${issues.map(issue => `#${issue}`).join(', ')})` : ''}`;
  return [subject, ...(trailers.length > 0 ? [trailers.join('\n')] : [])].join('\n\n');
}

function mergeRest(merge) {
  const { worktree, branches, trailers } = merge;
  for (const branch of branches.slice(listMerges(merge).length)) {
    const before = resolveCommit('HEAD', { cwd: worktree });
    const result = execGit(
      ['merge', '--no-ff', '-m', mergeMessage(branch, trailers), `refs/heads/${branch}`], { cwd: worktree }
    );
    if (isMerging(worktree)) {
      throw new Error([
        `Merging ${branch} needs your work in ${worktree}`,
        git(worktree, 'diff', '--name-only', '--diff-filter=U') || result.stderr.trim(),
        `Resolve it, stage the files with git add, then run: test-merge.js continue ${branches[0]}`
      ].join('\n'));
    }
    if (result.exitCode !== 0) throw new Error(`Could not merge ${branch}: ${(result.stderr || result.stdout).trim()}`);
    if (resolveCommit('HEAD', { cwd: worktree }) === before) throw new Error(`${branch} has nothing to merge`);
  }
  return describe(merge);
}

function describe(merge) {
  const { worktree, base, baseCommit, branches } = merge;
  return [
    `Worktree: ${worktree}`,
    `Base: ${base} ${baseCommit}`,
    ...listMerges(merge).map((commit, index) => `Test merge of ${branches[index]}: ${commit}`)
  ].join('\n');
}

function create(branches, { base = readState()?.base, trailer: trailers = [] }) {
  if (!base) throw new Error('No saved run. Pass --base <default branch>.');
  const baseCommit = resolveCommit(`refs/heads/${base}`);
  for (const branch of [base, ...branches]) {
    if (!resolveCommit(`refs/heads/${branch}`)) throw new Error(`No such branch: ${branch}`);
  }

  const location = locate(branches[0]);
  const passed = readPassed(location);
  discard(location);
  mkdirSync(location.folder, { recursive: true });
  if (passed) writeFileSync(location.passedFile, JSON.stringify(passed));
  git(process.cwd(), 'worktree', 'add', '--detach', location.worktree, baseCommit);
  const merge = { base, baseCommit, branches, trailers };
  writeFileSync(location.mergeFile, JSON.stringify(merge));
  return mergeRest({ ...location, ...merge });
}

function continueMerge([branch]) {
  const merge = open(branch);
  const { worktree } = merge;
  if (git(worktree, 'rev-parse', '--abbrev-ref', 'HEAD') !== 'HEAD') {
    throw new Error(`${worktree} has a branch checked out. Run create again.`);
  }
  // Also lists unresolved files
  const unstaged = git(worktree, 'diff', '--name-only');
  if (unstaged) throw new Error(`Not staged in ${worktree}:\n${unstaged}`);
  // The resolution may already be committed
  if (isMerging(worktree)) git(worktree, 'commit', '--no-edit', '--cleanup=strip');
  return mergeRest(merge);
}

function runSetup(command, worktree, log) {
  const output = openSync(log, 'w');
  try {
    return spawnSync('sh', ['-c', command], { cwd: worktree, stdio: ['ignore', output, output] }).status;
  } finally {
    closeSync(output);
  }
}

function describeResult(command, exitCode, log) {
  if (exitCode === 0) return `passed: ${command}`;
  const tail = readFileSync(log, 'utf8').trimEnd().split('\n').slice(-LOG_TAIL_LINES);
  return [`FAILED (exit code ${exitCode}): ${command}`, `Log: ${log}`, ...tail.map(line => `  ${line}`)].join('\n');
}

/**
 * Why the checks don't need to run on `commit`.
 *
 * Compares with the commit that the checks ran on, never with one that was itself skipped, so that changes add up.
 *
 * @returns {string|null} null when they have to run
 */
function findCarriedResult(merge, commit, commands) {
  const passed = readPassed(merge);
  if (!passed || JSON.stringify(passed.commands) !== JSON.stringify(commands)) return null;
  // Git may have deleted it, because no branch holds a test merge
  if (!resolveCommit(passed.commit)) return null;

  // Without rename detection, code that was renamed to an unchecked file still counts as deleted
  const listChanges = (...pathspecs) =>
    git(merge.worktree, 'diff', '--no-renames', '--name-only', passed.commit, commit, '--', '.', ...pathspecs);
  const unchecked = (getUncheckedFiles() ?? []).map(glob => `:(exclude,glob)${glob}`);
  if (listChanges(...unchecked)) return null;
  const changes = listChanges();
  return [
    `Checks passed, carried over from ${passed.commit}. They did not run again.`,
    changes ? `Changed since then, but read by no check:\n${changes}` : 'No file changed since then.'
  ].join('\n');
}

function check([branch], { setup, check: checks = [], wait }) {
  if (checks.length === 0) throw new Error('Missing --check');
  const merge = open(branch);
  const { worktree, branches, logs } = merge;
  if (isMerging(worktree) || listMerges(merge).length !== branches.length) {
    throw new Error(`The merge in ${worktree} is not finished`);
  }
  const commit = listMerges(merge).at(-1);
  const commands = { setup: setup ?? null, checks };
  const carried = findCarriedResult(merge, commit, commands);
  if (carried) return [describe(merge), carried].join('\n');

  rmSync(logs, { recursive: true, force: true });
  mkdirSync(logs);

  if (setup) {
    const log = path.join(logs, 'setup.log');
    const exitCode = runSetup(setup, worktree, log);
    if (exitCode !== 0) {
      process.exitCode = 1;
      return [describe(merge), describeResult(setup, exitCode, log), 'The checks did not run'].join('\n');
    }
  }

  const { status } = spawnSync(
    process.execPath,
    [LOCK_SCRIPT, '--wait', wait, '--', 'sh', '-c', RUN_CHECKS, 'sh', logs, ...checks],
    { cwd: worktree, stdio: ['ignore', 'inherit', 'inherit'] }
  );
  if (status !== 0) {
    process.exitCode = status ?? 1;
    return 'The checks did not run';
  }

  const results = checks.map((command, index) => {
    const file = path.join(logs, String(index + 1));
    return { command, exitCode: Number(readFileSync(`${file}.exit`, 'utf8')), log: `${file}.log` };
  });
  if (results.some(({ exitCode }) => exitCode !== 0)) process.exitCode = 1;
  else writeFileSync(merge.passedFile, JSON.stringify({ commit, commands }));
  const changed = git(worktree, 'status', '--short');
  return [
    describe(merge),
    ...results.map(({ command, exitCode, log }) => describeResult(command, exitCode, log)),
    ...(changed ? [`Changed by the setup or checks, not part of the test merge:\n${changed}`] : [])
  ].join('\n');
}

function remove([branch]) {
  if (!discard(locate(branch))) throw new Error(`No test merge for ${branch}`);
  return `Removed the test merge of ${branch}`;
}

function runCommand([name, ...rest]) {
  if (!Object.hasOwn(COMMANDS, name ?? '')) {
    const usages = Object.entries(COMMANDS).map(([command, { usage }]) => `  ${command} ${usage}`);
    throw new Error(['Usage: test-merge.js <command>', ...usages].join('\n'));
  }
  const { usage, options = {}, run } = COMMANDS[name];
  const { values, positionals } = parseArgs({ args: rest, options, allowPositionals: true });
  const tooMany = name !== 'create' && positionals.length > 1;
  if (positionals.length === 0 || tooMany || positionals.some(value => !value.trim())) {
    throw new Error(`Usage: test-merge.js ${name} ${usage}`);
  }
  return run(positionals, values);
}

try {
  console.log(runCommand(process.argv.slice(2)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
