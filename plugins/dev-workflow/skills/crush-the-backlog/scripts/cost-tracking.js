#!/usr/bin/env node

// Usage: cost-tracking.js [on|off]
//
// Saves the user's choice for this repository if one is given, then prints the current one: on, off or unset.
// On failure: reason on stderr, exit 1.

import { getCostTracking, setCostTracking } from '../../../lib/git-operations.js';

try {
  const [choice, ...rest] = process.argv.slice(2);
  if (choice !== undefined) {
    if (!['on', 'off'].includes(choice) || rest.length > 0) throw new Error('Usage: cost-tracking.js [on|off]');
    setCostTracking(choice === 'on');
  }
  const enabled = getCostTracking();
  console.log(enabled === null ? 'unset' : enabled ? 'on' : 'off');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
