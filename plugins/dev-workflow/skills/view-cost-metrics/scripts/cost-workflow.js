#!/usr/bin/env node

// Prints the repository's cost as JSON: { status, data, message }.
// Usage: cost-workflow.js [incremental|cumulative]
//   incremental (default): since the last cost commit, i.e. what the next one would record
//   cumulative: all recorded usage

import { getCleanupPeriodDays } from '../../../lib/transcripts.js';
import { computeRepoCosts } from '../../../lib/repo-costs.js';

let result;
try {
  const { sessionId, since: lastCostCommit, incremental, cumulative } = await computeRepoCosts();
  const since = process.argv[2] === 'cumulative' ? null : lastCostCommit;
  const [method, costs] = since ? ['inc', incremental] : ['cum', cumulative];
  result = {
    status: 'success',
    data: { session_id: sessionId, method, since, current_cost: costs, cleanup_period_days: getCleanupPeriodDays() },
    message: 'Costs resolved'
  };
} catch (error) {
  result = { status: 'error', data: {}, message: error.message };
  process.exitCode = 1;
}
console.log(JSON.stringify(result, null, 2));
