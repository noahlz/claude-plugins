#!/usr/bin/env node

// Prints the repository's cost since its last cost commit as one `Claude-Cost-Metrics: {...}` line
// for `git commit --trailer`.
// On failure: reason on stderr, nothing on stdout, exit 1, so `COST=$(...) && git commit` stops.

import { computeRepoCosts, formatCostTrailer } from '../../../lib/repo-costs.js';

// ccusage logs "Loaded pricing for N models" to stdout, which would end up in the trailer.
// It reads LOG_LEVEL when first imported, and computeRepoCosts imports it lazily.
process.env.LOG_LEVEL = '0';
try {
  console.log(formatCostTrailer(await computeRepoCosts()));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
