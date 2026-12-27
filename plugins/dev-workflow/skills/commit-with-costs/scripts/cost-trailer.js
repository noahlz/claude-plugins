#!/usr/bin/env node

// Prints this session's cost as one `Claude-Cost-Metrics: {...}` line for `git commit --trailer`.
// On failure: reason on stderr, nothing on stdout, exit 1, so `COST=$(...) && git commit` stops.

import { pathToFileURL } from 'url';
import { validateCostMetrics } from '../../../lib/ccusage-operations.js';
import { formatCostTrailer } from '../../../lib/commit-operations.js';
import { computeCosts } from '../../../lib/cost-computation.js';
import { getLastCostCommitDate } from '../../../lib/git-operations.js';
import { resolveProjectRoot, resolveSessionId, skillConfigPath } from '../../../lib/skill-config.js';

/**
 * Build the cost trailer for the project's session, counting from its last cost-trailered commit.
 * @param {object} options - { cwd, env, deps }
 * @returns {Promise<string>}
 * @throws {Error} when costs can't be computed or the session has no usage to record
 */
export async function createCostTrailer({ cwd = process.cwd(), env = process.env, deps = {} } = {}) {
  const ops = { getLastCostCommitDate, computeCosts, ...deps };

  const sessionId = resolveSessionId(
    skillConfigPath('commit-with-costs', { cwd, env }),
    resolveProjectRoot({ cwd, env })
  );

  const anchor = ops.getLastCostCommitDate(sessionId, { cwd });
  // computeCosts also drops models with zero usage
  const { success, error, method, since, costs } = await ops.computeCosts(sessionId, anchor);

  if (!success) throw new Error(`Failed to compute costs for session ${sessionId}: ${error}`);
  if (!validateCostMetrics(costs)) {
    throw new Error(`No valid usage found for session ${sessionId}${since ? ` since ${since}` : ''}`);
  }

  return formatCostTrailer({ method, costs, since, sessionId });
}

/* node:coverage disable */
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  // ccusage logs "Loaded pricing for N models" to stdout, which would end up in the trailer.
  // It reads LOG_LEVEL when first imported, and computeCosts imports it lazily.
  process.env.LOG_LEVEL = '0';
  try {
    console.log(await createCostTrailer());
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
/* node:coverage enable */
