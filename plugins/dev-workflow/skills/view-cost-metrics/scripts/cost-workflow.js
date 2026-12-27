#!/usr/bin/env node

// Prints the repository's cost as JSON: { status, data, message }.
// Usage: cost-workflow.js [incremental|cumulative]
//   incremental (default): since the last cost commit, i.e. what the next one would record
//   cumulative: all recorded usage

import { getCleanupPeriodDays } from '../../../lib/ccusage-operations.js';
import { computeRepoCosts } from '../../../lib/repo-costs.js';

// Keeps ccusage's log lines out of the JSON
process.env.LOG_LEVEL = '0';
let result;
try {
  const { sessionId, method, since, costs } = await computeRepoCosts({ cumulative: process.argv[2] === 'cumulative' });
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
