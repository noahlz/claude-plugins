// Cost of a whole repository since its last cost commit.
//
// Claude Code files a transcript under the directory a session runs in, and moves it when the session
// enters or leaves a worktree. Tracking each directory separately therefore loses or repeats usage.
// Instead a repository has one session ID (its main checkout's), one pool of usage (the main checkout
// plus every worktree) and one starting point (the latest cost commit on any ref).

import path from 'path';
import {
  filterZeroUsageCosts,
  listClaudeWorktreeSessions,
  loadBlockData,
  pwdToSessionId,
  validateCostMetrics
} from './ccusage-operations.js';
import { computeCosts } from './cost-computation.js';
import { getLastCostCommitDate, getRepoRoot, isLinkedWorktree, listWorktreePaths } from './git-operations.js';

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
  // In a submodule, git lists the main worktree as its git directory, so prefer the toplevel there
  const main = isLinkedWorktree({ cwd }) ? worktrees[0] : getRepoRoot({ cwd }) ?? path.resolve(cwd);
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
 * Compute what the repository cost since its last cost commit.
 * @param {object} options - { cwd, cumulative, deps }; cumulative ignores the last cost commit
 * @returns {Promise<{ sessionId: string, method: 'inc'|'cum', since: string|null, costs: Array }>}
 * @throws {Error} when costs can't be computed or there is no usage to report
 */
export async function computeRepoCosts({ cwd = process.cwd(), cumulative = false, deps = {} } = {}) {
  const ops = { getLastCostCommitDate, loadBlockData, ...deps };
  const { sessionId, sessionIds } = resolveRepoSessions({ cwd });

  const since = cumulative ? null : ops.getLastCostCommitDate(sessionId, { cwd });
  const { filtered: costs } = filterZeroUsageCosts(await computeCosts(sessionIds, since, ops.loadBlockData));

  if (!validateCostMetrics(costs)) {
    throw new Error(`No valid usage found for ${sessionId}${since ? ` since ${since}` : ''}`);
  }
  return { sessionId, method: since ? 'inc' : 'cum', since, costs };
}

/**
 * Format the cost trailer line, without a trailing newline.
 * `since` is omitted when absent, as it does not apply in cumulative mode.
 * @returns {string}
 */
export function formatCostTrailer({ method, costs, since, sessionId }) {
  return `Claude-Cost-Metrics: ${JSON.stringify({ method, cost: costs, ...(since ? { since } : {}), sessionId })}`;
}
