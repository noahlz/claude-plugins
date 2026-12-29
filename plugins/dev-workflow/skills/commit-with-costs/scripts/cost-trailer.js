#!/usr/bin/env node

// Usage: cost-trailer.js [merged-branch]
//
// Prints the cost since the last cost commit as `Claude-Cost-Metrics: {...}` lines for
// `git commit --trailer`, which accepts several lines in one argument. There is one line per worktree:
// the current one, the merged branch's and, in the main checkout, removed ones.
// On failure: reason on stderr, nothing on stdout, exit 1, so `COST=$(...) && git commit` stops.

import { computeRepoCosts, formatCostTrailers } from '../../../lib/repo-costs.js';

try {
  console.log(formatCostTrailers(await computeRepoCosts({ mergedBranch: process.argv[2] })));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
