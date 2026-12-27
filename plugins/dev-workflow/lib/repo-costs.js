// Cost of a whole repository since its last cost commit.
//
// Claude Code files a transcript under the directory a session runs in, and moves it when the session
// enters or leaves a worktree. Tracking each directory separately therefore loses or repeats usage.
// Instead a repository has one session ID (its main checkout's), one pool of usage (the main checkout
// plus every worktree) and one starting point (the latest cost commit on any ref).

import path from 'path';
import { computeCosts } from './cost-computation.js';
import { getLastCostCommitDate, getRepoRoot, listWorktreePaths } from './git-operations.js';
import { loadPrices } from './pricing.js';
import { listClaudeWorktreeSessions, pwdToSessionId, readMessages } from './transcripts.js';

/**
 * Session IDs that hold a repository's usage.
 *
 * Existing worktrees come from git. Removed ones are found by name, which works only for worktrees
 * under `.claude/worktrees/`: any other path could belong to an unrelated repository.
 *
 * @param {object} options - { cwd }
 * @returns {{ sessionId: string, sessionIds: string[] }} sessionId is the main checkout's, even inside
 *   a worktree, and comes first in sessionIds
 */
export function resolveRepoSessions({ cwd = process.cwd() } = {}) {
  const worktrees = listWorktreePaths({ cwd });
  const root = getRepoRoot({ cwd }) ?? path.resolve(cwd);
  // In a submodule, git lists the main worktree as its git directory, so the root is not in the list
  const main = worktrees.includes(root) ? worktrees[0] : root;
  const sessionId = pwdToSessionId(main);

  return {
    sessionId,
    sessionIds: [...new Set([
      sessionId,
      ...worktrees.map(pwdToSessionId),
      ...listClaudeWorktreeSessions(sessionId)
    ])]
  };
}

/**
 * Compute what the repository cost, in total and since its last cost commit.
 * @param {object} options - { cwd, deps }
 * @returns {Promise<{ sessionId: string, since: string|null, incremental: Array|null, cumulative: Array }>}
 *   Rows from computeCosts. `since` and `incremental` are null when there is no cost commit.
 *   `incremental` is empty when there is no usage since then.
 * @throws {Error} when costs can't be computed or there is no usage at all
 */
export async function computeRepoCosts({ cwd = process.cwd(), deps = {} } = {}) {
  const ops = { getLastCostCommitDate, readMessages, loadPrices, ...deps };
  const { sessionId, sessionIds } = resolveRepoSessions({ cwd });

  const since = ops.getLastCostCommitDate(sessionId, { cwd });
  const messages = ops.readMessages(sessionIds);
  if (messages.length > 0) await ops.loadPrices(messages.map(({ model }) => model));

  const cumulative = computeCosts(messages, null);
  if (cumulative.length === 0) throw new Error(`No valid usage found for ${sessionId}`);

  return { sessionId, since, incremental: since ? computeCosts(messages, since) : null, cumulative };
}

/**
 * Format the cost trailer line, without a trailing newline.
 * Covers usage since the last cost commit, or all usage (method `cum`, no `since`) when there is none.
 * @param {object} repoCosts - From computeRepoCosts
 * @returns {string}
 * @throws {Error} when there is no usage since the last cost commit
 */
export function formatCostTrailer({ sessionId, since, incremental, cumulative }) {
  if (!since) return trailerLine({ method: 'cum', cost: cumulative, sessionId });
  if (incremental.length === 0) throw new Error(`No valid usage found for ${sessionId} since ${since}`);
  return trailerLine({ method: 'inc', cost: incremental, since, sessionId });
}

const trailerLine = (trailer) => `Claude-Cost-Metrics: ${JSON.stringify(trailer)}`;
