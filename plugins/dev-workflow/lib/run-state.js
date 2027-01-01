// The saved state of a crush-the-backlog run: one JSON file in the main checkout, shared by all worktrees.
//
// It holds only what git doesn't know. Branch heads, worktrees and merged branches are read from git at each use,
// so they can't be out of date.

import { closeSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { countUnmergedCommits, listWorktrees, resolveCommit, showMergeResolution } from './git-operations.js';

const LOCK_WAIT_MS = 5000;
const LOCK_POLL_MS = 25;

function stateFile() {
  const main = listWorktrees()[0]?.path;
  if (!main) throw new Error('Not in a git repository');
  return path.join(main, '.claude', 'worktrees', 'crush-the-backlog-state.json');
}

/** @returns {Object|null} null when no run is saved */
export function readState() {
  const file = stateFile();
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${file} is not valid JSON: ${error.message}`);
  }
}

function acquireLock(lock) {
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      closeSync(openSync(lock, 'wx'));
      return;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (Date.now() >= deadline) {
        throw new Error(`Another command is changing the state. If none is running, delete ${lock}`);
      }
      // Blocks the thread, which keeps this module synchronous like the git helpers
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, LOCK_POLL_MS);
    }
  }
}

/**
 * Replace the state with what `change` returns, or delete it when that is null. Nothing is saved if it throws.
 *
 * Locked, because the orchestrator can run several commands at once, and each would overwrite the others' changes.
 *
 * @param {(state: Object|null) => Object|null} change
 */
export function updateState(change) {
  const file = stateFile();
  const lock = `${file}.lock`;
  mkdirSync(path.dirname(file), { recursive: true });
  acquireLock(lock);
  try {
    const state = change(readState());
    if (state === null) {
      rmSync(file, { force: true });
    } else {
      // Renamed into place, so that an interrupted write can't leave half a file
      writeFileSync(`${file}.tmp`, `${JSON.stringify(state, null, 2)}\n`);
      renameSync(`${file}.tmp`, file);
    }
  } finally {
    rmSync(lock, { force: true });
  }
}

/** @returns {Object|undefined} */
export function findAgent(state, branch) {
  return state.agents.find(agent => agent.branch === branch);
}

/**
 * Whether the agent's work is on the base. A deleted branch counts too, because only merged ones are deleted.
 *
 * A branch without commits also has nothing to merge, but only a tested one can have been merged.
 */
export function isMerged({ branch, test }, base) {
  const head = resolveCommit(`refs/heads/${branch}`);
  if (!head) return true;
  return Boolean(test) && resolveCommit(`${test.commit}^2`) === head && countUnmergedCommits(base, branch) === 0;
}

/**
 * Why the branch's recorded test and approval don't allow its merge.
 *
 * An approval covers the branch's commit and the conflict resolutions the user saw. It stays valid when the merge is
 * tested again only because the default branch moved, unless the checks fail or a resolution differs.
 *
 * @returns {string|null} null when the merge is approved
 */
export function findMergeProblem({ branch, test, approved }) {
  const head = resolveCommit(`refs/heads/${branch}`);
  if (!head) return `No such branch: ${branch}`;
  if (!test) return `${branch} has no recorded test. Test the merge, then record it with run-state.js.`;

  const testedHead = resolveCommit(`${test.commit}^2`);
  if (!testedHead) return `The test merge of ${branch} no longer exists. Test the merge again.`;
  if (testedHead !== head) return `${branch} changed since the test. Test the merge again.`;

  if (!approved) return `The merge of ${branch} is not approved. Ask the user.`;
  if (approved === test.commit) return null;
  if (test.checks === 'failed') return `The checks of ${branch} failed in a test after the approval.`;
  if (resolveCommit(`${approved}^2`) !== head) return `${branch} changed since the user approved it. Ask again.`;
  if (showMergeResolution(approved) !== showMergeResolution(test.commit)) {
    return `The conflict resolution for ${branch} changed since the user approved it. Ask again.`;
  }
  return null;
}
